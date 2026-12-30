#!/usr/bin/env node
/**
 * Miner 1: Ribbon Boards (Slots R1 & R2)
 * - R1: 2x6 or 2x7 standard (1- or 2-blink) horizontal spine + 1-2 gates, weave/clash through gate
 * - R2: 2x6 or 2x7 switcheroo or optics (contrasting with R1), BOTH horizontal lane gates AND vertical divider(s)
 */

import fs from 'node:fs';
import path from 'node:path';
import { edgeWallKey, isPerimeterEdgeWall, simulateBlink, simulateLevel } from '../src/engine.js';
import { auditInternalEdgeWalls, formatAsciiBoard, runSearch } from '../src/solver_core.js';
import { fullVerifyCandidate, makeRng, pick, shuffle } from './expansion_audit.js';

const SHAPES_2H = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  H4: [[0, 0], [0, 1], [0, 2], [0, 3]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BL: [[0, 0], [1, 0], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4_U: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  Z4_H: [[0, 0], [0, 1], [1, 1], [1, 2]],
  S4_H: [[0, 1], [0, 2], [1, 0], [1, 1]],
};

const DIRS = ['U', 'R', 'D', 'L'];

function mkScrap(id, shapeKey, kind = 'opaque', pinnedAt = undefined) {
  const s = { id, kind, shape: SHAPES_2H[shapeKey].map(([r, c]) => [r, c]) };
  if (pinnedAt) s.pinnedAt = pinnedAt;
  return s;
}

function getAnchors(rows, cols, shape) {
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (shape.every(([dr, dc]) => r + dr >= 0 && r + dr < rows && c + dc >= 0 && c + dc < cols)) {
        out.push([r, c]);
      }
    }
  }
  return out;
}

function dedupeEdges(edges) {
  const seen = new Set();
  const out = [];
  for (const e of edges) {
    const k = edgeWallKey(e[0], e[1], e[2]);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

/**
 * Greedily prune any redundant internal edge wall that does not alter the unique solution.
 */
function pruneRedundantInternalEdges(level, maxStates = 80000) {
  let cur = { ...level, edgeWalls: [...(level.edgeWalls || [])] };
  let changed = true;
  while (changed) {
    changed = false;
    const baseRes = runSearch(cur, { maxStates });
    if (baseRes.aborted || baseRes.rawSolutions !== 1 || baseRes.uniqueEffectiveSolutions !== 1) return null;
    const edgeAudit = auditInternalEdgeWalls(cur, { baseResult: baseRes, maxStates });
    if (edgeAudit.redundantInternalEdgeWalls.length > 0) {
      const dropKey = edgeWallKey(...edgeAudit.redundantInternalEdgeWalls[0]);
      cur = {
        ...cur,
        edgeWalls: cur.edgeWalls.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== dropKey),
      };
      changed = true;
    }
  }
  return cur;
}

function arrowCrossedRowLane(simRes) {
  for (const br of simRes.blinkResults || []) {
    for (const f of br.frames || []) {
      for (const act of f.actions) {
        if (act.action === 'MOVE' && act.from[0] !== act.to[0]) return true;
      }
    }
  }
  return false;
}

const ROW0_DIRS = ['D', 'R', 'L'];
const ROW1_DIRS = ['U', 'R', 'L'];

function pickRibbonDir(rng, r, c, cols) {
  const pool = r === 0 ? [...ROW0_DIRS] : [...ROW1_DIRS];
  if (c === 0) return pick(rng, pool.filter((d) => d !== 'L'));
  if (c === cols - 1) return pick(rng, pool.filter((d) => d !== 'R'));
  return pick(rng, pool);
}

function getSubsets(arr, size) {
  const out = [];
  function rec(start, cur) {
    if (cur.length === size) {
      out.push([...cur]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      cur.push(arr[i]);
      rec(i + 1, cur);
      cur.pop();
    }
  }
  rec(0, []);
  return out;
}

function mineR1(rng, budgetTrials = 35000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, prunedOk: 0, verified: 0 };

  // Clean 2-scrap combos (zero 3rd-scrap tuck bloat!) with |S| >= 30 on 2x6 / 2x7
  const scrapCombos1B = [
    ['H2', 'L3_BL'],
    ['H2', 'L3_TR'],
    ['H2', 'L3_TL'],
    ['H2', 'L3_BR'],
    ['H3', 'L3_BL'],
    ['H3', 'L3_TR'],
    ['H2', 'S2'],
    ['H3', 'S2'],
    ['H2', 'T4_U'],
    ['H2', 'T4_D'],
    ['H3', 'T4_U'],
    ['L3_TL', 'L3_BR'],
    ['L3_TR', 'L3_BL'],
    ['S2', 'L3_TR'],
    ['T4_U', 'V2'],
    ['T4_D', 'V2'],
    ['Z4_H', 'H2'],
    ['S4_H', 'H2'],
    ['Z4_H', 'V2'],
    ['H3', 'V2'],
    ['H2', 'V2'],
  ];

  const scrapCombos2B = [
    ['H2', 'V2'],
    ['H3', 'V2'],
    ['L3_BL', 'V2'],
    ['S2', 'V2'],
    ['H2', 'L3_TR'],
    ['H2', 'S2'],
    ['L3_TL', 'H2'],
    ['H3', 'L3_BR'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 24; t++) {
    const cols = rng() < 0.55 ? 6 : 7;
    const rows = 2;
    const blinks = rng() < 0.4 ? 2 : 1;

    // Horizontal spine along r=1 with 1 or 2 gates
    const numGates = rng() < 0.55 ? 1 : 2;
    const gateCols = new Set();
    while (gateCols.size < numGates) {
      gateCols.add(1 + Math.floor(rng() * (cols - 2)));
    }
    const edgeWalls = [];
    for (let c = 0; c < cols; c++) {
      if (!gateCols.has(c)) edgeWalls.push([1, c, 'H']);
    }
    if (rng() < 0.4) {
      const vr = rng() < 0.5 ? 0 : 1;
      const vc = 1 + Math.floor(rng() * (cols - 1));
      edgeWalls.push([vr, vc, 'V']);
    }

    const combo = blinks === 2 ? pick(rng, scrapCombos2B) : pick(rng, scrapCombos1B);
    const scraps = combo.map((k, idx) => mkScrap(`${k}_${idx + 1}`, k, 'opaque'));
    const anchorLists = scraps.map((s) => getAnchors(rows, cols, s.shape));

    const singleSpace = anchorLists.reduce((acc, a) => acc * a.length, 1);
    const totalSpaceEst = Math.pow(singleSpace, blinks);
    if (totalSpaceEst < 30 || totalSpaceEst > 40000) continue;

    const numArrows = blinks === 1 ? (rng() < 0.7 ? 3 : 4) : (rng() < 0.65 ? 2 : 3);
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);
    const pickedCells = shuffle(rng, allCells).slice(0, numArrows);
    const useCCW = rng() < 0.25;
    const arrows = pickedCells.map(([r, c], i) => ({
      id: String.fromCharCode(65 + i),
      r,
      c,
      dir: pickRibbonDir(rng, r, c, cols),
      turn: useCCW && i === numArrows - 1 ? 'CCW' : 'CW',
      color: 'black',
    }));

    const draft = {
      id: 'tmp',
      chapter: 7,
      title: 'Ribbon',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks,
      walls: [],
      edgeWalls: dedupeEdges(edgeWalls),
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    let acceptedThisBoard = false;
    for (let sTry = 0; sTry < 10 && !acceptedThisBoard; sTry++) {
      const bp = [];
      for (let b = 0; b < blinks; b++) {
        bp.push(anchorLists.map((list) => pick(rng, list)));
      }

      const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 9) continue;
      if (!sim.events.includes('EDGE_WALL_BOUNCE')) continue;
      const hasInteraction = sim.events.some((e) =>
        ['CLASH_HEAD_ON', 'CLASH_PARALLEL', 'CLASH_CONVERGE', 'STATUE_BOUNCE', 'EARLY_FREEZE_STATUE'].includes(e)
      );
      if (!hasInteraction) continue;
      if (!arrowCrossedRowLane(sim)) continue;

      const hitH = sim.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'H');
      if (!hitH) continue;

      if (blinks === 2) {
        if (sim.blinkResults[0].ticks === 0 || sim.blinkResults[0].events.length === 0) continue;
        if (sim.blinkResults[1].ticks === 0) continue;
      }

      // Require every arrow to participate (move, turn, or be involved in an event)
      const activeIds = new Set();
      for (const br of sim.blinkResults) {
        for (const f of br.frames || []) {
          for (const act of f.actions) if (act.action === 'MOVE' || act.action === 'TURN') activeIds.add(act.id);
        }
        for (const ev of br.eventLog || []) {
          for (const id of ev.arrows || []) activeIds.add(id);
        }
      }
      if (activeIds.size < arrows.length) continue;

      // If CCW was set, make sure the CCW arrow actually turned
      if (useCCW) {
        const ccwId = arrows[arrows.length - 1].id;
        let ccwTurned = false;
        for (const br of sim.blinkResults) {
          for (const f of br.frames || []) {
            if (f.actions.some((act) => act.id === ccwId && act.action === 'TURN')) ccwTurned = true;
          }
        }
        if (!ccwTurned) continue;
      }
      stats.simOk++;

      // Try all final subsets of size 3, then size 2 (and size = numArrows)
      const finals = sim.finalArrows.map((a) => [a.r, a.c]);
      const targetChoices = [
        ...getSubsets(finals, Math.min(3, finals.length)),
        ...getSubsets(finals, 2),
      ];
      if (finals.length === 4) targetChoices.unshift(finals);

      for (const targets of targetChoices) {
        const tKeys = new Set(targets.map(([r, c]) => `${r},${c}`));
        if (tKeys.size !== targets.length) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 65000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 30 || quick.nearMissCount < 2) continue;
        stats.unique++;

        const pruned = pruneRedundantInternalEdges(cand, 65000);
        if (!pruned) continue;

        const hCount = pruned.edgeWalls.filter((e) => e[2] === 'H' && e[0] === 1).length;
        if (hCount < 2 || hCount >= cols) continue;
        stats.prunedOk++;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) {
          stats.failFull0 = (stats.failFull0 || 0) + 1;
          const w = (full0.evaluation?.warnings || []).join(';');
          stats[`w_${w.slice(0, 28)}`] = (stats[`w_${w.slice(0, 28)}`] || 0) + 1;
          continue;
        }

        const evs = full0.solution.events;
        const req = ['EDGE_WALL_BOUNCE'];
        if (evs.includes('CLASH_PARALLEL')) req.push('CLASH_PARALLEL');
        else if (evs.includes('CLASH_HEAD_ON')) req.push('CLASH_HEAD_ON');
        else if (evs.includes('CLASH_CONVERGE')) req.push('CLASH_CONVERGE');
        else if (evs.includes('EARLY_FREEZE_STATUE')) req.push('EARLY_FREEZE_STATUE');
        else if (evs.includes('STATUE_BOUNCE')) req.push('STATUE_BOUNCE');
        if (blinks === 2) req.push('MULTI_BLINK_REQUIRED');
        if (evs.includes('OVERLAP_REQUIRED')) req.push('OVERLAP_REQUIRED');
        pruned.requiredEvents = req;

        const full = fullVerifyCandidate(pruned);
        if (!full.pass) {
          stats.failFull = (stats.failFull || 0) + 1;
          continue;
        }
        if (!full.arrowAct.allActive) {
          stats.failInactive = (stats.failInactive || 0) + 1;
          continue;
        }
        if (full.ccw.hasCCW && !full.ccw.allEssential) {
          stats.failCCW = (stats.failCCW || 0) + 1;
          continue;
        }
        if (full.audit.redundantInternalEdgeWalls.length > 0) {
          stats.failRedEdge = (stats.failRedEdge || 0) + 1;
          continue;
        }
        if (full.cellWalls.redundantCellWalls.length > 0) {
          stats.failRedWall = (stats.failRedWall || 0) + 1;
          continue;
        }

        if (blinks === 1) {
          const noLeak = arrows.length > targets.length || (full.wakeExact !== null && full.wakeExact > 4);
          if (!noLeak) {
            stats.failLeak = (stats.failLeak || 0) + 1;
            continue;
          }
        } else {
          if (!full.doubleBlink || full.doubleBlink.uniqB1 < 4 || !full.doubleBlink.b1HasRealEvent) {
            stats.failDB = (stats.failDB || 0) + 1;
            continue;
          }
        }

        const sig = JSON.stringify({
          cols,
          blinks,
          ew: pruned.edgeWalls,
          t: pruned.targets,
          s: pruned.scraps.map((x) => x.id),
        });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 30 : 15) +
          full.audit.couplingDepth * 10 +
          hCount * 6 +
          Math.min(25, full.audit.nearMissCount) +
          (evs.includes('CLASH_HEAD_ON') || evs.includes('CLASH_CONVERGE') || evs.includes('CLASH_PARALLEL') ? 18 : 0) +
          (full.audit.requiresOverlap ? 12 : 0) +
          (blinks === 2 ? 10 : 0) +
          full.audit.distinctEdgeWallsHit * 8;

        found.push({ level: pruned, full, score });
        acceptedThisBoard = true;
        break;
      }
    }
  }

  console.log(`  R1 funnel:`, stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

function mineR2Switcheroo(rng, budgetTrials = 35000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, prunedOk: 0, verified: 0 };

  const pinCombos = [
    ['H3', 'S2'],
    ['H3', 'L3_BL'],
    ['H3', 'L3_TR'],
    ['H2', 'T4_U'],
    ['H2', 'T4_D'],
    ['S2', 'L3_TL'],
    ['H4', 'V2'],
    ['Z4_H', 'H2'],
    ['T4_U', 'L3_BR'],
    ['S2', 'S2'],
    ['H4', 'H3'],
    ['T4_U', 'S2'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 20; t++) {
    const cols = rng() < 0.55 ? 6 : 7;
    const rows = 2;

    const numGates = rng() < 0.5 ? 1 : 2;
    const gateCols = new Set();
    while (gateCols.size < numGates) gateCols.add(1 + Math.floor(rng() * (cols - 2)));

    const edgeWalls = [];
    for (let c = 0; c < cols; c++) {
      if (!gateCols.has(c)) edgeWalls.push([1, c, 'H']);
    }
    const numVert = rng() < 0.45 ? 1 : 2;
    for (let k = 0; k < numVert; k++) {
      edgeWalls.push([rng() < 0.5 ? 0 : 1, 1 + Math.floor(rng() * (cols - 1)), 'V']);
    }

    const combo = pick(rng, pinCombos);
    const scraps = combo.map((k, i) => {
      const anchors = getAnchors(rows, cols, SHAPES_2H[k]);
      return mkScrap(`${k}_${i + 1}`, k, 'opaque', pick(rng, anchors));
    });

    // Compute covered vs lit cells so we seed arrows mostly under shadow!
    const covCells = [];
    const litCells = [];
    const covSet = new Set();
    for (const s of scraps) {
      for (const [dr, dc] of s.shape) covSet.add(`${s.pinnedAt[0] + dr},${s.pinnedAt[1] + dc}`);
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (covSet.has(`${r},${c}`)) covCells.push([r, c]);
        else litCells.push([r, c]);
      }
    }
    if (covCells.length < 3 || litCells.length < 2) continue;

    const numArrows = 3;
    let accepted = false;
    for (let sTry = 0; sTry < 10 && !accepted; sTry++) {
      // Place 2 or 3 arrows inside covered shadow so they wake up and weave!
      const fromCov = rng() < 0.65 ? 3 : 2;
      const startCells = [
        ...shuffle(rng, covCells).slice(0, fromCov),
        ...shuffle(rng, litCells).slice(0, numArrows - fromCov),
      ];
      if (startCells.length < numArrows) continue;

      const trayArrows = [];
      const placedArrows = [];
      for (let i = 0; i < numArrows; i++) {
        const id = `A${i + 1}`;
        const dir = pickRibbonDir(rng, startCells[i][0], startCells[i][1], cols);
        const turn = i === 0 ? 'CW' : i === 1 ? 'CCW' : rng() < 0.5 ? 'CW' : 'CCW';
        trayArrows.push({ id, dir, turn, color: 'black' });
        placedArrows.push({ id, r: startCells[i][0], c: startCells[i][1], dir, turn, color: 'black' });
      }

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Divider',
        role: 'exam',
        mode: 'switcheroo',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls: dedupeEdges(edgeWalls),
        targets: [],
        scraps,
        trayArrows,
        requiredEvents: [],
      };

      const sim = simulateLevel(draft, { placedArrows, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 9) continue;
      if (!sim.events.includes('EDGE_WALL_BOUNCE')) continue;
      if (!arrowCrossedRowLane(sim)) continue;

      const hitH = sim.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'H');
      const hitV = sim.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'V');
      if (!hitH || !hitV) continue;
      if (sim.events.length < 3) continue;
      stats.simOk++;

      const startSet = new Set(startCells.map(([r, c]) => `${r},${c}`));
      const validFinals = sim.finalArrows.filter((a) => !startSet.has(`${a.r},${a.c}`)).map((a) => [a.r, a.c]);
      if (validFinals.length < 2) continue;

      const targetSets = [
        ...getSubsets(validFinals, Math.min(3, validFinals.length)),
        ...getSubsets(validFinals, 2),
      ];

      for (const targets of targetSets) {
        const tKeys = new Set(targets.map(([r, c]) => `${r},${c}`));
        if (tKeys.size !== targets.length) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 40 || quick.nearMissCount < 2) continue;
        stats.unique++;

        const pruned = pruneRedundantInternalEdges(cand, 60000);
        if (!pruned) continue;

        const hasH = pruned.edgeWalls.some((e) => e[2] === 'H');
        const hasV = pruned.edgeWalls.some((e) => e[2] === 'V');
        if (!hasH || !hasV) continue;
        stats.prunedOk++;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) continue;
        if (full0.audit.couplingDepth < 3) continue;
        if (!full0.ccw.hasCCW || !full0.ccw.allEssential) continue;
        if (!full0.arrowAct.allActive) continue;

        const fHitH = full0.solution.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'H');
        const fHitV = full0.solution.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'V');
        if (!fHitH || !fHitV) continue;

        const evs = full0.solution.events;
        const req = ['EDGE_WALL_BOUNCE'];
        for (const candEv of ['CLASH_PARALLEL', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE']) {
          if (evs.includes(candEv)) req.push(candEv);
        }
        pruned.requiredEvents = req.slice(0, 3);

        const full = fullVerifyCandidate(pruned);
        if (!full.pass) continue;

        const sig = JSON.stringify({ cols, ew: pruned.edgeWalls, t: pruned.targets, ta: pruned.trayArrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 30 : 15) +
          full.audit.couplingDepth * 12 +
          full.audit.distinctEdgeWallsHit * 10 +
          Math.min(30, full.audit.nearMissCount) +
          (evs.includes('CLASH_PARALLEL') ? 20 : evs.includes('CLASH_HEAD_ON') || evs.includes('CLASH_CONVERGE') ? 14 : 0);

        found.push({ level: pruned, full, score, submode: 'switcheroo' });
        accepted = true;
        break;
      }
    }
  }

  console.log(`  R2-Switcheroo funnel:`, stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

function mineR2Optics(rng, budgetTrials = 40000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, prunedOk: 0, verified: 0 };

  const gelCombos = [
    ['H3', 'H3'],
    ['S2', 'H3'],
    ['H3', 'L3_BL'],
    ['H3', 'L3_TR'],
    ['S2', 'S2'],
    ['T4_U', 'H3'],
    ['T4_D', 'H3'],
    ['L3_TL', 'L3_BR'],
    ['H4', 'S2'],
    ['H4', 'H3'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 20; t++) {
    const cols = rng() < 0.55 ? 6 : 7;
    const rows = 2;

    const numGates = rng() < 0.5 ? 1 : 2;
    const gateCols = new Set();
    while (gateCols.size < numGates) gateCols.add(1 + Math.floor(rng() * (cols - 2)));

    const edgeWalls = [];
    for (let c = 0; c < cols; c++) {
      if (!gateCols.has(c)) edgeWalls.push([1, c, 'H']);
    }
    const numVert = rng() < 0.45 ? 1 : 2;
    for (let k = 0; k < numVert; k++) {
      edgeWalls.push([rng() < 0.5 ? 0 : 1, 1 + Math.floor(rng() * (cols - 1)), 'V']);
    }

    const combo = pick(rng, gelCombos);
    const scraps = combo.map((k, i) =>
      mkScrap(i === 0 ? `Red_${k}` : `Blue_${k}`, k, i === 0 ? 'red' : 'blue')
    );
    const anchorLists = scraps.map((s) => getAnchors(rows, cols, s.shape));
    const space = anchorLists.reduce((a, b) => a * b.length, 1);
    if (space < 40 || space > 15000) continue;

    // Pick a forward gel placement FIRST so Red and Blue OVERLAP (creating an opaque pocket!)
    const a0 = pick(rng, anchorLists[0]);
    const a1 = pick(rng, anchorLists[1]);
    const redCells = new Set(scraps[0].shape.map(([dr, dc]) => `${a0[0] + dr},${a0[1] + dc}`));
    const blueCells = new Set(scraps[1].shape.map(([dr, dc]) => `${a1[0] + dr},${a1[1] + dc}`));
    const pocketCells = [...redCells].filter((k) => blueCells.has(k)).map((k) => k.split(',').map(Number));
    const redOnlyCells = [...redCells].filter((k) => !blueCells.has(k)).map((k) => k.split(',').map(Number));
    const blueOnlyCells = [...blueCells].filter((k) => !redCells.has(k)).map((k) => k.split(',').map(Number));
    if (pocketCells.length === 0 || redOnlyCells.length === 0 || blueOnlyCells.length === 0) continue;

    // Seed 3 arrows directly into pocket (black), red-only (red), blue-only (blue) so all wake!
    let accepted = false;
    for (let sTry = 0; sTry < 8 && !accepted; sTry++) {
      const pCell = pick(rng, pocketCells);
      const rCell = pick(rng, redOnlyCells);
      const bCell = pick(rng, blueOnlyCells);
      const arrows = [
        { id: 'A', r: pCell[0], c: pCell[1], dir: pickRibbonDir(rng, pCell[0], pCell[1], cols), turn: 'CW', color: 'black' },
        { id: 'B', r: rCell[0], c: rCell[1], dir: pickRibbonDir(rng, rCell[0], rCell[1], cols), turn: rng() < 0.35 ? 'CCW' : 'CW', color: 'red' },
        { id: 'C', r: bCell[0], c: bCell[1], dir: pickRibbonDir(rng, bCell[0], bCell[1], cols), turn: rng() < 0.35 ? 'CCW' : 'CW', color: 'blue' },
      ];

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Prism',
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls: dedupeEdges(edgeWalls),
        targets: [],
        arrows,
        scraps,
        requiredEvents: [],
      };

      const sim = simulateLevel(draft, { blinkPlacements: [[a0, a1]], recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 9) continue;
      if (!sim.events.includes('EDGE_WALL_BOUNCE')) continue;
      if (!arrowCrossedRowLane(sim)) continue;

      const hitH = sim.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'H');
      const hitV = sim.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'V');
      if (!hitH || !hitV) continue;
      stats.simOk++;

      const finals = sim.finalArrows.map((a) => [a.r, a.c]);
      const targetSets = [finals, ...getSubsets(finals, 2)];

      for (const targets of targetSets) {
        const tKeys = new Set(targets.map(([r, c]) => `${r},${c}`));
        if (tKeys.size !== targets.length) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 40 || quick.nearMissCount < 2) continue;
        stats.unique++;

        const pruned = pruneRedundantInternalEdges(cand, 60000);
        if (!pruned) continue;

        const hasH = pruned.edgeWalls.some((e) => e[2] === 'H');
        const hasV = pruned.edgeWalls.some((e) => e[2] === 'V');
        if (!hasH || !hasV) continue;
        stats.prunedOk++;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) continue;
        if (full0.audit.couplingDepth < 3) continue;
        if (full0.opticalMechs.length < 2) continue;
        if (full0.optics.opaqueWins !== 0) continue;
        if (full0.ccw.hasCCW && !full0.ccw.allEssential) continue;
        if (!full0.arrowAct.allActive) continue;

        const fHitH = full0.solution.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'H');
        const fHitV = full0.solution.eventLog.some((e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && e.edge[2] === 'V');
        if (!fHitH || !fHitV) continue;

        const evs = full0.solution.events;
        const req = ['EDGE_WALL_BOUNCE'];
        for (const oe of ['OPAQUE_POCKET_WAKE', 'SHARED_GEL_STATUE', 'SINGLE_GEL_BRAKE_BLACK']) {
          if (evs.includes(oe)) req.push(oe);
        }
        pruned.requiredEvents = req;

        const full = fullVerifyCandidate(pruned);
        if (!full.pass) continue;

        const sig = JSON.stringify({ cols, ew: pruned.edgeWalls, t: pruned.targets, a: pruned.arrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 30 : 15) +
          full.audit.couplingDepth * 12 +
          full.opticalMechs.length * 14 +
          full.audit.distinctEdgeWallsHit * 10 +
          Math.min(25, full.audit.nearMissCount);

        found.push({ level: pruned, full, score, submode: 'optics' });
        accepted = true;
        break;
      }
    }
  }

  console.log(`  R2-Optics funnel:`, stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

const t0 = performance.now();
const rng = makeRng(202612301);
console.log('Mining R1 (Ribbon #1: standard horizontal spine + gates)...');
const r1List = mineR1(rng, 35000);
console.log(`  Found ${r1List.length} verified R1 candidates in ${((performance.now() - t0) / 1000).toFixed(2)}s`);

const t1 = performance.now();
console.log('Mining R2 (Ribbon #2: switcheroo + optics with H+V dividers)...');
const r2Sw = mineR2Switcheroo(makeRng(202612302), 35000);
const r2Op = mineR2Optics(makeRng(202612303), 40000);
const r2List = [...r2Sw, ...r2Op].sort((a, b) => b.score - a.score);
console.log(`  Found ${r2Sw.length} switcheroo + ${r2Op.length} optics verified R2 candidates in ${((performance.now() - t1) / 1000).toFixed(2)}s`);

function summarize(tag, list) {
  console.log(`\n=== TOP ${tag} ===`);
  for (const item of list.slice(0, 6)) {
    const { level: l, full: f, score } = item;
    console.log(
      `score=${score} | ${l.rows}x${l.cols} ${l.mode} B${l.blinks} | |S|=${f.audit.totalPlacements} ticks=${f.audit.minTicks} nm=${f.audit.nearMissCount} depth=${f.audit.couplingDepth} ewHit=${f.audit.distinctEdgeWallsHit} opt=[${f.opticalMechs.join(',')}] wake=${f.wakeExact ?? '-'} uniqB1=${f.doubleBlink?.uniqB1 ?? '-'} | evs=[${f.solution.events.join(',')}]`
    );
    console.log(formatAsciiBoard(l));
    console.log(`  Sol: ${f.solution.placementText}`);
    console.log(`  Trace: ${f.solution.traceText}`);
  }
}

summarize('R1', r1List);
summarize('R2', r2List);

const scratchDir =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/73cbdcf9-0e27-4ee0-928a-37dbf6d64156/scratch';
fs.mkdirSync(scratchDir, { recursive: true });
fs.writeFileSync(
  path.join(scratchDir, 'ribbons.json'),
  JSON.stringify(
    {
      R1: r1List.slice(0, 10).map((x) => ({ score: x.score, level: x.level })),
      R2: r2List.slice(0, 10).map((x) => ({ score: x.score, submode: x.submode, level: x.level })),
    },
    null,
    2
  )
);
