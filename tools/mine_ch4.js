#!/usr/bin/env node
/**
 * BLINK— Chapter 4 (Optics) Deterministic Procedural Level Miner (Round 3 — Adversarial Critic B Hardened)
 *
 * Includes full Critic B Anti-Visual-Fit & Readability Metrics Engine:
 *   - perScrapPin (independent legal anchor count covering each scrap's winning-awake color arrows)
 *   - wakeExactWinSet (total placements waking the exact winning T0 arrow set)
 *   - wakeWinAndDodgeAllTargets (placements in wakeExactWinSet leaving EVERY target uncovered/LIT)
 *   - uniqEnd (distinct final arrow-position outcomes across near-misses)
 *   - nmWakeWin (near-misses strictly inside wakeExactWinSet)
 *   - hasChainBlock (strict silent chain-block detector)
 *   - hasDecoupledPeg (detects non-interacting filler/peg arrows)
 *
 * Usage:
 *   node tools/mine_ch4.js --calibrate          # Verify Critic B metrics against existing ch4_candidates.json
 *   node tools/mine_ch4.js --slot filter-stop-r3
 *   node tools/mine_ch4.js --slot umbra-r3
 *   node tools/mine_ch4.js --emit-r3            # Export approved Round 1 winners + Round 3 rebuilds to src/levels/ch4_candidates.json
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  computeVisibilityGrid,
  DIRS,
  isArrowHidden,
  isOpaquePocket,
  simulateBlink,
  simulateLevel,
  singleGelColor,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  getLegalArrowCells,
  getLegalScrapAnchors,
  scrapSignature,
  solveLevel,
} from '../src/solver_core.js';

// ============================================================================
// Deterministic Seeded PRNG (mulberry32)
// ============================================================================
function createRng(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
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

// ============================================================================
// Shape Library (normalized to minR=0, minC=0)
// ============================================================================
const SHAPES = {
  '1x2': [[0, 0], [0, 1]],
  '2x1': [[0, 0], [1, 0]],
  '2x2': [[0, 0], [0, 1], [1, 0], [1, 1]],
  '2x3': [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]],
  '3x2': [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
  '2x4': [[0, 0], [0, 1], [0, 2], [0, 3], [1, 0], [1, 1], [1, 2], [1, 3]],
  '3x3': [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2]],
  '1x3': [[0, 0], [0, 1], [0, 2]],
  '3x1': [[0, 0], [1, 0], [2, 0]],
  '1x4': [[0, 0], [0, 1], [0, 2], [0, 3]],
  '4x1': [[0, 0], [1, 0], [2, 0], [3, 0]],
  L3: [[0, 0], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_R: [[0, 0], [1, 0], [1, 1], [2, 0]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]],
};

function makeScrap(kind, shapeKey, pinnedAt = null) {
  const prefix = kind === 'red' ? 'Red' : kind === 'blue' ? 'Blue' : '';
  const scrap = {
    id: `${prefix}${shapeKey}`,
    kind,
    shape: SHAPES[shapeKey].map(([r, c]) => [r, c]),
  };
  if (pinnedAt) scrap.pinnedAt = pinnedAt;
  return scrap;
}

// ============================================================================
// Adversarial Critic B Metrics Engine (Exact Anti-Visual-Fit & Readability)
// ============================================================================
function detectChainBlocks(simResult) {
  const chainBlocks = [];
  const br = simResult.blinkResults ? simResult.blinkResults[0] : simResult;
  const frames = br.frames || [];
  const eventLog = br.eventLog || [];
  for (const f of frames) {
    const explainedTurnIds = new Set();
    for (const ev of eventLog) {
      if (ev.tick !== f.tick) continue;
      if (ev.event === 'WALL_BOUNCE' && ev.arrows[0]) explainedTurnIds.add(ev.arrows[0]);
      else if (ev.event === 'STATUE_BOUNCE' && ev.arrows[0]) explainedTurnIds.add(ev.arrows[0]);
      else if (ev.event === 'CLASH_HEAD_ON' || ev.event === 'CLASH_CONVERGE') {
        for (const id of ev.arrows) explainedTurnIds.add(id);
      }
    }
    for (const act of f.actions) {
      if (act.action === 'TURN' && !explainedTurnIds.has(act.id)) {
        chainBlocks.push({ tick: f.tick, id: act.id, at: act.from });
      }
    }
  }
  return chainBlocks;
}

/**
 * Compute full Critic B optics anti-visual-fit metrics on a standard 2-scrap level.
 */
function computeCriticBMetrics(level, sol) {
  const scraps = level.scraps;
  const arrows = level.arrows;
  const targets = level.targets;
  const winAnchors = sol.blinkPlacements[0];
  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, scraps, winAnchors);

  // Winning initially-awake arrow set at T0
  const winAwakeMask = arrows.map((a) => isArrowHidden(winGrid[a.r][a.c], a.color));
  const winAwakeKey = winAwakeMask.map((b) => (b ? '1' : '0')).join('');

  // Independent perScrapPin for each scrap
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
  const perScrapPin = scraps.map((s, sIdx) => {
    // Arrows in winAwakeSet that rely on scrap kind (same color or black)
    const mustCover = arrows.filter(
      (a, aIdx) => winAwakeMask[aIdx] && (a.color === s.kind || a.color === 'black')
    );
    // Arrows NOT in winAwakeSet of the exact same color as scrap (must NOT be covered by scrap)
    const mustDodge = arrows.filter(
      (a, aIdx) => !winAwakeMask[aIdx] && a.color === s.kind
    );
    let coverCount = 0;
    let exactCount = 0;
    for (const [ar, ac] of anchorsPerScrap[sIdx]) {
      const cells = new Set(s.shape.map(([dr, dc]) => `${ar + dr},${ac + dc}`));
      const coversAll = mustCover.every((a) => cells.has(`${a.r},${a.c}`));
      if (coversAll) {
        coverCount++;
        if (mustDodge.every((a) => !cells.has(`${a.r},${a.c}`))) {
          exactCount++;
        }
      }
    }
    return {
      id: s.id,
      total: anchorsPerScrap[sIdx].length,
      coverCount,
      exactCount,
    };
  });

  // Exhaustive pass across all legal placements for wakeExactWinSet, wakeWinAndDodgeAllTargets, uniqEnd, nmWakeWin
  const sameSig = scrapSignature(scraps[0]) === scrapSignature(scraps[1]);
  let wakeAll = 0;
  let wakeExactWinSet = 0;
  let wakeWinAndDodgeAllTargets = 0;
  let nmCount = 0;
  let nmWakeWin = 0;
  const uniqEndSet = new Set();
  const wakeWinT1Sigs = new Set();

  for (let i = 0; i < anchorsPerScrap[0].length; i++) {
    const startJ = sameSig ? i : 0;
    for (let j = startJ; j < anchorsPerScrap[1].length; j++) {
      const anchors = [anchorsPerScrap[0][i], anchorsPerScrap[1][j]];
      const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
      let awakeKey = '';
      let allAwake = true;
      for (let aIdx = 0; aIdx < arrows.length; aIdx++) {
        const a = arrows[aIdx];
        const h = isArrowHidden(grid[a.r][a.c], a.color);
        awakeKey += h ? '1' : '0';
        if (!h) allAwake = false;
      }
      if (allAwake) wakeAll++;
      const isWakeWin = awakeKey === winAwakeKey;
      if (isWakeWin) {
        wakeExactWinSet++;
        const dodgesAllTargets = targets.every(([tr, tc]) => grid[tr][tc].scrapCount === 0);
        if (dodgesAllTargets) wakeWinAndDodgeAllTargets++;
      }

      const res = simulateBlink(level, arrows, anchors, { recordFrames: isWakeWin });
      if (isWakeWin) {
        const f1 = res.frames && res.frames[0];
        if (f1) {
          const evs = res.eventLog.filter((e) => e.tick === 1).map((e) => e.event).sort().join('+');
          const moves = f1.actions.map((a) => `${a.id}:${a.action}:${a.to[0]},${a.to[1]},${a.toDir}`).join('|');
          wakeWinT1Sigs.add(`${evs}#${moves}`);
        } else {
          wakeWinT1Sigs.add(res.status);
        }
      }
      if (!res.won && res.status === 'SETTLED' && res.ticks > 0 && res.filledTargets === targets.length - 1) {
        nmCount++;
        const endKey = res.finalArrows.map((fa) => `${fa.id}@${fa.r},${fa.c}`).join('|');
        uniqEndSet.add(endKey);
        if (isWakeWin) nmWakeWin++;
      }
    }
  }

  // Winning trace deep checks: chain-blocks, decoupled peg arrows, active span
  const winSim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const chainBlocks = detectChainBlocks(winSim);
  const br = winSim.blinkResults[0];
  const frames = br.frames || [];

  // Per-arrow interaction & trajectory check
  const interactedWithOther = new Set();
  for (const ev of br.eventLog) {
    if (
      ev.event === 'STATUE_BOUNCE' ||
      ev.event === 'CLASH_HEAD_ON' ||
      ev.event === 'CLASH_CONVERGE'
    ) {
      for (const id of ev.arrows) interactedWithOther.add(id);
    }
  }
  const visitedByArrow = new Map();
  const moveCountByArrow = new Map();
  const turnCountByArrow = new Map();
  for (const a of arrows) {
    visitedByArrow.set(a.id, new Set([`${a.r},${a.c}`]));
    moveCountByArrow.set(a.id, 0);
    turnCountByArrow.set(a.id, 0);
  }
  for (const f of frames) {
    for (const act of f.actions) {
      if (act.action === 'MOVE') {
        moveCountByArrow.set(act.id, moveCountByArrow.get(act.id) + 1);
        visitedByArrow.get(act.id).add(`${act.to[0]},${act.to[1]}`);
      } else if (act.action === 'TURN') {
        turnCountByArrow.set(act.id, turnCountByArrow.get(act.id) + 1);
      }
    }
  }
  // Also count shared/vacated cell between two different arrows as interaction!
  for (let i = 0; i < arrows.length; i++) {
    for (let j = i + 1; j < arrows.length; j++) {
      const sA = visitedByArrow.get(arrows[i].id);
      const sB = visitedByArrow.get(arrows[j].id);
      for (const cellKey of sA) {
        if (sB.has(cellKey)) {
          interactedWithOther.add(arrows[i].id);
          interactedWithOther.add(arrows[j].id);
          break;
        }
      }
    }
  }

  // A decoupled peg arrow: moved without turning/bouncing/clashing AND never shared a cell with any other arrow!
  const decoupledPegs = arrows
    .filter((a) => !interactedWithOther.has(a.id) && turnCountByArrow.get(a.id) === 0)
    .map((a) => a.id);

  // Also stricter: arrows that have zero inter-arrow interaction at all (even if wall-bouncing alone)
  const nonInteractingArrows = arrows
    .filter((a) => !interactedWithOther.has(a.id))
    .map((a) => a.id);

  // Active board bounding span
  const activeRows = new Set();
  const activeCols = new Set();
  for (const [r, c] of targets) { activeRows.add(r); activeCols.add(c); }
  for (const [r, c] of (level.walls || [])) { activeRows.add(r); activeCols.add(c); }
  for (const s of visitedByArrow.values()) {
    for (const k of s) {
      const [r, c] = k.split(',').map(Number);
      activeRows.add(r);
      activeCols.add(c);
    }
  }
  for (let sIdx = 0; sIdx < scraps.length; sIdx++) {
    const [ar, ac] = winAnchors[sIdx];
    for (const [dr, dc] of scraps[sIdx].shape) {
      activeRows.add(ar + dr);
      activeCols.add(ac + dc);
    }
  }
  const rowSpan = Math.max(...activeRows) - Math.min(...activeRows) + 1;
  const colSpan = Math.max(...activeCols) - Math.min(...activeCols) + 1;

  return {
    perScrapPin,
    minPin: Math.min(...perScrapPin.map((p) => p.exactCount)),
    wakeAll,
    wakeExactWinSet,
    wakeWinAndDodgeAllTargets,
    nmCount,
    uniqEnd: uniqEndSet.size,
    nmWakeWin,
    distinctT1InWakeWin: wakeWinT1Sigs.size,
    chainBlocks,
    hasChainBlock: chainBlocks.length > 0,
    decoupledPegs,
    nonInteractingArrows,
    rowSpan,
    colSpan,
    hasScrapOverlap: winSim.hasScrapOverlap,
  };
}

// ============================================================================
// Fast Early-Exit Uniqueness Checkers & Trace Analyzers
// ============================================================================
function fastCountStandardSolutions(level, maxCount = 2) {
  const scraps = level.scraps;
  const a0 = getLegalScrapAnchors(level, scraps[0]);
  const a1 = getLegalScrapAnchors(level, scraps[1]);
  const sameSig = scrapSignature(scraps[0]) === scrapSignature(scraps[1]);
  let wins = 0;
  let winAnchors = null;
  for (let i = 0; i < a0.length; i++) {
    const startJ = sameSig ? i : 0;
    for (let j = startJ; j < a1.length; j++) {
      const anchors = [a0[i], a1[j]];
      const res = simulateBlink(level, level.arrows, anchors, { recordFrames: false });
      if (res.won) {
        wins++;
        winAnchors = anchors;
        if (wins >= maxCount) return { wins, winAnchors };
      }
    }
  }
  return { wins, winAnchors };
}

function analyzeWinningTrace(level, sol) {
  const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const anchors = sol.blinkPlacements[0];
  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, anchors);
  const br = sim.blinkResults[0];
  const frames = br.frames || [];
  const initArrows = level.arrows;
  const finalArrows = br.finalArrows;

  const movedIds = new Set();
  const bouncedStatueIds = new Set();
  const bouncedWallKeys = new Set();

  const traj = new Map();
  for (const a of initArrows) {
    traj.set(a.id, [
      {
        tick: 0,
        r: a.r,
        c: a.c,
        dir: a.dir,
        action: 'START',
        isPocket: isOpaquePocket(grid[a.r][a.c]),
        singleGel: singleGelColor(grid[a.r][a.c]),
      },
    ]);
  }

  for (const f of frames) {
    for (const act of f.actions) {
      if (act.action === 'MOVE') movedIds.add(act.id);
      if (act.action !== 'FROZEN') {
        const [r, c] = act.to;
        traj.get(act.id).push({
          tick: f.tick,
          r,
          c,
          dir: act.toDir,
          action: act.action,
          isPocket: isOpaquePocket(grid[r][c]),
          singleGel: singleGelColor(grid[r][c]),
        });
      }
    }
  }

  for (const ev of br.eventLog) {
    if (ev.event === 'STATUE_BOUNCE' && ev.arrows.length >= 2) bouncedStatueIds.add(ev.arrows[1]);
    if (ev.event === 'WALL_BOUNCE') bouncedWallKeys.add(`${ev.cell[0]},${ev.cell[1]}`);
  }

  const oppositeGelTargetBrakes = [];
  const blackSingleGelTargetBrakes = [];
  const targetKeys = new Set(level.targets.map(([r, c]) => `${r},${c}`));
  const preFilledTargets = initArrows.filter((a) => targetKeys.has(`${a.r},${a.c}`)).length;

  for (const [tr, tc] of level.targets) {
    const a = finalArrows.find((fa) => fa.r === tr && fa.c === tc);
    if (!a) continue;
    const gel = singleGelColor(grid[tr][tc]);
    if (movedIds.has(a.id)) {
      if ((a.color === 'red' && gel === 'blue') || (a.color === 'blue' && gel === 'red')) {
        oppositeGelTargetBrakes.push({ id: a.id, color: a.color, target: [tr, tc], gel });
      }
      if (a.color === 'black' && gel !== null) {
        blackSingleGelTargetBrakes.push({ id: a.id, target: [tr, tc], gel });
      }
    }
  }

  const deadArrows = initArrows.filter((a) => !movedIds.has(a.id) && !bouncedStatueIds.has(a.id));
  const unbouncedWalls = (level.walls || []).filter(([wr, wc]) => !bouncedWallKeys.has(`${wr},${wc}`));

  // Umbra direct clash split analysis
  const clashEvents = br.eventLog.filter(
    (e) => e.event === 'CLASH_CONVERGE' || e.event === 'CLASH_HEAD_ON'
  );
  let clashInPocket = false;
  const clashArrowIds = new Set();
  for (const ce of clashEvents) {
    for (const id of ce.arrows) clashArrowIds.add(id);
    const f = frames.find((fr) => fr.tick === ce.tick);
    if (!f) continue;
    for (const id of ce.arrows) {
      const act = f.actions.find((x) => x.id === id);
      if (act && isOpaquePocket(grid[act.from[0]][act.from[1]])) clashInPocket = true;
    }
  }

  let pocketExitBraker = null;
  let pocketExitRunner = null;
  for (const a of finalArrows) {
    if (!clashArrowIds.has(a.id)) continue;
    const steps = traj.get(a.id);
    if (!steps || steps.length < 2) continue;
    if (!steps.some((s) => s.isPocket)) continue;
    const last = steps[steps.length - 1];
    if (last.action === 'MOVE' && last.singleGel !== null && !isArrowHidden(grid[last.r][last.c], a.color)) {
      pocketExitBraker = { id: a.id, color: a.color, gel: last.singleGel, cell: [last.r, last.c] };
    }
    let seenPocket = false;
    for (let k = 0; k < steps.length - 1; k++) {
      if (steps[k].isPocket) seenPocket = true;
      if (seenPocket && !steps[k].isPocket && steps[k].singleGel !== null && steps[k].singleGel === a.color) {
        pocketExitRunner = { id: a.id, color: a.color, gel: steps[k].singleGel, cell: [steps[k].r, steps[k].c] };
        break;
      }
    }
  }

  return {
    sim,
    grid,
    movedIds,
    oppositeGelTargetBrakes,
    blackSingleGelTargetBrakes,
    preFilledTargets,
    deadArrows,
    unbouncedWalls,
    clashInPocket,
    pocketExitBraker,
    pocketExitRunner,
    directClashSplit:
      !!pocketExitBraker && !!pocketExitRunner && pocketExitBraker.id !== pocketExitRunner.id,
  };
}

function getAnchorPairs(rows, cols, s0, s1, { requireOverlap = false, forbidOverlap = false, minOverlap = 1 } = {}) {
  const dummy = { rows, cols };
  const a0 = getLegalScrapAnchors(dummy, s0);
  const a1 = getLegalScrapAnchors(dummy, s1);
  const pairs = [];
  for (const p0 of a0) {
    const set0 = new Set(s0.shape.map(([dr, dc]) => `${p0[0] + dr},${p0[1] + dc}`));
    for (const p1 of a1) {
      let overlap = 0;
      let only0 = 0;
      let only1 = 0;
      let adjacent = false;
      const set1 = new Set(s1.shape.map(([dr, dc]) => `${p1[0] + dr},${p1[1] + dc}`));
      for (const k of set0) {
        if (set1.has(k)) overlap++;
        else only0++;
      }
      for (const k of set1) {
        if (!set0.has(k)) only1++;
      }
      if (requireOverlap && (overlap < minOverlap || only0 < 1 || only1 < 1)) continue;
      if (forbidOverlap && overlap > 0) continue;
      if (overlap === 0) {
        // Check 4-adjacency so the two gels actually border each other!
        for (const [dr, dc] of s0.shape) {
          const r = p0[0] + dr;
          const c = p0[1] + dc;
          if (
            set1.has(`${r - 1},${c}`) ||
            set1.has(`${r + 1},${c}`) ||
            set1.has(`${r},${c - 1}`) ||
            set1.has(`${r},${c + 1}`)
          ) {
            adjacent = true;
            break;
          }
        }
        if (!adjacent) continue;
      }
      pairs.push({ a0: p0, a1: p1, overlap, only0, only1 });
    }
  }
  return pairs;
}

function sampleCells(rng, rows, cols, grid, count, forbiddenSet, filterFn = null) {
  const pool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (forbiddenSet.has(k)) continue;
      if (filterFn && !filterFn(r, c, grid[r][c])) continue;
      pool.push([r, c]);
    }
  }
  if (pool.length < count) return null;
  return shuffle(rng, pool).slice(0, count);
}

// ============================================================================
// ROUND 3 REBUILD 1: ch4-filter-stop-d/e/f (BEFORE Crossweave!)
//   - 5x6 standard exercise, 2 gels (1 Red + 1 Blue), pure Red + Blue arrows (NO K1)
//   - STRICTLY NO OPAQUE_POCKET_WAKE, NO SINGLE_GEL_BRAKE_BLACK
//   - At least 1 moved arrow brakes on target under opposite single gel
//   - depth in [2, 4], ticks in [3, 5], 0-1 walls, zero chain-blocks, zero dead arrows/walls
//   - perScrapPin >= 3 for EACH scrap, wakeExactWinSet >= 10, wakeWinAndDodgeAllTargets >= 2
//   - nearMissCount >= 12, uniqEnd >= 4, nmWakeWin >= 3, ratio <= 1.0%, raw=1, eff=1
// ============================================================================
function mineFilterStopR3(rng, maxTrials = 80000) {
  const rows = 5;
  const cols = 6;
  // Compact & versatile Red+Blue shapes (12-20 anchors each on 5x6 so perScrapPin >= 3 is super natural!)
  const scrapPairs = [
    ['red', '2x2', 'blue', '2x2'],
    ['red', '2x2', 'blue', 'L3'],
    ['red', '2x2', 'blue', 'L3_BR'],
    ['red', 'L3_TR', 'blue', '2x2'],
    ['red', '2x2', 'blue', 'T4'],
    ['red', 'T4_D', 'blue', '2x2'],
    ['red', '2x3', 'blue', '2x2'],
    ['red', '2x2', 'blue', '3x2'],
    ['red', '2x3', 'blue', 'L3_TL'],
    ['red', 'L3_BR', 'blue', '2x3'],
    ['red', 'T4', 'blue', 'L3_TR'],
    ['red', 'L3', 'blue', 'T4_L'],
    ['red', '2x3', 'blue', '3x2'],
    ['red', 'Plus', 'blue', '2x2'],
    ['red', '2x2', 'blue', 'Plus'],
    ['red', '1x3', 'blue', '2x2'],
    ['red', '2x2', 'blue', '3x1'],
    ['red', 'T4_R', 'blue', '2x3'],
    ['red', '2x3', 'blue', 'T4_D'],
    ['red', '1x3', 'blue', '3x2'],
    ['red', '2x3', 'blue', '3x1'],
  ];

  // Pre-cache anchor pairs per (shape0, shape1, mode) for blistering speed!
  const pairCache = new Map();
  function getCachedPairs(s0, s1, mode) {
    const key = `${s0.id}|${s1.id}|${mode}`;
    if (!pairCache.has(key)) {
      pairCache.set(
        key,
        mode === 'disjoint'
          ? getAnchorPairs(rows, cols, s0, s1, { forbidOverlap: true })
          : getAnchorPairs(rows, cols, s0, s1, { requireOverlap: true, minOverlap: 1 })
      );
    }
    return pairCache.get(key);
  }

  const found = [];
  const seenKeys = new Set();

  for (let trial = 0; trial < maxTrials; trial++) {
    const [k0, sh0, k1, sh1] = pick(rng, scrapPairs);
    const s0 = makeScrap(k0, sh0);
    const s1 = makeScrap(k1, sh1);
    // 60% disjoint adjacent gels (ZERO opaque cells at all — purest pre-Crossweave!), 40% overlapping (non-opaque-waking!)
    const mode = rng() < 0.6 ? 'disjoint' : 'overlap';
    const pairs = getCachedPairs(s0, s1, mode);
    if (pairs.length === 0) continue;
    const pair = pick(rng, pairs);
    const anchors = [pair.a0, pair.a1];
    const { grid } = computeVisibilityGrid(rows, cols, [s0, s1], anchors);

    const occupied = new Set();
    const numWalls = pick(rng, [0, 0, 1]);
    const walls = [];
    if (numWalls > 0) {
      const wCells = sampleCells(rng, rows, cols, grid, numWalls, occupied);
      if (!wCells) continue;
      for (const [r, c] of wCells) {
        walls.push([r, c]);
        occupied.add(`${r},${c}`);
      }
    }

    // 2 or 3 pure Red+Blue arrows (NO black!)
    const roster = pick(rng, [
      [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
      [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
      [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }, { id: 'B2', color: 'blue', turn: 'CW' }],
      [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'R2', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
    ]);

    const arrows = [];
    let ok = true;
    for (let i = 0; i < roster.length; i++) {
      const spec = roster[i];
      // Prefer interior cells (r in 1..3, c in 1..4) to prevent edge-locking!
      const preferInterior = rng() < 0.75;
      const filterFn = (r, c, cell) => {
        if (preferInterior && (r === 0 || r === rows - 1 || c === 0 || c === cols - 1)) return false;
        // Must NOT start both colors in an opaque pocket! Prefer single-gel starts!
        const gel = singleGelColor(cell);
        if (i < 2) {
          return gel === spec.color;
        }
        // 3rd arrow: either moving in its own single gel OR frozen under opposite single gel as SHARED_GEL_STATUE!
        return gel !== null;
      };
      const pts = sampleCells(rng, rows, cols, grid, 1, occupied, filterFn);
      if (!pts) {
        ok = false;
        break;
      }
      const [r, c] = pts[0];
      occupied.add(`${r},${c}`);
      arrows.push({ ...spec, r, c, dir: pick(rng, DIRS) });
    }
    if (!ok) continue;

    const baseLevel = {
      id: 'tmp',
      chapter: 4,
      title: 'Filter Stop',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      arrows,
      scraps: [s0, s1],
    };

    const sim = simulateBlink(baseLevel, arrows, anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 3 || sim.ticks > 5) continue;

    // HARD GATE: strictly NO OPAQUE_POCKET_WAKE, NO SINGLE_GEL_BRAKE_BLACK!
    if (sim.events.includes('OPAQUE_POCKET_WAKE') || sim.events.includes('SINGLE_GEL_BRAKE_BLACK')) continue;
    // Must hit SHARED_GEL_STATUE or STATUE_BOUNCE or WALL_BOUNCE
    if (
      !sim.events.includes('SHARED_GEL_STATUE') &&
      !sim.events.includes('STATUE_BOUNCE') &&
      !sim.events.includes('WALL_BOUNCE')
    ) {
      continue;
    }
    // Zero silent chain-blocks!
    if (detectChainBlocks(sim).length > 0) continue;

    const movedIds = new Set();
    for (const f of sim.frames) {
      for (const act of f.actions) {
        if (act.action === 'MOVE') movedIds.add(act.id);
      }
    }

    const oppBraked = sim.finalArrows.filter((fa) => {
      if (!movedIds.has(fa.id)) return false;
      const gel = singleGelColor(grid[fa.r][fa.c]);
      return (fa.color === 'red' && gel === 'blue') || (fa.color === 'blue' && gel === 'red');
    });
    if (oppBraked.length === 0) continue;

    const startKeys = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const movedFinals = sim.finalArrows.filter((fa) => movedIds.has(fa.id));
    if (movedFinals.length < 2) continue;

    const targets = movedFinals.map((fa) => [fa.r, fa.c]);
    if (targets.some(([r, c]) => startKeys.has(`${r},${c}`))) continue;

    const testLevel = { ...baseLevel, targets };
    const fast = fastCountStandardSolutions(testLevel, 2);
    if (fast.wins !== 1) continue;

    // Determine exact requiredEvents (after checking overlap necessity via solveLevel)
    const probeAudit = solveLevel({ ...testLevel, requiredEvents: [] });
    if (
      probeAudit.rawSolutions !== 1 ||
      probeAudit.uniqueEffectiveSolutions !== 1 ||
      probeAudit.redundantPieces.length > 0 ||
      probeAudit.nearMissCount < 12 ||
      probeAudit.solutionRatio > 0.01
    ) {
      continue;
    }
    const probeSol = probeAudit.effectiveSolutions[0];
    if (probeSol.events.includes('OPAQUE_POCKET_WAKE') || probeSol.events.includes('SINGLE_GEL_BRAKE_BLACK')) {
      continue;
    }
    if (probeSol.events.length < 2 || probeSol.events.length > 4) continue;

    const candidate = { ...testLevel, requiredEvents: [...probeSol.events] };
    const audit = solveLevel(candidate);
    const { status, warnings } = evaluateAudit(candidate, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const sol = audit.effectiveSolutions[0];
    const analysis = analyzeWinningTrace(candidate, sol);
    if (analysis.deadArrows.length > 0 || analysis.unbouncedWalls.length > 0) continue;
    if (analysis.oppositeGelTargetBrakes.length < 1) continue;

    // HARD CRITIC B GATES!
    const cb = computeCriticBMetrics(candidate, sol);
    if (cb.hasChainBlock) continue;
    if (cb.minPin < 3) continue;
    if (cb.wakeExactWinSet < 10) continue;
    if (cb.wakeWinAndDodgeAllTargets < 2) continue;
    if (cb.uniqEnd < 4) continue;
    if (cb.nmWakeWin < 3) continue;
    if (cb.decoupledPegs.length > 0) continue;

    const overlapTag = cb.hasScrapOverlap ? 'OVL' : 'DISJ';
    const sig = `${s0.id}+${s1.id}|${overlapTag}|${sol.events.sort().join(',')}|${arrows.length}a|${walls.length}w`;
    if (seenKeys.has(sig)) continue;
    seenKeys.add(sig);

    const score =
      (!cb.hasScrapOverlap ? 35 : 0) + // Zero opaque overlap before Crossweave is pure gold!
      analysis.oppositeGelTargetBrakes.length * 35 +
      (sol.events.includes('SHARED_GEL_STATUE') ? 30 : 0) +
      (cb.nonInteractingArrows.length === 0 ? 25 : 0) +
      Math.min(cb.wakeWinAndDodgeAllTargets, 12) * 5 +
      Math.min(cb.nmWakeWin, 15) * 4 +
      Math.min(cb.uniqEnd, 12) * 5 +
      Math.min(cb.wakeExactWinSet, 30) * 1.0 +
      Math.min(cb.minPin, 8) * 5 -
      walls.length * 6;

    found.push({
      level: candidate,
      audit,
      sol,
      analysis,
      cb,
      score,
      slot: 'ch4-filter-stop',
      asciiBoard: formatAsciiBoard(candidate),
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// ============================================================================
// ROUND 3 REBUILD 2: ch4-umbra-d/e/f (Opaque-Pocket Clash + Opposite-Gel Split!)
//   - 5x6 standard exercise, 2 gels (1 Red + 1 Blue), AT LEAST ONE scrap area <= 5
//   - Pure Red+Blue preferred (or post-Eclipse K1), ZERO decoupled peg arrows, ZERO chain-blocks
//   - Must hit OPAQUE_POCKET_WAKE + (CLASH_CONVERGE | CLASH_HEAD_ON) + OVERLAP_REQUIRED
//   - Direct clash split: one clashing arrow brakes in single gel, other runs in matching single gel
//   - depth in [4, 5], ticks in [4, 5]
//   - perScrapPin >= 3 for EACH scrap, wakeExactWinSet >= 8, distinctT1InWakeWin >= 2
//   - nearMissCount >= 12, uniqEnd >= 4, nmWakeWin >= 2, ratio <= 1.0%, raw=1, eff=1
// ============================================================================
function mineUmbraR3(rng, maxTrials = 160000) {
  const rows = 5;
  const cols = 6;
  // Every pair has at least one scrap with area <= 5 (NO twin 6-cell slabs!)
  const scrapPairs = [
    ['red', '2x2', 'blue', '2x3'],
    ['red', '2x3', 'blue', '2x2'],
    ['red', '2x2', 'blue', '3x2'],
    ['red', '3x2', 'blue', '2x2'],
    ['red', '2x2', 'blue', '2x2'],
    ['red', 'T4', 'blue', '2x3'],
    ['red', 'T4_D', 'blue', '2x3'],
    ['red', '2x3', 'blue', 'T4'],
    ['red', '2x3', 'blue', 'T4_D'],
    ['red', 'T4_R', 'blue', '3x2'],
    ['red', '3x2', 'blue', 'T4_L'],
    ['red', 'Plus', 'blue', '2x3'],
    ['red', '2x3', 'blue', 'Plus'],
    ['red', 'Plus', 'blue', '3x2'],
    ['red', '3x2', 'blue', 'Plus'],
    ['red', 'Plus', 'blue', '2x2'],
    ['red', '2x2', 'blue', 'Plus'],
    ['red', 'T4', 'blue', '2x2'],
    ['red', '2x2', 'blue', 'T4_D'],
    ['red', 'L3_BR', 'blue', '2x3'],
    ['red', '2x3', 'blue', 'L3_TL'],
    ['red', 'L3', 'blue', '3x2'],
    ['red', '3x2', 'blue', 'L3_TR'],
    ['red', 'T4', 'blue', 'T4_D'],
    ['red', 'T4_R', 'blue', '2x2'],
  ];

  const pairCache = new Map();
  function getCachedPairs(s0, s1) {
    const key = `${s0.id}|${s1.id}`;
    if (!pairCache.has(key)) {
      pairCache.set(
        key,
        getAnchorPairs(rows, cols, s0, s1, { requireOverlap: true, minOverlap: 1 }).filter(
          (p) => p.only0 >= 1 && p.only1 >= 1
        )
      );
    }
    return pairCache.get(key);
  }

  const found = [];
  const seenKeys = new Set();

  for (let trial = 0; trial < maxTrials; trial++) {
    const [k0, sh0, k1, sh1] = pick(rng, scrapPairs);
    const s0 = makeScrap(k0, sh0);
    const s1 = makeScrap(k1, sh1);
    const pairs = getCachedPairs(s0, s1);
    if (pairs.length === 0) continue;
    const pair = pick(rng, pairs);
    const anchors = [pair.a0, pair.a1];
    const { grid } = computeVisibilityGrid(rows, cols, [s0, s1], anchors);

    const occupied = new Set();
    const numWalls = pick(rng, [0, 0, 1, 1]);
    const walls = [];
    if (numWalls > 0) {
      const wCells = sampleCells(rng, rows, cols, grid, numWalls, occupied);
      if (!wCells) continue;
      for (const [r, c] of wCells) {
        walls.push([r, c]);
        occupied.add(`${r},${c}`);
      }
    }

    // Strongly prefer pure Red+Blue (75%) so Umbra fits cleanly BEFORE Eclipse; 25% with K1 for post-Eclipse comparison
    const roster =
      rng() < 0.75
        ? pick(rng, [
            [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
            [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
            [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }, { id: 'R2', color: 'red', turn: 'CW' }],
            [{ id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }, { id: 'B2', color: 'blue', turn: 'CW' }],
          ])
        : pick(rng, [
            [{ id: 'K1', color: 'black', turn: 'CW' }, { id: 'R1', color: 'red', turn: 'CW' }],
            [{ id: 'K1', color: 'black', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
            [{ id: 'K1', color: 'black', turn: 'CW' }, { id: 'R1', color: 'red', turn: 'CW' }, { id: 'B1', color: 'blue', turn: 'CW' }],
          ]);

    const arrows = [];
    let ok = true;
    const preferInterior = rng() < 0.75;
    for (let i = 0; i < roster.length; i++) {
      const spec = roster[i];
      const filterFn = (r, c, cell) => {
        if (preferInterior && (r === 0 || r === rows - 1 || c === 0 || c === cols - 1)) return false;
        if (spec.color === 'black') return isOpaquePocket(cell);
        if (i < 2) return rng() < 0.65 ? isOpaquePocket(cell) : isArrowHidden(cell, spec.color);
        return cell.scrapCount > 0;
      };
      const pts = sampleCells(rng, rows, cols, grid, 1, occupied, filterFn);
      if (!pts) {
        ok = false;
        break;
      }
      const [r, c] = pts[0];
      occupied.add(`${r},${c}`);
      arrows.push({ ...spec, r, c, dir: pick(rng, DIRS) });
    }
    if (!ok) continue;

    const baseLevel = {
      id: 'tmp',
      chapter: 4,
      title: 'Umbra',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      arrows,
      scraps: [s0, s1],
    };

    const sim = simulateBlink(baseLevel, arrows, anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 5) continue;
    if (!sim.events.includes('OPAQUE_POCKET_WAKE')) continue;
    if (!sim.events.includes('CLASH_CONVERGE') && !sim.events.includes('CLASH_HEAD_ON')) continue;
    if (detectChainBlocks(sim).length > 0) continue;

    const movedIds = new Set();
    for (const f of sim.frames) {
      for (const act of f.actions) {
        if (act.action === 'MOVE') movedIds.add(act.id);
      }
    }
    const movedFinals = sim.finalArrows.filter((fa) => movedIds.has(fa.id));
    if (movedFinals.length < 2) continue;

    const startKeys = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const targets = movedFinals.map((fa) => [fa.r, fa.c]);
    if (targets.some(([r, c]) => startKeys.has(`${r},${c}`))) continue;

    // Fast pre-check for direct clash split!
    const preAnalysis = analyzeWinningTrace({ ...baseLevel, targets }, { blinkPlacements: [anchors] });
    if (!preAnalysis.clashInPocket || !preAnalysis.directClashSplit) continue;
    if (preAnalysis.deadArrows.length > 0 || preAnalysis.unbouncedWalls.length > 0) continue;

    const testLevel = { ...baseLevel, targets };
    const fast = fastCountStandardSolutions(testLevel, 2);
    if (fast.wins !== 1) continue;

    const probeAudit = solveLevel({ ...testLevel, requiredEvents: [] });
    if (
      probeAudit.rawSolutions !== 1 ||
      probeAudit.uniqueEffectiveSolutions !== 1 ||
      probeAudit.redundantPieces.length > 0 ||
      !probeAudit.requiresOverlap ||
      probeAudit.nearMissCount < 12 ||
      probeAudit.solutionRatio > 0.01
    ) {
      continue;
    }
    const probeSol = probeAudit.effectiveSolutions[0];
    if (probeSol.events.length < 4 || probeSol.events.length > 5) continue;

    const candidate = { ...testLevel, requiredEvents: [...probeSol.events] };
    const audit = solveLevel(candidate);
    const { status, warnings } = evaluateAudit(candidate, audit);
    if (status !== 'PASS' || warnings.length > 0) continue;

    const sol = audit.effectiveSolutions[0];
    const analysis = analyzeWinningTrace(candidate, sol);
    if (!analysis.clashInPocket || !analysis.directClashSplit) continue;

    // HARD CRITIC B GATES!
    const cb = computeCriticBMetrics(candidate, sol);
    if (cb.hasChainBlock) continue;
    if (cb.minPin < 3) continue;
    if (cb.wakeExactWinSet < 8) continue;
    if (cb.distinctT1InWakeWin < 2) continue;
    if (cb.uniqEnd < 4) continue;
    if (cb.nmWakeWin < 2) continue;
    // STRICT: ZERO decoupled peg arrows (every arrow must interact with another arrow!)
    if (cb.nonInteractingArrows.length > 0) continue;

    const isPureRB = arrows.every((a) => a.color !== 'black');
    const clashType = sol.events.includes('CLASH_CONVERGE') ? 'CV' : 'HO';
    const sig = `${s0.id}+${s1.id}|${clashType}|${isPureRB ? 'RB' : 'K'}|${arrows.length}a|${walls.length}w|${sol.events.length}`;
    if (seenKeys.has(sig)) continue;
    seenKeys.add(sig);

    const oppCount = analysis.oppositeGelTargetBrakes.length + analysis.blackSingleGelTargetBrakes.length;
    const score =
      (isPureRB ? 40 : 0) +
      (clashType === 'CV' ? 15 : 0) +
      oppCount * 25 +
      Math.min(cb.wakeWinAndDodgeAllTargets, 10) * 6 +
      Math.min(cb.nmWakeWin, 15) * 4 +
      Math.min(cb.uniqEnd, 12) * 5 +
      Math.min(cb.wakeExactWinSet, 25) * 1.2 +
      Math.min(cb.minPin, 8) * 5 +
      (cb.colSpan >= 4 ? 12 : 0) -
      walls.length * 6;

    found.push({
      level: candidate,
      audit,
      sol,
      analysis,
      cb,
      score,
      slot: 'ch4-umbra',
      asciiBoard: formatAsciiBoard(candidate),
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// ============================================================================
// Calibration & Print Helpers
// ============================================================================
function runCalibrate() {
  const levels = JSON.parse(fs.readFileSync('src/levels/ch4_candidates.json', 'utf8'));
  for (const l of levels) {
    if (l.mode !== 'standard') continue;
    const audit = solveLevel(l);
    const sol = audit.effectiveSolutions[0];
    const cb = computeCriticBMetrics(l, sol);
    console.log(
      `${l.id.padEnd(18)} | pin=[${cb.perScrapPin.map((p) => `${p.id}:${p.exactCount}/${p.total}`).join(', ')}] ` +
        `| wakeWin=${cb.wakeExactWinSet} dodge=${cb.wakeWinAndDodgeAllTargets} | nm=${cb.nmCount} uniq=${cb.uniqEnd} nmWin=${cb.nmWakeWin} ` +
        `| CB=${cb.hasChainBlock ? 'YES' : 'no'} pegs=[${cb.nonInteractingArrows.join(',')}]`
    );
  }
}

function printTop(name, list, limit = 10) {
  console.log(`\n==================== ${name} (found ${list.length}) ====================`);
  for (let i = 0; i < Math.min(limit, list.length); i++) {
    const item = list[i];
    const { level, audit, sol, analysis, cb } = item;
    console.log(
      `#${i + 1} [score=${item.score.toFixed(1)}] scraps=${level.scraps.map((s) => `${s.id}(${s.shape.length})`).join('+')} ` +
        `arrows=${level.arrows.map((a) => `${a.id}(${a.color[0]},${a.dir})`).join(',')} ` +
        `walls=${level.walls.length} targets=${level.targets.length} span=${cb.rowSpan}x${cb.colSpan} overlap=${cb.hasScrapOverlap}`
    );
    console.log(
      `   sols=${audit.rawSolutions}/${audit.uniqueEffectiveSolutions} (${(audit.solutionRatio * 100).toFixed(2)}% of ${audit.totalPlacements}) ` +
        `depth=${audit.couplingDepth} ticks=${audit.minTicks}`
    );
    console.log(
      `   CRITIC-B: pin=[${cb.perScrapPin.map((p) => `${p.id}:${p.exactCount}/${p.total}`).join(', ')}] ` +
        `wakeWin=${cb.wakeExactWinSet} dodgeAll=${cb.wakeWinAndDodgeAllTargets} nm=${cb.nmCount} uniqEnd=${cb.uniqEnd} nmWakeWin=${cb.nmWakeWin} T1vars=${cb.distinctT1InWakeWin} CB=${cb.hasChainBlock}`
    );
    console.log(`   events: ${sol.events.join(', ')}`);
    console.log(`   placement: ${sol.placementText}`);
    console.log(`   trace: ${sol.traceText}`);
    if (analysis.oppositeGelTargetBrakes.length) {
      console.log(`   oppGelBrakes: ${JSON.stringify(analysis.oppositeGelTargetBrakes)}`);
    }
    if (analysis.directClashSplit) {
      console.log(
        `   umbraSplit: braker=${JSON.stringify(analysis.pocketExitBraker)} runner=${JSON.stringify(analysis.pocketExitRunner)}`
      );
    }
    console.log(item.asciiBoard.split('\n').map((l) => '   ' + l).join('\n'));
  }
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--calibrate')) {
    runCalibrate();
    return;
  }
  const slotArg = args.includes('--slot') ? args[args.indexOf('--slot') + 1] : 'all';
  if (slotArg === 'all' || slotArg === 'filter-stop-r3') {
    const t0 = performance.now();
    const res = mineFilterStopR3(createRng(20260410), 80000);
    console.log(`filter-stop-r3 mined in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
    printTop('ch4-filter-stop (Round 3)', res, 10);
  }
  if (slotArg === 'all' || slotArg === 'umbra-r3') {
    const t0 = performance.now();
    const res = mineUmbraR3(createRng(20260411), 160000);
    console.log(`umbra-r3 mined in ${((performance.now() - t0) / 1000).toFixed(2)}s`);
    printTop('ch4-umbra (Round 3)', res, 10);
  }
}

main();
