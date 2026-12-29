#!/usr/bin/env node
/**
 * BLINK— Chapter 6 Switcheroo Optics Miner (Slots 6.1 Refract & 6.2 Diopter)
 *
 * Mines verified Gold-tier candidates for:
 *   - Slot 6.1: ch6-01-refract ("Refract", 5x6, 3 mixed-color CW/CCW tray arrows, 2 overlapping pinned gels)
 *   - Slot 6.2: ch6-02-diopter ("Diopter", 6x6, 4 tray arrows with identical-arrow role ambiguity, 2 overlapping pinned gels)
 *
 * Uses src/engine.js, src/solver_core.js, and tools/gold_metrics.js exclusively — zero duplicated simulation logic.
 *
 * Usage:
 *   node tools/mine_ch6_switcheroo.js [--slot all|refract|diopter] [--seed 6001] [--trials 3000]
 *   node tools/mine_ch6_switcheroo.js --audit
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  computeVisibilityGrid,
  DIR_VECTORS,
  DIRS,
  isArrowHidden,
  isOpaquePocket,
  isValidScrapPlacement,
  simulateBlink,
  simulateLevel,
  singleGelColor,
} from '../src/engine.js';
import {
  arrowSignature,
  evaluateAudit,
  formatAsciiBoard,
  formatPlacement,
  formatTickTrace,
  getLegalArrowCells,
  solveLevel,
} from '../src/solver_core.js';
import {
  SHAPES,
  detectOppositeGelBrakes,
  detectSilentChainBlocks,
  evaluateGoldCandidate,
  mulberry32,
} from './gold_metrics.js';

// ============================================================================
// Clean Shape Library (matches humanScrapLabel in src/ui/render.js)
// ============================================================================
const GEL_SHAPES = {
  '2x2': SHAPES.S2,
  '2x3': SHAPES.R2x3,
  '3x2': SHAPES.R3x2,
  '3x3': SHAPES.S3,
  '2x4': [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [1, 1], [1, 2], [1, 3]],
  '4x2': [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1]],
  '3x4': [
    [0, 0], [0, 1], [0, 2], [0, 3],
    [1, 0], [1, 1], [1, 2], [1, 3],
    [2, 0], [2, 1], [2, 2], [2, 3],
  ],
  '4x3': [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
    [2, 0], [2, 1], [2, 2],
    [3, 0], [3, 1], [3, 2],
  ],
  L3: SHAPES.L3,
  L3_TL: SHAPES.L3_TL,
  L3_TR: SHAPES.L3_TR,
  L3_BR: SHAPES.L3_BR,
  T4: SHAPES.T4,
  T4_D: SHAPES.T4_D,
  T4_R: SHAPES.T4_R,
  T4_L: SHAPES.T4_L,
  Z4_H: SHAPES.Z4_H,
  S4_H: SHAPES.S4_H,
  Z4_V: SHAPES.Z4_V,
  S4_V: SHAPES.S4_V,
  L4_1: SHAPES.L4_1,
  L4_2: SHAPES.L4_2,
  L4_3: SHAPES.L4_3,
  L4_4: SHAPES.L4_4,
  Plus: SHAPES.Plus,
  P3: SHAPES.P3,
};

const REFRACT_SHAPE_KEYS = [
  '2x2', '2x3', '3x2', '3x3', 'L3', 'L3_TL', 'L3_TR', 'L3_BR',
  'T4', 'T4_D', 'T4_R', 'T4_L', 'Z4_H', 'S4_H', 'Z4_V', 'S4_V',
  'L4_1', 'L4_2', 'L4_3', 'L4_4', 'Plus', 'P3',
];

const DIOPTER_SHAPE_KEYS = [
  '3x3', '3x3', '2x4', '4x2', '3x4', '4x3', '2x3', '3x2', 'Plus', 'P3',
  'T4', 'T4_D', 'T4_R', 'T4_L', 'L4_1', 'L4_2', 'L4_3', 'L4_4',
];

function makePinnedScrap(kind, shapeKey, pinnedAt) {
  const prefix = kind === 'red' ? 'Red' : 'Blue';
  return {
    id: `${prefix}${shapeKey}`,
    kind,
    shape: GEL_SHAPES[shapeKey].map(([r, c]) => [r, c]),
    pinnedAt: [pinnedAt[0], pinnedAt[1]],
  };
}

function randInt(rng, lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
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

/**
 * Compute exact Switcheroo legalSpace analytically (matching solver_core.js symmetry breaking).
 * Note: identical trayArrows MUST be grouped adjacently!
 */
export function computeSwitcherooLegalSpace(level) {
  const N = getLegalArrowCells(level).length;
  const tray = level.trayArrows || [];
  if (tray.length > N) return 0;
  const sigs = tray.map(arrowSignature);
  // Group consecutive identical signatures
  let space = 1;
  let rem = N;
  let i = 0;
  while (i < sigs.length) {
    let j = i + 1;
    while (j < sigs.length && sigs[j] === sigs[i]) j++;
    const k = j - i;
    // C(rem, k)
    let comb = 1;
    for (let t = 0; t < k; t++) {
      comb = (comb * (rem - t)) / (t + 1);
    }
    space *= comb;
    rem -= k;
    i = j;
  }
  return Math.round(space);
}

/**
 * Canonical effective key matching src/solver_core.js lines 268-271.
 */
function effectiveKeyForArrows(placedArrows) {
  return placedArrows
    .map((a) => `${a.dir}:${a.turn || 'CW'}:${a.color || 'black'}@${a.r},${a.c}`)
    .sort()
    .join('|');
}

/**
 * Exact Switcheroo search delegating ALL simulation to src/engine.js.
 * Accelerated purely by the exact mathematical lower bound:
 *   Since switcheroo arrows cannot start on targets, an arrow frozen at T0 can never reach a target,
 *   so any winning placement MUST have at least `targets.length` arrows hidden (awake) at T0.
 */
export function fastSwitcherooSearch(
  level,
  { maxWins = 2, collectSolutions = false, recordUsedCells = false } = {}
) {
  const trayArrows = level.trayArrows || [];
  const legalCells = getLegalArrowCells(level);
  const targets = level.targets || [];
  const minAwake = targets.length;
  const K = trayArrows.length;
  if (K > legalCells.length) {
    return { rawSolutions: 0, solutions: [], visitedStates: 0 };
  }

  const pinnedPlacements = (level.scraps || []).map((s) => s.pinnedAt ?? null);
  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || [], pinnedPlacements);
  const sigs = trayArrows.map(arrowSignature);

  // Precompute which legalCells wake each trayArrow using engine.isArrowHidden
  const hiddenMask = trayArrows.map((ta) => {
    const mask = new Uint8Array(legalCells.length);
    const col = ta.color || 'black';
    for (let i = 0; i < legalCells.length; i++) {
      const [r, c] = legalCells[i];
      if (isArrowHidden(grid[r][c], col)) mask[i] = 1;
    }
    return mask;
  });

  const awakeCellLists = hiddenMask.map((mask) => {
    const list = [];
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) list.push(i);
    }
    return list;
  });

  const usedCellIdx = new Uint8Array(legalCells.length);
  const chosenIndices = new Int32Array(K);
  let rawSolutions = 0;
  let visitedStates = 0;
  const solutions = [];

  function dfs(idx, awakeSoFar) {
    if (rawSolutions >= maxWins) return;
    if (idx === K) {
      visitedStates++;
      const placedArrows = new Array(K);
      for (let i = 0; i < K; i++) {
        const ta = trayArrows[i];
        const [r, c] = legalCells[chosenIndices[i]];
        placedArrows[i] = {
          id: ta.id,
          r,
          c,
          dir: ta.dir,
          turn: ta.turn || 'CW',
          color: ta.color || 'black',
        };
      }
      const res = simulateBlink(level, placedArrows, pinnedPlacements, {
        recordFrames: collectSolutions && recordUsedCells,
      });
      if (res.won) {
        rawSolutions++;
        if (collectSolutions) {
          const effKey = effectiveKeyForArrows(placedArrows);
          let usedCells = null;
          if (recordUsedCells) {
            usedCells = new Set();
            for (const a of placedArrows) usedCells.add(`${a.r},${a.c}`);
            for (const f of res.frames || []) {
              for (const act of f.actions || []) {
                if (act.action === 'MOVE') usedCells.add(`${act.to[0]},${act.to[1]}`);
              }
            }
          }
          solutions.push({
            effectiveKey: effKey,
            placedArrows,
            ticks: res.ticks,
            events: res.events,
            usedCells,
          });
        }
      }
      return;
    }

    const remaining = K - idx;
    const mustBeAwake = awakeSoFar + remaining === minAwake;
    if (awakeSoFar + remaining < minAwake) return;

    const startCell = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosenIndices[idx - 1] + 1 : 0;

    if (mustBeAwake) {
      const list = awakeCellLists[idx];
      for (let k = 0; k < list.length; k++) {
        const cIdx = list[k];
        if (cIdx < startCell || usedCellIdx[cIdx]) continue;
        usedCellIdx[cIdx] = 1;
        chosenIndices[idx] = cIdx;
        dfs(idx + 1, awakeSoFar + 1);
        usedCellIdx[cIdx] = 0;
        if (rawSolutions >= maxWins) return;
      }
    } else {
      const mask = hiddenMask[idx];
      for (let cIdx = startCell; cIdx < legalCells.length; cIdx++) {
        if (usedCellIdx[cIdx]) continue;
        usedCellIdx[cIdx] = 1;
        chosenIndices[idx] = cIdx;
        dfs(idx + 1, awakeSoFar + mask[cIdx]);
        usedCellIdx[cIdx] = 0;
        if (rawSolutions >= maxWins) return;
      }
    }
  }

  dfs(0, 0);
  return { rawSolutions, solutions, visitedStates };
}

/**
 * Inspect pure frozen statues (STATUE_BOUNCE where the bumped statue arrow had hiddenAtT0 === false
 * and NEVER moved during the blink).
 */
export function detectPureFrozenStatues(level, placedArrows, sim) {
  const pinnedPlacements = (level.scraps || []).map((s) => s.pinnedAt ?? null);
  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || [], pinnedPlacements);
  const br = sim.blinkResults ? sim.blinkResults[0] : sim;

  const arrowById = new Map(placedArrows.map((a) => [a.id, a]));
  const hiddenAtT0 = new Map(
    placedArrows.map((a) => [a.id, isArrowHidden(grid[a.r][a.c], a.color || 'black')])
  );

  // Confirm moved ids from frames
  const movedIds = new Set();
  for (const f of br.frames || []) {
    for (const act of f.actions || []) {
      if (act.action === 'MOVE' || act.action === 'TURN') movedIds.add(act.id);
    }
  }

  const pureStatues = [];
  for (const ev of br.eventLog || []) {
    if (ev.event !== 'STATUE_BOUNCE') continue;
    const [moverId, statueId] = ev.arrows;
    if (hiddenAtT0.get(statueId) === false && !movedIds.has(statueId)) {
      const st = arrowById.get(statueId);
      const cell = grid[st.r][st.c];
      const gel = singleGelColor(cell);
      const sharedGel = (br.eventLog || []).some(
        (e) => e.tick === ev.tick && e.event === 'SHARED_GEL_STATUE' && e.arrows[0] === moverId && e.arrows[1] === statueId
      );
      pureStatues.push({
        tick: ev.tick,
        moverId,
        statueId,
        statueColor: st.color || 'black',
        cell: [st.r, st.c],
        surface: gel ? `${gel}-gel` : 'lit',
        sharedGel,
      });
    }
  }
  return pureStatues;
}

/**
 * Count distinct optical rules fired in a recorded single-blink simulation.
 */
function analyzeSingleSim(level, placedArrows, sim) {
  const silentChainBlocks = detectSilentChainBlocks(sim);
  const oppositeGelBrakes = detectOppositeGelBrakes(level, sim, null);
  const opticalRulesFired = [];
  if (sim.events.includes('OPAQUE_POCKET_WAKE')) opticalRulesFired.push('OPAQUE_POCKET_WAKE');
  if (sim.events.includes('SHARED_GEL_STATUE')) opticalRulesFired.push('SHARED_GEL_STATUE');
  if (sim.events.includes('SINGLE_GEL_BRAKE_BLACK')) opticalRulesFired.push('SINGLE_GEL_BRAKE_BLACK');
  if (oppositeGelBrakes.length > 0) opticalRulesFired.push('OPPOSITE_GEL_BRAKE');

  let ccwTurns = 0;
  const movedIds = new Set();
  const visitedCells = new Set();
  for (const a of placedArrows) visitedCells.add(`${a.r},${a.c}`);
  for (const f of sim.frames || []) {
    for (const act of f.actions || []) {
      if (act.action === 'TURN' && act.turn === 'CCW') ccwTurns++;
      if (act.action === 'MOVE' || act.action === 'TURN') movedIds.add(act.id);
      if (act.action === 'MOVE') visitedCells.add(`${act.to[0]},${act.to[1]}`);
    }
  }

  const bouncedWallKeys = new Set();
  for (const ev of sim.eventLog || []) {
    if (ev.event === 'WALL_BOUNCE') {
      bouncedWallKeys.add(`${ev.cell[0]},${ev.cell[1]}`);
    }
  }

  const pureStatues = detectPureFrozenStatues(level, placedArrows, sim);

  // Check both pinned scraps visited
  const unusedScraps = (level.scraps || []).filter((s) => {
    const [pr, pc] = s.pinnedAt;
    return !s.shape.some(([dr, dc]) => visitedCells.has(`${pr + dr},${pc + dc}`));
  });

  return {
    silentChainBlocks,
    oppositeGelBrakes,
    opticalRulesFired,
    ccwTurns,
    movedIds,
    visitedCells,
    bouncedWallKeys,
    pureStatues,
    unusedScraps,
  };
}

/**
 * Check board optical regions (excluding wall cells).
 */
function countOpticalRegions(rows, cols, scraps, walls) {
  const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
  const { grid } = computeVisibilityGrid(rows, cols, scraps, scraps.map((s) => s.pinnedAt));
  let opaque = 0;
  let redOnly = 0;
  let blueOnly = 0;
  let lit = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      const cell = grid[r][c];
      if (isOpaquePocket(cell)) opaque++;
      else if (cell.hasRed && !cell.hasBlue) redOnly++;
      else if (cell.hasBlue && !cell.hasRed) blueOnly++;
      else lit++;
    }
  }
  return { opaque, redOnly, blueOnly, lit, grid };
}

/**
 * Generate 2 overlapping pinned Red + Blue scraps on a rows x cols grid with clean optical regions.
 */
function samplePinnedGels(rng, rows, cols, shapeKeys, { minOpaque = 2, maxOpaque = 7, minApron = 2 } = {}) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const rKey = pick(rng, shapeKeys);
    const bKey = pick(rng, shapeKeys);
    const rShape = GEL_SHAPES[rKey];
    const bShape = GEL_SHAPES[bKey];

    const rAnchors = [];
    const bAnchors = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (isValidScrapPlacement(rows, cols, { shape: rShape }, [r, c])) rAnchors.push([r, c]);
        if (isValidScrapPlacement(rows, cols, { shape: bShape }, [r, c])) bAnchors.push([r, c]);
      }
    }
    if (!rAnchors.length || !bAnchors.length) continue;

    const rPin = pick(rng, rAnchors);
    const bPin = pick(rng, bAnchors);
    const scraps = [
      makePinnedScrap('red', rKey, rPin),
      makePinnedScrap('blue', bKey, bPin),
    ];
    const reg = countOpticalRegions(rows, cols, scraps, []);
    if (
      reg.opaque >= minOpaque &&
      reg.opaque <= maxOpaque &&
      reg.redOnly >= minApron &&
      reg.blueOnly >= minApron &&
      reg.lit >= 4
    ) {
      return { scraps, regions: reg };
    }
  }
  return null;
}

/**
 * Group tray arrows so identical signatures are always adjacent (required by solver_core.js symmetry breaking)
 * and assign clean IDs (K1/K2/K3, R1/R2/R3, B1/B2/B3).
 */
function canonicalizeTrayArrows(rawArrows) {
  const colorRank = { black: 0, red: 1, blue: 2 };
  const turnRank = { CW: 0, CCW: 1 };
  const dirRank = { U: 0, R: 1, D: 2, L: 3 };
  const sorted = [...rawArrows].sort((a, b) => {
    return (
      colorRank[a.color] - colorRank[b.color] ||
      turnRank[a.turn] - turnRank[b.turn] ||
      dirRank[a.dir] - dirRank[b.dir]
    );
  });
  const counts = { black: 0, red: 0, blue: 0 };
  const prefix = { black: 'K', red: 'R', blue: 'B' };
  return sorted.map((a) => {
    counts[a.color]++;
    return {
      id: `${prefix[a.color]}${counts[a.color]}`,
      dir: a.dir,
      turn: a.turn,
      color: a.color,
    };
  });
}

/**
 * Fast pre-audit checks (strictCCW, non-redundant pieces, opaque-ablation, scrap-ablation, all-walls-load-bearing).
 * Uses exact awake-pruned search — orders of magnitude faster than full evaluateGoldCandidate.
 */
function runFastPreAudit(level, intendedEffKey) {
  // 1. Legal space cap
  const legalSpace = computeSwitcherooLegalSpace(level);
  if (legalSpace === 0 || legalSpace > 65000) return { ok: false, reason: 'legalSpace' };

  // 2. Exact uniqueness check
  const uniq = fastSwitcherooSearch(level, { maxWins: 2, collectSolutions: true });
  if (uniq.rawSolutions !== 1 || uniq.solutions[0].effectiveKey !== intendedEffKey) {
    return { ok: false, reason: 'notUnique' };
  }

  // 3. Strict CCW check (all CW -> 0 solutions)
  const cwLevel = {
    ...level,
    trayArrows: level.trayArrows.map((a) => ({ ...a, turn: 'CW' })),
  };
  if (fastSwitcherooSearch(cwLevel, { maxWins: 1 }).rawSolutions > 0) {
    return { ok: false, reason: 'notStrictCCW' };
  }

  // 4. Redundant tray arrow check (removing any single arrow must yield 0 wins)
  const seenSigs = new Set();
  for (let i = 0; i < level.trayArrows.length; i++) {
    const sig = arrowSignature(level.trayArrows[i]);
    if (seenSigs.has(sig)) continue;
    seenSigs.add(sig);
    const subLvl = {
      ...level,
      trayArrows: level.trayArrows.filter((_, idx) => idx !== i),
    };
    if (fastSwitcherooSearch(subLvl, { maxWins: 1 }).rawSolutions > 0) {
      return { ok: false, reason: 'redundantArrow' };
    }
  }

  // 5. Wall ablation: EVERY wall must be load-bearing
  for (let i = 0; i < level.walls.length; i++) {
    const subLvl = {
      ...level,
      walls: level.walls.filter((_, idx) => idx !== i),
    };
    const subRes = fastSwitcherooSearch(subLvl, { maxWins: 2, collectSolutions: true });
    const sameUnique =
      subRes.rawSolutions === 1 && subRes.solutions[0].effectiveKey === intendedEffKey;
    if (sameUnique) {
      return { ok: false, reason: 'decorativeWall', wallIdx: i };
    }
  }

  // 6. Optical authenticity check: replacing red+blue gels with opaque scraps must NOT preserve the same unique solution
  const opaqueLvl = {
    ...level,
    scraps: level.scraps.map((s) => ({ ...s, kind: 'opaque' })),
  };
  const opqRes = fastSwitcherooSearch(opaqueLvl, { maxWins: 2, collectSolutions: true });
  if (opqRes.rawSolutions === 1 && opqRes.solutions[0].effectiveKey === intendedEffKey) {
    return { ok: false, reason: 'colorPaintedMonochrome' };
  }

  // 7. Pinned scrap ablation: removing either pinned scrap must not preserve the same unique win
  for (let i = 0; i < level.scraps.length; i++) {
    const subLvl = {
      ...level,
      scraps: level.scraps.filter((_, idx) => idx !== i),
    };
    const subRes = fastSwitcherooSearch(subLvl, { maxWins: 2, collectSolutions: true });
    if (subRes.rawSolutions === 1 && subRes.solutions[0].effectiveKey === intendedEffKey) {
      return { ok: false, reason: 'unusedScrapAblation' };
    }
  }

  return { ok: true, legalSpace };
}

/**
 * Given a board with initial walls (only bounced walls) and an intended winning placement,
 * chisel down alternative solutions by adding minimal blocker walls until raw === 1 and legalSpace <= 65000.
 *
 * Uses a bounded backtracking search so if a greedy wall kills too many solutions too early
 * (leaving legalSpace > 65000), it tries splitting walls that preserve strict load-bearingness.
 */
function chiselWallsToUnique(
  baseLevel,
  intendedEffKey,
  protectedCells,
  { minWalls = 0, maxWalls = 3, maxSearchNodes = 18 } = {}
) {
  let nodes = 0;

  function pruneDecorative(lvl) {
    let cur = lvl;
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < cur.walls.length; i++) {
        const sub = { ...cur, walls: cur.walls.filter((_, idx) => idx !== i) };
        const res = fastSwitcherooSearch(sub, { maxWins: 2, collectSolutions: true });
        if (res.rawSolutions === 1 && res.solutions[0].effectiveKey === intendedEffKey) {
          cur = sub;
          changed = true;
          break;
        }
      }
    }
    return cur;
  }

  function recurse(curLevel) {
    if (nodes >= maxSearchNodes) return null;
    nodes++;

    const search = fastSwitcherooSearch(curLevel, {
      maxWins: 180,
      collectSolutions: true,
      recordUsedCells: true,
    });
    if (search.rawSolutions === 0) return null;

    if (search.rawSolutions === 1) {
      if (search.solutions[0].effectiveKey !== intendedEffKey) return null;
      const pruned = pruneDecorative(curLevel);
      const ls = computeSwitcherooLegalSpace(pruned);
      if (ls <= 65000 && pruned.walls.length >= minWalls && pruned.walls.length <= maxWalls) {
        return pruned;
      }
      return null;
    }

    if (curLevel.walls.length >= maxWalls) return null;
    // If too many solutions remain with too few wall slots left, skip
    if (search.rawSolutions >= 180 && curLevel.walls.length >= maxWalls - 1) return null;

    const alts = search.solutions.filter((s) => s.effectiveKey !== intendedEffKey);
    if (alts.length === 0) return null;

    const curWallSet = new Set(curLevel.walls.map(([r, c]) => `${r},${c}`));
    const cellHits = new Map(); // "r,c" -> { count, startCount }

    for (const alt of alts) {
      const altStartSet = new Set(alt.placedArrows.map((a) => `${a.r},${a.c}`));
      for (const k of alt.usedCells) {
        if (protectedCells.has(k) || curWallSet.has(k)) continue;
        let rec = cellHits.get(k);
        if (!rec) {
          rec = { count: 0, startCount: 0 };
          cellHits.set(k, rec);
        }
        rec.count++;
        if (altStartSet.has(k)) rec.startCount++;
      }
    }

    if (cellHits.size === 0) return null;

    const ranked = Array.from(cellHits.entries())
      .map(([k, rec]) => {
        const [r, c] = k.split(',').map(Number);
        return { r, c, k, count: rec.count, startCount: rec.startCount };
      })
      .sort((a, b) => b.count - a.count || b.startCount - a.startCount);

    // Filter out cells that destroy minimum optical visibility
    const viable = [];
    for (const cand of ranked) {
      const nextWalls = [...curLevel.walls, [cand.r, cand.c]];
      const reg = countOpticalRegions(curLevel.rows, curLevel.cols, curLevel.scraps, nextWalls);
      if (reg.opaque >= 1 && reg.redOnly >= 1 && reg.blueOnly >= 1) {
        viable.push(cand);
      }
      if (viable.length >= 16) break;
    }
    if (viable.length === 0) return null;

    // Choose candidate walls to branch on:
    // If we still need more walls to reach minWalls, prioritize cells that kill a partial subset
    // (avoiding a 1-shot wipeout that stops below minWalls), plus top killers.
    const wallsRemainingToMin = minWalls - curLevel.walls.length;
    let toTry;
    if (wallsRemainingToMin >= 2 && alts.length <= 40) {
      // Mix medium killers (kill 20%-75% of alts) and top killers
      const partial = viable.filter((v) => v.count < alts.length && v.count >= 1);
      const full = viable.filter((v) => v.count === alts.length);
      toTry = [...partial.slice(0, 3), ...full.slice(0, 1)];
      if (toTry.length === 0) toTry = viable.slice(0, 3);
    } else {
      toTry = viable.slice(0, 3);
    }

    for (const cand of toTry) {
      const nextLevel = {
        ...curLevel,
        walls: [...curLevel.walls, [cand.r, cand.c]],
      };
      const found = recurse(nextLevel);
      if (found) return found;
      if (nodes >= maxSearchNodes) break;
    }
    return null;
  }

  return recurse(baseLevel);
}

// ============================================================================
// Slot 6.1: ch6-01-refract ("Refract", 5x6, 3 mixed-color CW/CCW tray arrows)
// ============================================================================
function sampleRefractTrayArchetype(rng) {
  const mode = randInt(rng, 0, 5);
  const pairDirs = [
    ['R', 'L'],
    ['L', 'R'],
    ['U', 'D'],
    ['D', 'U'],
  ];
  const [d1, d2] = pick(rng, pairDirs);
  const d3 = pick(rng, DIRS);

  // Ensure mixed colors AND mixed CW/CCW barbs!
  if (mode === 0) {
    // Black + Red + Blue (full 3-color prism!) with opposite-turn head-on pair
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CW', color: 'black' },
      { dir: d2, turn: 'CCW', color: 'red' },
      { dir: d3, turn: pick(rng, ['CW', 'CCW']), color: 'blue' },
    ]);
  }
  if (mode === 1) {
    // Black CCW + Red CW + Blue (full 3-color prism!)
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CCW', color: 'black' },
      { dir: d2, turn: 'CW', color: 'red' },
      { dir: d3, turn: pick(rng, ['CW', 'CCW']), color: 'blue' },
    ]);
  }
  if (mode === 2) {
    // Red CW + Blue CCW + Black (parallel clash between Red & Blue!)
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CW', color: 'red' },
      { dir: d2, turn: 'CCW', color: 'blue' },
      { dir: d3, turn: pick(rng, ['CW', 'CCW']), color: 'black' },
    ]);
  }
  if (mode === 3) {
    // 2 identical Black CCW + 1 Red/Blue CW
    const c2 = pick(rng, ['red', 'blue']);
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CCW', color: 'black' },
      { dir: d1, turn: 'CCW', color: 'black' },
      { dir: d2, turn: 'CW', color: c2 },
    ]);
  }
  if (mode === 4) {
    // 2 identical Black CW + 1 Red/Blue CCW
    const c2 = pick(rng, ['red', 'blue']);
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CW', color: 'black' },
      { dir: d1, turn: 'CW', color: 'black' },
      { dir: d2, turn: 'CCW', color: c2 },
    ]);
  }
  // 2 mixed-turn Black + 1 Red/Blue, OR 2 identical Red/Blue + 1 Black
  const c2 = pick(rng, ['red', 'blue']);
  if (rng() < 0.5) {
    return canonicalizeTrayArrows([
      { dir: d1, turn: 'CW', color: 'black' },
      { dir: d2, turn: 'CCW', color: 'black' },
      { dir: d3, turn: pick(rng, ['CW', 'CCW']), color: c2 },
    ]);
  }
  return canonicalizeTrayArrows([
    { dir: d1, turn: 'CCW', color: c2 },
    { dir: d1, turn: 'CCW', color: c2 },
    { dir: d2, turn: 'CW', color: 'black' },
  ]);
}

function mineRefract(rng, maxBoards = 3000, targetPool = 18) {
  const rows = 5;
  const cols = 6;
  const verified = [];
  const seenBoardKeys = new Set();

  let boardsTried = 0;
  let simPassed = 0;
  let fastPassed = 0;

  for (let b = 0; b < maxBoards && verified.length < targetPool; b++) {
    boardsTried++;
    const gelSample = samplePinnedGels(rng, rows, cols, REFRACT_SHAPE_KEYS, {
      minOpaque: 2,
      maxOpaque: 6,
      minApron: 2,
    });
    if (!gelSample) continue;
    const { scraps, regions } = gelSample;

    // Place 0..2 initial walls (allow 0 walls frequently for ultra-clean refract boards!)
    const initWallCount = pick(rng, [0, 0, 1, 1, 2, 2]);
    const allCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) allCells.push([r, c]);
    }
    const initWalls = shuffle(rng, allCells).slice(0, initWallCount);
    const wallSet = new Set(initWalls.map(([r, c]) => `${r},${c}`));
    const regAfterWalls = countOpticalRegions(rows, cols, scraps, initWalls);
    if (regAfterWalls.opaque < 2 || regAfterWalls.redOnly < 2 || regAfterWalls.blueOnly < 2) continue;

    const trayArrows = sampleRefractTrayArchetype(rng);
    const nonWallCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`));
    const { grid } = regAfterWalls;

    // Pre-categorize non-wall cells by optical wake for each arrow
    const awakePool = trayArrows.map((ta) =>
      nonWallCells.filter(([r, c]) => isArrowHidden(grid[r][c], ta.color))
    );
    const frozenPool = trayArrows.map((ta) =>
      nonWallCells.filter(([r, c]) => !isArrowHidden(grid[r][c], ta.color))
    );
    if (awakePool.some((p) => p.length === 0)) continue;

    const pinnedPlacements = scraps.map((s) => s.pinnedAt);
    const draftLevel = {
      id: 'ch6-refract-draft',
      chapter: 6,
      title: 'Refract',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls: initWalls,
      targets: [],
      scraps,
      trayArrows,
      requiredEvents: [],
    };

    let boardHit = false;
    for (let p = 0; p < 55 && !boardHit; p++) {
      // Sample 3 distinct starting cells: either all 3 awake (for 3-target or 2-target),
      // or 2 awake + 1 frozen statue (for 2-target).
      const statueIdx = rng() < 0.35 ? randInt(rng, 0, 2) : -1;
      const used = new Set();
      const placed = [];
      let ok = true;
      for (let i = 0; i < 3; i++) {
        const pool = i === statueIdx && frozenPool[i].length > 0 ? frozenPool[i] : awakePool[i];
        let chosen = null;
        for (let t = 0; t < 8; t++) {
          const cand = pick(rng, pool);
          const k = `${cand[0]},${cand[1]}`;
          if (!used.has(k)) {
            used.add(k);
            chosen = cand;
            break;
          }
        }
        if (!chosen) {
          ok = false;
          break;
        }
        placed.push({ ...trayArrows[i], r: chosen[0], c: chosen[1] });
      }
      if (!ok) continue;

      const sim = simulateBlink(draftLevel, placed, pinnedPlacements, { recordFrames: true });
      if (sim.status !== 'SETTLED') continue;
      if (sim.ticks < 5 || sim.ticks > 8) continue;
      if (sim.events.length < 3) continue;

      const info = analyzeSingleSim(draftLevel, placed, sim);
      if (info.silentChainBlocks.length > 0) continue;
      if (info.ccwTurns < 1) continue;
      if (info.opticalRulesFired.length < 2) continue;
      if (info.unusedScraps.length > 0) continue;

      // Slot 6.1 signature gate:
      const hasPocketParallel =
        sim.events.includes('OPAQUE_POCKET_WAKE') && sim.events.includes('CLASH_PARALLEL');
      const hasSharedBrake =
        sim.events.includes('SHARED_GEL_STATUE') && sim.events.includes('SINGLE_GEL_BRAKE_BLACK');
      if (!hasPocketParallel && !hasSharedBrake) continue;

      // Prefer couplingDepth >= 4 (still allow 3 if both signature gates fire, though 4-6 is target)
      if (sim.events.length < 4) continue;

      // Derive candidate target sets from final positions that are NOT any starting cell
      const startKeys = new Set(placed.map((a) => `${a.r},${a.c}`));
      const validFinalPos = sim.finalArrows
        .filter((a) => !startKeys.has(`${a.r},${a.c}`))
        .map((a) => [a.r, a.c]);
      if (validFinalPos.length < 2) continue;

      const targetCandidates = [];
      if (validFinalPos.length === 3) {
        targetCandidates.push(validFinalPos);
      }
      // Also test 2-target subsets
      if (validFinalPos.length === 2) {
        targetCandidates.push(validFinalPos);
      } else if (validFinalPos.length === 3) {
        targetCandidates.push([validFinalPos[0], validFinalPos[1]]);
        targetCandidates.push([validFinalPos[0], validFinalPos[2]]);
        targetCandidates.push([validFinalPos[1], validFinalPos[2]]);
      }

      simPassed++;

      // Keep only walls actually bounced off in the intended trace
      const bouncedWalls = initWalls.filter(([r, c]) => info.bouncedWallKeys.has(`${r},${c}`));
      const intendedEffKey = effectiveKeyForArrows(placed);

      for (const targets of targetCandidates) {
        const baseLvl = {
          ...draftLevel,
          walls: bouncedWalls,
          targets,
          requiredEvents: [...sim.events],
        };

        // Quick 1-sim check: all-CW on intended placement shouldn't win
        const cwPlaced = placed.map((a) => ({ ...a, turn: 'CW' }));
        const cwQuick = simulateBlink(baseLvl, cwPlaced, pinnedPlacements, { recordFrames: false });
        if (cwQuick.won) continue;

        const protectedCells = new Set([
          ...info.visitedCells,
          ...info.bouncedWallKeys,
          ...targets.map(([r, c]) => `${r},${c}`),
        ]);

        const chiseled = chiselWallsToUnique(baseLvl, intendedEffKey, protectedCells, {
          minWalls: 0,
          maxWalls: 3,
          maxSearchNodes: 12,
        });
        if (!chiseled) continue;

        const pre = runFastPreAudit(chiseled, intendedEffKey);
        if (!pre.ok) continue;
        fastPassed++;

        // Deduplicate by board + tray signature
        const boardSig = `${chiseled.scraps.map((s) => `${s.id}@${s.pinnedAt}`).join('+')}|${chiseled.trayArrows.map(arrowSignature).join(',')}|${chiseled.targets.map((t) => t.join(',')).sort().join(';')}`;
        if (seenBoardKeys.has(boardSig)) continue;
        seenBoardKeys.add(boardSig);

        // Full official Gold audit via gold_metrics.js!
        const gold = evaluateGoldCandidate(chiseled);
        if (
          gold.rawSolutions !== 1 ||
          gold.uniqueEffectiveSolutions !== 1 ||
          gold.status !== 'PASS' ||
          gold.warnings.length > 0 ||
          gold.redundantPieces.length > 0 ||
          gold.legalSpace > 65000 ||
          gold.solveMs > 1500 ||
          gold.minTicks < 5 ||
          gold.maxTicks > 8 ||
          gold.couplingDepth < 3 ||
          !gold.ccwAblation?.strictCCW ||
          (gold.ccwAblation.ccwTurnsPerBlink?.[0] || 0) < 1 ||
          gold.opticalRulesFired.length < 2 ||
          gold.decorativeWalls.length > 0 ||
          gold.unusedPinnedScraps.length > 0 ||
          gold.silentChainBlocks.length > 0 ||
          gold.nearMissCount < 25
        ) {
          continue;
        }

        const hasBoth =
          gold.eventsHit.includes('OPAQUE_POCKET_WAKE') &&
          gold.eventsHit.includes('CLASH_PARALLEL') &&
          (gold.eventsHit.includes('SHARED_GEL_STATUE') ||
            gold.eventsHit.includes('SINGLE_GEL_BRAKE_BLACK') ||
            gold.opticalRulesFired.includes('OPPOSITE_GEL_BRAKE'));

        const score =
          (hasBoth ? 40 : 0) +
          gold.couplingDepth * 15 +
          gold.opticalRulesFired.length * 20 +
          (gold.eventsHit.includes('CLASH_PARALLEL') ? 15 : 0) +
          (gold.eventsHit.includes('SHARED_GEL_STATUE') ? 12 : 0) +
          (gold.eventsHit.includes('SINGLE_GEL_BRAKE_BLACK') ? 8 : 0) +
          (gold.opticalRulesFired.includes('OPPOSITE_GEL_BRAKE') ? 10 : 0) +
          (chiseled.walls.length === 0 ? 10 : chiseled.walls.length <= 1 ? 5 : 0) +
          Math.min(gold.nearMissCount, 300) * 0.08 +
          (gold.ticks >= 6 && gold.ticks <= 7 ? 6 : 0);

        verified.push({ level: chiseled, gold, score, hasBoth });
        console.log(
          `[REFRACT HIT #${verified.length}] b=${boardsTried} score=${score.toFixed(1)} ` +
            `ticks=${gold.ticks} depth=${gold.couplingDepth} opt=[${gold.opticalRulesFired.join(',')}] ` +
            `ev=[${gold.eventsHit.join(',')}] walls=${chiseled.walls.length} tgts=${chiseled.targets.length} ` +
            `nm=${gold.nearMissCount} space=${gold.legalSpace} ms=${gold.solveMs} ` +
            `tray=${chiseled.trayArrows.map((a) => `${a.id}(${a.dir}${a.turn === 'CCW' ? "'" : ''})`).join(',')}`
        );
        boardHit = true;
        break;
      }
    }
  }

  console.log(
    `[REFRACT DONE] boards=${boardsTried} simPassed=${simPassed} fastPassed=${fastPassed} verified=${verified.length}`
  );
  return verified.sort((a, b) => b.score - a.score);
}

// ============================================================================
// Slot 6.2: ch6-02-diopter ("Diopter", 6x6, 4 tray arrows, identical-arrow role ambiguity)
// ============================================================================
function sampleDiopterTrayArchetype(rng) {
  const pairDirs = [
    ['R', 'L'],
    ['L', 'R'],
    ['U', 'D'],
    ['D', 'U'],
  ];
  const perpDirs = {
    R: ['U', 'D'],
    L: ['U', 'D'],
    U: ['R', 'L'],
    D: ['R', 'L'],
  };
  const [d1, d2] = pick(rng, pairDirs);
  const dPerp = pick(rng, perpDirs[d1]);
  const mode = randInt(rng, 0, 7);

  // Modes 0..5: 3 identical + 1 distinct (needs N <= 26, i.e., 7+ walls with 3 targets -> legalSpace <= 59,800!)
  // Modes 6..7: 2 identical A + 2 identical B (needs N <= 24, i.e., 9+ walls with 3 targets -> legalSpace <= 63,756!)
  if (mode === 0) {
    // 3 identical black CCW + 1 red/blue CW (opposite dir for CLASH_PARALLEL!)
    const c2 = pick(rng, ['red', 'blue']);
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d2, turn: 'CW', color: c2 },
      ]),
    };
  }
  if (mode === 1) {
    // 3 identical black CW + 1 red/blue CCW (opposite dir for CLASH_PARALLEL!)
    const c2 = pick(rng, ['red', 'blue']);
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CW', color: 'black' },
        { dir: d1, turn: 'CW', color: 'black' },
        { dir: d1, turn: 'CW', color: 'black' },
        { dir: d2, turn: 'CCW', color: c2 },
      ]),
    };
  }
  if (mode === 2) {
    // 3 identical red/blue CCW + 1 black CW (opposite dir for CLASH_PARALLEL!)
    const c1 = pick(rng, ['red', 'blue']);
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d2, turn: 'CW', color: 'black' },
      ]),
    };
  }
  if (mode === 3) {
    // 3 identical black CCW + 1 red/blue CW (perpendicular dir for CLASH_CONVERGE / bounce!)
    const c2 = pick(rng, ['red', 'blue']);
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: dPerp, turn: 'CW', color: c2 },
      ]),
    };
  }
  if (mode === 4) {
    // 3 identical red/blue CW + 1 black CCW (opposite or perpendicular)
    const c1 = pick(rng, ['red', 'blue']);
    const dOther = rng() < 0.7 ? d2 : dPerp;
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CW', color: c1 },
        { dir: d1, turn: 'CW', color: c1 },
        { dir: d1, turn: 'CW', color: c1 },
        { dir: dOther, turn: 'CCW', color: 'black' },
      ]),
    };
  }
  if (mode === 5) {
    // 3 identical red/blue CCW + 1 opposite-color CW (Red vs Blue chromatic role split!)
    const c1 = pick(rng, ['red', 'blue']);
    const c2 = c1 === 'red' ? 'blue' : 'red';
    return {
      kind: '3+1',
      minWallsFor3Targets: 7,
      maxWallsFor3Targets: 9,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d1, turn: 'CCW', color: c1 },
        { dir: d2, turn: 'CW', color: c2 },
      ]),
    };
  }
  if (mode === 6) {
    // 2 identical black CCW + 2 identical red/blue CW
    const c2 = pick(rng, ['red', 'blue']);
    return {
      kind: '2+2',
      minWallsFor3Targets: 9,
      maxWallsFor3Targets: 11,
      trayArrows: canonicalizeTrayArrows([
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d1, turn: 'CCW', color: 'black' },
        { dir: d2, turn: 'CW', color: c2 },
        { dir: d2, turn: 'CW', color: c2 },
      ]),
    };
  }
  // 2 identical red CW + 2 identical blue CCW
  return {
    kind: '2+2',
    minWallsFor3Targets: 9,
    maxWallsFor3Targets: 11,
    trayArrows: canonicalizeTrayArrows([
      { dir: d1, turn: 'CW', color: 'red' },
      { dir: d1, turn: 'CW', color: 'red' },
      { dir: d2, turn: 'CCW', color: 'blue' },
      { dir: d2, turn: 'CCW', color: 'blue' },
    ]),
  };
}

/**
 * Exact BigInt bitmask irredundant hitting-set solver:
 * Finds subsets of size `k` from non-protected cells touched by `alts` that cover ALL `alts`
 * while being strictly irredundant (removing any 1 cell leaves at least 1 alt uncovered).
 */
function findIrredundantHittingSets(alts, protectedCells, curWallSet, k, maxResults = 8) {
  const M = alts.length;
  if (M === 0 || M > 60 || k < 1 || k > 3) return [];
  const allMask = (1n << BigInt(M)) - 1n;
  const cellMask = new Map();
  const cellStartHits = new Map();

  for (let i = 0; i < M; i++) {
    const bit = 1n << BigInt(i);
    const startSet = new Set(alts[i].placedArrows.map((a) => `${a.r},${a.c}`));
    let anyKillable = false;
    for (const c of alts[i].usedCells) {
      if (protectedCells.has(c) || curWallSet.has(c)) continue;
      anyKillable = true;
      cellMask.set(c, (cellMask.get(c) || 0n) | bit);
      if (startSet.has(c)) cellStartHits.set(c, (cellStartHits.get(c) || 0) + 1);
    }
    if (!anyKillable) return []; // At least one alt uses only protectedCells -> unkillable by walls
  }

  // Deduplicate cells with identical bitmasks (preferring cells that hit alt start cells)
  const byMask = new Map();
  for (const [c, mask] of cellMask.entries()) {
    const prev = byMask.get(mask);
    if (!prev || (cellStartHits.get(c) || 0) > (cellStartHits.get(prev) || 0)) {
      byMask.set(mask, c);
    }
  }
  const items = Array.from(byMask.entries()).map(([mask, c]) => ({ c, mask }));
  items.sort((a, b) => (cellStartHits.get(b.c) || 0) - (cellStartHits.get(a.c) || 0));
  const capped = items.slice(0, 24);

  const results = [];
  const chosen = [];
  function dfs(startIdx, coverMask) {
    if (results.length >= maxResults) return;
    if (chosen.length === k) {
      if (coverMask !== allMask) return;
      for (let i = 0; i < k; i++) {
        let without = 0n;
        for (let j = 0; j < k; j++) if (j !== i) without |= chosen[j].mask;
        if (without === allMask) return;
      }
      results.push(chosen.map((x) => x.c));
      return;
    }
    if (coverMask === allMask) return;
    const rem = k - chosen.length;
    for (let i = startIdx; i <= capped.length - rem; i++) {
      const nextMask = coverMask | capped[i].mask;
      if (nextMask === coverMask) continue;
      chosen.push(capped[i]);
      dfs(i + 1, nextMask);
      chosen.pop();
      if (results.length >= maxResults) return;
    }
  }
  dfs(0, 0n);
  return results;
}

function mineDiopter(rng, maxBoards = 30000, targetPool = 15, { onHit = null, minWallsOverride = null } = {}) {
  const rows = 6;
  const cols = 6;
  const verified = [];
  const seenBoardKeys = new Set();

  let boardsTried = 0;
  let simCandidates = 0;
  let wallResolved = 0;
  let fastPassed = 0;

  const allCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) allCells.push([r, c]);
  }

  for (let b = 0; b < maxBoards && verified.length < targetPool; b++) {
    boardsTried++;
    if (boardsTried % 5000 === 0) {
      console.log(
        `[DIOPTER PROG] boards=${boardsTried} simCands=${simCandidates} wallResolved=${wallResolved} fastPassed=${fastPassed} verified=${verified.length}`
      );
    }

    const gelSample = samplePinnedGels(rng, rows, cols, DIOPTER_SHAPE_KEYS, {
      minOpaque: 3,
      maxOpaque: 9,
      minApron: 2,
    });
    if (!gelSample) continue;
    const { scraps, regions } = gelSample;
    const { grid } = regions;
    const pinnedPlacements = scraps.map((s) => s.pinnedAt);

    const arch = sampleDiopterTrayArchetype(rng);
    const { trayArrows, maxWallsFor3Targets } = arch;
    const minWallsFor3Targets =
      minWallsOverride !== null ? Math.max(arch.minWallsFor3Targets, minWallsOverride) : arch.minWallsFor3Targets;
    const minBouncedToConsider = Math.max(arch.kind === '2+2' ? 7 : 5, minWallsFor3Targets - 2);
    const maxGrowSteps = minWallsFor3Targets >= 8 ? 13 : 11;

    const awakePool = trayArrows.map((ta) =>
      allCells.filter(([r, c]) => isArrowHidden(grid[r][c], ta.color))
    );
    if (awakePool.some((p) => p.length === 0)) continue;

    // Identify the identical-arrow group (size 3 for 3+1, size 2 for 2+2) and partner group
    const groups = new Map();
    trayArrows.forEach((ta, idx) => {
      const sig = arrowSignature(ta);
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(idx);
    });
    const sortedGroups = Array.from(groups.values()).sort((a, b) => b.length - a.length);
    const mainGroup = sortedGroups[0];
    const otherGroup = sortedGroups[1] || [];
    if (mainGroup.length < 2 || otherGroup.length < 1) continue;

    // Assign roles: statueIdx from mainGroup (identical-arrow role ambiguity!),
    // clashPair = [mainGroup[last], otherGroup[0]], extraMover = remaining arrow.
    const statueIdx = mainGroup[0];
    const clashAIdx = mainGroup[mainGroup.length - 1];
    const clashBIdx = otherGroup[0];
    const extraMoverIdx = [0, 1, 2, 3].find(
      (i) => i !== statueIdx && i !== clashAIdx && i !== clashBIdx
    );

    // Precompute clash-seeded pairs (facing head-on 1-2 steps apart, or converging on a shared cell)
    const [drA, dcA] = DIR_VECTORS[trayArrows[clashAIdx].dir];
    const [drB, dcB] = DIR_VECTORS[trayArrows[clashBIdx].dir];
    const isOpposite = drA === -drB && dcA === -dcB;
    const clashPairs = [];
    for (const [rA, cA] of awakePool[clashAIdx]) {
      if (isOpposite) {
        for (const dist of [1, 2]) {
          const rB = rA + drA * dist;
          const cB = cA + dcA * dist;
          if (rB >= 0 && rB < rows && cB >= 0 && cB < cols && isArrowHidden(grid[rB][cB], trayArrows[clashBIdx].color)) {
            clashPairs.push([[rA, cA], [rB, cB]]);
          }
        }
      } else {
        // Converge on cell [rA + drA, cA + dcA]
        const mr = rA + drA;
        const mc = cA + dcA;
        const rB = mr - drB;
        const cB = mc - dcB;
        if (
          mr >= 0 && mr < rows && mc >= 0 && mc < cols &&
          rB >= 0 && rB < rows && cB >= 0 && cB < cols &&
          !(rA === rB && cA === cB) &&
          isArrowHidden(grid[rB][cB], trayArrows[clashBIdx].color)
        ) {
          clashPairs.push([[rA, cA], [rB, cB]]);
        }
      }
    }
    if (clashPairs.length === 0) continue;

    let boardHit = false;
    for (let p = 0; p < 24 && !boardHit; p++) {
      // Seed the 3 moving arrows (80% clash-seeded, 20% free awake placement)
      const [posA, posB] =
        rng() < 0.8 ? pick(rng, clashPairs) : [pick(rng, awakePool[clashAIdx]), pick(rng, awakePool[clashBIdx])];
      if (posA[0] === posB[0] && posA[1] === posB[1]) continue;
      const usedStart = new Set([`${posA[0]},${posA[1]}`, `${posB[0]},${posB[1]}`]);
      let posExtra = null;
      for (let t = 0; t < 8; t++) {
        const cand = pick(rng, awakePool[extraMoverIdx]);
        if (!usedStart.has(`${cand[0]},${cand[1]}`)) {
          posExtra = cand;
          break;
        }
      }
      if (!posExtra) continue;

      const placedMap = new Map([
        [clashAIdx, { ...trayArrows[clashAIdx], r: posA[0], c: posA[1] }],
        [clashBIdx, { ...trayArrows[clashBIdx], r: posB[0], c: posB[1] }],
        [extraMoverIdx, { ...trayArrows[extraMoverIdx], r: posExtra[0], c: posExtra[1] }],
      ]);

      // Trajectory-guided wall-growing + pure-frozen-statue injection loop!
      let walls = [];
      const wallSet = new Set();
      let statuePlaced = null;

      for (let step = 0; step < maxGrowSteps && !boardHit; step++) {
        const curArrows = [];
        for (let i = 0; i < 4; i++) {
          if (i === statueIdx) {
            if (statuePlaced) curArrows.push(statuePlaced);
          } else {
            curArrows.push(placedMap.get(i));
          }
        }
        const curStartKeys = new Set(curArrows.map((a) => `${a.r},${a.c}`));
        const curLvl = {
          id: 'ch6-diopter-draft',
          chapter: 6,
          title: 'Diopter',
          role: 'exercise',
          mode: 'switcheroo',
          rows,
          cols,
          blinks: 1,
          walls,
          targets: [],
          scraps,
          trayArrows,
          requiredEvents: [],
        };

        const sim = simulateBlink(curLvl, curArrows, pinnedPlacements, { recordFrames: true });

        // Evaluate if this 4-arrow state already hits all Diopter gates with high bounce count!
        if (statuePlaced && sim.status === 'SETTLED' && sim.ticks >= 5 && sim.ticks <= 8 && sim.events.length >= 4) {
          const info = analyzeSingleSim(curLvl, curArrows, sim);
          if (
            info.bouncedWallKeys.size >= minBouncedToConsider &&
            info.silentChainBlocks.length === 0 &&
            info.ccwTurns >= 1 &&
            info.opticalRulesFired.length >= 2 &&
            info.unusedScraps.length === 0 &&
            info.pureStatues.length > 0
          ) {
            const hasOpticalBrake =
              sim.events.includes('SINGLE_GEL_BRAKE_BLACK') || info.oppositeGelBrakes.length > 0;
            const hasClash =
              sim.events.includes('CLASH_HEAD_ON') ||
              sim.events.includes('CLASH_PARALLEL') ||
              sim.events.includes('CLASH_CONVERGE');
            const targets = sim.finalArrows
              .filter((a) => !curStartKeys.has(`${a.r},${a.c}`))
              .map((a) => [a.r, a.c]);

            if (hasOpticalBrake && hasClash && targets.length === 3) {
              const bouncedWalls = walls.filter(([r, c]) => info.bouncedWallKeys.has(`${r},${c}`));
              const baseLvl = {
                ...curLvl,
                walls: bouncedWalls,
                targets,
                requiredEvents: [...sim.events],
              };

              // Quick 1-sim checks before calling fastSwitcherooSearch
              const cwQ = simulateBlink(
                baseLvl,
                curArrows.map((a) => ({ ...a, turn: 'CW' })),
                pinnedPlacements,
                { recordFrames: false }
              );
              const noStQ = simulateBlink(
                baseLvl,
                curArrows.filter((a) => a.id !== info.pureStatues[0].statueId),
                pinnedPlacements,
                { recordFrames: false }
              );

              if (!cwQ.won && !noStQ.won) {
                simCandidates++;
                const intendedEffKey = effectiveKeyForArrows(curArrows);
                let resolved = null;

                if (bouncedWalls.length >= minWallsFor3Targets && bouncedWalls.length <= maxWallsFor3Targets) {
                  // Zero extra blocker walls needed — EVERY wall is directly bounced off!
                  const sr = fastSwitcherooSearch(baseLvl, { maxWins: 2, collectSolutions: true });
                  if (sr.rawSolutions === 1 && sr.solutions[0].effectiveKey === intendedEffKey) {
                    resolved = baseLvl;
                  }
                }

                // If not already unique at >= minWalls, try adding k = 1 or 2 irredundant blocker walls!
                if (!resolved && bouncedWalls.length < maxWallsFor3Targets) {
                  const sr = fastSwitcherooSearch(baseLvl, {
                    maxWins: 55,
                    collectSolutions: true,
                    recordUsedCells: true,
                  });
                  if (sr.rawSolutions >= 2 && sr.rawSolutions <= 50) {
                    const alts = sr.solutions.filter((s) => s.effectiveKey !== intendedEffKey);
                    const protectedCells = new Set([
                      ...info.visitedCells,
                      ...info.bouncedWallKeys,
                      ...targets.map(([r, c]) => `${r},${c}`),
                    ]);
                    const needK = Math.max(1, minWallsFor3Targets - bouncedWalls.length);
                    const maxK = Math.min(2, maxWallsFor3Targets - bouncedWalls.length);

                    for (let k = needK; k <= maxK && !resolved; k++) {
                      const sets = findIrredundantHittingSets(
                        alts,
                        protectedCells,
                        info.bouncedWallKeys,
                        k,
                        6
                      );
                      for (const s of sets) {
                        const extraWalls = s.map((str) => str.split(',').map(Number));
                        const candWalls = [...bouncedWalls, ...extraWalls];
                        const reg = countOpticalRegions(rows, cols, scraps, candWalls);
                        if (reg.opaque < 1 || reg.redOnly < 1 || reg.blueOnly < 1) continue;
                        const candLvl = { ...baseLvl, walls: candWalls };
                        const chk = fastSwitcherooSearch(candLvl, { maxWins: 2, collectSolutions: true });
                        if (chk.rawSolutions === 1 && chk.solutions[0].effectiveKey === intendedEffKey) {
                          resolved = candLvl;
                          break;
                        }
                      }
                    }
                  }
                }

                if (resolved) {
                  wallResolved++;
                  const pre = runFastPreAudit(resolved, intendedEffKey);
                  if (pre.ok) {
                    fastPassed++;
                    const boardSig = `${resolved.scraps.map((s) => `${s.id}@${s.pinnedAt}`).join('+')}|${resolved.trayArrows.map(arrowSignature).join(',')}|${resolved.targets.map((t) => t.join(',')).sort().join(';')}`;
                    if (!seenBoardKeys.has(boardSig)) {
                      seenBoardKeys.add(boardSig);

                      // Full official Gold audit!
                      const gold = evaluateGoldCandidate(resolved);
                      const goldSol = gold.audit.effectiveSolutions[0];
                      const goldSim = simulateLevel(resolved, {
                        placedArrows: goldSol?.placedArrows || curArrows,
                        recordFrames: true,
                      });
                      const goldPureStatues = detectPureFrozenStatues(
                        resolved,
                        goldSol?.placedArrows || curArrows,
                        goldSim
                      );
                      const bounceWallCount = gold.wallDetails.filter((w) => w.rawWithout === 0).length;

                      if (
                        gold.rawSolutions === 1 &&
                        gold.uniqueEffectiveSolutions === 1 &&
                        gold.status === 'PASS' &&
                        gold.warnings.length === 0 &&
                        gold.redundantPieces.length === 0 &&
                        gold.legalSpace <= 65000 &&
                        gold.solveMs <= 1500 &&
                        gold.minTicks >= 5 &&
                        gold.maxTicks <= 8 &&
                        gold.couplingDepth >= 3 &&
                        gold.ccwAblation?.strictCCW === true &&
                        (gold.ccwAblation.ccwTurnsPerBlink?.[0] || 0) >= 1 &&
                        gold.opticalRulesFired.length >= 2 &&
                        gold.decorativeWalls.length === 0 &&
                        gold.unusedPinnedScraps.length === 0 &&
                        gold.silentChainBlocks.length === 0 &&
                        gold.nearMissCount >= 25 &&
                        goldPureStatues.length > 0
                      ) {
                        const score =
                          gold.couplingDepth * 16 +
                          gold.opticalRulesFired.length * 22 +
                          bounceWallCount * 14 +
                          (gold.eventsHit.includes('CLASH_PARALLEL') ? 18 : 8) +
                          (gold.eventsHit.includes('OPAQUE_POCKET_WAKE') ? 14 : 0) +
                          (gold.eventsHit.includes('SINGLE_GEL_BRAKE_BLACK') ? 10 : 0) +
                          (goldPureStatues.some((ps) => ps.sharedGel) ? 14 : 6) +
                          (gold.eventsHit.includes('EARLY_FREEZE_STATUE') ? 8 : 0) +
                          (gold.solveMs <= 1150 ? 10 : 0) +
                          Math.min(gold.nearMissCount, 500) * 0.04 +
                          (resolved.walls.length <= 8 ? 8 : 0);

                        verified.push({
                          level: resolved,
                          gold,
                          score,
                          archKind: arch.kind,
                          pureStatues: goldPureStatues,
                          bounceWallCount,
                        });

                        console.log(
                          `[DIOPTER HIT #${verified.length}] b=${boardsTried} arch=${arch.kind} score=${score.toFixed(1)} ` +
                            `ticks=${gold.ticks} depth=${gold.couplingDepth} opt=[${gold.opticalRulesFired.join(',')}] ` +
                            `ev=[${gold.eventsHit.join(',')}] walls=${resolved.walls.length}(bounce=${bounceWallCount}) ` +
                            `pureSt=${goldPureStatues.map((ps) => `${ps.statueId}@${ps.surface}${ps.sharedGel ? '+SG' : ''}`).join(',')} ` +
                            `nm=${gold.nearMissCount} space=${gold.legalSpace} ms=${gold.solveMs} ` +
                            `tray=${resolved.trayArrows.map((a) => `${a.id}(${a.dir}${a.turn === 'CCW' ? "'" : ''})`).join(',')}`
                        );
                        if (onHit) onHit(verified);
                        boardHit = true;
                        break;
                      }
                    }
                  }
                }
              }
            }
          }
        }

        // Collect candidate cells along the current simulation for next wall or statue injection
        const moveCells = [];
        const offCells = [];
        const seenStep = new Set();
        for (const f of sim.frames || []) {
          for (const act of f.actions || []) {
            if (act.action === 'MOVE') {
              const k = `${act.to[0]},${act.to[1]}`;
              if (!curStartKeys.has(k) && !wallSet.has(k) && !seenStep.has(k)) {
                seenStep.add(k);
                moveCells.push(act.to);
              }
            } else if (act.action === 'OFF_BOARD') {
              const k = `${act.from[0]},${act.from[1]}`;
              if (!curStartKeys.has(k) && !wallSet.has(k) && !seenStep.has(k)) {
                seenStep.add(k);
                offCells.push(act.from);
              }
            }
          }
        }

        // Inject pure frozen statue directly onto a non-hiding cell along a moving arrow's trajectory!
        if (!statuePlaced && step >= 2) {
          const stCands = [...offCells, ...moveCells].filter(
            ([r, c]) => !isArrowHidden(grid[r][c], trayArrows[statueIdx].color)
          );
          if (stCands.length > 0) {
            const gelCands = stCands.filter(([r, c]) => singleGelColor(grid[r][c]) !== null);
            const sc = gelCands.length > 0 && rng() < 0.7 ? pick(rng, gelCands) : pick(rng, stCands);
            statuePlaced = { ...trayArrows[statueIdx], r: sc[0], c: sc[1] };
            continue;
          }
        }

        // Otherwise drop a wall on an OFF_BOARD or MOVE cell to induce another bounce!
        const cands = offCells.length > 0 ? offCells : moveCells;
        if (cands.length === 0) break;
        const wCell = pick(rng, cands);
        walls = [...walls, [wCell[0], wCell[1]]];
        wallSet.add(`${wCell[0]},${wCell[1]}`);
      }
    }
  }

  console.log(
    `[DIOPTER DONE] boards=${boardsTried} simCands=${simCandidates} wallResolved=${wallResolved} fastPassed=${fastPassed} verified=${verified.length}`
  );
  return verified.sort((a, b) => b.score - a.score);
}

// ============================================================================
// Audit Mode for Saved JSON
// ============================================================================
function auditFile(filePath) {
  const levels = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  console.log(`Auditing ${levels.length} candidates from ${filePath}...\n`);
  let allPass = true;
  for (const lvl of levels) {
    const g = evaluateGoldCandidate(lvl);
    const sol = g.audit.effectiveSolutions[0];
    const sim = sol
      ? simulateLevel(lvl, { placedArrows: sol.placedArrows, recordFrames: true })
      : null;
    const pureStatues = sol && sim ? detectPureFrozenStatues(lvl, sol.placedArrows, sim) : [];
    const bounceWalls = (g.wallDetails || []).filter((w) => w.rawWithout === 0).length;

    const ok =
      g.rawSolutions === 1 &&
      g.uniqueEffectiveSolutions === 1 &&
      g.status === 'PASS' &&
      g.warnings.length === 0 &&
      g.redundantPieces.length === 0 &&
      g.legalSpace <= 65000 &&
      g.solveMs <= 1500 &&
      g.minTicks >= 5 &&
      g.maxTicks <= 8 &&
      g.couplingDepth >= 3 &&
      g.ccwAblation?.strictCCW === true &&
      (g.ccwAblation.ccwTurnsPerBlink?.[0] || 0) >= 1 &&
      g.opticalRulesFired.length >= 2 &&
      g.decorativeWalls.length === 0 &&
      g.unusedPinnedScraps.length === 0 &&
      g.silentChainBlocks.length === 0 &&
      g.nearMissCount >= 25;

    if (!ok) allPass = false;

    console.log(`=== ${lvl.id} (${lvl.title}, ${lvl.rows}x${lvl.cols}) === [${ok ? 'GOLD PASS' : 'FAIL'}]`);
    console.log(
      `  raw=${g.rawSolutions} eff=${g.uniqueEffectiveSolutions} space=${g.legalSpace} solveMs=${g.solveMs}ms ` +
        `ticks=${g.ticks} depth=${g.couplingDepth} nm=${g.nearMissCount} walls=${lvl.walls.length}(bounce=${bounceWalls},dec=${g.decorativeWalls.length})`
    );
    console.log(
      `  strictCCW=${g.ccwAblation?.strictCCW} (cwSols=${g.ccwAblation?.cwAllSols}, ccwTurns=${g.ccwAblation?.ccwTurnsPerBlink}) ` +
        `redundant=${g.redundantPieces.length} unusedScraps=${g.unusedPinnedScraps.length} silentCB=${g.silentChainBlocks.length}`
    );
    console.log(`  opticalRules=[${g.opticalRulesFired.join(', ')}]`);
    console.log(`  eventsHit=[${g.eventsHit.join(', ')}]`);
    console.log(
      `  pureStatues=[${pureStatues.map((p) => `${p.statueId}@${p.cell}(${p.surface}${p.sharedGel ? ',SHARED_GEL' : ''})`).join('; ')}]`
    );
    console.log(`  placement: ${g.placementText}`);
    console.log(`  trace: ${g.traceText}`);
    console.log(g.asciiBoard);
    console.log('');
  }
  if (!allPass) process.exitCode = 1;
}

// ============================================================================
// CLI Entrypoint
// ============================================================================
function parseArgs(argv) {
  const args = {
    slot: 'all',
    seed: 6001,
    refractTrials: 2500,
    diopterTrials: 25000,
    diopterPool: 10,
    minDiopterWalls: null,
    audit: false,
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--slot' && argv[i + 1]) args.slot = argv[++i];
    else if (argv[i] === '--seed' && argv[i + 1]) args.seed = Number(argv[++i]);
    else if (argv[i] === '--refract-trials' && argv[i + 1]) args.refractTrials = Number(argv[++i]);
    else if (argv[i] === '--diopter-trials' && argv[i + 1]) args.diopterTrials = Number(argv[++i]);
    else if (argv[i] === '--diopter-pool' && argv[i + 1]) args.diopterPool = Number(argv[++i]);
    else if (argv[i] === '--min-diopter-walls' && argv[i + 1]) args.minDiopterWalls = Number(argv[++i]);
    else if (argv[i] === '--audit') args.audit = true;
    else if (argv[i] === '--out' && argv[i + 1]) args.out = argv[++i];
  }
  return args;
}

function writePool(outPath, results) {
  const dump = {
    refract: [...results.refract]
      .sort((a, b) => b.score - a.score)
      .map((r) => ({
        score: Number(r.score.toFixed(1)),
        level: r.level,
        metrics: {
          ticks: r.gold.ticks,
          couplingDepth: r.gold.couplingDepth,
          legalSpace: r.gold.legalSpace,
          solveMs: r.gold.solveMs,
          nearMissCount: r.gold.nearMissCount,
          opticalRulesFired: r.gold.opticalRulesFired,
          eventsHit: r.gold.eventsHit,
          placementText: r.gold.placementText,
          traceText: r.gold.traceText,
          asciiBoard: r.gold.asciiBoard,
          wallDetails: r.gold.wallDetails,
          ccwAblation: r.gold.ccwAblation,
        },
      })),
    diopter: [...results.diopter]
      .sort((a, b) => b.score - a.score)
      .map((r) => ({
        score: Number(r.score.toFixed(1)),
        archKind: r.archKind,
        bounceWallCount: r.bounceWallCount,
        pureStatues: r.pureStatues,
        level: r.level,
        metrics: {
          ticks: r.gold.ticks,
          couplingDepth: r.gold.couplingDepth,
          legalSpace: r.gold.legalSpace,
          solveMs: r.gold.solveMs,
          nearMissCount: r.gold.nearMissCount,
          opticalRulesFired: r.gold.opticalRulesFired,
          eventsHit: r.gold.eventsHit,
          placementText: r.gold.placementText,
          traceText: r.gold.traceText,
          asciiBoard: r.gold.asciiBoard,
          wallDetails: r.gold.wallDetails,
          ccwAblation: r.gold.ccwAblation,
        },
      })),
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(dump, null, 2));
  return dump;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.audit) {
    auditFile(args.out || 'src/levels/_r1_ch6_switcheroo.json');
  } else {
    const outPath = args.out || '/tmp/ch6_switcheroo_pool.json';
    const rng = mulberry32(args.seed);
    const results = { refract: [], diopter: [] };
    if (args.slot === 'all' || args.slot === 'refract') {
      results.refract = mineRefract(rng, args.refractTrials, 15);
      writePool(outPath, results);
    }
    if (args.slot === 'all' || args.slot === 'diopter') {
      results.diopter = mineDiopter(rng, args.diopterTrials, args.diopterPool, {
        minWallsOverride: args.minDiopterWalls,
        onHit: (list) => {
          results.diopter = list;
          writePool(outPath, results);
        },
      });
    }

    const dump = writePool(outPath, results);
    console.log(`\nSaved raw pool (${dump.refract.length} refract, ${dump.diopter.length} diopter) to ${outPath}`);
  }
}
