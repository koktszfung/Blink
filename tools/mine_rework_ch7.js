#!/usr/bin/env node
/**
 * BLINK— Wave 1 Miner v3: Ch. 7 Pure Light Overhaul (Tuned High-Yield Anti-Autopilot)
 * Mines rich shortlists across 4 Pure Light archetypes:
 *   - 1A (ch7-carve): Cramped "Carve the Light" Overlap Compression (Std 1B, 3x4/4x4, 3 scraps area>=7, OVERLAP_REQUIRED, mid-flight catch / pinned statue)
 *   - 1B (ch7-2b):    Pure Light 2-Blink Pin & Release (Std 2B, 4x4/4x5, 1-2 scraps, 1B:0, greedyTargetB1Wins===0)
 *   - 1C (ch7-box):   Pure Light Sealed 4x4 Clockwork Boxes (Std 1B w/ mid-flight/pinned catch + Sw 1B)
 *   - 1D (ch7-sw):    Pure Light Switcheroo (4x4 / 4x5, 3 tray arrows, |S|>=60, zero EARLY_FREEZE_STATUE)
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

function hasOverlap(rows, cols, scraps, anchors) {
  const counts = new Uint8Array(rows * cols);
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) {
      const idx = (ar + dr) * cols + (ac + dc);
      counts[idx]++;
      if (counts[idx] >= 2) return true;
    }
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

function sampleArrows(rand, rows, cols, count, wallSet, grid, { allowOnePinned = false } = {}) {
  const lit = [];
  const shadow = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (grid[r][c].hasOpaque) shadow.push([r, c]);
      else lit.push([r, c]);
    }
  }
  const pinOne = allowOnePinned && shadow.length > 0 && rand() < 0.45;
  const needLit = pinOne ? count - 1 : count;
  if (lit.length < needLit) return null;

  const chosen = [];
  const used = new Set();
  for (let i = 0; i < needLit; i++) {
    for (let t = 0; t < 15; t++) {
      const cell = pick(rand, lit);
      const k = `${cell[0]},${cell[1]}`;
      if (!used.has(k)) {
        used.add(k);
        chosen.push(cell);
        break;
      }
    }
  }
  if (pinOne) {
    const cell = pick(rand, shadow);
    chosen.push(cell);
  }
  if (chosen.length !== count) return null;
  const ids = ['A', 'B', 'C'];
  return chosen.map((cell, i) => ({
    id: ids[i],
    r: cell[0],
    c: cell[1],
    dir: pick(rand, DIRS),
    turn: pick(rand, TURNS),
    color: 'black',
    polarity: 'light',
  }));
}

// =====================================================================
// BUCKET 1A: Cramped "Carve the Light" Overlap Compression (Std 1B)
// 3x4 or 4x4, 3 scraps (area >= 7), OVERLAP_REQUIRED, mid-flight catch OR shadow-pinned statue!
// =====================================================================
function mine1A(rand, targetCount = 12, maxAttempts = 60000) {
  const bigShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];
  const allShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.4 ? 3 : 4;
    const cols = 4;
    const k1 = pick(rand, bigShapes);
    const k2 = pick(rand, bigShapes);
    const k3 = pick(rand, allShapes);
    const scraps = [makeScrap(`${k1}_1`, k1), makeScrap(`${k2}_2`, k2), makeScrap(`${k3}_3`, k3)];
    const totalArea = scraps.reduce((a, s) => a + s.shape.length, 0);
    if (totalArea < 7 || totalArea > 10) continue;

    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    if (anchorsLists.some((l) => l.length === 0)) continue;
    const estSpace = anchorsLists.reduce((a, l) => a * l.length, 1);
    if (estSpace < 45 || estSpace > 3600) continue;

    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors) || !hasOverlap(rows, cols, scraps, anchors)) continue;

    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 1,
      maxIntEdges: 1,
    });

    // Try 4 arrow configs per scrap layout for speed!
    let hitOnLayout = false;
    for (let trial = 0; trial < 4 && !hitOnLayout; trial++) {
      const arrows = sampleArrows(rand, rows, cols, 3, wallSet, grid, { allowOnePinned: true });
      if (!arrows) continue;

      const draft = {
        id: `rework-ch7-carve-${results.length + 1}`,
        chapter: 7,
        title: `Carve${results.length + 1}`,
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
      const hasClash = sim.events.some((e) => e.startsWith('CLASH_'));
      const hasStatue = sim.events.includes('STATUE_BOUNCE');
      if (!hasClash && !hasStatue) continue;
      const hasEFS = sim.events.includes('EARLY_FREEZE_STATUE');
      if (hasEFS && results.filter((r) => r.res.hasEarlyFreezeStatue).length >= 3) continue;

      const finals = sim.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
        const k = 3 - i - j;
        // 3rd arrow k must sit in shadow (either pinned at start as a statue, or caught mid-flight!)
        if (!grid[finals[k].r][finals[k].c].hasOpaque) continue;
        const t1 = [finals[i].r, finals[i].c];
        const t2 = [finals[j].r, finals[j].c];
        if (startSet.has(`${t1[0]},${t1[1]}`) || startSet.has(`${t2[0]},${t2[1]}`)) continue;
        if (t1[0] === t2[0] && t1[1] === t2[1]) continue;

        const cand = { ...draft, targets: [t1, t2] };
        const quickAudit = solveLevel(cand, { maxStates: 4000 });
        if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
        if (!quickAudit.eventsHit.includes('OVERLAP_REQUIRED') || quickAudit.hasDeadDumpOverlap) continue;

        const req = ['LIGHT_CATCH', 'OVERLAP_REQUIRED'];
        for (const e of ['STATUE_BOUNCE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL']) {
          if (quickAudit.eventsHit.includes(e)) {
            req.push(e);
            break;
          }
        }
        cand.requiredEvents = req;

        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        const p1 = res.waveDetails.pureLight1B;
        if (!p1 || !p1.passesAntiAutopilot || p1.covTargetsDodgeOpenWins !== 0) continue;
        if (p1.midFlightCatches === 0 && p1.pinnedStarts.length === 0) continue;

        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig);
        hitOnLayout = true;
        results.push({ bucket: '1A-carve', level: cand, res });
        console.log(`  [1A] #${results.length}: ${rows}x${cols} |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} efs=${res.hasEarlyFreezeStatue} midC=${p1.midFlightCatches} pin=[${p1.pinnedStarts}] dStartF=${p1.covTargetsDodgeStartsFailing} ev=[${res.audit.eventsHit.join(',')}]`);
        break;
      }
    }
  }
  return results;
}

// =====================================================================
// BUCKET 1B: Pure Light 2-Blink Pin & Release (Std 2B)
// 4x5 with 1 scrap (s1=10..16, |S|=100..256) OR 4x4 with 2 small scraps (s1=16..54)
// =====================================================================
function mine1B(rand, targetCount = 12, maxAttempts = 12000) {
  const singleShapes4x5 = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];
  const pairShapes4x4 = ['H2', 'V2', 'H3', 'V3', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'S2'];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const useOneOn4x5 = rand() < 0.7;
    const rows = 4;
    const cols = useOneOn4x5 ? 5 : 4;
    let scraps;
    if (useOneOn4x5) {
      const k = pick(rand, singleShapes4x5);
      scraps = [makeScrap(`${k}_1`, k)];
    } else {
      const k1 = pick(rand, ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR']);
      const k2 = pick(rand, pairShapes4x4);
      scraps = [makeScrap(`${k1}_1`, k1), makeScrap(`${k2}_2`, k2)];
    }
    const allP = enumerateSingleBlinkPlacements({ rows, cols, scraps });
    if (allP.length < 10 || allP.length > 72) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 2,
      maxIntEdges: 2,
    });

    const nArrows = rand() < 0.65 ? 2 : 3;
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) cells.push([r, c]);
    if (cells.length < nArrows) continue;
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
      polarity: 'light',
    }));

    const draft = {
      id: `rework-ch7-2b-${results.length + 1}`,
      chapter: 7,
      title: `PinRel${results.length + 1}`,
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
      if (scraps.length === 2 && hasDeadDump(rows, cols, scraps, p1)) continue;
      const sim1 = simulateBlink(draft, arrows, p1, { recordFrames: true });
      if (sim1.status === 'SETTLED') settledB1List.push({ p1, sim1 });
    }
    if (settledB1List.length < 8) continue;

    // Try up to 4 promising B1 states where 1 <= b1Ticks <= 4 (allow 1-tick pin/step or 2-4 tick bounce!)
    const goodB1 = settledB1List.filter(({ sim1 }) => sim1.ticks >= 1 && sim1.ticks <= 4);
    if (goodB1.length === 0) continue;

    let foundOnBoard = false;
    for (let b1Try = 0; b1Try < Math.min(4, goodB1.length) && !foundOnBoard; b1Try++) {
      const { p1, sim1 } = pick(rand, goodB1);
      for (const p2 of allP) {
        if (foundOnBoard) break;
        if (scraps.length === 2 && hasDeadDump(rows, cols, scraps, p2)) continue;
        const sim2 = simulateBlink(draft, sim1.finalArrows, p2, { recordFrames: true });
        if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim2.ticks > 6) continue;
        const totTicks = sim1.ticks + sim2.ticks;
        if (totTicks < 4 || totTicks > 8) continue;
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
        if (quickAudit.hasDeadDumpOverlap) continue;

        const req = ['MULTI_BLINK_REQUIRED', 'LIGHT_CATCH'];
        for (const e of ['STATUE_BOUNCE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL']) {
          if (quickAudit.eventsHit.includes(e)) {
            req.push(e);
            break;
          }
        }
        cand.requiredEvents = req;

        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        if (res.fun.isFrontLoadedMopUp) continue;
        const p2m = res.waveDetails.pureLight2B;
        if (!p2m || p2m.oneBlinkWins !== 0 || p2m.settledB1 < 8 || p2m.greedyTargetB1Wins !== 0) continue;

        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig);
        foundOnBoard = true;
        results.push({ bucket: '1B-2b', level: cand, res });
        console.log(`  [1B] #${results.length}: ${rows}x${cols} ${nArrows}a ${scraps.length}s |S|=${res.audit.totalPlacements} t=${sim1.ticks}+${sim2.ticks} sB1=${p2m.settledB1} pinB1=[${p2m.b1PinnedArrows}] ev=[${res.audit.eventsHit.join(',')}]`);
      }
    }
  }
  return results;
}

// =====================================================================
// BUCKET 1C: Pure Light Sealed 4x4 Clockwork Boxes (Std 1B + Sw 1B)
// =====================================================================
function mine1C(rand, targetStd = 8, targetSw = 6, maxAttempts = 40000) {
  const results = [];
  const seenSigs = new Set();
  const shapePool = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];

  let stdFound = 0;
  for (let attempt = 0; attempt < maxAttempts && stdFound < targetStd; attempt++) {
    const rows = 4;
    const cols = 4;
    const nScraps = rand() < 0.6 ? 2 : 3;
    const scraps = [];
    for (let i = 0; i < nScraps; i++) {
      const k = pick(rand, shapePool);
      scraps.push(makeScrap(`${k}_${i + 1}`, k));
    }
    const anchorsLists = scraps.map((s) => getLegalScrapAnchors({ rows, cols }, s));
    const estSpace = anchorsLists.reduce((a, l) => a * l.length, 1);
    if (estSpace < 50 || estSpace > 2000) continue;

    const anchors = anchorsLists.map((l) => pick(rand, l));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: true,
      maxWalls: 1,
      maxIntEdges: 1,
    });
    const arrows = sampleArrows(rand, rows, cols, 3, wallSet, grid, { allowOnePinned: true });
    if (!arrows) continue;

    const draft = {
      id: `rework-ch7-box-std-${stdFound + 1}`,
      chapter: 7,
      title: `BoxStd${stdFound + 1}`,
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
    if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;
    if (sim.events.includes('EARLY_FREEZE_STATUE')) continue;

    const finals = sim.finalArrows;
    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
      const k = 3 - i - j;
      if (!grid[finals[k].r][finals[k].c].hasOpaque) continue;
      const t1 = [finals[i].r, finals[i].c];
      const t2 = [finals[j].r, finals[j].c];
      if (startSet.has(`${t1[0]},${t1[1]}`) || startSet.has(`${t2[0]},${t2[1]}`)) continue;

      const cand = { ...draft, targets: [t1, t2] };
      const quickAudit = solveLevel(cand, { maxStates: 2500 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      if (quickAudit.hasDeadDumpOverlap) continue;
      const req = ['PERIMETER_WALL_BOUNCE', 'LIGHT_CATCH'];
      for (const e of ['STATUE_BOUNCE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL']) {
        if (quickAudit.eventsHit.includes(e)) {
          req.push(e);
          break;
        }
      }
      cand.requiredEvents = req;
      const res = fullCandidateAudit(cand);
      if (!res.ok) continue;
      const p1 = res.waveDetails.pureLight1B;
      if (!p1 || !p1.passesAntiAutopilot || p1.covTargetsDodgeOpenWins !== 0) continue;
      if (p1.midFlightCatches === 0 && p1.pinnedStarts.length === 0) continue;
      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      stdFound++;
      results.push({ bucket: '1C-box-std', level: cand, res });
      console.log(`  [1C-Std] #${stdFound}: 4x4 SEAL |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} midC=${p1.midFlightCatches} pin=[${p1.pinnedStarts}] locL=${res.fun.localLoopRate.toFixed(3)} ev=[${res.audit.eventsHit.join(',')}]`);
      break;
    }
  }

  // 1C-Sw: 4x4 Sealed Box Switcheroo — try 10 arrow placements per board!
  let swFound = 0;
  for (let attempt = 0; attempt < Math.floor(maxAttempts / 2) && swFound < targetSw; attempt++) {
    const rows = 4;
    const cols = 4;
    const nScraps = rand() < 0.35 ? 1 : 2;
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
    const litCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!wallSet.has(`${r},${c}`) && !grid[r][c].hasOpaque) litCells.push([r, c]);
      }
    }
    if (litCells.length < 5) continue;

    let hit = false;
    for (let trial = 0; trial < 10 && !hit; trial++) {
      const trayArrows = [
        { id: 'A1', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
        { id: 'A2', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
        { id: 'A3', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
      ];
      const idx = [];
      while (idx.length < 3) {
        const v = Math.floor(rand() * litCells.length);
        if (!idx.includes(v)) idx.push(v);
      }
      const placed = trayArrows.map((a, i) => ({ ...a, r: litCells[idx[i]][0], c: litCells[idx[i]][1] }));
      const draft = {
        id: `rework-ch7-box-sw-${swFound + 1}`,
        chapter: 7,
        title: `BoxSw${swFound + 1}`,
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
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;

      const finals = sim.finalArrows;
      if (finals.some((f) => !grid[f.r][f.c].hasOpaque || wallSet.has(`${f.r},${f.c}`))) continue;
      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };

      const quickAudit = solveLevel(cand, { maxStates: 6000 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      const req = ['PERIMETER_WALL_BOUNCE', 'LIGHT_CATCH'];
      for (const e of ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE']) {
        if (quickAudit.eventsHit.includes(e)) {
          req.push(e);
          break;
        }
      }
      cand.requiredEvents = req;

      const res = fullCandidateAudit(cand);
      if (!res.ok) continue;
      if (res.audit.totalPlacements < 60) continue;
      const sw = res.waveDetails.switcheroo;
      if (!sw || sw.allAwakePlacements < 24) continue;

      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);
      swFound++;
      hit = true;
      results.push({ bucket: '1C-box-sw', level: cand, res });
      console.log(`  [1C-Sw] #${swFound}: 4x4 SEAL SW |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} locL=${res.fun.localLoopRate.toFixed(3)} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }

  return results;
}

// =====================================================================
// BUCKET 1D: Pure Light Switcheroo (Open / Internal Edge-Wall, 4x4 or 4x5)
// =====================================================================
function mine1D(rand, targetCount = 8, maxAttempts = 20000) {
  const results = [];
  const seenSigs = new Set();
  const pinShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR'];

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 4;
    const cols = rand() < 0.6 ? 4 : 5;
    const scraps = [];
    for (let i = 0; i < 2; i++) {
      const k = pick(rand, pinShapes);
      const anc = pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[k] }));
      scraps.push(makeScrap(`${k}_${i + 1}`, k, anc));
    }
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    let shadowCount = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].hasOpaque) shadowCount++;
    if (shadowCount < 4 || shadowCount > 8) continue;

    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, {
      sealed: false,
      maxWalls: 1,
      maxIntEdges: 2,
    });
    const litCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!wallSet.has(`${r},${c}`) && !grid[r][c].hasOpaque) litCells.push([r, c]);
      }
    }
    if (litCells.length < 5) continue;

    let hit = false;
    for (let trial = 0; trial < 10 && !hit; trial++) {
      const trayArrows = [
        { id: 'A1', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
        { id: 'A2', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
        { id: 'A3', dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: 'black', polarity: 'light' },
      ];
      const idx = [];
      while (idx.length < 3) {
        const v = Math.floor(rand() * litCells.length);
        if (!idx.includes(v)) idx.push(v);
      }
      const placed = trayArrows.map((a, i) => ({ ...a, r: litCells[idx[i]][0], c: litCells[idx[i]][1] }));
      const draft = {
        id: `rework-ch7-sw-${results.length + 1}`,
        chapter: 7,
        title: `LightSw${results.length + 1}`,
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
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;

      const finals = sim.finalArrows;
      if (finals.some((f) => !grid[f.r][f.c].hasOpaque || wallSet.has(`${f.r},${f.c}`))) continue;
      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };

      const quickAudit = solveLevel(cand, { maxStates: 6000 });
      if (quickAudit.rawSolutions !== 1 || quickAudit.uniqueEffectiveSolutions !== 1) continue;
      const req = ['LIGHT_CATCH'];
      for (const e of ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'EDGE_WALL_BOUNCE']) {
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
      results.push({ bucket: '1D-sw', level: cand, res });
      console.log(`  [1D-Sw] #${results.length}: ${rows}x${cols} SW |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

const seed = Number(process.argv[2]) || 202701023;
const rand = mulberry32(seed);
console.log(`=== Mining Wave 1 v3 (Ch. 7 Pure Light) with seed=${seed} ===`);
const b1a = mine1A(rand, 10, 60000);
const b1b = mine1B(rand, 10, 12000);
const b1c = mine1C(rand, 8, 6, 40000);
const b1d = mine1D(rand, 8, 20000);

const all = [...b1a, ...b1b, ...b1c, ...b1d];
console.log(`\nSummary: 1A=${b1a.length}, 1B=${b1b.length}, 1C=${b1c.length}, 1D=${b1d.length} | Total=${all.length}`);

const outPath = path.join(ROOT_DIR, 'tools/wave1_shortlist.json');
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
