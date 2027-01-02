#!/usr/bin/env node
/**
 * BLINK— Targeted Replacement Miner for Ch. 1 / Ch. 4 / Ch. 5 / Ribbon Slots
 * Generates 3–4 structurally distinct, 100% solver- and hygiene-verified candidates per bucket
 * and writes them to src/levels/replacement_candidates.json.
 *
 * Usage:
 *   node tools/mine_replacements.js [--seed 20270102] [--out src/levels/replacement_candidates.json]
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
  singleGelColor,
} from '../src/engine.js';
import {
  auditInternalEdgeWalls,
  evaluateAudit,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { SHAPES, isKeyholeShape, mulberry32 } from './gold_metrics.js';
import { evaluateFunMetric } from './eval_fun_metric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT_DIR, 'src/levels/replacement_candidates.json');

const DIRS = ['U', 'R', 'D', 'L'];
const DIRECT_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_GEL_STATUE',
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

function loadReservedTitles() {
  const reserved = new Set();
  for (const rel of [
    'src/levels/campaign.json',
    'src/levels/light_prototypes.json',
    'src/levels/swarm_candidates_light.json',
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

function makeScrap(id, shapeKey, kind = 'opaque', pinnedAt = undefined) {
  const s = { id, kind, shape: SHAPES[shapeKey] };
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

function overlapCellCount(rows, cols, scraps, anchors) {
  const counts = new Uint8Array(rows * cols);
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) {
      counts[(ar + dr) * cols + (ac + dc)]++;
    }
  }
  let ov = 0;
  for (let i = 0; i < counts.length; i++) if (counts[i] >= 2) ov++;
  return ov;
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
    'CLASH_HEAD_ON',
    'CLASH_PARALLEL',
    'CLASH_CONVERGE',
    'STATUE_BOUNCE',
    'EARLY_FREEZE_STATUE',
    'SHARED_GEL_STATUE',
    'OPAQUE_POCKET_WAKE',
    'SINGLE_GEL_BRAKE_BLACK',
    'EDGE_WALL_BOUNCE',
    'WALL_BOUNCE',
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

function randomDistinctCells(rand, rows, cols, count, forbidden = new Set()) {
  const pool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!forbidden.has(`${r},${c}`)) pool.push([r, c]);
    }
  }
  if (pool.length < count) return null;
  const chosen = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rand() * pool.length);
    chosen.push(pool[idx]);
    pool[idx] = pool[pool.length - 1];
    pool.pop();
  }
  return chosen;
}

function checkRibbonNoDeadFlanks(level, sol, sim) {
  const cols = level.cols;
  const usedCols = new Set();
  for (const [r, c] of level.targets || []) usedCols.add(c);
  for (const [r, c] of level.walls || []) usedCols.add(c);
  const arrows = level.mode === 'switcheroo' ? sol.placedArrows : level.arrows || [];
  for (const a of arrows) usedCols.add(a.c);
  for (const br of sim.blinkResults || [sim]) {
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.from) usedCols.add(act.from[1]);
        if (act.to) usedCols.add(act.to[1]);
      }
    }
  }
  if (level.mode === 'standard') {
    const anchors = sol.blinkPlacements?.[0] || [];
    for (let s = 0; s < level.scraps.length; s++) {
      const a = anchors[s];
      if (!a) continue;
      for (const [dr, dc] of level.scraps[s].shape) usedCols.add(a[1] + dc);
    }
  } else {
    for (const s of level.scraps || []) {
      if (!s.pinnedAt) continue;
      for (const [dr, dc] of s.shape) usedCols.add(s.pinnedAt[1] + dc);
    }
  }
  for (let c = 0; c < cols; c++) {
    if (!usedCols.has(c)) return false;
  }
  return true;
}

// ============================================================================
// BUCKET 1: R-CH1-KEY — Clean P3 Keyhole Exercise (3 candidates, Ch. 1)
// ============================================================================
function mineRCh1Key(rand, targetCount = 3, maxAttempts = 120000) {
  console.log('\n[Bucket R-CH1-KEY] Mining Clean P3 Keyhole Exercises (5x5, CW mono)...');
  const smallShapes = ['H2', 'V2', 'S2'];
  const found = [];
  const sigs = new Set();
  const stats = { simOk: 0, uniq: 0, p3Ok: 0, funOk: 0 };

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 5; attempt++) {
    const rows = 5;
    const cols = 5;
    const smallKey = pick(rand, smallShapes);
    const scraps = [makeScrap('P3', 'P3', 'opaque'), makeScrap(smallKey, smallKey, 'opaque')];
    const a0 = pick(rand, legalAnchors(rows, cols, scraps[0].shape));
    const a1 = pick(rand, legalAnchors(rows, cols, scraps[1].shape));
    const winAnchors = [a0, a1];
    if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

    const khR = a0[0] + 1;
    const khC = a0[1] + 1;
    const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
    if (grid[khR][khC].scrapCount > 0) continue;

    const ov = overlapCellCount(rows, cols, scraps, winAnchors);
    const placeStatueInKeyhole = rand() < 0.5;
    if (ov === 0 && !placeStatueInKeyhole) continue;

    const coveredCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c].scrapCount > 0) coveredCells.push([r, c]);
      }
    }

    const wallCount = rand() < 0.5 ? 0 : 1;
    const walls = [];
    const usedSet = new Set();
    if (wallCount === 1) {
      const wPool = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (r === khR && c === khC) continue;
          wPool.push([r, c]);
        }
      }
      const w = pick(rand, wPool);
      walls.push(w);
      usedSet.add(`${w[0]},${w[1]}`);
    }

    // If statue in keyhole, use 3 arrows (statue + 2 movers -> 2 empty targets); else 2 or 3 arrows all moving!
    const arrowCount = placeStatueInKeyhole ? 3 : rand() < 0.5 ? 2 : 3;
    const arrows = [];

    if (placeStatueInKeyhole) {
      usedSet.add(`${khR},${khC}`);
      arrows.push({ id: 'A', r: khR, c: khC, dir: pick(rand, DIRS), turn: 'CW', color: 'black' });
    }

    const covPool = shuffle(rand, coveredCells.filter(([r, c]) => !usedSet.has(`${r},${c}`)));
    const need = arrowCount - arrows.length;
    if (covPool.length < need) continue;
    for (let i = 0; i < need; i++) {
      const [r, c] = covPool[i];
      usedSet.add(`${r},${c}`);
      arrows.push({
        id: String.fromCharCode(65 + arrows.length),
        r,
        c,
        dir: pick(rand, DIRS),
        turn: 'CW',
        color: 'black',
      });
    }

    const draftLevel = {
      id: 'tmp',
      chapter: 1,
      title: 'Tmp',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      arrows,
      scraps,
    };

    const sim = simulateBlink(draftLevel, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
    if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

    const khUsed =
      placeStatueInKeyhole || sim.finalArrows.some((fa) => fa.r === khR && fa.c === khC);
    if (!khUsed) continue;

    const finalFrozen = sim.finalArrows.filter((fa) => grid[fa.r][fa.c].scrapCount === 0);
    if (finalFrozen.length !== arrows.length) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = finalFrozen.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (movedFinal.length < 2) continue;
    stats.simOk++;

    const targets = movedFinal.map((fa) => [fa.r, fa.c]);
    const cand = { ...draftLevel, targets };
    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (quick.rawSolutions !== 1) continue;
    stats.uniq++;

    const solidCand = {
      ...cand,
      scraps: cand.scraps.map((s) => (isKeyholeShape(s.shape) ? { ...s, shape: SHAPES.S3 } : s)),
    };
    if (runSearch(solidCand, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) continue;
    stats.p3Ok++;

    if (!checkNoRedundantWalls(cand)) continue;

    const audit = solveLevel(cand);
    if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

    cand.requiredEvents = buildRequiredEvents(audit);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass) continue;
    if (fun.keyholeAblation !== 0) continue;
    if (fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
    if ((fun.wakeExactWinSet ?? 0) < 4) continue;
    if (fun.nearMissCount < 6) continue;
    if ((fun.solPriorPercentile ?? 0) < 0.15) continue;
    stats.funOk++;

    const sig = `${smallKey}|a${arrows.length}t${targets.length}|w${walls.length}|khS${placeStatueInKeyhole ? 1 : 0}|${audit.eventsHit.join(',')}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.nearMissCount * 1.5 +
      fun.solPriorPercentile * 45 +
      Math.min(fun.wakeExactWinSet || 0, 25) * 1.5 +
      (fun.naiveTopKFailClean || 0) * 20 +
      audit.eventsHit.length * 10 +
      (audit.requiresOverlap ? 10 : 0) +
      (!placeStatueInKeyhole ? 15 : 0);

    found.push({ level: cand, audit, fun, score, sig });
    console.log(
      `  + hit #${found.length} (${smallKey}, ${arrows.length}A/${targets.length}T, w=${walls.length}, khSt=${placeStatueInKeyhole}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} wake=${fun.wakeExactWinSet} prior=${fun.solPriorPercentile.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  console.log(`  [R-CH1-KEY stats] simOk=${stats.simOk} uniq=${stats.uniq} p3Ok=${stats.p3Ok} funOk=${stats.funOk}`);
  found.sort((a, b) => b.score - a.score);
  const picked = [];
  const usedShapes = new Set();
  for (const item of found) {
    const sk = item.level.scraps[1].id;
    if (picked.length < targetCount && !usedShapes.has(sk)) {
      picked.push(item);
      usedShapes.add(sk);
    }
  }
  for (const item of found) {
    if (picked.length >= targetCount) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked;
}

// ============================================================================
// BUCKET 2: R-CH1-EX — Clean Monochrome Exam (3 candidates, Ch. 1)
// ============================================================================
function mineRCh1Ex(rand, targetCount = 3, maxAttempts = 250000) {
  console.log('\n[Bucket R-CH1-EX] Mining Clean Monochrome Exams (5x5, CW mono, Clash+Statue)...');
  const scrapPool = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Plus', 'P3'];
  const found = [];
  const sigs = new Set();
  const stats = { simOk: 0, uniq: 0, funOk: 0 };

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 4; attempt++) {
    const rows = 5;
    const cols = 5;
    const k0 = pick(rand, scrapPool);
    const k1 = pick(rand, scrapPool);
    const scraps = [makeScrap(`${k0}_1`, k0, 'opaque'), makeScrap(`${k1}_2`, k1, 'opaque')];
    const a0 = pick(rand, legalAnchors(rows, cols, scraps[0].shape));
    const a1 = pick(rand, legalAnchors(rows, cols, scraps[1].shape));
    const winAnchors = [a0, a1];
    if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

    const ov = overlapCellCount(rows, cols, scraps, winAnchors);
    const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
    const coveredCells = [];
    const litCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c].scrapCount > 0) coveredCells.push([r, c]);
        else litCells.push([r, c]);
      }
    }
    if (coveredCells.length < 3 || litCells.length < 3) continue;

    const wallCount = rand() < 0.45 ? 0 : rand() < 0.8 ? 1 : 2;
    const walls = wallCount > 0 ? randomDistinctCells(rand, rows, cols, wallCount) : [];
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const arrowCount = rand() < 0.6 ? 3 : 4;
    const useLitStatue = rand() < 0.65 || ov === 0;
    const covAvail = shuffle(rand, coveredCells.filter(([r, c]) => !wallSet.has(`${r},${c}`)));
    const litAvail = shuffle(rand, litCells.filter(([r, c]) => !wallSet.has(`${r},${c}`)));
    const nAwake = useLitStatue ? arrowCount - 1 : arrowCount;
    const nStat = arrowCount - nAwake;
    if (covAvail.length < nAwake || litAvail.length < nStat) continue;

    const arrCells = [...covAvail.slice(0, nAwake), ...litAvail.slice(0, nStat)];
    const arrows = arrCells.map(([r, c], i) => ({
      id: String.fromCharCode(65 + i),
      r,
      c,
      dir: pick(rand, DIRS),
      turn: 'CW',
      color: 'black',
    }));

    const draftLevel = {
      id: 'tmp',
      chapter: 1,
      title: 'Tmp',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      arrows,
      scraps,
    };

    const sim = simulateBlink(draftLevel, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;

    const evs = new Set(sim.events || []);
    const hasClash = evs.has('CLASH_HEAD_ON') || evs.has('CLASH_CONVERGE');
    if (!hasClash || !evs.has('STATUE_BOUNCE')) continue;
    if (!quickConnectedCheck(arrows, sim.eventLog)) continue;
    stats.simOk++;

    const finalFrozen = sim.finalArrows.filter((fa) => grid[fa.r][fa.c].scrapCount === 0);
    if (finalFrozen.length < 2) continue;
    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = finalFrozen.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (movedFinal.length < 2) continue;

    let targets;
    if (arrowCount === 4) {
      targets = shuffle(rand, movedFinal).slice(0, 2).map((fa) => [fa.r, fa.c]);
    } else {
      targets = movedFinal.map((fa) => [fa.r, fa.c]);
    }

    const cand = { ...draftLevel, targets };
    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (quick.rawSolutions !== 1) continue;
    stats.uniq++;

    if (!checkNoRedundantWalls(cand)) continue;

    const audit = solveLevel(cand);
    if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

    cand.requiredEvents = buildRequiredEvents(audit, [
      evs.has('CLASH_HEAD_ON') ? 'CLASH_HEAD_ON' : 'CLASH_CONVERGE',
      'STATUE_BOUNCE',
    ]);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass) continue;
    if (fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
    if ((fun.wakeExactWinSet ?? 0) < 6) continue;
    if ((fun.solPriorPercentile ?? 0) < 0.15) continue;
    if (fun.entityCount > 6) continue;
    stats.funOk++;

    const pairKey = [k0, k1].sort().join('+');
    const sig = `${pairKey}|a${arrowCount}t${targets.length}|w${walls.length}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.nearMissCount * 1.5 +
      fun.solPriorPercentile * 50 +
      Math.min(fun.wakeExactWinSet || 0, 25) * 1.5 +
      (fun.naiveTopKFailClean || 0) * 20 +
      (audit.requiresOverlap ? 12 : 0) +
      (audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      (walls.length === 0 ? 8 : 0);

    found.push({ level: cand, audit, fun, score, sig });
    console.log(
      `  + hit #${found.length} (${pairKey}, ${arrowCount}A/${targets.length}T, w=${walls.length}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} wake=${fun.wakeExactWinSet} prior=${fun.solPriorPercentile.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  console.log(`  [R-CH1-EX stats] simOk=${stats.simOk} uniq=${stats.uniq} funOk=${stats.funOk}`);
  found.sort((a, b) => b.score - a.score);
  return found.slice(0, targetCount);
}

// ============================================================================
// BUCKET 3: R-CH4-OPT — Pure Optics 1-Blink (3–4 candidates, Ch. 4)
// ============================================================================
function mineRCh4Opt(rand, targetCount = 4, maxAttempts = 80000) {
  console.log('\n[Bucket R-CH4-OPT] Mining Pure Optics 1-Blink (4x5 / 5x5, cross-color coupling)...');
  const gelShapes = ['S2', 'H3', 'V3', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'Plus'];
  const found = [];
  const sigs = new Set();
  const stats = { simOk: 0, uniq: 0, optOk: 0, funOk: 0 };

  for (let attempt = 0; attempt < maxAttempts && found.length < targetCount * 4; attempt++) {
    const rows = rand() < 0.5 ? 4 : 5;
    const cols = 5;
    const kR = pick(rand, gelShapes);
    const kB = pick(rand, gelShapes);
    const scraps = [makeScrap(`Red_${kR}`, kR, 'red'), makeScrap(`Blue_${kB}`, kB, 'blue')];
    const aR = pick(rand, legalAnchors(rows, cols, scraps[0].shape));
    const aB = pick(rand, legalAnchors(rows, cols, scraps[1].shape));
    const winAnchors = [aR, aB];
    if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

    const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
    const redWake = [];
    const blueWake = [];
    const pocketCells = [];
    const allCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        allCells.push([r, c]);
        const cell = grid[r][c];
        if (cell.hasRed) redWake.push([r, c]);
        if (cell.hasBlue) blueWake.push([r, c]);
        if (cell.hasRed && cell.hasBlue) pocketCells.push([r, c]);
      }
    }

    const wallCount = rand() < 0.65 ? 0 : 1;
    const walls = wallCount > 0 ? randomDistinctCells(rand, rows, cols, wallCount) : [];
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const arrowCount = rand() < 0.45 ? 2 : 3;
    const colors =
      arrowCount === 2
        ? ['red', 'blue']
        : pick(rand, [
            ['red', 'blue', 'black'],
            ['red', 'blue', 'red'],
            ['red', 'blue', 'blue'],
          ]);

    const used = new Set(wallSet);
    const arrows = [];
    let ok = true;
    for (let i = 0; i < colors.length; i++) {
      const col = colors[i];
      let pool;
      if (col === 'red') {
        pool = rand() < 0.8 ? redWake : blueWake;
      } else if (col === 'blue') {
        pool = rand() < 0.8 ? blueWake : redWake;
      } else {
        pool = pocketCells.length > 0 && rand() < 0.7 ? pocketCells : allCells;
      }
      const avail = pool.filter(([r, c]) => !used.has(`${r},${c}`));
      if (avail.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rand, avail);
      used.add(`${r},${c}`);
      arrows.push({
        id: `${col[0].toUpperCase()}${i + 1}`,
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.7 ? 'CW' : 'CCW',
        color: col,
      });
    }
    if (!ok) continue;

    const draftLevel = {
      id: 'tmp',
      chapter: 4,
      title: 'Tmp',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      arrows,
      scraps,
    };

    const sim = simulateBlink(draftLevel, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;

    const colorById = new Map(arrows.map((a) => [a.id, a.color]));
    let xColor = false;
    for (const ev of sim.eventLog || []) {
      if (!DIRECT_EVENTS.has(ev.event)) continue;
      const ids = ev.arrows || [];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const ci = colorById.get(ids[i]);
          const cj = colorById.get(ids[j]);
          if ((ci === 'red' && cj === 'blue') || (ci === 'blue' && cj === 'red')) xColor = true;
        }
      }
    }
    if (!xColor) continue;
    if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

    const finalFrozen = sim.finalArrows.filter((fa) => !isArrowHidden(grid[fa.r][fa.c], fa.color, 'dark'));
    if (finalFrozen.length !== arrows.length) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = finalFrozen.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (movedFinal.length < 2) continue;

    const coveredBySingleGel = movedFinal.filter((fa) => {
      const gel = singleGelColor(grid[fa.r][fa.c]);
      return gel !== null && gel !== fa.color;
    });
    if (coveredBySingleGel.length === 0) continue;
    stats.simOk++;

    const targets = movedFinal.map((fa) => [fa.r, fa.c]);
    const cand = { ...draftLevel, targets };
    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
    if (quick.rawSolutions !== 1) continue;
    stats.uniq++;

    const monoCand = { ...cand, scraps: cand.scraps.map((s) => ({ ...s, kind: 'opaque' })) };
    if (runSearch(monoCand, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) continue;
    stats.optOk++;

    if (!checkNoRedundantWalls(cand)) continue;

    const audit = solveLevel(cand);
    if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

    cand.requiredEvents = buildRequiredEvents(audit);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass) continue;
    if (fun.hasDecoupledArrow || !fun.hasCrossColorCoupling || fun.isVisuallyForced) continue;
    if ((fun.solPriorPercentile ?? 0) < 0.15) continue;
    if (fun.entityCount > 6) continue;
    stats.funOk++;

    const sig = `${rows}x${cols}|${kR}+${kB}|${colors.join(',')}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.nearMissCount * 1.2 +
      fun.solPriorPercentile * 45 +
      (fun.naiveTopKFailClean || 0) * 20 +
      audit.eventsHit.length * 10 +
      (audit.eventsHit.includes('CLASH_HEAD_ON') || audit.eventsHit.includes('CLASH_CONVERGE') ? 15 : 0) +
      (audit.eventsHit.includes('OPAQUE_POCKET_WAKE') ? 10 : 0) +
      (walls.length === 0 ? 8 : 0);

    found.push({ level: cand, audit, fun, score, sig });
    console.log(
      `  + hit #${found.length} (${rows}x${cols} ${kR}+${kB} ${colors.join(',')}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} prior=${fun.solPriorPercentile.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  console.log(`  [R-CH4-OPT stats] simOk=${stats.simOk} uniq=${stats.uniq} optOk=${stats.optOk} funOk=${stats.funOk}`);
  found.sort((a, b) => b.score - a.score);
  const picked = [];
  const usedProfiles = new Set();
  for (const item of found) {
    const prof = `${item.level.rows}x${item.level.cols}|${item.level.arrows.length}`;
    if (picked.length < targetCount && !usedProfiles.has(prof)) {
      picked.push(item);
      usedProfiles.add(prof);
    }
  }
  for (const item of found) {
    if (picked.length >= targetCount) break;
    if (!picked.includes(item)) picked.push(item);
  }
  return picked;
}

// ============================================================================
// BUCKET 4: R-CH5-2B — B2-Climax Double Blink (2 Mono + 2 Optics, Ch. 5)
// ============================================================================
function mineRCh52B(rand, monoTarget = 2, opticsTarget = 2, maxAttempts = 500000) {
  console.log('\n[Bucket R-CH5-2B] Mining B2-Climax Double Blinks (2 mono + 2 optics)...');
  const monoShapes = ['S2', 'H3', 'V3', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'R2x3', 'R3x2', 'Plus'];
  const gelShapes = ['R2x3', 'R3x2', 'Plus', 'T4', 'T4_D', 'T4_L', 'T4_R', 'S2', 'H3', 'V3'];
  const grids = [
    [4, 5],
    [5, 5],
    [5, 6],
  ];

  const foundMono = [];
  const foundOpt = [];
  const sigs = new Set();
  const stats = { optSimOk: 0, opt1B0: 0, optUniq: 0, optFunOk: 0 };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const needMono = foundMono.length < monoTarget * 4;
    const needOpt = foundOpt.length < opticsTarget * 3;
    if (!needMono && !needOpt) break;

    const wantOpt = needOpt && (!needMono || rand() < 0.78);
    const [rows, cols] = wantOpt ? [4, 5] : pick(rand, grids);

    let scraps;
    if (wantOpt) {
      const kR = pick(rand, gelShapes);
      const kB = pick(rand, gelShapes);
      scraps = [makeScrap(`Red_${kR}`, kR, 'red'), makeScrap(`Blue_${kB}`, kB, 'blue')];
    } else {
      const k0 = pick(rand, monoShapes);
      scraps = [makeScrap(k0, k0, 'opaque')];
    }

    const scrapAnchorLists = scraps.map((s) => legalAnchors(rows, cols, s.shape));
    const singleSpace = scrapAnchorLists.reduce((p, l) => p * l.length, 1);
    if (wantOpt && singleSpace > 150) continue;

    const b1Anchors = scrapAnchorLists.map((list) => pick(rand, list));
    const b2Anchors = scrapAnchorLists.map((list) => pick(rand, list));
    let sameAnchors = true;
    for (let s = 0; s < scraps.length; s++) {
      if (b1Anchors[s][0] !== b2Anchors[s][0] || b1Anchors[s][1] !== b2Anchors[s][1]) {
        sameAnchors = false;
        break;
      }
    }
    if (sameAnchors) continue;
    if (hasDeadDumpAtPlacement(rows, cols, scraps, b1Anchors)) continue;
    if (hasDeadDumpAtPlacement(rows, cols, scraps, b2Anchors)) continue;

    const wallCount = rand() < 0.55 ? 0 : 1;
    const walls = wallCount > 0 ? randomDistinctCells(rand, rows, cols, wallCount) : [];
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const arrowCount = wantOpt ? (rand() < 0.4 ? 2 : 3) : 3;
    if (arrowCount + scraps.length > 5) continue;

    const { grid: g1 } = computeVisibilityGrid(rows, cols, scraps, b1Anchors);
    const colors = wantOpt
      ? arrowCount === 2
        ? pick(rand, [
            ['red', 'blue'],
            ['red', 'black'],
            ['blue', 'black'],
          ])
        : ['red', 'blue', 'black']
      : Array(arrowCount).fill('black');

    const used = new Set(wallSet);
    const arrows = [];
    let ok = true;
    for (let i = 0; i < arrowCount; i++) {
      const col = colors[i];
      const pool = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (used.has(`${r},${c}`)) continue;
          if (i === 0) {
            if (isArrowHidden(g1[r][c], col, 'dark')) pool.push([r, c]);
          } else {
            pool.push([r, c]);
          }
        }
      }
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rand, pool);
      used.add(`${r},${c}`);
      arrows.push({
        id: wantOpt ? `${col[0].toUpperCase()}${i + 1}` : String.fromCharCode(65 + i),
        r,
        c,
        dir: pick(rand, DIRS),
        turn: rand() < 0.65 ? 'CW' : 'CCW',
        color: col,
      });
    }
    if (!ok) continue;

    const draftLevel = {
      id: 'tmp',
      chapter: 5,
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

    const compiled = compileLevel(draftLevel);
    const sim1 = simulateBlink(draftLevel, arrows, b1Anchors, { compiled, recordFrames: false, recordEventLog: true });
    if (sim1.status !== 'SETTLED' || sim1.ticks < 1 || sim1.ticks > 4) continue;

    const sim2 = simulateBlink(draftLevel, sim1.finalArrows, b2Anchors, {
      compiled,
      recordFrames: false,
      recordEventLog: true,
    });
    if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim1.ticks + sim2.ticks < 4 || sim1.ticks + sim2.ticks > 7) {
      continue;
    }

    const b2Evs = new Set(sim2.events || []);
    const b2HasPayoff =
      b2Evs.has('CLASH_HEAD_ON') || b2Evs.has('CLASH_CONVERGE') || b2Evs.has('STATUE_BOUNCE');
    if (!b2HasPayoff) continue;

    const b1Evs = new Set(sim1.events || []);
    const b1HasClash = b1Evs.has('CLASH_HEAD_ON') || b1Evs.has('CLASH_CONVERGE');
    const b2HasClash = b2Evs.has('CLASH_HEAD_ON') || b2Evs.has('CLASH_CONVERGE');
    if (b1HasClash && !b2HasClash) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinal = sim2.finalArrows.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (movedFinal.length < 2) continue;
    if (wantOpt) stats.optSimOk++;

    const targets = movedFinal.map((fa) => [fa.r, fa.c]);
    const cand = { ...draftLevel, targets };

    if (runSearch({ ...cand, blinks: 1 }, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) {
      continue;
    }
    if (wantOpt) stats.opt1B0++;

    const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2, maxStates: 60000 });
    if (quick.aborted || quick.rawSolutions !== 1) continue;
    if (wantOpt) stats.optUniq++;

    if (wantOpt) {
      const monoCand = { ...cand, scraps: cand.scraps.map((s) => ({ ...s, kind: 'opaque' })) };
      const monoRes = runSearch(monoCand, { stopOnFirst: true, includeEventLog: false, maxStates: 40000 });
      if (monoRes.aborted || monoRes.rawSolutions !== 0) continue;
    }

    if (!checkNoRedundantWalls(cand)) continue;

    const audit = solveLevel(cand);
    if (audit.aborted || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
    if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap || !audit.requiresMultiBlink) continue;
    if (audit.nearMissCount < 4) continue;

    cand.requiredEvents = buildRequiredEvents(audit, ['MULTI_BLINK_REQUIRED']);
    const { status, warnings } = evaluateAudit(cand, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const fun = evaluateFunMetric(cand, { audit });
    if (!fun.hygienePass) continue;
    if (fun.isFrontLoadedMopUp || fun.isFrontLoadedClimax || !fun.b2HasCausalPayoff) continue;
    if ((fun.b1Entropy ?? 1) > 0.35) continue;
    if ((fun.localAvgTicks ?? 99) > 4.5) continue;
    if (fun.entityCount > 5) continue;
    if (wantOpt) stats.optFunOk++;

    const sig = `${wantOpt ? 'opt' : 'mono'}|${rows}x${cols}|${scraps.map((s) => s.id).join('+')}|a${arrowCount}`;
    if (sigs.has(sig)) continue;
    sigs.add(sig);

    const score =
      fun.b2PayoffRatio * 40 +
      (0.35 - fun.b1Entropy) * 60 +
      Math.min(fun.nearMissCount, 50) * 1.5 +
      (b2HasClash ? 25 : 0) +
      (audit.eventsHit.includes('OPAQUE_POCKET_WAKE') ? 15 : 0) +
      (audit.eventsHit.includes('CLASH_PARALLEL') ? 12 : 0) +
      (walls.length === 0 ? 6 : 0);

    const entry = { level: cand, audit, fun, score, sig, wantOpt };
    if (wantOpt) foundOpt.push(entry);
    else foundMono.push(entry);

    console.log(
      `  + ${wantOpt ? 'OPT' : 'MONO'} hit (${rows}x${cols} ${scraps.map((s) => s.id).join('+')}, ${arrowCount}A/${targets.length}T, w=${walls.length}): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} b2R=${fun.b2PayoffRatio.toFixed(2)} H1=${fun.b1Entropy.toFixed(2)} locT=${fun.localAvgTicks.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
    );
  }

  console.log(`  [R-CH5-2B opt stats] simOk=${stats.optSimOk} 1B0=${stats.opt1B0} uniq=${stats.optUniq} funOk=${stats.optFunOk}`);
  foundMono.sort((a, b) => b.score - a.score);
  foundOpt.sort((a, b) => b.score - a.score);
  return [...foundMono.slice(0, monoTarget), ...foundOpt.slice(0, opticsTarget)];
}

// ============================================================================
// BUCKET 5: R-RIB — Anti-Visual-Fit Ribbon (3 candidates: Excess Std, Switcheroo, Optics)
// ============================================================================
function mineRRib(rand, maxAttempts = 350000) {
  console.log('\n[Bucket R-RIB] Mining Anti-Visual-Fit Ribbons (2x5 / 2x6, 1-3 load-bearing edge walls)...');
  const ribShapes = ['H2', 'H3', 'V2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR'];
  const foundExcess = [];
  const foundSw = [];
  const foundOpt = [];
  const sigs = new Set();
  const stats = { swSim: 0, swUniq: 0, excSim: 0, excUniq: 0, optSim: 0, optUniq: 0 };

  function makeInternalEdges(rows, cols, count) {
    const candidates = [];
    for (let c = 0; c < cols; c++) candidates.push([1, c, 'H']);
    for (let r = 0; r < rows; r++) {
      for (let c = 1; c < cols; c++) candidates.push([r, c, 'V']);
    }
    return shuffle(rand, candidates).slice(0, count);
  }

  // Pick a heading that doesn't immediately walk off the 2-row top/bottom outer edge unless facing an internal H edge
  function pickRibbonDir(r, c, edgeWalls) {
    const hasHEdge = edgeWalls.some(([er, ec, o]) => o === 'H' && er === 1 && ec === c);
    const dirs = ['L', 'R'];
    if (r === 0) dirs.push('D');
    else dirs.push('U');
    if (hasHEdge) dirs.push(r === 0 ? 'D' : 'U');
    return pick(rand, dirs);
  }

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const needExcess = foundExcess.length < 3;
    const needSw = foundSw.length < 3;
    const needOpt = foundOpt.length < 3;
    if (!needExcess && !needSw && !needOpt) break;

    const modes = [];
    if (needExcess) modes.push('excess');
    if (needSw) modes.push('switcheroo');
    if (needOpt) modes.push('optics');
    const kind = pick(rand, modes);

    const rows = 2;
    const cols = kind === 'switcheroo' ? 6 : rand() < 0.3 ? 5 : 6;
    const edgeCount = rand() < 0.45 ? 1 : rand() < 0.85 ? 2 : 3;
    const edgeWalls = makeInternalEdges(rows, cols, edgeCount);

    if (kind === 'switcheroo') {
      const k0 = pick(rand, ['H2', 'H3', 'L3', 'L3_TL']);
      const k1 = pick(rand, ['H2', 'V2', 'H3', 'L3_BR', 'L3_TR']);
      const a0 = pick(rand, legalAnchors(rows, cols, SHAPES[k0]));
      const a1 = pick(rand, legalAnchors(rows, cols, SHAPES[k1]));
      const scraps = [makeScrap(`${k0}_1`, k0, 'opaque', a0), makeScrap(`${k1}_2`, k1, 'opaque', a1)];
      const { grid } = computeVisibilityGrid(rows, cols, scraps, [a0, a1]);
      const cov = [];
      const lit = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (grid[r][c].scrapCount > 0) cov.push([r, c]);
          else lit.push([r, c]);
        }
      }
      if (cov.length < 2 || lit.length < 2) continue;
      const arrowCount = rand() < 0.5 ? 2 : 3;
      const covShuf = shuffle(rand, cov);
      const litShuf = shuffle(rand, lit);
      const nCov = rand() < 0.75 ? Math.min(arrowCount, covShuf.length) : Math.max(1, arrowCount - 1);
      const nLit = arrowCount - nCov;
      if (litShuf.length < nLit) continue;
      const arrCells = [...covShuf.slice(0, nCov), ...litShuf.slice(0, nLit)];
      const placed = arrCells.map(([r, c], i) => ({
        id: `A${i + 1}`,
        r,
        c,
        dir: pickRibbonDir(r, c, edgeWalls),
        turn: rand() < 0.5 ? 'CW' : 'CCW',
        color: 'black',
      }));
      const draftLevel = {
        id: 'tmp',
        chapter: 3,
        title: 'Tmp',
        role: 'exercise',
        mode: 'switcheroo',
        rows,
        cols,
        blinks: 1,
        walls: [],
        edgeWalls,
        targets: [],
        trayArrows: placed.map(({ id, dir, turn, color }) => ({ id, dir, turn, color })),
        scraps,
      };
      const sim = simulateBlink(draftLevel, placed, null, { recordFrames: true, recordEventLog: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
      const evs = new Set(sim.events || []);
      if (!evs.has('EDGE_WALL_BOUNCE')) continue;
      if (!(evs.has('STATUE_BOUNCE') || evs.has('CLASH_HEAD_ON') || evs.has('CLASH_CONVERGE'))) continue;

      const startSet = new Set(placed.map((p) => `${p.r},${p.c}`));
      const movedFinal = sim.finalArrows.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
      if (movedFinal.length < 2) continue;
      stats.swSim++;
      const targets = movedFinal.map((fa) => [fa.r, fa.c]);

      const cand = { ...draftLevel, targets };
      const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
      if (quick.rawSolutions !== 1) continue;
      stats.swUniq++;

      const ewAudit = auditInternalEdgeWalls(cand);
      if (ewAudit.loadBearingInternalEdgeWalls.length < 1) continue;
      if (ewAudit.redundantInternalEdgeWalls.length > 0) {
        cand.edgeWalls = ewAudit.loadBearingInternalEdgeWalls.map((e) => e.slice());
        const reQuick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
        if (reQuick.rawSolutions !== 1) continue;
        const reEw = auditInternalEdgeWalls(cand);
        if (reEw.redundantInternalEdgeWalls.length > 0 || reEw.loadBearingInternalEdgeWalls.length < 1) continue;
      }

      const audit = solveLevel(cand);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0) continue;

      const sol = audit.effectiveSolutions[0];
      const fullSim = simulateLevel(cand, { placedArrows: sol.placedArrows, recordFrames: true });
      if (!checkRibbonNoDeadFlanks(cand, sol, fullSim)) continue;

      cand.requiredEvents = buildRequiredEvents(audit, ['EDGE_WALL_BOUNCE']);
      const { status, warnings } = evaluateAudit(cand, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const fun = evaluateFunMetric(cand, { audit });
      if (!fun.hygienePass) continue;
      if ((fun.naiveTopKFailClean ?? 0) < 0.6) continue;
      if (fun.nearMissCount < 8) continue;

      const sig = `sw|${cols}|e${cand.edgeWalls.length}|a${arrowCount}|${k0}+${k1}`;
      if (sigs.has(sig)) continue;
      sigs.add(sig);

      const score = fun.nearMissCount + fun.naiveTopKFailClean * 40 + (fun.solPriorActivePct || 0) * 30 + cand.edgeWalls.length * 10;
      foundSw.push({ level: cand, audit, fun, score, sig, kind });
      console.log(
        `  + RIB-SW hit (2x${cols}, e=${cand.edgeWalls.length}, ${arrowCount}A): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} actPct=${fun.solPriorActivePct.toFixed(2)} topK=${fun.naiveTopKFailClean.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
      );
    } else if (kind === 'excess') {
      const k0 = pick(rand, ['H2', 'H2', 'V2', 'H3', 'L3', 'L3_TL']);
      const k1 = pick(rand, ['H2', 'H2', 'V2', 'H3', 'L3_BR', 'L3_TR']);
      const scraps = [makeScrap(`${k0}_1`, k0, 'opaque'), makeScrap(`${k1}_2`, k1, 'opaque')];
      const a0 = pick(rand, legalAnchors(rows, cols, scraps[0].shape));
      const a1 = pick(rand, legalAnchors(rows, cols, scraps[1].shape));
      const winAnchors = [a0, a1];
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

      const arrowCount = rand() < 0.65 ? 3 : 4;
      const covShuf = shuffle(rand, cov);
      const litShuf = shuffle(rand, lit);
      const nCov = Math.min(covShuf.length, rand() < 0.65 ? arrowCount - 1 : arrowCount);
      const nLit = arrowCount - nCov;
      if (litShuf.length < nLit) continue;
      const arrCells = [...covShuf.slice(0, nCov), ...litShuf.slice(0, nLit)];
      const arrows = arrCells.map(([r, c], i) => ({
        id: String.fromCharCode(65 + i),
        r,
        c,
        dir: pickRibbonDir(r, c, edgeWalls),
        turn: rand() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
      }));
      const draftLevel = {
        id: 'tmp',
        chapter: 3,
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
      const sim = simulateBlink(draftLevel, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
      if (!(sim.events || []).includes('EDGE_WALL_BOUNCE')) continue;
      if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      const targetCount = 2;
      const frozenMoved = sim.finalArrows.filter(
        (fa) => grid[fa.r][fa.c].scrapCount === 0 && !startSet.has(`${fa.r},${fa.c}`)
      );
      if (frozenMoved.length < targetCount) continue;
      stats.excSim++;
      const targets = shuffle(rand, frozenMoved).slice(0, targetCount).map((fa) => [fa.r, fa.c]);

      const cand = { ...draftLevel, targets };
      const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
      if (quick.rawSolutions !== 1) continue;
      stats.excUniq++;

      const ewAudit = auditInternalEdgeWalls(cand);
      if (ewAudit.loadBearingInternalEdgeWalls.length < 1) continue;
      if (ewAudit.redundantInternalEdgeWalls.length > 0) {
        cand.edgeWalls = ewAudit.loadBearingInternalEdgeWalls.map((e) => e.slice());
        const reQuick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
        if (reQuick.rawSolutions !== 1) continue;
        const reEw = auditInternalEdgeWalls(cand);
        if (reEw.redundantInternalEdgeWalls.length > 0 || reEw.loadBearingInternalEdgeWalls.length < 1) continue;
      }

      const audit = solveLevel(cand);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

      const sol = audit.effectiveSolutions[0];
      const fullSim = simulateLevel(cand, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
      if (!checkRibbonNoDeadFlanks(cand, sol, fullSim)) continue;

      cand.requiredEvents = buildRequiredEvents(audit, ['EDGE_WALL_BOUNCE']);
      const { status, warnings } = evaluateAudit(cand, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const fun = evaluateFunMetric(cand, { audit });
      if (!fun.hygienePass || fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
      if ((fun.visualFitTrapCount ?? 0) < 2) continue;
      if (fun.nearMissCount < 8) continue;

      const sig = `exc|${cols}|e${cand.edgeWalls.length}|a${arrowCount}`;
      if (sigs.has(sig)) continue;
      sigs.add(sig);

      const score = fun.nearMissCount + fun.solPriorPercentile * 45 + (fun.visualFitTrapCount || 0) * 2 + cand.edgeWalls.length * 10;
      foundExcess.push({ level: cand, audit, fun, score, sig, kind });
      console.log(
        `  + RIB-EXC hit (2x${cols}, e=${cand.edgeWalls.length}, ${arrowCount}A/${targetCount}T): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} traps=${fun.visualFitTrapCount} prior=${fun.solPriorPercentile.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
      );
    } else {
      const kR = pick(rand, ribShapes);
      const kB = pick(rand, ribShapes);
      const scraps = [makeScrap(`Red_${kR}`, kR, 'red'), makeScrap(`Blue_${kB}`, kB, 'blue')];
      const aR = pick(rand, legalAnchors(rows, cols, scraps[0].shape));
      const aB = pick(rand, legalAnchors(rows, cols, scraps[1].shape));
      const winAnchors = [aR, aB];
      if (hasDeadDumpAtPlacement(rows, cols, scraps, winAnchors)) continue;

      const { grid } = computeVisibilityGrid(rows, cols, scraps, winAnchors);
      const redWake = [];
      const blueWake = [];
      const allCells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          allCells.push([r, c]);
          if (grid[r][c].hasRed) redWake.push([r, c]);
          if (grid[r][c].hasBlue) blueWake.push([r, c]);
        }
      }

      const arrowCount = rand() < 0.5 ? 2 : 3;
      const colors = arrowCount === 2 ? ['red', 'blue'] : ['red', 'blue', 'black'];
      const used = new Set();
      const arrows = [];
      let ok = true;
      for (let i = 0; i < colors.length; i++) {
        const col = colors[i];
        const pool = col === 'red' ? redWake : col === 'blue' ? blueWake : allCells;
        const avail = pool.filter(([r, c]) => !used.has(`${r},${c}`));
        if (avail.length === 0) {
          ok = false;
          break;
        }
        const [r, c] = pick(rand, avail);
        used.add(`${r},${c}`);
        arrows.push({
          id: `${col[0].toUpperCase()}${i + 1}`,
          r,
          c,
          dir: pickRibbonDir(r, c, edgeWalls),
          turn: rand() < 0.6 ? 'CW' : 'CCW',
          color: col,
        });
      }
      if (!ok) continue;

      const draftLevel = {
        id: 'tmp',
        chapter: 4,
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
      const sim = simulateBlink(draftLevel, arrows, winAnchors, { recordFrames: true, recordEventLog: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) continue;
      if (!(sim.events || []).includes('EDGE_WALL_BOUNCE')) continue;
      if (!quickConnectedCheck(arrows, sim.eventLog)) continue;

      const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
      const finalFrozen = sim.finalArrows.filter(
        (fa) => !isArrowHidden(grid[fa.r][fa.c], fa.color, 'dark') && !startSet.has(`${fa.r},${fa.c}`)
      );
      if (finalFrozen.length < 2) continue;
      if (!finalFrozen.some((fa) => { const g = singleGelColor(grid[fa.r][fa.c]); return g !== null && g !== fa.color; })) continue;
      stats.optSim++;

      const targets = finalFrozen.map((fa) => [fa.r, fa.c]);
      const cand = { ...draftLevel, targets };
      const quick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
      if (quick.rawSolutions !== 1) continue;
      stats.optUniq++;

      const monoCand = { ...cand, scraps: cand.scraps.map((s) => ({ ...s, kind: 'opaque' })) };
      if (runSearch(monoCand, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) continue;

      const ewAudit = auditInternalEdgeWalls(cand);
      if (ewAudit.loadBearingInternalEdgeWalls.length < 1) continue;
      if (ewAudit.redundantInternalEdgeWalls.length > 0) {
        cand.edgeWalls = ewAudit.loadBearingInternalEdgeWalls.map((e) => e.slice());
        const reQuick = runSearch(cand, { stopOnFirst: false, includeEventLog: false, maxSolutions: 2 });
        if (reQuick.rawSolutions !== 1) continue;
        const reEw = auditInternalEdgeWalls(cand);
        if (reEw.redundantInternalEdgeWalls.length > 0 || reEw.loadBearingInternalEdgeWalls.length < 1) continue;
      }

      const audit = solveLevel(cand);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0 || audit.hasDeadDumpOverlap) continue;

      const sol = audit.effectiveSolutions[0];
      const fullSim = simulateLevel(cand, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
      if (!checkRibbonNoDeadFlanks(cand, sol, fullSim)) continue;

      cand.requiredEvents = buildRequiredEvents(audit, ['EDGE_WALL_BOUNCE']);
      const { status, warnings } = evaluateAudit(cand, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const fun = evaluateFunMetric(cand, { audit });
      if (!fun.hygienePass || fun.hasDecoupledArrow || fun.isVisuallyForced) continue;
      if ((fun.visualFitTrapCount ?? 0) < 2) continue;
      if (fun.nearMissCount < 8) continue;

      const sig = `opt|${cols}|e${cand.edgeWalls.length}|a${arrowCount}`;
      if (sigs.has(sig)) continue;
      sigs.add(sig);

      const score = fun.nearMissCount + fun.solPriorPercentile * 45 + (fun.visualFitTrapCount || 0) * 2 + cand.edgeWalls.length * 10;
      foundOpt.push({ level: cand, audit, fun, score, sig, kind });
      console.log(
        `  + RIB-OPT hit (2x${cols}, e=${cand.edgeWalls.length}, ${arrowCount}A): |S|=${audit.totalPlacements} nm=${audit.nearMissCount} traps=${fun.visualFitTrapCount} prior=${fun.solPriorPercentile.toFixed(2)} t=${audit.minTicks} ev=[${audit.eventsHit.join(',')}]`
      );
    }
  }

  console.log(`  [R-RIB stats] sw=${stats.swSim}/${stats.swUniq} exc=${stats.excSim}/${stats.excUniq} opt=${stats.optSim}/${stats.optUniq}`);
  foundExcess.sort((a, b) => b.score - a.score);
  foundSw.sort((a, b) => b.score - a.score);
  foundOpt.sort((a, b) => b.score - a.score);

  const out = [];
  if (foundExcess[0]) out.push(foundExcess[0]);
  if (foundSw[0]) out.push(foundSw[0]);
  if (foundOpt[0]) out.push(foundOpt[0]);
  // If any sub-mode had 0, top up from remaining best distinct hits so we have 3 ribbons
  const extras = [...foundSw.slice(1), ...foundOpt.slice(1), ...foundExcess.slice(1)].sort((a, b) => b.score - a.score);
  for (const e of extras) {
    if (out.length >= 3) break;
    out.push(e);
  }
  return out;
}

function finalizeCandidate(entry, { id, title, chapter, role, slot, intent, expectedTrap }, reservedTitles) {
  const cleanTitle = title.trim();
  if (cleanTitle.length > 12) throw new Error(`Title "${cleanTitle}" exceeds 12 chars`);
  const lower = cleanTitle.toLowerCase();
  if (reservedTitles.has(lower)) throw new Error(`Title collision: "${cleanTitle}"`);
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
  const argv = process.argv.slice(2);
  let seed = 20270102;
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--seed' && argv[i + 1]) seed = Number(argv[++i]) >>> 0;
    else if (argv[i] === '--out' && argv[i + 1]) outPath = path.resolve(process.cwd(), argv[++i]);
  }

  const t0 = performance.now();
  const rand = mulberry32(seed);
  const reservedTitles = loadReservedTitles();

  const b1 = mineRCh1Key(rand, 3);
  const b2 = mineRCh1Ex(rand, 3);
  const b3 = mineRCh4Opt(rand, 4);
  const b4 = mineRCh52B(rand, 2, 2);
  const b5 = mineRRib(rand);

  const b1Meta = [
    { id: 'rep-ch1-key-01-peephole', title: 'Peephole' },
    { id: 'rep-ch1-key-02-borehole', title: 'Borehole' },
    { id: 'rep-ch1-key-03-eyepiece', title: 'Eyepiece' },
  ];
  const b2Meta = [
    { id: 'rep-ch1-ex-01-drafting', title: 'Drafting' },
    { id: 'rep-ch1-ex-02-inkwell', title: 'Inkwell' },
    { id: 'rep-ch1-ex-03-plumbline', title: 'Plumbline' },
  ];
  const b3Meta = [
    { id: 'rep-ch4-opt-01-redshift', title: 'Redshift' },
    { id: 'rep-ch4-opt-02-cyanotype', title: 'Cyanotype' },
    { id: 'rep-ch4-opt-03-tintype', title: 'Tintype' },
    { id: 'rep-ch4-opt-04-filterbox', title: 'Filterbox' },
  ];
  const b4Meta = [
    { id: 'rep-ch5-2b-01-pendulum', title: 'Pendulum' },
    { id: 'rep-ch5-2b-02-detent', title: 'Detent' },
    { id: 'rep-ch5-2b-03-flywheel', title: 'Flywheel' },
    { id: 'rep-ch5-2b-04-bellows', title: 'Bellows' },
  ];
  const b5Meta = [
    { id: 'rep-rib-01-culvert', title: 'Culvert' },
    { id: 'rep-rib-02-flume', title: 'Flume' },
    { id: 'rep-rib-03-spillway', title: 'Spillway' },
  ];

  const output = [];

  b1.forEach((e, i) => {
    output.push(
      finalizeCandidate(
        e,
        {
          id: b1Meta[i].id,
          title: b1Meta[i].title,
          chapter: 1,
          role: 'exercise',
          slot: 'R-CH1-KEY',
          intent: 'Introduce the P3 keyhole cutout before Ch. 3 Bilateral via a strictly load-bearing center window.',
          expectedTrap: 'Treating P3 like a solid 3x3 slab fails (P3->S3 ablation = 0); covering arrows without aligning the lit keyhole misses the statue/target lock.',
        },
        reservedTitles
      )
    );
  });

  b2.forEach((e, i) => {
    output.push(
      finalizeCandidate(
        e,
        {
          id: b2Meta[i].id,
          title: b2Meta[i].title,
          chapter: 1,
          role: 'exam',
          slot: 'R-CH1-EX',
          intent: 'Chapter 1 monochrome finale combining direct clash and statue-bounce timing with full arrow coupling.',
          expectedTrap: 'Naive non-overlapping cover placements miss the simultaneous clash-and-statue redirection.',
        },
        reservedTitles
      )
    );
  });

  b3.forEach((e, i) => {
    output.push(
      finalizeCandidate(
        e,
        {
          id: b3Meta[i].id,
          title: b3Meta[i].title,
          chapter: 4,
          role: 'exercise',
          slot: 'R-CH4-OPT',
          intent: 'Pure 1-blink Optics puzzle where Red and Blue arrows directly couple while an opposing gel brakes a target.',
          expectedTrap: 'Dodging all targets with gels breaks the single-gel braking stop required to settle the opposing color.',
        },
        reservedTitles
      )
    );
  });

  b4.forEach((e, i) => {
    output.push(
      finalizeCandidate(
        e,
        {
          id: b4Meta[i].id,
          title: b4Meta[i].title,
          chapter: 5,
          role: 'exercise',
          slot: 'R-CH5-2B',
          intent: e.wantOpt
            ? 'Optical Double Blink where Blink 1 stages arrow positions for a Blink 2 causal climax.'
            : 'Monochrome Double Blink where Blink 1 stages the board for a tighter Blink 2 clash/statue payoff.',
          expectedTrap: 'Attempting to solve in a single blink fails (1B = 0); staging the wrong arrow in Blink 1 misses the Blink 2 climax.',
        },
        reservedTitles
      )
    );
  });

  b5.forEach((e, i) => {
    const ch = e.kind === 'optics' ? 4 : 3;
    output.push(
      finalizeCandidate(
        e,
        {
          id: b5Meta[i].id,
          title: b5Meta[i].title,
          chapter: ch,
          role: 'exercise',
          slot: 'R-RIB',
          intent:
            e.kind === 'switcheroo'
              ? 'Gated 2x6 Switcheroo ribbon using load-bearing internal edge walls to defeat naive lane placement.'
              : e.kind === 'optics'
                ? 'Optical ribbon with load-bearing edge walls and opposing-gel covered-target braking.'
                : 'Excess-arrow ribbon with load-bearing internal edge walls defeating naive cover-all-arrows fitting.',
          expectedTrap: 'Naive lane alignment or dodging targets with scraps fails cleanly against the internal edge walls.',
        },
        reservedTitles
      )
    );
  });

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');

  const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(
    `\nWrote ${output.length} replacement candidates (R-CH1-KEY:${b1.length}, R-CH1-EX:${b2.length}, R-CH4-OPT:${b3.length}, R-CH5-2B:${b4.length}, R-RIB:${b5.length}) -> ${path.relative(ROOT_DIR, outPath)} in ${elapsed}s`
  );
}

main();
