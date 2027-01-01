#!/usr/bin/env node
/**
 * BLINK— Targeted Prototype Miner for 4 Additional Light-Mover Archetypes
 *
 * Mines strictly monochrome (opaque scraps + black arrows) raw=1, eff=1, PASS levels:
 *   1. Pure Light "Carve the Light" Compression (3 scraps, area >= 8, 4x4 or 4x5, 1B, OVERLAP_REQUIRED, naive >= 3, !hasDeadDumpOverlap)
 *   2. Pure Light Sealed 4x4 Clockwork Box (4x4, 1B, isPerimeterSealed, 5-8 ticks, ricochet/clash)
 *   3. Mixed Polarity Switcheroo (4x5 or 5x5, switcheroo, 1B, 2-3 mixed dark+light tray arrows, SEAM_CLASH or SHARED_SHADOW_STATUE)
 *   4. Mixed Polarity Standard Exam (5x5, 1B, 3 mixed dark+light arrows, 2 scraps, <=2 walls, SEAM_CLASH/SHARED_SHADOW_STATUE + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED)
 *
 * Usage:
 *   node tools/mine_light_prototypes.js
 */

import {
  DIRS,
  getPerimeterEdgeWalls,
  simulateBlink,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(rng, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

const SCRAP_LIB = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  H4: [[0, 0], [0, 1], [0, 2], [0, 3]],
  V4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BL: [[0, 0], [1, 0], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_U: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_R: [[0, 0], [1, 0], [2, 0], [1, 1]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  L4_BL: [[0, 0], [1, 0], [2, 0], [2, 1]],
  L4_TR: [[0, 0], [0, 1], [1, 1], [2, 1]],
};

function makeScrap(key, suffix = '') {
  return {
    id: suffix ? `${key}_${suffix}` : key,
    kind: 'opaque',
    shape: SCRAP_LIB[key].map(([r, c]) => [r, c]),
  };
}

function scrapArea(scraps) {
  return scraps.reduce((acc, s) => acc + s.shape.length, 0);
}

/**
 * Check if every scrap in a placement has >= 1 unique cell (no dead dump)
 * AND at least two scraps overlap. Returns per-cell count & sole owner index.
 */
function analyzePlacementCoverage(rows, cols, scraps, anchors) {
  const size = rows * cols;
  const counts = new Uint8Array(size);
  const soleOwner = new Int8Array(size).fill(-1);
  let overlapCells = 0;

  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) {
      const idx = (ar + dr) * cols + (ac + dc);
      counts[idx]++;
      if (counts[idx] === 1) {
        soleOwner[idx] = s;
      } else {
        if (counts[idx] === 2) overlapCells++;
        soleOwner[idx] = -1;
      }
    }
  }

  let noDeadDump = true;
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    let uniq = 0;
    for (const [dr, dc] of scraps[s].shape) {
      if (counts[(ar + dr) * cols + (ac + dc)] === 1) uniq++;
    }
    if (uniq === 0) {
      noDeadDump = false;
      break;
    }
  }
  return { counts, soleOwner, overlapCells, hasOverlap: overlapCells > 0, noDeadDump };
}

/**
 * Prune any non-load-bearing walls (walls whose removal still preserves raw=1, eff=1, and same events).
 */
function pruneRedundantWalls(level) {
  let cur = { ...level, walls: (level.walls || []).map((w) => [...w]) };
  const baseAudit = solveLevel(cur);
  if (baseAudit.rawSolutions !== 1) return cur;
  const baseEv = baseAudit.eventsHit.slice().sort().join(',');

  let changed = true;
  while (changed && cur.walls.length > 0) {
    changed = false;
    for (let i = 0; i < cur.walls.length; i++) {
      const trial = { ...cur, walls: cur.walls.filter((_, idx) => idx !== i) };
      const ta = solveLevel(trial);
      if (
        ta.rawSolutions === 1 &&
        ta.uniqueEffectiveSolutions === 1 &&
        ta.eventsHit.slice().sort().join(',') === baseEv &&
        !ta.hasDeadDumpOverlap &&
        ta.redundantPieces.length === 0
      ) {
        cur = trial;
        changed = true;
        break;
      }
    }
  }
  return cur;
}

/**
 * Archetype 1: Pure Light "Carve the Light" Compression
 * - 3 opaque scraps, total scrap area >= 8, 4x4 or 4x5, 1B
 * - 3 pure light arrows so every single scrap uniquely catches one arrow (zero redundantPieces!)
 * - OVERLAP_REQUIRED, hasDeadDumpOverlap === false
 * - naiveCoverCount >= 3 (genuine carving tension)
 */
function mineCarveLight(seed = 777, maxIter = 180000) {
  const rng = mulberry32(seed);
  const scrapTriples = [
    ['H3', 'V3', 'L3_BR'],
    ['H3', 'V3', 'L3_TL'],
    ['H3', 'V3', 'L3_TR'],
    ['H3', 'V3', 'L3_BL'],
    ['H3', 'L3_TL', 'L3_BR'],
    ['V3', 'L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_BR', 'L3_TR'],
    ['S2', 'H3', 'V2'],
    ['S2', 'V3', 'H2'],
    ['S2', 'L3_TL', 'H2'],
    ['S2', 'L3_BR', 'V2'],
    ['L3_TL', 'L3_BR', 'H2'],
    ['L3_TR', 'L3_BL', 'V2'],
    ['L3_TL', 'L3_TR', 'V2'],
    ['L3_BL', 'L3_BR', 'H2'],
    ['T4_D', 'H2', 'V2'],
    ['T4_R', 'H2', 'V2'],
    ['T4_U', 'H2', 'V2'],
    ['T4_L', 'H2', 'V2'],
    ['S2', 'L3_TR', 'L3_BL'],
    ['H4', 'L3_BR', 'V2'],
    ['V4', 'L3_TL', 'H2'],
    ['H3', 'V3', 'S2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 15; iter++) {
    const use4x5 = rng() < 0.6;
    const rows = 4;
    const cols = use4x5 ? 5 : 4;
    const tripleKeys = pick(rng, scrapTriples);
    const scraps = tripleKeys.map((k, i) => makeScrap(k, tripleKeys.indexOf(k) !== i ? String(i + 1) : ''));
    if (scrapArea(scraps) < 8) continue;

    const wallCount = rng() < 0.35 ? 0 : rng() < 0.75 ? 1 : 2;
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump || covInfo.overlapCells < 1) continue;

    const litOpen = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] === 0);
    if (litOpen.length < 3) continue;
    const starts = shuffle(rng, litOpen).slice(0, 3);

    const arrows = starts.map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: rng() < 0.55 ? 'CW' : 'CCW',
      color: 'black',
      polarity: 'light',
    }));

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    const hasInteraction =
      sim.events.includes('CLASH_HEAD_ON') ||
      sim.events.includes('CLASH_CONVERGE') ||
      sim.events.includes('EARLY_FREEZE_STATUE') ||
      sim.events.includes('WALL_BOUNCE');
    if (!hasInteraction) continue;

    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => covInfo.counts[fa.r * cols + fa.c] === 0)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    // Crucial mathematical pre-filter: each of the 3 scraps must uniquely own one final catch cell!
    // Otherwise removing the unowned scrap would still win (redundantPieces > 0).
    const ownedScraps = new Set();
    for (const fa of finals) {
      const owner = covInfo.soleOwner[fa.r * cols + fa.c];
      if (owner !== -1) ownedScraps.add(owner);
    }
    if (ownedScraps.size !== 3) continue;

    const targets = finals.map((fa) => [fa.r, fa.c]);
    let cand = {
      id: 'light-carve-cand',
      chapter: 7,
      title: 'Aperture',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    // Fast pre-check via runSearch with earlyAbortMaxRaw=1
    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 40000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.foundNonOverlappingWin) continue; // must require OVERLAP_REQUIRED!
    if (fast.naiveCoverCount === null || fast.naiveCoverCount < 3) continue; // anti-slop gate!
    if (fast.nearMissCount < 5) continue;

    // Prune any non-load-bearing walls
    cand = pruneRedundantWalls(cand);
    const audit = solveLevel(cand, { maxStates: 60000 });
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (!audit.requiresOverlap || audit.hasDeadDumpOverlap) continue;
    if (audit.redundantPieces.length > 0) continue;
    if (audit.solutionRatio > 0.02 || audit.visualFitRisk) continue;
    if (audit.naiveCoverCount === null || audit.naiveCoverCount < 3) continue;

    cand.requiredEvents = [...audit.eventsHit];
    const ev = evaluateAudit(cand, audit);
    if (ev.status !== 'PASS') continue;

    const key = JSON.stringify({ rows, cols, walls: cand.walls, targets, arrows, tripleKeys });
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      audit.couplingDepth * 15 +
      Math.min(audit.nearMissCount, 120) * 0.35 +
      Math.min(audit.naiveCoverCount, 60) * 0.5 +
      covInfo.overlapCells * 5 +
      (audit.eventsHit.includes('CLASH_HEAD_ON') ? 14 : 0) +
      (audit.eventsHit.includes('CLASH_CONVERGE') ? 14 : 0) +
      (audit.eventsHit.includes('CLASH_PARALLEL') ? 10 : 0) +
      (audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 12 : 0) +
      (audit.minTicks >= 5 ? 6 : 0) -
      cand.walls.length * 3;

    found.push({ score, level: cand, audit, overlapCells: covInfo.overlapCells, area: scrapArea(scraps) });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

/**
 * Archetype 2: Pure Light Sealed 4x4 Clockwork Box
 */
function mineSealedBoxLight(seed = 202, maxIter = 18000) {
  const rng = mulberry32(seed);
  const rows = 4;
  const cols = 4;
  const perimEdges = getPerimeterEdgeWalls(rows, cols);
  const scrapPairs = [
    ['H2', 'V2'],
    ['H3', 'V2'],
    ['V3', 'H2'],
    ['L3_TL', 'H2'],
    ['L3_BR', 'V2'],
    ['L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_BR'],
    ['S2', 'H2'],
    ['S2', 'V2'],
    ['H3', 'V3'],
  ];

  const allCells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 15; iter++) {
    const pairKeys = pick(rng, scrapPairs);
    const scraps = pairKeys.map((k, i) => makeScrap(k, pairKeys[0] === pairKeys[1] ? String(i + 1) : ''));

    const edgeWalls = perimEdges.map((e) => [...e]);
    const tempLvl = { rows, cols, walls: [], edgeWalls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    const anchors = anchorLists.map((l) => pick(rng, l));

    const cov = new Uint8Array(rows * cols);
    for (let s = 0; s < scraps.length; s++) {
      const [ar, ac] = anchors[s];
      for (const [dr, dc] of scraps[s].shape) cov[(ar + dr) * cols + (ac + dc)] = 1;
    }

    const litOpen = allCells.filter(([r, c]) => cov[r * cols + c] === 0);
    const numArrows = rng() < 0.65 ? 2 : 3;
    if (litOpen.length < numArrows) continue;
    const starts = shuffle(rng, litOpen).slice(0, numArrows);
    const arrows = starts.map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: rng() < 0.55 ? 'CW' : 'CCW',
      color: 'black',
      polarity: 'light',
    }));

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    if (!sim.events.includes('PERIMETER_WALL_BOUNCE') || !sim.events.includes('LIGHT_CATCH')) continue;
    const hasInteraction =
      sim.events.includes('CLASH_HEAD_ON') ||
      sim.events.includes('CLASH_CONVERGE') ||
      sim.events.includes('EARLY_FREEZE_STATUE');
    if (!hasInteraction) continue;

    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => cov[fa.r * cols + fa.c] === 0)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    const targets = finals.map((fa) => [fa.r, fa.c]);
    const cand = {
      id: 'light-box-cand',
      chapter: 7,
      title: 'Heliostat',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls: [],
      edgeWalls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 20000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.naiveCoverCount !== null && fast.naiveCoverCount <= 2) continue;
    if (fast.nearMissCount < 5) continue;

    const audit = solveLevel(cand, { maxStates: 30000 });
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0) continue;
    if (audit.solutionRatio > 0.02 || audit.visualFitRisk) continue;
    if (audit.distinctPerimeterSidesHit < 2) continue;

    cand.requiredEvents = [...audit.eventsHit];
    const ev = evaluateAudit(cand, audit);
    if (ev.status !== 'PASS') continue;

    const key = JSON.stringify({ targets, arrows, pairKeys });
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      audit.couplingDepth * 14 +
      audit.distinctPerimeterSidesHit * 8 +
      (audit.requiresOverlap ? 12 : 0) +
      (audit.eventsHit.includes('CLASH_PARALLEL') ? 10 : 0) +
      (audit.eventsHit.includes('CLASH_CONVERGE') ? 8 : 0) +
      (audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 8 : 0) +
      Math.min(audit.nearMissCount, 50) * 0.4;

    found.push({ score, level: cand, audit });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

/**
 * Archetype 3: Mixed Polarity Switcheroo (with load-bearing wall & pinned scrap pruning)
 */
function mineMixedSwitcheroo(seed = 303, maxIter = 25000) {
  const rng = mulberry32(seed);
  const scrapSets = [
    ['H3', 'V3'],
    ['H3', 'L3_BR'],
    ['V3', 'L3_TL'],
    ['L3_TL', 'L3_BR'],
    ['S2', 'H3'],
    ['S2', 'V3'],
    ['T4_D', 'H2'],
    ['T4_R', 'V2'],
    ['H4', 'V2'],
    ['L4_BL', 'H2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 15; iter++) {
    const rows = rng() < 0.7 ? 4 : 5;
    const cols = 5;
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

    const sKeys = pick(rng, scrapSets);
    const scraps = sKeys.map((k, i) => makeScrap(k, sKeys.indexOf(k) !== i ? String(i + 1) : ''));

    const tempBase = { rows, cols, walls: [], targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempBase, s));
    const pinnedAnchors = anchorLists.map((l) => pick(rng, l));
    for (let i = 0; i < scraps.length; i++) scraps[i].pinnedAt = pinnedAnchors[i];

    const cov = new Uint8Array(rows * cols);
    for (let i = 0; i < scraps.length; i++) {
      const [ar, ac] = pinnedAnchors[i];
      for (const [dr, dc] of scraps[i].shape) cov[(ar + dr) * cols + (ac + dc)] = 1;
    }

    const wallCount = rng() < 0.45 ? 1 : rng() < 0.8 ? 2 : 0;
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const darkCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 1);
    const litCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 0);
    if (darkCells.length < 2 || litCells.length < 2) continue;

    const numArrows = rng() < 0.55 ? 2 : 3;
    const pols = numArrows === 2 ? ['dark', 'light'] : rng() < 0.5 ? ['dark', 'dark', 'light'] : ['dark', 'light', 'light'];

    const usedStarts = new Set();
    const placedArrows = [];
    let validStart = true;
    for (let i = 0; i < numArrows; i++) {
      const pol = pols[i];
      const pool = (pol === 'dark' ? darkCells : litCells).filter(([r, c]) => !usedStarts.has(`${r},${c}`));
      if (pool.length === 0) {
        validStart = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      usedStarts.add(`${r},${c}`);
      placedArrows.push({
        id: `A${i + 1}`,
        r,
        c,
        dir: pick(rng, DIRS),
        turn: rng() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: pol,
      });
    }
    if (!validStart) continue;

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const sim = simulateBlink(tempLvl, placedArrows, pinnedAnchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    const hasMixedEvent = sim.events.includes('SEAM_CLASH') || sim.events.includes('SHARED_SHADOW_STATUE');
    if (!hasMixedEvent) continue;

    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === placedArrows[i].r && fa.c === placedArrows[i].c)) continue;
    if (finals.some((fa) => usedStarts.has(`${fa.r},${fa.c}`))) continue;

    const targets = finals.map((fa) => [fa.r, fa.c]);
    const trayArrows = placedArrows.map((a) => ({
      id: a.id,
      dir: a.dir,
      turn: a.turn,
      color: 'black',
      polarity: a.polarity,
    }));

    let cand = {
      id: 'light-switcheroo-cand',
      chapter: 7,
      title: 'Threshold',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 25000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.nearMissCount < 5) continue;

    cand = pruneRedundantWalls(cand);
    // Also prune any redundant pinned scrap in switcheroo so every pinned scrap is load-bearing!
    if (cand.scraps.length > 1) {
      for (let i = cand.scraps.length - 1; i >= 0; i--) {
        if (cand.scraps.length <= 1) break;
        const trial = { ...cand, scraps: cand.scraps.filter((_, idx) => idx !== i) };
        const ta = solveLevel(trial, { maxStates: 30000 });
        if (ta.rawSolutions === 1 && ta.uniqueEffectiveSolutions === 1 && ta.eventsHit.includes('LIGHT_CATCH') && (ta.eventsHit.includes('SEAM_CLASH') || ta.eventsHit.includes('SHARED_SHADOW_STATUE'))) {
          cand = trial;
        }
      }
    }

    const audit = solveLevel(cand, { maxStates: 30000 });
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0) continue;
    if (audit.solutionRatio > 0.02) continue;

    cand.requiredEvents = [...audit.eventsHit];
    const ev = evaluateAudit(cand, audit);
    if (ev.status !== 'PASS') continue;

    const key = JSON.stringify({ rows, cols, walls: cand.walls, targets, scraps: cand.scraps, trayArrows });
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      audit.couplingDepth * 15 +
      (audit.eventsHit.includes('SEAM_CLASH') ? 18 : 0) +
      (audit.eventsHit.includes('SHARED_SHADOW_STATUE') ? 14 : 0) +
      (audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      (audit.eventsHit.includes('CLASH_PARALLEL') ? 8 : 0) +
      Math.min(audit.nearMissCount, 60) * 0.4 +
      (numArrows === 2 ? 8 : 4) -
      cand.walls.length * 2;

    found.push({ score, level: cand, audit });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

/**
 * Archetype 4: Mixed Polarity Standard Exam (5x5, 1B, 3 mixed dark+light arrows, 2 scraps, <=2 walls)
 */
function mineMixedStandardExam(seed = 412, maxIter = 45000) {
  const rng = mulberry32(seed);
  const rows = 5;
  const cols = 5;
  const allCells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

  const scrapPairs = [
    ['H4', 'V3'],
    ['H3', 'V3'],
    ['H4', 'L3_BR'],
    ['H4', 'L3_TL'],
    ['V4', 'L3_TR'],
    ['V4', 'L3_BL'],
    ['L3_TL', 'L3_BR'],
    ['L3_TR', 'L3_BL'],
    ['T4_D', 'V3'],
    ['T4_R', 'H3'],
    ['S2', 'H4'],
    ['S2', 'V4'],
    ['H3', 'L3_BR'],
    ['V3', 'L3_TL'],
    ['T4_U', 'L3_BR'],
    ['L4_BL', 'H3'],
    ['L4_TR', 'V3'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 15; iter++) {
    const pairKeys = pick(rng, scrapPairs);
    const scraps = pairKeys.map((k, i) => makeScrap(k, pairKeys[0] === pairKeys[1] ? String(i + 1) : ''));

    const wallCount = rng() < 0.35 ? 0 : rng() < 0.75 ? 1 : 2;
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    const anchors = anchorLists.map((l) => pick(rng, l));

    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump) continue;

    const darkCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] > 0);
    const litCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] === 0);
    if (darkCells.length < 2 || litCells.length < 2) continue;

    const pols = rng() < 0.5 ? ['dark', 'dark', 'light'] : ['dark', 'light', 'light'];
    const usedStarts = new Set();
    const arrows = [];
    let okStart = true;
    for (let i = 0; i < 3; i++) {
      const pol = pols[i];
      const pool = (pol === 'dark' ? darkCells : litCells).filter(([r, c]) => !usedStarts.has(`${r},${c}`));
      if (pool.length === 0) {
        okStart = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      usedStarts.add(`${r},${c}`);
      arrows.push({
        id: 'X',
        r,
        c,
        dir: pick(rng, DIRS),
        turn: rng() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: pol,
      });
    }
    if (!okStart) continue;

    let dCount = 0;
    let lCount = 0;
    for (const a of arrows) {
      a.id = a.polarity === 'dark' ? `D${++dCount}` : `L${++lCount}`;
    }

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    if (!sim.events.includes('EARLY_FREEZE_STATUE')) continue;
    if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;

    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => usedStarts.has(`${fa.r},${fa.c}`))) continue;

    const targets = finals.map((fa) => [fa.r, fa.c]);
    let cand = {
      id: 'light-exam-cand',
      chapter: 7,
      title: 'Eclipse',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 25000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.foundNonOverlappingWin) continue;
    if (fast.nearMissCount < 10) continue;

    cand = pruneRedundantWalls(cand);
    const audit = solveLevel(cand, { maxStates: 30000 });
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (!audit.requiresOverlap || audit.redundantPieces.length > 0) continue;

    cand.requiredEvents = [...audit.eventsHit];
    const ev = evaluateAudit(cand, audit);
    if (ev.status !== 'PASS') continue;

    const key = JSON.stringify({ walls: cand.walls, targets, arrows, pairKeys });
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      audit.couplingDepth * 15 +
      (audit.eventsHit.includes('SEAM_CLASH') ? 22 : 0) +
      (audit.eventsHit.includes('SHARED_SHADOW_STATUE') ? 16 : 0) +
      (audit.eventsHit.includes('CLASH_PARALLEL') ? 10 : 0) +
      Math.min(audit.nearMissCount, 80) * 0.35 +
      (audit.minTicks >= 6 ? 8 : 0) -
      cand.walls.length * 4;

    found.push({ score, level: cand, audit });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

function printTop(label, list) {
  console.log(`\n================ ${label} (${list.length} found) ================`);
  for (const item of list.slice(0, 3)) {
    const { level: l, audit: a, score } = item;
    console.log(
      `[score=${score.toFixed(1)}] ${l.rows}x${l.cols} ${l.mode} walls=${l.walls.length} area=${scrapArea(l.scraps)} | raw=${a.rawSolutions}/${a.uniqueEffectiveSolutions} |S|=${a.totalPlacements} (${(a.solutionRatio * 100).toFixed(2)}%) | ticks=${a.minTicks} nm=${a.nearMissCount} naive=${a.naiveCoverCount} deadDump=${a.hasDeadDumpOverlap}`
    );
    console.log(`  events: ${a.eventsHit.join(', ')}`);
    console.log(`  sol: ${a.effectiveSolutions[0].placementText}`);
    console.log(`  trace: ${a.effectiveSolutions[0].traceText}`);
    console.log(`  JSON: ${JSON.stringify(l)}`);
    console.log(formatAsciiBoard(l));
  }
}

const t0 = performance.now();
const carve = mineCarveLight(777, 180000);
printTop('1. Pure Light "Carve the Light" (3 Scraps)', carve);

const box = mineSealedBoxLight(202, 22000);
printTop('2. Pure Light Sealed 4x4 Clockwork Box', box);

const sw = mineMixedSwitcheroo(303, 30000);
printTop('3. Mixed Polarity Switcheroo', sw);

const exam = mineMixedStandardExam(412, 80000);
printTop('4. Mixed Polarity Standard Exam (5x5, 3 Arrows)', exam);

console.log(`\nDone in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
