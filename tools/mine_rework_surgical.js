#!/usr/bin/env node
/**
 * BLINK— Wave 3 Miner: Surgical Campaign Upgrades (Ch. 1 Exam, Ch. 4 Optics, Ch. 5 2B, Ch. 6 Optics Sw)
 * Mines high-signal shortlists (8-12 per slot) for strict 4-Pass Human-Eye Audit:
 *   - 3A (ch1-drafting): 5x5 monochrome Std 1B, <=3 arrows, 2 scraps, >=2 events, naiveCoverDodge===0 or >=6
 *   - 3B (ch4-redshift): 4x5/5x5 Optics Std 1B, 2-3 arrows, Red+Blue gels, >=5 color-matched grids, >=2 optical events + cross-color interaction
 *   - 3C (ch5-detent):   5x5 monochrome Std 2B, 2-3 arrows, 1-2 scraps, 1B:0, greedyB1TargetGrabWins===0
 *   - 3D (ch6-darkbox):  4x4/5x5 Optics Switcheroo (incl. Sealed Box), 2-3 arrows, allAwake>=24, zero EARLY_FREEZE_STATUE
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisibilityGrid,
  isArrowAwake,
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

function makeScrap(id, shapeKey, kind = 'opaque', pinnedAt = undefined) {
  const s = { id, kind, shape: SHAPES[shapeKey] };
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

function randomWallsAndEdges(rand, rows, cols, { sealed = false, maxWalls = 2, maxIntEdges = 1 } = {}) {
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

// =====================================================================
// BUCKET 3A: Ch. 1 Exam (replaces rep-ch1-ex-01-drafting)
// 5x5 monochrome Std 1B, 3 arrows max, 2 scraps, CW only (Ch. 1!), >=2 events
// =====================================================================
function mine3A(rand, targetCount = 10, maxAttempts = 50000) {
  const shapePool = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'P3'];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 5;
    const cols = 5;
    const k1 = pick(rand, shapePool);
    const k2 = pick(rand, shapePool);
    // Avoid complementary L-pairs that snap into a 2x2 square (Drafting flaw!)
    if (k1.startsWith('L3') && k2.startsWith('L3')) continue;
    const scraps = [makeScrap(`${k1}_1`, k1), makeScrap(`${k2}_2`, k2)];

    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 2,
      maxIntEdges: 0, // Ch. 1 uses solid walls only (no thin edge walls)
    });

    const shadowCells = [];
    const litCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (wallSet.has(`${r},${c}`)) continue;
        if (grid[r][c].hasOpaque) shadowCells.push([r, c]);
        else litCells.push([r, c]);
      }
    }
    if (shadowCells.length < 3 || litCells.length < 3) continue;

    let hit = false;
    for (let trial = 0; trial < 4 && !hit; trial++) {
      const nArrows = 3;
      const wakeAll = rand() < 0.7;
      const chosen = [];
      const used = new Set();
      const wakeCount = wakeAll ? 3 : 2;
      for (let i = 0; i < wakeCount; i++) {
        const cell = pick(rand, shadowCells);
        const k = `${cell[0]},${cell[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cell); }
      }
      if (!wakeAll) {
        const cell = pick(rand, litCells);
        const k = `${cell[0]},${cell[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cell); }
      }
      if (chosen.length !== nArrows) continue;

      const ids = ['A', 'B', 'C'];
      const arrows = chosen.map((cell, i) => ({
        id: ids[i],
        r: cell[0],
        c: cell[1],
        dir: pick(rand, DIRS),
        turn: 'CW', // Ch. 1 is strictly CW
        color: 'black',
        polarity: 'dark',
      }));

      const draft = {
        id: `rework-ch1-draft-${results.length + 1}`,
        chapter: 1,
        title: `Ch1Ex${results.length + 1}`,
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls,
        edgeWalls,
        targets: [],
        arrows,
        scraps,
        replaces: 'rep-ch1-ex-01-drafting',
        requiredEvents: [],
      };

      const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
      if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      const hasClash = sim.events.some((e) => e.startsWith('CLASH_'));
      const hasStatue = sim.events.includes('STATUE_BOUNCE');
      if (!hasClash && !hasStatue) continue;

      const finals = sim.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      // Either all 3 finals are targets, or 2 finals (if 3rd was a lit statue or off-target mover)
      const targetOpts = [];
      if (wakeAll && !finals.some((f) => startSet.has(`${f.r},${f.c}`))) {
        targetOpts.push(finals.map((f) => [f.r, f.c]));
      }
      for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
        const t1 = [finals[i].r, finals[i].c];
        const t2 = [finals[j].r, finals[j].c];
        if (!startSet.has(`${t1[0]},${t1[1]}`) && !startSet.has(`${t2[0]},${t2[1]}`)) {
          targetOpts.push([t1, t2]);
        }
      }

      for (const targets of targetOpts) {
        const cand = { ...draft, targets };
        const quickAudit = solveLevel(cand, { maxStates: 2500 });
        if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
        if (quickAudit.hasDeadDumpOverlap) continue;
        if ((quickAudit.eventsHit || []).length < 2) continue;

        const req = quickAudit.eventsHit.filter((e) =>
          ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'WALL_BOUNCE', 'OVERLAP_REQUIRED'].includes(e)
        );
        if (req.length < 2) continue;
        cand.requiredEvents = req.slice(0, 3);

        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        const c1 = res.waveDetails.ch1Std1B;
        if (!c1 || !c1.passesCh1Gate) continue;

        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig);
        hit = true;
        results.push({ bucket: '3A-ch1-exam', level: cand, res });
        console.log(`  [3A] #${results.length}: 5x5 ${targets.length}t |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} naiveG=${c1.naiveCoverDodgeGrids} naiveW=${c1.naiveCoverDodgeWins} ev=[${res.audit.eventsHit.join(',')}]`);
        break;
      }
    }
  }
  return results;
}

// =====================================================================
// BUCKET 3B: Ch. 4 Optics (replaces rep-ch4-opt-01-redshift)
// 4x5 or 5x5 Optics Std 1B, 2-3 arrows, Red+Blue gels, >=5 color-matched grids, >=2 optical events + cross-color interaction
// =====================================================================
function mine3B(rand, targetCount = 10, maxAttempts = 50000) {
  const gelShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'P3', 'R2x3', 'R3x2'];
  const colorSets = [
    ['red', 'blue'],
    ['red', 'blue', 'black'],
    ['red', 'red', 'blue'],
    ['red', 'blue', 'blue'],
  ];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5;
    const cols = 5;
    const kR = pick(rand, gelShapes);
    const kB = pick(rand, gelShapes);
    const scraps = [makeScrap(`Red_${kR}`, kR, 'red'), makeScrap(`Blue_${kB}`, kB, 'blue')];

    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 2,
      maxIntEdges: 0,
    });

    let hit = false;
    for (let trial = 0; trial < 4 && !hit; trial++) {
      const colsArr = pick(rand, colorSets);
      const used = new Set(wallSet);
      const arrows = [];
      const counts = { red: 0, blue: 0, black: 0 };
      let okPlace = true;
      for (const col of colsArr) {
        const pool = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (used.has(`${r},${c}`)) continue;
            if (isArrowAwake(grid[r][c], col, 'dark')) pool.push([r, c]);
          }
        }
        if (pool.length === 0) { okPlace = false; break; }
        const cell = pick(rand, pool);
        used.add(`${cell[0]},${cell[1]}`);
        counts[col]++;
        const prefix = col === 'red' ? 'R' : col === 'blue' ? 'B' : 'K';
        arrows.push({
          id: `${prefix}${counts[col]}`,
          r: cell[0],
          c: cell[1],
          dir: pick(rand, DIRS),
          turn: pick(rand, TURNS),
          color: col,
          polarity: 'dark',
        });
      }
      if (!okPlace) continue;

      const draft = {
        id: `rework-ch4-opt-${results.length + 1}`,
        chapter: 4,
        title: `Optic${results.length + 1}`,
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
        replaces: 'rep-ch4-opt-01-redshift',
        requiredEvents: [],
      };

      const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
      if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;

      const finals = sim.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
      const quickAudit = solveLevel(cand, { maxStates: 2500 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      if (quickAudit.hasDeadDumpOverlap) continue;

      const req = [];
      for (const e of ['SHARED_GEL_STATUE', 'OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE']) {
        if (quickAudit.eventsHit.includes(e)) req.push(e);
      }
      cand.requiredEvents = req.slice(0, 3);

      const res = fullCandidateAudit(cand);
      if (!res.ok) continue;
      const c4 = res.waveDetails.ch4Optics1B;
      if (!c4 || !c4.passesCh4Gate) continue;

      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      hit = true;
      results.push({ bucket: '3B-ch4-optics', level: cand, res });
      console.log(`  [3B] #${results.length}: ${rows}x${cols} ${colsArr.join('+')} |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} cmG=${c4.colorMatchedGrids} optEv=[${c4.opticalEvents.join(',')}] ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

// =====================================================================
// BUCKET 3C: Ch. 5 Double Blink (replaces rep-ch5-2b-02-detent)
// 5x5 monochrome Std 2B, 2-3 arrows, 1-2 scraps, 1B:0, greedyB1TargetGrabWins===0
// =====================================================================
function mine3C(rand, targetCount = 10, maxAttempts = 8000) {
  const singleShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'P3', 'R2x3', 'R3x2'];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 5;
    const cols = 5;
    const k = pick(rand, singleShapes);
    const scraps = [makeScrap(`${k}_1`, k)];
    const allP = enumerateSingleBlinkPlacements({ rows, cols, scraps });
    if (allP.length < 9 || allP.length > 20) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 3,
      maxIntEdges: 1,
    });

    const nArrows = rand() < 0.6 ? 2 : 3;
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) cells.push([r, c]);
    const idx = [];
    while (idx.length < nArrows) {
      const v = Math.floor(rand() * cells.length);
      if (!idx.includes(v)) idx.push(v);
    }
    const ids = ['A', 'B', 'C'];
    const arrows = idx.map((ci, i) => ({
      id: ids[i],
      r: cells[ci][0],
      c: cells[ci][1],
      dir: pick(rand, DIRS),
      turn: pick(rand, TURNS),
      color: 'black',
      polarity: 'dark',
    }));

    const draft = {
      id: `rework-ch5-2b-${results.length + 1}`,
      chapter: 5,
      title: `DblBlk${results.length + 1}`,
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
      replaces: 'rep-ch5-2b-02-detent',
      requiredEvents: [],
    };

    const settledB1 = [];
    for (const p1 of allP) {
      const sim1 = simulateBlink(draft, arrows, p1, { recordFrames: true });
      if (sim1.status === 'SETTLED' && sim1.ticks >= 2 && sim1.ticks <= 4) {
        settledB1.push({ p1, sim1 });
      }
    }
    if (settledB1.length < 6) continue;

    let found = false;
    for (let b1Try = 0; b1Try < Math.min(4, settledB1.length) && !found; b1Try++) {
      const { p1, sim1 } = pick(rand, settledB1);
      for (const p2 of allP) {
        if (found) break;
        const sim2 = simulateBlink(draft, sim1.finalArrows, p2, { recordFrames: true });
        if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim2.ticks > 5) continue;
        const tot = sim1.ticks + sim2.ticks;
        if (tot < 4 || tot > 8) continue;
        if (sim1.events.includes('EARLY_FREEZE_STATUE') || sim2.events.includes('EARLY_FREEZE_STATUE')) continue;

        const b1Moved = new Set();
        for (const f of sim1.frames) for (const a of f.actions) if (a.action === 'MOVE') b1Moved.add(a.id);
        const b2Moved = new Set();
        for (const f of sim2.frames) for (const a of f.actions) if (a.action === 'MOVE') b2Moved.add(a.id);
        const allMoved = new Set([...b1Moved, ...b2Moved]);
        if (b1Moved.size === 0 || b2Moved.size === 0 || allMoved.size < nArrows) continue;

        const evs = new Set([...sim1.events, ...sim2.events]);
        if (![...evs].some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;

        const finals = sim2.finalArrows;
        const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
        if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

        const targets = finals.map((f) => [f.r, f.c]);
        const tSet = new Set(targets.map((t) => t.join(',')));
        if (sim1.finalArrows.some((a) => tSet.has(`${a.r},${a.c}`))) continue;

        const cand = { ...draft, targets };
        const quickAudit = solveLevel(cand, { maxStates: 6000 });
        if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
        if (!quickAudit.eventsHit.includes('MULTI_BLINK_REQUIRED')) continue;

        const req = ['MULTI_BLINK_REQUIRED'];
        for (const e of ['STATUE_BOUNCE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'WALL_BOUNCE']) {
          if (quickAudit.eventsHit.includes(e)) req.push(e);
        }
        cand.requiredEvents = req.slice(0, 3);

        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        if (res.fun.isFrontLoadedMopUp) continue;
        const c5 = res.waveDetails.ch5DoubleBlink;
        if (!c5 || !c5.passesCh5Gate) continue;

        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig);
        found = true;
        results.push({ bucket: '3C-ch5-2b', level: cand, res });
        console.log(`  [3C] #${results.length}: 5x5 ${nArrows}a ${k} |S|=${res.audit.totalPlacements} t=${sim1.ticks}+${sim2.ticks} sB1=${c5.settledB1} gW=${c5.greedyB1TargetGrabWins} ev=[${res.audit.eventsHit.join(',')}]`);
      }
    }
  }
  return results;
}

// =====================================================================
// BUCKET 3D: Ch. 6 Crucible Optics Switcheroo (replaces ch6-11-darkbox)
// 4x4 or 5x5 Optics Switcheroo (incl. Sealed Box!), 2-3 arrows, allAwake >= 24, zero EFS
// =====================================================================
function mine3D(rand, targetCount = 10, maxAttempts = 25000) {
  const gelShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'Plus'];
  const colorSets = [
    ['red', 'blue', 'black'],
    ['red', 'red', 'blue'],
    ['red', 'blue', 'blue'],
    ['red', 'blue'],
  ];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const sealed = rand() < 0.5;
    const rows = sealed ? 4 : rand() < 0.5 ? 4 : 5;
    const cols = sealed ? 4 : 5;
    const kR = pick(rand, gelShapes);
    const kB = pick(rand, gelShapes);
    const ancR = pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[kR] }));
    const ancB = pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[kB] }));
    const scraps = [makeScrap(`Red_${kR}`, kR, 'red', ancR), makeScrap(`Blue_${kB}`, kB, 'blue', ancB)];
    const { grid } = computeVisibilityGrid(rows, cols, scraps);

    // Ensure overlap pocket exists
    let pocketCount = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].hasRed && grid[r][c].hasBlue) pocketCount++;
    if (pocketCount < 1) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed,
      maxWalls: 1,
      maxIntEdges: sealed ? 1 : 2,
    });

    let hit = false;
    for (let trial = 0; trial < 8 && !hit; trial++) {
      const colsArr = pick(rand, colorSets);
      const used = new Set(wallSet);
      const placed = [];
      const counts = { red: 0, blue: 0, black: 0 };
      let okPlace = true;
      for (const col of colsArr) {
        const pool = [];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            if (used.has(`${r},${c}`)) continue;
            if (isArrowAwake(grid[r][c], col, 'dark')) pool.push([r, c]);
          }
        }
        if (pool.length === 0) { okPlace = false; break; }
        const cell = pick(rand, pool);
        used.add(`${cell[0]},${cell[1]}`);
        counts[col]++;
        const prefix = col === 'red' ? 'R' : col === 'blue' ? 'B' : 'K';
        placed.push({
          id: `${prefix}${counts[col]}`,
          r: cell[0],
          c: cell[1],
          dir: pick(rand, DIRS),
          turn: pick(rand, TURNS),
          color: col,
          polarity: 'dark',
        });
      }
      if (!okPlace) continue;

      const trayArrows = placed.map(({ r, c, ...rest }) => rest);
      const draft = {
        id: `rework-ch6-darkbox-${results.length + 1}`,
        chapter: 6,
        title: `OptSw${results.length + 1}`,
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
        replaces: 'ch6-11-darkbox',
        requiredEvents: [],
      };

      const sim = simulateBlink(draft, placed, null, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8) continue;
      if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      if (sealed && !sim.events.includes('PERIMETER_WALL_BOUNCE')) continue;
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE' || e === 'SHARED_GEL_STATUE')) continue;

      const finals = sim.finalArrows;
      if (finals.some((f) => wallSet.has(`${f.r},${f.c}`))) continue;
      const startSet = new Set(placed.map((a) => `${a.r},${a.c}`));
      if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
      const quickAudit = solveLevel(cand, { maxStates: 6000 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;

      const req = [];
      for (const e of ['SHARED_GEL_STATUE', 'OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK', 'PERIMETER_WALL_BOUNCE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE']) {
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
      hit = true;
      results.push({ bucket: sealed ? '3D-ch6-seal-sw' : '3D-ch6-open-sw', level: cand, res });
      console.log(`  [3D] #${results.length}: ${rows}x${cols} ${sealed ? 'SEAL' : 'OPEN'} ${colsArr.join('+')} |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

const seed = Number(process.argv[2]) || 202701031;
const rand = mulberry32(seed);
console.log(`=== Mining Wave 3 (Surgical Ch. 1, 4, 5, 6) with seed=${seed} ===`);
const b3a = mine3A(rand, 10, 50000);
const b3b = mine3B(rand, 10, 50000);
const b3c = mine3C(rand, 10, 8000);
const b3d = mine3D(rand, 10, 25000);

const all = [...b3a, ...b3b, ...b3c, ...b3d];
console.log(`\nSummary: 3A=${b3a.length}, 3B=${b3b.length}, 3C=${b3c.length}, 3D=${b3d.length} | Total=${all.length}`);

const outPath = path.join(ROOT_DIR, 'tools/wave3_shortlist.json');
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
