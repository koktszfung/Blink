/**
 * BLINK— Shared Gold-Tier Mastery Evaluator & Adversarial Ablation Suite
 * Single source of truth for Part A (Pivot rebuild) & Chapter 6 (Crucible) miners and Critic.
 * Imports src/engine.js and src/solver_core.js directly — zero duplicated simulation logic.
 */

import {
  computeVisibilityGrid,
  isArrowHidden,
  isOpaquePocket,
  singleGelColor,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  formatPlacement,
  formatTickTrace,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';

export const SHAPES = Object.freeze({
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3: [[0, 0], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_R: [[0, 0], [1, 0], [1, 1], [2, 0]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  Z4_H: [[0, 0], [0, 1], [1, 1], [1, 2]],
  S4_H: [[0, 1], [0, 2], [1, 0], [1, 1]],
  Z4_V: [[0, 1], [1, 0], [1, 1], [2, 0]],
  S4_V: [[0, 0], [1, 0], [1, 1], [2, 1]],
  L4_1: [[0, 0], [1, 0], [2, 0], [2, 1]],
  L4_2: [[0, 1], [1, 1], [2, 0], [2, 1]],
  L4_3: [[0, 0], [0, 1], [1, 0], [2, 0]],
  L4_4: [[0, 0], [0, 1], [1, 1], [2, 1]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]],
  S3: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ],
  R2x2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  R2x3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]],
  R3x2: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
});

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function isKeyholeShape(shape) {
  if (!Array.isArray(shape) || shape.length !== 8) return false;
  let maxR = 0;
  let maxC = 0;
  let hasCenter = false;
  for (const [r, c] of shape) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
    if (r === 1 && c === 1) hasCenter = true;
  }
  return maxR === 2 && maxC === 2 && !hasCenter;
}

export function hashArrows(arrows) {
  return arrows.map((a) => `${a.r},${a.c},${a.dir}`).join('|');
}

/**
 * Count silent chain-block turns in a recorded simulation.
 * A chain-block turn is an arrow whose action === 'TURN' on tick t without being logged
 * as the primary actor of WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, or CLASH_CONVERGE.
 */
export function detectSilentChainBlocks(sim) {
  const blocks = [];
  const blinks = sim.blinkResults || [sim];
  blinks.forEach((br, bIdx) => {
    const frames = br.frames || [];
    for (const f of frames) {
      const explainedTurnIds = new Set();
      for (const ev of br.eventLog || []) {
        if (ev.tick !== f.tick) continue;
        if (
          ev.event === 'WALL_BOUNCE' ||
          ev.event === 'STATUE_BOUNCE' ||
          ev.event === 'CLASH_HEAD_ON' ||
          ev.event === 'CLASH_CONVERGE'
        ) {
          if (ev.event === 'STATUE_BOUNCE') {
            // Only the moving arrow (index 0) turns; index 1 is the frozen statue
            if (ev.arrows[0]) explainedTurnIds.add(ev.arrows[0]);
          } else {
            for (const id of ev.arrows) explainedTurnIds.add(id);
          }
        }
      }
      for (const act of f.actions || []) {
        if (act.action === 'TURN' && !explainedTurnIds.has(act.id)) {
          blocks.push({ blink: bIdx + 1, tick: f.tick, id: act.id, at: act.from });
        }
      }
    }
  });
  return blocks;
}

/**
 * Detect genuine opposite-gel braking events in a recorded simulation:
 * A Red arrow moves onto a Blue-only cell (freezes), or a Blue arrow moves onto a Red-only cell (freezes).
 */
export function detectOppositeGelBrakes(level, sim, blinkPlacements = null) {
  const brakes = [];
  const blinks = sim.blinkResults || [sim];
  blinks.forEach((br, bIdx) => {
    const anchors =
      (level.mode || 'standard') === 'switcheroo'
        ? (level.scraps || []).map((s) => s.pinnedAt ?? null)
        : blinkPlacements
          ? blinkPlacements[bIdx]
          : null;
    const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || [], anchors);
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action !== 'MOVE') continue;
        const [tr, tc] = act.to;
        const gel = singleGelColor(grid[tr][tc]);
        if ((act.color === 'red' && gel === 'blue') || (act.color === 'blue' && gel === 'red')) {
          brakes.push({ blink: bIdx + 1, tick: f.tick, id: act.id, color: act.color, gel, cell: [tr, tc] });
        }
      }
    }
  });
  return brakes;
}

/**
 * Enumerate all legal single-blink placements (respecting symmetry breaking for identical scraps).
 */
export function enumerateSingleBlinkPlacements(level) {
  const scraps = level.scraps || [];
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
  const sigs = scraps.map((s) => {
    const sorted = [...s.shape].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return `${s.kind || 'opaque'}:${sorted.map(([r, c]) => `${r},${c}`).join(';')}`;
  });
  const out = [];
  const chosen = new Int32Array(scraps.length);
  function dfs(idx) {
    if (idx === scraps.length) {
      out.push(scraps.map((_, i) => anchorsPerScrap[i][chosen[i]]));
      return;
    }
    const list = anchorsPerScrap[idx];
    const start = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosen[idx - 1] : 0;
    for (let i = start; i < list.length; i++) {
      chosen[idx] = i;
      dfs(idx + 1);
    }
  }
  if (scraps.length === 0 || anchorsPerScrap.every((l) => l.length > 0)) dfs(0);
  return out;
}

/**
 * Exhaustive 2-blink search where Blink 1 and Blink 2 can use different level variants
 * (e.g., B1_as_S3 vs B2_as_S3, or B1_CW vs B2_CW).
 */
export function countTwoBlinkVariantSolutions(levelB1, levelB2, { stopOnFirst = true } = {}) {
  const plB1 = enumerateSingleBlinkPlacements(levelB1);
  const plB2 = enumerateSingleBlinkPlacements(levelB2);
  const baseArrowsB1 = (levelB1.arrows || []).map((a) => ({ ...a }));
  const turnMapB2 = new Map((levelB2.arrows || []).map((a) => [a.id, a.turn || 'CW']));

  const frontier = new Map();
  for (const anchors of plB1) {
    const res = simulateBlink(levelB1, baseArrowsB1, anchors, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks === 0) continue;
    const key = hashArrows(res.finalArrows);
    if (!frontier.has(key)) {
      frontier.set(
        key,
        res.finalArrows.map((a) => ({
          ...a,
          turn: turnMapB2.has(a.id) ? turnMapB2.get(a.id) : a.turn,
        }))
      );
    }
  }

  let wins = 0;
  for (const b2StartArrows of frontier.values()) {
    for (const anchors of plB2) {
      const res = simulateBlink(levelB2, b2StartArrows, anchors, { recordFrames: false });
      if (res.status === 'SETTLED' && res.ticks > 0 && res.won) {
        wins++;
        if (stopOnFirst) return wins;
      }
    }
  }
  return wins;
}

/**
 * Compute coverage-packing & anti-visual-fit metrics for 1-blink Standard levels (Monochrome or Optics).
 */
export function computeStandardCoverageMetrics(level, sol, sim) {
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const targets = level.targets || [];
  const winAnchors = sol.blinkPlacements[0];
  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, scraps, winAnchors);

  // Exact arrows woken at T0 in winning solution
  const winWoken = arrows.map((a) => isArrowHidden(winGrid[a.r][a.c], a.color || 'black'));

  // Determine which arrow color finishes on each target and whether that target was non-braking (LIT)
  const finalArrows = sim.finalArrows || [];
  const targetMeta = targets.map(([tr, tc]) => {
    const occupant = finalArrows.find((a) => a.r === tr && a.c === tc);
    const cell = winGrid[tr][tc];
    const isLit = cell.scrapCount === 0;
    return { r: tr, c: tc, color: occupant ? occupant.color || 'black' : 'black', isLit };
  });

  const placements = enumerateSingleBlinkPlacements(level);
  let wakeExactWinSet = 0;
  let wakeExactLoose = 0;

  for (const anchors of placements) {
    const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
    let sameWake = true;
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      if (isArrowHidden(grid[a.r][a.c], a.color || 'black') !== winWoken[i]) {
        sameWake = false;
        break;
      }
    }
    if (!sameWake) continue;

    let dodgesBraking = true;
    let dodgesStrictLit = true;
    for (const tm of targetMeta) {
      const cell = grid[tm.r][tm.c];
      if (isArrowHidden(cell, tm.color)) {
        dodgesBraking = false;
        dodgesStrictLit = false;
        break;
      }
      if (tm.isLit && cell.scrapCount > 0) {
        dodgesStrictLit = false;
      }
    }
    if (dodgesBraking) wakeExactLoose++;
    if (dodgesStrictLit) wakeExactWinSet++;
  }

  // Per-scrap freedom: how many legal anchors for scrap i cover the exact arrows that scrap i
  // participates in waking in the winning solution, while dodging non-braking targets (and not waking frozen arrows)
  const scrapSoloFreedom = scraps.map((scrap, sIdx) => {
    const [war, wac] = winAnchors[sIdx];
    const winCoverSet = new Set(scrap.shape.map(([dr, dc]) => `${war + dr},${wac + dc}`));
    const targetArrowsForScrap = arrows.filter((a, i) => winWoken[i] && winCoverSet.has(`${a.r},${a.c}`));
    const frozenArrows = arrows.filter((_, i) => !winWoken[i]);
    const legalAnchors = getLegalScrapAnchors(level, scrap);

    let count = 0;
    for (const [ar, ac] of legalAnchors) {
      const cov = new Set(scrap.shape.map(([dr, dc]) => `${ar + dr},${ac + dc}`));
      // Must cover all woken arrows that this scrap touched in win
      if (!targetArrowsForScrap.every((a) => cov.has(`${a.r},${a.c}`))) continue;
      // Must not individually wake any arrow that stayed frozen in win
      let wakesFrozen = false;
      for (const fa of frozenArrows) {
        if (!cov.has(`${fa.r},${fa.c}`)) continue;
        const c = fa.color || 'black';
        if (scrap.kind === 'opaque' || (scrap.kind === 'red' && c === 'red') || (scrap.kind === 'blue' && c === 'blue')) {
          wakesFrozen = true;
          break;
        }
      }
      if (wakesFrozen) continue;
      // Must not hide a target that stays uncovered/non-hiding
      let spoilsTarget = false;
      for (const tm of targetMeta) {
        if (!cov.has(`${tm.r},${tm.c}`)) continue;
        if (tm.isLit) {
          spoilsTarget = true;
          break;
        }
        if (
          scrap.kind === 'opaque' ||
          (scrap.kind === 'red' && tm.color === 'red') ||
          (scrap.kind === 'blue' && tm.color === 'blue')
        ) {
          spoilsTarget = true;
          break;
        }
      }
      if (spoilsTarget) continue;
      count++;
    }
    return count;
  });

  // Conditional freedom (holding other scraps at winning anchors)
  const scrapCondFreedom = scraps.map((scrap, sIdx) => {
    const legalAnchors = getLegalScrapAnchors(level, scrap);
    let count = 0;
    for (const anchor of legalAnchors) {
      const testAnchors = winAnchors.map((a, idx) => (idx === sIdx ? anchor : a));
      const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, testAnchors);
      let ok = true;
      for (let i = 0; i < arrows.length; i++) {
        if (isArrowHidden(grid[arrows[i].r][arrows[i].c], arrows[i].color || 'black') !== winWoken[i]) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const tm of targetMeta) {
        if (isArrowHidden(grid[tm.r][tm.c], tm.color) || (tm.isLit && grid[tm.r][tm.c].scrapCount > 0)) {
          ok = false;
          break;
        }
      }
      if (ok) count++;
    }
    return count;
  });

  return {
    wakeExactWinSet,
    wakeExactLoose,
    scrapSoloFreedom,
    scrapCondFreedom,
    minScrapFreedom: scrapSoloFreedom.length ? Math.min(...scrapSoloFreedom) : 0,
    minScrapCondFreedom: scrapCondFreedom.length ? Math.min(...scrapCondFreedom) : 0,
    wokenCount: winWoken.filter(Boolean).length,
    totalArrows: arrows.length,
  };
}

/**
 * Compute Double Blink adversarial metrics (uniqB1, freshNearMiss, per-blink ticks/events, b1ExactWake).
 */
export function computeDoubleBlinkMetrics(level, sol, sim) {
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const targets = level.targets || [];
  const placements = enumerateSingleBlinkPlacements(level);
  const winB1Anchors = sol.blinkPlacements[0];
  const { grid: winB1Grid } = computeVisibilityGrid(level.rows, level.cols, scraps, winB1Anchors);
  const winB1Woken = arrows.map((a) => isArrowHidden(winB1Grid[a.r][a.c], a.color || 'black'));

  let b1ExactWake = 0;
  const b1Frontier = new Map();
  for (const anchors of placements) {
    const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
    let same = true;
    let any = false;
    for (let i = 0; i < arrows.length; i++) {
      const h = isArrowHidden(grid[arrows[i].r][arrows[i].c], arrows[i].color || 'black');
      if (h) any = true;
      if (h !== winB1Woken[i]) same = false;
    }
    if (same) b1ExactWake++;
    if (!any) continue;

    const res = simulateBlink(level, arrows, anchors, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks === 0) continue;
    const key = hashArrows(res.finalArrows);
    let bucket = b1Frontier.get(key);
    if (!bucket) {
      bucket = { arrows: res.finalArrows, b1Filled: res.filledTargets, count: 0 };
      b1Frontier.set(key, bucket);
    }
    bucket.count++;
  }

  // Blink 2 near-miss decomposition
  let nmTotal = 0;
  let freshNearMiss = 0;
  const uniqNmStates = new Set();
  const uniqNmPos = new Set();

  for (const b1 of b1Frontier.values()) {
    for (const anchors of placements) {
      const res = simulateBlink(level, b1.arrows, anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      if (!res.won && targets.length > 0 && res.filledTargets === targets.length - 1) {
        nmTotal += b1.count;
        uniqNmStates.add(hashArrows(res.finalArrows));
        uniqNmPos.add(
          res.finalArrows
            .map((a) => `${a.r},${a.c}`)
            .sort()
            .join('|')
        );
        if (b1.b1Filled < targets.length - 1) freshNearMiss += b1.count;
      }
    }
  }

  const b1Res = sim.blinkResults[0];
  const b2Res = sim.blinkResults[1];
  const b1OppBrakes = detectOppositeGelBrakes(level, { blinkResults: [b1Res] }, [sol.blinkPlacements[0]]);
  const b2OppBrakes = detectOppositeGelBrakes(level, { blinkResults: [b2Res] }, [sol.blinkPlacements[1]]);

  return {
    singleBlinkPlacements: placements.length,
    uniqB1: b1Frontier.size,
    b1ExactWake,
    nmTotal,
    freshNearMiss,
    freshNearMissRatio: nmTotal > 0 ? freshNearMiss / nmTotal : 0,
    uniqNmStates: uniqNmStates.size,
    uniqNmPos: uniqNmPos.size,
    b1Ticks: b1Res.ticks,
    b2Ticks: b2Res.ticks,
    b1Events: b1Res.events,
    b2Events: b2Res.events,
    b1Active: b1Res.events.length > 0 || b1OppBrakes.length > 0,
    b2Active: b2Res.events.length > 0 || b2OppBrakes.length > 0,
  };
}

/**
 * Full Gold Formula audit of a single candidate level.
 * Runs solver, wall ablations, keyhole (P3 -> S3) ablations, CCW ablations,
 * coverage-packing / Double Blink metrics, optics rule count, and silent chain-block check.
 */
export function evaluateGoldCandidate(level, { checkWalls = true, checkKeyhole = true, checkCCW = true } = {}) {
  const t0 = performance.now();
  const audit = solveLevel(level);
  const solveMs = performance.now() - t0;
  const { status, warnings } = evaluateAudit(level, audit);
  const mode = level.mode || 'standard';
  const blinks = level.blinks || 1;

  const base = {
    id: level.id,
    title: level.title,
    status,
    warnings,
    solveMs: Number(solveMs.toFixed(1)),
    rawSolutions: audit.rawSolutions,
    uniqueEffectiveSolutions: audit.uniqueEffectiveSolutions,
    legalSpace: audit.legalSpace,
    solutionRatio: audit.solutionRatio,
    ticks: audit.minTicks,
    minTicks: audit.minTicks,
    maxTicks: audit.maxTicks,
    naiveCoverCount: audit.naiveCoverCount,
    nearMissCount: audit.nearMissCount,
    couplingDepth: audit.couplingDepth,
    eventsHit: audit.eventsHit,
    redundantPieces: audit.redundantPieces,
    visualFitRisk: audit.visualFitRisk,
  };

  if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) {
    return { ...base, goldPass: false, failReasons: ['not unique solution'], audit };
  }

  const sol = audit.effectiveSolutions[0];
  const sim =
    mode === 'switcheroo'
      ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: true })
      : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });

  const silentChainBlocks = detectSilentChainBlocks(sim);
  const oppositeGelBrakes = detectOppositeGelBrakes(level, sim, sol.blinkPlacements || null);

  // Genuine optical rules count
  const opticalRulesFired = [];
  if (audit.eventsHit.includes('OPAQUE_POCKET_WAKE')) opticalRulesFired.push('OPAQUE_POCKET_WAKE');
  if (audit.eventsHit.includes('SHARED_GEL_STATUE')) opticalRulesFired.push('SHARED_GEL_STATUE');
  if (audit.eventsHit.includes('SINGLE_GEL_BRAKE_BLACK')) opticalRulesFired.push('SINGLE_GEL_BRAKE_BLACK');
  if (oppositeGelBrakes.length > 0) opticalRulesFired.push('OPPOSITE_GEL_BRAKE');

  // Keyhole (P3 -> S3) ablations
  const keyholeIndices = (level.scraps || [])
    .map((s, idx) => (isKeyholeShape(s.shape) ? idx : -1))
    .filter((idx) => idx >= 0);
  let keyholeAblation = null;
  if (checkKeyhole && keyholeIndices.length > 0) {
    const makeS3Level = () => ({
      ...level,
      scraps: level.scraps.map((s, idx) =>
        keyholeIndices.includes(idx) ? { ...s, shape: SHAPES.S3 } : s
      ),
    });
    if (blinks === 1) {
      const s3Res = runSearch(makeS3Level(), { stopOnFirst: true });
      keyholeAblation = {
        s3Sols: s3Res.rawSolutions,
        pass: s3Res.rawSolutions === 0,
      };
    } else {
      const s3Lvl = makeS3Level();
      const b1AsS3 = countTwoBlinkVariantSolutions(s3Lvl, level, { stopOnFirst: true });
      const b2AsS3 = countTwoBlinkVariantSolutions(level, s3Lvl, { stopOnFirst: true });
      keyholeAblation = {
        b1AsS3,
        b2AsS3,
        pass: b1AsS3 === 0 && b2AsS3 === 0,
      };
    }
  }

  // CCW ablations
  const arrowsSource = mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const hasCCW = arrowsSource.some((a) => a.turn === 'CCW');
  let ccwAblation = null;
  if (checkCCW && hasCCW) {
    const makeAllCW = () =>
      mode === 'switcheroo'
        ? { ...level, trayArrows: arrowsSource.map((a) => ({ ...a, turn: 'CW' })) }
        : { ...level, arrows: arrowsSource.map((a) => ({ ...a, turn: 'CW' })) };
    const cwAllRes = runSearch(makeAllCW(), { stopOnFirst: true });

    // Count actual CCW turns per blink in winning trace
    const ccwTurnsPerBlink = (sim.blinkResults || []).map((br) => {
      let c = 0;
      for (const f of br.frames || []) {
        for (const act of f.actions || []) {
          if (act.action === 'TURN' && act.turn === 'CCW') c++;
        }
      }
      return c;
    });

    if (blinks === 2 && mode === 'standard') {
      const cwLvl = makeAllCW();
      const b1CwSols = countTwoBlinkVariantSolutions(cwLvl, level, { stopOnFirst: true });
      const b2CwSols = countTwoBlinkVariantSolutions(level, cwLvl, { stopOnFirst: true });
      ccwAblation = {
        cwAllSols: cwAllRes.rawSolutions,
        b1CwSols,
        b2CwSols,
        ccwTurnsPerBlink,
        strictCCW: cwAllRes.rawSolutions === 0,
        dualBlinkCCW: b1CwSols === 0 && b2CwSols === 0,
      };
    } else {
      ccwAblation = {
        cwAllSols: cwAllRes.rawSolutions,
        ccwTurnsPerBlink,
        strictCCW: cwAllRes.rawSolutions === 0,
      };
    }
  }

  // Wall ablations (every wall must be load-bearing: removing it breaks win OR opens raw > 1)
  const decorativeWalls = [];
  const wallDetails = [];
  if (checkWalls && (level.walls || []).length > 0) {
    for (let i = 0; i < level.walls.length; i++) {
      const w = level.walls[i];
      const subLevel = { ...level, walls: level.walls.filter((_, idx) => idx !== i) };
      const subRes = runSearch(subLevel, { stopOnFirst: false });
      const sameUnique =
        subRes.rawSolutions === 1 &&
        subRes.uniqueEffectiveSolutions === 1 &&
        subRes.effectiveSolutions[0].effectiveKey === sol.effectiveKey;
      wallDetails.push({ wall: w, rawWithout: subRes.rawSolutions, loadBearing: !sameUnique });
      if (sameUnique) decorativeWalls.push(w);
    }
  }

  // Unused pinned scraps check (switcheroo)
  let unusedPinnedScraps = [];
  if (mode === 'switcheroo') {
    const visited = new Set();
    for (const a of sol.placedArrows) visited.add(`${a.r},${a.c}`);
    for (const br of sim.blinkResults || []) {
      for (const f of br.frames || []) {
        for (const act of f.actions || []) {
          visited.add(`${act.from[0]},${act.from[1]}`);
          visited.add(`${act.to[0]},${act.to[1]}`);
        }
      }
    }
    unusedPinnedScraps = (level.scraps || [])
      .filter((s) => {
        if (!s.pinnedAt) return true;
        const [pr, pc] = s.pinnedAt;
        return !s.shape.some(([dr, dc]) => visited.has(`${pr + dr},${pc + dc}`));
      })
      .map((s) => s.id);
  }

  // Coverage or Double Blink metrics
  let coverageMetrics = null;
  let doubleBlinkMetrics = null;
  if (mode === 'standard' && blinks === 1) {
    coverageMetrics = computeStandardCoverageMetrics(level, sol, sim);
  } else if (mode === 'standard' && blinks === 2) {
    doubleBlinkMetrics = computeDoubleBlinkMetrics(level, sol, sim);
  }

  // Motion summary (which arrows moved across the whole level)
  const movedIds = new Set();
  for (const br of sim.blinkResults || []) {
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action === 'MOVE' || act.action === 'TURN') movedIds.add(act.id);
      }
    }
  }

  return {
    ...base,
    placementText: formatPlacement(level, sol),
    traceText: formatTickTrace(sim),
    asciiBoard: formatAsciiBoard(level),
    silentChainBlocks,
    oppositeGelBrakes,
    opticalRulesFired,
    keyholeAblation,
    ccwAblation,
    decorativeWalls,
    wallDetails,
    unusedPinnedScraps,
    coverageMetrics,
    doubleBlinkMetrics,
    movedArrowCount: movedIds.size,
    totalArrowCount: arrowsSource.length,
    audit,
  };
}
