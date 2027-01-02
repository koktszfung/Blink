#!/usr/bin/env node
/**
 * BLINK— Targeted Top-Up Miner for Light-Mover Chapters 7 & 8
 * Only mines slots that dropped below 3 clean surviving options after the 38-level hygiene audit:
 *   - CH7-SW-EW: Pure Light Switcheroo & Pure Light Internal Edge-Wall (topK >= 0.60, locL < 0.15)
 *   - CH7-BOX:   Pure Light Sealed 4x4 Box top-up (locL < 0.15, !hasDecoupledArrow)
 *   - CH8-2B:    Mixed Polarity B2-Climax Double Blink (!isFrontLoadedMopUp, !isFrontLoadedClimax, b1Entropy <= 0.45)
 *   - CH8-CAP:   Mixed Polarity Sealed 4x4 Box Capstone Exam (<= 4 arrows, 5-8 ticks, locL < 0.15)
 *
 * Strictly enforces the Light-Mover Firewall: monochrome opaque scraps + black arrows only.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compileLevel,
  computeVisibilityGrid,
  isArrowHidden,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  auditInternalEdgeWalls,
  evaluateAudit,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';
import { evaluateFunMetric } from './eval_fun_metric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT_DIR, 'src/levels/light_topups.json');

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

const DIRS = ['U', 'R', 'D', 'L'];
const DIRECT_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
]);

function pick(rand, arr) {
  return arr[Math.floor(rand() * arr.length)];
}

function shuffle(rand, arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function makeScrap(id, shapeKey, pinnedAt = undefined) {
  const s = { id, kind: 'opaque', shape: SHAPES[shapeKey] };
  if (pinnedAt) s.pinnedAt = pinnedAt;
  return s;
}

function legalAnchors(rows, cols, shape) {
  return getLegalScrapAnchors({ rows, cols }, { shape });
}

function hasDeadDumpAtPlacement(rows, cols, scraps, anchors) {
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
    let unique = 0;
    for (const [dr, dc] of scraps[s].shape) {
      if (counts[(ar + dr) * cols + (ac + dc)] === 1) {
        unique++;
        break;
      }
    }
    if (unique === 0) return true;
  }
  return false;
}

function quickConnectedCheck(arrows, eventLog) {
  if (arrows.length < 2) return true;
  const adj = new Map(arrows.map((a) => [a.id, new Set()]));
  const seen = new Set();
  for (const ev of eventLog || []) {
    if (!DIRECT_EVENTS.has(ev.event)) continue;
    const ids = ev.arrows || [];
    for (const id of ids) seen.add(id);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        adj.get(ids[i])?.add(ids[j]);
        adj.get(ids[j])?.add(ids[i]);
      }
    }
  }
  if (seen.size < arrows.length) return false;
  const vis = new Set([arrows[0].id]);
  const q = [arrows[0].id];
  while (q.length) {
    const u = q.shift();
    for (const v of adj.get(u) || []) {
      if (!vis.has(v)) {
        vis.add(v);
        q.push(v);
      }
    }
  }
  return vis.size === arrows.length;
}

function checkNoRedundantWalls(level) {
  const walls = level.walls || [];
  if (walls.length === 0) return true;
  for (let i = 0; i < walls.length; i++) {
    const without = { ...level, walls: walls.filter((_, idx) => idx !== i) };
    const r = runSearch(without, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (r.rawSolutions === 1) return false;
  }
  return true;
}

function buildRequiredEvents(audit, extra = []) {
  const priority = [
    'SEAM_CLASH',
    'SHARED_SHADOW_STATUE',
    'CLASH_HEAD_ON',
    'CLASH_PARALLEL',
    'CLASH_CONVERGE',
    'STATUE_BOUNCE',
    'EARLY_FREEZE_STATUE',
    'PERIMETER_WALL_BOUNCE',
    'EDGE_WALL_BOUNCE',
    'LIGHT_CATCH',
    'OVERLAP_REQUIRED',
    'MULTI_BLINK_REQUIRED',
  ];
  const hit = new Set(audit.eventsHit || []);
  const req = [];
  for (const ev of priority) {
    if (hit.has(ev) && req.length < 3) req.push(ev);
  }
  for (const ev of extra) {
    if (hit.has(ev) && !req.includes(ev)) req.push(ev);
  }
  return req;
}

function loadReservedTitles() {
  const reserved = new Set();
  for (const rel of [
    'src/levels/campaign.json',
    'src/levels/light_prototypes.json',
    'src/levels/swarm_candidates_light.json',
    'src/levels/replacement_candidates.json',
  ]) {
    const full = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(full)) continue;
    const list = JSON.parse(fs.readFileSync(full, 'utf8'));
    for (const l of list) {
      if (l?.title) reserved.add(String(l.title).trim().toLowerCase());
    }
  }
  return reserved;
}

// ============================================================================
// TOP-UP 1: CH7-SW-EW — Pure Light Switcheroo & Internal Edge-Wall (4 hits: 2 Sw + 2 EW)
// ============================================================================
function mineCh7SwEw(rand, maxAttempts = 200000) {
  console.log('\n[Top-Up CH7-SW-EW] Mining Pure Light Switcheroo & Pure Light Edge-Wall...');
  const swShapes = ['S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'H3', 'V3'];
  const ewShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_L', 'T4_R'];
  const foundSw = [];
  const foundEw = [];
  const sigs = new Set();
  const stats = { swSim: 0, swUniq: 0, swTopK: 0, ewSim: 0, ewUniq: 0, ewTopK: 0 };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const needSw = foundSw.length < 4;
    const needEw = foundEw.length < 4;
    if (!needSw && !needEw) break;

    const doSw = needSw && (!needEw || rand() < 0.5);

    if (doSw) {
      const [rows, cols] = rand() < 0.7 ? [4, 4] : [4, 5];
      const scCount = 2;
      const scraps = [];
      const pinned = [];
      for (let s = 0; s < scCount; s++) {
        const k = pick(rand, swShapes);
        const a = pick(rand, legalAnchors(rows, cols, SHAPES[k]));
        scraps.push(makeScrap(`${k}_${s + 1}`, k, a));
        pinned.push(a);
      }
      const { grid } = computeVisibilityGrid(rows, cols, scraps, pinned);
      const lit = [];
      const cov = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (grid[r][c].scrapCount === 0) lit.push([r, c]);
          else cov.push([r, c]);
        }
      }
      if (lit.length < 3 || cov.length < 4) continue;

      // Optional 1-2 walls or 1-2 internal edge walls to keep light darts catching cleanly instead of flying off-board
      const useEdge = rand() < 0.5;
      const walls = [];
      const edgeWalls = [];
      const wallSet = new Set();
      if (useEdge) {
        const ec = [];
        for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) ec.push([r, c, 'H']);
        for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) ec.push([r, c, 'V']);
        edgeWalls.push(...shuffle(rand, ec).slice(0, rand() < 0.5 ? 1 : 2));
      } else if (rand() < 0.65) {
        const w = pick(rand, lit);
        walls.push(w);
        wallSet.add(`${w[0]},${w[1]}`);
      }

      const availLit = shuffle(rand, lit.filter(([r, c]) => !wallSet.has(`${r},${c}`)));
      const availCov = shuffle(rand, cov.filter(([r, c]) => !wallSet.has(`${r},${c}`)));
      const arrowCount = rand() < 0.45 ? 2 : 3;
      const useShadowStatue = arrowCount === 3 && rand() < 0.35;
      const nLit = useShadowStatue ? arrowCount - 1 : arrowCount;
      const nCov = arrowCount - nLit;
      if (availLit.length < nLit || availCov.length < nCov) continue;

      const startCells = [...availLit.slice(0, nLit), ...availCov.slice(0, nCov)];
      const placed = startCells.map(([r, c], i) => ({
        id: `A${i + 1}`,
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: 'light',
      }));

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Tmp',
        role: 'exercise',
        mode: 'switcheroo',
        rows,
        cols,
        blinks: 1,
        walls,
        ...(edgeWalls.length > 0 ? { edgeWalls } : {}),
        targets: [],
        trayArrows: placed.map(({ id, dir, turn, color, polarity }) => ({ id, dir, turn, color, polarity })),
        scraps,
      };
      const sim = simulateBlink(draft, placed, null, { recordFrames: true, recordEventLog: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
      const evs = new Set(sim.events || []);
      if (!evs.has('LIGHT_CATCH')) continue;
      if (!(evs.has('CLASH_HEAD_ON') || evs.has('CLASH_CONVERGE') || evs.has('STATUE_BOUNCE'))) continue;

      const startSet = new Set(placed.map((p) => `${p.r},${p.c}`));
      const finalFrozen = sim.finalArrows.filter(
        (fa) => grid[fa.r][fa.c].scrapCount > 0 && !startSet.has(`${fa.r},${fa.c}`)
      );
      if (finalFrozen.length < 2) continue;
      stats.swSim++;

      const targets = finalFrozen.map((fa) => [fa.r, fa.c]);
      const cand = { ...draft, targets };

      const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
      if (quick.rawSolutions !== 1) continue;
      stats.swUniq++;

      if (edgeWalls.length > 0) {
        const ewAudit = auditInternalEdgeWalls(cand);
        if (ewAudit.redundantInternalEdgeWalls.length > 0) {
          cand.edgeWalls = ewAudit.loadBearingInternalEdgeWalls.map((e) => e.slice());
          if (cand.edgeWalls.length === 0) delete cand.edgeWalls;
          const reQ = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
          if (reQ.rawSolutions !== 1) continue;
        }
      }
      if (!checkNoRedundantWalls(cand)) continue;

      const audit = solveLevel(cand);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0) continue;

      cand.requiredEvents = buildRequiredEvents(audit, ['LIGHT_CATCH']);
      const { status, warnings } = evaluateAudit(cand, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const fun = evaluateFunMetric(cand, { audit });
      if (!fun.hygienePass) continue;
      if ((fun.naiveTopKFailClean ?? 0) < 0.6) continue;
      if ((fun.localLoopRate ?? 1) >= 0.15) continue;
      if (fun.nearMissCount < 8) continue;
      stats.swTopK++;

      const sig = `sw|${rows}x${cols}|a${arrowCount}|e${(cand.edgeWalls || []).length}|w${walls.length}`;
      if (sigs.has(sig)) continue;
      sigs.add(sig);

      const score = fun.nearMissCount + fun.naiveTopKFailClean * 45 + (fun.solPriorActivePct || 0) * 35 + audit.eventsHit.length * 8;
      foundSw.push({ level: cand, audit, fun, score, kind: 'sw' });
      console.log(
        `  + CH7-SW hit (${rows}x${cols}, ${arrowCount}L, e=${(cand.edgeWalls || []).length}, w=${walls.length}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} actPct=${fun.solPriorActivePct.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} locL=${fun.localLoopRate.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
      );
    } else {
      // Pure Light Internal Edge-Wall (Standard 1B, 3x4 / 3x5 / 4x4)
      const [rows, cols] = pick(rand, [
        [3, 5],
        [4, 4],
        [3, 4],
      ]);
      const scCount = rand() < 0.45 ? 2 : 3;
      const scraps = [];
      const winAnchors = [];
      for (let s = 0; s < scCount; s++) {
        const k = pick(rand, ewShapes);
        const a = pick(rand, legalAnchors(rows, cols, SHAPES[k]));
        scraps.push(makeScrap(`${k}_${s + 1}`, k));
        winAnchors.push(a);
      }
      if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

      const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
      const lit = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) if (grid[r][c].scrapCount === 0) lit.push([r, c]);
      }
      if (lit.length < 3) continue;

      const edgeCandidates = [];
      for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) edgeCandidates.push([r, c, 'H']);
      for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) edgeCandidates.push([r, c, 'V']);
      const edgeWalls = shuffle(rand, edgeCandidates).slice(0, rand() < 0.4 ? 1 : rand() < 0.8 ? 2 : 3);

      const arrowCount = rand() < 0.55 ? 2 : 3;
      const arrCells = shuffle(rand, lit).slice(0, arrowCount);
      const arrows = arrCells.map(([r, c], i) => ({
        id: String.fromCharCode(65 + i),
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: 'light',
      }));

      const draft = {
        id: 'tmp',
        chapter: 7,
        title: 'Tmp',
        role: 'exercise',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls,
        targets: [],
        arrows,
        scraps,
      };
      const sim = simulateBlink(draft, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
      const evs = new Set(sim.events || []);
      if (!evs.has('EDGE_WALL_BOUNCE') || !evs.has('LIGHT_CATCH')) continue;
      if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      const finalFrozen = sim.finalArrows.filter(
        (fa) => grid[fa.r][fa.c].scrapCount > 0 && !startSet.has(`${fa.r},${fa.c}`)
      );
      if (finalFrozen.length !== arrowCount) continue;
      stats.ewSim++;

      const cand = { ...draft, targets: finalFrozen.map((fa) => [fa.r, fa.c]) };
      const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
      if (quick.rawSolutions !== 1) continue;
      stats.ewUniq++;

      const ewAudit = auditInternalEdgeWalls(cand);
      if (ewAudit.loadBearingInternalEdgeWalls.length < 1) continue;
      if (ewAudit.redundantInternalEdgeWalls.length > 0) {
        cand.edgeWalls = ewAudit.loadBearingInternalEdgeWalls.map((e) => e.slice());
        const reQ = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
        if (reQ.rawSolutions !== 1) continue;
        const reEw = auditInternalEdgeWalls(cand);
        if (reEw.redundantInternalEdgeWalls.length > 0 || reEw.loadBearingInternalEdgeWalls.length < 1) continue;
      }

      const audit = solveLevel(cand);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

      cand.requiredEvents = buildRequiredEvents(audit, ['EDGE_WALL_BOUNCE', 'LIGHT_CATCH']);
      const { status, warnings } = evaluateAudit(cand, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const fun = evaluateFunMetric(cand, { audit });
      if (!fun.hygienePass || fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
      if ((fun.naiveTopKFailClean ?? 0) < 0.6) continue;
      if ((fun.localLoopRate ?? 1) >= 0.15) continue;
      if (fun.nearMissCount < 8) continue;
      stats.ewTopK++;

      const sig = `ew|${rows}x${cols}|a${arrowCount}|e${cand.edgeWalls.length}|s${scCount}`;
      if (sigs.has(sig)) continue;
      sigs.add(sig);

      const score = fun.nearMissCount + fun.naiveTopKFailClean * 40 + (fun.solPriorPercentile || 0) * 40 + (audit.requiresOverlap ? 12 : 0);
      foundEw.push({ level: cand, audit, fun, score, kind: 'ew' });
      console.log(
        `  + CH7-EW hit (${rows}x${cols}, ${arrowCount}L, ${scCount}sc, e=${cand.edgeWalls.length}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} prior=${fun.solPriorPercentile.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} locL=${fun.localLoopRate.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
      );
    }
  }

  console.log(`  [CH7-SW-EW stats] sw=${stats.swSim}/${stats.swUniq}/${stats.swTopK} ew=${stats.ewSim}/${stats.ewUniq}/${stats.ewTopK}`);
  foundSw.sort((a, b) => b.score - a.score);
  foundEw.sort((a, b) => b.score - a.score);
  return [...foundSw.slice(0, 2), ...foundEw.slice(0, 2)];
}

// ============================================================================
// TOP-UP 2: CH7-BOX — Pure Light Sealed 4x4 Box Top-Up (2 hits)
// ============================================================================
function mineCh7Box(rand, targetCount = 2, maxAttempts = 80000) {
  console.log('\n[Top-Up CH7-BOX] Mining Pure Light Sealed 4x4 Box top-ups...');
  const boxShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR'];
  const perim = buildPerimeterEdgeWalls(4, 4);
  const found = [];
  const sigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 3; attempt++) {
    const rows = 4;
    const cols = 4;
    const scraps = [
      makeScrap('S1', pick(rand, boxShapes)),
      makeScrap('S2', pick(rand, boxShapes)),
      makeScrap('S3', pick(rand, boxShapes)),
    ];
    const winAnchors = scraps.map((s) => pick(rand, legalAnchors(rows, cols, s.shape)));
    if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

    const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
    const lit = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c].scrapCount === 0) lit.push([r, c]);
    if (lit.length < 3) continue;

    const arrowCount = rand() < 0.4 ? 2 : 3;
    const arrows = shuffle(rand, lit)
      .slice(0, arrowCount)
      .map(([r, c], i) => ({
        id: String.fromCharCode(65 + i),
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.5 ? 'CW' : 'CCW',
        color: 'black',
        polarity: 'light',
      }));

    const draft = {
      id: 'tmp',
      chapter: 7,
      title: 'Tmp',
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
    };

    const sim = simulateBlink(draft, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    const evs = new Set(sim.events || []);
    if (!evs.has('PERIMETER_WALL_BOUNCE') || !evs.has('LIGHT_CATCH')) continue;
    if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const finalFrozen = sim.finalArrows.filter(
      (fa) => grid[fa.r][fa.c].scrapCount > 0 && !startSet.has(`${fa.r},${fa.c}`)
    );
    if (finalFrozen.length !== arrowCount) continue;

    const cand = { ...draft, targets: finalFrozen.map((fa) => [fa.r, fa.c]) };
    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (quick.rawSolutions !== 1) continue;

    const audit = solveLevel(cand);
    if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap || !audit.requiresOverlap) continue;
    if (audit.distinctPerimeterSidesHit < 2) continue;

    cand.requiredEvents = buildRequiredEvents(audit, ['PERIMETER_WALL_BOUNCE', 'LIGHT_CATCH', 'OVERLAP_REQUIRED']);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass || fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
    if ((fun.localLoopRate ?? 1) >= 0.15) continue;
    if (fun.nearMissCount < 15) continue;

    const sig = `box|a${arrowCount}|${audit.distinctPerimeterSidesHit}|${audit.eventsHit.join(',')}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score = fun.nearMissCount + (fun.naiveTopKFailClean || 0) * 40 + audit.distinctPerimeterSidesHit * 15;
    found.push({ level: cand, audit, fun, score });
    console.log(
      `  + CH7-BOX hit (4x4, ${arrowCount}L, sides=${audit.distinctPerimeterSidesHit}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} topK=${fun.naiveTopKFailClean.toFixed(2)} locL=${fun.localLoopRate.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  found.sort((a, b) => b.score - a.score);
  return found.slice(0, targetCount);
}

// ============================================================================
// TOP-UP 3: CH8-2B — Mixed Polarity B2-Climax Double Blink (4 hits)
// ============================================================================
function mineCh82B(rand, targetCount = 4, maxAttempts = 250000) {
  console.log('\n[Top-Up CH8-2B] Mining Mixed Polarity B2-Climax Double Blinks...');
  const shapes1 = ['S2', 'H3', 'V3', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'Plus'];
  const shapes2 = ['H2', 'V2', 'S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'H3', 'V3'];
  const grids = [
    [4, 4],
    [4, 5],
    [5, 5],
  ];

  const found = [];
  const sigs = new Set();
  const stats = { simOk: 0, b10: 0, uniq: 0, funOk: 0 };

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 3; attempt++) {
    const [rows, cols] = pick(rand, grids);
    const scCount = rand() < 0.72 ? 1 : 2;
    const scraps = [];
    if (scCount === 1) {
      const k = pick(rand, shapes1);
      scraps.push(makeScrap(k, k));
    } else {
      const k0 = pick(rand, shapes2);
      const k1 = pick(rand, shapes2);
      scraps.push(makeScrap(`${k0}_1`, k0), makeScrap(`${k1}_2`, k1));
    }

    const anchorLists = scraps.map((s) => legalAnchors(rows, cols, s.shape));
    const singleSpace = anchorLists.reduce((p, l) => p * l.length, 1);
    if (singleSpace > 90) continue; // crisp search space

    const b1Anchors = anchorLists.map((l) => pick(rand, l));
    const b2Anchors = anchorLists.map((l) => pick(rand, l));
    let same = true;
    for (let s = 0; s < scraps.length; s++) {
      if (b1Anchors[s][0] !== b2Anchors[s][0] || b1Anchors[s][1] !== b2Anchors[s][1]) same = false;
    }
    if (same) continue;
    if (hasDeadDumpAtPlacement(rows, cols, scraps, b1Anchors)) continue;
    if (hasDeadDumpAtPlacement(rows, cols, scraps, b2Anchors)) continue;

    const wallCount = rand() < 0.55 ? 0 : 1;
    const walls = [];
    const wallSet = new Set();
    if (wallCount === 1) {
      const wr = Math.floor(rand() * rows);
      const wc = Math.floor(rand() * cols);
      walls.push([wr, wc]);
      wallSet.add(`${wr},${wc}`);
    }

    const arrowCount = rand() < 0.45 ? 2 : 3;
    const polarities =
      arrowCount === 2
        ? ['dark', 'light']
        : rand() < 0.5
          ? ['dark', 'dark', 'light']
          : ['dark', 'light', 'light'];

    const cells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) cells.push([r, c]);
    const pickedCells = shuffle(rand, cells).slice(0, arrowCount);

    let dIdx = 1;
    let lIdx = 1;
    const arrows = pickedCells.map(([r, c], i) => {
      const pol = polarities[i];
      const id = pol === 'light' ? `L${lIdx++}` : `D${dIdx++}`;
      return {
        id,
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.6 ? 'CW' : 'CCW',
        color: 'black',
        ...(pol === 'light' ? { polarity: 'light' } : {}),
      };
    });

    const draft = {
      id: 'tmp',
      chapter: 8,
      title: 'Tmp',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps,
    };

    const compiled = compileLevel(draft);
    const sim1 = simulateBlink(draft, arrows, b1Anchors, { compiled, recordFrames: false, recordEventLog: true });
    if (sim1.status !== 'SETTLED' || sim1.ticks < 1 || sim1.ticks > 4) continue;

    const sim2 = simulateBlink(draft, sim1.finalArrows, b2Anchors, {
      compiled,
      recordFrames: false,
      recordEventLog: true,
    });
    if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim1.ticks + sim2.ticks < 4 || sim1.ticks + sim2.ticks > 8) {
      continue;
    }

    // B2 MUST have causal payoff (CLASH_*, STATUE_BOUNCE, SHARED_SHADOW_STATUE, or SEAM_CLASH)!
    const b2Evs = new Set(sim2.events || []);
    const b2HasPayoff =
      b2Evs.has('SEAM_CLASH') ||
      b2Evs.has('SHARED_SHADOW_STATUE') ||
      b2Evs.has('CLASH_HEAD_ON') ||
      b2Evs.has('CLASH_CONVERGE') ||
      b2Evs.has('STATUE_BOUNCE');
    if (!b2HasPayoff) continue;

    // Must showcase mixed polarity (LIGHT_CATCH + either SHARED_SHADOW_STATUE or SEAM_CLASH across B1+B2)
    const allEvs = new Set([...(sim1.events || []), ...(sim2.events || [])]);
    if (!allEvs.has('LIGHT_CATCH')) continue;
    if (!(allEvs.has('SHARED_SHADOW_STATUE') || allEvs.has('SEAM_CLASH'))) continue;

    // All final arrows must be frozen in B2 and not on their starting cells
    const { grid: g2 } = computeVisibilityGrid(rows, cols, scraps, b2Anchors);
    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = sim2.finalArrows.filter(
      (fa) => !isArrowHidden(g2[fa.r][fa.c], 'black', fa.polarity || 'dark') && !startSet.has(`${fa.r},${fa.c}`)
    );
    if (movedFinal.length < 2) continue;
    stats.simOk++;

    const cand = { ...draft, targets: movedFinal.map((fa) => [fa.r, fa.c]) };
    if (runSearch({ ...cand, blinks: 1 }, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) continue;
    stats.b10++;

    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2, maxStates: 40000 });
    if (quick.aborted || quick.rawSolutions !== 1) continue;
    stats.uniq++;

    if (!checkNoRedundantWalls(cand)) continue;

    const audit = solveLevel(cand);
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap || !audit.requiresMultiBlink) continue;
    if (audit.nearMissCount < 4) continue;

    cand.requiredEvents = buildRequiredEvents(audit, ['LIGHT_CATCH', 'MULTI_BLINK_REQUIRED']);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass) continue;
    if (fun.isFrontLoadedMopUp || fun.isFrontLoadedClimax || !fun.b2HasCausalPayoff) continue;
    if ((fun.b1Entropy ?? 1) > 0.45) continue;
    if ((fun.localLoopRate ?? 1) >= 0.15) continue;
    stats.funOk++;

    const sig = `${rows}x${cols}|s${scCount}|a${arrowCount}|${polarities.join(',')}|${b2Evs.has('SEAM_CLASH') ? 'seam' : 'statue'}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.b2PayoffRatio * 45 +
      (0.45 - fun.b1Entropy) * 50 +
      Math.min(fun.nearMissCount, 50) * 1.5 +
      (b2Evs.has('SEAM_CLASH') ? 25 : 0) +
      (b2Evs.has('SHARED_SHADOW_STATUE') ? 15 : 0) +
      (b2Evs.has('CLASH_HEAD_ON') || b2Evs.has('CLASH_CONVERGE') ? 15 : 0) +
      (walls.length === 0 ? 6 : 0);

    found.push({ level: cand, audit, fun, score });
    console.log(
      `  + CH8-2B hit (${rows}x${cols}, ${scraps.map((s) => s.id).join('+')}, ${polarities.join(',')}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} b2R=${fun.b2PayoffRatio.toFixed(2)} H1=${fun.b1Entropy.toFixed(2)} locT=${fun.localAvgTicks.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  console.log(`  [CH8-2B stats] simOk=${stats.simOk} 1B0=${stats.b10} uniq=${stats.uniq} funOk=${stats.funOk}`);
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, targetCount);
}

// ============================================================================
// TOP-UP 4: CH8-CAP — Mixed Polarity Sealed 4x4 Box Capstone Exam (3 hits)
// ============================================================================
function mineCh8Cap(rand, targetCount = 3, maxAttempts = 120000) {
  console.log('\n[Top-Up CH8-CAP] Mining Mixed Polarity Sealed 4x4 Box Capstones...');
  const boxShapes = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_L', 'T4_R'];
  const perim = buildPerimeterEdgeWalls(4, 4);
  const found = [];
  const sigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 3; attempt++) {
    const rows = 4;
    const cols = 4;
    const k0 = pick(rand, boxShapes);
    const k1 = pick(rand, boxShapes);
    const scraps = [makeScrap(`${k0}_1`, k0), makeScrap(`${k1}_2`, k1)];
    const winAnchors = scraps.map((s) => pick(rand, legalAnchors(rows, cols, s.shape)));
    if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

    const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
    const cov = [];
    const lit = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c].scrapCount > 0) cov.push([r, c]);
        else lit.push([r, c]);
      }
    }
    if (cov.length < 2 || lit.length < 2) continue;

    const arrowCount = rand() < 0.6 ? 3 : 4;
    const polarities =
      arrowCount === 3
        ? rand() < 0.5
          ? ['dark', 'dark', 'light']
          : ['dark', 'light', 'light']
        : ['dark', 'dark', 'light', 'light'];

    const covShuf = shuffle(rand, cov);
    const litShuf = shuffle(rand, lit);
    let ci = 0;
    let li = 0;
    let dIdx = 1;
    let lIdx = 1;
    const arrows = [];
    let ok = true;
    for (const pol of polarities) {
      let cell;
      if (pol === 'dark') {
        if (ci < covShuf.length) cell = covShuf[ci++];
        else if (li < litShuf.length) cell = litShuf[li++];
        else { ok = false; break; }
      } else {
        if (li < litShuf.length) cell = litShuf[li++];
        else if (ci < covShuf.length) cell = covShuf[ci++];
        else { ok = false; break; }
      }
      arrows.push({
        id: pol === 'light' ? `L${lIdx++}` : `D${dIdx++}`,
        r: cell[0],
        c: cell[1],
        dir: pick(rand, DIRS),
        turn: rand() < 0.5 ? 'CW' : 'CCW',
        color: 'black',
        ...(pol === 'light' ? { polarity: 'light' } : {}),
      });
    }
    if (!ok) continue;

    const draft = {
      id: 'tmp',
      chapter: 8,
      title: 'Tmp',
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
    };

    const sim = simulateBlink(draft, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    const evs = new Set(sim.events || []);
    if (!evs.has('PERIMETER_WALL_BOUNCE') || !evs.has('LIGHT_CATCH')) continue;
    if (!(evs.has('SEAM_CLASH') || evs.has('SHARED_SHADOW_STATUE'))) continue;
    if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = sim.finalArrows.filter(
      (fa) => !isArrowHidden(grid[fa.r][fa.c], 'black', fa.polarity || 'dark') && !startSet.has(`${fa.r},${fa.c}`)
    );
    if (movedFinal.length < 3) continue;

    const cand = { ...draft, targets: movedFinal.map((fa) => [fa.r, fa.c]) };
    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (quick.rawSolutions !== 1) continue;

    const audit = solveLevel(cand);
    if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;
    if (audit.distinctPerimeterSidesHit < 2) continue;

    cand.requiredEvents = buildRequiredEvents(audit, ['PERIMETER_WALL_BOUNCE', 'LIGHT_CATCH']);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass || fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
    if ((fun.localLoopRate ?? 1) >= 0.15) continue;
    if (fun.nearMissCount < 10) continue;

    const sig = `cap|a${arrowCount}|${polarities.join(',')}|${evs.has('SEAM_CLASH') ? 'seam' : 'statue'}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.nearMissCount +
      (fun.naiveTopKFailClean || 0) * 40 +
      (fun.solPriorPercentile || 0) * 40 +
      audit.distinctPerimeterSidesHit * 15 +
      (evs.has('SEAM_CLASH') ? 20 : 0) +
      (audit.requiresOverlap ? 10 : 0);

    found.push({ level: cand, audit, fun, score });
    console.log(
      `  + CH8-CAP hit (4x4, ${polarities.join(',')}, sides=${audit.distinctPerimeterSidesHit}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} prior=${fun.solPriorPercentile.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} locL=${fun.localLoopRate.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  found.sort((a, b) => b.score - a.score);
  return found.slice(0, targetCount);
}

function finalize(entry, { id, title, chapter, role, slot, intent, expectedTrap }, reservedTitles) {
  const cleanTitle = title.trim();
  if (cleanTitle.length > 12) throw new Error(`Title too long: ${cleanTitle}`);
  const lower = cleanTitle.toLowerCase();
  if (reservedTitles.has(lower)) throw new Error(`Title collision: ${cleanTitle}`);
  reservedTitles.add(lower);

  const base = entry.level;
  const lvl = {
    id,
    chapter,
    title: cleanTitle,
    role,
    mode: base.mode,
    rows: base.rows,
    cols: base.cols,
    blinks: base.blinks,
    walls: base.walls || [],
    ...(base.edgeWalls && base.edgeWalls.length > 0 ? { edgeWalls: base.edgeWalls } : {}),
    targets: base.targets,
    ...(base.mode === 'switcheroo' ? { trayArrows: base.trayArrows } : { arrows: base.arrows }),
    scraps: base.scraps,
    intent,
    expectedTrap,
    requiredEvents: base.requiredEvents,
    slot,
  };

  const audit = solveLevel(lvl);
  const { status, warnings } = evaluateAudit(lvl, audit);
  const fun = evaluateFunMetric(lvl, { audit });
  if (status !== 'PASS' || warnings.length > 0 || !fun.hygienePass) {
    throw new Error(`Final verification failed for ${id}: status=${status} warns=${warnings} flags=${fun.hygieneFlags}`);
  }
  return lvl;
}

function main() {
  const t0 = performance.now();
  const rand = mulberry32(20270109);
  const reserved = loadReservedTitles();

  const ch7SwEw = mineCh7SwEw(rand);
  const ch7Box = mineCh7Box(rand, 2);
  const ch82B = mineCh82B(rand, 4);
  const ch8Cap = mineCh8Cap(rand, 3);

  const swEwMeta = [
    { id: 'light-top-ch7-01-sundrop', title: 'Sundrop' },
    { id: 'light-top-ch7-02-daybreak', title: 'Daybreak' },
    { id: 'light-top-ch7-03-helix', title: 'Helix' },
    { id: 'light-top-ch7-04-flare', title: 'Flare' },
  ];
  const boxMeta = [
    { id: 'light-top-ch7-05-luxbox', title: 'Luxbox' },
    { id: 'light-top-ch7-06-solarium', title: 'Solarium' },
  ];
  const b2Meta = [
    { id: 'light-top-ch8-01-duskfall', title: 'Duskfall' },
    { id: 'light-top-ch8-02-sundown', title: 'Sundown' },
    { id: 'light-top-ch8-03-moonrise', title: 'Moonrise' },
    { id: 'light-top-ch8-04-starlight', title: 'Starlight' },
  ];
  const capMeta = [
    { id: 'light-top-ch8-05-corona', title: 'Corona' },
    { id: 'light-top-ch8-06-aphelion', title: 'Aphelion' },
    { id: 'light-top-ch8-07-photobox', title: 'Photobox' },
  ];

  const out = [];
  ch7SwEw.forEach((e, i) => {
    out.push(
      finalize(
        e,
        {
          id: swEwMeta[i].id,
          title: swEwMeta[i].title,
          chapter: 7,
          role: 'exercise',
          slot: e.kind === 'sw' ? 'CH7-SW' : 'CH7-EW',
          intent:
            e.kind === 'sw'
              ? 'Pure Light Switcheroo where light darts launch from open light to clash and catch inside pinned shadow.'
              : 'Pure Light corridor with load-bearing internal edge walls redirecting light darts into shadow catch targets.',
          expectedTrap: 'Launching light darts straight at covered targets misses the clash/bounce needed to settle every target cleanly.',
        },
        reserved
      )
    );
  });

  ch7Box.forEach((e, i) => {
    out.push(
      finalize(
        e,
        {
          id: boxMeta[i].id,
          title: boxMeta[i].title,
          chapter: 7,
          role: 'exam',
          slot: 'CH7-BOX',
          intent: 'Pure Light sealed 4x4 clockwork box combining perimeter ricochets with cramped overlap shadow carving.',
          expectedTrap: 'Non-overlapping scrap covers block the perimeter orbit or catch light darts too early.',
        },
        reserved
      )
    );
  });

  ch82B.forEach((e, i) => {
    out.push(
      finalize(
        e,
        {
          id: b2Meta[i].id,
          title: b2Meta[i].title,
          chapter: 8,
          role: 'exercise',
          slot: 'CH8-2B',
          intent: 'Mixed-polarity Double Blink where Blink 1 stages positions for a Blink 2 clash/statue climax.',
          expectedTrap: 'Trying to settle in one blink fails (1B = 0); front-loading the catch misses the Blink 2 payoff.',
        },
        reserved
      )
    );
  });

  ch8Cap.forEach((e, i) => {
    out.push(
      finalize(
        e,
        {
          id: capMeta[i].id,
          title: capMeta[i].title,
          chapter: 8,
          role: 'exam',
          slot: 'CH8-CAP',
          intent: 'Chapter 8 mixed-polarity sealed 4x4 clockwork capstone uniting dark/light coupling with perimeter rebounds.',
          expectedTrap: 'Naive polarity covers break the cross-seam clash or statue rebound inside the sealed box.',
        },
        reserved
      )
    );
  });

  fs.writeFileSync(DEFAULT_OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
  const sec = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(
    `\nWrote ${out.length} light top-ups (CH7-SW-EW:${ch7SwEw.length}, CH7-BOX:${ch7Box.length}, CH8-2B:${ch82B.length}, CH8-CAP:${ch8Cap.length}) -> ${path.relative(ROOT_DIR, DEFAULT_OUT)} in ${sec}s`
  );
}

main();
