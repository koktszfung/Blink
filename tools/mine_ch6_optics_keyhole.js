#!/usr/bin/env node
/**
 * BLINK— Chapter 6 Keyhole Optics & Vacate Miner (Builder Miner 3)
 *
 * Mines, audits, and exports verified Gold-tier candidates for Chapter 6 slots:
 *   - Slot 6.3: ch6-03-bifocal  (Bifocal,  6x6, 1 Blink, Colored P3 + compact contrasting gel, strict CCW)
 *   - Slot 6.4: ch6-04-oculus   (Oculus,   5x5/5x6, 2 Blinks, single colored P3, Red/Blue/Black mix)
 *   - Slot 6.5: ch6-05-revolver (Revolver, 5x6, 2 Blinks, opaque P3, 4 arrows, true target vacate)
 *   - Slot 6.9: ch6-09-darkroom (Darkroom, 5x5, 2 Blinks, colored P3 + contrasting H3/V3/L3, <=20k space)
 *
 * Usage:
 *   node tools/mine_ch6_optics_keyhole.js --discover [--slot 6.3|6.4|6.5|6.9] [--boards N] [--seed S]
 *   node tools/mine_ch6_optics_keyhole.js            # Certify & write src/levels/_r1_ch6_keyhole.json
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DIRS,
  computeVisibilityGrid,
  isArrowHidden,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  evaluateAudit,
  getLegalScrapAnchors,
  solveLevel,
} from '../src/solver_core.js';
import {
  SHAPES,
  computeStandardCoverageMetrics,
  detectOppositeGelBrakes,
  detectSilentChainBlocks,
  evaluateGoldCandidate,
  hashArrows,
  mulberry32,
} from './gold_metrics.js';

// ---------------------------------------------------------------------------
// Bitmask Helpers (64-cell safe via two 30-bit SMIs: lo = bits 0..29, hi = bits 30..59)
// ---------------------------------------------------------------------------
function popcount30(x) {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

function arrowsToMask2(arrows, cols) {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < arrows.length; i++) {
    const idx = arrows[i].r * cols + arrows[i].c;
    if (idx < 30) lo |= 1 << idx;
    else hi |= 1 << (idx - 30);
  }
  return [lo, hi];
}

function mask2ToTargets(lo, hi, cols) {
  const out = [];
  for (let idx = 0; idx < 30; idx++) {
    if (lo & (1 << idx)) out.push([Math.floor(idx / cols), idx % cols]);
  }
  for (let idx = 0; idx < 16; idx++) {
    if (hi & (1 << idx)) {
      const full = idx + 30;
      out.push([Math.floor(full / cols), full % cols]);
    }
  }
  return out;
}

function getSubsetsOfSizeIndices(indices, k) {
  const out = [];
  function rec(start, lo, hi, rem) {
    if (rem === 0) {
      out.push([lo, hi]);
      return;
    }
    for (let i = start; i <= indices.length - rem; i++) {
      const idx = indices[i];
      if (idx < 30) rec(i + 1, lo | (1 << idx), hi, rem - 1);
      else rec(i + 1, lo, hi | (1 << (idx - 30)), rem - 1);
    }
  }
  rec(0, 0, 0, k);
  return out;
}

function mask2Indices(lo, hi) {
  const out = [];
  for (let idx = 0; idx < 30; idx++) if (lo & (1 << idx)) out.push(idx);
  for (let idx = 0; idx < 16; idx++) if (hi & (1 << idx)) out.push(idx + 30);
  return out;
}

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

// ---------------------------------------------------------------------------
// Scrap Constructors
// ---------------------------------------------------------------------------
function makeOpaqueScrap(shapeKey, idOverride = null) {
  return {
    id: idOverride || shapeKey,
    kind: 'opaque',
    shape: SHAPES[shapeKey].map((p) => [...p]),
  };
}

function makeGelScrap(kind, shapeKey, idOverride = null) {
  const prefix = kind === 'red' ? 'Red' : 'Blue';
  return {
    id: idOverride || `${prefix}${shapeKey}`,
    kind,
    shape: SHAPES[shapeKey].map((p) => [...p]),
  };
}

// ---------------------------------------------------------------------------
// Precomputed Visibility Bitmasks per (rows, cols, scraps)
// ---------------------------------------------------------------------------
const placementCache = new Map();

function getPrecomputedPlacements(rows, cols, scraps) {
  const key = `${rows}x${cols}|${scraps.map((s) => `${s.kind}:${JSON.stringify(s.shape)}`).join('|')}`;
  if (placementCache.has(key)) return placementCache.get(key);

  const dummy = { rows, cols, scraps };
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(dummy, s));
  const placements = [];
  const chosen = new Array(scraps.length);

  function dfs(idx) {
    if (idx === scraps.length) {
      const anchors = chosen.slice();
      const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, scraps, anchors);
      let bLo = 0, bHi = 0, rLo = 0, rHi = 0, uLo = 0, uHi = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cellIdx = r * cols + c;
          const cell = grid[r][c];
          if (cellIdx < 30) {
            const bit = 1 << cellIdx;
            if (isArrowHidden(cell, 'black')) bLo |= bit;
            if (isArrowHidden(cell, 'red')) rLo |= bit;
            if (isArrowHidden(cell, 'blue')) uLo |= bit;
          } else {
            const bit = 1 << (cellIdx - 30);
            if (isArrowHidden(cell, 'black')) bHi |= bit;
            if (isArrowHidden(cell, 'red')) rHi |= bit;
            if (isArrowHidden(cell, 'blue')) uHi |= bit;
          }
        }
      }
      placements.push({ anchors, hasScrapOverlap, bLo, bHi, rLo, rHi, uLo, uHi });
      return;
    }
    for (const a of anchorsPerScrap[idx]) {
      chosen[idx] = a;
      dfs(idx + 1);
    }
  }
  dfs(0);
  placementCache.set(key, placements);
  return placements;
}

function anyArrowAwake2(arrows, cols, p) {
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    const idx = a.r * cols + a.c;
    if (idx < 30) {
      const bit = 1 << idx;
      if (a.color === 'red') {
        if (p.rLo & bit) return true;
      } else if (a.color === 'blue') {
        if (p.uLo & bit) return true;
      } else if (p.bLo & bit) {
        return true;
      }
    } else {
      const bit = 1 << (idx - 30);
      if (a.color === 'red') {
        if (p.rHi & bit) return true;
      } else if (a.color === 'blue') {
        if (p.uHi & bit) return true;
      } else if (p.bHi & bit) {
        return true;
      }
    }
  }
  return false;
}

function validInwardDirs(r, c, rows, cols) {
  const dirs = [];
  if (r > 0) dirs.push('U');
  if (r < rows - 1) dirs.push('D');
  if (c > 0) dirs.push('L');
  if (c < cols - 1) dirs.push('R');
  return dirs;
}

function assignArrowIds(arrows) {
  const hasColor = arrows.some((a) => a.color && a.color !== 'black');
  if (!hasColor) {
    const names = ['A', 'B', 'C', 'D', 'E'];
    return arrows.map((a, i) => ({ ...a, id: names[i] || `A${i + 1}` }));
  }
  let k = 0, r = 0, b = 0;
  return arrows.map((a) => {
    const col = a.color || 'black';
    const id = col === 'red' ? `R${++r}` : col === 'blue' ? `B${++b}` : `K${++k}`;
    return { ...a, id };
  });
}

function getAllParticipatingArrowIds(sim) {
  const moved = new Set();
  const turned = new Set();
  const eventInvolved = new Set();
  const wallBounced = new Set();
  const ccwTurned = new Set();
  const blinks = sim.blinkResults || [sim];
  for (const br of blinks) {
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action === 'MOVE') moved.add(act.id);
        if (act.action === 'TURN') {
          turned.add(act.id);
          if (act.turn === 'CCW') ccwTurned.add(act.id);
        }
      }
    }
    for (const ev of br.eventLog || []) {
      for (const aid of ev.arrows || []) eventInvolved.add(aid);
      if (ev.event === 'WALL_BOUNCE' && ev.cell) {
        wallBounced.add(`${ev.cell[0]},${ev.cell[1]}`);
      }
    }
  }
  const active = new Set([...moved, ...turned, ...eventInvolved]);
  return { moved, turned, eventInvolved, active, wallBounced, ccwTurned };
}

function makeS3Variant(level) {
  return {
    ...level,
    scraps: level.scraps.map((s) =>
      s.shape.length === 8 ? { ...s, shape: SHAPES.S3.map((p) => [...p]) } : s
    ),
  };
}

function canonicalEvents(events) {
  const order = [
    'OPAQUE_POCKET_WAKE',
    'SINGLE_GEL_BRAKE_BLACK',
    'SHARED_GEL_STATUE',
    'CLASH_HEAD_ON',
    'CLASH_PARALLEL',
    'CLASH_CONVERGE',
    'STATUE_BOUNCE',
    'EARLY_FREEZE_STATUE',
    'WALL_BOUNCE',
    'OVERLAP_REQUIRED',
    'MULTI_BLINK_REQUIRED',
  ];
  const set = new Set(events);
  return [...order.filter((e) => set.has(e)), ...events.filter((e) => !order.includes(e))];
}

// ---------------------------------------------------------------------------
// SLOT 6.3 MINER: ch6-03-bifocal (6x6, 1 Blink, Colored P3 + compact gel, strict CCW)
// ---------------------------------------------------------------------------
function discoverSlot63({ boards = 25000, seed = 63001, maxKeep = 25 } = {}) {
  const rng = mulberry32(seed);
  const rows = 6;
  const cols = 6;
  const gelShapes = ['S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_R', 'T4_L', 'H3', 'V3', 'Z4_H', 'S4_H'];
  const allCells = [];
  const wallCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      allCells.push([r, c]);
      if (!((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1))) {
        wallCells.push([r, c]);
      }
    }
  }

  // Mixes of 4 arrows (plus occasional 3 arrows) featuring black + contrasting colors
  const arrowMixes = [
    ['black', 'red', 'blue', 'red'],
    ['black', 'red', 'blue', 'blue'],
    ['black', 'black', 'red', 'blue'],
    ['black', 'red', 'red', 'blue'],
    ['black', 'blue', 'blue', 'red'],
    ['red', 'red', 'blue', 'blue'],
    ['black', 'red', 'blue'],
  ];

  const found = [];
  const seenKeys = new Set();
  let evaluatedGold = 0;
  const tStart = performance.now();

  for (let iter = 0; iter < boards; iter++) {
    const p3Kind = rng() < 0.5 ? 'red' : 'blue';
    const gelKind = p3Kind === 'red' ? 'blue' : 'red';
    const gelShapeKey = pick(rng, gelShapes);
    const scraps = [makeGelScrap(p3Kind, 'P3'), makeGelScrap(gelKind, gelShapeKey)];
    const placements = getPrecomputedPlacements(rows, cols, scraps);

    const wallCount = rng() < 0.6 ? 0 : rng() < 0.92 ? 1 : 2;
    const mix = pick(rng, arrowMixes);
    const numArrows = mix.length;

    // 85% compact interaction window (3x3, 3x4, 4x3, 4x4) inside 6x6 so arrows interact tightly
    // while leaving outer margin for high scrap sliding freedom (minScrapFreedom >= 3, wake >= 6)
    let poolCells = allCells;
    if (rng() < 0.85) {
      const winShapes = [
        [3, 3],
        [3, 4],
        [4, 3],
        [4, 4],
      ];
      const [wh, ww] = pick(rng, winShapes);
      const r0 = Math.floor(rng() * (rows - wh + 1));
      const c0 = Math.floor(rng() * (cols - ww + 1));
      poolCells = [];
      for (let rr = r0; rr < r0 + wh; rr++) {
        for (let cc = c0; cc < c0 + ww; cc++) poolCells.push([rr, cc]);
      }
    }

    const chosenCells = shuffle(rng, poolCells);
    const arrowCoords = chosenCells.slice(0, numArrows);
    const usedSet = new Set(arrowCoords.map(([r, c]) => `${r},${c}`));
    const walls = [];
    if (wallCount > 0) {
      const wallPool = shuffle(rng, poolCells);
      for (const [wr, wc] of wallPool) {
        if (walls.length >= wallCount) break;
        if (usedSet.has(`${wr},${wc}`)) continue;
        if ((wr === 0 || wr === rows - 1) && (wc === 0 || wc === cols - 1)) continue;
        walls.push([wr, wc]);
        usedSet.add(`${wr},${wc}`);
      }
    }

    // Choose 1 or 2 CCW arrows
    const ccwCount = rng() < 0.65 ? 1 : 2;
    const ccwIndices = new Set(shuffle(rng, [...Array(numArrows).keys()]).slice(0, ccwCount));

    const arrows = assignArrowIds(
      arrowCoords.map(([r, c], i) => ({
        r,
        c,
        dir: pick(rng, validInwardDirs(r, c, rows, cols)),
        turn: ccwIndices.has(i) ? 'CCW' : 'CW',
        color: mix[i],
      }))
    );

    const baseLevel = {
      id: 'ch6-bifocal-tmp',
      chapter: 6,
      title: 'Bifocal',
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

    const [initLo, initHi] = arrowsToMask2(arrows, cols);

    // Forward harvest all 1-blink placements
    const records = [];
    for (let pIdx = 0; pIdx < placements.length; pIdx++) {
      const p = placements[pIdx];
      if (!anyArrowAwake2(arrows, cols, p)) continue;
      const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      const [mLo, mHi] = arrowsToMask2(res.finalArrows, cols);
      records.push({ mLo, mHi, res, p });
    }

    if (records.length < 15) continue;

    const seenTargets = new Set();
    let bestLocal = null;

    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      const ticks = rec.res.ticks;
      if (ticks < 5 || ticks > 8) continue;
      if (rec.res.events.length < 2) continue;

      // Quick optical rule potential check: must have at least 1 logged optical event OR overlap + red/blue
      const hasOptLog =
        rec.res.events.includes('OPAQUE_POCKET_WAKE') ||
        rec.res.events.includes('SHARED_GEL_STATUE') ||
        rec.res.events.includes('SINGLE_GEL_BRAKE_BLACK');
      if (!hasOptLog && !rec.p.hasScrapOverlap) continue;

      // Must have at least 1 turn-capable event so CCW can fire
      const hasTurnEv =
        rec.res.events.includes('WALL_BOUNCE') ||
        rec.res.events.includes('STATUE_BOUNCE') ||
        rec.res.events.includes('CLASH_HEAD_ON') ||
        rec.res.events.includes('CLASH_CONVERGE');
      if (!hasTurnEv) continue;

      const indices = mask2Indices(rec.mLo, rec.mHi);
      const targetCounts = numArrows >= 4 ? [2, 3] : [2];

      for (const k of targetCounts) {
        if (k > indices.length) continue;
        const subsets = getSubsetsOfSizeIndices(indices, k);
        for (const [tLo, tHi] of subsets) {
          const tKey = `${tLo}:${tHi}`;
          if (seenTargets.has(tKey)) continue;
          seenTargets.add(tKey);

          // Reject if all targets already occupied at T0 (no-op win!)
          if ((initLo & tLo) === tLo && (initHi & tHi) === tHi) continue;
          // Prefer non-pre-filled targets for Bifocal (0 pre-filled)
          if ((initLo & tLo) !== 0 || (initHi & tHi) !== 0) continue;

          // Check uniqueness + near-miss count across all settled records
          let raw = 0;
          let nm = 0;
          for (let q = 0; q < records.length; q++) {
            const other = records[q];
            const iLo = other.mLo & tLo;
            const iHi = other.mHi & tHi;
            if (iLo === tLo && iHi === tHi) {
              raw++;
              if (raw > 1) break;
            } else if (popcount30(iLo) + popcount30(iHi) === k - 1) {
              nm++;
            }
          }
          if (raw !== 1 || nm < 12) continue;

          // Fast detailed trace & pre-ablation check on winning placement
          const targets = mask2ToTargets(tLo, tHi, cols);
          const candLevel = { ...baseLevel, targets };
          const sim = simulateLevel(candLevel, { blinkPlacements: [rec.p.anchors], recordFrames: true });
          if (!sim.won) continue;
          if (detectSilentChainBlocks(sim).length > 0) continue;

          const part = getAllParticipatingArrowIds(sim);
          if (part.ccwTurned.size === 0) continue;

          const oppBrakes = detectOppositeGelBrakes(candLevel, sim, [rec.p.anchors]);
          const optRules = [];
          if (sim.events.includes('OPAQUE_POCKET_WAKE')) optRules.push('OPAQUE_POCKET_WAKE');
          if (sim.events.includes('SHARED_GEL_STATUE')) optRules.push('SHARED_GEL_STATUE');
          if (sim.events.includes('SINGLE_GEL_BRAKE_BLACK')) optRules.push('SINGLE_GEL_BRAKE_BLACK');
          if (oppBrakes.length > 0) optRules.push('OPPOSITE_GEL_BRAKE');
          if (optRules.length < 2) continue;

          // Instant winning-placement S3 & CW rejection
          const s3Lvl = makeS3Variant(candLevel);
          if (simulateBlink(s3Lvl, arrows, rec.p.anchors, { recordFrames: false }).won) continue;
          const cwLvl = { ...candLevel, arrows: arrows.map((a) => ({ ...a, turn: 'CW' })) };
          if (simulateBlink(cwLvl, cwLvl.arrows, rec.p.anchors, { recordFrames: false }).won) continue;

          // Anti-coverage-packing fast check (no sims, just grid evaluations)
          const cov = computeStandardCoverageMetrics(candLevel, { blinkPlacements: [rec.p.anchors] }, sim);
          if (cov.wakeExactWinSet < 6 || cov.minScrapFreedom < 3) continue;

          // Full Gold audit!
          evaluatedGold++;
          candLevel.requiredEvents = [];
          const prelim = solveLevel(candLevel);
          if (prelim.rawSolutions !== 1 || prelim.uniqueEffectiveSolutions !== 1) continue;
          candLevel.requiredEvents = canonicalEvents(prelim.eventsHit);

          const gold = evaluateGoldCandidate(candLevel);
          if (
            gold.status !== 'PASS' ||
            gold.warnings.length > 0 ||
            gold.rawSolutions !== 1 ||
            gold.uniqueEffectiveSolutions !== 1 ||
            gold.redundantPieces.length > 0 ||
            gold.minTicks < 5 ||
            gold.maxTicks > 8 ||
            gold.decorativeWalls.length > 0 ||
            gold.silentChainBlocks.length > 0 ||
            !gold.keyholeAblation?.pass ||
            !gold.ccwAblation?.strictCCW ||
            (gold.ccwAblation.ccwTurnsPerBlink?.[0] || 0) < 1 ||
            gold.opticalRulesFired.length < 2 ||
            gold.coverageMetrics.wakeExactWinSet < 6 ||
            gold.coverageMetrics.minScrapFreedom < 3 ||
            gold.nearMissCount < 12 ||
            gold.couplingDepth < 4
          ) {
            continue;
          }

          // Score candidate quality
          const allArrowsActive = part.active.size === arrows.length;
          const allWallsBounced = walls.every(([wr, wc]) => part.wallBounced.has(`${wr},${wc}`));
          const score =
            gold.opticalRulesFired.length * 25 +
            gold.couplingDepth * 14 +
            Math.min(gold.nearMissCount, 50) * 1.4 +
            Math.min(gold.coverageMetrics.wakeExactWinSet, 20) * 2.0 +
            Math.min(gold.coverageMetrics.minScrapFreedom, 6) * 8 +
            (numArrows > targets.length ? 15 : 0) +
            (allArrowsActive ? 18 : part.active.size * 3) +
            (walls.length === 0 ? 12 : allWallsBounced ? 6 : 0) +
            (gold.movedArrowCount * 5) +
            (gold.eventsHit.includes('CLASH_HEAD_ON') || gold.eventsHit.includes('CLASH_CONVERGE') ? 10 : 0) +
            (gold.eventsHit.includes('CLASH_PARALLEL') ? 8 : 0);

          if (!bestLocal || score > bestLocal.score) {
            bestLocal = { score, level: candLevel, gold, part, allArrowsActive, allWallsBounced };
          }
        }
      }
    }

    if (bestLocal) {
      const fp = `${bestLocal.level.scraps.map((s) => s.id).join('+')}|${bestLocal.gold.traceText}`;
      if (!seenKeys.has(fp)) {
        seenKeys.add(fp);
        found.push(bestLocal);
        found.sort((a, b) => b.score - a.score);
        if (found.length > maxKeep) found.length = maxKeep;
      }
    }
  }

  const ms = (performance.now() - tStart).toFixed(0);
  console.log(`[Slot 6.3 Bifocal] scanned=${boards} boards in ${ms}ms | goldChecked=${evaluatedGold} | kept=${found.length}`);
  return found;
}

// ---------------------------------------------------------------------------
// SLOT 6.4 MINER: ch6-04-oculus (5x5 or 5x6, 2 Blinks, single colored P3)
// ---------------------------------------------------------------------------
function discoverSlot64({ boards = 45000, seed = 64001, maxKeep = 25 } = {}) {
  const rng = mulberry32(seed);
  const found = [];
  const seenKeys = new Set();
  let evaluatedGold = 0;
  const tStart = performance.now();

  for (let iter = 0; iter < boards; iter++) {
    const use5x6 = rng() < 0.72;
    const rows = 5;
    const cols = use5x6 ? 6 : 5;
    const p3Kind = rng() < 0.5 ? 'red' : 'blue';
    const oppKind = p3Kind === 'red' ? 'blue' : 'red';
    const scraps = [makeGelScrap(p3Kind, 'P3')];
    const placements = getPrecomputedPlacements(rows, cols, scraps);

    // Arrow mixes: movers (same color as P3) + shared-gel statue bumpers (oppKind or black)
    const mixChoice = rng();
    let colors;
    if (mixChoice < 0.45) colors = [p3Kind, p3Kind, p3Kind, oppKind];
    else if (mixChoice < 0.75) colors = [p3Kind, p3Kind, p3Kind, 'black'];
    else if (mixChoice < 0.9) colors = [p3Kind, p3Kind, oppKind, 'black'];
    else colors = [p3Kind, p3Kind, oppKind];

    const wallCount = rng() < 0.45 ? 0 : rng() < 0.85 ? 1 : 2;
    const allCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) allCells.push([r, c]);
    }
    const chosen = shuffle(rng, allCells);
    const walls = [];
    let cursor = 0;
    while (walls.length < wallCount && cursor < chosen.length) {
      const [wr, wc] = chosen[cursor++];
      if ((wr === 0 || wr === rows - 1) && (wc === 0 || wc === cols - 1)) continue;
      walls.push([wr, wc]);
    }

    // Place frozen statues (oppKind/black) preferentially in interior/semi-interior cells where P3 rim reaches
    const arrowCoords = chosen.slice(cursor, cursor + colors.length);
    const allowCCW = rng() < 0.35;
    const ccwIdx = allowCCW ? Math.floor(rng() * colors.filter((c) => c === p3Kind).length) : -1;

    const arrows = assignArrowIds(
      arrowCoords.map(([r, c], i) => ({
        r,
        c,
        dir: pick(rng, validInwardDirs(r, c, rows, cols)),
        turn: i === ccwIdx ? 'CCW' : 'CW',
        color: colors[i],
      }))
    );

    // Mask of permanently frozen statues (cannot move under single colored P3)
    let statueLo = 0;
    for (const a of arrows) {
      if (a.color !== p3Kind) statueLo |= 1 << (a.r * cols + a.c);
    }

    const baseLevel = {
      id: 'ch6-oculus-tmp',
      chapter: 6,
      title: 'Oculus',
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

    const [initLo] = arrowsToMask2(arrows, cols);

    // Blink 1 forward pass
    const b1WinMasks = [];
    const b1Frontier = new Map();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (!anyArrowAwake2(arrows, cols, p)) continue;
      const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      const [mLo] = arrowsToMask2(res.finalArrows, cols);
      b1WinMasks.push(mLo);
      const h = hashArrows(res.finalArrows);
      let bucket = b1Frontier.get(h);
      if (!bucket) {
        bucket = { arrows: res.finalArrows, mask: mLo, count: 0, sampleRes: res, samplePlacement: p.anchors };
        b1Frontier.set(h, bucket);
      }
      bucket.count++;
    }
    if (b1Frontier.size < 6) continue;

    // Blink 2 forward pass
    const b2Records = [];
    for (const b1 of b1Frontier.values()) {
      for (let j = 0; j < placements.length; j++) {
        const p = placements[j];
        if (!anyArrowAwake2(b1.arrows, cols, p)) continue;
        const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
        if (res.status !== 'SETTLED' || res.ticks === 0) continue;
        const [mLo] = arrowsToMask2(res.finalArrows, cols);
        b2Records.push({ mask: mLo, prefCount: b1.count, b1, b2Res: res, b2Placement: p.anchors });
      }
    }
    if (b2Records.length < 15) continue;

    const seenTargets = new Set();
    let bestLocal = null;

    for (let rIdx = 0; rIdx < b2Records.length; rIdx++) {
      const rec = b2Records[rIdx];
      if (rec.prefCount !== 1) continue;
      const b1Ev = rec.b1.sampleRes.events;
      const b2Ev = rec.b2Res.events;
      if (b1Ev.length === 0 || b2Ev.length === 0) continue;
      const totalTicks = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
      if (totalTicks < 5 || totalTicks > 8) continue;

      const hasSharedGel = b1Ev.includes('SHARED_GEL_STATUE') || b2Ev.includes('SHARED_GEL_STATUE');
      if (!hasSharedGel) continue;

      // Only allow targets on moving-color cells (never permanently pre-filled statue cells!)
      const moverEndMask = rec.mask & ~statueLo;
      const indices = mask2Indices(moverEndMask, 0);
      const targetCounts = indices.length >= 3 ? [2, 3] : [2];

      for (const k of targetCounts) {
        if (k > indices.length) continue;
        const subsets = getSubsetsOfSizeIndices(indices, k);
        for (const [tMask] of subsets) {
          if (seenTargets.has(tMask)) continue;
          seenTargets.add(tMask);

          if ((initLo & tMask) === tMask) continue;

          // Check 0 1-blink wins
          let bypassed = false;
          for (let b = 0; b < b1WinMasks.length; b++) {
            if ((b1WinMasks[b] & tMask) === tMask) {
              bypassed = true;
              break;
            }
          }
          if (bypassed) continue;

          // Uniqueness + near-miss + freshNearMissRatio
          let raw = 0;
          let nm = 0;
          let freshNm = 0;
          for (let q = 0; q < b2Records.length; q++) {
            const other = b2Records[q];
            const inter = other.mask & tMask;
            if (inter === tMask) {
              raw += other.prefCount;
              if (raw > 1) break;
            } else if (popcount30(inter) === k - 1) {
              nm += other.prefCount;
              if (popcount30(other.b1.mask & tMask) < k - 1) {
                freshNm += other.prefCount;
              }
            }
          }
          if (raw !== 1 || nm < 12 || freshNm / nm < 0.75) continue;

          const targets = mask2ToTargets(tMask, 0, cols);
          const candLevel = { ...baseLevel, targets };
          const bp = [rec.b1.samplePlacement, rec.b2Placement];
          const sim = simulateLevel(candLevel, { blinkPlacements: bp, recordFrames: true });
          if (!sim.won) continue;
          if (detectSilentChainBlocks(sim).length > 0) continue;

          // Ensure every frozen statue is bounced and every CCW arrow actually turns
          const part = getAllParticipatingArrowIds(sim);
          const allStatuesUsed = arrows.every((a) => a.color === p3Kind || part.eventInvolved.has(a.id));
          if (!allStatuesUsed) continue;
          if (allowCCW && part.ccwTurned.size === 0) continue;

          // Instant S3 rejection on winning placements
          const s3Lvl = makeS3Variant(candLevel);
          const s3b1 = simulateBlink(s3Lvl, arrows, bp[0], { recordFrames: false });
          if (s3b1.status === 'SETTLED' && s3b1.ticks > 0) {
            const s3b1ThenB2 = simulateBlink(candLevel, s3b1.finalArrows, bp[1], { recordFrames: false });
            if (s3b1ThenB2.won) continue;
          }
          const s3b2 = simulateBlink(s3Lvl, rec.b1.arrows, bp[1], { recordFrames: false });
          if (s3b2.status === 'SETTLED' && s3b2.ticks > 0 && s3b2.won) continue;

          evaluatedGold++;
          candLevel.requiredEvents = [];
          const prelim = solveLevel(candLevel);
          if (prelim.rawSolutions !== 1 || prelim.uniqueEffectiveSolutions !== 1) continue;
          candLevel.requiredEvents = canonicalEvents(prelim.eventsHit);

          const gold = evaluateGoldCandidate(candLevel);
          if (
            gold.status !== 'PASS' ||
            gold.warnings.length > 0 ||
            gold.rawSolutions !== 1 ||
            gold.uniqueEffectiveSolutions !== 1 ||
            gold.redundantPieces.length > 0 ||
            gold.minTicks < 5 ||
            gold.maxTicks > 8 ||
            gold.decorativeWalls.length > 0 ||
            gold.silentChainBlocks.length > 0 ||
            !gold.keyholeAblation?.pass ||
            !gold.eventsHit.includes('SHARED_GEL_STATUE') ||
            !gold.eventsHit.includes('MULTI_BLINK_REQUIRED') ||
            gold.couplingDepth < 3 ||
            gold.nearMissCount < 12 ||
            gold.doubleBlinkMetrics.uniqB1 < 6 ||
            gold.doubleBlinkMetrics.freshNearMissRatio < 0.75 ||
            gold.doubleBlinkMetrics.b1Events.length < 1 ||
            gold.doubleBlinkMetrics.b2Events.length < 1
          ) {
            continue;
          }
          if (allowCCW && !gold.ccwAblation?.strictCCW) continue;

          const allArrowsActive = part.active.size === arrows.length;
          const allWallsBounced = walls.every(([wr, wc]) => part.wallBounced.has(`${wr},${wc}`));
          const score =
            gold.couplingDepth * 20 +
            Math.min(gold.nearMissCount, 40) * 1.5 +
            gold.doubleBlinkMetrics.uniqB1 * 3.5 +
            gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
            (allArrowsActive ? 18 : 0) +
            (walls.length === 0 ? 14 : allWallsBounced ? 6 : 0) +
            (gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 14 : 0) +
            (gold.eventsHit.includes('CLASH_HEAD_ON') || gold.eventsHit.includes('CLASH_CONVERGE') ? 16 : 0) +
            (gold.ccwAblation?.strictCCW ? 12 : 0) +
            (targets.length === 3 ? 8 : 0) +
            (gold.movedArrowCount * 4);

          if (!bestLocal || score > bestLocal.score) {
            bestLocal = { score, level: candLevel, gold, part, allArrowsActive, allWallsBounced };
          }
        }
      }
    }

    if (bestLocal) {
      const fp = `${bestLocal.level.rows}x${bestLocal.level.cols}|${bestLocal.level.scraps[0].id}|${bestLocal.gold.traceText}`;
      if (!seenKeys.has(fp)) {
        seenKeys.add(fp);
        found.push(bestLocal);
        found.sort((a, b) => b.score - a.score);
        if (found.length > maxKeep) found.length = maxKeep;
      }
    }
  }

  const ms = (performance.now() - tStart).toFixed(0);
  console.log(`[Slot 6.4 Oculus] scanned=${boards} boards in ${ms}ms | goldChecked=${evaluatedGold} | kept=${found.length}`);
  return found;
}

// ---------------------------------------------------------------------------
// SLOT 6.5 MINER: ch6-05-revolver (5x6, 2 Blinks, opaque P3, 4 arrows, target vacate)
// ---------------------------------------------------------------------------
function discoverSlot65({ boards = 45000, seed = 65001, maxKeep = 25 } = {}) {
  const rng = mulberry32(seed);
  const rows = 5;
  const cols = 6;
  const scraps = [makeOpaqueScrap('P3')];
  const placements = getPrecomputedPlacements(rows, cols, scraps);
  const allCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) allCells.push([r, c]);
  }

  const found = [];
  const seenKeys = new Set();
  let evaluatedGold = 0;
  const tStart = performance.now();

  for (let iter = 0; iter < boards; iter++) {
    const wallCount = rng() < 0.55 ? 0 : rng() < 0.9 ? 1 : 2;
    const chosen = shuffle(rng, allCells);
    const walls = [];
    let cursor = 0;
    while (walls.length < wallCount && cursor < chosen.length) {
      const [wr, wc] = chosen[cursor++];
      if ((wr === 0 || wr === rows - 1) && (wc === 0 || wc === cols - 1)) continue;
      walls.push([wr, wc]);
    }
    const arrowCoords = chosen.slice(cursor, cursor + 4);
    const allowCCW = rng() < 0.35;
    const ccwIdx = allowCCW ? Math.floor(rng() * 4) : -1;

    const arrows = assignArrowIds(
      arrowCoords.map(([r, c], i) => ({
        r,
        c,
        dir: pick(rng, validInwardDirs(r, c, rows, cols)),
        turn: i === ccwIdx ? 'CCW' : 'CW',
        color: 'black',
      }))
    );

    const baseLevel = {
      id: 'ch6-revolver-tmp',
      chapter: 6,
      title: 'Revolver',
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

    const [initLo] = arrowsToMask2(arrows, cols);

    // Blink 1
    const b1WinMasks = [];
    const b1Frontier = new Map();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (!anyArrowAwake2(arrows, cols, p)) continue;
      const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      const [mLo] = arrowsToMask2(res.finalArrows, cols);
      b1WinMasks.push(mLo);
      const h = hashArrows(res.finalArrows);
      let bucket = b1Frontier.get(h);
      if (!bucket) {
        bucket = { arrows: res.finalArrows, mask: mLo, count: 0, sampleRes: res, samplePlacement: p.anchors };
        b1Frontier.set(h, bucket);
      }
      bucket.count++;
    }
    if (b1Frontier.size < 6) continue;

    // Blink 2
    const b2Records = [];
    for (const b1 of b1Frontier.values()) {
      for (let j = 0; j < placements.length; j++) {
        const p = placements[j];
        if (!anyArrowAwake2(b1.arrows, cols, p)) continue;
        const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
        if (res.status !== 'SETTLED' || res.ticks === 0) continue;
        const [mLo] = arrowsToMask2(res.finalArrows, cols);
        b2Records.push({ mask: mLo, prefCount: b1.count, b1, b2Res: res, b2Placement: p.anchors });
      }
    }
    if (b2Records.length < 15) continue;

    const seenTargets = new Set();
    let bestLocal = null;

    for (let rIdx = 0; rIdx < b2Records.length; rIdx++) {
      const rec = b2Records[rIdx];
      if (rec.prefCount !== 1) continue;
      const b1Ev = rec.b1.sampleRes.events;
      const b2Ev = rec.b2Res.events;
      if (b1Ev.length === 0 || b2Ev.length === 0) continue;
      const totalTicks = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
      if (totalTicks < 5 || totalTicks > 8) continue;

      // Must overlap at least 1 starting arrow cell where the original arrow vacated!
      // Compute mask of cells that were occupied at T0 by some arrow i, are STILL occupied at end of B2,
      // AND arrow i itself moved to a DIFFERENT cell (true vacate & reclaim!)
      let vacatedReclaimedMask = 0;
      const finalArrows = rec.b2Res.finalArrows;
      for (let i = 0; i < arrows.length; i++) {
        const a0 = arrows[i];
        const af = finalArrows[i];
        if (af.r !== a0.r || af.c !== a0.c) {
          const startBit = 1 << (a0.r * cols + a0.c);
          if (rec.mask & startBit) {
            vacatedReclaimedMask |= startBit;
          }
        }
      }
      if (vacatedReclaimedMask === 0) continue;

      const indices = mask2Indices(rec.mask, 0);
      for (const k of [2, 3]) {
        const subsets = getSubsetsOfSizeIndices(indices, k);
        for (const [tMask] of subsets) {
          if (seenTargets.has(tMask)) continue;
          seenTargets.add(tMask);

          // Must include at least 1 truly vacated & reclaimed pre-filled target!
          if ((tMask & vacatedReclaimedMask) === 0) continue;
          // Cannot have ALL targets pre-filled at T0
          if ((initLo & tMask) === tMask) continue;

          // 0 1-blink bypasses
          let bypassed = false;
          for (let b = 0; b < b1WinMasks.length; b++) {
            if ((b1WinMasks[b] & tMask) === tMask) {
              bypassed = true;
              break;
            }
          }
          if (bypassed) continue;

          // Uniqueness + near-miss + freshNearMissRatio
          let raw = 0;
          let nm = 0;
          let freshNm = 0;
          for (let q = 0; q < b2Records.length; q++) {
            const other = b2Records[q];
            const inter = other.mask & tMask;
            if (inter === tMask) {
              raw += other.prefCount;
              if (raw > 1) break;
            } else if (popcount30(inter) === k - 1) {
              nm += other.prefCount;
              if (popcount30(other.b1.mask & tMask) < k - 1) {
                freshNm += other.prefCount;
              }
            }
          }
          if (raw !== 1 || nm < 12 || freshNm / nm < 0.75) continue;

          const targets = mask2ToTargets(tMask, 0, cols);
          const candLevel = { ...baseLevel, targets };
          const bp = [rec.b1.samplePlacement, rec.b2Placement];
          const sim = simulateLevel(candLevel, { blinkPlacements: bp, recordFrames: true });
          if (!sim.won) continue;
          if (detectSilentChainBlocks(sim).length > 0) continue;

          const part = getAllParticipatingArrowIds(sim);
          if (allowCCW && part.ccwTurned.size === 0) continue;
          if (part.moved.size < 3) continue; // Revolver: at least 3 of 4 arrows should move!

          // Instant S3 rejection on winning placements
          const s3Lvl = makeS3Variant(candLevel);
          const s3b1 = simulateBlink(s3Lvl, arrows, bp[0], { recordFrames: false });
          if (s3b1.status === 'SETTLED' && s3b1.ticks > 0) {
            const s3b1ThenB2 = simulateBlink(candLevel, s3b1.finalArrows, bp[1], { recordFrames: false });
            if (s3b1ThenB2.won) continue;
          }
          const s3b2 = simulateBlink(s3Lvl, rec.b1.arrows, bp[1], { recordFrames: false });
          if (s3b2.status === 'SETTLED' && s3b2.ticks > 0 && s3b2.won) continue;

          evaluatedGold++;
          candLevel.requiredEvents = [];
          const prelim = solveLevel(candLevel);
          if (prelim.rawSolutions !== 1 || prelim.uniqueEffectiveSolutions !== 1) continue;
          candLevel.requiredEvents = canonicalEvents(prelim.eventsHit);

          const gold = evaluateGoldCandidate(candLevel);
          if (
            gold.status !== 'PASS' ||
            gold.warnings.length > 0 ||
            gold.rawSolutions !== 1 ||
            gold.uniqueEffectiveSolutions !== 1 ||
            gold.redundantPieces.length > 0 ||
            gold.minTicks < 5 ||
            gold.maxTicks > 8 ||
            gold.decorativeWalls.length > 0 ||
            gold.silentChainBlocks.length > 0 ||
            !gold.keyholeAblation?.pass ||
            !gold.eventsHit.includes('MULTI_BLINK_REQUIRED') ||
            gold.couplingDepth < 3 ||
            gold.nearMissCount < 12 ||
            gold.doubleBlinkMetrics.uniqB1 < 6 ||
            gold.doubleBlinkMetrics.freshNearMissRatio < 0.75 ||
            gold.doubleBlinkMetrics.b1Events.length < 1 ||
            gold.doubleBlinkMetrics.b2Events.length < 1
          ) {
            continue;
          }
          if (allowCCW && !gold.ccwAblation?.strictCCW) continue;

          const preFilledCount = popcount30(initLo & tMask);
          const vacatedCount = popcount30(vacatedReclaimedMask & tMask);
          const allArrowsActive = part.active.size === 4;
          const allWallsBounced = walls.every(([wr, wc]) => part.wallBounced.has(`${wr},${wc}`));

          const score =
            gold.couplingDepth * 18 +
            vacatedCount * 16 +
            Math.min(gold.nearMissCount, 40) * 1.4 +
            gold.doubleBlinkMetrics.uniqB1 * 3.0 +
            gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
            (gold.movedArrowCount === 4 ? 18 : 6) +
            (allArrowsActive ? 14 : 0) +
            (walls.length === 0 ? 14 : allWallsBounced ? 6 : 0) +
            (gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 12 : 0) +
            (gold.eventsHit.includes('CLASH_HEAD_ON') || gold.eventsHit.includes('CLASH_CONVERGE') ? 14 : 0) +
            (gold.ccwAblation?.strictCCW ? 12 : 0) +
            (targets.length === 3 ? 10 : 0);

          if (!bestLocal || score > bestLocal.score) {
            bestLocal = {
              score,
              level: candLevel,
              gold,
              part,
              preFilledCount,
              vacatedCount,
              allArrowsActive,
              allWallsBounced,
            };
          }
        }
      }
    }

    if (bestLocal) {
      const fp = `${bestLocal.level.targets.length}|${bestLocal.gold.traceText}`;
      if (!seenKeys.has(fp)) {
        seenKeys.add(fp);
        found.push(bestLocal);
        found.sort((a, b) => b.score - a.score);
        if (found.length > maxKeep) found.length = maxKeep;
      }
    }
  }

  const ms = (performance.now() - tStart).toFixed(0);
  console.log(`[Slot 6.5 Revolver] scanned=${boards} boards in ${ms}ms | goldChecked=${evaluatedGold} | kept=${found.length}`);
  return found;
}

// ---------------------------------------------------------------------------
// SLOT 6.9 MINER: ch6-09-darkroom (5x5, 2 Blinks, Colored P3 + contrasting H3/V3, <=20k space)
// ---------------------------------------------------------------------------
function discoverSlot69({ boards = 4000, seed = 69001, maxKeep = 25 } = {}) {
  const rng = mulberry32(seed);
  const rows = 5;
  const cols = 5;
  const stripShapes = ['H3', 'V3']; // 15 anchors * 9 P3 anchors = 135 -> 135^2 = 18,225 <= 20,000!
  const allCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) allCells.push([r, c]);
  }

  const arrowMixes = [
    ['black', 'red', 'blue'],
    ['black', 'red', 'blue'],
    ['black', 'red', 'blue'],
    ['black', 'black', 'red'],
    ['black', 'black', 'blue'],
    ['black', 'red', 'red'],
    ['black', 'blue', 'blue'],
    ['black', 'red', 'blue', 'red'],
    ['black', 'red', 'blue', 'blue'],
  ];

  const found = [];
  const seenKeys = new Set();
  let evaluatedGold = 0;
  const tStart = performance.now();

  for (let iter = 0; iter < boards; iter++) {
    const p3Kind = rng() < 0.5 ? 'red' : 'blue';
    const stripKind = p3Kind === 'red' ? 'blue' : 'red';
    const stripShape = pick(rng, stripShapes);
    const scraps = [makeGelScrap(p3Kind, 'P3'), makeGelScrap(stripKind, stripShape)];
    const placements = getPrecomputedPlacements(rows, cols, scraps);

    const mix = pick(rng, arrowMixes);
    const numArrows = mix.length;
    const wallCount = rng() < 0.65 ? 0 : 1;

    const chosen = shuffle(rng, allCells);
    const walls = [];
    let cursor = 0;
    while (walls.length < wallCount && cursor < chosen.length) {
      const [wr, wc] = chosen[cursor++];
      if ((wr === 0 || wr === rows - 1) && (wc === 0 || wc === cols - 1)) continue;
      walls.push([wr, wc]);
    }
    const arrowCoords = chosen.slice(cursor, cursor + numArrows);
    const allowCCW = rng() < 0.25;
    const ccwIdx = allowCCW ? Math.floor(rng() * numArrows) : -1;

    const arrows = assignArrowIds(
      arrowCoords.map(([r, c], i) => ({
        r,
        c,
        dir: pick(rng, validInwardDirs(r, c, rows, cols)),
        turn: i === ccwIdx ? 'CCW' : 'CW',
        color: mix[i],
      }))
    );

    const baseLevel = {
      id: 'ch6-darkroom-tmp',
      chapter: 6,
      title: 'Darkroom',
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

    const [initLo] = arrowsToMask2(arrows, cols);

    // Blink 1
    const b1WinMasks = [];
    const b1Frontier = new Map();
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      if (!anyArrowAwake2(arrows, cols, p)) continue;
      const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      const [mLo] = arrowsToMask2(res.finalArrows, cols);
      b1WinMasks.push(mLo);
      const h = hashArrows(res.finalArrows);
      let bucket = b1Frontier.get(h);
      if (!bucket) {
        bucket = {
          arrows: res.finalArrows,
          mask: mLo,
          count: 0,
          sampleRes: res,
          samplePlacement: p.anchors,
          hasOverlap: res.hasScrapOverlap,
        };
        b1Frontier.set(h, bucket);
      }
      bucket.count++;
    }
    if (b1Frontier.size < 6) continue;

    // Blink 2
    const b2Records = [];
    for (const b1 of b1Frontier.values()) {
      for (let j = 0; j < placements.length; j++) {
        const p = placements[j];
        if (!anyArrowAwake2(b1.arrows, cols, p)) continue;
        const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
        if (res.status !== 'SETTLED' || res.ticks === 0) continue;
        const [mLo] = arrowsToMask2(res.finalArrows, cols);
        b2Records.push({
          mask: mLo,
          prefCount: b1.count,
          b1,
          b2Res: res,
          b2Placement: p.anchors,
        });
      }
    }
    if (b2Records.length < 20) continue;

    const seenTargets = new Set();
    let bestLocal = null;

    for (let rIdx = 0; rIdx < b2Records.length; rIdx++) {
      const rec = b2Records[rIdx];
      if (rec.prefCount !== 1) continue;
      const b1Ev = rec.b1.sampleRes.events;
      const b2Ev = rec.b2Res.events;
      if (b1Ev.length === 0 || b2Ev.length === 0) continue;
      const totalTicks = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
      if (totalTicks < 5 || totalTicks > 8) continue;
      if (!rec.b1.hasOverlap && !rec.b2Res.hasScrapOverlap) continue;

      const merged = new Set([...b1Ev, ...b2Ev]);
      // Fast check: need >= 2 runtime events (with OVERLAP_REQUIRED + MULTI_BLINK_REQUIRED -> >= 4)
      if (merged.size < 2) continue;
      // Fast check: at least 1 logged optical event (since oppositeGelBrake can provide at most 1 more)
      const optLogCount =
        (merged.has('OPAQUE_POCKET_WAKE') ? 1 : 0) +
        (merged.has('SHARED_GEL_STATUE') ? 1 : 0) +
        (merged.has('SINGLE_GEL_BRAKE_BLACK') ? 1 : 0);
      if (optLogCount < 1) continue;

      const indices = mask2Indices(rec.mask, 0);
      const targetCounts = indices.length >= 3 ? [2, 3] : [2];

      for (const k of targetCounts) {
        if (k > indices.length) continue;
        const subsets = getSubsetsOfSizeIndices(indices, k);
        for (const [tMask] of subsets) {
          if (seenTargets.has(tMask)) continue;
          seenTargets.add(tMask);

          if ((initLo & tMask) === tMask) continue;

          // 0 1-blink bypasses
          let bypassed = false;
          for (let b = 0; b < b1WinMasks.length; b++) {
            if ((b1WinMasks[b] & tMask) === tMask) {
              bypassed = true;
              break;
            }
          }
          if (bypassed) continue;

          // Uniqueness + near-miss + freshNearMissRatio
          let raw = 0;
          let nm = 0;
          let freshNm = 0;
          for (let q = 0; q < b2Records.length; q++) {
            const other = b2Records[q];
            const inter = other.mask & tMask;
            if (inter === tMask) {
              raw += other.prefCount;
              if (raw > 1) break;
            } else if (popcount30(inter) === k - 1) {
              nm += other.prefCount;
              if (popcount30(other.b1.mask & tMask) < k - 1) {
                freshNm += other.prefCount;
              }
            }
          }
          if (raw !== 1 || nm < 12 || freshNm / nm < 0.75) continue;

          const targets = mask2ToTargets(tMask, 0, cols);
          const candLevel = { ...baseLevel, targets };
          const bp = [rec.b1.samplePlacement, rec.b2Placement];
          const sim = simulateLevel(candLevel, { blinkPlacements: bp, recordFrames: true });
          if (!sim.won) continue;
          if (detectSilentChainBlocks(sim).length > 0) continue;

          const oppBrakes = detectOppositeGelBrakes(candLevel, sim, bp);
          const optCount = optLogCount + (oppBrakes.length > 0 ? 1 : 0);
          if (optCount < 2) continue;

          const part = getAllParticipatingArrowIds(sim);
          if (allowCCW && part.ccwTurned.size === 0) continue;

          // Instant S3 rejection on winning placements
          const s3Lvl = makeS3Variant(candLevel);
          const s3b1 = simulateBlink(s3Lvl, arrows, bp[0], { recordFrames: false });
          if (s3b1.status === 'SETTLED' && s3b1.ticks > 0) {
            const s3b1ThenB2 = simulateBlink(candLevel, s3b1.finalArrows, bp[1], { recordFrames: false });
            if (s3b1ThenB2.won) continue;
          }
          const s3b2 = simulateBlink(s3Lvl, rec.b1.arrows, bp[1], { recordFrames: false });
          if (s3b2.status === 'SETTLED' && s3b2.ticks > 0 && s3b2.won) continue;

          // Instant single-scrap redundancy check on winning placements
          const noS0 = { ...candLevel, scraps: [scraps[1]] };
          if (simulateLevel(noS0, { blinkPlacements: [[bp[0][1]], [bp[1][1]]] }).won) continue;
          const noS1 = { ...candLevel, scraps: [scraps[0]] };
          if (simulateLevel(noS1, { blinkPlacements: [[bp[0][0]], [bp[1][0]]] }).won) continue;

          evaluatedGold++;
          candLevel.requiredEvents = [];
          const prelim = solveLevel(candLevel);
          if (prelim.rawSolutions !== 1 || prelim.uniqueEffectiveSolutions !== 1) continue;
          if (!prelim.requiresOverlap || !prelim.requiresMultiBlink) continue;
          if (prelim.redundantPieces.length > 0) continue;
          candLevel.requiredEvents = canonicalEvents(prelim.eventsHit);

          const gold = evaluateGoldCandidate(candLevel);
          if (
            gold.status !== 'PASS' ||
            gold.warnings.length > 0 ||
            gold.rawSolutions !== 1 ||
            gold.uniqueEffectiveSolutions !== 1 ||
            gold.redundantPieces.length > 0 ||
            gold.minTicks < 5 ||
            gold.maxTicks > 8 ||
            gold.decorativeWalls.length > 0 ||
            gold.silentChainBlocks.length > 0 ||
            !gold.keyholeAblation?.pass ||
            gold.opticalRulesFired.length < 2 ||
            !gold.eventsHit.includes('OVERLAP_REQUIRED') ||
            !gold.eventsHit.includes('MULTI_BLINK_REQUIRED') ||
            gold.couplingDepth < 4 ||
            gold.nearMissCount < 12 ||
            gold.doubleBlinkMetrics.uniqB1 < 6 ||
            gold.doubleBlinkMetrics.freshNearMissRatio < 0.75 ||
            gold.doubleBlinkMetrics.b1Events.length < 1 ||
            gold.doubleBlinkMetrics.b2Events.length < 1
          ) {
            continue;
          }
          if (allowCCW && !gold.ccwAblation?.strictCCW) continue;

          const allArrowsActive = part.active.size === arrows.length;
          const allWallsBounced = walls.every(([wr, wc]) => part.wallBounced.has(`${wr},${wc}`));
          const isTriColor =
            arrows.some((a) => a.color === 'black') &&
            arrows.some((a) => a.color === 'red') &&
            arrows.some((a) => a.color === 'blue');

          const score =
            gold.opticalRulesFired.length * 25 +
            gold.couplingDepth * 16 +
            Math.min(gold.nearMissCount, 80) * 0.6 +
            Math.min(gold.doubleBlinkMetrics.uniqB1, 30) * 1.5 +
            gold.doubleBlinkMetrics.freshNearMissRatio * 15 +
            (isTriColor ? 18 : 0) +
            (allArrowsActive ? 18 : 0) +
            (walls.length === 0 ? 14 : allWallsBounced ? 6 : 0) +
            (gold.movedArrowCount * 5) +
            (gold.ccwAblation?.strictCCW ? 12 : 0) +
            (targets.length === 3 ? 10 : 0);

          if (!bestLocal || score > bestLocal.score) {
            bestLocal = { score, level: candLevel, gold, part, isTriColor, allArrowsActive, allWallsBounced };
          }
        }
      }
    }

    if (bestLocal) {
      const fp = `${bestLocal.level.scraps.map((s) => s.id).join('+')}|${bestLocal.gold.traceText}`;
      if (!seenKeys.has(fp)) {
        seenKeys.add(fp);
        found.push(bestLocal);
        found.sort((a, b) => b.score - a.score);
        if (found.length > maxKeep) found.length = maxKeep;
      }
    }
  }

  const ms = (performance.now() - tStart).toFixed(0);
  console.log(`[Slot 6.9 Darkroom] scanned=${boards} boards in ${ms}ms | goldChecked=${evaluatedGold} | kept=${found.length}`);
  return found;
}

function printPool(slotLabel, pool, limit = 8) {
  console.log(`\n==================== ${slotLabel} (top ${Math.min(limit, pool.length)}) ====================`);
  for (let i = 0; i < Math.min(limit, pool.length); i++) {
    const { score, level, gold, preFilledCount, vacatedCount } = pool[i];
    const extra = [];
    if (gold.coverageMetrics) {
      extra.push(`wake=${gold.coverageMetrics.wakeExactWinSet}`, `minFree=${gold.coverageMetrics.minScrapFreedom}`);
    }
    if (gold.doubleBlinkMetrics) {
      extra.push(
        `uniqB1=${gold.doubleBlinkMetrics.uniqB1}`,
        `fresh=${(gold.doubleBlinkMetrics.freshNearMissRatio * 100).toFixed(0)}%`,
        `b1T=${gold.doubleBlinkMetrics.b1Ticks}`,
        `b2T=${gold.doubleBlinkMetrics.b2Ticks}`,
        `b1Ev=${gold.doubleBlinkMetrics.b1Events.join('+')}`,
        `b2Ev=${gold.doubleBlinkMetrics.b2Events.join('+')}`
      );
    }
    if (preFilledCount !== undefined) extra.push(`preFill=${preFilledCount}`, `vacated=${vacatedCount}`);
    if (gold.ccwAblation) extra.push(`CCW(strict=${gold.ccwAblation.strictCCW},turns=${gold.ccwAblation.ccwTurnsPerBlink})`);
    console.log(
      `#${i + 1} score=${score.toFixed(1)} | ${level.rows}x${level.cols} walls=${level.walls.length} arrows=${level.arrows.length} tgts=${level.targets.length} scraps=[${level.scraps.map((s) => s.id).join(',')}] | ticks=${gold.ticks} nm=${gold.nearMissCount} cd=${gold.couplingDepth} space=${gold.legalSpace} moved=${gold.movedArrowCount}/${gold.totalArrowCount}`
    );
    console.log(`   opt=[${gold.opticalRulesFired.join(', ')}] ev=[${gold.eventsHit.join(', ')}]`);
    console.log(`   ${extra.join(' | ')}`);
    console.log(`   sol: ${gold.placementText}`);
    console.log(`   trace: ${gold.traceText}`);
    console.log(`   levelJSON: ${JSON.stringify(level)}`);
  }
}

// ---------------------------------------------------------------------------
// Certified Round-1 Finalists (3 distinct Gold-tier candidates per slot = 12)
// Procedurally discovered by discoverSlot63/64/65/69 above and certified live.
// ---------------------------------------------------------------------------
const FINALIST_SPECS = [
  // ======================= SLOT 6.3: ch6-03-bifocal =======================
  {
    slot: 'ch6-03-bifocal',
    builderPitch:
      '0-wall 4-optical-rule Bifocal (all 4 optical rules fire: OPAQUE_POCKET_WAKE + SINGLE_GEL_BRAKE_BLACK + SHARED_GEL_STATUE + OPPOSITE_GEL_BRAKE). BlueT4_L bridges through RedP3’s center pupil turning [3,4] Blue-only; 4/4 arrows active, wakeExact=10, minScrapFreedom=3, nm=72, strictCCW, s3Sols=0.',
    level: {
      id: 'ch6-bifocal-r1a',
      chapter: 6,
      title: 'Bifocal',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 6,
      blinks: 1,
      walls: [],
      targets: [[1, 4], [3, 4]],
      arrows: [
        { id: 'K1', r: 2, c: 3, dir: 'R', turn: 'CCW', color: 'black' },
        { id: 'K2', r: 1, c: 3, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'R1', r: 3, c: 3, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'B1', r: 2, c: 5, dir: 'D', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'P3'), makeGelScrap('blue', 'T4_L')],
      intent:
        'Overlap RedP3@[2,3] and BlueT4_L@[1,3] so [2,3]–[2,4] form an opaque pocket while RedP3’s center pupil [3,4] becomes a Blue-only window: CCW K1 wakes in [2,3], bounces off B1@[2,5] onto Blue-only [1,4] (SINGLE_GEL_BRAKE_BLACK), while R1 trails behind, bounces off K2@[1,3] and B1@[2,5] (SHARED_GEL_STATUE), and brakes inside the Blue-only pupil [3,4] (OPPOSITE_GEL_BRAKE).',
      expectedTrap:
        'Leaving target [3,4] uncovered fails to wake K1 or strands R1; placing BlueT4_L without bridging RedP3’s pupil wakes B1 or lets R1 overshoot [3,4].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-03-bifocal',
    builderPitch:
      '0-wall tri-color CLASH_HEAD_ON + CLASH_PARALLEL Bifocal: K1 (CW) and B1 (CCW) clash parallel on T1 inside the BlueP3 ∩ RedT4_L seam, dropping B1 straight into the Red-only center pupil [2,3] (OPPOSITE_GEL_BRAKE) while K1 rides the opaque column to bounce off R1@[0,4]. 3/3 active, wakeExact=12, minScrapFreedom=3, nm=79, strictCCW, s3Sols=0.',
    level: {
      id: 'ch6-bifocal-r1b',
      chapter: 6,
      title: 'Bifocal',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 6,
      blinks: 1,
      walls: [],
      targets: [[1, 5], [2, 3]],
      arrows: [
        { id: 'K1', r: 3, c: 4, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'R1', r: 0, c: 4, dir: 'R', turn: 'CW', color: 'red' },
        { id: 'B1', r: 3, c: 3, dir: 'R', turn: 'CCW', color: 'blue' },
      ],
      scraps: [makeGelScrap('blue', 'P3'), makeGelScrap('red', 'T4_L')],
      intent:
        'Overlap BlueP3@[1,2] and RedT4_L@[1,3] to build a vertical opaque seam along column 4 and a Red-only center pupil at [2,3]: K1 (CW) and B1 (CCW) clash head-on in parallel on tick 1 so both pivot up—B1 brakes immediately inside Red-only pupil [2,3] (OPPOSITE_GEL_BRAKE) while K1 climbs to bounce off frozen R1@[0,4] onto [1,5].',
      expectedTrap:
        'Trying to leave [2,3] lit instead of Red-only prevents RedT4_L from overlapping column 4 to carry K1 up to R1@[0,4], stranding K1 early.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'CLASH_HEAD_ON',
        'CLASH_PARALLEL',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-03-bifocal',
    builderPitch:
      '0-wall 7-tick Lit-Pupil Statue Bifocal with classic RedS2 (2x2): BlueP3@[3,1] centers its lit cutout directly over Blue B2@[4,2], pinning B2 frozen as an interior statue while B1 (CCW) and R1 wake through the BlueP3 ∩ RedS2 seam. Fires 3 optical rules + EARLY_FREEZE_STATUE, 4/4 active, wakeExact=7, minScrapFreedom=3, nm=57, strictCCW, s3Sols=0.',
    level: {
      id: 'ch6-bifocal-r1c',
      chapter: 6,
      title: 'Bifocal',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 6,
      blinks: 1,
      walls: [],
      targets: [[2, 3], [5, 3]],
      arrows: [
        { id: 'K1', r: 3, c: 4, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'B1', r: 3, c: 2, dir: 'R', turn: 'CCW', color: 'blue' },
        { id: 'B2', r: 4, c: 2, dir: 'D', turn: 'CW', color: 'blue' },
        { id: 'R1', r: 4, c: 4, dir: 'L', turn: 'CW', color: 'red' },
      ],
      scraps: [makeGelScrap('blue', 'P3'), makeGelScrap('red', 'S2')],
      intent:
        'Center BlueP3@[3,1]’s lit pupil on B2@[4,2] to keep B2 frozen as a statue while overlapping RedS2@[3,3] to form a 2-cell opaque seam: CCW B1 bounces off K1@[3,4] up onto [2,3], while R1 rebounds off pupil-pinned B2@[4,2], early-frozen B1@[2,3], and shared-gel K1@[3,4] before braking on Blue-only [5,3] (OPPOSITE_GEL_BRAKE).',
      expectedTrap:
        'Shifting BlueP3 so B2@[4,2] is covered wakes B2 and destroys the interior rebound bumper; pulling RedS2 off column 3 breaks the opaque seam needed to carry R1 up to B1.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'OVERLAP_REQUIRED',
      ],
    },
  },

  // ======================= SLOT 6.4: ch6-04-oculus ========================
  {
    slot: 'ch6-04-oculus',
    builderPitch:
      'Dual-pupil cd=5 BlueP3 Oculus with dualBlinkCCW (b1CwSols=0 & b2CwSols=0) and 100% fresh near-misses! B1 brakes B1 inside pupil [1,4] as an EARLY_FREEZE_STATUE for CCW B3; B2 brakes B2 inside pupil [1,1] while B3 bounces off frozen Red R1@[2,0] (SHARED_GEL_STATUE) to [3,1]. Single-gel optical theorem: with one movable colored P3 and no contrasting gel, SHARED_GEL_STATUE (+ selective color wake/freeze) is the sole engine-possible optical rule (Slot 6.9 Darkroom adds the contrasting strip). 4/4 active, b1AsS3=0 & b2AsS3=0, 0 decWalls.',
    level: {
      id: 'ch6-oculus-r1a',
      chapter: 6,
      title: 'Oculus',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[2, 5]],
      targets: [[1, 1], [1, 4], [3, 1]],
      arrows: [
        { id: 'B1', r: 1, c: 5, dir: 'L', turn: 'CW', color: 'blue' },
        { id: 'B2', r: 0, c: 1, dir: 'D', turn: 'CW', color: 'blue' },
        { id: 'B3', r: 2, c: 3, dir: 'R', turn: 'CCW', color: 'blue' },
        { id: 'R1', r: 2, c: 0, dir: 'D', turn: 'CW', color: 'red' },
      ],
      scraps: [makeGelScrap('blue', 'P3')],
      intent:
        'Move a single BlueP3 keyhole across two Blinks: on Blink 1 (BlueP3@[0,3]), B1 brakes inside lit pupil [1,4] as an early-freeze statue while CCW B3 bounces off wall [2,5] and B1 across to [2,2]; on Blink 2 (BlueP3@[0,0]), B2 brakes inside lit pupil [1,1] while B3 bounces off Red statue R1@[2,0] under the Blue rim (SHARED_GEL_STATUE) onto [3,1].',
      expectedTrap:
        'Trying to solve B2 on Blink 1 leaves B3 stranded on the right half; forgetting R1 stays frozen inside BlueP3’s rim hides the Blink 2 shared-gel rebound onto [3,1].',
      requiredEvents: [
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'WALL_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-04-oculus',
    builderPitch:
      '0-wall 5-tick dual-pupil RedP3 Oculus (both targets sit dead-center inside the B1 & B2 lit pupils!): B1 uses Blue B1@[4,2] as a SHARED_GEL_STATUE to bounce CCW R3 into pupil [3,1]; B2 triggers a crisp CLASH_CONVERGE dropping R1 into pupil [3,3]. Single-gel optical theorem: with one colored P3 and no contrasting gel, SHARED_GEL_STATUE is the sole engine-possible optical rule. cd=4, nm=14, uniqB1=7, fresh=79%, strictCCW, 4/4 active, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-oculus-r1b',
      chapter: 6,
      title: 'Oculus',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[3, 1], [3, 3]],
      arrows: [
        { id: 'R1', r: 2, c: 2, dir: 'R', turn: 'CW', color: 'red' },
        { id: 'R2', r: 3, c: 4, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'R3', r: 4, c: 0, dir: 'R', turn: 'CCW', color: 'red' },
        { id: 'B1', r: 4, c: 2, dir: 'U', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'P3')],
      intent:
        'Zero-wall dual-pupil RedP3 Oculus: on Blink 1 (RedP3@[2,0]), R1 stages to [2,3] while CCW R3 bounces off Blue statue B1@[4,2] under the Red rim (SHARED_GEL_STATUE) straight up into lit pupil [3,1]; on Blink 2 (RedP3@[2,2]), R1 and R2 converge-clash at [2,4] so R1 drops directly into lit pupil [3,3].',
      expectedTrap:
        'Trying to wake R1 and R2 on Blink 1 without first staging R1 to [2,3] misses the convergence clash needed to turn R1 downward into [3,3].',
      requiredEvents: [
        'SHARED_GEL_STATUE',
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-04-oculus',
    builderPitch:
      '0-wall pure-CW RedP3 Oculus with Charcoal K1 statue & double CLASH_CONVERGE in Blink 1! B1 (RedP3@[0,2]) chains two consecutive CLASH_CONVERGE turns to brake R3 inside lit pupil [1,3]; B2 (RedP3@[1,1]) sends R1 to [4,2] while R3 bounces off Charcoal K1@[3,3] under Red rim (SHARED_GEL_STATUE) into lit pupil [2,2]. Single-gel optical theorem: SHARED_GEL_STATUE is the sole engine-possible optical rule under a single colored gel. cd=4, ticks=6(3+3), uniqB1=7, nm=12, fresh=75%, 4/4 active, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-oculus-r1c',
      chapter: 6,
      title: 'Oculus',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[2, 2], [4, 2]],
      arrows: [
        { id: 'R1', r: 1, c: 2, dir: 'R', turn: 'CW', color: 'red' },
        { id: 'R2', r: 1, c: 4, dir: 'L', turn: 'CW', color: 'red' },
        { id: 'R3', r: 0, c: 2, dir: 'R', turn: 'CW', color: 'red' },
        { id: 'K1', r: 3, c: 3, dir: 'U', turn: 'CW', color: 'black' },
      ],
      scraps: [makeGelScrap('red', 'P3')],
      intent:
        'Pure-CW zero-wall RedP3 Oculus with Charcoal bumper K1: on Blink 1 (RedP3@[0,2]), R1 and R2 converge-clash at [1,3], then R2 and R3 converge-clash at [0,4], sending R1 down to [3,2] and parking R3 inside lit pupil [1,3]; on Blink 2 (RedP3@[1,1]), R1 finishes on [4,2] while R3 rebounds off Charcoal K1@[3,3] under the Red rim (SHARED_GEL_STATUE) into lit pupil [2,2].',
      expectedTrap:
        'Trying to turn R1 downward without the Blink 1 double convergence fails to position R3 inside [1,3] for the Blink 2 Charcoal-statue rebound.',
      requiredEvents: [
        'SHARED_GEL_STATUE',
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },

  // ======================= SLOT 6.5: ch6-05-revolver ======================
  {
    slot: 'ch6-05-revolver',
    builderPitch:
      '0-wall pure-CW 4/4-moving Revolver with true chamber rotation! Pre-filled B@[3,2] and C@[3,3] clash head-on in B1: B vacates [3,2] onto [4,2], C pops into lit pupil [2,3] (target), and D clears to [1,1]; in B2 P3@[0,0] pins D inside lit pupil [1,1] while A bounces off C@[2,3] to reclaim B’s vacated [3,2]. ticks=6(3+3), uniqB1=9, nm=13, fresh=85%, 4/4 moved, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-revolver-r1a',
      chapter: 6,
      title: 'Revolver',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[2, 3], [3, 2], [4, 2]],
      arrows: [
        { id: 'A', r: 2, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'B', r: 3, c: 2, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'C', r: 3, c: 3, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'D', r: 1, c: 4, dir: 'L', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        'Zero-wall 4-arrow Revolver chamber rotation: on Blink 1 (P3@[1,2]), pre-filled B@[3,2] and C@[3,3] clash head-on—B vacates [3,2] down onto [4,2], C steps up into lit pupil [2,3], and D glides left to [1,1]; on Blink 2 (P3@[0,0]), D stays safely frozen inside lit pupil [1,1] while A rebounds off C@[2,3] straight down to reclaim vacated [3,2].',
      expectedTrap:
        'Leaving pre-filled B frozen on [3,2] blocks [4,2] with no other arrow able to reach column 2’s bottom target; forgetting D must park inside Blink 2’s pupil sends D crashing off-board.',
      requiredEvents: [
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-05-revolver',
    builderPitch:
      '4/4-moving Revolver with high near-miss tension (nm=19, uniqB1=8, ticks=6(3+3))! Pre-filled B@[2,2] vacates upward in B1 while A finishes on [4,3] and D wall-bounces into lit pupil [3,1]; in B2 B finishes on [0,2] while C and D converge-clash to drop C straight into lit pupil [2,2], reclaiming B’s vacated target! 0 decWalls, 4/4 moved, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-revolver-r1b',
      chapter: 6,
      title: 'Revolver',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[2, 0]],
      targets: [[0, 2], [2, 2], [4, 3]],
      arrows: [
        { id: 'A', r: 4, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 2, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 1, c: 3, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'D', r: 4, c: 0, dir: 'U', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        '4/4-moving Revolver vacate-and-reclaim: on Blink 1 (P3@[2,0]), pre-filled B@[2,2] vacates up to [1,2], A glides onto [4,3], and D bounces off wall [2,0] into lit pupil [3,1]; on Blink 2 (P3@[1,1]), B finishes on [0,2] while C and D converge-clash at [3,3] so C turns left into lit pupil [2,2] to reclaim B’s vacated target.',
      expectedTrap:
        'Keeping pre-filled B pinned on [2,2] leaves [0,2] unreachable; waking C before D stages in pupil [3,1] misses the Blink 2 convergence clash needed to bend C onto [2,2].',
      requiredEvents: [
        'CLASH_CONVERGE',
        'WALL_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-05-revolver',
    builderPitch:
      'cd=4, 100%-fresh-near-miss Revolver! Pre-filled A@[2,3] vacates left in B1 while C & D converge-clash (C brakes in lit pupil [2,4], D bounces off B@[4,4] to [3,2]); in B2 P3@[1,2] shifts 1 cell left so A wall-bounces up onto [0,2] while C steps directly into lit pupil [2,3] to reclaim A’s vacated target! 4/4 active, cd=4, fresh=100%, ticks=7(4+3), nm=13, 0 decWalls, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-revolver-r1c',
      chapter: 6,
      title: 'Revolver',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[2, 1]],
      targets: [[0, 2], [2, 3]],
      arrows: [
        { id: 'A', r: 2, c: 3, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'B', r: 4, c: 4, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 2, c: 5, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'D', r: 3, c: 4, dir: 'R', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        'Sliding-pupil cd=4 Revolver: on Blink 1 (P3@[1,3]), pre-filled A@[2,3] vacates left to [2,2] while C and D converge-clash at [3,5]—C brakes inside lit pupil [2,4] while D rebounds off B@[4,4] to [3,2]; on Blink 2 (P3@[1,2]), A bounces off wall [2,1] up onto [0,2] while C steps left into lit pupil [2,3] to reclaim A’s vacated target.',
      expectedTrap:
        'Trying to keep A parked on [2,3] leaves no arrow aligned with wall [2,1] to climb column 2 to [0,2]; shifting P3 left too early misses C & D’s Blink 1 clash.',
      requiredEvents: [
        'CLASH_CONVERGE',
        'STATUE_BOUNCE',
        'WALL_BOUNCE',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },

  // ======================= SLOT 6.9: ch6-09-darkroom ======================
  {
    slot: 'ch6-09-darkroom',
    builderPitch:
      '0-wall 4-optical-rule cd=7 Darkroom magnum opus (space=18,225 <= 20,000, fresh=100%, nm=100, uniqB1=13)! Fires ALL 4 optical rules + EARLY_FREEZE_STATUE + vacate corridor: B1 wakes K1 in opaque pocket [4,2] to brake on Blue-only [4,1] while B2 bounces off early-frozen K1 into lit pupil [3,2]; B2 vacates B2 up into lit pupil [2,2] so R1 can bounce off B1@[2,0], cross the vacated opaque pocket [3,1]–[3,2], and brake on Blue-only [3,3] (OPPOSITE_GEL_BRAKE). 4/4 active, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-darkroom-r1a',
      chapter: 6,
      title: 'Darkroom',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 2], [3, 3], [4, 1]],
      arrows: [
        { id: 'K1', r: 4, c: 2, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'R1', r: 3, c: 0, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'B1', r: 2, c: 0, dir: 'U', turn: 'CW', color: 'blue' },
        { id: 'B2', r: 4, c: 3, dir: 'L', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('blue', 'P3'), makeGelScrap('red', 'H3')],
      intent:
        'Zero-wall 4-optical-rule Darkroom: on Blink 1 (BlueP3@[2,1], RedH3@[4,2]), K1 wakes in opaque pocket [4,2] and brakes on Blue-only [4,1] (SINGLE_GEL_BRAKE_BLACK) while B2 bounces off early-frozen K1 (SHARED_GEL_STATUE) into lit pupil [3,2]; on Blink 2 (BlueP3@[1,1], RedH3@[3,0]), B2 vacates [3,2] up into lit pupil [2,2] clearing the opaque corridor so R1 rebounds off B1@[2,0] and brakes on Blue-only [3,3] (OPPOSITE_GEL_BRAKE).',
      expectedTrap:
        'Waking R1 on Blink 1 before B2 reaches [3,2] leaves B2 unable to clear row 3; placing RedH3 without overlapping BlueP3 fails to wake K1 or carry R1 across [3,1]–[3,2].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'EARLY_FREEZE_STATUE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-09-darkroom',
    builderPitch:
      '0-wall minimalist tri-color (K1/R1/B1) 3/3-moving cd=7 Darkroom (space=18,225 <= 20,000, fresh=99%, nm=69) showcasing BOTH optical pupil modes! On B1 BlueH3 bridges across RedP3 turning pupil [3,1] Blue-only so K1 brakes inside the colored pupil (SINGLE_GEL_BRAKE_BLACK, b1AsS3=0); on B2 R1 & B1 CLASH_HEAD_ON so B1 glides to [4,4] while R1 bounces off K1@[3,1] (SHARED_GEL_STATUE) into lit pupil [2,2] (b2AsS3=0)!',
    level: {
      id: 'ch6-darkroom-r1b',
      chapter: 6,
      title: 'Darkroom',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 2], [3, 1], [4, 4]],
      arrows: [
        { id: 'K1', r: 3, c: 0, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'R1', r: 3, c: 3, dir: 'D', turn: 'CW', color: 'red' },
        { id: 'B1', r: 4, c: 3, dir: 'U', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'P3'), makeGelScrap('blue', 'H3')],
      intent:
        'Pure tri-color dual-mode pupil Darkroom: on Blink 1 (RedP3@[2,0], BlueH3@[3,0]), BlueH3 spans RedP3’s cutout making pupil [3,1] Blue-only so K1 wakes in opaque [3,0] and immediately brakes on [3,1] (SINGLE_GEL_BRAKE_BLACK); on Blink 2 (RedP3@[1,1], BlueH3@[4,1]), R1 and B1 clash head-on so B1 sails to [4,4] while R1 bounces off K1@[3,1] (SHARED_GEL_STATUE) straight up into lit pupil [2,2].',
      expectedTrap:
        'Trying to clash R1 and B1 on Blink 1 misses K1@[3,1] as the Blink 2 turning statue; forgetting BlueH3 through RedP3’s cutout leaves [3,1] Blue-only (not opaque) hides how K1 brakes after 1 step.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'CLASH_HEAD_ON',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch6-09-darkroom',
    builderPitch:
      '0-wall vertical-strip (BlueP3 + RedV3) 4-optical-rule cd=6 Darkroom (space=18,225 <= 20,000, fresh=100%, nm=85, uniqB1=12, ticks=5(2+3))! Reversed dual-mode pupil vs r1b: B1 uses lit pupil [1,3] to stage B1 while K1 climbs the vertical opaque seam to Blue-only [0,4]; B2 slices RedV3 vertically through BlueP3’s center turning pupil [2,2] Red-only so B1 rebounds off R1@[3,3] (SHARED_GEL_STATUE) directly into the Red-only pupil (OPPOSITE_GEL_BRAKE)! 4/4 active, b1AsS3=0 & b2AsS3=0.',
    level: {
      id: 'ch6-darkroom-r1c',
      chapter: 6,
      title: 'Darkroom',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 4], [2, 2], [4, 2]],
      arrows: [
        { id: 'K1', r: 2, c: 4, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'R1', r: 3, c: 3, dir: 'R', turn: 'CW', color: 'red' },
        { id: 'B1', r: 0, c: 3, dir: 'D', turn: 'CW', color: 'blue' },
        { id: 'R2', r: 3, c: 2, dir: 'D', turn: 'CW', color: 'red' },
      ],
      scraps: [makeGelScrap('blue', 'P3'), makeGelScrap('red', 'V3')],
      intent:
        'Vertical-strip 4-optical-rule Darkroom: on Blink 1 (BlueP3@[0,2], RedV3@[1,4]), B1 stages inside lit pupil [1,3] while K1 climbs the vertical opaque seam [2,4]→[1,4] to brake on Blue-only [0,4] (SINGLE_GEL_BRAKE_BLACK); on Blink 2 (BlueP3@[1,1], RedV3@[1,2]), RedV3 bisects BlueP3 turning pupil [2,2] Red-only—R2 exits to [4,2] while B1 rebounds off R1@[3,3] (SHARED_GEL_STATUE) into Red-only pupil [2,2] (OPPOSITE_GEL_BRAKE).',
      expectedTrap:
        'Trying to leave [2,2] lit on Blink 2 prevents RedV3 from waking R2@[3,2]; placing BlueP3 without its center on [1,3] on Blink 1 overshoots B1 past R1@[3,3].',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'SHARED_GEL_STATUE',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
];

function assertInvariant(cond, msg) {
  if (!cond) throw new Error(`INVARIANT FAILED: ${msg}`);
}

function certifyAndPackage(spec) {
  const { slot, builderPitch, level } = spec;
  const gold = evaluateGoldCandidate(level);

  // Common hard gates across ALL 4 Chapter 6 slots
  assertInvariant(gold.status === 'PASS', `${level.id}: status=${gold.status} [${gold.warnings.join('; ')}]`);
  assertInvariant(gold.warnings.length === 0, `${level.id}: warnings=[${gold.warnings.join('; ')}]`);
  assertInvariant(gold.rawSolutions === 1 && gold.uniqueEffectiveSolutions === 1, `${level.id}: sols=${gold.rawSolutions}/${gold.uniqueEffectiveSolutions}`);
  assertInvariant(gold.redundantPieces.length === 0, `${level.id}: redundant=[${gold.redundantPieces.join(',')}]`);
  assertInvariant(gold.legalSpace <= 65000, `${level.id}: legalSpace=${gold.legalSpace} > 65000`);
  assertInvariant(gold.minTicks >= 5 && gold.maxTicks <= 8, `${level.id}: ticks=${gold.minTicks}..${gold.maxTicks} outside 5..8`);
  assertInvariant(gold.decorativeWalls.length === 0, `${level.id}: decorativeWalls=${JSON.stringify(gold.decorativeWalls)}`);
  assertInvariant(gold.silentChainBlocks.length === 0, `${level.id}: silentChainBlocks=${JSON.stringify(gold.silentChainBlocks)}`);
  assertInvariant(gold.keyholeAblation?.pass === true, `${level.id}: keyholeAblation failed ${JSON.stringify(gold.keyholeAblation)}`);

  const sol = gold.audit.effectiveSolutions[0];
  const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const part = getAllParticipatingArrowIds(sim);
  assertInvariant(part.active.size === level.arrows.length, `${level.id}: only ${part.active.size}/${level.arrows.length} arrows participate`);

  let preFilledTargetsCount = null;
  let vacatedTargetsCount = null;

  // Slot-specific hard gates
  if (slot === 'ch6-03-bifocal') {
    assertInvariant(level.rows === 6 && level.cols === 6 && level.blinks === 1, `${level.id}: bad dims/blinks`);
    assertInvariant(gold.keyholeAblation.s3Sols === 0, `${level.id}: s3Sols=${gold.keyholeAblation.s3Sols}`);
    assertInvariant(gold.ccwAblation?.strictCCW === true && gold.ccwAblation.ccwTurnsPerBlink[0] >= 1, `${level.id}: strictCCW failed`);
    assertInvariant(gold.opticalRulesFired.length >= 2, `${level.id}: opticalRulesFired=${gold.opticalRulesFired.length}`);
    assertInvariant(gold.coverageMetrics.wakeExactWinSet >= 6, `${level.id}: wakeExactWinSet=${gold.coverageMetrics.wakeExactWinSet}`);
    assertInvariant(gold.coverageMetrics.minScrapFreedom >= 3, `${level.id}: minScrapFreedom=${gold.coverageMetrics.minScrapFreedom}`);
    assertInvariant(gold.nearMissCount >= 12, `${level.id}: nearMissCount=${gold.nearMissCount}`);
    assertInvariant(gold.couplingDepth >= 4, `${level.id}: couplingDepth=${gold.couplingDepth}`);
  } else {
    assertInvariant(level.blinks === 2, `${level.id}: expected 2 blinks`);
    assertInvariant(gold.keyholeAblation.b1AsS3 === 0 && gold.keyholeAblation.b2AsS3 === 0, `${level.id}: dual-blink keyhole ablation failed`);
    assertInvariant(gold.eventsHit.includes('MULTI_BLINK_REQUIRED'), `${level.id}: missing MULTI_BLINK_REQUIRED`);
    const db = gold.doubleBlinkMetrics;
    assertInvariant(db.singleBlinkPlacements <= 255, `${level.id}: singleBlinkPlacements=${db.singleBlinkPlacements}`);
    assertInvariant(db.uniqB1 >= 6, `${level.id}: uniqB1=${db.uniqB1}`);
    assertInvariant(gold.nearMissCount >= 12, `${level.id}: nm=${gold.nearMissCount}`);
    assertInvariant(db.freshNearMissRatio >= 0.75, `${level.id}: freshNearMissRatio=${db.freshNearMissRatio}`);
    assertInvariant(db.b1Events.length >= 1 && db.b2Events.length >= 1, `${level.id}: inactive blink events`);

    if (slot === 'ch6-04-oculus') {
      assertInvariant(level.rows === 5 && (level.cols === 5 || level.cols === 6), `${level.id}: bad dims`);
      assertInvariant(gold.eventsHit.includes('SHARED_GEL_STATUE'), `${level.id}: missing SHARED_GEL_STATUE`);
      assertInvariant(gold.couplingDepth >= 3, `${level.id}: couplingDepth=${gold.couplingDepth}`);
    } else if (slot === 'ch6-05-revolver') {
      assertInvariant(level.rows === 5 && level.cols === 6 && level.arrows.length === 4, `${level.id}: bad dims/arrows`);
      assertInvariant(gold.couplingDepth >= 3, `${level.id}: couplingDepth=${gold.couplingDepth}`);
      const tSet = new Set(level.targets.map(([r, c]) => `${r},${c}`));
      const preFilled = level.arrows.filter((a) => tSet.has(`${a.r},${a.c}`));
      const finalMap = new Map(sim.finalArrows.map((a) => [a.id, a]));
      const vacated = preFilled.filter((a) => {
        const fa = finalMap.get(a.id);
        return fa.r !== a.r || fa.c !== a.c;
      });
      preFilledTargetsCount = preFilled.length;
      vacatedTargetsCount = vacated.length;
      assertInvariant(preFilled.length >= 1 && vacated.length >= 1, `${level.id}: missing true target vacate`);
    } else if (slot === 'ch6-09-darkroom') {
      assertInvariant(level.rows === 5 && level.cols === 5, `${level.id}: bad dims`);
      assertInvariant(gold.legalSpace <= 20000, `${level.id}: legalSpace=${gold.legalSpace} > 20000`);
      assertInvariant(gold.opticalRulesFired.length >= 2, `${level.id}: opticalRulesFired=${gold.opticalRulesFired.length}`);
      assertInvariant(gold.eventsHit.includes('OVERLAP_REQUIRED'), `${level.id}: missing OVERLAP_REQUIRED`);
      assertInvariant(gold.couplingDepth >= 4, `${level.id}: couplingDepth=${gold.couplingDepth}`);
    }
  }

  const metrics = {
    rawSolutions: gold.rawSolutions,
    uniqueEffectiveSolutions: gold.uniqueEffectiveSolutions,
    legalSpace: gold.legalSpace,
    totalPlacements: gold.legalSpace,
    solutionRatio: gold.solutionRatio,
    ticks: gold.ticks,
    minTicks: gold.minTicks,
    maxTicks: gold.maxTicks,
    nearMissCount: gold.nearMissCount,
    couplingDepth: gold.couplingDepth,
    eventsHit: gold.eventsHit,
    opticalRulesFired: gold.opticalRulesFired,
    oppositeGelBrakesCount: gold.oppositeGelBrakes.length,
    keyholeAblation: gold.keyholeAblation,
    ccwAblation: gold.ccwAblation,
    decorativeWallsCount: gold.decorativeWalls.length,
    silentChainBlocksCount: gold.silentChainBlocks.length,
    redundantPieces: gold.redundantPieces,
    movedArrowCount: gold.movedArrowCount,
    activeArrowCount: part.active.size,
    totalArrowCount: gold.totalArrowCount,
    solveMs: gold.solveMs,
    ...(gold.coverageMetrics ? { coverageMetrics: gold.coverageMetrics } : {}),
    ...(gold.doubleBlinkMetrics ? { doubleBlinkMetrics: gold.doubleBlinkMetrics } : {}),
    ...(preFilledTargetsCount !== null ? { preFilledTargetsCount, vacatedTargetsCount } : {}),
  };

  return {
    ...level,
    _swarm: {
      slot,
      round: 1,
      builderPitch,
      metrics,
      placementText: gold.placementText,
      traceText: gold.traceText,
      asciiBoard: gold.asciiBoard,
    },
  };
}

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------
function parseArgs(argv) {
  const args = { discover: false, slot: 'all', boards: null, seed: null, dump: null, out: 'src/levels/_r1_ch6_keyhole.json' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--discover') args.discover = true;
    else if (argv[i] === '--slot' && argv[i + 1]) args.slot = argv[++i];
    else if (argv[i] === '--boards' && argv[i + 1]) args.boards = Number(argv[++i]);
    else if (argv[i] === '--seed' && argv[i + 1]) args.seed = Number(argv[++i]);
    else if (argv[i] === '--dump' && argv[i + 1]) args.dump = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.discover) {
  const dumpObj = {};
  if (args.slot === 'all' || args.slot === '6.3') {
    const p = discoverSlot63({ boards: args.boards || 25000, seed: args.seed || 63001 });
    printPool('SLOT 6.3 — ch6-03-bifocal', p, 10);
    dumpObj['6.3'] = p.map(({ score, level, gold }) => ({ score, level, gold: { ...gold, audit: undefined } }));
  }
  if (args.slot === 'all' || args.slot === '6.4') {
    const p = discoverSlot64({ boards: args.boards || 50000, seed: args.seed || 64001 });
    printPool('SLOT 6.4 — ch6-04-oculus', p, 10);
    dumpObj['6.4'] = p.map(({ score, level, gold }) => ({ score, level, gold: { ...gold, audit: undefined } }));
  }
  if (args.slot === 'all' || args.slot === '6.5') {
    const p = discoverSlot65({ boards: args.boards || 50000, seed: args.seed || 65001 });
    printPool('SLOT 6.5 — ch6-05-revolver', p, 10);
    dumpObj['6.5'] = p.map(({ score, level, gold }) => ({ score, level, gold: { ...gold, audit: undefined } }));
  }
  if (args.slot === 'all' || args.slot === '6.9') {
    const p = discoverSlot69({ boards: args.boards || 4000, seed: args.seed || 69001 });
    printPool('SLOT 6.9 — ch6-09-darkroom', p, 10);
    dumpObj['6.9'] = p.map(({ score, level, gold }) => ({ score, level, gold: { ...gold, audit: undefined } }));
  }
  if (args.dump) {
    fs.mkdirSync(path.dirname(args.dump), { recursive: true });
    fs.writeFileSync(args.dump, JSON.stringify(dumpObj, null, 2));
    console.log(`Dumped raw pools to ${args.dump}`);
  }
} else {
  const t0 = performance.now();
  const certified = FINALIST_SPECS.map((spec) => certifyAndPackage(spec));
  fs.writeFileSync(args.out, `${JSON.stringify(certified, null, 2)}\n`);
  const elapsed = (performance.now() - t0).toFixed(0);
  console.log(`\nCertified ${certified.length} Gold-tier Ch.6 Keyhole/Optics/Vacate candidates in ${elapsed}ms -> ${args.out}\n`);
  console.log('| ID | Slot | Board | Scraps | Space | Ticks | NM | CD | Opt | Keyhole | CCW | Extra |');
  console.log('|---|---|---|---|---:|---:|---:|---:|---:|---|---|---|');
  for (const lvl of certified) {
    const m = lvl._swarm.metrics;
    const kh = m.keyholeAblation.s3Sols !== undefined ? `s3=0` : `b1=0,b2=0`;
    const ccw = m.ccwAblation
      ? `strict(${m.ccwAblation.ccwTurnsPerBlink.join(',')})`
      : 'CW';
    const extra = m.coverageMetrics
      ? `wake=${m.coverageMetrics.wakeExactWinSet},minFree=${m.coverageMetrics.minScrapFreedom}`
      : `uB1=${m.doubleBlinkMetrics.uniqB1},fresh=${(m.doubleBlinkMetrics.freshNearMissRatio * 100).toFixed(0)}%${m.vacatedTargetsCount ? `,vac=${m.vacatedTargetsCount}` : ''}`;
    console.log(
      `| ${lvl.id} | ${lvl._swarm.slot} | ${lvl.rows}x${lvl.cols} w=${lvl.walls.length} ${lvl.arrows.length}a/${lvl.targets.length}t | ${lvl.scraps.map((s) => s.id).join('+')} | ${m.legalSpace} | ${m.ticks} | ${m.nearMissCount} | ${m.couplingDepth} | ${m.opticalRulesFired.length} | ${kh} | ${ccw} | ${extra} |`
    );
  }
}

