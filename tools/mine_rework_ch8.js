#!/usr/bin/env node
/**
 * BLINK— Wave 2 Miner: Ch. 8 Mixed Polarity Overhaul
 * Mines high-signal shortlists across 4 Mixed Polarity archetypes:
 *   - 2A (ch8-std1b): Mixed Standard 1B (4x4/4x5/5x5, 2-3 arrows, SEAM_CLASH/SHARED_SHADOW_STATUE, polarityValid>=10, !singleScrapShapeSnap)
 *   - 2B (ch8-2b):    Mixed Double Blink (4x4/4x5, 1-2 scraps, settledB1>=12, greedyDarkB1Wins===0, 1B:0)
 *   - 2C (ch8-sw):    Mixed Switcheroo (4x4/4x5, 3 mixed tray arrows, |S|>=60, zero EARLY_FREEZE_STATUE)
 *   - 2D (ch8-box):   Mixed Sealed 4x4 Clockwork Boxes (Std 1B & Sw 1B, zero shape-snap)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisibilityGrid,
  simulateBlink,
} from '../src/engine.js';
import {
  enumerateSingleBlinkPlacements,
  getLegalScrapAnchors,
  solveLevel,
} from '../src/solver_core.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';
import {
  fullCandidateAudit,
  structuralSignature,
} from './rework_audit_lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const DIRS = ['U', 'R', 'D', 'L'];
const TURNS = ['CW', 'CCW'];

function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length)];
}

function buildPerimeterEdgeWalls(rows, cols) {
  const edges = [];
  for (let c = 0; c < cols; c++) {
    edges.push([0, c, 'H']);
    edges.push([rows, c, 'H']);
  }
  for (let r = 0; r < rows; r++) {
    edges.push([r, 0, 'V']);
    edges.push([r, cols, 'V']);
  }
  return edges;
}

function makeScrap(id, shapeKey, pinnedAt = undefined) {
  const s = { id, kind: 'opaque', shape: SHAPES[shapeKey] };
  if (pinnedAt) s.pinnedAt = pinnedAt;
  return s;
}

function hasDeadDump(rows, cols, scraps, anchors) {
  if (scraps.length < 2) return false;
  const counts = new Uint8Array(rows * cols);
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) {
      counts[(ar + dr) * cols + (ac + dc)]++;
    }
  }
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    let uniq = 0;
    for (const [dr, dc] of scraps[s].shape) {
      if (counts[(ar + dr) * cols + (ac + dc)] === 1) {
        uniq++;
        break;
      }
    }
    if (uniq === 0) return true;
  }
  return false;
}

function randomWallsAndEdges(rand, rows, cols, { sealed = false, maxWalls = 1, maxIntEdges = 1 } = {}) {
  const walls = [];
  const wallSet = new Set();
  const nWalls = Math.floor(rand() * (maxWalls + 1));
  for (let i = 0; i < nWalls; i++) {
    const r = Math.floor(rand() * rows);
    const c = Math.floor(rand() * cols);
    const k = `${r},${c}`;
    if (!wallSet.has(k)) {
      wallSet.add(k);
      walls.push([r, c]);
    }
  }
  const edgeWalls = sealed ? buildPerimeterEdgeWalls(rows, cols) : [];
  const edgeSet = new Set(edgeWalls.map((e) => e.join(',')));
  const nEdges = Math.floor(rand() * (maxIntEdges + 1));
  for (let i = 0; i < nEdges; i++) {
    const orient = rand() < 0.5 ? 'H' : 'V';
    const r = orient === 'H' ? 1 + Math.floor(rand() * (rows - 1)) : Math.floor(rand() * rows);
    const c = orient === 'V' ? 1 + Math.floor(rand() * (cols - 1)) : Math.floor(rand() * cols);
    const k = `${r},${c},${orient}`;
    if (!edgeSet.has(k)) {
      edgeSet.add(k);
      edgeWalls.push([r, c, orient]);
    }
  }
  return { walls, edgeWalls, wallSet };
}

function randomMixedArrowsAwake(rand, rows, cols, polarities, wallSet, grid) {
  const shadow = [];
  const lit = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (grid[r][c].hasOpaque) shadow.push([r, c]);
      else lit.push([r, c]);
    }
  }
  const used = new Set();
  const arrows = [];
  let dIdx = 1;
  let lIdx = 1;
  for (const pol of polarities) {
    const pool = pol === 'dark' ? shadow : lit;
    if (pool.length === 0) return null;
    let placed = null;
    for (let tries = 0; tries < 20; tries++) {
      const cell = pick(rand, pool);
      const k = `${cell[0]},${cell[1]}`;
      if (!used.has(k)) {
        used.add(k);
        placed = cell;
        break;
      }
    }
    if (!placed) return null;
    arrows.push({
      id: pol === 'dark' ? `D${dIdx++}` : `L${lIdx++}`,
      r: placed[0],
      c: placed[1],
      dir: pick(rand, DIRS),
      turn: pick(rand, TURNS),
      color: 'black',
      polarity: pol,
    });
  }
  return arrows;
}

// =====================================================================
// BUCKET 2A: Mixed Standard 1B (4x4 / 4x5 / 5x5, 2-3 arrows, 2-3 scraps)
// =====================================================================
function mine2A(rand, targetCount = 14, maxAttempts = 60000) {
  const shapePool = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H'];
  const polSets = [
    ['dark', 'light'],
    ['dark', 'dark', 'light'],
    ['dark', 'light', 'light'],
  ];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const dims = pick(rand, [[4, 4], [4, 5], [5, 5]]);
    const [rows, cols] = dims;
    const nScraps = rand() < 0.7 ? 2 : 3;
    const scraps = [];
    for (let i = 0; i < nScraps; i++) {
      const k = pick(rand, shapePool);
      scraps.push(makeScrap(`${k}_${i + 1}`, k));
    }
    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    if (anchorsLists.some((l) => l.length === 0)) continue;
    const estSpace = anchorsLists.reduce((a, l) => a * l.length, 1);
    if (estSpace < 50 || estSpace > 1800) continue;

    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 1,
      maxIntEdges: 1,
    });

    const pols = pick(rand, polSets);
    const arrows = randomMixedArrowsAwake(rand, rows, cols, pols, wallSet, grid);
    if (!arrows) continue;

    const draft = {
      id: `rework-ch8-std-${results.length + 1}`,
      chapter: 8,
      title: `MixStd${results.length + 1}`,
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      edgeWalls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    const hasSeam = sim.events.includes('SEAM_CLASH') || sim.events.includes('SHARED_SHADOW_STATUE');
    if (!hasSeam) continue;
    if (sim.events.includes('EARLY_FREEZE_STATUE') && results.filter((r) => r.res.hasEarlyFreezeStatue).length >= 3) continue;

    const movedIds = new Set();
    for (const f of sim.frames) for (const a of f.actions) if (a.action === 'MOVE') movedIds.add(a.id);
    if (movedIds.size < arrows.length) continue;

    const finals = sim.finalArrows;
    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

    // Try all targets = finals (or 2 of 3 when 3 arrows)
    const targetSets = [finals.map((f) => [f.r, f.c])];
    if (finals.length === 3) {
      targetSets.push([
        [finals[0].r, finals[0].c],
        [finals[1].r, finals[1].c],
      ]);
      targetSets.push([
        [finals[0].r, finals[0].c],
        [finals[2].r, finals[2].c],
      ]);
    }

    for (const targets of targetSets) {
      const cand = { ...draft, targets };
      const quickAudit = solveLevel(cand, { maxStates: 2500 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      if (quickAudit.hasDeadDumpOverlap) continue;

      const req = [];
      if (quickAudit.eventsHit.includes('SEAM_CLASH')) req.push('SEAM_CLASH');
      if (quickAudit.eventsHit.includes('SHARED_SHADOW_STATUE')) req.push('SHARED_SHADOW_STATUE');
      if (quickAudit.eventsHit.includes('LIGHT_CATCH')) req.push('LIGHT_CATCH');
      cand.requiredEvents = req.slice(0, 3);

      const res = fullCandidateAudit(cand);
      if (!res.ok) continue;
      const m1 = res.waveDetails.mixed1B;
      if (!m1 || m1.singleScrapShapeSnap || m1.basicPolarityPlacements < 10) continue;
      // Also require >= 4 strict polarity placements OR basic >= 14 so it's not a trivial polarity snap!
      if (m1.strictPolarityPlacements < 4 && m1.basicPolarityPlacements < 14) continue;

      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      results.push({ bucket: '2A-std1b', level: cand, res });
      console.log(`  [2A] #${results.length}: ${rows}x${cols} ${pols.length}a ${nScraps}s |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} efs=${res.hasEarlyFreezeStatue} polB=${m1.basicPolarityPlacements} polS=${m1.strictPolarityPlacements} ev=[${res.audit.eventsHit.join(',')}]`);
      break;
    }
  }
  return results;
}

// =====================================================================
// BUCKET 2B: Mixed Double Blink (4x4 / 4x5, 1-2 scraps, settledB1>=12, greedyDarkB1Wins===0)
// =====================================================================
function mine2B(rand, targetCount = 12, maxAttempts = 8000) {
  const singleShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus'];
  const polSets = [
    ['dark', 'light'],
    ['dark', 'dark', 'light'],
    ['dark', 'light', 'light'],
  ];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 4;
    const cols = rand() < 0.45 ? 4 : 5;
    const k = pick(rand, singleShapes);
    const scraps = [makeScrap(`${k}_1`, k)];
    const allP = enumerateSingleBlinkPlacements({ rows, cols, scraps });
    if (allP.length < 12 || allP.length > 24) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 2,
      maxIntEdges: 2,
    });

    const pols = pick(rand, polSets);
    const openCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) openCells.push([r, c]);
    if (openCells.length < pols.length) continue;

    const idx = [];
    while (idx.length < pols.length) {
      const v = Math.floor(rand() * openCells.length);
      if (!idx.includes(v)) idx.push(v);
    }
    let dIdx = 1;
    let lIdx = 1;
    const arrows = pols.map((pol, i) => ({
      id: pol === 'dark' ? `D${dIdx++}` : `L${lIdx++}`,
      r: openCells[idx[i]][0],
      c: openCells[idx[i]][1],
      dir: pick(rand, DIRS),
      turn: pick(rand, TURNS),
      color: 'black',
      polarity: pol,
    }));

    const draft = {
      id: `rework-ch8-2b-${results.length + 1}`,
      chapter: 8,
      title: `Mix2B${results.length + 1}`,
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      edgeWalls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const settledB1List = [];
    for (const p1 of allP) {
      const sim1 = simulateBlink(draft, arrows, p1, { recordFrames: true });
      if (sim1.status === 'SETTLED') settledB1List.push({ p1, sim1 });
    }
    if (settledB1List.length < 12) continue;

    const goodB1 = settledB1List.filter(({ sim1 }) => sim1.ticks >= 2 && sim1.ticks <= 4);
    if (goodB1.length === 0) continue;
    const { p1, sim1 } = pick(rand, goodB1);

    let found = false;
    for (const p2 of allP) {
      if (found) break;
      const sim2 = simulateBlink(draft, sim1.finalArrows, p2, { recordFrames: true });
      if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim2.ticks > 5) continue;
      const totTicks = sim1.ticks + sim2.ticks;
      if (totTicks < 4 || totTicks > 8) continue;
      if (sim1.events.includes('EARLY_FREEZE_STATUE') || sim2.events.includes('EARLY_FREEZE_STATUE')) continue;

      const b1Moved = new Set();
      for (const f of sim1.frames) for (const a of f.actions) if (a.action === 'MOVE') b1Moved.add(a.id);
      const b2Moved = new Set();
      for (const f of sim2.frames) for (const a of f.actions) if (a.action === 'MOVE') b2Moved.add(a.id);
      const allMoved = new Set([...b1Moved, ...b2Moved]);
      if (b1Moved.size === 0 || b2Moved.size === 0 || allMoved.size < pols.length) continue;

      const evs = new Set([...sim1.events, ...sim2.events]);
      const hasMixedInter =
        evs.has('SEAM_CLASH') ||
        evs.has('SHARED_SHADOW_STATUE') ||
        evs.has('STATUE_BOUNCE') ||
        [...evs].some((e) => e.startsWith('CLASH_'));
      if (!hasMixedInter) continue;

      const finals = sim2.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

      const targets = finals.map((f) => [f.r, f.c]);
      const tSet = new Set(targets.map((t) => t.join(',')));
      // B1 must not already put a dark arrow onto a target
      if (sim1.finalArrows.some((a) => a.polarity === 'dark' && tSet.has(`${a.r},${a.c}`))) continue;

      const cand = { ...draft, targets };
      const quickAudit = solveLevel(cand, { maxStates: 6000 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      if (!quickAudit.eventsHit.includes('MULTI_BLINK_REQUIRED')) continue;

      const req = ['MULTI_BLINK_REQUIRED'];
      for (const e of ['SHARED_SHADOW_STATUE', 'SEAM_CLASH', 'STATUE_BOUNCE', 'LIGHT_CATCH']) {
        if (quickAudit.eventsHit.includes(e)) req.push(e);
      }
      cand.requiredEvents = req.slice(0, 3);

      const res = fullCandidateAudit(cand);
      if (!res.ok) continue;
      if (res.fun.isFrontLoadedMopUp) continue;
      const m2 = res.waveDetails.mixed2B;
      if (!m2 || m2.oneBlinkWins !== 0 || m2.settledB1 < 12 || m2.greedyDarkB1Wins !== 0) continue;

      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      found = true;
      results.push({ bucket: '2B-2b', level: cand, res });
      console.log(`  [2B] #${results.length}: ${rows}x${cols} ${pols.length}a ${k} |S|=${res.audit.totalPlacements} t=${sim1.ticks}+${sim2.ticks} sB1=${m2.settledB1} gDarkW=${m2.greedyDarkB1Wins} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

// =====================================================================
// BUCKET 2C: Mixed Switcheroo (4x4 / 4x5, 3 mixed tray arrows, |S|>=60, zero EFS)
// =====================================================================
function mine2C(rand, targetCount = 10, maxAttempts = 50000) {
  const pinShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R'];
  const polSets = [
    ['dark', 'dark', 'light'],
    ['dark', 'light', 'light'],
  ];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 4;
    const cols = rand() < 0.55 ? 4 : 5;
    const nScraps = rand() < 0.5 ? 1 : 2;
    const scraps = [];
    for (let i = 0; i < nScraps; i++) {
      const k = pick(rand, pinShapes);
      const anc = pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[k] }));
      scraps.push(makeScrap(`${k}_${i + 1}`, k, anc));
    }
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    let shadowCount = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].hasOpaque) shadowCount++;
    if (shadowCount < 4 || shadowCount > 9) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 1,
      maxIntEdges: 2,
    });

    const pols = pick(rand, polSets);
    const placed = randomMixedArrowsAwake(rand, rows, cols, pols, wallSet, grid);
    if (!placed) continue;
    const trayArrows = placed.map(({ r, c, ...rest }) => rest);

    const draft = {
      id: `rework-ch8-sw-${results.length + 1}`,
      chapter: 8,
      title: `MixSw${results.length + 1}`,
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      edgeWalls,
      targets: [],
      trayArrows,
      scraps,
      requiredEvents: [],
    };

    const sim = simulateBlink(draft, placed, null, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;
    if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;

    const finals = sim.finalArrows;
    // Check targets aren't walls or start cells? In switcheroo, arrows can't start on targets anyway; finals shouldn't overlap walls.
    if (finals.some((f) => wallSet.has(`${f.r},${f.c}`))) continue;
    const startSet = new Set(placed.map((a) => `${a.r},${a.c}`));
    if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

    const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
    const quickAudit = solveLevel(cand, { maxStates: 6000 });
    if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;

    const req = [];
    for (const e of ['SEAM_CLASH', 'SHARED_SHADOW_STATUE', 'LIGHT_CATCH']) {
      if (quickAudit.eventsHit.includes(e)) req.push(e);
    }
    cand.requiredEvents = req.slice(0, 3);

    const res = fullCandidateAudit(cand);
    if (!res.ok) continue;
    if (res.audit.totalPlacements < 60) continue;
    const sw = res.waveDetails.switcheroo;
    if (!sw || sw.allAwakePlacements < 24) continue;

    const sig = structuralSignature(cand);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);
    results.push({ bucket: '2C-sw', level: cand, res });
    console.log(`  [2C-Sw] #${results.length}: ${rows}x${cols} SW |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
  }
  return results;
}

// =====================================================================
// BUCKET 2D: Mixed Sealed 4x4 Clockwork Box (Std 1B & Sw 1B, zero shape-snap)
// =====================================================================
function mine2D(rand, targetStd = 6, targetSw = 6, maxAttempts = 50000) {
  const shapePool = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];
  const polSets = [
    ['dark', 'light'],
    ['dark', 'dark', 'light'],
    ['dark', 'light', 'light'],
  ];
  const results = [];
  const seenSigs = new Set();

  let stdFound = 0;
  for (let attempt = 0; attempt < maxAttempts && stdFound < targetStd; attempt++) {
    const rows = 4;
    const cols = 4;
    const nScraps = 2;
    const scraps = [];
    for (let i = 0; i < nScraps; i++) {
      const k = pick(rand, shapePool);
      scraps.push(makeScrap(`${k}_${i + 1}`, k));
    }
    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    const estSpace = anchorsLists.reduce((a, l) => a * l.length, 1);
    if (estSpace < 50 || estSpace > 1600) continue;

    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: true,
      maxWalls: 1,
      maxIntEdges: 1,
    });
    const pols = pick(rand, polSets);
    const arrows = randomMixedArrowsAwake(rand, rows, cols, pols, wallSet, grid);
    if (!arrows) continue;

    const draft = {
      id: `rework-ch8-box-std-${stdFound + 1}`,
      chapter: 8,
      title: `MixBx${stdFound + 1}`,
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      edgeWalls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };
    const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    if (!sim.events.includes('PERIMETER_WALL_BOUNCE')) continue;
    if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;
    if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;

    const movedIds = new Set();
    for (const f of sim.frames) for (const a of f.actions) if (a.action === 'MOVE') movedIds.add(a.id);
    if (movedIds.size < arrows.length) continue;

    const finals = sim.finalArrows;
    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

    const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
    const quickAudit = solveLevel(cand, { maxStates: 2500 });
    if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
    if (quickAudit.hasDeadDumpOverlap) continue;

    const req = ['PERIMETER_WALL_BOUNCE'];
    for (const e of ['SEAM_CLASH', 'SHARED_SHADOW_STATUE', 'LIGHT_CATCH']) {
      if (quickAudit.eventsHit.includes(e)) req.push(e);
    }
    cand.requiredEvents = req.slice(0, 3);

    const res = fullCandidateAudit(cand);
    if (!res.ok) continue;
    const m1 = res.waveDetails.mixed1B;
    if (!m1 || m1.singleScrapShapeSnap || m1.basicPolarityPlacements < 10) continue;

    const sig = structuralSignature(cand);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);
    stdFound++;
    results.push({ bucket: '2D-box-std', level: cand, res });
    console.log(`  [2D-Std] #${stdFound}: 4x4 SEAL |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} polB=${m1.basicPolarityPlacements} polS=${m1.strictPolarityPlacements} ev=[${res.audit.eventsHit.join(',')}]`);
  }

  let swFound = 0;
  for (let attempt = 0; attempt < maxAttempts && swFound < targetSw; attempt++) {
    const rows = 4;
    const cols = 4;
    const nScraps = rand() < 0.4 ? 1 : 2;
    const scraps = [];
    for (let i = 0; i < nScraps; i++) {
      const k = pick(rand, shapePool);
      const anc = pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[k] }));
      scraps.push(makeScrap(`${k}_${i + 1}`, k, anc));
    }
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    let shadowCount = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].hasOpaque) shadowCount++;
    if (shadowCount < 5 || shadowCount > 9) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: true,
      maxWalls: 1,
      maxIntEdges: 1,
    });
    const pols = pick(rand, [['dark', 'dark', 'light'], ['dark', 'light', 'light']]);
    const placed = randomMixedArrowsAwake(rand, rows, cols, pols, wallSet, grid);
    if (!placed) continue;
    const trayArrows = placed.map(({ r, c, ...rest }) => rest);

    const draft = {
      id: `rework-ch8-box-sw-${swFound + 1}`,
      chapter: 8,
      title: `MixSwB${swFound + 1}`,
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      edgeWalls,
      targets: [],
      trayArrows,
      scraps,
      requiredEvents: [],
    };
    const sim = simulateBlink(draft, placed, null, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
    if (!sim.events.includes('PERIMETER_WALL_BOUNCE')) continue;
    if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;
    if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;

    const finals = sim.finalArrows;
    if (finals.some((f) => wallSet.has(`${f.r},${f.c}`))) continue;
    const startSet = new Set(placed.map((a) => `${a.r},${a.c}`));
    if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

    const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
    const quickAudit = solveLevel(cand, { maxStates: 6000 });
    if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;

    const req = ['PERIMETER_WALL_BOUNCE'];
    for (const e of ['SEAM_CLASH', 'SHARED_SHADOW_STATUE', 'LIGHT_CATCH']) {
      if (quickAudit.eventsHit.includes(e)) req.push(e);
    }
    cand.requiredEvents = req.slice(0, 3);

    const res = fullCandidateAudit(cand);
    if (!res.ok) continue;
    if (res.audit.totalPlacements < 60) continue;
    const sw = res.waveDetails.switcheroo;
    if (!sw || sw.allAwakePlacements < 24) continue;

    const sig = structuralSignature(cand);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);
    swFound++;
    results.push({ bucket: '2D-box-sw', level: cand, res });
    console.log(`  [2D-Sw] #${swFound}: 4x4 SEAL SW |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
  }
  return results;
}

const seed = Number(process.argv[2]) || 202701028;
const rand = mulberry32(seed);
console.log(`=== Mining Wave 2 (Ch. 8 Mixed Polarity) with seed=${seed} ===`);
const b2a = mine2A(rand, 14, 65000);
const b2b = mine2B(rand, 12, 8000);
const b2c = mine2C(rand, 10, 55000);
const b2d = mine2D(rand, 6, 6, 55000);

const all = [...b2a, ...b2b, ...b2c, ...b2d];
console.log(`\nSummary: 2A=${b2a.length}, 2B=${b2b.length}, 2C=${b2c.length}, 2D=${b2d.length} | Total=${all.length}`);

const outPath = path.join(ROOT_DIR, 'tools/wave2_shortlist.json');
fs.writeFileSync(
  outPath,
  JSON.stringify(
    all.map((x) => ({
      bucket: x.bucket,
      level: x.level,
      metrics: {
        totalPlacements: x.res.audit.totalPlacements,
        nearMissCount: x.res.audit.nearMissCount,
        ticks: x.res.audit.minTicks,
        couplingDepth: x.res.audit.couplingDepth,
        localLoopRate: x.res.fun.localLoopRate,
        hasEarlyFreezeStatue: x.res.hasEarlyFreezeStatue,
        eventsHit: x.res.audit.eventsHit,
        waveDetails: x.res.waveDetails,
        placementText: x.res.audit.effectiveSolutions[0]?.placementText,
        traceText: x.res.audit.effectiveSolutions[0]?.traceText,
      },
    })),
    null,
    2
  )
);
console.log(`Wrote shortlist to ${outPath}`);
