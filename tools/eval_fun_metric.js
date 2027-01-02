#!/usr/bin/env node
/**
 * BLINK— Fun, Anti-Visual-Fit & Structural Hygiene Evaluator
 * Single source of truth for auditing campaign levels, replacements, and Light-Mover chapters.
 * Imports src/engine.js and src/solver_core.js directly — zero duplicated simulation logic.
 *
 * Usage:
 *   node tools/eval_fun_metric.js [--file src/levels/campaign.json] [--id level-id] [--json] [--twins]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TURN_CCW,
  TURN_CW,
  compileLevel,
  computeVisibilityGrid,
  edgeWallColor,
  edgeWallKey,
  isArrowHidden,
  isColoredEdgeWall,
  isPerimeterEdgeWall,
  isValidEdgeWall,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  enumerateSingleBlinkPlacements,
  evaluateAudit,
  getLegalScrapAnchors,
  hashArrowState,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { SHAPES, isKeyholeShape } from './gold_metrics.js';
import { verifyGeometricSymmetry } from './expansion_audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const DIRECT_COUPLING_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_GEL_STATUE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
]);

const B2_CAUSAL_PAYOFF_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_GEL_STATUE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
  'KEYHOLE',
  'PERIMETER_WALL_BOUNCE',
]);

const B1_MAIN_INTERACTION_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_GEL_STATUE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
]);

const DR = { U: -1, D: 1, L: 0, R: 0 };
const DC = { U: 0, D: 0, L: -1, R: 1 };

function hasOpticsScraps(level) {
  return (level.scraps || []).some((s) => s.kind === 'red' || s.kind === 'blue');
}

function classifySymmetry(level) {
  const { symmetries } = verifyGeometricSymmetry(level);
  if (symmetries.includes('ROT90')) return 'ROT90';
  if (symmetries.includes('ROT180')) return 'ROT180';
  if (symmetries.includes('LR')) return 'LR';
  if (symmetries.includes('TB')) return 'TB';
  return 'NONE';
}

function countInternalEdgeWalls(level) {
  let count = 0;
  for (const ew of level.edgeWalls || []) {
    if (isValidEdgeWall(level.rows, level.cols, ew) && !isPerimeterEdgeWall(level.rows, level.cols, ew[0], ew[1], ew[2])) {
      count++;
    }
  }
  return count;
}

/**
 * Fix #1: 1B Decoupling (All Standard 1B).
 * Checks whether every arrow participates in a single connected component of direct
 * arrow-arrow interactions (clashes, statue bounces, seam clashes, or chain-blocks).
 * Exempts single-arrow tutorials and all blinks === 2 levels (e.g. Exposure cross-blink gel reuse).
 */
function analyzeArrowCoupling(level, sol, sim) {
  const mode = level.mode || 'standard';
  const blinks = level.blinks || 1;
  const arrows = mode === 'switcheroo' ? sol.placedArrows : level.arrows || [];
  const n = arrows.length;
  const colorById = new Map(arrows.map((a) => [a.id, a.color || 'black']));
  const adj = new Map(arrows.map((a) => [a.id, new Set()]));
  const interacted = new Set();

  let hasCrossColorCoupling = false;

  const blinksArr = sim.blinkResults || [sim];
  for (const br of blinksArr) {
    for (const ev of br.eventLog || []) {
      if (!DIRECT_COUPLING_EVENTS.has(ev.event)) continue;
      const evArrows = ev.arrows || [];
      for (const id of evArrows) interacted.add(id);
      for (let i = 0; i < evArrows.length; i++) {
        for (let j = i + 1; j < evArrows.length; j++) {
          const u = evArrows[i];
          const v = evArrows[j];
          if (u === v) continue;
          adj.get(u)?.add(v);
          adj.get(v)?.add(u);
          const cu = colorById.get(u);
          const cv = colorById.get(v);
          if ((cu === 'red' && cv === 'blue') || (cu === 'blue' && cv === 'red')) {
            hasCrossColorCoupling = true;
          }
        }
      }
    }

    // Chain-block coupling: an arrow turns because another arrow stayed/turned in its target cell
    for (const f of br.frames || []) {
      const staticOccupant = new Map();
      for (const act of f.actions || []) {
        if (act.action !== 'MOVE') {
          staticOccupant.set(`${act.from[0]},${act.from[1]}`, act.id);
        }
      }
      for (const act of f.actions || []) {
        if (act.action !== 'TURN') continue;
        const dr = DR[act.dirBefore] ?? 0;
        const dc = DC[act.dirBefore] ?? 0;
        const nr = act.from[0] + dr;
        const nc = act.from[1] + dc;
        const blocker = staticOccupant.get(`${nr},${nc}`);
        if (blocker && blocker !== act.id) {
          interacted.add(act.id);
          interacted.add(blocker);
          adj.get(act.id)?.add(blocker);
          adj.get(blocker)?.add(act.id);
          const cu = colorById.get(act.id);
          const cv = colorById.get(blocker);
          if ((cu === 'red' && cv === 'blue') || (cu === 'blue' && cv === 'red')) {
            hasCrossColorCoupling = true;
          }
        }
      }
    }
  }

  const zeroInteractionArrows = arrows.filter((a) => !interacted.has(a.id)).map((a) => a.id);
  const visited = new Set();
  let components = 0;
  for (const a of arrows) {
    if (visited.has(a.id)) continue;
    components++;
    const q = [a.id];
    visited.add(a.id);
    while (q.length > 0) {
      const u = q.shift();
      for (const v of adj.get(u) || []) {
        if (!visited.has(v)) {
          visited.add(v);
          q.push(v);
        }
      }
    }
  }

  // Apply hasDecoupledArrow hygiene flag to ALL blinks === 1 Standard levels (arrows >= 2)
  // Exempts blinks === 2 Optics / 2B levels (which couple across blinks via gel/scrap reuse).
  const hasDecoupledArrow =
    mode === 'standard' && blinks === 1 && n >= 2 && (zeroInteractionArrows.length > 0 || components > 1);

  return {
    hasDecoupledArrow,
    zeroInteractionArrows,
    couplingComponents: components,
    hasCrossColorCoupling,
  };
}

/**
 * Compute wakeExactWinSet for Standard 1B (works for monochrome dark, optics, pure light, mixed polarity).
 */
function computeWakeExactWinSet(level, sol) {
  if ((level.mode || 'standard') !== 'standard' || (level.blinks || 1) !== 1 || !sol) return null;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const winAnchors = sol.blinkPlacements?.[0];
  if (!winAnchors) return null;

  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, scraps, winAnchors);
  const winWoken = arrows.map((a) => isArrowHidden(winGrid[a.r][a.c], a.color || 'black', a.polarity || 'dark'));

  const placements = enumerateSingleBlinkPlacements(level);
  let count = 0;
  for (let p = 0; p < placements.length; p++) {
    const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, placements[p]);
    let same = true;
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      if (isArrowHidden(grid[a.r][a.c], a.color || 'black', a.polarity || 'dark') !== winWoken[i]) {
        same = false;
        break;
      }
    }
    if (same) count++;
  }
  return count;
}

/**
 * Build lookup maps for colored-wall naive prior raycasting.
 */
function buildColoredWallPriorContext(level) {
  const edgeMap = new Map();
  let hasColoredWalls = false;
  for (const ew of level.edgeWalls || []) {
    if (!isValidEdgeWall(level.rows, level.cols, ew)) continue;
    const col = edgeWallColor(ew);
    edgeMap.set(edgeWallKey(ew[0], ew[1], ew[2]), col);
    if (col === 'red' || col === 'blue') hasColoredWalls = true;
  }
  if (!hasColoredWalls) return null;
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  return { edgeMap, wallSet, targetSet };
}

/**
 * Colored-Wall Naive Prior bonus for a single arrow under a visibility grid:
 * - +1.5 when the arrow's initial ray faces directly into a matching-color thin wall
 *   without an intervening solid wall (instinct: pass through same-color door).
 * - +1.5 when the arrow's initial ray faces directly into a mismatched-color thin wall
 *   whose 90° turn points cleanly toward an open target (instinct: bounce off opposite wall onto ring).
 */
function coloredWallRayBonus(rows, cols, arrow, grid, ctx) {
  if (!ctx) return 0;
  const { edgeMap, wallSet, targetSet } = ctx;
  const ac = arrow.color || 'black';
  const pol = arrow.polarity || 'dark';
  const dir = arrow.dir;
  const dr = DR[dir] ?? 0;
  const dc = DC[dir] ?? 0;
  let cr = arrow.r;
  let cc = arrow.c;

  while (cr >= 0 && cr < rows && cc >= 0 && cc < cols) {
    if (!isArrowHidden(grid[cr][cc], ac, pol)) return 0;

    const ek =
      dir === 'U'
        ? edgeWallKey(cr, cc, 'H')
        : dir === 'D'
          ? edgeWallKey(cr + 1, cc, 'H')
          : dir === 'L'
            ? edgeWallKey(cr, cc, 'V')
            : edgeWallKey(cr, cc + 1, 'V');
    const ec = edgeMap.get(ek);

    if (ec === 'black') return 0;
    if (ec === 'red' || ec === 'blue') {
      if (ac === ec) return 1.5;
      // Mismatched-color thin wall: check if 90° turn points cleanly toward an open target
      const turnDir = (arrow.turn || 'CW') === 'CCW' ? TURN_CCW[dir] : TURN_CW[dir];
      const tdr = DR[turnDir] ?? 0;
      const tdc = DC[turnDir] ?? 0;
      let tr = cr;
      let tc = cc;
      while (true) {
        const tek =
          turnDir === 'U'
            ? edgeWallKey(tr, tc, 'H')
            : turnDir === 'D'
              ? edgeWallKey(tr + 1, tc, 'H')
              : turnDir === 'L'
                ? edgeWallKey(tr, tc, 'V')
                : edgeWallKey(tr, tc + 1, 'V');
        const tec = edgeMap.get(tek);
        if (tec && tec !== ac) return 0;
        const ntr = tr + tdr;
        const ntc = tc + tdc;
        if (ntr < 0 || ntr >= rows || ntc < 0 || ntc >= cols) return 0;
        const nk = `${ntr},${ntc}`;
        if (wallSet.has(nk)) return 0;
        if (targetSet.has(nk)) return 1.5;
        tr = ntr;
        tc = ntc;
      }
    }

    const nr = cr + dr;
    const nc = cc + dc;
    if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) return 0;
    if (wallSet.has(`${nr},${nc}`)) return 0;
    cr = nr;
    cc = nc;
  }
  return 0;
}

/**
 * Fix #4 & Standard 1B Naive Prior + Top-K Clean Failure + Local Neighborhood Metrics.
 * - Monochrome Dark: +2 per dark start covered, -2 per target covered, -1.5 per overlap cell.
 * - Optics: +2 per arrow woken at T0, -2 per target covered (naive players avoid covering targets), -1 per overlap cell.
 * - Pure Light: +2 per covered target, -2 per covered light-arrow start, -1.5 per overlap cell.
 * - Mixed Polarity: +2 per Dark start covered / Light target covered, -2 per Light start covered / Dark target covered, -1 per overlap cell.
 * - Colored Thin Walls: +1.5 per awake arrow ray facing matching-color thin wall or bouncing off mismatched thin wall cleanly onto an open target.
 */
function analyzeStandard1BPriorAndLocal(level, audit, sol, sim) {
  const { rows, cols } = level;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const targets = level.targets || [];
  const winAnchors = sol.blinkPlacements[0];
  const placements = enumerateSingleBlinkPlacements(level);
  const compiled = compileLevel(level);
  const baseArrows = arrows.map((a) => ({ ...a }));
  const cwPriorCtx = buildColoredWallPriorContext(level);

  const isPureLight = Boolean(audit.isPureLight);
  const isMixedPolarity = Boolean(audit.isMixedPolarity);
  const isOptics = hasOpticsScraps(level);

  // Target polarity lookup (from final arrows settling on targets) for Mixed Polarity prior
  const targetPolarity = new Map();
  if (isMixedPolarity) {
    const finalArrows = sim.finalArrows || [];
    for (const fa of finalArrows) {
      targetPolarity.set(`${fa.r},${fa.c}`, fa.polarity || 'dark');
    }
  }

  const scored = new Array(placements.length);
  let winScore = 0;
  let winIdx = -1;

  for (let p = 0; p < placements.length; p++) {
    const anchors = placements[p];
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
    let overlapCount = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c].scrapCount >= 2) overlapCount++;
      }
    }
    let score = 0;

    if (isPureLight) {
      for (const [tr, tc] of targets) {
        if (grid[tr][tc].scrapCount > 0) score += 2.0;
      }
      for (const a of arrows) {
        if (grid[a.r][a.c].scrapCount > 0) score -= 2.0;
      }
      score -= 1.5 * overlapCount;
    } else if (isMixedPolarity) {
      for (const a of arrows) {
        const covered = grid[a.r][a.c].scrapCount > 0;
        if ((a.polarity || 'dark') === 'light') {
          if (covered) score -= 2.0;
        } else {
          if (covered) score += 2.0;
        }
      }
      for (const [tr, tc] of targets) {
        const covered = grid[tr][tc].scrapCount > 0;
        const pol = targetPolarity.get(`${tr},${tc}`) || 'dark';
        if (pol === 'light') {
          if (covered) score += 2.0;
        } else {
          if (covered) score -= 2.0;
        }
      }
      score -= 1.0 * overlapCount;
    } else if (isOptics) {
      for (const a of arrows) {
        if (isArrowHidden(grid[a.r][a.c], a.color || 'black', 'dark')) score += 2.0;
      }
      for (const [tr, tc] of targets) {
        if (grid[tr][tc].scrapCount > 0) score -= 2.0;
      }
      score -= 1.0 * overlapCount;
    } else {
      // Monochrome Dark
      for (const a of arrows) {
        if (grid[a.r][a.c].scrapCount > 0) score += 2.0;
      }
      for (const [tr, tc] of targets) {
        if (grid[tr][tc].scrapCount > 0) score -= 2.0;
      }
      score -= 1.5 * overlapCount;
    }

    if (cwPriorCtx) {
      for (const a of arrows) {
        score += coloredWallRayBonus(rows, cols, a, grid, cwPriorCtx);
      }
    }

    let isWin = true;
    for (let s = 0; s < scraps.length; s++) {
      if (anchors[s][0] !== winAnchors[s][0] || anchors[s][1] !== winAnchors[s][1]) {
        isWin = false;
        break;
      }
    }
    if (isWin) {
      winScore = score;
      winIdx = p;
    }
    scored[p] = { p, score, isWin };
  }

  let better = 0;
  let equal = 0;
  let visualFitTrapCount = 0;
  for (let i = 0; i < scored.length; i++) {
    if (scored[i].score > winScore + 1e-9) {
      better++;
      visualFitTrapCount++;
    } else if (Math.abs(scored[i].score - winScore) <= 1e-9) {
      equal++;
      if (!scored[i].isWin) visualFitTrapCount++;
    }
  }
  const solPriorPercentile =
    scored.length > 0 ? (better + 0.5 * Math.max(0, equal - 1)) / scored.length : 0;

  // Top-K naive guesses clean failure rate
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  const K = Math.min(20, sorted.length);
  let cleanFail = 0;
  let topKLoops = 0;
  for (let i = 0; i < K; i++) {
    const res = simulateBlink(level, baseArrows, placements[sorted[i].p], {
      compiled,
      recordFrames: false,
      recordEventLog: false,
      skipFinalArrows: true,
      skipEventsArray: true,
    });
    if (res.status === 'SETTLED' && !res.won) cleanFail++;
    if (res.status === 'LOOP') topKLoops++;
  }
  const naiveTopKFailClean = K > 0 ? cleanFail / K : 0;

  // Local 1-step Manhattan neighborhood around winning solution
  let localN = 0;
  let localTicks = 0;
  let localLoops = 0;
  for (let p = 0; p < placements.length; p++) {
    if (p === winIdx) continue;
    const anchors = placements[p];
    let dist = 0;
    for (let s = 0; s < scraps.length; s++) {
      dist += Math.abs(anchors[s][0] - winAnchors[s][0]) + Math.abs(anchors[s][1] - winAnchors[s][1]);
      if (dist > 1) break;
    }
    if (dist === 1) {
      const res = simulateBlink(level, baseArrows, anchors, {
        compiled,
        recordFrames: false,
        recordEventLog: false,
        skipFinalArrows: true,
        skipEventsArray: true,
      });
      localN++;
      localTicks += res.ticks;
      if (res.status === 'LOOP') localLoops++;
    }
  }

  return {
    solPriorPercentile,
    solPriorActivePct: null,
    visualFitTrapCount,
    naiveTopKFailClean,
    topKLoopRate: K > 0 ? topKLoops / K : 0,
    localAvgTicks: localN > 0 ? localTicks / localN : 0,
    localLoopRate: localN > 0 ? localLoops / localN : 0,
  };
}

/**
 * Fix #2: Switcheroo Global Prior + Active-Subset Prior (`solPriorActivePct`) + Top-K Clean Failure + Local Metrics.
 */
function analyzeSwitcherooPriorAndLocal(level, audit, sol) {
  const { rows, cols } = level;
  const scraps = level.scraps || [];
  const tray = level.trayArrows || [];
  const winPlaced = sol.placedArrows;
  const compiled = compileLevel(level);
  const { grid } = computeVisibilityGrid(rows, cols, scraps, scraps.map((s) => s.pinnedAt ?? null));

  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  const cwPriorCtx = buildColoredWallPriorContext(level);
  const validCells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!targetSet.has(`${r},${c}`) && !wallSet.has(`${r},${c}`)) {
        validCells.push([r, c]);
      }
    }
  }

  // Per-arrow cell scores & active/plausible shadow roles
  const arrowCellScore = tray.map((ta) => {
    const scores = new Float64Array(validCells.length);
    const role = new Uint8Array(validCells.length); // 2 = awake, 1 = plausible statue (in/adj shadow), 0 = dead open
    const dr = DR[ta.dir] ?? 0;
    const dc = DC[ta.dir] ?? 0;
    for (let i = 0; i < validCells.length; i++) {
      const [r, c] = validCells[i];
      const cell = grid[r][c];
      const awake = isArrowHidden(cell, ta.color || 'black', ta.polarity || 'dark');
      let sc = awake ? 2.0 : 0.0;

      // Plausible statue role: covered by some scrap OR orthogonally adjacent to a covered cell or target
      let plausible = awake || cell.scrapCount > 0;
      if (!plausible) {
        for (const [or, oc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = r + or;
          const nc = c + oc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
            if (grid[nr][nc].scrapCount > 0 || targetSet.has(`${nr},${nc}`)) {
              plausible = true;
              break;
            }
          }
        }
      }
      role[i] = awake ? 2 : plausible ? 1 : 0;

      // Mild penalty if awake and immediately pointing off-board (unless perimeter edge wall exists)
      if (awake) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
          if (!audit.isPerimeterSealed) sc -= 1.0;
        }
        if (cwPriorCtx) {
          sc += coloredWallRayBonus(rows, cols, { ...ta, r, c }, grid, cwPriorCtx);
        }
      } else if (plausible) {
        sc += 0.25;
      }
      scores[i] = sc;
    }
    return { scores, role };
  });

  // How many arrows are awake in the winning solution (so active subset includes same-role or higher-awake placements)
  const winAwakeCount = winPlaced.filter((pa) =>
    isArrowHidden(grid[pa.r][pa.c], pa.color || 'black', pa.polarity || 'dark')
  ).length;
  const minActiveAwake = Math.max(1, winAwakeCount);

  // Use deterministic enumeration (fast for <= 300k placements; sample if huge)
  const totalCombos = (() => {
    let prod = 1;
    for (let i = 0; i < tray.length; i++) prod *= validCells.length - i;
    return prod;
  })();

  let winScore = 0;
  for (let i = 0; i < tray.length; i++) {
    const ci = validCells.findIndex(([r, c]) => r === winPlaced[i].r && c === winPlaced[i].c);
    if (ci >= 0) winScore += arrowCellScore[i].scores[ci];
  }

  let allTotal = 0;
  let allBetter = 0;
  let allEqual = 0;
  let actTotal = 0;
  let actBetter = 0;
  let actEqual = 0;

  // Keep a small reservoir of top-K highest scoring placements for naiveTopKFailClean
  const K_TARGET = 20;
  const topBucket = [];
  let minTopScore = -Infinity;

  const used = new Uint8Array(validCells.length);
  const chosen = new Int32Array(tray.length);

  // Cap full DFS at 250k states (all our boards are well below this)
  const maxEnum = Math.min(totalCombos, 250000);
  let enumerated = 0;

  function dfs(idx, sumScore, awakeCnt, allPlausible) {
    if (enumerated >= maxEnum) return;
    if (idx === tray.length) {
      enumerated++;
      allTotal++;
      if (sumScore > winScore + 1e-9) allBetter++;
      else if (Math.abs(sumScore - winScore) <= 1e-9) allEqual++;

      if (awakeCnt >= minActiveAwake && allPlausible) {
        actTotal++;
        if (sumScore > winScore + 1e-9) actBetter++;
        else if (Math.abs(sumScore - winScore) <= 1e-9) actEqual++;
      }

      if (topBucket.length < K_TARGET * 3 || sumScore > minTopScore) {
        topBucket.push({ score: sumScore, idxs: Array.from(chosen) });
        if (topBucket.length > K_TARGET * 6) {
          topBucket.sort((a, b) => b.score - a.score);
          topBucket.length = K_TARGET * 3;
          minTopScore = topBucket[topBucket.length - 1].score;
        }
      }
      return;
    }

    const { scores, role } = arrowCellScore[idx];
    for (let i = 0; i < validCells.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      chosen[idx] = i;
      dfs(idx + 1, sumScore + scores[i], awakeCnt + (role[i] === 2 ? 1 : 0), allPlausible && role[i] >= 1);
      used[i] = 0;
    }
  }
  dfs(0, 0, 0, true);

  const solPriorPercentile =
    allTotal > 0 ? (allBetter + 0.5 * Math.max(0, allEqual - 1)) / allTotal : 0;
  const solPriorActivePct =
    actTotal > 0 ? (actBetter + 0.5 * Math.max(0, actEqual - 1)) / actTotal : solPriorPercentile;

  topBucket.sort((a, b) => b.score - a.score);
  const K = Math.min(K_TARGET, topBucket.length);
  let cleanFail = 0;
  let topKLoops = 0;
  for (let i = 0; i < K; i++) {
    const placed = topBucket[i].idxs.map((ci, ti) => ({
      ...tray[ti],
      r: validCells[ci][0],
      c: validCells[ci][1],
    }));
    const res = simulateBlink(level, placed, null, {
      compiled,
      recordFrames: false,
      recordEventLog: false,
      skipFinalArrows: true,
      skipEventsArray: true,
    });
    if (res.status === 'SETTLED' && !res.won) cleanFail++;
    if (res.status === 'LOOP') topKLoops++;
  }
  const naiveTopKFailClean = K > 0 ? cleanFail / K : 0;

  // Local 1-step Manhattan perturbation of any single placed arrow around winning placement
  let localN = 0;
  let localTicks = 0;
  let localLoops = 0;
  const winOcc = new Set(winPlaced.map((p) => `${p.r},${p.c}`));
  for (let i = 0; i < winPlaced.length; i++) {
    const orig = winPlaced[i];
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = orig.r + dr;
      const nc = orig.c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const k = `${nr},${nc}`;
      if (wallSet.has(k) || targetSet.has(k) || winOcc.has(k)) continue;
      const perturbed = winPlaced.map((p, idx) => (idx === i ? { ...p, r: nr, c: nc } : { ...p }));
      const res = simulateBlink(level, perturbed, null, {
        compiled,
        recordFrames: false,
        recordEventLog: false,
        skipFinalArrows: true,
        skipEventsArray: true,
      });
      localN++;
      localTicks += res.ticks;
      if (res.status === 'LOOP') localLoops++;
    }
  }

  return {
    solPriorPercentile,
    solPriorActivePct,
    activePlacements: actTotal,
    activeSubsetSize: actTotal,
    visualFitTrapCount: null,
    naiveTopKFailClean,
    topKLoopRate: K > 0 ? topKLoops / K : 0,
    localAvgTicks: localN > 0 ? localTicks / localN : 0,
    localLoopRate: localN > 0 ? localLoops / localN : 0,
  };
}

/**
 * Fix #3: Double Blink B1->B2 Climax Asymmetry, b1Entropy, and Local Perturbations.
 */
function analyzeDoubleBlink(level, audit, sol, sim) {
  const b1 = sim.blinkResults[0];
  const b2 = sim.blinkResults[1];
  const compiled = compileLevel(level);
  const pls = enumerateSingleBlinkPlacements(level);
  const baseArrows = (level.arrows || []).map((a) => ({ ...a }));

  const CLASH_EVENTS = new Set(['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'SEAM_CLASH']);

  // Count causal events in B1 vs B2 (deduped by tick+event; excludes bare WALL_BOUNCE / LIGHT_CATCH)
  const countBlinkEvents = (br, includeOptics = false) => {
    const seen = new Set();
    for (const ev of br.eventLog || []) {
      const isCausal = B2_CAUSAL_PAYOFF_EVENTS.has(ev.event) || ev.event === 'EARLY_FREEZE_STATUE';
      const isOpticPayoff =
        includeOptics && (ev.event === 'OPAQUE_POCKET_WAKE' || ev.event === 'SINGLE_GEL_BRAKE_BLACK');
      if (isCausal || isOpticPayoff) {
        if (ev.event === 'SHARED_GEL_STATUE' || ev.event === 'SHARED_SHADOW_STATUE' || ev.event === 'SEAM_CLASH') {
          continue;
        }
        seen.add(`${ev.tick}:${ev.event}:${(ev.arrows || []).join(',')}`);
      }
    }
    return seen.size;
  };

  const isOptics = hasOpticsScraps(level);
  const b1CausalSet = new Set(b1.events || []);
  const b2CausalSet = new Set(b2.events || []);

  const b1HasMainInteraction = Array.from(b1CausalSet).some((e) => B1_MAIN_INTERACTION_EVENTS.has(e));
  const b2HasCausalPayoff = Array.from(b2CausalSet).some((e) => B2_CAUSAL_PAYOFF_EVENTS.has(e));
  const b1HasClash = Array.from(b1CausalSet).some((e) => CLASH_EVENTS.has(e));
  const b2HasClash = Array.from(b2CausalSet).some((e) => CLASH_EVENTS.has(e));

  const b1EventCount = countBlinkEvents(b1, false);
  const b2EventCount = countBlinkEvents(b2, isOptics && !b1HasMainInteraction);
  const b2PayoffRatio =
    b1EventCount + b2EventCount > 0 ? b2EventCount / (b1EventCount + b2EventCount) : 0;

  // Front-loaded mop-up: Blink 1 fires the main clash/statue and Blink 2 is a 0-interaction walk
  const isFrontLoadedMopUp = b1HasMainInteraction && !b2HasCausalPayoff;

  // Front-loaded climax asymmetry (splits Windup/Shutter/Parallax/Exposure from Turnstile/Carousel/Crosshair)
  const isFrontLoadedClimax =
    isFrontLoadedMopUp ||
    (b1HasMainInteraction && b2PayoffRatio < 0.5) ||
    (b1HasClash && !b2HasClash && b2PayoffRatio <= 0.5);

  // B1 Entropy = uniqMovedB1 / |S1|
  const movedStates = new Set();
  for (let p = 0; p < pls.length; p++) {
    const res = simulateBlink(level, baseArrows, pls[p], {
      compiled,
      recordFrames: false,
      recordEventLog: false,
      skipEventsArray: true,
    });
    if (res.status === 'SETTLED' && res.ticks > 0 && res.finalArrows) {
      movedStates.add(hashArrowState(res.finalArrows));
    }
  }
  const b1Entropy = pls.length > 0 ? movedStates.size / pls.length : 0;

  // Local 1-step Manhattan perturbations around winning B1 and B2 placements
  const w1 = sol.blinkPlacements[0];
  const w2 = sol.blinkPlacements[1];
  const b1Final = b1.finalArrows || baseArrows;
  let localN = 0;
  let localTicks = 0;
  let localLoops = 0;

  for (let p = 0; p < pls.length; p++) {
    const pl = pls[p];
    let d1 = 0;
    for (let s = 0; s < w1.length; s++) {
      d1 += Math.abs(pl[s][0] - w1[s][0]) + Math.abs(pl[s][1] - w1[s][1]);
      if (d1 > 1) break;
    }
    if (d1 === 1) {
      const r1 = simulateBlink(level, baseArrows, pl, {
        compiled,
        recordFrames: false,
        recordEventLog: false,
        skipFinalArrows: true,
        skipEventsArray: true,
      });
      localN++;
      localTicks += r1.ticks;
      if (r1.status === 'LOOP') localLoops++;
    }

    let d2 = 0;
    for (let s = 0; s < w2.length; s++) {
      d2 += Math.abs(pl[s][0] - w2[s][0]) + Math.abs(pl[s][1] - w2[s][1]);
      if (d2 > 1) break;
    }
    if (d2 === 1) {
      const r2 = simulateBlink(level, b1Final, pl, {
        compiled,
        recordFrames: false,
        recordEventLog: false,
        skipFinalArrows: true,
        skipEventsArray: true,
      });
      localN++;
      localTicks += r2.ticks;
      if (r2.status === 'LOOP') localLoops++;
    }
  }

  // Cross-blink colored wall reuse: true if a single colored wall triggers both PASS and BOUNCE
  // OR is used in both Blink 1 and Blink 2.
  const b1WallKeys = new Set();
  const b2WallKeys = new Set();
  const wallEventTypes = new Map();
  const recordWallUsage = (br, usedSet) => {
    for (const ev of br?.eventLog || []) {
      if ((ev.event === 'COLOR_WALL_PASS' || ev.event === 'COLOR_WALL_BOUNCE') && ev.edge) {
        const k = edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]);
        usedSet.add(k);
        if (!wallEventTypes.has(k)) wallEventTypes.set(k, new Set());
        wallEventTypes.get(k).add(ev.event);
      }
    }
  };
  recordWallUsage(b1, b1WallKeys);
  recordWallUsage(b2, b2WallKeys);
  let crossBlinkWallReuse = false;
  for (const [k, evTypes] of wallEventTypes.entries()) {
    if ((evTypes.has('COLOR_WALL_PASS') && evTypes.has('COLOR_WALL_BOUNCE')) || (b1WallKeys.has(k) && b2WallKeys.has(k))) {
      crossBlinkWallReuse = true;
      break;
    }
  }

  return {
    b1EventCount,
    b2EventCount,
    b2HasCausalPayoff,
    b2PayoffRatio,
    isFrontLoadedMopUp,
    isFrontLoadedClimax,
    uniqB1: movedStates.size,
    singleBlinkSpace: pls.length,
    b1Entropy,
    crossBlinkWallReuse,
    solPriorPercentile: null,
    solPriorActivePct: null,
    visualFitTrapCount: null,
    naiveTopKFailClean: null,
    localAvgTicks: localN > 0 ? localTicks / localN : 0,
    localLoopRate: localN > 0 ? localLoops / localN : 0,
  };
}

/**
 * Full fun & hygiene evaluation for a single level.
 */
export function evaluateFunMetric(level, { audit: existingAudit = null } = {}) {
  const mode = level.mode || 'standard';
  const blinks = level.blinks || 1;
  const scraps = level.scraps || [];
  const arrowsSource = mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const audit = existingAudit || solveLevel(level);
  const { status: solverStatus, warnings: solverWarnings } = evaluateAudit(level, audit);
  const sol = audit.intendedSolutions[0] || audit.effectiveSolutions[0] || null;

  const boardArea = level.rows * level.cols;
  const entityCount = arrowsSource.length + scraps.length;
  const internalEdgeWallCount = countInternalEdgeWalls(level);
  const coloredEdges = (level.edgeWalls || []).filter(isColoredEdgeWall);
  const coloredWallCount = coloredEdges.length;
  const cwColors = new Set(coloredEdges.map((e) => e[3]));
  const hasBothWallColors = cwColors.has('red') && cwColors.has('blue');
  const symmetryClass = classifySymmetry(level);
  const isRot180SymmetricWin = symmetryClass === 'ROT180';

  if (!sol) {
    return {
      id: level.id,
      title: level.title || level.id,
      chapter: level.chapter ?? null,
      role: level.role || 'exercise',
      mode,
      blinks,
      rows: level.rows,
      cols: level.cols,
      boardArea,
      arrowCount: arrowsSource.length,
      targetCount: (level.targets || []).length,
      scrapCount: scraps.length,
      wallCount: (level.walls || []).length,
      internalEdgeWallCount,
      coloredWallCount,
      hasBothWallColors,
      crossBlinkWallReuse: blinks === 2 ? false : null,
      trapDensity: 0,
      activeTrapDensity: null,
      hasEarlyFreezeStatue: false,
      entityCount,
      solverStatus,
      solverWarnings,
      rawSolutions: audit.rawSolutions,
      effectiveSolutions: audit.uniqueEffectiveSolutions,
      hygienePass: false,
      hygieneFlags: ['UNSOLVABLE'],
    };
  }

  const sim =
    mode === 'switcheroo'
      ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: true })
      : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });

  const coupling = analyzeArrowCoupling(level, sol, sim);
  const wakeExactWinSet = computeWakeExactWinSet(level, sol);

  let modeMetrics;
  if (mode === 'switcheroo') {
    modeMetrics = analyzeSwitcherooPriorAndLocal(level, audit, sol);
  } else if (blinks === 2) {
    modeMetrics = analyzeDoubleBlink(level, audit, sol, sim);
  } else {
    modeMetrics = analyzeStandard1BPriorAndLocal(level, audit, sol, sim);
  }

  // Keyhole ablation when level uses P3
  let keyholeAblation = null;
  if (scraps.some((s) => isKeyholeShape(s.shape))) {
    const solidLevel = {
      ...level,
      scraps: scraps.map((s) => (isKeyholeShape(s.shape) ? { ...s, shape: SHAPES.S3 } : s)),
    };
    keyholeAblation = runSearch(solidLevel, { stopOnFirst: false, includeEventLog: false }).rawSolutions;
  }

  // Single-blink ablation for blinks === 2
  let ablationSingleBlink = null;
  if (blinks === 2) {
    ablationSingleBlink = audit.requiresMultiBlink
      ? 0
      : runSearch({ ...level, blinks: 1 }, { stopOnFirst: false, includeEventLog: false }).rawSolutions;
  }

  // Visually forced check (Standard 1B only)
  const isVisuallyForced =
    mode === 'standard' &&
    blinks === 1 &&
    (Boolean(audit.visualFitRisk) ||
      modeMetrics.visualFitTrapCount === 0 ||
      (audit.naiveCoverCount === 1 && arrowsSource.length <= (level.targets || []).length));

  const trapDensity = audit.totalPlacements > 0 ? audit.nearMissCount / audit.totalPlacements : 0;
  const activeTrapDensity =
    mode === 'switcheroo' && modeMetrics.activeSubsetSize > 0
      ? audit.nearMissCount / modeMetrics.activeSubsetSize
      : null;
  const hasEarlyFreezeStatue = (audit.eventsHit || []).includes('EARLY_FREEZE_STATUE');
  const crossBlinkWallReuse = blinks === 2 ? Boolean(modeMetrics.crossBlinkWallReuse) : null;

  // Hygiene gate flags
  const hygieneFlags = [];
  if (audit.hasDeadDumpOverlap) hygieneFlags.push('DEAD_DUMP_OVERLAP');
  if (blinks === 2 && level.rows === 3 && level.cols === 3) hygieneFlags.push('2B_ON_3X3');
  if (isRot180SymmetricWin) hygieneFlags.push('ROT180_SYMMETRY');
  if (coupling.hasDecoupledArrow) hygieneFlags.push('DECOUPLED_ARROW');
  if (isVisuallyForced && level.role !== 'lesson') hygieneFlags.push('VISUALLY_FORCED');
  if (blinks === 2 && modeMetrics.isFrontLoadedMopUp) hygieneFlags.push('FRONT_LOADED_MOP_UP');
  if (blinks === 2 && !modeMetrics.isFrontLoadedMopUp && modeMetrics.isFrontLoadedClimax) {
    hygieneFlags.push('FRONT_LOADED_CLIMAX');
  }
  if ((modeMetrics.localLoopRate ?? 0) >= 0.15) hygieneFlags.push('HIGH_LOCAL_LOOP_RATE');
  if (audit.isPureLight && mode === 'standard' && boardArea > 20) hygieneFlags.push('ROOMY_PURE_LIGHT');
  if (audit.minTicks > 9) hygieneFlags.push('TICKS_OVER_9');

  return {
    id: level.id,
    title: level.title || level.id,
    chapter: level.chapter ?? null,
    role: level.role || 'exercise',
    mode,
    blinks,
    rows: level.rows,
    cols: level.cols,
    boardArea,
    arrowCount: arrowsSource.length,
    targetCount: (level.targets || []).length,
    scrapCount: scraps.length,
    wallCount: (level.walls || []).length,
    internalEdgeWallCount,
    coloredWallCount,
    hasBothWallColors,
    crossBlinkWallReuse,
    entityCount,
    isOptics: hasOpticsScraps(level),
    isPureLight: Boolean(audit.isPureLight),
    isMixedPolarity: Boolean(audit.isMixedPolarity),
    hasLightArrows: Boolean(audit.hasLightArrows),
    isPerimeterSealed: Boolean(audit.isPerimeterSealed),
    symmetryClass,
    isRot180SymmetricWin,
    solverStatus,
    solverWarnings,
    rawSolutions: audit.rawSolutions,
    effectiveSolutions: audit.uniqueEffectiveSolutions,
    totalPlacements: audit.totalPlacements,
    solutionRatio: audit.solutionRatio,
    minTicks: audit.minTicks,
    maxTicks: audit.maxTicks,
    nearMissCount: audit.nearMissCount,
    trapDensity,
    activeTrapDensity,
    hasEarlyFreezeStatue,
    naiveCoverCount: audit.naiveCoverCount,
    couplingDepth: audit.couplingDepth,
    loopCount: audit.loopCount,
    offBoardCount: audit.offBoardCount,
    eventsHit: audit.eventsHit,
    hasDeadDumpOverlap: Boolean(audit.hasDeadDumpOverlap),
    hasDecoupledArrow: coupling.hasDecoupledArrow,
    zeroInteractionArrows: coupling.zeroInteractionArrows,
    couplingComponents: coupling.couplingComponents,
    hasCrossColorCoupling: coupling.hasCrossColorCoupling,
    wakeExactWinSet,
    keyholeAblation,
    ablationSingleBlink,
    isVisuallyForced,
    ...modeMetrics,
    hygieneFlags,
    hygienePass: hygieneFlags.length === 0,
  };
}

function fmtNum(v, digits = 2) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return Number(v).toFixed(digits);
}

function runTwinsAndGemsCheck() {
  const c51 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/levels/campaign.json'), 'utf8'));
  const c56 = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/levels/campaign_v56_backup.json'), 'utf8'));
  const byId = new Map();
  for (const l of [...c51, ...c56]) if (!byId.has(l.id)) byId.set(l.id, l);

  const twins = [
    ['Windup', 'ch5-08-windup', 'Turnstile', 'ch5-11-turnstile'],
    ['Shutter', 'ch5-07-shutter', 'Carousel', 'ch5-09-carousel'],
    ['Exposure', 'ch5-10-exposure', 'Crosshair', 'ch5-03-color-shift'],
    ['Aperture', 'ch4-03-filter-switch', 'Refract', 'ch6-01-refract'],
  ];

  console.log('=== 4 TRACE TWIN PAIRS ===');
  for (const [nameA, idA, nameB, idB] of twins) {
    const rA = evaluateFunMetric(byId.get(idA));
    const rB = evaluateFunMetric(byId.get(idB));
    console.log(`\nPair: ${nameA} (${idA}) vs ${nameB} (${idB})`);
    for (const r of [rA, rB]) {
      console.log(
        `  ${r.title.padEnd(11)} | ${r.mode.slice(0, 3)}/B${r.blinks} | |S|=${String(r.totalPlacements).padStart(5)} | b1Ev=${r.b1EventCount ?? '-'} b2Ev=${r.b2EventCount ?? '-'} b2Pay=${r.b2HasCausalPayoff ?? '-'} ratio=${fmtNum(r.b2PayoffRatio)} mopUp=${r.isFrontLoadedMopUp ?? '-'} H1=${fmtNum(r.b1Entropy)} | prior=${fmtNum(r.solPriorPercentile)} actPct=${fmtNum(r.solPriorActivePct)} topK=${fmtNum(r.naiveTopKFailClean)} locT=${fmtNum(r.localAvgTicks)} locL=${fmtNum(r.localLoopRate)} | flags=[${r.hygieneFlags.join(',')}]`
      );
    }
  }

  const protectedGems = [
    'ch5-08-windup',
    'ch5-10-exposure',
    'ch6-08-parallax',
    'ch2-02-living-post',
    'ch3-03-hook-switch',
    'ch4-03-filter-switch',
    'ch5-07-shutter',
    'ch2-04-three-body',
    'ch3-04-chiral',
    'ch5-01-second-wind',
    'ch3-07-ratchet',
  ];

  console.log('\n=== 11 PROTECTED GEMS FALSE-POSITIVE CHECK ===');
  let fp = 0;
  for (const id of protectedGems) {
    const r = evaluateFunMetric(byId.get(id));
    if (!r.hygienePass) fp++;
    console.log(
      `  ${r.hygienePass ? 'PASS' : 'FAIL'} | ${r.title.padEnd(12)} (${r.id.padEnd(21)}) | ${r.mode.slice(0, 3)}/B${r.blinks} | prior=${fmtNum(r.solPriorPercentile)} actPct=${fmtNum(r.solPriorActivePct)} b2Ratio=${fmtNum(r.b2PayoffRatio)} H1=${fmtNum(r.b1Entropy)} decoup=${r.hasDecoupledArrow} forced=${r.isVisuallyForced} | flags=[${r.hygieneFlags.join(',')}]`
    );
  }
  console.log(`\nProtected Gems False Positives: ${fp} / ${protectedGems.length}`);

  console.log('\n=== CUT / DIAGNOSTIC LEVELS (Draft, Antipode, Watchbox, Diopter, Canal) ===');
  for (const id of ['ch1-09-shadow-exam', 'ch4-06-antipode', 'ch5-05-watchbox', 'ch6-02-diopter', 'ch1-04-canal']) {
    const r = evaluateFunMetric(byId.get(id));
    console.log(
      `  ${r.hygienePass ? 'PASS' : 'FLAG'} | ${r.title.padEnd(12)} (${r.id.padEnd(21)}) | ${r.mode.slice(0, 3)}/B${r.blinks} | prior=${fmtNum(r.solPriorPercentile)} actPct=${fmtNum(r.solPriorActivePct)} xColor=${r.hasCrossColorCoupling} sym=${r.symmetryClass} decoup=${r.hasDecoupledArrow} forced=${r.isVisuallyForced} | flags=[${r.hygieneFlags.join(',')}]`
    );
  }
}

function main() {
  const argv = process.argv.slice(2);
  let filePath = 'src/levels/campaign.json';
  let filterId = null;
  let asJson = false;
  let runTwins = false;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--file' && argv[i + 1]) filePath = argv[++i];
    else if (argv[i] === '--id' && argv[i + 1]) filterId = argv[++i];
    else if (argv[i] === '--json') asJson = true;
    else if (argv[i] === '--twins') runTwins = true;
  }

  if (runTwins) {
    runTwinsAndGemsCheck();
    return;
  }

  const fullPath = path.resolve(process.cwd(), filePath);
  let levels = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  if (filterId) levels = levels.filter((l) => l.id === filterId);

  const results = levels.map((lvl) => evaluateFunMetric(lvl));
  if (asJson) {
    console.log(JSON.stringify(results, null, 2));
    return;
  }

  for (const r of results) {
    console.log(
      `${(r.hygienePass ? 'PASS' : 'FLAG').padEnd(4)} | ${r.id.padEnd(24)} | ${r.title.padEnd(12)} | ${r.mode.slice(0, 3)}/B${r.blinks} ${r.rows}x${r.cols} | ent=${r.entityCount} cw=${r.coloredWallCount} |S|=${String(r.totalPlacements).padStart(5)} nm=${String(r.nearMissCount).padStart(3)} (${fmtNum(r.trapDensity)}) t=${r.minTicks} | prior=${fmtNum(r.solPriorPercentile)} act=${fmtNum(r.solPriorActivePct)} topK=${fmtNum(r.naiveTopKFailClean)} b2R=${fmtNum(r.b2PayoffRatio)} H1=${fmtNum(r.b1Entropy)} locT=${fmtNum(r.localAvgTicks)} locL=${fmtNum(r.localLoopRate)} | flags=[${r.hygieneFlags.join(',')}]`
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
