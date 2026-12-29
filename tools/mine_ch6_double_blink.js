#!/usr/bin/env node
/**
 * BLINK— Chapter 6 (Crucible) Double Blink CCW & Optics Miner + Finalist Certifier
 *
 * Covers 4 Chapter 6 slots:
 *   - 6.6  ch6-06-ricochet  (Ricochet,  exercise, 6x5/6x6, 1 opaque scrap, dual-blink CCW)
 *   - 6.7  ch6-07-chroma    (Chroma,    exercise, 5x5,     2 compact gels, CCW + Optics)
 *   - 6.8  ch6-08-parallax  (Parallax,  exercise, 5x5,     2 compact gels, Pocket CLASH_PARALLEL + Split-Gel Brake)
 *   - 6.10 ch6-10-totality  (Totality,  exam,     5x5/5x6, 2 gels, Grand Crucible: Dual-Blink CCW + Optics + Clash/Statue)
 *
 * Usage:
 *   node tools/mine_ch6_double_blink.js                      # Certify curated finalists & write src/levels/_r1_ch6_double_blink.json
 *   node tools/mine_ch6_double_blink.js --discover [slot]    # Run procedural discovery (ricochet|chroma|parallax|totality|all)
 *
 * Uses ../src/engine.js, ../src/solver_core.js, and ./gold_metrics.js as single source of truth.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DIRS,
  computeVisibilityGrid,
  isArrowHidden,
  isOpaquePocket,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  getLegalScrapAnchors,
  solveLevel,
} from '../src/solver_core.js';
import {
  SHAPES,
  detectOppositeGelBrakes,
  evaluateGoldCandidate,
  mulberry32,
} from './gold_metrics.js';

// ---------------------------------------------------------------------------
// Helpers: PRNG, Scrap Factories, 36-bit (lo/hi) Mask Arithmetic
// ---------------------------------------------------------------------------
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffle(rng, arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function popcount30(x) {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

function makeOpaqueScrap(shapeKey, idOverride = null) {
  return {
    id: idOverride || shapeKey,
    kind: 'opaque',
    shape: SHAPES[shapeKey].map((p) => [...p]),
  };
}

function makeGelScrap(kind, shapeKey, idOverride = null) {
  const prefix = kind === 'red' ? 'Red' : 'Blue';
  const idMap = {
    S2: `${prefix}2x2`,
    R2x2: `${prefix}2x2`,
    H3: `${prefix}1x3`,
    V3: `${prefix}3x1`,
    L3: `${prefix}L3`,
    L3_TL: `${prefix}L3_TL`,
    L3_TR: `${prefix}L3_TR`,
    L3_BR: `${prefix}L3_BR`,
    T4: `${prefix}T4`,
    T4_D: `${prefix}T4_D`,
    T4_R: `${prefix}T4_R`,
    T4_L: `${prefix}T4_L`,
    Z4_H: `${prefix}Z4_H`,
    S4_H: `${prefix}S4_H`,
    Z4_V: `${prefix}Z4_V`,
    S4_V: `${prefix}S4_V`,
    L4_1: `${prefix}L4_1`,
    L4_2: `${prefix}L4_2`,
    L4_3: `${prefix}L4_3`,
    L4_4: `${prefix}L4_4`,
    Plus: `${prefix}Plus`,
  };
  return {
    id: idOverride || idMap[shapeKey] || `${prefix}${shapeKey}`,
    kind,
    shape: SHAPES[shapeKey].map((p) => [...p]),
  };
}

function arrowsToMaskPair(arrows, cols) {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < arrows.length; i++) {
    const idx = arrows[i].r * cols + arrows[i].c;
    if (idx < 30) lo |= 1 << idx;
    else hi |= 1 << (idx - 30);
  }
  return [lo, hi];
}

function maskPairToTargets(lo, hi, cols, totalCells) {
  const out = [];
  for (let idx = 0; idx < totalCells; idx++) {
    const has = idx < 30 ? (lo & (1 << idx)) !== 0 : (hi & (1 << (idx - 30))) !== 0;
    if (has) out.push([Math.floor(idx / cols), idx % cols]);
  }
  return out;
}

function hashArrows(arrows) {
  let s = '';
  for (let i = 0; i < arrows.length; i++) {
    if (i > 0) s += '|';
    s += `${arrows[i].r},${arrows[i].c},${arrows[i].dir}`;
  }
  return s;
}

// ---------------------------------------------------------------------------
// Precomputed Single-Blink Placement Tables (with 36-bit lo/hi visibility masks)
// ---------------------------------------------------------------------------
const placementCache = new Map();

function getPrecomputedPlacements(rows, cols, scraps) {
  const key = `${rows}x${cols}|${scraps.map((s) => `${s.kind}:${JSON.stringify(s.shape)}`).join('|')}`;
  if (placementCache.has(key)) return placementCache.get(key);

  const dummyLevel = { rows, cols, scraps };
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(dummyLevel, s));
  const sigs = scraps.map((s) => {
    const sorted = [...s.shape].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return `${s.kind || 'opaque'}:${sorted.map(([r, c]) => `${r},${c}`).join(';')}`;
  });

  const placements = [];
  const chosenIdx = new Int32Array(scraps.length);

  function dfs(idx) {
    if (idx === scraps.length) {
      const anchors = scraps.map((_, i) => anchorsPerScrap[i][chosenIdx[i]]);
      const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
      let mbLo = 0, mbHi = 0;
      let mrLo = 0, mrHi = 0;
      let mblLo = 0, mblHi = 0;
      let pktLo = 0, pktHi = 0;
      let roLo = 0, roHi = 0;
      let boLo = 0, boHi = 0;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const idxCell = r * cols + c;
          const cell = grid[r][c];
          const isLow = idxCell < 30;
          const bit = isLow ? 1 << idxCell : 1 << (idxCell - 30);

          if (isArrowHidden(cell, 'black')) {
            if (isLow) mbLo |= bit; else mbHi |= bit;
          }
          if (isArrowHidden(cell, 'red')) {
            if (isLow) mrLo |= bit; else mrHi |= bit;
          }
          if (isArrowHidden(cell, 'blue')) {
            if (isLow) mblLo |= bit; else mblHi |= bit;
          }
          if (isOpaquePocket(cell)) {
            if (isLow) pktLo |= bit; else pktHi |= bit;
          }
          if (!cell.hasOpaque && cell.hasRed && !cell.hasBlue) {
            if (isLow) roLo |= bit; else roHi |= bit;
          }
          if (!cell.hasOpaque && cell.hasBlue && !cell.hasRed) {
            if (isLow) boLo |= bit; else boHi |= bit;
          }
        }
      }
      placements.push({
        anchors,
        mbLo, mbHi,
        mrLo, mrHi,
        mblLo, mblHi,
        pktLo, pktHi,
        roLo, roHi,
        boLo, boHi,
      });
      return;
    }
    const list = anchorsPerScrap[idx];
    const start = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosenIdx[idx - 1] : 0;
    for (let i = start; i < list.length; i++) {
      chosenIdx[idx] = i;
      dfs(idx + 1);
    }
  }
  dfs(0);

  placementCache.set(key, placements);
  return placements;
}

function getWakeBits(arrows, cols, p) {
  let w = 0;
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    const idx = a.r * cols + a.c;
    const isLow = idx < 30;
    const bit = isLow ? 1 << idx : 1 << (idx - 30);
    let hidden = false;
    if (a.color === 'red') hidden = ((isLow ? p.mrLo : p.mrHi) & bit) !== 0;
    else if (a.color === 'blue') hidden = ((isLow ? p.mblLo : p.mblHi) & bit) !== 0;
    else hidden = ((isLow ? p.mbLo : p.mbHi) & bit) !== 0;
    if (hidden) w |= 1 << i;
  }
  return w;
}

function hasCcwTurnInEventLog(eventLog, ccwSet) {
  for (let i = 0; i < eventLog.length; i++) {
    const ev = eventLog[i];
    if (ev.event === 'STATUE_BOUNCE') {
      if (ev.arrows[0] && ccwSet.has(ev.arrows[0])) return true;
    } else if (
      ev.event === 'WALL_BOUNCE' ||
      ev.event === 'CLASH_HEAD_ON' ||
      ev.event === 'CLASH_CONVERGE'
    ) {
      for (let j = 0; j < ev.arrows.length; j++) {
        if (ccwSet.has(ev.arrows[j])) return true;
      }
    }
  }
  return false;
}

function hasOppositeGelBrakeFast(startArrows, finalArrows, cols, p) {
  for (let i = 0; i < finalArrows.length; i++) {
    const fa = finalArrows[i];
    const sa = startArrows[i];
    if (fa.r === sa.r && fa.c === sa.c) continue;
    const idx = fa.r * cols + fa.c;
    const isLow = idx < 30;
    const bit = isLow ? 1 << idx : 1 << (idx - 30);
    if (fa.color === 'red' && ((isLow ? p.boLo : p.boHi) & bit) !== 0) return true;
    if (fa.color === 'blue' && ((isLow ? p.roLo : p.roHi) & bit) !== 0) return true;
  }
  return false;
}

/**
 * Checks whether a single Blink staged CLASH_PARALLEL inside the Red+Blue opaque pocket.
 * Returns { ok, bothInPocket }.
 */
function checkPocketParallelClash(res, cols, p) {
  if (
    !res.events.includes('CLASH_PARALLEL') ||
    !res.events.includes('CLASH_HEAD_ON') ||
    !res.events.includes('OPAQUE_POCKET_WAKE')
  ) {
    return { ok: false, bothInPocket: false };
  }
  let anyInPocket = false;
  let bothInPocket = false;
  for (const ev of res.eventLog || []) {
    if (ev.event !== 'CLASH_PARALLEL' || !ev.cell) continue;
    const [mr, mc] = ev.cell;
    const r1 = Math.floor(mr), c1 = Math.floor(mc);
    const r2 = Math.ceil(mr), c2 = Math.ceil(mc);
    const idx1 = r1 * cols + c1;
    const idx2 = r2 * cols + c2;
    const in1 = idx1 < 30 ? (p.pktLo & (1 << idx1)) !== 0 : (p.pktHi & (1 << (idx1 - 30))) !== 0;
    const in2 = idx2 < 30 ? (p.pktLo & (1 << idx2)) !== 0 : (p.pktHi & (1 << (idx2 - 30))) !== 0;
    if (in1 || in2) anyInPocket = true;
    if (in1 && in2) bothInPocket = true;
  }
  return { ok: anyInPocket, bothInPocket };
}

function getSubsetsOfIndices(indices, k) {
  const out = [];
  const cur = [];
  function rec(start) {
    if (cur.length === k) {
      out.push(cur.slice());
      return;
    }
    for (let i = start; i <= indices.length - (k - cur.length); i++) {
      cur.push(indices[i]);
      rec(i + 1);
      cur.pop();
    }
  }
  rec(0);
  return out;
}

// ---------------------------------------------------------------------------
// Fast Exact 4-Stage Double-Blink Harvester
// ---------------------------------------------------------------------------
const CLASH_STATUE_SET = new Set([
  'CLASH_HEAD_ON',
  'CLASH_PARALLEL',
  'CLASH_CONVERGE',
  'STATUE_BOUNCE',
  'EARLY_FREEZE_STATUE',
]);

/**
 * 2-stage B1/B2 exact harvester with early pruning.
 * Guarantees exact rawSolutions === 1, fewerBlinkWins === 0, uniqB1 >= minUniqB1,
 * nearMissCount >= minNearMiss, freshNearMissRatio >= minFreshRatio.
 */
function harvestDoubleBlink(
  baseLevel,
  {
    targetCounts,
    minUniqB1 = 6,
    minNearMiss = 12,
    minFreshRatio = 0.75,
    minB1ExactWake = 1,
    requireNoInitTargets = true,
    filterB1,
    filterPair,
  }
) {
  const { rows, cols, arrows, scraps } = baseLevel;
  const totalCells = rows * cols;
  const placements = getPrecomputedPlacements(rows, cols, scraps);
  const [initLo, initHi] = arrowsToMaskPair(arrows, cols);

  // Stage 1: All Blink 1 outcomes + wakeCounts for b1ExactWake
  const wakeCounts = new Map();
  const b1WinMasksLo = [];
  const b1WinMasksHi = [];
  const b1Frontier = new Map();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const wBits = getWakeBits(arrows, cols, p);
    wakeCounts.set(wBits, (wakeCounts.get(wBits) || 0) + 1);
    if (wBits === 0) continue;

    const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks === 0) continue;

    const [mLo, mHi] = arrowsToMaskPair(res.finalArrows, cols);
    b1WinMasksLo.push(mLo);
    b1WinMasksHi.push(mHi);

    const h = hashArrows(res.finalArrows);
    let bucket = b1Frontier.get(h);
    if (!bucket) {
      bucket = {
        arrows: res.finalArrows,
        mLo,
        mHi,
        count: 0,
        sampleRes: res,
        sampleP: p,
        sampleWakeBits: wBits,
      };
      b1Frontier.set(h, bucket);
    }
    bucket.count++;
  }

  if (b1Frontier.size < minUniqB1) return [];

  // Separate qualifying B1 buckets (must have count === 1 for rawSolutions === 1)
  const qualifyingB1 = [];
  const otherB1 = [];
  for (const b1 of b1Frontier.values()) {
    const b1ExactWake = wakeCounts.get(b1.sampleWakeBits) || 0;
    b1.b1ExactWake = b1ExactWake;
    if (
      b1.count === 1 &&
      b1ExactWake >= minB1ExactWake &&
      b1.sampleRes.events.length >= 1 &&
      b1.sampleRes.ticks <= 6 &&
      (!filterB1 || filterB1(b1))
    ) {
      qualifyingB1.push(b1);
    } else {
      otherB1.push(b1);
    }
  }

  if (qualifyingB1.length === 0) return [];

  // Stage 2: Run B2 on qualifying B1 buckets and collect promising target masks
  const qualB2Records = [];
  const candidateTargets = new Map(); // key "tLo:tHi" -> candidate record

  for (let q = 0; q < qualifyingB1.length; q++) {
    const b1 = qualifyingB1[q];
    for (let j = 0; j < placements.length; j++) {
      const p = placements[j];
      if (getWakeBits(b1.arrows, cols, p) === 0) continue;
      const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;

      const [mLo, mHi] = arrowsToMaskPair(res.finalArrows, cols);
      qualB2Records.push({ mLo, mHi, b1 });

      if (res.events.length === 0) continue;
      if (filterPair && !filterPair(b1, res, p)) continue;

      // Extract candidate target subsets from res.finalArrows
      const cellIndices = [];
      for (let aIdx = 0; aIdx < res.finalArrows.length; aIdx++) {
        const a = res.finalArrows[aIdx];
        cellIndices.push(a.r * cols + a.c);
      }

      for (const k of targetCounts) {
        if (k > cellIndices.length) continue;
        const subsets = getSubsetsOfIndices(cellIndices, k);
        for (const sub of subsets) {
          let tLo = 0, tHi = 0;
          for (const idxCell of sub) {
            if (idxCell < 30) tLo |= 1 << idxCell;
            else tHi |= 1 << (idxCell - 30);
          }
          if (requireNoInitTargets && ((tLo & initLo) !== 0 || (tHi & initHi) !== 0)) continue;

          const tKey = `${tLo}:${tHi}`;
          if (candidateTargets.has(tKey)) {
            candidateTargets.get(tKey).invalid = true;
            continue;
          }

          // Check 0 1-blink bypasses against ALL B1 outcomes
          let bypassed = false;
          for (let w = 0; w < b1WinMasksLo.length; w++) {
            if ((b1WinMasksLo[w] & tLo) === tLo && (b1WinMasksHi[w] & tHi) === tHi) {
              bypassed = true;
              break;
            }
          }
          if (bypassed) continue;

          candidateTargets.set(tKey, {
            tLo,
            tHi,
            k,
            b1,
            b2Res: res,
            b2P: p,
            raw: 0,
            nmTotal: 0,
            freshNm: 0,
            invalid: false,
          });
        }
      }
    }
  }

  let active = [];
  for (const cand of candidateTargets.values()) {
    if (!cand.invalid) active.push(cand);
  }
  if (active.length === 0) return [];

  // Score active candidates against qualB2Records first
  for (let rIdx = 0; rIdx < qualB2Records.length; rIdx++) {
    const rec = qualB2Records[rIdx];
    for (let cIdx = active.length - 1; cIdx >= 0; cIdx--) {
      const cand = active[cIdx];
      const iLo = rec.mLo & cand.tLo;
      const iHi = rec.mHi & cand.tHi;
      if (iLo === cand.tLo && iHi === cand.tHi) {
        cand.raw += rec.b1.count;
        if (cand.raw > 1) {
          active.splice(cIdx, 1);
        }
      } else if (popcount30(iLo) + popcount30(iHi) === cand.k - 1) {
        cand.nmTotal += rec.b1.count;
        const b1Filled = popcount30(rec.b1.mLo & cand.tLo) + popcount30(rec.b1.mHi & cand.tHi);
        if (b1Filled < cand.k - 1) cand.freshNm += rec.b1.count;
      }
    }
    if (active.length === 0) return [];
  }

  // Stage 3: Check remaining (otherB1) buckets to prove global raw === 1 & exact near-miss metrics
  for (let oIdx = 0; oIdx < otherB1.length; oIdx++) {
    const b1 = otherB1[oIdx];
    for (let j = 0; j < placements.length; j++) {
      const p = placements[j];
      if (getWakeBits(b1.arrows, cols, p) === 0) continue;
      const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;

      const [mLo, mHi] = arrowsToMaskPair(res.finalArrows, cols);
      for (let cIdx = active.length - 1; cIdx >= 0; cIdx--) {
        const cand = active[cIdx];
        const iLo = mLo & cand.tLo;
        const iHi = mHi & cand.tHi;
        if (iLo === cand.tLo && iHi === cand.tHi) {
          cand.raw += b1.count;
          if (cand.raw > 1) {
            active.splice(cIdx, 1);
          }
        } else if (popcount30(iLo) + popcount30(iHi) === cand.k - 1) {
          cand.nmTotal += b1.count;
          const b1Filled = popcount30(b1.mLo & cand.tLo) + popcount30(b1.mHi & cand.tHi);
          if (b1Filled < cand.k - 1) cand.freshNm += b1.count;
        }
      }
      if (active.length === 0) return [];
    }
  }

  // Collect exact survivors passing near-miss & fresh ratio gates
  const hits = [];
  for (const cand of active) {
    if (cand.raw !== 1) continue;
    if (cand.nmTotal < minNearMiss) continue;
    const freshRatio = cand.nmTotal > 0 ? cand.freshNm / cand.nmTotal : 0;
    if (freshRatio < minFreshRatio) continue;

    hits.push({
      targets: maskPairToTargets(cand.tLo, cand.tHi, cols, totalCells),
      uniqB1: b1Frontier.size,
      b1ExactWake: cand.b1.b1ExactWake,
      nmTotal: cand.nmTotal,
      freshNm: cand.freshNm,
      freshRatio,
      b1: cand.b1,
      b2Res: cand.b2Res,
      b2P: cand.b2P,
    });
  }

  return hits;
}

// ---------------------------------------------------------------------------
// Utility: Check All Arrows Participate & Build Clean requiredEvents
// ---------------------------------------------------------------------------
function checkAllArrowsParticipate(level, sol) {
  const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const activeIds = new Set();
  for (const br of sim.blinkResults || []) {
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action === 'MOVE' || act.action === 'TURN') activeIds.add(act.id);
      }
    }
    for (const ev of br.eventLog || []) {
      for (const aid of ev.arrows || []) activeIds.add(aid);
    }
  }
  return level.arrows.every((a) => activeIds.has(a.id));
}

function deriveRequiredEvents(eventsHit) {
  const order = [
    'OPAQUE_POCKET_WAKE',
    'SINGLE_GEL_BRAKE_BLACK',
    'SHARED_GEL_STATUE',
    'CLASH_PARALLEL',
    'CLASH_HEAD_ON',
    'CLASH_CONVERGE',
    'STATUE_BOUNCE',
    'EARLY_FREEZE_STATUE',
    'WALL_BOUNCE',
    'OVERLAP_REQUIRED',
    'MULTI_BLINK_REQUIRED',
  ];
  return order.filter((ev) => eventsHit.includes(ev));
}

// ---------------------------------------------------------------------------
// Strict Gold Gate Verifier for Each Slot
// ---------------------------------------------------------------------------
function verifySlotGold(slot, level, gold = null) {
  const g = gold || evaluateGoldCandidate(level);
  const fails = [];

  if (g.rawSolutions !== 1 || g.uniqueEffectiveSolutions !== 1) fails.push(`sols=${g.rawSolutions}/${g.uniqueEffectiveSolutions}`);
  if (g.status !== 'PASS') fails.push(`status=${g.status}`);
  if (g.warnings.length > 0) fails.push(`warnings=${g.warnings.join(';')}`);
  if (g.redundantPieces.length > 0) fails.push(`redundant=${g.redundantPieces.join(',')}`);
  if (!g.eventsHit.includes('MULTI_BLINK_REQUIRED')) fails.push('no MULTI_BLINK_REQUIRED');
  if (g.legalSpace > 65000) fails.push(`legalSpace=${g.legalSpace}`);
  if (g.solveMs >= 200) fails.push(`solveMs=${g.solveMs}`);

  const db = g.doubleBlinkMetrics;
  if (!db) {
    fails.push('missing doubleBlinkMetrics');
    return { pass: false, fails, gold: g };
  }
  if (db.singleBlinkPlacements > 255) fails.push(`singleP=${db.singleBlinkPlacements}`);
  if (db.uniqB1 < 6) fails.push(`uniqB1=${db.uniqB1}`);
  if (g.nearMissCount < 12) fails.push(`nm=${g.nearMissCount}`);
  if (db.freshNearMissRatio < 0.75) fails.push(`fresh=${db.freshNearMissRatio.toFixed(2)}`);
  if (db.b1Events.length < 1) fails.push('b1Events=0');
  if (db.b2Events.length < 1) fails.push('b2Events=0');
  if (g.decorativeWalls.length > 0) fails.push(`decWalls=${g.decorativeWalls.length}`);
  if (g.silentChainBlocks.length > 0) fails.push(`chainBlocks=${g.silentChainBlocks.length}`);

  const sol = g.audit.effectiveSolutions[0];
  if (!sol || !checkAllArrowsParticipate(level, sol)) fails.push('deadArrow');

  if (slot === 'ch6-06-ricochet') {
    if (!(level.rows === 6 && (level.cols === 5 || level.cols === 6))) fails.push('badDims');
    if (level.scraps.length !== 1 || level.scraps[0].kind !== 'opaque') fails.push('badScrap');
    if (level.arrows.length < 3 || level.arrows.length > 4) fails.push('badArrows');
    if (g.minTicks < 5 || g.maxTicks > 8) fails.push(`ticks=${g.minTicks}`);
    if (g.couplingDepth < 3) fails.push(`depth=${g.couplingDepth}`);
    if (!g.ccwAblation || !g.ccwAblation.dualBlinkCCW) fails.push('notDualBlinkCCW');
    else if (g.ccwAblation.ccwTurnsPerBlink[0] < 1 || g.ccwAblation.ccwTurnsPerBlink[1] < 1) {
      fails.push(`ccwTurns=${g.ccwAblation.ccwTurnsPerBlink}`);
    }
    const b1CS = db.b1Events.some((e) => CLASH_STATUE_SET.has(e));
    const b2CS = db.b2Events.some((e) => CLASH_STATUE_SET.has(e));
    if (!b1CS || !b2CS) fails.push(`b1/b2ClashStatue=${b1CS}/${b2CS}`);
  } else if (slot === 'ch6-07-chroma') {
    if (!(level.rows === 5 && level.cols === 5)) fails.push('badDims');
    if (level.scraps.length !== 2 || level.scraps.some((s) => s.shape.length > 4)) fails.push('badScraps');
    if (g.legalSpace > 57600 || db.singleBlinkPlacements > 240) fails.push(`space=${g.legalSpace}`);
    if (g.minTicks < 5 || g.maxTicks > 8) fails.push(`ticks=${g.minTicks}`);
    if (g.couplingDepth < 4) fails.push(`depth=${g.couplingDepth}`);
    if (!g.ccwAblation || !g.ccwAblation.strictCCW) fails.push('notStrictCCW');
    if (!g.eventsHit.includes('OPAQUE_POCKET_WAKE')) fails.push('noOPAQUE_POCKET_WAKE');
    if (!g.eventsHit.includes('SINGLE_GEL_BRAKE_BLACK')) fails.push('noSINGLE_GEL_BRAKE_BLACK');
    if (!g.eventsHit.includes('OVERLAP_REQUIRED')) fails.push('noOVERLAP_REQUIRED');
    if (g.opticalRulesFired.length < 2) fails.push(`optRules=${g.opticalRulesFired.length}`);
  } else if (slot === 'ch6-08-parallax') {
    if (!(level.rows === 5 && level.cols === 5)) fails.push('badDims');
    if (level.scraps.length !== 2 || level.scraps.some((s) => s.shape.length > 4)) fails.push('badScraps');
    if (g.legalSpace > 60000) fails.push(`space=${g.legalSpace}`);
    if (g.minTicks < 5 || g.maxTicks > 8) fails.push(`ticks=${g.minTicks}`);
    if (g.couplingDepth < 5) fails.push(`depth=${g.couplingDepth}`);
    if (!g.ccwAblation || !g.ccwAblation.strictCCW) fails.push('notStrictCCW');
    if (!g.eventsHit.includes('OVERLAP_REQUIRED')) fails.push('noOVERLAP_REQUIRED');
    if (g.opticalRulesFired.length < 2) fails.push(`optRules=${g.opticalRulesFired.length}`);

    // Verify one blink has pocket CLASH_PARALLEL and the other has split-gel braking
    const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
    const b1Res = sim.blinkResults[0];
    const b2Res = sim.blinkResults[1];
    const b1Opp = detectOppositeGelBrakes(level, { blinkResults: [b1Res] }, [sol.blinkPlacements[0]]).length > 0;
    const b2Opp = detectOppositeGelBrakes(level, { blinkResults: [b2Res] }, [sol.blinkPlacements[1]]).length > 0;

    const { grid: g1 } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
    const { grid: g2 } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[1]);

    const blinkHasPocketPar = (br, grid) => {
      if (
        !br.events.includes('CLASH_PARALLEL') ||
        !br.events.includes('CLASH_HEAD_ON') ||
        !br.events.includes('OPAQUE_POCKET_WAKE')
      ) {
        return { ok: false, both: false };
      }
      let any = false, both = false;
      for (const ev of br.eventLog || []) {
        if (ev.event !== 'CLASH_PARALLEL' || !ev.cell) continue;
        const [mr, mc] = ev.cell;
        const in1 = isOpaquePocket(grid[Math.floor(mr)][Math.floor(mc)]);
        const in2 = isOpaquePocket(grid[Math.ceil(mr)][Math.ceil(mc)]);
        if (in1 || in2) any = true;
        if (in1 && in2) both = true;
      }
      return { ok: any, both };
    };
    const b1Par = blinkHasPocketPar(b1Res, g1);
    const b2Par = blinkHasPocketPar(b2Res, g2);
    const b1Split = b1Opp || (b1Res.events.includes('SINGLE_GEL_BRAKE_BLACK') && b1Res.events.includes('SHARED_GEL_STATUE'));
    const b2Split = b2Opp || (b2Res.events.includes('SINGLE_GEL_BRAKE_BLACK') && b2Res.events.includes('SHARED_GEL_STATUE'));

    if (!((b1Par.ok && b2Split) || (b2Par.ok && b1Split))) {
      fails.push('missingPocketPar+SplitBrake');
    }
    g._parallaxMeta = { b1Par, b2Par, b1Split, b2Split, b1Opp, b2Opp };
  } else if (slot === 'ch6-10-totality') {
    if (!(level.rows === 5 && (level.cols === 5 || level.cols === 6))) fails.push('badDims');
    if (level.scraps.length !== 2) fails.push('badScraps');
    if (g.minTicks < 6 || g.maxTicks > 8) fails.push(`ticks=${g.minTicks}`);
    if (g.couplingDepth < 6) fails.push(`depth=${g.couplingDepth}`);
    if (!g.ccwAblation || !g.ccwAblation.dualBlinkCCW) fails.push('notDualBlinkCCW');
    else if (g.ccwAblation.ccwTurnsPerBlink[0] < 1 || g.ccwAblation.ccwTurnsPerBlink[1] < 1) {
      fails.push(`ccwTurns=${g.ccwAblation.ccwTurnsPerBlink}`);
    }
    if (g.opticalRulesFired.length < 2) fails.push(`optRules=${g.opticalRulesFired.length}`);
    if (!g.eventsHit.includes('OPAQUE_POCKET_WAKE')) fails.push('noOPAQUE_POCKET_WAKE');
    if (!g.eventsHit.includes('OVERLAP_REQUIRED')) fails.push('noOVERLAP_REQUIRED');
    const hasClash = g.eventsHit.includes('CLASH_PARALLEL') || g.eventsHit.includes('CLASH_CONVERGE');
    const hasStatue = g.eventsHit.includes('STATUE_BOUNCE') || g.eventsHit.includes('EARLY_FREEZE_STATUE');
    if (!hasClash || !hasStatue) fails.push(`clash/statue=${hasClash}/${hasStatue}`);
    if (db.b1ExactWake < 4) fails.push(`b1ExactWake=${db.b1ExactWake}`);
  }

  return { pass: fails.length === 0, fails, gold: g };
}

// ---------------------------------------------------------------------------
// Random Cell Placement Helpers (including Clash-Seeded Layouts)
// ---------------------------------------------------------------------------
function allCells(rows, cols) {
  const out = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) out.push([r, c]);
  }
  return out;
}

function interiorBiasCells(rng, rows, cols, count) {
  const cells = allCells(rows, cols);
  // 50% pure uniform, 50% weighted away from outer border
  if (rng() < 0.5) return shuffle(rng, cells).slice(0, count);
  const scored = cells.map(([r, c]) => {
    const border = r === 0 || r === rows - 1 || c === 0 || c === cols - 1;
    return { cell: [r, c], w: (border ? 0.35 : 1.0) * rng() };
  });
  scored.sort((a, b) => b.w - a.w);
  return scored.slice(0, count).map((x) => x.cell);
}

/**
 * Generate a pair of cells aligned for a head-on clash (same row/col, distance 1 or 3, facing each other)
 * OR a converging clash (same diagonal / L-offset).
 */
function sampleAlignedClashPair(rng, rows, cols, kind = 'head_on') {
  if (kind === 'head_on') {
    const horiz = rng() < 0.5;
    const dist = rng() < 0.65 ? 1 : 3;
    if (horiz) {
      const r = Math.floor(rng() * rows);
      const maxC = cols - 1 - dist;
      if (maxC < 0) return null;
      const c1 = Math.floor(rng() * (maxC + 1));
      const c2 = c1 + dist;
      return [
        { r, c: c1, dir: 'R' },
        { r, c: c2, dir: 'L' },
      ];
    } else {
      const c = Math.floor(rng() * cols);
      const maxR = rows - 1 - dist;
      if (maxR < 0) return null;
      const r1 = Math.floor(rng() * (maxR + 1));
      const r2 = r1 + dist;
      return [
        { r: r1, c, dir: 'D' },
        { r: r2, c, dir: 'U' },
      ];
    }
  } else {
    // Converging clash: two arrows targeting the same interior cell [mr, mc] from step distance 1 or 2
    const mr = 1 + Math.floor(rng() * (rows - 2));
    const mc = 1 + Math.floor(rng() * (cols - 2));
    const dist = rng() < 0.7 ? 1 : 2;
    const dirs = shuffle(rng, ['U', 'R', 'D', 'L']);
    const vec = { U: [-1, 0], R: [0, 1], D: [1, 0], L: [0, -1] };
    const chosen = [];
    for (const d of dirs) {
      const [dr, dc] = vec[d];
      const sr = mr - dr * dist;
      const sc = mc - dc * dist;
      if (sr >= 0 && sr < rows && sc >= 0 && sc < cols) {
        chosen.push({ r: sr, c: sc, dir: d });
        if (chosen.length === 2) return chosen;
      }
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// Slot Discovery Engines
// ---------------------------------------------------------------------------
function discoverRicochet(seed = 6601, trials = 8000, maxKeep = 20) {
  const rng = mulberry32(seed);
  const shapes = ['L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_R', 'T4_L', 'S2'];
  const dims = [
    [6, 5],
    [6, 5],
    [6, 6],
  ];
  const found = [];
  const seenBoard = new Set();
  const t0 = performance.now();

  for (let tr = 0; tr < trials && found.length < maxKeep; tr++) {
    const [rows, cols] = pick(rng, dims);
    const shapeKey = pick(rng, shapes);
    const scraps = [makeOpaqueScrap(shapeKey)];
    const nArrows = rng() < 0.75 ? 4 : 3;
    const nWalls = rng() < 0.55 ? 0 : rng() < 0.85 ? 1 : 2;
    const targetCounts = nArrows === 4 ? [3, 2] : [2];

    const arrows = [];
    const used = new Set();

    // 45% clash-seeded pair, 55% pure interior-biased
    if (rng() < 0.45) {
      const pair = sampleAlignedClashPair(rng, rows, cols, rng() < 0.6 ? 'head_on' : 'converge');
      if (pair) {
        arrows.push({ id: 'A', ...pair[0], turn: 'CCW', color: 'black' });
        arrows.push({ id: 'B', ...pair[1], turn: rng() < 0.7 ? 'CW' : 'CCW', color: 'black' });
        used.add(`${pair[0].r},${pair[0].c}`);
        used.add(`${pair[1].r},${pair[1].c}`);
      }
    }

    const extraCells = interiorBiasCells(rng, rows, cols, nArrows + nWalls + 4);
    const ids = ['A', 'B', 'C', 'D'];
    for (const [r, c] of extraCells) {
      if (arrows.length >= nArrows) break;
      const k = `${r},${c}`;
      if (used.has(k)) continue;
      used.add(k);
      const id = ids[arrows.length];
      const turn = arrows.length === 0 ? 'CCW' : rng() < 0.45 ? 'CCW' : 'CW';
      arrows.push({ id, r, c, dir: pick(rng, DIRS), turn, color: 'black' });
    }
    if (!arrows.some((a) => a.turn === 'CCW')) arrows[0].turn = 'CCW';

    const walls = [];
    for (const [r, c] of extraCells) {
      if (walls.length >= nWalls) break;
      const k = `${r},${c}`;
      if (used.has(k)) continue;
      used.add(k);
      walls.push([r, c]);
    }

    const ccwSet = new Set(arrows.filter((a) => a.turn === 'CCW').map((a) => a.id));
    const baseLevel = {
      id: `ch6-ricochet-cand-${tr}`,
      chapter: 6,
      title: 'Ricochet',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const hits = harvestDoubleBlink(baseLevel, {
      targetCounts,
      minUniqB1: 6,
      minNearMiss: 12,
      minFreshRatio: 0.75,
      filterB1: (b1) =>
        b1.sampleRes.events.some((e) => CLASH_STATUE_SET.has(e)) &&
        hasCcwTurnInEventLog(b1.sampleRes.eventLog, ccwSet),
      filterPair: (b1, b2Res) => {
        const tot = b1.sampleRes.ticks + b2Res.ticks;
        if (tot < 5 || tot > 8) return false;
        if (!b2Res.events.some((e) => CLASH_STATUE_SET.has(e))) return false;
        if (!hasCcwTurnInEventLog(b2Res.eventLog, ccwSet)) return false;
        const ev = new Set([...b1.sampleRes.events, ...b2Res.events]);
        return ev.size >= 2; // + MULTI_BLINK_REQUIRED >= 3
      },
    });

    for (const h of hits) {
      const level = { ...baseLevel, targets: h.targets };
      const preGold = evaluateGoldCandidate(level);
      if (preGold.rawSolutions !== 1) continue;
      level.requiredEvents = deriveRequiredEvents(preGold.eventsHit);
      const check = verifySlotGold('ch6-06-ricochet', level, evaluateGoldCandidate(level));
      if (check.pass) {
        const sig = `${rows}x${cols}|${shapeKey}|${check.gold.traceText}`;
        if (seenBoard.has(sig)) continue;
        seenBoard.add(sig);
        found.push({ level, gold: check.gold, trial: tr });
        break;
      }
    }
  }

  found.sort((a, b) => {
    const sa =
      a.gold.couplingDepth * 25 +
      a.gold.doubleBlinkMetrics.freshNearMissRatio * 20 +
      (a.gold.eventsHit.includes('CLASH_PARALLEL') ? 15 : 0) +
      (a.gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      (a.level.walls.length === 0 ? 10 : 0) +
      Math.min(a.gold.nearMissCount, 50) * 0.3 +
      a.gold.doubleBlinkMetrics.uniqB1 * 0.5;
    const sb =
      b.gold.couplingDepth * 25 +
      b.gold.doubleBlinkMetrics.freshNearMissRatio * 20 +
      (b.gold.eventsHit.includes('CLASH_PARALLEL') ? 15 : 0) +
      (b.gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      (b.level.walls.length === 0 ? 10 : 0) +
      Math.min(b.gold.nearMissCount, 50) * 0.3 +
      b.gold.doubleBlinkMetrics.uniqB1 * 0.5;
    return sb - sa;
  });

  console.log(
    `[ricochet] ${trials} trials in ${((performance.now() - t0) / 1000).toFixed(1)}s -> ${found.length} Gold hits`
  );
  return found;
}

function discoverChroma(seed = 6701, trials = 5000, maxKeep = 20) {
  const rng = mulberry32(seed);
  const gelPairs = [
    ['T4', 'T4_R'],
    ['T4', 'T4_D'],
    ['T4_D', 'T4_L'],
    ['Z4_H', 'T4'],
    ['S4_V', 'T4_D'],
    ['T4', 'H3'],
    ['V3', 'T4_D'],
    ['T4', 'L3'],
    ['T4_R', 'S2'],
    ['Z4_H', 'L3_TR'],
    ['H3', 'V3'],
    ['H3', 'L3_BR'],
  ];
  const found = [];
  const seenBoard = new Set();
  const t0 = performance.now();

  for (let tr = 0; tr < trials && found.length < maxKeep; tr++) {
    const rows = 5, cols = 5;
    const [redShape, blueShape] = pick(rng, gelPairs);
    const scraps = [makeGelScrap('red', redShape), makeGelScrap('blue', blueShape)];
    const nArrows = rng() < 0.65 ? 3 : 4;
    const nWalls = rng() < 0.55 ? 0 : 1;
    const targetCounts = nArrows === 3 ? [3, 2] : [3];

    const cells = interiorBiasCells(rng, rows, cols, nArrows + nWalls);
    const colors =
      nArrows === 3
        ? ['black', 'red', 'blue']
        : ['black', 'red', 'blue', pick(rng, ['black', 'red', 'blue'])];
    const idPrefix = { black: 'K', red: 'R', blue: 'B' };
    const counts = { black: 0, red: 0, blue: 0 };

    const arrows = colors.map((col, idx) => {
      counts[col]++;
      const [r, c] = cells[idx];
      return {
        id: `${idPrefix[col]}${counts[col]}`,
        r,
        c,
        dir: pick(rng, DIRS),
        turn: idx === 0 ? 'CCW' : rng() < 0.4 ? 'CCW' : 'CW',
        color: col,
      };
    });
    const walls = cells.slice(nArrows, nArrows + nWalls);
    const ccwSet = new Set(arrows.filter((a) => a.turn === 'CCW').map((a) => a.id));

    const baseLevel = {
      id: `ch6-chroma-cand-${tr}`,
      chapter: 6,
      title: 'Chroma',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const hits = harvestDoubleBlink(baseLevel, {
      targetCounts,
      minUniqB1: 6,
      minNearMiss: 12,
      minFreshRatio: 0.75,
      minB1ExactWake: 2,
      filterB1: (b1) => b1.sampleRes.ticks >= 1 && b1.sampleRes.ticks <= 5,
      filterPair: (b1, b2Res) => {
        const tot = b1.sampleRes.ticks + b2Res.ticks;
        if (tot < 5 || tot > 8) return false;
        const ev = new Set([...b1.sampleRes.events, ...b2Res.events]);
        if (!ev.has('OPAQUE_POCKET_WAKE') || !ev.has('SINGLE_GEL_BRAKE_BLACK')) return false;
        if (ev.size < 2) return false;
        return (
          hasCcwTurnInEventLog(b1.sampleRes.eventLog, ccwSet) ||
          hasCcwTurnInEventLog(b2Res.eventLog, ccwSet)
        );
      },
    });

    for (const h of hits) {
      const level = { ...baseLevel, targets: h.targets };
      const preGold = evaluateGoldCandidate(level);
      if (preGold.rawSolutions !== 1) continue;
      level.requiredEvents = deriveRequiredEvents(preGold.eventsHit);
      const check = verifySlotGold('ch6-07-chroma', level, evaluateGoldCandidate(level));
      if (check.pass) {
        const sig = `${redShape}+${blueShape}|${check.gold.traceText}`;
        if (seenBoard.has(sig)) continue;
        seenBoard.add(sig);
        found.push({ level, gold: check.gold, trial: tr });
        break;
      }
    }
  }

  found.sort((a, b) => {
    const score = (x) =>
      x.gold.couplingDepth * 25 +
      (x.gold.ccwAblation?.dualBlinkCCW ? 35 : 0) +
      x.gold.opticalRulesFired.length * 18 +
      x.gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
      (x.level.walls.length === 0 ? 10 : 0) +
      Math.min(x.gold.doubleBlinkMetrics.b1ExactWake, 12) * 1.5;
    return score(b) - score(a);
  });

  console.log(
    `[chroma] ${trials} trials in ${((performance.now() - t0) / 1000).toFixed(1)}s -> ${found.length} Gold hits`
  );
  return found;
}

function discoverParallax(seed = 6801, trials = 8000, maxKeep = 20) {
  const rng = mulberry32(seed);
  // All <= 4 cells, P <= 240 (|S| <= 57,600 <= 60,000), great 2+ cell Red+Blue overlap pockets!
  const gelPairs = [
    ['T4', 'T4_D'],
    ['T4', 'T4_R'],
    ['T4_R', 'T4_L'],
    ['Z4_H', 'T4'],
    ['S4_H', 'T4_D'],
    ['T4', 'S2'],
    ['T4_R', 'S2'],
    ['T4', 'L3'],
    ['T4_D', 'L3_TR'],
    ['T4', 'H3'],
    ['T4_R', 'V3'],
    ['Z4_H', 'S2'],
    ['S4_V', 'S2'],
    ['H3', 'S2'],
    ['V3', 'S2'],
    ['L4_1', 'T4'],
  ];
  const found = [];
  const seenBoard = new Set();
  const t0 = performance.now();

  for (let tr = 0; tr < trials && found.length < maxKeep; tr++) {
    const rows = 5, cols = 5;
    const [redShape, blueShape] = pick(rng, gelPairs);
    const scraps = [makeGelScrap('red', redShape), makeGelScrap('blue', blueShape)];
    const nArrows = rng() < 0.7 ? 3 : 4;
    const nWalls = rng() < 0.6 ? 0 : 1;
    const targetCounts = nArrows === 3 ? [3, 2] : [3];

    const arrows = [];
    const used = new Set();
    const idPrefix = { black: 'K', red: 'R', blue: 'B' };
    const counts = { black: 0, red: 0, blue: 0 };
    const pushArrow = (r, c, dir, turn, color) => {
      counts[color]++;
      arrows.push({ id: `${idPrefix[color]}${counts[color]}`, r, c, dir, turn, color });
      used.add(`${r},${c}`);
    };

    // 70% geometrically seeded for head-on parallel clash (distance 1 or 3), 30% pure random
    if (rng() < 0.7) {
      const pair = sampleAlignedClashPair(rng, rows, cols, 'head_on');
      if (pair) {
        const pairColors = pick(rng, [
          ['red', 'blue'],
          ['red', 'blue'],
          ['black', 'red'],
          ['black', 'blue'],
          ['black', 'black'],
        ]);
        const flipTurn = rng() < 0.5;
        pushArrow(pair[0].r, pair[0].c, pair[0].dir, flipTurn ? 'CCW' : 'CW', pairColors[0]);
        pushArrow(pair[1].r, pair[1].c, pair[1].dir, flipTurn ? 'CW' : 'CCW', pairColors[1]);
      }
    }

    const extraCells = interiorBiasCells(rng, rows, cols, nArrows + nWalls + 4);
    const wantColors = ['black', 'red', 'blue'];
    for (const [r, c] of extraCells) {
      if (arrows.length >= nArrows) break;
      if (used.has(`${r},${c}`)) continue;
      // Pick missing color first to ensure rich chromatic synergy
      const missing = wantColors.filter((col) => counts[col] === 0);
      const col = missing.length > 0 ? pick(rng, missing) : pick(rng, wantColors);
      const turn = arrows.some((a) => a.turn === 'CCW') ? (rng() < 0.45 ? 'CCW' : 'CW') : 'CCW';
      pushArrow(r, c, pick(rng, DIRS), turn, col);
    }
    if (!arrows.some((a) => a.turn === 'CCW')) arrows[0].turn = 'CCW';
    if (!arrows.some((a) => a.turn === 'CW')) arrows[arrows.length - 1].turn = 'CW';

    const walls = [];
    for (const [r, c] of extraCells) {
      if (walls.length >= nWalls) break;
      if (used.has(`${r},${c}`)) continue;
      used.add(`${r},${c}`);
      walls.push([r, c]);
    }

    const baseLevel = {
      id: `ch6-parallax-cand-${tr}`,
      chapter: 6,
      title: 'Parallax',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const hits = harvestDoubleBlink(baseLevel, {
      targetCounts,
      minUniqB1: 6,
      minNearMiss: 12,
      minFreshRatio: 0.75,
      minB1ExactWake: 2,
      filterB1: (b1) => {
        if (b1.sampleRes.ticks < 1 || b1.sampleRes.ticks > 5) return false;
        const par = checkPocketParallelClash(b1.sampleRes, cols, b1.sampleP);
        const opp = hasOppositeGelBrakeFast(arrows, b1.arrows, cols, b1.sampleP);
        const sgbShared =
          b1.sampleRes.events.includes('SINGLE_GEL_BRAKE_BLACK') &&
          b1.sampleRes.events.includes('SHARED_GEL_STATUE');
        b1._par = par;
        b1._split = opp || sgbShared;
        return par.ok || b1._split;
      },
      filterPair: (b1, b2Res, b2P) => {
        const tot = b1.sampleRes.ticks + b2Res.ticks;
        if (tot < 5 || tot > 8) return false;
        const b2Par = checkPocketParallelClash(b2Res, cols, b2P);
        const b2Opp = hasOppositeGelBrakeFast(b1.arrows, b2Res.finalArrows, cols, b2P);
        const b2Split =
          b2Opp ||
          (b2Res.events.includes('SINGLE_GEL_BRAKE_BLACK') && b2Res.events.includes('SHARED_GEL_STATUE'));
        if (!((b1._par.ok && b2Split) || (b2Par.ok && b1._split))) return false;
        const ev = new Set([...b1.sampleRes.events, ...b2Res.events]);
        return ev.size + 2 >= 5;
      },
    });

    for (const h of hits) {
      const level = { ...baseLevel, targets: h.targets };
      const preGold = evaluateGoldCandidate(level);
      if (preGold.rawSolutions !== 1) continue;
      level.requiredEvents = deriveRequiredEvents(preGold.eventsHit);
      const check = verifySlotGold('ch6-08-parallax', level, evaluateGoldCandidate(level));
      if (check.pass) {
        const sig = `${redShape}+${blueShape}|${check.gold.traceText}`;
        if (seenBoard.has(sig)) continue;
        seenBoard.add(sig);
        found.push({ level, gold: check.gold, trial: tr });
        break;
      }
    }
  }

  found.sort((a, b) => {
    const score = (x) => {
      const pm = x.gold._parallaxMeta || {};
      const bothInPkt = pm.b1Par?.both || pm.b2Par?.both ? 30 : 0;
      return (
        bothInPkt +
        x.gold.couplingDepth * 20 +
        (x.gold.ccwAblation?.dualBlinkCCW ? 35 : 0) +
        x.gold.opticalRulesFired.length * 18 +
        x.gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
        (x.level.walls.length === 0 ? 10 : 0)
      );
    };
    return score(b) - score(a);
  });

  console.log(
    `[parallax] ${trials} trials in ${((performance.now() - t0) / 1000).toFixed(1)}s -> ${found.length} Gold hits`
  );
  return found;
}

function discoverTotality(seed = 6101, trials = 12000, maxKeep = 20) {
  const rng = mulberry32(seed);
  // Fast, high-b1ExactWake scrap combos on 5x5 & 5x6 (|S| <= 65,000)
  const configs = [
    { rows: 5, cols: 5, r: 'Plus', b: 'T4' },      // 108 -> 11.6k
    { rows: 5, cols: 5, r: 'Plus', b: 'T4_R' },    // 108 -> 11.6k
    { rows: 5, cols: 5, r: 'T4', b: 'Plus' },      // 108 -> 11.6k
    { rows: 5, cols: 5, r: 'Plus', b: 'Z4_H' },    // 108 -> 11.6k
    { rows: 5, cols: 5, r: 'Plus', b: 'S2' },      // 144 -> 20.7k
    { rows: 5, cols: 5, r: 'Plus', b: 'L3' },      // 144 -> 20.7k
    { rows: 5, cols: 5, r: 'T4', b: 'T4_R' },      // 144 -> 20.7k
    { rows: 5, cols: 5, r: 'T4', b: 'T4_D' },      // 144 -> 20.7k
    { rows: 5, cols: 5, r: 'T4', b: 'Z4_H' },      // 144 -> 20.7k
    { rows: 5, cols: 5, r: 'T4', b: 'S2' },        // 192 -> 36.8k
    { rows: 5, cols: 5, r: 'T4', b: 'L3' },        // 192 -> 36.8k
    { rows: 5, cols: 6, r: 'Plus', b: 'T4' },      // 192 -> 36.8k
    { rows: 5, cols: 6, r: 'Plus', b: 'T4_R' },    // 180 -> 32.4k
    { rows: 5, cols: 5, r: 'H3', b: 'V3' },        // 225 -> 50.6k
  ];
  const found = [];
  const seenBoard = new Set();
  const t0 = performance.now();

  for (let tr = 0; tr < trials && found.length < maxKeep; tr++) {
    const cfg = pick(rng, configs);
    const { rows, cols } = cfg;
    const scraps = [makeGelScrap('red', cfg.r), makeGelScrap('blue', cfg.b)];
    const nArrows = rng() < 0.45 ? 3 : 4;
    const nWalls = rng() < 0.55 ? 0 : 1;
    const targetCounts = nArrows === 3 ? [3, 2] : [3];

    const arrows = [];
    const used = new Set();
    const idPrefix = { black: 'K', red: 'R', blue: 'B' };
    const counts = { black: 0, red: 0, blue: 0 };
    const pushArrow = (r, c, dir, turn, color) => {
      counts[color]++;
      arrows.push({ id: `${idPrefix[color]}${counts[color]}`, r, c, dir, turn, color });
      used.add(`${r},${c}`);
    };

    // 55% clash-seeded (head-on parallel or converge), 45% interior-biased random
    if (rng() < 0.55) {
      const kind = rng() < 0.55 ? 'head_on' : 'converge';
      const pair = sampleAlignedClashPair(rng, rows, cols, kind);
      if (pair) {
        const pairColors = pick(rng, [
          ['black', 'red'],
          ['black', 'blue'],
          ['red', 'blue'],
        ]);
        pushArrow(pair[0].r, pair[0].c, pair[0].dir, 'CCW', pairColors[0]);
        pushArrow(pair[1].r, pair[1].c, pair[1].dir, kind === 'head_on' ? 'CW' : rng() < 0.5 ? 'CCW' : 'CW', pairColors[1]);
      }
    }

    const extraCells = interiorBiasCells(rng, rows, cols, nArrows + nWalls + 4);
    const wantColors = ['black', 'red', 'blue'];
    for (const [r, c] of extraCells) {
      if (arrows.length >= nArrows) break;
      if (used.has(`${r},${c}`)) continue;
      const missing = wantColors.filter((col) => counts[col] === 0);
      const col = missing.length > 0 ? pick(rng, missing) : pick(rng, wantColors);
      const turn = rng() < 0.5 ? 'CCW' : 'CW';
      pushArrow(r, c, pick(rng, DIRS), turn, col);
    }
    if (!arrows.some((a) => a.turn === 'CCW')) arrows[0].turn = 'CCW';

    const walls = [];
    for (const [r, c] of extraCells) {
      if (walls.length >= nWalls) break;
      if (used.has(`${r},${c}`)) continue;
      used.add(`${r},${c}`);
      walls.push([r, c]);
    }

    const ccwSet = new Set(arrows.filter((a) => a.turn === 'CCW').map((a) => a.id));
    const baseLevel = {
      id: `ch6-totality-cand-${tr}`,
      chapter: 6,
      title: 'Totality',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps,
      requiredEvents: [],
    };

    const hits = harvestDoubleBlink(baseLevel, {
      targetCounts,
      minUniqB1: 6,
      minNearMiss: 12,
      minFreshRatio: 0.75,
      minB1ExactWake: 4,
      filterB1: (b1) =>
        b1.sampleRes.ticks >= 2 &&
        b1.sampleRes.ticks <= 5 &&
        hasCcwTurnInEventLog(b1.sampleRes.eventLog, ccwSet),
      filterPair: (b1, b2Res, b2P) => {
        const tot = b1.sampleRes.ticks + b2Res.ticks;
        if (tot < 6 || tot > 8) return false;
        if (!hasCcwTurnInEventLog(b2Res.eventLog, ccwSet)) return false;

        const ev = new Set([...b1.sampleRes.events, ...b2Res.events]);
        if (!ev.has('OPAQUE_POCKET_WAKE')) return false;
        const hasClash = ev.has('CLASH_PARALLEL') || ev.has('CLASH_CONVERGE');
        const hasStatue = ev.has('STATUE_BOUNCE') || ev.has('EARLY_FREEZE_STATUE');
        if (!hasClash || !hasStatue) return false;

        // Check opticalRulesFired >= 2
        let optCount = 1; // OPAQUE_POCKET_WAKE
        if (ev.has('SINGLE_GEL_BRAKE_BLACK')) optCount++;
        if (ev.has('SHARED_GEL_STATUE')) optCount++;
        if (
          hasOppositeGelBrakeFast(arrows, b1.arrows, cols, b1.sampleP) ||
          hasOppositeGelBrakeFast(b1.arrows, b2Res.finalArrows, cols, b2P)
        ) {
          optCount++;
        }
        if (optCount < 2) return false;

        return ev.size + 2 >= 6;
      },
    });

    for (const h of hits) {
      const level = { ...baseLevel, targets: h.targets };
      const preGold = evaluateGoldCandidate(level);
      if (preGold.rawSolutions !== 1) continue;
      level.requiredEvents = deriveRequiredEvents(preGold.eventsHit);
      const check = verifySlotGold('ch6-10-totality', level, evaluateGoldCandidate(level));
      if (check.pass) {
        const sig = `${rows}x${cols}|${cfg.r}+${cfg.b}|${check.gold.traceText}`;
        if (seenBoard.has(sig)) continue;
        seenBoard.add(sig);
        found.push({ level, gold: check.gold, trial: tr });
        break;
      }
    }
  }

  found.sort((a, b) => {
    const score = (x) =>
      x.gold.couplingDepth * 25 +
      x.gold.opticalRulesFired.length * 25 +
      (x.gold.eventsHit.includes('CLASH_PARALLEL') ? 20 : 0) +
      (x.gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      x.gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
      (x.level.walls.length === 0 ? 12 : 0) +
      Math.min(x.gold.doubleBlinkMetrics.b1ExactWake, 15) * 1.5;
    return score(b) - score(a);
  });

  console.log(
    `[totality] ${trials} trials in ${((performance.now() - t0) / 1000).toFixed(1)}s -> ${found.length} Gold hits`
  );
  return found;
}

function printDiscoverySummary(slotName, items, limit = 8) {
  console.log(`\n==================== TOP ${Math.min(limit, items.length)} FOR ${slotName} ====================`);
  items.slice(0, limit).forEach((item, idx) => {
    const { level, gold } = item;
    const db = gold.doubleBlinkMetrics;
    const ccw = gold.ccwAblation || {};
    console.log(
      `\n#${idx + 1} [${level.rows}x${level.cols}] scraps=${level.scraps.map((s) => s.id).join('+')} walls=${JSON.stringify(level.walls)} arrows=${level.arrows.length} targets=${level.targets.length}`
    );
    console.log(
      `   |S|=${gold.legalSpace} (${db.singleBlinkPlacements}^2) solve=${gold.solveMs}ms ticks=${gold.minTicks} (${db.b1Ticks}+${db.b2Ticks}) depth=${gold.couplingDepth} uniqB1=${db.uniqB1} b1Wake=${db.b1ExactWake} nm=${gold.nearMissCount} fresh=${(db.freshNearMissRatio * 100).toFixed(0)}%`
    );
    console.log(
      `   CCW: strict=${ccw.strictCCW} dual=${ccw.dualBlinkCCW} turns=${JSON.stringify(ccw.ccwTurnsPerBlink)} | optRules=[${gold.opticalRulesFired.join(',')}]`
    );
    console.log(`   B1 evs=[${db.b1Events.join(',')}] | B2 evs=[${db.b2Events.join(',')}]`);
    console.log(`   All evs=[${gold.eventsHit.join(',')}]`);
    console.log(`   Sol: ${gold.placementText}`);
    console.log(`   Trace: ${gold.traceText}`);
    console.log(`   Arrows: ${JSON.stringify(level.arrows)}`);
    console.log(`   Targets: ${JSON.stringify(level.targets)}`);
    console.log(gold.asciiBoard);
  });
}

// ---------------------------------------------------------------------------
// 12 Procedurally Mined & Curated Chapter 6 Gold-Tier Finalists (3 per slot)
// Every board below was discovered by harvestDoubleBlink() in our procedural passes.
// ---------------------------------------------------------------------------
const FINALIST_SPECS = [
  // ===================== SLOT 6.6: ch6-06-ricochet (Ricochet, exercise) =====================
  {
    slot: 'ch6-06-ricochet',
    builderPitch:
      'Pinball double-excess ricochet (6x5, T4_D, 1 load-bearing wall, 4 arrows / 2 targets, depth=6, 7 CCW turns across both Blinks): Blink 1 converge-clashes A and C to stage A below D; Blink 2 triggers simultaneous head-on clash (A+D) + wall bounce (B), bouncing A off wall [2,1] onto [3,2] while B drafts behind D and bounces off early-frozen D onto [0,3].',
    level: {
      id: 'ch6-ricochet-r1a',
      chapter: 6,
      title: 'Ricochet',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [[2, 1]],
      targets: [[0, 3], [3, 2]],
      arrows: [
        { id: 'A', r: 4, c: 2, dir: 'R', turn: 'CCW', color: 'black' },
        { id: 'B', r: 1, c: 1, dir: 'D', turn: 'CCW', color: 'black' },
        { id: 'C', r: 3, c: 3, dir: 'D', turn: 'CCW', color: 'black' },
        { id: 'D', r: 1, c: 2, dir: 'D', turn: 'CCW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('T4_D')],
      intent:
        'Double-excess CCW pinball ricochet: Blink 1 places T4_D@[3,1] to converge-clash A and C into [4,3], turning A CCW up to [2,2] below D; Blink 2 places T4_D@[1,1] so A and D head-on clash while B bounces off wall [2,1], sending A via wall [2,1] onto [3,2] and letting B bounce CCW off early-frozen D@[1,4] onto [0,3].',
      expectedTrap:
        'Waking B and D first without staging A at [2,2] drops D down column 2 with no head-on clash to launch the row-1 slipstream toward [0,3].',
      requiredEvents: [
        'CLASH_CONVERGE',
        'WALL_BOUNCE',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-06-ricochet',
    builderPitch:
      'Wall-free parallel-clash relay (6x5, T4_R, 0 walls, 4 arrows / 3 targets, depth=5, 100% fresh near-misses, dual-essential CCW): Blink 1 stages a CW-vs-CCW parallel clash between A and C while B claims [5,3]; Blink 2 runs A in slipstream behind D, bouncing A CCW off early-frozen D@[3,0] down to [5,1].',
    level: {
      id: 'ch6-ricochet-r1b',
      chapter: 6,
      title: 'Ricochet',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[3, 0], [5, 1], [5, 3]],
      arrows: [
        { id: 'A', r: 3, c: 3, dir: 'U', turn: 'CCW', color: 'black' },
        { id: 'B', r: 4, c: 3, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'C', r: 2, c: 3, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'D', r: 3, c: 1, dir: 'L', turn: 'CCW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('T4_R')],
      intent:
        'Wall-free dual-CCW relay with excess arrow C: Blink 1 places T4_R@[2,3] to drop B onto [5,3] while A (CCW) and C (CW) clash head-on parallel and march left to [3,2] and [2,2]; Blink 2 places T4_R@[2,1] so D freezes early on [3,0] as a statue, bouncing trailing A CCW down column 1 onto [5,1].',
      expectedTrap:
        'Moving D onto [3,0] on Blink 1 leaves no way to stage A into row 3 without waking C into column 1 or letting A overshoot.',
      requiredEvents: [
        'CLASH_HEAD_ON',
        'CLASH_PARALLEL',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-06-ricochet',
    builderPitch:
      'Wall-free L3 slipstream-to-converge (6x5, L3_TL, 0 walls, 4 arrows / 3 targets, depth=4, uniqB1=9, nm=19, 100% fresh near-misses, dual-essential CCW): Blink 1 slipstreams A behind D so A bounces CCW off early-frozen D@[3,3] up to [2,2]; Blink 2 vacates B onto [0,2] at the exact tick A and C converge-clash into vacated [1,2], turning A CCW onto [2,1].',
    level: {
      id: 'ch6-ricochet-r1c',
      chapter: 6,
      title: 'Ricochet',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 2], [2, 1], [3, 3]],
      arrows: [
        { id: 'A', r: 3, c: 1, dir: 'R', turn: 'CCW', color: 'black' },
        { id: 'B', r: 1, c: 2, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 1, c: 3, dir: 'L', turn: 'CCW', color: 'black' },
        { id: 'D', r: 3, c: 2, dir: 'R', turn: 'CCW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('L3_TL')],
      intent:
        'Wall-free 5-tick slipstream-to-converge ricochet: Blink 1 places L3_TL@[3,1] so D freezes early on [3,3] and bounces A CCW up to [2,2]; Blink 2 places L3_TL@[1,2] so B vacates [1,2] onto [0,2] while A and excess arrow C converge-clash into vacated [1,2], deflecting A CCW onto [2,1].',
      expectedTrap:
        'Moving B and C first sends C straight across row 1 with no A staged at [2,2] to create the Blink 2 converge-clash.',
      requiredEvents: [
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'CLASH_CONVERGE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },

  // ===================== SLOT 6.7: ch6-07-chroma (Chroma, exercise) =====================
  {
    slot: 'ch6-07-chroma',
    builderPitch:
      'All-4-optical-rules showcase (5x5, RedT4_D + BlueT4_L, 1 wall, 3 arrows / 3 targets, depth=8, nm=534, 100% fresh, dual-essential CCW from single CCW arrow K1): Blink 1 wakes K1 in opaque pocket [2,2] (CCW wall bounce + single-gel brake on Blue-only [2,3] vacated by B1 after B1 shared-gel-bounces off R1 onto [2,4]); Blink 2 opposite-gel-brakes R1 on Blue-only [0,3] while K1 weaves CCW around B1 and early-frozen R1 to [1,1].',
    level: {
      id: 'ch6-chroma-r1a',
      chapter: 6,
      title: 'Chroma',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [[3, 2]],
      targets: [[0, 3], [1, 1], [2, 4]],
      arrows: [
        { id: 'K1', r: 2, c: 2, dir: 'D', turn: 'CCW', color: 'black' },
        { id: 'R1', r: 1, c: 3, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'B1', r: 2, c: 3, dir: 'U', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'T4_D'), makeGelScrap('blue', 'T4_L')],
      intent:
        'Four-optical-rule dual-CCW crucible: Blink 1 overlaps RedT4_D@[2,0] + BlueT4_L@[1,2] so K1 wakes in opaque pocket [2,2], turns CCW off wall [3,2], and single-gel-brakes on Blue-only [2,3] just vacated by B1 (which shared-gel-bounces off R1 onto [2,4]); Blink 2 shifts to RedT4_D@[1,2] + BlueT4_L@[0,2] so R1 opposite-gel-brakes on Blue-only [0,3] while K1 double-bounces CCW off B1 and early-frozen R1 to [1,1].',
      expectedTrap:
        'Moving R1 onto [0,3] on Blink 1 removes the shared-gel statue B1 needs to reach [2,4], leaving row 2 unsolvable.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'WALL_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-07-chroma',
    builderPitch:
      'Wall-free dual-CCW chromatic converge (5x5, RedT4 + BlueT4_D, 0 walls, 3 arrows / 3 targets, depth=7, b1Wake=9, nm=474, 96% fresh, 3 optical rules): Blink 1 bounces K1 CCW off R1 inside the opaque pocket to single-gel-brake on [2,2]; Blink 2 stages a K1+B1 converge-clash sending K1 to [1,2] and B1 to [3,4], where early-frozen B1 bounces R1 CCW up onto Blue-only [2,3] for an opposite-gel brake.',
    level: {
      id: 'ch6-chroma-r1b',
      chapter: 6,
      title: 'Chroma',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[1, 2], [2, 3], [3, 4]],
      arrows: [
        { id: 'K1', r: 1, c: 1, dir: 'D', turn: 'CCW', color: 'black' },
        { id: 'R1', r: 3, c: 1, dir: 'R', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 3, c: 3, dir: 'U', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'T4'), makeGelScrap('blue', 'T4_D')],
      intent:
        'Wall-free 3-optical-rule converge puzzle: Blink 1 overlaps RedT4@[1,0] + BlueT4_D@[1,0] so K1 bounces CCW off frozen R1@[3,1] and single-gel-brakes on [2,2]; Blink 2 shifts to RedT4@[2,1] + BlueT4_D@[2,2] to converge-clash K1 and B1 (launching K1 to [1,2] and B1 to [3,4]) so R1 bounces CCW off early-frozen B1 and opposite-gel-brakes under Blue-only [2,3].',
      expectedTrap:
        'Trying to route R1 straight to [2,3] on Blink 1 fails because B1 is not yet parked at [3,4] to turn R1 upward.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-07-chroma',
    builderPitch:
      'Excess-arrow CCW-vs-CCW head-on split (5x5, RedZ4_H + BlueL3_TR, 1 wall, 3 arrows / 2 targets, depth=7, b1Wake=6, nm=173, 100% fresh, dual-essential CCW [2,2]): Blink 1 double-bounces K1 CCW off wall [2,0] and static statue B1@[4,1], single-gel-braking on Red-only [3,2] facing R1; Blink 2 overlaps gels over [3,2] so K1 (CCW) and R1 (CCW) head-on clash anti-parallel onto [1,2] and [4,3].',
    level: {
      id: 'ch6-chroma-r1c',
      chapter: 6,
      title: 'Chroma',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [[2, 0]],
      targets: [[1, 2], [4, 3]],
      arrows: [
        { id: 'K1', r: 2, c: 1, dir: 'L', turn: 'CCW', color: 'black' },
        { id: 'R1', r: 3, c: 3, dir: 'L', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 4, c: 1, dir: 'R', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'Z4_H'), makeGelScrap('blue', 'L3_TR')],
      intent:
        'Excess-arrow Z+L gel optical staging: Blink 1 overlaps RedZ4_H@[2,0] + BlueL3_TR@[2,0] so K1 wakes in the opaque pocket, double-bounces CCW off wall [2,0] and frozen statue B1@[4,1], and single-gel-brakes on Red-only [3,2] facing R1; Blink 2 shifts both gels right to [2,1] so K1 and R1 clash head-on (both CCW) and split anti-parallel to [1,2] and [4,3].',
      expectedTrap:
        'Waking R1 on Blink 1 walks R1 straight left past column 3 with no staged K1 at [3,2] to deflect it down to [4,3].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'WALL_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },

  // ===================== SLOT 6.8: ch6-08-parallax (Parallax, exercise) =====================
  {
    slot: 'ch6-08-parallax',
    builderPitch:
      'Platonic Pocket-to-Pure-Split Parallax (5x5, RedT4 + BlueT4_D, 0 walls, 3 arrows / 2 targets, depth=7, nm=277, 100% fresh, dual-essential CCW [1,1], 3 optical rules): Blink 1 stacks gels into a 3-cell opaque pocket for a Red(CCW)-vs-Blue(CW) parallel clash turning both UP; Blink 2 completely separates the gels so Red-only simultaneously bounces R1 CCW off shared-gel statue K1 onto [1,1] AND opposite-gel-brakes B1 on [1,4].',
    level: {
      id: 'ch6-parallax-r1a',
      chapter: 6,
      title: 'Parallax',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[1, 1], [1, 4]],
      arrows: [
        { id: 'R1', r: 3, c: 3, dir: 'R', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 3, c: 4, dir: 'L', turn: 'CW', color: 'blue' },
        { id: 'K1', r: 0, c: 3, dir: 'D', turn: 'CW', color: 'black' },
      ],
      scraps: [makeGelScrap('red', 'T4'), makeGelScrap('blue', 'T4_D')],
      intent:
        'Wall-free Pocket-to-Split Parallax with excess statue K1: Blink 1 overlaps RedT4@[2,2] + BlueT4_D@[3,2] to enclose R1 (CCW) and B1 (CW) inside an opaque pocket for a parallel head-on clash turning both upward; Blink 2 splits the gels cleanly (RedT4@[0,2], BlueT4_D@[2,2]) so R1 shared-gel-bounces CCW off K1@[0,3] to [1,1] while Red-only [1,4] opposite-gel-brakes B1 directly onto [1,4].',
      expectedTrap:
        'Leaving the gels overlapped in Blink 2 wakes K1 or sends B1 off the top edge; forgetting Red-only [1,4] brakes B1 hides the pure split-gel finish.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'CLASH_PARALLEL',
        'CLASH_HEAD_ON',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-08-parallax',
    builderPitch:
      'Reversed-order Pure-Split-to-Pocket Parallax (5x5, RedT4 + Blue1x3, 1 wall, 3 arrows / 3 targets, depth=7, b1Wake=6, nm=275, 83% fresh, dual-essential CCW [2,1], 25.9ms): Blink 1 completely separates the gels so R1 bounces CCW off K1 onto [4,1] while B1 wall-bounces CCW off [1,3] and opposite-gel-brakes on Red-only [2,1] face-to-face with K1; Blink 2 stacks gels into a 3-cell pocket for K1+B1 parallel clash onto [3,0] and [3,1].',
    level: {
      id: 'ch6-parallax-r1b',
      chapter: 6,
      title: 'Parallax',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [[1, 3]],
      targets: [[3, 0], [3, 1], [4, 1]],
      arrows: [
        { id: 'K1', r: 2, c: 0, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'R1', r: 2, c: 1, dir: 'L', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 2, c: 3, dir: 'U', turn: 'CCW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'T4'), makeGelScrap('blue', 'H3')],
      intent:
        'Split-to-Pocket Parallax: Blink 1 separates RedT4@[2,0] and Blue1x3@[2,2] (zero overlap) so R1 bounces CCW off frozen K1@[2,0] down to [4,1] while B1 bounces CCW off wall [1,3] and opposite-gel-brakes on Red-only [2,1] right in front of K1; Blink 2 stacks RedT4@[1,0] + Blue1x3@[2,0] to stage a K1(CW)+B1(CCW) inside-pocket parallel clash turning both down onto [3,0] and [3,1].',
      expectedTrap:
        'Trying to wake K1 on Blink 1 collides with R1 or misses the Red-only [2,1] opposite-gel brake needed to park B1 face-to-face with K1.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'CLASH_PARALLEL',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'WALL_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-08-parallax',
    builderPitch:
      'Wall-free 8-depth Dual-CCW Pocket-to-Split-Brake Parallax (5x5, RedT4_R + Blue2x2, 0 walls, 4 arrows / 3 targets, depth=8, nm=326, 100% fresh, dual-essential CCW [1,1], 3 optical rules): Blink 1 stages K1(CW)+K2(CCW) inside-pocket parallel clash, single-gel-braking K1 onto [2,1]; Blink 2 opposite-gel-brakes B1 on Red-only [4,2] so trailing K2 bounces CCW off early-frozen B1 onto [3,4].',
    level: {
      id: 'ch6-parallax-r1c',
      chapter: 6,
      title: 'Parallax',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 1], [3, 4], [4, 2]],
      arrows: [
        { id: 'K1', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'K2', r: 1, c: 2, dir: 'L', turn: 'CCW', color: 'black' },
        { id: 'B1', r: 3, c: 2, dir: 'D', turn: 'CW', color: 'blue' },
        { id: 'R1', r: 3, c: 3, dir: 'D', turn: 'CCW', color: 'red' },
      ],
      scraps: [makeGelScrap('red', 'T4_R'), makeGelScrap('blue', 'S2')],
      intent:
        'Wall-free 4-arrow Parallax with excess arrow R1: Blink 1 stacks RedT4_R@[0,1] + Blue2x2@[0,1] so K1 (CW) and K2 (CCW) clash parallel inside the opaque pocket, turning both down so K1 single-gel-brakes on Red-only [2,1] and K2 parks at [2,2]; Blink 2 shifts both gels to [2,2] so B1 opposite-gel-brakes on Red-only [4,2] while R1 vacates [3,3], letting K2 bounce CCW off early-frozen B1 across row 3 onto [3,4].',
      expectedTrap:
        'Failing to vacate R1 from [3,3] in Blink 2 blocks K2 after its early-freeze bounce off B1@[4,2].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'CLASH_PARALLEL',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },

  // ===================== SLOT 6.10: ch6-10-totality (Totality, exam) =====================
  {
    slot: 'ch6-10-totality',
    builderPitch:
      'Zero-wall 9-depth crown jewel (5x5, RedPlus + BlueT4, 0 walls, 3 arrows K1/R1/B1 for 3 targets, |S|=11.6k, 23ms, ticks=7, depth=9, b1Wake=6, nm=179, 100% fresh, dual-essential CCW [1,1] from single CCW arrow R1, 3 optical rules): Blink 1 clashes R1(CCW)+B1(CW) parallel to park B1 on [4,3] and stage R1 at [3,2]; Blink 2 covers solved B1 safely under Red-only [4,3], wakes K1 in opaque pocket [3,3] to single-gel-brake early on Red-only [3,4], and bounces R1 CCW off early-frozen shared-gel statue K1 up to [1,3].',
    level: {
      id: 'ch6-totality-r1a',
      chapter: 6,
      title: 'Totality',
      role: 'exam',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[1, 3], [3, 4], [4, 3]],
      arrows: [
        { id: 'R1', r: 3, c: 1, dir: 'D', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 4, c: 1, dir: 'U', turn: 'CW', color: 'blue' },
        { id: 'K1', r: 3, c: 3, dir: 'R', turn: 'CW', color: 'black' },
      ],
      scraps: [makeGelScrap('red', 'Plus'), makeGelScrap('blue', 'T4')],
      intent:
        'Grand Crucible Exam (0 walls, 1 arrow per color, 9 causal events): Blink 1 places RedPlus@[1,0] + BlueT4@[3,0] to parallel-clash R1 (CCW) and B1 (CW) rightward, staging R1 at [3,2] and delivering B1 to [4,3]; Blink 2 overlaps RedPlus@[2,2] + BlueT4@[2,1] (safely covering Blue B1@[4,3] under Red-only!) so K1 wakes in the opaque pocket and single-gel-brakes early on Red-only [3,4], turning trailing R1 CCW via early-freeze shared-gel statue bounce up to [1,3].',
      expectedTrap:
        'Trying to avoid touching solved B1@[4,3] in Blink 2 misses that Red-only gel leaves Blue frozen; moving K1 on Blink 1 prevents the Blink 2 vacate train into [3,3].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'CLASH_PARALLEL',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-10-totality',
    builderPitch:
      'All-4-optical-rules 9-depth Crucible Exam (5x5, RedPlus + BlueT4, 1 load-bearing wall, 4 arrows / 3 targets, |S|=11.6k, ticks=8, depth=9, uniqB1=23, b1Wake=6, nm=43, 100% fresh, dual-essential CCW [1,2]): Blink 1 wakes K1 in opaque pocket [2,2] to bounce CCW off R1 and single-gel-brake on Red-only [2,4]; Blink 2 bounces B1 CCW off wall [2,1], opposite-gel-brakes excess arrow B2 on Red-only [2,3], converge-clashes R1+B1 (sending B1 to [0,1]), and bounces R1 off early-frozen shared-gel statue B2@[2,3] down to [4,2].',
    level: {
      id: 'ch6-totality-r1b',
      chapter: 6,
      title: 'Totality',
      role: 'exam',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [[2, 1]],
      targets: [[0, 1], [2, 4], [4, 2]],
      arrows: [
        { id: 'K1', r: 2, c: 2, dir: 'D', turn: 'CCW', color: 'black' },
        { id: 'R1', r: 3, c: 2, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'B1', r: 1, c: 1, dir: 'D', turn: 'CCW', color: 'blue' },
        { id: 'B2', r: 1, c: 3, dir: 'D', turn: 'CCW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'Plus'), makeGelScrap('blue', 'T4')],
      intent:
        'Four-optical-rule Grand Crucible Exam: Blink 1 overlaps RedPlus@[1,2] + BlueT4@[1,1] so K1 bounces CCW off R1@[3,2] and single-gel-brakes on Red-only [2,4]; Blink 2 shifts to RedPlus@[1,1] + BlueT4@[0,1] so B1 bounces CCW off wall [2,1] into a converge-clash with R1 (firing B1 to [0,1]), while excess arrow B2 opposite-gel-brakes early on Red-only [2,3] to serve as the shared-gel statue bouncing R1 down to [4,2].',
      expectedTrap:
        'Forgetting that excess arrow B2 opposite-gel-brakes on Red-only [2,3] hides the only turning post that redirects R1 downward after its converge-clash with B1.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'WALL_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-10-totality',
    builderPitch:
      'Dual-clash (Parallel + Converge) wall-free Crucible Exam (5x5, RedPlus + BlueL3, 0 walls, 4 arrows / 3 targets, |S|=20.7k, ticks=8, depth=8, uniqB1=17, b1Wake=12, nm=93, 100% fresh, dual-essential CCW [2,2], 3 optical rules): Blink 1 parallel-clashes R1(CCW)+B1(CW) upward and bounces R1 CCW off K1 to [2,1]; Blink 2 wakes K1 in opaque pocket [1,2] to single-gel-brake on Blue-only [0,2] while B1 takes [0,3], and converge-clashes staged R1 with excess arrow R2 (directing R1 to [3,1] while R2 opposite-gel-brakes on Blue-only [1,3]).',
    level: {
      id: 'ch6-totality-r1c',
      chapter: 6,
      title: 'Totality',
      role: 'exam',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 2], [0, 3], [3, 1]],
      arrows: [
        { id: 'R1', r: 3, c: 2, dir: 'R', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 3, c: 3, dir: 'L', turn: 'CW', color: 'blue' },
        { id: 'K1', r: 1, c: 2, dir: 'U', turn: 'CCW', color: 'black' },
        { id: 'R2', r: 1, c: 0, dir: 'D', turn: 'CCW', color: 'red' },
      ],
      scraps: [makeGelScrap('red', 'Plus'), makeGelScrap('blue', 'L3')],
      intent:
        'Wall-free dual-clash Crucible Exam (b1Wake=12, zero packing): Blink 1 places RedPlus@[2,1] + BlueL3@[2,3] so R1 (CCW) and B1 (CW) parallel-clash upward, lifting B1 to [1,3] while R1 bounces CCW off K1@[1,2] to [2,1]; Blink 2 overlaps RedPlus@[0,0] + BlueL3@[0,2] over K1@[1,2] so K1 single-gel-brakes on Blue-only [0,2] and B1 finishes on [0,3], while staged R1 and excess arrow R2 converge-clash into [2,0], turning R1 CCW onto [3,1] and braking R2 under Blue-only [1,3].',
      expectedTrap:
        'Sending K1 straight up on Blink 1 removes the statue R1 needs to turn left to [2,1], making the Blink 2 R1+R2 converge-clash impossible.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'CLASH_PARALLEL',
        'CLASH_HEAD_ON',
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
];

function inspectFinalists() {
  for (const spec of FINALIST_SPECS) {
    const check = verifySlotGold(spec.slot, spec.level);
    const g = check.gold;
    const db = g.doubleBlinkMetrics;
    const ccw = g.ccwAblation || {};
    console.log(`\n=== ${spec.level.id} (${spec.slot}) PASS=${check.pass} fails=[${check.fails.join(',')}] ===`);
    console.log(
      `  |S|=${g.legalSpace} (${db.singleBlinkPlacements}^2) solve=${g.solveMs}ms ticks=${g.minTicks} (${db.b1Ticks}+${db.b2Ticks}) depth=${g.couplingDepth} uniqB1=${db.uniqB1} b1Wake=${db.b1ExactWake} nm=${g.nearMissCount} fresh=${(db.freshNearMissRatio * 100).toFixed(1)}%`
    );
    console.log(
      `  CCW: strict=${ccw.strictCCW} dual=${ccw.dualBlinkCCW} turns=${JSON.stringify(ccw.ccwTurnsPerBlink)} | optRules=[${g.opticalRulesFired.join(',')}] | oppBrakes=${JSON.stringify(g.oppositeGelBrakes)}`
    );
    console.log(`  B1=[${db.b1Events.join(',')}] | B2=[${db.b2Events.join(',')}]`);
    console.log(`  Sol: ${g.placementText}`);
    console.log(`  Trace: ${g.traceText}`);
    if (g._parallaxMeta) console.log(`  ParallaxMeta: ${JSON.stringify(g._parallaxMeta)}`);
  }
}

function exportFinalists() {
  if (FINALIST_SPECS.length === 0) {
    console.log('No FINALIST_SPECS populated yet. Run with --discover [slot] first.');
    return;
  }
  const exported = [];
  for (const spec of FINALIST_SPECS) {
    const check = verifySlotGold(spec.slot, spec.level);
    if (!check.pass) {
      throw new Error(`FINALIST FAILED ${spec.level.id}: ${check.fails.join(', ')}`);
    }
    const g = check.gold;
    const db = g.doubleBlinkMetrics;
    const ccw = g.ccwAblation || {};
    exported.push({
      ...spec.level,
      _swarm: {
        slot: spec.slot,
        round: 1,
        builderPitch: spec.builderPitch,
        metrics: {
          rawSolutions: g.rawSolutions,
          uniqueEffectiveSolutions: g.uniqueEffectiveSolutions,
          totalPlacements: g.legalSpace,
          legalSpace: g.legalSpace,
          singleBlinkPlacements: db.singleBlinkPlacements,
          solutionRatio: Number(g.solutionRatio.toFixed(6)),
          solveMs: g.solveMs,
          ticks: g.minTicks,
          b1Ticks: db.b1Ticks,
          b2Ticks: db.b2Ticks,
          uniqB1: db.uniqB1,
          b1ExactWake: db.b1ExactWake,
          nearMissCount: g.nearMissCount,
          freshNearMiss: db.freshNearMiss,
          freshNearMissRatio: Number(db.freshNearMissRatio.toFixed(4)),
          couplingDepth: g.couplingDepth,
          b1Events: db.b1Events,
          b2Events: db.b2Events,
          eventsHit: g.eventsHit,
          opticalRulesFired: g.opticalRulesFired,
          oppositeGelBrakeCount: g.oppositeGelBrakes.length,
          strictCCW: Boolean(ccw.strictCCW),
          dualBlinkCCW: Boolean(ccw.dualBlinkCCW),
          ccwTurnsPerBlink: ccw.ccwTurnsPerBlink || [],
          decorativeWalls: g.decorativeWalls.length,
          silentChainBlocks: g.silentChainBlocks.length,
          redundantPieces: g.redundantPieces,
        },
        placementText: g.placementText,
        traceText: g.traceText,
        asciiBoard: g.asciiBoard,
      },
    });
  }

  const outPath = path.resolve(process.cwd(), 'src/levels/_r1_ch6_double_blink.json');
  fs.writeFileSync(outPath, JSON.stringify(exported, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${exported.length} Gold-certified candidates to ${outPath}`);
}

function main() {
  const args = process.argv.slice(2);
  const discIdx = args.indexOf('--discover');
  if (args.includes('--inspect')) {
    inspectFinalists();
  } else if (discIdx !== -1) {
    const target = args[discIdx + 1] || 'all';
    const seedArg = args.indexOf('--seed') !== -1 ? Number(args[args.indexOf('--seed') + 1]) : null;
    const trialsArg = args.indexOf('--trials') !== -1 ? Number(args[args.indexOf('--trials') + 1]) : null;
    if (target === 'all' || target === 'ricochet') {
      const res = discoverRicochet(seedArg || 6601, trialsArg || 12000, 40);
      printDiscoverySummary('6.6 ch6-06-ricochet', res, 10);
    }
    if (target === 'all' || target === 'chroma') {
      const res = discoverChroma(seedArg || 6701, trialsArg || 6000, 40);
      printDiscoverySummary('6.7 ch6-07-chroma', res, 10);
    }
    if (target === 'all' || target === 'parallax') {
      const res = discoverParallax(seedArg || 6801, trialsArg || 10000, 40);
      printDiscoverySummary('6.8 ch6-08-parallax', res, 10);
    }
    if (target === 'all' || target === 'totality') {
      const res = discoverTotality(seedArg || 6101, trialsArg || 15000, 40);
      printDiscoverySummary('6.10 ch6-10-totality', res, 10);
    }
  } else {
    exportFinalists();
  }
}

main();
