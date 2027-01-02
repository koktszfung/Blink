#!/usr/bin/env node
/**
 * BLINK— Wave 4A Miner: Bottom-Third Elo Upgrades (Sleek 2-3 arrow, 4-7 tick, zero EARLY_FREEZE_STATUE)
 * Targets 6 bloated bottom-third Elo slots:
 *   - ch1-08-clash-relay (Crossfire) & ch1-07-vanguard (Vanguard): Ch. 1 Std 1B (CW only, 4x5/5x5, 2-3 arrows, 4-7 ticks)
 *   - ch2-08-slipstream (Slipstream): Ch. 2 Sw 1B (CW only, 4x5/5x5, 3 tray arrows, all-coupled, efs=false)
 *   - ch3-02-counterturn (Counterturn): Ch. 3 Std 1B (CW+CCW chiral, 4x5/5x5, 2-3 arrows, 4-7 ticks, non-identical scraps)
 *   - ch6-06-ricochet (Ricochet): Ch. 6 Std 2B (CCW/mixed turns, 4x5/5x5, 2-3 arrows, 1B:0, greedyB1===0, 4-7 ticks)
 *   - ch6-01-refract (Refract): Ch. 6 Open Optics Sw 1B (4x5/5x5, 2-3 arrows, allAw>=24, efs=false, 4-7 ticks)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeVisibilityGrid, isArrowAwake, simulateBlink } from '../src/engine.js';
import { enumerateSingleBlinkPlacements, getLegalScrapAnchors, solveLevel } from '../src/solver_core.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';
import { checkAllArrowsParticipate, fullCandidateAudit, structuralSignature } from './rework_audit_lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIRS = ['U', 'R', 'D', 'L'];
const TURNS = ['CW', 'CCW'];
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];
const makeScrap = (id, shapeKey, kind = 'opaque', pinnedAt = undefined) => {
  const s = { id, kind, shape: SHAPES[shapeKey] };
  if (pinnedAt) s.pinnedAt = pinnedAt;
  return s;
};
function hasDeadDump(rows, cols, scraps, anchors) {
  if (scraps.length < 2) return false;
  const counts = new Uint8Array(rows * cols);
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) counts[(ar + dr) * cols + (ac + dc)]++;
  }
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    let uniq = 0;
    for (const [dr, dc] of scraps[s].shape) if (counts[(ar + dr) * cols + (ac + dc)] === 1) { uniq++; break; }
    if (uniq === 0) return true;
  }
  return false;
}
function randomWallsAndEdges(rand, rows, cols, { maxWalls = 2, maxIntEdges = 0 } = {}) {
  const walls = []; const wallSet = new Set();
  const nWalls = Math.floor(rand() * (maxWalls + 1));
  for (let i = 0; i < nWalls; i++) {
    const r = Math.floor(rand() * rows), c = Math.floor(rand() * cols), k = `${r},${c}`;
    if (!wallSet.has(k)) { wallSet.add(k); walls.push([r, c]); }
  }
  const edgeWalls = []; const edgeSet = new Set();
  const nEdges = Math.floor(rand() * (maxIntEdges + 1));
  for (let i = 0; i < nEdges; i++) {
    const orient = rand() < 0.5 ? 'H' : 'V';
    const r = orient === 'H' ? 1 + Math.floor(rand() * (rows - 1)) : Math.floor(rand() * rows);
    const c = orient === 'V' ? 1 + Math.floor(rand() * (cols - 1)) : Math.floor(rand() * cols);
    const k = `${r},${c},${orient}`;
    if (!edgeSet.has(k)) { edgeSet.add(k); edgeWalls.push([r, c, orient]); }
  }
  return { walls, edgeWalls, wallSet };
}

// 4A-Ch1 (Crossfire + Vanguard): sleek 4x5/5x5 monochrome CW-only Std 1B, 3 arrows, 4-7 ticks, efs=false
function mineCh1(rand, targetCount = 6, maxAttempts = 40000) {
  const shapePool = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'P3'];
  const results = []; const seenSigs = new Set();
  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5, cols = 5;
    const k1 = pick(rand, shapePool), k2 = pick(rand, shapePool);
    if (k1 === k2) continue;
    const scraps = [makeScrap(`${k1}_1`, k1), makeScrap(`${k2}_2`, k2)];
    const anchors = scraps.map((s) => pick(rand, getLegalScrapAnchors({ rows, cols }, s)));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, { maxWalls: 2, maxIntEdges: 0 });
    const shadow = [], lit = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (grid[r][c].hasOpaque) shadow.push([r, c]); else lit.push([r, c]);
    }
    if (shadow.length < 3 || lit.length < 2) continue;

    let hit = false;
    for (let trial = 0; trial < 4 && !hit; trial++) {
      const leaveOneLit = rand() < 0.5;
      const used = new Set(), chosen = [];
      for (let i = 0; i < (leaveOneLit ? 2 : 3); i++) {
        const cc = pick(rand, shadow), k = `${cc[0]},${cc[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cc); }
      }
      if (leaveOneLit) {
        const cc = pick(rand, lit), k = `${cc[0]},${cc[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cc); }
      }
      if (chosen.length !== 3) continue;
      const arrows = chosen.map((c, i) => ({ id: ['A', 'B', 'C'][i], r: c[0], c: c[1], dir: pick(rand, DIRS), turn: 'CW', color: 'black', polarity: 'dark' }));
      const draft = { id: `rw4a-ch1-${results.length + 1}`, chapter: 1, title: `Elo1_${results.length + 1}`, role: 'exercise', mode: 'standard', rows, cols, blinks: 1, walls, edgeWalls, targets: [], arrows, scraps, requiredEvents: [] };
      const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7 || sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;
      const finals = sim.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      const tOpts = [];
      if (!leaveOneLit && !finals.some((f) => startSet.has(`${f.r},${f.c}`))) tOpts.push(finals.map((f) => [f.r, f.c]));
      for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
        const t1 = [finals[i].r, finals[i].c], t2 = [finals[j].r, finals[j].c];
        if (!startSet.has(`${t1[0]},${t1[1]}`) && !startSet.has(`${t2[0]},${t2[1]}`)) tOpts.push([t1, t2]);
      }
      for (const targets of tOpts) {
        const cand = { ...draft, targets };
        const qa = solveLevel(cand, { maxStates: 3000 });
        if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1 || qa.hasDeadDumpOverlap) continue;
        const req = qa.eventsHit.filter((e) => ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'WALL_BOUNCE', 'OVERLAP_REQUIRED'].includes(e));
        if (req.length < 2) continue;
        cand.requiredEvents = req.slice(0, 3);
        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        const c1 = res.waveDetails.ch1Std1B;
        if (!c1 || !c1.passesCh1Gate) continue;
        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig); hit = true;
        results.push({ bucket: '4A-ch1', level: cand, res });
        console.log(`  [4A-Ch1] #${results.length}: ${rows}x${cols} |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} naiveG=${c1.naiveCoverDodgeGrids} naiveW=${c1.naiveCoverDodgeWins} ev=[${res.audit.eventsHit.join(',')}]`);
        break;
      }
    }
  }
  return results;
}

// 4A-Ch2 (Slipstream): sleek 4x5/5x5 monochrome CW-only Switcheroo, 3 tray arrows, ALL COUPLED, efs=false, 4-7 ticks
function mineCh2Sw(rand, targetCount = 6, maxAttempts = 30000) {
  const pinShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2'];
  const results = []; const seenSigs = new Set();
  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5, cols = 5;
    const scraps = Array.from({ length: 2 }, (_, i) => {
      const k = pick(rand, pinShapes);
      return makeScrap(`${k}_${i + 1}`, k, 'opaque', pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[k] })));
    });
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, { maxWalls: 2, maxIntEdges: 0 });
    const shadow = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`) && grid[r][c].hasOpaque) shadow.push([r, c]);
    if (shadow.length < 5 || shadow.length > 10) continue;

    let hit = false;
    for (let trial = 0; trial < 12 && !hit; trial++) {
      const trayArrows = ['A1', 'A2', 'A3'].map((id) => ({ id, dir: pick(rand, DIRS), turn: 'CW', color: 'black', polarity: 'dark' }));
      const idx = [];
      while (idx.length < 3) { const v = Math.floor(rand() * shadow.length); if (!idx.includes(v)) idx.push(v); }
      const placed = trayArrows.map((a, i) => ({ ...a, r: shadow[idx[i]][0], c: shadow[idx[i]][1] }));
      const draft = { id: `rw4a-ch2-${results.length + 1}`, chapter: 2, title: `Elo2_${results.length + 1}`, role: 'exercise', mode: 'switcheroo', rows, cols, blinks: 1, walls, edgeWalls, targets: [], trayArrows, scraps, replaces: 'ch2-08-slipstream', requiredEvents: [] };
      const sim = simulateBlink(draft, placed, null, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7 || sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      const part = checkAllArrowsParticipate(draft, sim);
      if (!part.isConnected) continue;
      const finals = sim.finalArrows;
      if (finals.some((f) => grid[f.r][f.c].hasOpaque || wallSet.has(`${f.r},${f.c}`))) continue;
      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
      const qa = solveLevel(cand, { maxStates: 6000 });
      if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1) continue;
      const req = qa.eventsHit.filter((e) => ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'WALL_BOUNCE'].includes(e));
      cand.requiredEvents = req.slice(0, 3);
      const res = fullCandidateAudit(cand);
      if (!res.ok || res.audit.totalPlacements < 60) continue;
      const sw = res.waveDetails.switcheroo;
      if (!sw || sw.allAwakePlacements < 24) continue;
      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig); hit = true;
      results.push({ bucket: '4A-ch2-slip', level: cand, res });
      console.log(`  [4A-Ch2] #${results.length}: ${rows}x${cols} SW |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

// 4A-Ch3 (Counterturn): sleek 4x5/5x5 chiral (CW + CCW) Std 1B, 3 arrows, 4-7 ticks, non-identical scraps, efs=false
function mineCh3Chiral(rand, targetCount = 6, maxAttempts = 40000) {
  const shapePool = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'P3'];
  const results = []; const seenSigs = new Set();
  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5, cols = 5;
    const k1 = pick(rand, shapePool), k2 = pick(rand, shapePool);
    if (k1 === k2) continue;
    const scraps = [makeScrap(`${k1}_1`, k1), makeScrap(`${k2}_2`, k2)];
    const anchors = scraps.map((s) => pick(rand, getLegalScrapAnchors({ rows, cols }, s)));
    if (hasDeadDump(rows, cols, scraps, anchors)) continue;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, { maxWalls: 1, maxIntEdges: 2 });
    const shadow = [], lit = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (grid[r][c].hasOpaque) shadow.push([r, c]); else lit.push([r, c]);
    }
    if (shadow.length < 3 || lit.length < 2) continue;

    let hit = false;
    for (let trial = 0; trial < 4 && !hit; trial++) {
      const leaveOneLit = rand() < 0.45;
      const used = new Set(), chosen = [];
      for (let i = 0; i < (leaveOneLit ? 2 : 3); i++) {
        const cc = pick(rand, shadow), k = `${cc[0]},${cc[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cc); }
      }
      if (leaveOneLit) {
        const cc = pick(rand, lit), k = `${cc[0]},${cc[1]}`;
        if (!used.has(k)) { used.add(k); chosen.push(cc); }
      }
      if (chosen.length !== 3) continue;
      const turns = ['CCW', 'CW', pick(rand, TURNS)];
      const arrows = chosen.map((c, i) => ({ id: ['A', 'B', 'C'][i], r: c[0], c: c[1], dir: pick(rand, DIRS), turn: turns[i], color: 'black', polarity: 'dark' }));
      const draft = { id: `rw4a-ch3-${results.length + 1}`, chapter: 3, title: `Elo3_${results.length + 1}`, role: 'exercise', mode: 'standard', rows, cols, blinks: 1, walls, edgeWalls, targets: [], arrows, scraps, replaces: 'ch3-02-counterturn', requiredEvents: [] };
      const sim = simulateBlink(draft, arrows, anchors, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7 || sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;
      const finals = sim.finalArrows;
      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      const tOpts = [];
      if (!leaveOneLit && !finals.some((f) => startSet.has(`${f.r},${f.c}`))) tOpts.push(finals.map((f) => [f.r, f.c]));
      for (const [i, j] of [[0, 1], [0, 2], [1, 2]]) {
        const t1 = [finals[i].r, finals[i].c], t2 = [finals[j].r, finals[j].c];
        if (!startSet.has(`${t1[0]},${t1[1]}`) && !startSet.has(`${t2[0]},${t2[1]}`)) tOpts.push([t1, t2]);
      }
      for (const targets of tOpts) {
        const cand = { ...draft, targets };
        const qa = solveLevel(cand, { maxStates: 3000 });
        if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1 || qa.hasDeadDumpOverlap) continue;
        // Chiral check: flipping CCW->CW must break uniqueness or solvability!
        const allCw = { ...cand, arrows: cand.arrows.map((a) => ({ ...a, turn: 'CW' })), requiredEvents: [] };
        const cwQa = solveLevel(allCw, { maxStates: 3000 });
        if (cwQa.rawSolutions === 1 && cwQa.effectiveSolutions[0]?.placementText === qa.effectiveSolutions[0]?.placementText) continue;

        const req = qa.eventsHit.filter((e) => ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'EDGE_WALL_BOUNCE', 'OVERLAP_REQUIRED'].includes(e));
        if (req.length < 2) continue;
        cand.requiredEvents = req.slice(0, 3);
        const res = fullCandidateAudit(cand);
        if (!res.ok) continue;
        const c1 = res.waveDetails.ch1Std1B;
        if (!c1 || !c1.passesCh1Gate) continue;
        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig); hit = true;
        results.push({ bucket: '4A-ch3-chiral', level: cand, res });
        console.log(`  [4A-Ch3] #${results.length}: ${rows}x${cols} |S|=${res.audit.totalPlacements} t=${res.audit.minTicks} naiveG=${c1.naiveCoverDodgeGrids} naiveW=${c1.naiveCoverDodgeWins} ev=[${res.audit.eventsHit.join(',')}]`);
        break;
      }
    }
  }
  return results;
}

// 4A-Ch6-Ricochet: sleek 4x5/5x5 Ch. 6 CCW/chiral Double Blink, 2-3 arrows, 4-7 ticks, 1B:0, greedyB1===0, efs=false
function mineCh6Ricochet(rand, targetCount = 6, maxAttempts = 18000) {
  const shapes1 = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Z4_H', 'S4_H', 'Plus', 'R2x3', 'R3x2'];
  const results = []; const seenSigs = new Set();
  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5, cols = 5;
    const k = pick(rand, shapes1);
    const scraps = [makeScrap(`${k}_1`, k, 'opaque')];
    const allP = enumerateSingleBlinkPlacements({ rows, cols, scraps });
    if (allP.length < 10 || allP.length > 20) continue;
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, { maxWalls: 2, maxIntEdges: 2 });
    const nArrows = rand() < 0.5 ? 2 : 3;
    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) cells.push([r, c]);
    const idx = [];
    while (idx.length < nArrows) { const v = Math.floor(rand() * cells.length); if (!idx.includes(v)) idx.push(v); }
    const arrows = idx.map((ci, i) => ({ id: ['A', 'B', 'C'][i], r: cells[ci][0], c: cells[ci][1], dir: pick(rand, DIRS), turn: 'CCW', color: 'black', polarity: 'dark' }));
    const draft = { id: `rw4a-ch6-rico-${results.length + 1}`, chapter: 6, title: `Rico${results.length + 1}`, role: 'exercise', mode: 'standard', rows, cols, blinks: 2, walls, edgeWalls, targets: [], arrows, scraps, replaces: 'ch6-06-ricochet', requiredEvents: [] };

    const settledB1 = [];
    for (const p1 of allP) {
      const sim1 = simulateBlink(draft, arrows, p1, { recordFrames: true });
      if (sim1.status === 'SETTLED' && sim1.ticks >= 2 && sim1.ticks <= 4) {
        const b1M = new Set();
        for (const f of sim1.frames) for (const a of f.actions) if (a.action === 'MOVE') b1M.add(a.id);
        if (b1M.size > 0) settledB1.push({ p1, sim1, b1M });
      }
    }
    if (settledB1.length < 4) continue;

    let found = false;
    for (let t1 = 0; t1 < Math.min(4, settledB1.length) && !found; t1++) {
      const { p1, sim1, b1M } = pick(rand, settledB1);
      for (const p2 of allP) {
        if (found) break;
        const sim2 = simulateBlink(draft, sim1.finalArrows, p2, { recordFrames: true });
        if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim2.ticks > 5) continue;
        const tot = sim1.ticks + sim2.ticks;
        if (tot < 4 || tot > 7) continue;
        if (sim1.events.includes('EARLY_FREEZE_STATUE') || sim2.events.includes('EARLY_FREEZE_STATUE')) continue;
        const b2M = new Set();
        for (const f of sim2.frames) for (const a of f.actions) if (a.action === 'MOVE') b2M.add(a.id);
        if (b2M.size === 0 || new Set([...b1M, ...b2M]).size < nArrows) continue;
        const evs = new Set([...sim1.events, ...sim2.events]);
        if (![...evs].some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;
        const finals = sim2.finalArrows;
        const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
        if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;
        const targets = finals.map((f) => [f.r, f.c]);
        const tSet = new Set(targets.map((t) => t.join(',')));
        if (sim1.finalArrows.some((a) => tSet.has(`${a.r},${a.c}`))) continue;

        const cand = { ...draft, targets };
        const qa = solveLevel(cand, { maxStates: 6000 });
        if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1 || !qa.eventsHit.includes('MULTI_BLINK_REQUIRED')) continue;
        const req = ['MULTI_BLINK_REQUIRED'];
        for (const e of ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'EDGE_WALL_BOUNCE']) if (qa.eventsHit.includes(e)) req.push(e);
        cand.requiredEvents = req.slice(0, 3);
        const res = fullCandidateAudit(cand);
        if (!res.ok || res.fun.isFrontLoadedMopUp) continue;
        const c5 = res.waveDetails.ch5DoubleBlink;
        if (!c5 || !c5.passesCh5Gate) continue;
        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig); found = true;
        results.push({ bucket: '4A-ch6-ricochet', level: cand, res });
        console.log(`  [4A-Rico] #${results.length}: ${rows}x${cols} ${nArrows}a ${k} |S|=${res.audit.totalPlacements} t=${sim1.ticks}+${sim2.ticks} sB1=${c5.settledB1} ev=[${res.audit.eventsHit.join(',')}]`);
      }
    }
  }
  return results;
}

// 4A-Ch6-Refract: sleek Open Optics Switcheroo (4x5/5x5, 2-3 arrows, all-coupled, efs=false, 4-7 ticks)
function mineCh6Refract(rand, targetCount = 6, maxAttempts = 25000) {
  const gelShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'Plus'];
  const colorSets = [['red', 'blue', 'black'], ['red', 'blue'], ['red', 'red', 'blue'], ['red', 'blue', 'blue']];
  const results = []; const seenSigs = new Set();
  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5, cols = 5;
    const kR = pick(rand, gelShapes), kB = pick(rand, gelShapes);
    const scraps = [
      makeScrap(`Red_${kR}`, kR, 'red', pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[kR] }))),
      makeScrap(`Blue_${kB}`, kB, 'blue', pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[kB] }))),
    ];
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    let pocket = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].hasRed && grid[r][c].hasBlue) pocket++;
    if (pocket < 1) continue;
    const { walls, edgeWalls, wallSet } = randomWallsAndEdges(rand, rows, cols, { maxWalls: 2, maxIntEdges: 2 });

    let hit = false;
    for (let trial = 0; trial < 10 && !hit; trial++) {
      const colsArr = pick(rand, colorSets);
      const used = new Set(wallSet), placed = [];
      const counts = { red: 0, blue: 0, black: 0 };
      let ok = true;
      for (const col of colsArr) {
        const pool = [];
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!used.has(`${r},${c}`) && isArrowAwake(grid[r][c], col, 'dark')) pool.push([r, c]);
        if (!pool.length) { ok = false; break; }
        const cell = pick(rand, pool); used.add(`${cell[0]},${cell[1]}`); counts[col]++;
        const prefix = col === 'red' ? 'R' : col === 'blue' ? 'B' : 'K';
        placed.push({ id: `${prefix}${counts[col]}`, r: cell[0], c: cell[1], dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: col, polarity: 'dark' });
      }
      if (!ok) continue;
      const trayArrows = placed.map(({ r, c, ...rest }) => rest);
      const draft = { id: `rw4a-ch6-ref-${results.length + 1}`, chapter: 6, title: `Refr${results.length + 1}`, role: 'exercise', mode: 'switcheroo', rows, cols, blinks: 1, walls, edgeWalls, targets: [], trayArrows, scraps, replaces: 'ch6-01-refract', requiredEvents: [] };
      const sim = simulateBlink(draft, placed, null, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7 || sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      const part = checkAllArrowsParticipate(draft, sim);
      if (!part.isConnected) continue;
      const finals = sim.finalArrows;
      const startSet = new Set(placed.map((a) => `${a.r},${a.c}`));
      if (finals.some((f) => wallSet.has(`${f.r},${f.c}`) || startSet.has(`${f.r},${f.c}`))) continue;
      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
      const qa = solveLevel(cand, { maxStates: 6000 });
      if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1) continue;
      const req = qa.eventsHit.filter((e) => ['OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK', 'SHARED_GEL_STATUE', 'CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'WALL_BOUNCE'].includes(e));
      cand.requiredEvents = req.slice(0, 3);
      const res = fullCandidateAudit(cand);
      if (!res.ok || res.audit.totalPlacements < 60) continue;
      const sw = res.waveDetails.switcheroo;
      if (!sw || sw.allAwakePlacements < 24) continue;
      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig); hit = true;
      results.push({ bucket: '4A-ch6-refract', level: cand, res });
      console.log(`  [4A-Refr] #${results.length}: ${rows}x${cols} ${colsArr.join('+')} |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

const seed = Number(process.argv[2]) || 202701041;
const rand = mulberry32(seed);
console.log(`=== Mining Wave 4A (Bottom-Third Elo Upgrades) seed=${seed} ===`);
const c1 = mineCh1(rand, 6, 40000);
const c2 = mineCh2Sw(rand, 6, 30000);
const c3 = mineCh3Chiral(rand, 6, 40000);
const c6r = mineCh6Ricochet(rand, 6, 18000);
const c6f = mineCh6Refract(rand, 6, 25000);

const all = [...c1, ...c2, ...c3, ...c6r, ...c6f];
console.log(`\nSummary Wave 4A: Ch1=${c1.length}, Ch2=${c2.length}, Ch3=${c3.length}, Ch6-Rico=${c6r.length}, Ch6-Refr=${c6f.length} | Total=${all.length}`);
fs.writeFileSync(
  path.join(ROOT_DIR, 'tools/wave4a_shortlist.json'),
  JSON.stringify(all.map((x) => ({ bucket: x.bucket, level: x.level })), null, 2)
);
