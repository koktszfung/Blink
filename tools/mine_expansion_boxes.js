#!/usr/bin/env node
/**
 * Miner 3: Clockwork Boxes (Slots B1, B2, B3)
 * All 3 slots feature a fully sealed outer perimeter (isPerimeterSealed === true, offBoardCount === 0).
 * - B1: Micro 3x3 (switcheroo 3-4 arrows OR standard 2-blink), >=2 perim sides hit, CW/CCW, 5-9 ticks, loopCount > 0, |S| >= 30
 * - B2: 4x4 Optics (standard 1-2 blinks OR switcheroo), Red+Blue gels, >=2 perim sides, >=2 optical events, 5-9 ticks, loopCount > 0, nm >= 6, |S| >= 60
 * - B3: 4x4 Chambered (standard 2-blink OR switcheroo), sealed perimeter + 1-3 load-bearing internal edge walls, CW/CCW, >=2 perim sides + internal edge hit, 5-9 ticks, nm >= 8, |S| >= 60
 */

import fs from 'node:fs';
import path from 'node:path';
import { edgeWallKey, getPerimeterEdgeWalls, isPerimeterEdgeWall, simulateLevel } from '../src/engine.js';
import { auditInternalEdgeWalls, formatAsciiBoard, runSearch } from '../src/solver_core.js';
import { detectOpticalMechanics, fullVerifyCandidate, makeRng, pick, shuffle } from './expansion_audit.js';

const BOX_SHAPES = {
  S1: [[0, 0]],
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BL: [[0, 0], [1, 0], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4_U: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
};

const DIRS = ['U', 'R', 'D', 'L'];

function mkScrap(id, shapeKey, kind = 'opaque', pinnedAt = undefined) {
  const s = { id, kind, shape: BOX_SHAPES[shapeKey].map(([r, c]) => [r, c]) };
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

function countPerimSidesHit(rows, cols, eventLog) {
  const sides = new Set();
  for (const ev of eventLog || []) {
    if (ev.event !== 'EDGE_WALL_BOUNCE' || !ev.edge) continue;
    const [r, c, o] = ev.edge;
    if (o === 'H' && r === 0) sides.add('T');
    else if (o === 'H' && r === rows) sides.add('B');
    else if (o === 'V' && c === 0) sides.add('L');
    else if (o === 'V' && c === cols) sides.add('R');
  }
  return sides.size;
}

function pruneRedundantInternalEdgesKeepPerim(level, maxStates = 65000) {
  let cur = { ...level, edgeWalls: [...(level.edgeWalls || [])] };
  let changed = true;
  while (changed) {
    changed = false;
    const baseRes = runSearch(cur, { maxStates });
    if (baseRes.aborted || baseRes.rawSolutions !== 1 || baseRes.uniqueEffectiveSolutions !== 1) return null;
    const ea = auditInternalEdgeWalls(cur, { baseResult: baseRes, maxStates });
    if (ea.redundantInternalEdgeWalls.length > 0) {
      const dropKey = edgeWallKey(...ea.redundantInternalEdgeWalls[0]);
      cur = {
        ...cur,
        edgeWalls: cur.edgeWalls.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== dropKey),
      };
      changed = true;
    }
  }
  return cur;
}

function checkSimActivity(sim, arrows) {
  const activeIds = new Set();
  const turnedIds = new Set();
  for (const br of sim.blinkResults || []) {
    for (const f of br.frames || []) {
      for (const act of f.actions) {
        if (act.action === 'MOVE' || act.action === 'TURN') activeIds.add(act.id);
        if (act.action === 'TURN') turnedIds.add(act.id);
      }
    }
  }
  for (const ev of sim.eventLog || []) {
    for (const id of ev.arrows || []) activeIds.add(id);
  }
  if (activeIds.size < arrows.length) return false;
  for (const a of arrows) {
    if (a.turn === 'CCW' && !turnedIds.has(a.id)) return false;
  }
  return true;
}

// =====================================================================
// SLOT B1: Micro 3x3 Clockwork Box (Switcheroo & Standard 2-Blink)
// =====================================================================
function mineB1(rng, budgetTrials = 2000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, verified: 0 };
  const rows = 3;
  const cols = 3;
  const perim = getPerimeterEdgeWalls(3, 3);
  const allCells = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) allCells.push([r, c]);

  const pinCombos = [
    ['S2'],
    ['L3_TL'],
    ['L3_BR'],
    ['H3', 'V2'],
    ['H2', 'V2'],
    ['L3_BL', 'H2'],
    ['S2', 'H2'],
    ['Plus'],
    ['T4_U'],
  ];

  // Part A: 3x3 Switcheroo (3 or 4 arrows, CW + CCW)
  for (let t = 0; t < budgetTrials && found.length < 10; t++) {
    const combo = pick(rng, pinCombos);
    const scraps = combo.map((k, i) => mkScrap(`${k}_${i + 1}`, k, 'opaque', pick(rng, getAnchors(3, 3, BOX_SHAPES[k]))));
    const numArrows = rng() < 0.75 ? 3 : 4;

    let accepted = false;
    for (let sTry = 0; sTry < 5 && !accepted; sTry++) {
      const startCells = shuffle(rng, allCells).slice(0, numArrows);
      const trayArrows = [];
      const placedArrows = [];
      for (let i = 0; i < numArrows; i++) {
        const id = `A${i + 1}`;
        const dir = pick(rng, DIRS);
        const turn = i === 0 ? 'CW' : i === 1 ? 'CCW' : rng() < 0.5 ? 'CW' : 'CCW';
        trayArrows.push({ id, dir, turn, color: 'black' });
        placedArrows.push({ id, r: startCells[i][0], c: startCells[i][1], dir, turn, color: 'black' });
      }

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Watchbox',
        role: 'exam',
        mode: 'switcheroo',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls: perim,
        targets: [],
        scraps,
        trayArrows,
        requiredEvents: [],
      };

      const sim = simulateLevel(draft, { placedArrows, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 9) continue;
      if (countPerimSidesHit(3, 3, sim.eventLog) < 2) continue;
      if (!checkSimActivity(sim, placedArrows)) continue;
      stats.simOk++;

      const startSet = new Set(startCells.map(([r, c]) => `${r},${c}`));
      const validFinals = sim.finalArrows.filter((a) => !startSet.has(`${a.r},${a.c}`));
      if (validFinals.length < 2) continue;

      const targetSets = [];
      if (validFinals.length >= 2) targetSets.push(validFinals.slice(0, 2).map((a) => [a.r, a.c]));
      if (validFinals.length >= 3) targetSets.push(validFinals.slice(0, 3).map((a) => [a.r, a.c]));

      for (const targets of targetSets) {
        const tKeys = new Set(targets.map(([r, c]) => `${r},${c}`));
        if (tKeys.size !== targets.length) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 40000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.totalPlacements < 30 || quick.offBoardCount !== 0 || quick.loopCount === 0) continue;
        if (quick.nearMissCount < 3) continue;
        stats.unique++;

        const full0 = fullVerifyCandidate(cand);
        if (!full0.pass) continue;
        if (full0.audit.distinctPerimeterSidesHit < 2) continue;
        if (!full0.ccw.hasCCW || !full0.ccw.allEssential) continue;
        if (!full0.arrowAct.allActive) continue;

        const evs = full0.solution.events;
        const req = ['PERIMETER_WALL_BOUNCE'];
        for (const ce of ['CLASH_PARALLEL', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE']) {
          if (evs.includes(ce)) req.push(ce);
        }
        cand.requiredEvents = req.slice(0, 3);

        const full = fullVerifyCandidate(cand);
        if (!full.pass) continue;

        const sig = JSON.stringify({ m: 'sw', t: cand.targets, s: cand.scraps, ta: cand.trayArrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          full.audit.distinctPerimeterSidesHit * 14 +
          full.audit.couplingDepth * 12 +
          Math.min(35, full.audit.nearMissCount) +
          Math.min(20, Math.floor(full.audit.loopCount / 3)) +
          (evs.includes('CLASH_PARALLEL') ? 22 : evs.includes('CLASH_HEAD_ON') || evs.includes('CLASH_CONVERGE') ? 15 : 0) +
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 14 : 6);

        found.push({ level: cand, full, score });
        accepted = true;
        break;
      }
    }
  }

  // Part B: 3x3 Standard 2-Blink (2 scraps, 2-3 arrows, CW + CCW)
  const stdCombos = [
    ['H2', 'V2'],
    ['H2', 'S1'],
    ['L3_TL', 'S1'],
    ['L3_BR', 'H2'],
    ['S2', 'S1'],
    ['H3', 'V2'],
  ];
  for (let t = 0; t < 4000 && found.length < 16; t++) {
    const combo = pick(rng, stdCombos);
    const scraps = combo.map((k, i) => mkScrap(`${k}_${i + 1}`, k, 'opaque'));
    const anchorLists = scraps.map((s) => getAnchors(3, 3, s.shape));
    const singleSpace = anchorLists.reduce((a, b) => a * b.length, 1);
    if (singleSpace * singleSpace < 30 || singleSpace * singleSpace > 20000) continue;

    const numArrows = rng() < 0.65 ? 2 : 3;
    const startCells = shuffle(rng, allCells).slice(0, numArrows);
    const arrows = startCells.map(([r, c], i) => ({
      id: String.fromCharCode(65 + i),
      r,
      c,
      dir: pick(rng, DIRS),
      turn: i === 0 ? 'CW' : 'CCW',
      color: 'black',
    }));

    const draft = {
      id: 'tmp',
      chapter: 7,
      title: 'Escapement',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls: [],
      edgeWalls: perim,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    let accepted = false;
    for (let sTry = 0; sTry < 5 && !accepted; sTry++) {
      const bp = [
        anchorLists.map((l) => pick(rng, l)),
        anchorLists.map((l) => pick(rng, l)),
      ];
      const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 9) continue;
      if (sim.blinkResults[0].ticks === 0 || sim.blinkResults[0].events.length === 0) continue;
      if (sim.blinkResults[1].ticks === 0) continue;
      if (countPerimSidesHit(3, 3, sim.eventLog) < 2) continue;
      if (!checkSimActivity(sim, arrows)) continue;

      const targets = sim.finalArrows.slice(0, 2).map((a) => [a.r, a.c]);
      if (new Set(targets.map(([r, c]) => `${r},${c}`)).size !== targets.length) continue;

      const cand = { ...draft, targets };
      const quick = runSearch(cand, { computeMetrics: true, maxStates: 40000 });
      if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
      if (quick.offBoardCount !== 0 || quick.loopCount === 0 || quick.fewerBlinkWins > 0) continue;
      if (quick.nearMissCount < 3) continue;

      const full0 = fullVerifyCandidate(cand);
      if (!full0.pass) continue;
      if (full0.audit.distinctPerimeterSidesHit < 2) continue;
      if (!full0.ccw.hasCCW || !full0.ccw.allEssential) continue;
      if (!full0.doubleBlink || full0.doubleBlink.uniqB1 < 4 || !full0.doubleBlink.b1HasRealEvent) continue;
      if (!full0.arrowAct.allActive) continue;

      const evs = full0.solution.events;
      const req = ['PERIMETER_WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'];
      if (evs.includes('OVERLAP_REQUIRED')) req.push('OVERLAP_REQUIRED');
      cand.requiredEvents = req;

      const full = fullVerifyCandidate(cand);
      if (!full.pass) continue;

      const sig = JSON.stringify({ m: 'std2', t: cand.targets, a: cand.arrows, s: cand.scraps.map((x) => x.id) });
      if (seenSig.has(sig)) continue;
      seenSig.add(sig);

      const score =
        full.audit.distinctPerimeterSidesHit * 14 +
        full.audit.couplingDepth * 12 +
        Math.min(35, full.audit.nearMissCount) +
        (full.audit.requiresOverlap ? 12 : 0) +
        (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 14 : 6);

      found.push({ level: cand, full, score });
      accepted = true;
    }
  }

  console.log('  B1 funnel:', stats, 'total:', found.length);
  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// SLOT B2: 4x4 Optics Clockwork Box (Standard 1B/2B & Switcheroo)
// =====================================================================
function mineB2(rng, budgetTrials = 22000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, verified: 0 };
  const rows = 4;
  const cols = 4;
  const perim = getPerimeterEdgeWalls(4, 4);
  const allCells = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) allCells.push([r, c]);

  const gelCombos = [
    ['S2', 'S2'],
    ['H3', 'V3'],
    ['S2', 'H3'],
    ['L3_TL', 'L3_BR'],
    ['L3_BL', 'H3'],
    ['S2', 'L3_TR'],
    ['H3', 'H3'],
    ['T4_U', 'S2'],
    ['S2', 'S2', 'H2'],
    ['H2', 'V2', 'S2'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 12; t++) {
    const isSwitch = rng() < 0.35;
    const combo = pick(rng, gelCombos);

    if (!isSwitch) {
      const scraps = combo.map((k, i) =>
        mkScrap(i === 0 ? `Red_${k}` : i === 1 ? `Blue_${k}` : `Card_${k}`, k, i === 0 ? 'red' : i === 1 ? 'blue' : 'opaque')
      );
      const anchorLists = scraps.map((s) => getAnchors(4, 4, s.shape));
      const space = anchorLists.reduce((a, b) => a * b.length, 1);
      if (space < 60 || space > 15000) continue;

      const numArrows = 3;
      const startCells = shuffle(rng, allCells).slice(0, numArrows);
      const colors = pick(rng, [
        ['black', 'red', 'blue'],
        ['black', 'red', 'red'],
        ['black', 'blue', 'blue'],
      ]);
      const arrows = startCells.map(([r, c], i) => ({
        id: String.fromCharCode(65 + i),
        r,
        c,
        dir: pick(rng, DIRS),
        turn: i === 2 && rng() < 0.45 ? 'CCW' : 'CW',
        color: colors[i],
      }));

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Darkbox',
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls: perim,
        targets: [],
        arrows,
        scraps,
        requiredEvents: [],
      };

      let accepted = false;
      for (let sTry = 0; sTry < 6 && !accepted; sTry++) {
        const bp = [anchorLists.map((l) => pick(rng, l))];
        const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
        if (sim.status !== 'SETTLED') continue;
        if (sim.ticks < 5 || sim.ticks > 9) continue;
        if (countPerimSidesHit(4, 4, sim.eventLog) < 2) continue;
        if (!checkSimActivity(sim, arrows)) continue;
        if (detectOpticalMechanics(draft, { blinkPlacements: bp }).mechs.length < 2) continue;
        stats.simOk++;

        const movedIds = new Set();
        for (const f of sim.blinkResults[0].frames || []) {
          for (const act of f.actions) if (act.action === 'MOVE') movedIds.add(act.id);
        }
        const movedFinals = sim.finalArrows.filter((a) => movedIds.has(a.id));
        if (movedFinals.length < 2) continue;

        const targetSets = [movedFinals.slice(0, 2).map((a) => [a.r, a.c])];
        if (movedFinals.length >= 3) targetSets.push(movedFinals.slice(0, 3).map((a) => [a.r, a.c]));

        for (const targets of targetSets) {
          if (new Set(targets.map(([r, c]) => `${r},${c}`)).size !== targets.length) continue;

          const cand = { ...draft, targets };
          const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
          if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
          if (quick.totalPlacements < 60 || quick.offBoardCount !== 0 || quick.loopCount === 0) continue;
          if (quick.nearMissCount < 6) continue;
          stats.unique++;

          const full0 = fullVerifyCandidate(cand);
          if (!full0.pass) continue;
          if (full0.audit.distinctPerimeterSidesHit < 2) continue;
          if (full0.opticalMechs.length < 2) continue;
          if (full0.optics.opaqueWins !== 0) continue;
          if (full0.ccw.hasCCW && !full0.ccw.allEssential) continue;
          if (!full0.arrowAct.allActive) continue;

          const evs = full0.solution.events;
          const req = ['PERIMETER_WALL_BOUNCE'];
          for (const oe of ['OPAQUE_POCKET_WAKE', 'SHARED_GEL_STATUE', 'SINGLE_GEL_BRAKE_BLACK']) {
            if (evs.includes(oe)) req.push(oe);
          }
          cand.requiredEvents = req.slice(0, 3);

          const full = fullVerifyCandidate(cand);
          if (!full.pass) continue;

          const sig = JSON.stringify({ m: 'std', t: cand.targets, a: cand.arrows, s: cand.scraps.map((x) => x.id) });
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          stats.verified++;

          const score =
            full.audit.distinctPerimeterSidesHit * 14 +
            full.opticalMechs.length * 18 +
            full.audit.couplingDepth * 10 +
            Math.min(40, full.audit.nearMissCount) +
            (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 14 : 6);

          found.push({ level: cand, full, score });
          accepted = true;
          break;
        }
      }
    } else {
      // 4x4 Optics Switcheroo (pinned Red + Blue gels creating opaque pocket)
      const scraps = combo.slice(0, 2).map((k, i) =>
        mkScrap(i === 0 ? `Red_${k}` : `Blue_${k}`, k, i === 0 ? 'red' : 'blue', pick(rng, getAnchors(4, 4, BOX_SHAPES[k])))
      );
      const numArrows = 3;
      let accepted = false;
      for (let sTry = 0; sTry < 6 && !accepted; sTry++) {
        const startCells = shuffle(rng, allCells).slice(0, numArrows);
        const colors = ['black', 'red', 'blue'];
        const trayArrows = [];
        const placedArrows = [];
        for (let i = 0; i < numArrows; i++) {
          const id = `A${i + 1}`;
          const dir = pick(rng, DIRS);
          const turn = i === 2 && rng() < 0.45 ? 'CCW' : 'CW';
          trayArrows.push({ id, dir, turn, color: colors[i] });
          placedArrows.push({ id, r: startCells[i][0], c: startCells[i][1], dir, turn, color: colors[i] });
        }
        const draft = {
          id: 'tmp',
          chapter: 7,
          title: 'Lensbox',
          role: 'exam',
          mode: 'switcheroo',
          rows,
          cols,
          blinks: 1,
          walls: [],
          edgeWalls: perim,
          targets: [],
          scraps,
          trayArrows,
          requiredEvents: [],
        };

        const sim = simulateLevel(draft, { placedArrows, recordFrames: true });
        if (sim.status !== 'SETTLED') continue;
        if (sim.ticks < 5 || sim.ticks > 9) continue;
        if (countPerimSidesHit(4, 4, sim.eventLog) < 2) continue;
        if (!checkSimActivity(sim, placedArrows)) continue;
        if (detectOpticalMechanics(draft, { placedArrows }).mechs.length < 2) continue;
        stats.simOk++;

        const startSet = new Set(startCells.map(([r, c]) => `${r},${c}`));
        const validFinals = sim.finalArrows.filter((a) => !startSet.has(`${a.r},${a.c}`));
        if (validFinals.length < 2) continue;

        const targetSets = [validFinals.slice(0, 2).map((a) => [a.r, a.c])];
        if (validFinals.length >= 3) targetSets.push(validFinals.slice(0, 3).map((a) => [a.r, a.c]));

        for (const targets of targetSets) {
          if (new Set(targets.map(([r, c]) => `${r},${c}`)).size !== targets.length) continue;
          const cand = { ...draft, targets };
          const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
          if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
          if (quick.totalPlacements < 60 || quick.offBoardCount !== 0 || quick.loopCount === 0) continue;
          if (quick.nearMissCount < 6) continue;
          stats.unique++;

          const full0 = fullVerifyCandidate(cand);
          if (!full0.pass) continue;
          if (full0.audit.distinctPerimeterSidesHit < 2) continue;
          if (full0.opticalMechs.length < 2) continue;
          if (full0.optics.opaqueWins !== 0) continue;
          if (full0.ccw.hasCCW && !full0.ccw.allEssential) continue;
          if (!full0.arrowAct.allActive) continue;

          const evs = full0.solution.events;
          const req = ['PERIMETER_WALL_BOUNCE'];
          for (const oe of ['OPAQUE_POCKET_WAKE', 'SHARED_GEL_STATUE', 'SINGLE_GEL_BRAKE_BLACK']) {
            if (evs.includes(oe)) req.push(oe);
          }
          cand.requiredEvents = req.slice(0, 3);

          const full = fullVerifyCandidate(cand);
          if (!full.pass) continue;

          const sig = JSON.stringify({ m: 'sw', t: cand.targets, s: cand.scraps, ta: cand.trayArrows });
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          stats.verified++;

          const score =
            full.audit.distinctPerimeterSidesHit * 14 +
            full.opticalMechs.length * 18 +
            full.audit.couplingDepth * 10 +
            Math.min(40, full.audit.nearMissCount) +
            (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 14 : 6);

          found.push({ level: cand, full, score });
          accepted = true;
          break;
        }
      }
    }
  }

  console.log('  B2 funnel:', stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// SLOT B3: 4x4 Chambered Clockwork Box (Sealed + 1-3 load-bearing internal edge walls)
// =====================================================================
function mineB3(rng, budgetTrials = 18000) {
  const found = [];
  const seenSig = new Set();
  const stats = { simOk: 0, unique: 0, verified: 0 };
  const rows = 4;
  const cols = 4;
  const perim = getPerimeterEdgeWalls(4, 4);
  const allCells = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) allCells.push([r, c]);

  const allInternalEdges = [];
  for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) allInternalEdges.push([r, c, 'H']);
  for (let r = 0; r < 4; r++) for (let c = 1; c < 4; c++) allInternalEdges.push([r, c, 'V']);

  const std2BCombos = [
    ['H3', 'V3'],
    ['S2', 'L3_TL'],
    ['S2', 'L3_BR'],
    ['H3', 'S2'],
    ['V3', 'L3_BL'],
    ['H2', 'S2'],
    ['H2', 'V2'],
    ['T4_U', 'H2'],
  ];

  const swPinCombos = [
    ['S2', 'H3'],
    ['L3_TL', 'L3_BR'],
    ['Plus'],
    ['T4_U', 'H2'],
    ['S2', 'S2'],
    ['H3', 'V3'],
  ];

  for (let t = 0; t < budgetTrials && found.length < 12; t++) {
    const isSwitch = rng() < 0.55;
    const numInt = 1 + Math.floor(rng() * 3); // 1-3 internal edges
    const intEdges = shuffle(rng, allInternalEdges).slice(0, numInt);
    const edgeWalls = [...perim, ...intEdges];

    if (isSwitch) {
      const combo = pick(rng, swPinCombos);
      const scraps = combo.map((k, i) => mkScrap(`${k}_${i + 1}`, k, 'opaque', pick(rng, getAnchors(4, 4, BOX_SHAPES[k]))));
      const numArrows = 3;

      let accepted = false;
      for (let sTry = 0; sTry < 5 && !accepted; sTry++) {
        const startCells = shuffle(rng, allCells).slice(0, numArrows);
        const trayArrows = [];
        const placedArrows = [];
        for (let i = 0; i < numArrows; i++) {
          const id = `A${i + 1}`;
          const dir = pick(rng, DIRS);
          const turn = i === 0 ? 'CW' : i === 1 ? 'CCW' : rng() < 0.5 ? 'CW' : 'CCW';
          trayArrows.push({ id, dir, turn, color: 'black' });
          placedArrows.push({ id, r: startCells[i][0], c: startCells[i][1], dir, turn, color: 'black' });
        }

        const draft = {
          id: 'tmp',
          chapter: 7,
          title: 'Chamber',
          role: 'exam',
          mode: 'switcheroo',
          rows,
          cols,
          blinks: 1,
          walls: [],
          edgeWalls,
          targets: [],
          scraps,
          trayArrows,
          requiredEvents: [],
        };

        const sim = simulateLevel(draft, { placedArrows, recordFrames: true });
        if (sim.status !== 'SETTLED') continue;
        if (sim.ticks < 5 || sim.ticks > 9) continue;
        if (countPerimSidesHit(4, 4, sim.eventLog) < 2) continue;
        const hitInternal = sim.eventLog.some(
          (e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && !isPerimeterEdgeWall(4, 4, e.edge[0], e.edge[1], e.edge[2])
        );
        if (!hitInternal) continue;
        if (!checkSimActivity(sim, placedArrows)) continue;
        stats.simOk++;

        const startSet = new Set(startCells.map(([r, c]) => `${r},${c}`));
        const validFinals = sim.finalArrows.filter((a) => !startSet.has(`${a.r},${a.c}`));
        if (validFinals.length < 2) continue;

        const targetSets = [validFinals.slice(0, 2).map((a) => [a.r, a.c])];
        if (validFinals.length >= 3) targetSets.push(validFinals.slice(0, 3).map((a) => [a.r, a.c]));

        for (const targets of targetSets) {
          if (new Set(targets.map(([r, c]) => `${r},${c}`)).size !== targets.length) continue;
          const cand = { ...draft, targets };
          const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
          if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
          if (quick.totalPlacements < 60 || quick.offBoardCount !== 0 || quick.nearMissCount < 8) continue;
          stats.unique++;

          const pruned = pruneRedundantInternalEdgesKeepPerim(cand, 60000);
          if (!pruned) continue;
          const remInternal = pruned.edgeWalls.filter((e) => !isPerimeterEdgeWall(4, 4, e[0], e[1], e[2]));
          if (remInternal.length < 1 || remInternal.length > 3) continue;

          const full0 = fullVerifyCandidate(pruned);
          if (!full0.pass) continue;
          if (full0.audit.distinctPerimeterSidesHit < 2 || full0.audit.distinctInternalEdgeWallsHit < 1) continue;
          if (!full0.ccw.hasCCW || !full0.ccw.allEssential) continue;
          if (!full0.arrowAct.allActive) continue;

          const evs = full0.solution.events;
          const req = ['PERIMETER_WALL_BOUNCE', 'EDGE_WALL_BOUNCE'];
          for (const ce of ['CLASH_PARALLEL', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE']) {
            if (evs.includes(ce)) {
              req.push(ce);
              break;
            }
          }
          pruned.requiredEvents = req;

          const full = fullVerifyCandidate(pruned);
          if (!full.pass) continue;

          const sig = JSON.stringify({ m: 'sw', ew: remInternal, t: pruned.targets, ta: pruned.trayArrows });
          if (seenSig.has(sig)) continue;
          seenSig.add(sig);
          stats.verified++;

          const score =
            full.audit.distinctPerimeterSidesHit * 14 +
            remInternal.length * 10 +
            full.audit.distinctInternalEdgeWallsHit * 12 +
            full.audit.couplingDepth * 10 +
            Math.min(40, full.audit.nearMissCount) +
            (full.audit.loopCount > 0 ? 12 : 0) +
            (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 12 : 6);

          found.push({ level: pruned, full, score });
          accepted = true;
          break;
        }
      }
    } else {
      // 4x4 Standard 2-Blink Chambered Box
      const combo = pick(rng, std2BCombos);
      const scraps = combo.map((k, i) => mkScrap(`${k}_${i + 1}`, k, 'opaque'));
      const anchorLists = scraps.map((s) => getAnchors(4, 4, s.shape));
      const singleSpace = anchorLists.reduce((a, b) => a * b.length, 1);
      if (singleSpace * singleSpace < 60 || singleSpace * singleSpace > 25000) continue;

      const numArrows = 2 + (rng() < 0.5 ? 1 : 0);
      const startCells = shuffle(rng, allCells).slice(0, numArrows);
      const arrows = startCells.map(([r, c], i) => ({
        id: String.fromCharCode(65 + i),
        r,
        c,
        dir: pick(rng, DIRS),
        turn: i === 0 ? 'CW' : 'CCW',
        color: 'black',
      }));

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Baffle',
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 2,
        walls: [],
        edgeWalls,
        targets: [],
        arrows,
        scraps,
        requiredEvents: [],
      };

      let accepted = false;
      for (let sTry = 0; sTry < 5 && !accepted; sTry++) {
        const bp = [
          anchorLists.map((l) => pick(rng, l)),
          anchorLists.map((l) => pick(rng, l)),
        ];
        const sim = simulateLevel(draft, { blinkPlacements: bp, recordFrames: true });
        if (sim.status !== 'SETTLED') continue;
        if (sim.ticks < 5 || sim.ticks > 9) continue;
        if (sim.blinkResults[0].ticks === 0 || sim.blinkResults[0].events.length === 0) continue;
        if (sim.blinkResults[1].ticks === 0) continue;
        if (countPerimSidesHit(4, 4, sim.eventLog) < 2) continue;
        const hitInternal = sim.eventLog.some(
          (e) => e.event === 'EDGE_WALL_BOUNCE' && e.edge && !isPerimeterEdgeWall(4, 4, e.edge[0], e.edge[1], e.edge[2])
        );
        if (!hitInternal) continue;
        if (!checkSimActivity(sim, arrows)) continue;
        stats.simOk++;

        const targets = sim.finalArrows.slice(0, 2).map((a) => [a.r, a.c]);
        if (new Set(targets.map(([r, c]) => `${r},${c}`)).size !== targets.length) continue;

        const cand = { ...draft, targets };
        const quick = runSearch(cand, { computeMetrics: true, maxStates: 60000 });
        if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.offBoardCount !== 0 || quick.fewerBlinkWins > 0 || quick.nearMissCount < 8) continue;
        stats.unique++;

        const pruned = pruneRedundantInternalEdgesKeepPerim(cand, 60000);
        if (!pruned) continue;
        const remInternal = pruned.edgeWalls.filter((e) => !isPerimeterEdgeWall(4, 4, e[0], e[1], e[2]));
        if (remInternal.length < 1 || remInternal.length > 3) continue;

        const full0 = fullVerifyCandidate(pruned);
        if (!full0.pass) continue;
        if (full0.audit.distinctPerimeterSidesHit < 2 || full0.audit.distinctInternalEdgeWallsHit < 1) continue;
        if (!full0.ccw.hasCCW || !full0.ccw.allEssential) continue;
        if (!full0.doubleBlink || full0.doubleBlink.uniqB1 < 4 || !full0.doubleBlink.b1HasRealEvent) continue;
        if (!full0.arrowAct.allActive) continue;

        pruned.requiredEvents = ['PERIMETER_WALL_BOUNCE', 'EDGE_WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'];
        const full = fullVerifyCandidate(pruned);
        if (!full.pass) continue;

        const sig = JSON.stringify({ m: 'std2', ew: remInternal, t: pruned.targets, a: pruned.arrows });
        if (seenSig.has(sig)) continue;
        seenSig.add(sig);
        stats.verified++;

        const score =
          full.audit.distinctPerimeterSidesHit * 14 +
          remInternal.length * 10 +
          full.audit.distinctInternalEdgeWallsHit * 12 +
          full.audit.couplingDepth * 10 +
          Math.min(40, full.audit.nearMissCount) +
          (full.audit.loopCount > 0 ? 12 : 0) +
          10 +
          (full.audit.minTicks >= 5 && full.audit.minTicks <= 8 ? 12 : 6);

        found.push({ level: pruned, full, score });
        accepted = true;
      }
    }
  }

  console.log('  B3 funnel:', stats);
  found.sort((a, b) => b.score - a.score);
  return found;
}

const t0 = performance.now();
console.log('Mining B1 (Micro 3x3 Clockwork Box)...');
const b1List = mineB1(makeRng(202612321), 35000);
console.log(`  Found ${b1List.length} verified B1 candidates in ${((performance.now() - t0) / 1000).toFixed(2)}s`);

const t1 = performance.now();
console.log('Mining B2 (4x4 Optics Clockwork Box)...');
const b2List = mineB2(makeRng(202612322), 45000);
console.log(`  Found ${b2List.length} verified B2 candidates in ${((performance.now() - t1) / 1000).toFixed(2)}s`);

const t2 = performance.now();
console.log('Mining B3 (4x4 Chambered Clockwork Box)...');
const b3List = mineB3(makeRng(202612323), 45000);
console.log(`  Found ${b3List.length} verified B3 candidates in ${((performance.now() - t2) / 1000).toFixed(2)}s`);

function summarize(tag, list) {
  console.log(`\n=== TOP ${tag} ===`);
  for (const item of list.slice(0, 5)) {
    const { level: l, full: f, score } = item;
    console.log(
      `score=${score} | ${l.rows}x${l.cols} ${l.mode} B${l.blinks} | |S|=${f.audit.totalPlacements} ticks=${f.audit.minTicks} nm=${f.audit.nearMissCount} loops=${f.audit.loopCount} oob=${f.audit.offBoardCount} sides=${f.audit.distinctPerimeterSidesHit}(${f.audit.perimeterSidesHit.join('')}) intHit=${f.audit.distinctInternalEdgeWallsHit} depth=${f.audit.couplingDepth} opt=[${f.opticalMechs.join(',')}] | evs=[${f.solution.events.join(',')}]`
    );
    console.log(formatAsciiBoard(l));
    console.log(`  Sol: ${f.solution.placementText}`);
    console.log(`  Trace: ${f.solution.traceText}`);
  }
}

summarize('B1', b1List);
summarize('B2', b2List);
summarize('B3', b3List);

const scratchDir =
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/73cbdcf9-0e27-4ee0-928a-37dbf6d64156/scratch';
fs.mkdirSync(scratchDir, { recursive: true });
fs.writeFileSync(
  path.join(scratchDir, 'boxes.json'),
  JSON.stringify(
    {
      B1: b1List.slice(0, 10).map((x) => ({ score: x.score, level: x.level })),
      B2: b2List.slice(0, 10).map((x) => ({ score: x.score, level: x.level })),
      B3: b3List.slice(0, 10).map((x) => ({ score: x.score, level: x.level })),
    },
    null,
    2
  )
);
