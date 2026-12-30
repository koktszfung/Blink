#!/usr/bin/env node
/**
 * Miner 2: Extreme Symmetry Boards (Slots S1 & S2)
 * - S1 (Chirality Break): Exact programmatic LR / ROT180 / ROT90 symmetry broken purely by CW vs CCW chirality.
 *   Asserts barb-flip ablation yields 0 wins; prefers synchronous CLASH_PARALLEL or dual mirrored bounces.
 * - S2 (Color-Swap Optics): Exact programmatic LR / ROT180 / ROT90 symmetry broken via Red vs Blue color swap.
 *   Asserts Red<->Blue swap AND removing optical rules yield 0 wins; hits >= 2 genuine optical mechanics.
 */

import fs from 'node:fs';
import path from 'node:path';
import { edgeWallKey, simulateLevel } from '../src/engine.js';
import { auditInternalEdgeWalls, formatAsciiBoard, runSearch } from '../src/solver_core.js';
import { detectOpticalMechanics, fullVerifyCandidate, makeRng, pick, shuffle } from './expansion_audit.js';

const SYM_SHAPES = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ],
  Rect2x3: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
  ],
  Rect3x2: [
    [0, 0], [0, 1],
    [1, 0], [1, 1],
    [2, 0], [2, 1],
  ],
};

const DIRS = ['U', 'R', 'D', 'L'];
const FLIP_LR = { U: 'U', D: 'D', L: 'R', R: 'L' };
const FLIP_TB = { U: 'D', D: 'U', L: 'L', R: 'R' };
const FLIP_180 = { U: 'D', D: 'U', L: 'R', R: 'L' };

function mkScrap(id, shapeKey, kind = 'opaque', pinnedAt = undefined) {
  const s = { id, kind, shape: SYM_SHAPES[shapeKey].map(([r, c]) => [r, c]) };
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

function dedupeCoords(arr) {
  const seen = new Set();
  const out = [];
  for (const [r, c] of arr) {
    const k = `${r},${c}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([r, c]);
    }
  }
  return out;
}

function dedupeEdges(arr) {
  const seen = new Set();
  const out = [];
  for (const e of arr) {
    const k = edgeWallKey(e[0], e[1], e[2]);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

function makeTransform(kind, rows, cols) {
  if (kind === 'LR') {
    return {
      name: 'LR',
      cell: (r, c) => [r, cols - 1 - c],
      edge: (r, c, o) => (o === 'H' ? [r, cols - 1 - c, 'H'] : [r, cols - c, 'V']),
      dir: (d) => FLIP_LR[d],
    };
  }
  if (kind === 'TB') {
    return {
      name: 'TB',
      cell: (r, c) => [rows - 1 - r, c],
      edge: (r, c, o) => (o === 'H' ? [rows - r, c, 'H'] : [rows - 1 - r, c, 'V']),
      dir: (d) => FLIP_TB[d],
    };
  }
  return {
    name: 'ROT180',
    cell: (r, c) => [rows - 1 - r, cols - 1 - c],
    edge: (r, c, o) => (o === 'H' ? [rows - r, cols - 1 - c, 'H'] : [rows - 1 - r, cols - c, 'V']),
    dir: (d) => FLIP_180[d],
  };
}

/**
 * Find maximal symmetric subset(s) of settled final arrow positions under transform T.
 */
function extractSymmetricTargetSets(finalArrows, T) {
  const posSet = new Set(finalArrows.map((a) => `${a.r},${a.c}`));
  const pairs = [];
  const selfFixed = [];
  const used = new Set();

  for (const a of finalArrows) {
    const k = `${a.r},${a.c}`;
    if (used.has(k)) continue;
    const [tr, tc] = T.cell(a.r, a.c);
    const tk = `${tr},${tc}`;
    if (tk === k) {
      selfFixed.push([a.r, a.c]);
      used.add(k);
    } else if (posSet.has(tk)) {
      pairs.push([
        [a.r, a.c],
        [tr, tc],
      ]);
      used.add(k);
      used.add(tk);
    }
  }

  const out = [];
  if (pairs.length >= 1) {
    for (const p of pairs) out.push([p[0], p[1]]);
    if (selfFixed.length >= 1) {
      out.push([pairs[0][0], pairs[0][1], selfFixed[0]]);
    }
  }
  if (pairs.length >= 2) {
    out.push([pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1]]);
  }
  return out;
}

/**
 * Prune redundant symmetric pairs of internal edge walls together so symmetry is preserved!
 */
function pruneSymmetricEdges(level, T, maxStates = 60000) {
  let cur = { ...level, edgeWalls: [...(level.edgeWalls || [])] };
  let changed = true;
  while (changed) {
    changed = false;
    const baseRes = runSearch(cur, { maxStates });
    if (baseRes.aborted || baseRes.rawSolutions !== 1 || baseRes.uniqueEffectiveSolutions !== 1) return null;
    const ea = auditInternalEdgeWalls(cur, { baseResult: baseRes, maxStates });
    if (ea.redundantInternalEdgeWalls.length === 0) break;

    // Try dropping a redundant edge + its symmetric twin together
    let dropped = false;
    for (const ew of ea.redundantInternalEdgeWalls) {
      const twin = T.edge(ew[0], ew[1], ew[2]);
      const k1 = edgeWallKey(ew[0], ew[1], ew[2]);
      const k2 = edgeWallKey(twin[0], twin[1], twin[2]);
      const sub = {
        ...cur,
        edgeWalls: cur.edgeWalls.filter((e) => {
          const ek = edgeWallKey(e[0], e[1], e[2]);
          return ek !== k1 && ek !== k2;
        }),
      };
      const subRes = runSearch(sub, { maxStates });
      if (!subRes.aborted && subRes.rawSolutions === 1 && subRes.uniqueEffectiveSolutions === 1) {
        cur = sub;
        changed = true;
        dropped = true;
        break;
      }
    }
    if (!dropped) break;
  }
  return cur;
}

function mineS1(rng, budgetTrials = 100000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, symTargets: 0, unique: 0, verified: 0 };

  const gridChoices = [
    [4, 4],
    [4, 5],
    [5, 5],
    [5, 6],
  ];

  const scrapCombos = [
    ['Plus', 'H2'],
    ['Plus', 'V2'],
    ['S2', 'H2'],
    ['S2', 'V2'],
    ['S2', 'S2'],
    ['P3', 'H2'],
    ['P3', 'V2'],
    ['H3', 'V2'],
    ['H2', 'V3'],
    ['Rect2x3', 'H2'],
    ['S2', 'H3'],
    ['Plus', 'S2'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 16; t++) {
    const [rows, cols] = pick(rng, gridChoices);
    const symKind = pick(rng, ['LR', 'TB', 'ROT180']);
    const T = makeTransform(symKind, rows, cols);

    // Optional symmetric cell wall(s): mostly 0 walls (cleaner!), or 1 center wall
    const walls = [];
    const wRoll = rng();
    if (wRoll < 0.22 && cols % 2 === 1 && symKind === 'LR') {
      walls.push([Math.floor(rng() * rows), Math.floor(cols / 2)]);
    } else if (wRoll < 0.22 && rows % 2 === 1 && symKind === 'TB') {
      walls.push([Math.floor(rows / 2), Math.floor(rng() * cols)]);
    } else if (wRoll < 0.22 && rows % 2 === 1 && cols % 2 === 1 && symKind === 'ROT180') {
      walls.push([Math.floor(rows / 2), Math.floor(cols / 2)]);
    } else if (wRoll < 0.32) {
      const wr = Math.floor(rng() * rows);
      const wc = Math.floor(rng() * Math.ceil(cols / 2));
      walls.push([wr, wc], T.cell(wr, wc));
    }
    const cleanWalls = dedupeCoords(walls);
    const wallSet = new Set(cleanWalls.map(([r, c]) => `${r},${c}`));

    // Edge walls: 0 edges, OR 1-2 self-symmetric axis edges, OR 1 symmetric pair
    const edgeWalls = [];
    const eRoll = rng();
    if (eRoll < 0.35 && symKind === 'LR' && cols % 2 === 0) {
      // Self-symmetric vertical edge(s) right on the mirror axis!
      const er1 = Math.floor(rng() * rows);
      edgeWalls.push([er1, cols / 2, 'V']);
      if (rng() < 0.4) edgeWalls.push([Math.floor(rng() * rows), cols / 2, 'V']);
    } else if (eRoll < 0.35 && symKind === 'LR' && cols % 2 === 1) {
      // Self-symmetric horizontal edge on the mirror center column!
      const er1 = 1 + Math.floor(rng() * (rows - 1));
      edgeWalls.push([er1, Math.floor(cols / 2), 'H']);
    } else if (eRoll < 0.65) {
      // 1 symmetric pair of edge walls
      if (rng() < 0.5) {
        const er = 1 + Math.floor(rng() * (rows - 1));
        const ec = Math.floor(rng() * cols);
        edgeWalls.push([er, ec, 'H'], T.edge(er, ec, 'H'));
      } else {
        const er = Math.floor(rng() * rows);
        const ec = 1 + Math.floor(rng() * (cols - 1));
        edgeWalls.push([er, ec, 'V'], T.edge(er, ec, 'V'));
      }
    }
    const cleanEdges = dedupeEdges(edgeWalls);

    // Symmetric arrows: 1 or 2 symmetric pairs (+ optional center arrow on LR odd cols)
    const arrows = [];
    const usedCells = new Set(wallSet);
    const numPairs = rng() < 0.6 ? 2 : 1;

    for (let p = 0; p < numPairs; p++) {
      let placed = false;
      for (let tries = 0; tries < 10 && !placed; tries++) {
        const r = Math.floor(rng() * rows);
        const c = Math.floor(rng() * cols);
        const [tr, tc] = T.cell(r, c);
        if (r === tr && c === tc) continue;
        if (usedCells.has(`${r},${c}`) || usedCells.has(`${tr},${tc}`)) continue;

        const dir = pick(rng, DIRS);
        const tDir = T.dir(dir);
        usedCells.add(`${r},${c}`);
        usedCells.add(`${tr},${tc}`);

        const t1 = 'CW';
        const t2 = p === 0 ? 'CCW' : 'CW';
        arrows.push({ id: String.fromCharCode(65 + arrows.length), r, c, dir, turn: t1, color: 'black' });
        arrows.push({ id: String.fromCharCode(65 + arrows.length), r: tr, c: tc, dir: tDir, turn: t2, color: 'black' });
        placed = true;
      }
    }

    if (symKind === 'LR' && cols % 2 === 1 && arrows.length === 2 && rng() < 0.55) {
      const cr = Math.floor(rng() * rows);
      const cc = Math.floor(cols / 2);
      if (!usedCells.has(`${cr},${cc}`)) {
        arrows.push({
          id: String.fromCharCode(65 + arrows.length),
          r: cr,
          c: cc,
          dir: rng() < 0.5 ? 'U' : 'D',
          turn: 'CW',
          color: 'black',
        });
      }
    }

    if (arrows.length < 2) continue;
    const ccwIds = arrows.filter((a) => a.turn === 'CCW').map((a) => a.id);
    if (ccwIds.length === 0) continue;

    const combo = pick(rng, scrapCombos);
    const scraps = combo.map((k, idx) => mkScrap(`${k}_${idx + 1}`, k, 'opaque'));
    const anchorLists = scraps.map((s) => getAnchors(rows, cols, s.shape));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const space = anchorLists.reduce((a, b) => a * b.length, 1);
    if (space < 40 || space > 10000) continue;

    const draft = {
      id: 'tmp',
      chapter: 7,
      title: 'Twin',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls: cleanWalls,
      edgeWalls: cleanEdges,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    let accepted = false;
    for (let sTry = 0; sTry < 10 && !accepted; sTry++) {
      const bp = [anchorLists.map((list) => pick(rng, list))];
      const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 8) continue;
      if (sim.events.length < 2) continue;
      const hasRichEvent = sim.events.some((e) =>
        ['CLASH_PARALLEL', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'STATUE_BOUNCE', 'EARLY_FREEZE_STATUE'].includes(e)
      );
      if (!hasRichEvent) continue;

      // Require every CCW arrow to actually turn in the forward run!
      const turnedIds = new Set();
      const activeIds = new Set();
      for (const f of sim.blinkResults[0].frames || []) {
        for (const act of f.actions) {
          if (act.action === 'TURN') turnedIds.add(act.id);
          if (act.action === 'MOVE' || act.action === 'TURN') activeIds.add(act.id);
        }
      }
      for (const ev of sim.eventLog || []) for (const id of ev.arrows || []) activeIds.add(id);
      if (activeIds.size < arrows.length) continue;
      if (!ccwIds.every((id) => turnedIds.has(id))) continue;

      stats.simOk++;

      const symTargetSets = extractSymmetricTargetSets(sim.finalArrows, T);
      if (symTargetSets.length === 0) continue;
      stats.symTargets++;

      for (const targets of symTargetSets) {
        if (targets.length < 2) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 40 || quick.nearMissCount < 3) continue;
        stats.unique++;

        const pruned = pruneSymmetricEdges(cand, T, 60000);
        if (!pruned) continue;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) {
          const w = (full0.evaluation?.warnings || []).join(';');
          stats[`w_${w.slice(0, 26)}`] = (stats[`w_${w.slice(0, 26)}`] || 0) + 1;
          continue;
        }
        if (!full0.symmetry.symmetric) {
          stats.failSym = (stats.failSym || 0) + 1;
          continue;
        }
        if (!full0.ccw.hasCCW || !full0.ccw.allEssential) {
          stats.failCCW = (stats.failCCW || 0) + 1;
          continue;
        }
        if (full0.keyhole.hasP3 && !full0.keyhole.essential) {
          stats.failP3 = (stats.failP3 || 0) + 1;
          continue;
        }
        if (full0.audit.redundantInternalEdgeWalls.length > 0) {
          stats.failRedEdge = (stats.failRedEdge || 0) + 1;
          continue;
        }
        if (full0.cellWalls.redundantCellWalls.length > 0) {
          stats.failRedWall = (stats.failRedWall || 0) + 1;
          continue;
        }
        if (!full0.arrowAct.allActive) {
          stats.failInactive = (stats.failInactive || 0) + 1;
          continue;
        }

        const noLeak = arrows.length > targets.length || (full0.wakeExact !== null && full0.wakeExact > 4);
        if (!noLeak) {
          stats.failLeak = (stats.failLeak || 0) + 1;
          continue;
        }

        const evs = full0.solution.events;
        const req = [];
        for (const candEv of [
          'CLASH_PARALLEL',
          'CLASH_HEAD_ON',
          'CLASH_CONVERGE',
          'EDGE_WALL_BOUNCE',
          'EARLY_FREEZE_STATUE',
          'STATUE_BOUNCE',
          'OVERLAP_REQUIRED',
        ]) {
          if (evs.includes(candEv)) req.push(candEv);
        }
        pruned.requiredEvents = req.slice(0, 3);

        const full = fullVerifyCandidate(pruned);
        if (!full.pass) continue;

        const sig = JSON.stringify({ rows, cols, w: pruned.walls, ew: pruned.edgeWalls, t: pruned.targets, a: pruned.arrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          (evs.includes('CLASH_PARALLEL') ? 45 : 0) +
          (evs.includes('EDGE_WALL_BOUNCE') ? 22 : 0) +
          full.audit.couplingDepth * 10 +
          Math.min(30, full.audit.nearMissCount) +
          (full.keyhole.hasP3 ? 12 : 0) +
          (pruned.scraps.some((s) => s.id.startsWith('Plus')) ? 10 : 0) +
          full.symmetry.symmetries.length * 8 +
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 7 ? 12 : 6);

        found.push({ level: pruned, full, score, symKind: full.symmetry.symmetries.join('+') });
        accepted = true;
        break;
      }
    }
  }

  console.log('  S1 funnel:', stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

function mineS2(rng, budgetTrials = 90000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, symTargets: 0, unique: 0, verified: 0 };

  const gridChoices = [
    [4, 4],
    [4, 5],
    [5, 5],
  ];

  const gelPairs = [
    ['S2', 'S2'],
    ['H3', 'H3'],
    ['V3', 'V3'],
    ['H2', 'H2'],
    ['V2', 'V2'],
    ['Rect2x3', 'Rect2x3'],
    ['Rect3x2', 'Rect3x2'],
    ['Plus', 'Plus'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 16; t++) {
    const [rows, cols] = pick(rng, gridChoices);
    const symKind = pick(rng, ['LR', 'TB', 'ROT180']);
    const T = makeTransform(symKind, rows, cols);
    const isSwitch = (symKind === 'LR' || symKind === 'TB') && rng() < 0.45;

    const walls = [];
    const wRoll = rng();
    if (wRoll < 0.18 && cols % 2 === 1 && symKind === 'LR') {
      walls.push([Math.floor(rng() * rows), Math.floor(cols / 2)]);
    } else if (wRoll < 0.18 && rows % 2 === 1 && symKind === 'TB') {
      walls.push([Math.floor(rows / 2), Math.floor(rng() * cols)]);
    } else if (wRoll < 0.25) {
      const wr = Math.floor(rng() * rows);
      const wc = Math.floor(rng() * Math.ceil(cols / 2));
      walls.push([wr, wc], T.cell(wr, wc));
    }
    const cleanWalls = dedupeCoords(walls);
    const wallSet = new Set(cleanWalls.map(([r, c]) => `${r},${c}`));

    const edgeWalls = [];
    const eRoll = rng();
    if (eRoll < 0.35 && symKind === 'LR' && cols % 2 === 0) {
      edgeWalls.push([Math.floor(rng() * rows), cols / 2, 'V']);
    } else if (eRoll < 0.35 && symKind === 'LR' && cols % 2 === 1) {
      edgeWalls.push([1 + Math.floor(rng() * (rows - 1)), Math.floor(cols / 2), 'H']);
    } else if (eRoll < 0.35 && symKind === 'TB' && rows % 2 === 0) {
      edgeWalls.push([rows / 2, Math.floor(rng() * cols), 'H']);
    } else if (eRoll < 0.45) {
      if (rng() < 0.5) {
        const er = 1 + Math.floor(rng() * (rows - 1));
        const ec = Math.floor(rng() * cols);
        edgeWalls.push([er, ec, 'H'], T.edge(er, ec, 'H'));
      } else {
        const er = Math.floor(rng() * rows);
        const ec = 1 + Math.floor(rng() * (cols - 1));
        edgeWalls.push([er, ec, 'V'], T.edge(er, ec, 'V'));
      }
    }
    const cleanEdges = dedupeEdges(edgeWalls);

    if (isSwitch) {
      const shapeKey = pick(rng, ['S2', 'H3', 'Rect2x3', 'Plus']);
      const shape = SYM_SHAPES[shapeKey];
      const anchors = getAnchors(rows, cols, shape);
      if (anchors.length === 0) continue;
      const a0 = pick(rng, anchors);
      const mappedCells = shape.map(([dr, dc]) => T.cell(a0[0] + dr, a0[1] + dc));
      const minR = Math.min(...mappedCells.map(([r]) => r));
      const minC = Math.min(...mappedCells.map(([, c]) => c));
      const a1 = [minR, minC];
      if (a0[0] === a1[0] && a0[1] === a1[1]) continue;

      const scraps = [
        mkScrap(`Red_${shapeKey}`, shapeKey, 'red', a0),
        mkScrap(`Blue_${shapeKey}`, shapeKey, 'blue', a1),
      ];
      const rSet = new Set(shape.map(([dr, dc]) => `${a0[0] + dr},${a0[1] + dc}`));
      const bSet = new Set(shape.map(([dr, dc]) => `${a1[0] + dr},${a1[1] + dc}`));
      const pocket = [...rSet].filter((k) => bSet.has(k) && !wallSet.has(k)).map((k) => k.split(',').map(Number));
      const rOnly = [...rSet].filter((k) => !bSet.has(k) && !wallSet.has(k)).map((k) => k.split(',').map(Number));
      const bOnly = [...bSet].filter((k) => !rSet.has(k) && !wallSet.has(k)).map((k) => k.split(',').map(Number));
      if (pocket.length === 0 || rOnly.length === 0 || bOnly.length === 0) continue;

      let accepted = false;
      for (let sTry = 0; sTry < 10 && !accepted; sTry++) {
        const dir0 = pick(rng, DIRS);
        const dir1 = T.dir(dir0);
        const pCell = pick(rng, pocket);
        const rCell = pick(rng, rOnly);
        const bCell = pick(rng, bOnly);
        if (`${rCell}` === `${bCell}` || `${pCell}` === `${rCell}` || `${pCell}` === `${bCell}`) continue;

        const trayArrows = [
          { id: 'A1', dir: dir0, turn: 'CW', color: 'red' },
          { id: 'A2', dir: dir1, turn: 'CW', color: 'blue' },
          { id: 'A3', dir: symKind === 'TB' ? (rng() < 0.5 ? 'L' : 'R') : (rng() < 0.5 ? 'U' : 'D'), turn: 'CW', color: 'black' },
        ];
        const placedArrows = [
          { ...trayArrows[0], r: rCell[0], c: rCell[1] },
          { ...trayArrows[1], r: bCell[0], c: bCell[1] },
          { ...trayArrows[2], r: pCell[0], c: pCell[1] },
        ];

        const draft = {
          id: 'tmp',
          chapter: 7,
          title: 'Dichroic',
          role: 'exam',
          mode: 'switcheroo',
          rows,
          cols,
          blinks: 1,
          walls: cleanWalls,
          edgeWalls: cleanEdges,
          targets: [],
          scraps,
          trayArrows,
          requiredEvents: [],
        };

        const sim = simulateLevel(draft, { placedArrows, recordFrames: true });
        if (sim.status !== 'SETTLED') continue;
        if (sim.ticks < 5 || sim.ticks > 8) continue;
        if (!sim.events.includes('OPAQUE_POCKET_WAKE')) continue;
        if (detectOpticalMechanics(draft, { placedArrows }).mechs.length < 2) continue;
        stats.simOk++;

        const startSet = new Set(placedArrows.map((a) => `${a.r},${a.c}`));
        const validFinals = sim.finalArrows.filter((a) => !startSet.has(`${a.r},${a.c}`));
        const symTargetSets = extractSymmetricTargetSets(validFinals, T);
        if (symTargetSets.length === 0) continue;
        stats.symTargets++;

        for (const targets of symTargetSets) {
          if (targets.length < 2) continue;
          const cand = { ...draft, targets };
          const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
          if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
          if (quick.totalPlacements < 40 || quick.nearMissCount < 2) continue;
          stats.unique++;

          const pruned = pruneSymmetricEdges(cand, T, 60000);
          if (!pruned) continue;

          const full0 = fullVerifyCandidate(pruned);
          if (!full0.pass) {
            const w = (full0.evaluation?.warnings || []).join(';');
            stats[`sw_w_${w.slice(0, 22)}`] = (stats[`sw_w_${w.slice(0, 22)}`] || 0) + 1;
            continue;
          }
          if (!full0.symmetry.symmetric) {
            stats.swFailSym = (stats.swFailSym || 0) + 1;
            continue;
          }
          if (full0.opticalMechs.length < 2) {
            stats.swFailOpt = (stats.swFailOpt || 0) + 1;
            continue;
          }
          if (full0.optics.opaqueWins !== 0) {
            stats.swFailOpaq = (stats.swFailOpaq || 0) + 1;
            continue;
          }
          if (full0.optics.colorSwapWins !== 0) {
            stats.swFailSwap = (stats.swFailSwap || 0) + 1;
            continue;
          }
          if (full0.audit.redundantInternalEdgeWalls.length > 0 || full0.cellWalls.redundantCellWalls.length > 0) {
            stats.swFailRedW = (stats.swFailRedW || 0) + 1;
            continue;
          }
          if (!full0.arrowAct.allActive) continue;

          const evs = full0.solution.events;
          const req = ['OPAQUE_POCKET_WAKE'];
          for (const ce of ['SHARED_GEL_STATUE', 'SINGLE_GEL_BRAKE_BLACK', 'EDGE_WALL_BOUNCE']) {
            if (evs.includes(ce)) req.push(ce);
          }
          pruned.requiredEvents = req.slice(0, 3);

          const full = fullVerifyCandidate(pruned);
          if (!full.pass) continue;

          const sig = JSON.stringify({ m: 'sw', rows, cols, w: pruned.walls, ew: pruned.edgeWalls, t: pruned.targets, s: pruned.scraps });
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          stats.verified++;

          const score =
            full.opticalMechs.length * 20 +
            (evs.includes('OPAQUE_POCKET_WAKE') ? 22 : 0) +
            (evs.includes('EDGE_WALL_BOUNCE') ? 18 : 0) +
            full.audit.couplingDepth * 10 +
            Math.min(30, full.audit.nearMissCount) +
            20;

          found.push({ level: pruned, full, score, symKind: full.symmetry.symmetries.join('+') });
          accepted = true;
          break;
        }
      }
      continue;
    }

    // Standard mode: Symmetric arrows (Red+Blue mirrored pair + Black) + identical Red & Blue gels
    const arrows = [];
    const usedCells = new Set(wallSet);

    let pair0Ok = false;
    for (let tries = 0; tries < 10 && !pair0Ok; tries++) {
      const r = Math.floor(rng() * rows);
      const c = Math.floor(rng() * cols);
      const [tr, tc] = T.cell(r, c);
      if (r === tr && c === tc) continue;
      if (usedCells.has(`${r},${c}`) || usedCells.has(`${tr},${tc}`)) continue;

      const dir = pick(rng, DIRS);
      const tDir = T.dir(dir);
      usedCells.add(`${r},${c}`);
      usedCells.add(`${tr},${tc}`);

      arrows.push({ id: 'R1', r, c, dir, turn: 'CW', color: 'red' });
      arrows.push({ id: 'B1', r: tr, c: tc, dir: tDir, turn: 'CW', color: 'blue' });
      pair0Ok = true;
    }
    if (!pair0Ok) continue;

    if (symKind === 'LR' && cols % 2 === 1 && rng() < 0.7) {
      const cr = Math.floor(rng() * rows);
      const cc = Math.floor(cols / 2);
      if (!usedCells.has(`${cr},${cc}`)) {
        usedCells.add(`${cr},${cc}`);
        arrows.push({ id: 'K1', r: cr, c: cc, dir: rng() < 0.5 ? 'U' : 'D', turn: 'CW', color: 'black' });
      }
    }

    if (arrows.length === 2 || rng() < 0.4) {
      for (let tries = 0; tries < 10; tries++) {
        const r = Math.floor(rng() * rows);
        const c = Math.floor(rng() * cols);
        const [tr, tc] = T.cell(r, c);
        if (r === tr && c === tc) continue;
        if (usedCells.has(`${r},${c}`) || usedCells.has(`${tr},${tc}`)) continue;
        const dir = pick(rng, DIRS);
        const tDir = T.dir(dir);
        usedCells.add(`${r},${c}`);
        usedCells.add(`${tr},${tc}`);
        arrows.push({ id: `K${arrows.length + 1}`, r, c, dir, turn: 'CW', color: 'black' });
        arrows.push({ id: `K${arrows.length + 1}`, r: tr, c: tc, dir: tDir, turn: 'CW', color: 'black' });
        break;
      }
    }

    const combo = pick(rng, gelPairs);
    const scraps = combo.map((k, idx) =>
      mkScrap(idx === 0 ? `Red_${k}` : `Blue_${k}`, k, idx === 0 ? 'red' : 'blue')
    );
    const anchorLists = scraps.map((s) => getAnchors(rows, cols, s.shape));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const space = anchorLists.reduce((a, b) => a * b.length, 1);
    if (space < 40 || space > 12000) continue;

    const draft = {
      id: 'tmp',
      chapter: 7,
      title: 'Mirror',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls: cleanWalls,
      edgeWalls: cleanEdges,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    let accepted = false;
    for (let sTry = 0; sTry < 16 && !accepted; sTry++) {
      const bp = [anchorLists.map((list) => pick(rng, list))];
      const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 8) continue;
      if (detectOpticalMechanics(draft, { blinkPlacements: bp }).mechs.length < 2) continue;
      stats.simOk++;

      const symTargetSets = extractSymmetricTargetSets(sim.finalArrows, T);
      if (symTargetSets.length === 0) continue;
      stats.symTargets++;

      for (const targets of symTargetSets) {
        if (targets.length < 2) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 40 || quick.nearMissCount < 2) continue;
        stats.unique++;

        const pruned = pruneSymmetricEdges(cand, T, 60000);
        if (!pruned) continue;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) {
          const w = (full0.evaluation?.warnings || []).join(';');
          stats[`st_w_${w.slice(0, 22)}`] = (stats[`st_w_${w.slice(0, 22)}`] || 0) + 1;
          continue;
        }
        if (!full0.symmetry.symmetric) {
          stats.stFailSym = (stats.stFailSym || 0) + 1;
          continue;
        }
        if (full0.opticalMechs.length < 2) {
          stats.stFailOpt = (stats.stFailOpt || 0) + 1;
          continue;
        }
        if (full0.optics.opaqueWins !== 0) {
          stats.stFailOpaq = (stats.stFailOpaq || 0) + 1;
          continue;
        }
        const winBP = full0.solution.blinkPlacements[0];
        const swappedBP = [winBP[1], winBP[0], ...winBP.slice(2)];
        const swappedSim = simulateLevel(pruned, { blinkPlacements: [swappedBP] });
        if (swappedSim.won) {
          stats.stFailSwap = (stats.stFailSwap || 0) + 1;
          continue;
        }

        if (full0.audit.redundantInternalEdgeWalls.length > 0 || full0.cellWalls.redundantCellWalls.length > 0) {
          stats.stFailRedW = (stats.stFailRedW || 0) + 1;
          continue;
        }
        if (!full0.arrowAct.allActive) {
          stats.stFailInact = (stats.stFailInact || 0) + 1;
          continue;
        }

        const evs = full0.solution.events;
        const req = [];
        for (const candEv of [
          'OPAQUE_POCKET_WAKE',
          'SHARED_GEL_STATUE',
          'SINGLE_GEL_BRAKE_BLACK',
          'EDGE_WALL_BOUNCE',
          'OVERLAP_REQUIRED',
        ]) {
          if (evs.includes(candEv)) req.push(candEv);
        }
        pruned.requiredEvents = req.slice(0, 3);

        const full = fullVerifyCandidate(pruned);
        if (!full.pass) continue;

        const sig = JSON.stringify({ rows, cols, w: pruned.walls, ew: pruned.edgeWalls, t: pruned.targets, a: pruned.arrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          full.opticalMechs.length * 18 +
          (evs.includes('OPAQUE_POCKET_WAKE') ? 20 : 0) +
          (evs.includes('EDGE_WALL_BOUNCE') ? 18 : 0) +
          full.audit.couplingDepth * 10 +
          Math.min(30, full.audit.nearMissCount) +
          full.symmetry.symmetries.length * 8 +
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 7 ? 12 : 6);

        found.push({ level: pruned, full, score, symKind: full.symmetry.symmetries.join('+') });
        accepted = true;
        break;
      }
    }
  }

  console.log('  S2 funnel:', stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

const t0 = performance.now();
console.log('Mining S1 (Extreme Symmetry #1: Chirality Break)...');
const s1List = mineS1(makeRng(202612311), 50000);
console.log(`  Found ${s1List.length} verified S1 candidates in ${((performance.now() - t0) / 1000).toFixed(2)}s`);

const t1 = performance.now();
console.log('Mining S2 (Extreme Symmetry #2: Color-Swap Optics)...');
const s2List = mineS2(makeRng(202612312), 55000);
console.log(`  Found ${s2List.length} verified S2 candidates in ${((performance.now() - t1) / 1000).toFixed(2)}s`);

function summarize(tag, list) {
  console.log(`\n=== TOP ${tag} ===`);
  for (const item of list.slice(0, 6)) {
    const { level: l, full: f, score, symKind } = item;
    console.log(
      `score=${score} | ${l.rows}x${l.cols} sym=${symKind} | |S|=${f.audit.totalPlacements} ticks=${f.audit.minTicks} nm=${f.audit.nearMissCount} depth=${f.audit.couplingDepth} opt=[${f.opticalMechs.join(',')}] swapWins=${f.optics.colorSwapWins ?? '-'} allCW=${f.ccw.allCWWins ?? '-'} | evs=[${f.solution.events.join(',')}]`
    );
    console.log(formatAsciiBoard(l));
    console.log(`  Sol: ${f.solution.placementText}`);
    console.log(`  Trace: ${f.solution.traceText}`);
  }
}

summarize('S1', s1List);
summarize('S2', s2List);

const scratchDir =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/73cbdcf9-0e27-4ee0-928a-37dbf6d64156/scratch';
fs.mkdirSync(scratchDir, { recursive: true });
fs.writeFileSync(
  path.join(scratchDir, 'symmetry.json'),
  JSON.stringify(
    {
      S1: s1List.slice(0, 10).map((x) => ({ score: x.score, symKind: x.symKind, level: x.level })),
      S2: s2List.slice(0, 10).map((x) => ({ score: x.score, symKind: x.symKind, level: x.level })),
    },
    null,
    2
  )
);
