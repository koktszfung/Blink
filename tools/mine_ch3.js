#!/usr/bin/env node
/**
 * BLINK— Chapter 3 (Hook & Turn / CCW) Deterministic Procedural Miner (v2 — Causal-Relevance Hardened)
 *
 * Mines, filters, verifies, ablates, and ranks candidates for all 7 new Chapter 3 slots:
 *   1. ch3-00-left-hook   ("Left Hook",   lesson,   5x5 standard)
 *   2. ch3-02-counterturn ("Counterturn", exercise, 5x6 standard — rebuilds ch3-02-mirror-corridor)
 *   3. ch3-stagger        ("Stagger",     exercise, 5x6 standard)
 *   4. ch3-revolving      ("Revolving",   exercise, 5x6 standard)
 *   5. ch3-hairpin        ("Hairpin",     exercise, 6x6 standard)
 *   6. ch3-mirrored       ("Mirrored",    exercise, 5x6 switcheroo)
 *   7. ch3-pivot          ("Pivot",       exam,     6x6 standard)
 *
 * Hard Quality Audits enforced on every candidate:
 *   - rawSolutions === 1, uniqueEffectiveSolutions === 1, status === 'PASS', warnings.length === 0
 *   - Anti-Visual-Fit: visualFitRisk === false on every exercise/exam (excess arrows + axis-neutral scraps)
 *   - Strict CCW Handedness Ablation: flipping CCW -> CW yields 0 solutions (strictCCW === true)
 *   - Causal Relevance Audit: all required runtime events occur on the target-serving causal graph
 *     (no fake trailing events from irrelevant off-target wanderers!)
 *   - Zero Chain-Block Ambiguity (hasChainBlock === false) for crystal-clear low-aha readability
 *   - Wall & Arrow Necessity Audit: zero decorative walls, zero dead arrows, zero floating Switcheroo junk scraps
 *
 * Usage:
 *   node tools/mine_ch3.js [--slot SLOT_NAME] [--verbose] [--write]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DIRS,
  DIR_VECTORS,
  computeVisibilityGrid,
  simulateBlink,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------
function makeRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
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

// ---------------------------------------------------------------------------
// Scrap Library
// ---------------------------------------------------------------------------
const SHAPES = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3: [[0, 0], [1, 0], [1, 1]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]],
  T4: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_R: [[0, 0], [1, 0], [1, 1], [2, 0]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
};

const AXIS_NEUTRAL = new Set(['S2', 'Plus', 'P3']);
const OPP_DIR = { U: 'D', D: 'U', L: 'R', R: 'L' };

function makeScrap(id, shapeKey, pinnedAt = null) {
  const s = {
    id,
    kind: 'opaque',
    shape: SHAPES[shapeKey].map(([r, c]) => [r, c]),
  };
  if (pinnedAt) s.pinnedAt = [pinnedAt[0], pinnedAt[1]];
  return s;
}

function makeScrapPair(key1, key2) {
  const id1 = key1 === key2 ? `${key1}A` : key1;
  const id2 = key1 === key2 ? `${key2}B` : key2;
  return [makeScrap(id1, key1), makeScrap(id2, key2)];
}

// ---------------------------------------------------------------------------
// Fast Pre-Filters & Causal Relevance Analysis
// ---------------------------------------------------------------------------

/**
 * Detect whether any tick contains a chain-block turn (TURN without a logged
 * WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, or CLASH_CONVERGE for that arrow).
 */
function detectChainBlock(frames, eventLog) {
  const loggedTurnByTick = new Map();
  for (const ev of eventLog || []) {
    if (
      ev.event === 'WALL_BOUNCE' ||
      ev.event === 'STATUE_BOUNCE' ||
      ev.event === 'CLASH_HEAD_ON' ||
      ev.event === 'CLASH_CONVERGE'
    ) {
      let set = loggedTurnByTick.get(ev.tick);
      if (!set) {
        set = new Set();
        loggedTurnByTick.set(ev.tick, set);
      }
      // For STATUE_BOUNCE, arrows[0] is the turning bouncer, arrows[1] is the frozen statue
      if (ev.event === 'STATUE_BOUNCE') {
        set.add(ev.arrows[0]);
      } else {
        for (const aid of ev.arrows || []) set.add(aid);
      }
    }
  }
  for (const f of frames || []) {
    const logged = loggedTurnByTick.get(f.tick);
    for (const act of f.actions) {
      if (act.action === 'TURN') {
        if (!logged || !logged.has(act.id)) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Compute the causal-relevance set of arrow IDs and causally relevant runtime events
 * relative to the given `targets` array.
 * An arrow is causally relevant if it occupies a target at the end, OR interacts via
 * statue bounce / clash with a causally relevant arrow.
 */
function computeCausalRelevance(targets, finalArrows, eventLog) {
  const targetSet = new Set(targets.map(([r, c]) => `${r},${c}`));
  const relevantArrows = new Set();
  for (const fa of finalArrows) {
    if (targetSet.has(`${fa.r},${fa.c}`)) {
      relevantArrows.add(fa.id);
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const ev of eventLog || []) {
      const aids = ev.arrows || [];
      if (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') {
        // arrows[0] bounced off arrows[1] -> if arrows[0] is relevant, statue arrows[1] is relevant!
        if (relevantArrows.has(aids[0]) && !relevantArrows.has(aids[1])) {
          relevantArrows.add(aids[1]);
          changed = true;
        }
      } else if (
        ev.event === 'CLASH_HEAD_ON' ||
        ev.event === 'CLASH_PARALLEL' ||
        ev.event === 'CLASH_CONVERGE'
      ) {
        if (aids.some((id) => relevantArrows.has(id))) {
          for (const id of aids) {
            if (!relevantArrows.has(id)) {
              relevantArrows.add(id);
              changed = true;
            }
          }
        }
      }
    }
  }

  const relevantEvents = new Set();
  const relevantWallHits = new Set();
  for (const ev of eventLog || []) {
    const aids = ev.arrows || [];
    if (ev.event === 'WALL_BOUNCE') {
      if (relevantArrows.has(aids[0])) {
        relevantEvents.add('WALL_BOUNCE');
        relevantWallHits.add(`${ev.cell[0]},${ev.cell[1]}`);
      }
    } else if (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') {
      if (relevantArrows.has(aids[0])) {
        relevantEvents.add(ev.event);
      }
    } else if (
      ev.event === 'CLASH_HEAD_ON' ||
      ev.event === 'CLASH_PARALLEL' ||
      ev.event === 'CLASH_CONVERGE'
    ) {
      if (aids.some((id) => relevantArrows.has(id))) {
        relevantEvents.add(ev.event);
      }
    }
  }

  return { relevantArrows, relevantEvents, relevantWallHits };
}

function analyzeSolutionTrace(level, sol) {
  const frames = sol.frames || [];
  const initArrows =
    level.mode === 'switcheroo' ? sol.placedArrows : level.arrows;
  const stats = new Map();
  for (const a of initArrows) {
    stats.set(a.id, {
      id: a.id,
      turn: a.turn,
      start: [a.r, a.c],
      startDir: a.dir,
      end: [a.r, a.c],
      endDir: a.dir,
      moves: 0,
      turns: 0,
      moved: false,
      activeInEvent: false,
    });
  }

  for (const f of frames) {
    for (const act of f.actions) {
      const st = stats.get(act.id);
      if (!st) continue;
      if (act.action === 'MOVE') {
        st.moves++;
        st.moved = true;
        st.end = [act.to[0], act.to[1]];
      } else if (act.action === 'TURN') {
        st.turns++;
        st.endDir = act.toDir;
      }
    }
  }

  for (const ev of sol.eventLog || []) {
    for (const aid of ev.arrows || []) {
      const st = stats.get(aid);
      if (st) st.activeInEvent = true;
    }
  }

  const finalArrows = Array.from(stats.values()).map((st) => ({
    id: st.id,
    r: st.end[0],
    c: st.end[1],
    dir: st.endDir,
    turn: st.turn,
  }));
  const { relevantArrows, relevantEvents, relevantWallHits } = computeCausalRelevance(
    level.targets || [],
    finalArrows,
    sol.eventLog || []
  );
  const hasChainBlock = detectChainBlock(frames, sol.eventLog || []);

  let cwTurned = false;
  let ccwTurned = false;
  let cwRelTurned = false;
  let ccwRelTurned = false;
  let maxCCWTurnsSingle = 0;
  let ccwHairpinOnTarget = false;
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));

  for (const st of stats.values()) {
    const isRel = relevantArrows.has(st.id);
    if (st.turn === 'CW' && st.turns > 0) {
      cwTurned = true;
      if (isRel) cwRelTurned = true;
    }
    if (st.turn === 'CCW' && st.turns > 0) {
      ccwTurned = true;
      if (isRel) {
        ccwRelTurned = true;
        if (st.turns > maxCCWTurnsSingle) maxCCWTurnsSingle = st.turns;
        if (st.turns >= 2 && targetSet.has(`${st.end[0]},${st.end[1]}`)) {
          ccwHairpinOnTarget = true;
        }
      }
    }
  }

  // Check CLASH_PARALLEL stagger
  let parallelStaggered = false;
  let parallelBothOnTarget = false;
  let parallelStaggerGap = 0;
  for (const ev of sol.eventLog || []) {
    if (ev.event === 'CLASH_PARALLEL' && ev.arrows && ev.arrows.length === 2) {
      const s1 = stats.get(ev.arrows[0]);
      const s2 = stats.get(ev.arrows[1]);
      if (s1 && s2 && relevantArrows.has(s1.id) && relevantArrows.has(s2.id)) {
        const [cr, cc] = ev.cell;
        const d1 = Math.abs(s1.end[0] - cr) + Math.abs(s1.end[1] - cc);
        const d2 = Math.abs(s2.end[0] - cr) + Math.abs(s2.end[1] - cc);
        const gap = Math.abs(d1 - d2);
        const diffDirs = s1.endDir !== s2.endDir;
        if (gap >= 1 || diffDirs) {
          parallelStaggered = true;
          parallelStaggerGap = Math.max(parallelStaggerGap, gap);
          if (
            targetSet.has(`${s1.end[0]},${s1.end[1]}`) &&
            targetSet.has(`${s2.end[0]},${s2.end[1]}`)
          ) {
            parallelBothOnTarget = true;
          }
        }
      }
    }
  }

  // Check P3 keyhole statue bounce (must be causally relevant & CCW bouncer!)
  let ccwKeyholeBounce = false;
  let keyholeCell = null;
  let keyholeLit = false;
  let keyholeEarlyFreeze = false;
  let keyholeBounceCount = 0;
  if (level.mode === 'standard') {
    const p3Idx = (level.scraps || []).findIndex((s) => s.id.startsWith('P3'));
    if (p3Idx !== -1 && sol.blinkPlacements && sol.blinkPlacements[0]) {
      const anchor = sol.blinkPlacements[0][p3Idx];
      if (anchor) {
        keyholeCell = [anchor[0] + 1, anchor[1] + 1];
        const { grid } = computeVisibilityGrid(
          level.rows,
          level.cols,
          level.scraps,
          sol.blinkPlacements[0]
        );
        keyholeLit = !grid[keyholeCell[0]][keyholeCell[1]].hasOpaque;
        if (keyholeLit) {
          for (const ev of sol.eventLog || []) {
            if (
              ev.event === 'STATUE_BOUNCE' &&
              ev.cell[0] === keyholeCell[0] &&
              ev.cell[1] === keyholeCell[1] &&
              relevantArrows.has(ev.arrows[0])
            ) {
              keyholeBounceCount++;
              const bouncer = stats.get(ev.arrows[0]);
              if (bouncer && bouncer.turn === 'CCW') {
                ccwKeyholeBounce = true;
              }
            }
            if (
              ev.event === 'EARLY_FREEZE_STATUE' &&
              ev.cell[0] === keyholeCell[0] &&
              ev.cell[1] === keyholeCell[1] &&
              relevantArrows.has(ev.arrows[0])
            ) {
              keyholeEarlyFreeze = true;
            }
          }
        }
      }
    }
  }

  return {
    stats,
    relevantArrows,
    relevantEvents,
    relevantWallHits,
    hasChainBlock,
    cwTurned,
    ccwTurned,
    cwRelTurned,
    ccwRelTurned,
    maxCCWTurnsSingle,
    ccwHairpinOnTarget,
    parallelStaggered,
    parallelBothOnTarget,
    parallelStaggerGap,
    ccwKeyholeBounce,
    keyholeCell,
    keyholeLit,
    keyholeEarlyFreeze,
    keyholeBounceCount,
  };
}

/**
 * Verify CCW handedness necessity:
 * 1) Winning placement must FAIL if all CCW arrows are flipped to CW.
 * 2) Check whether flipping all CCW arrows to CW leaves 0 solutions (strictCCW).
 */
function checkCCWNecessity(level, sol) {
  const allCWLevel =
    level.mode === 'switcheroo'
      ? {
          ...level,
          trayArrows: level.trayArrows.map((a) => ({ ...a, turn: 'CW' })),
        }
      : {
          ...level,
          arrows: level.arrows.map((a) => ({ ...a, turn: 'CW' })),
        };

  let simCW;
  if (level.mode === 'switcheroo') {
    const pinned = (allCWLevel.scraps || []).map((s) => s.pinnedAt ?? null);
    const placedCW = sol.placedArrows.map((a) => ({ ...a, turn: 'CW' }));
    simCW = simulateBlink(allCWLevel, placedCW, pinned);
  } else {
    simCW = simulateBlink(allCWLevel, allCWLevel.arrows, sol.blinkPlacements[0]);
  }
  if (simCW.won) {
    return { breaksPrimary: false, strictCCW: false };
  }

  const searchCW = runSearch(allCWLevel, { stopOnFirst: true, maxMs: 1500 });
  return {
    breaksPrimary: true,
    strictCCW: !searchCW.aborted && searchCW.rawSolutions === 0,
  };
}

/**
 * Strict Wall, Arrow, and Switcheroo Pinned-Scrap Utility Audit:
 * - Every wall must either break primarySol.won when removed OR be hit by a relevant arrow & change rawSolutions.
 * - Every arrow (standard) must either be in relevantArrows OR removing it breaks uniqueness (active hazard/decoy).
 * - Every pinned scrap (switcheroo) must be stepped on by a winning arrow OR removing it breaks uniqueness.
 */
function checkStrictUtility(level, sol, traceInfo) {
  const walls = level.walls || [];
  let allWallsRelevantHit = true;
  let allWallsNecessary = true;

  for (let i = 0; i < walls.length; i++) {
    const k = `${walls[i][0]},${walls[i][1]}`;
    const relHit = traceInfo.relevantWallHits.has(k);
    if (!relHit) allWallsRelevantHit = false;

    const sub = { ...level, walls: walls.filter((_, idx) => idx !== i) };
    // First check if removing this wall breaks the primary solution
    let primaryStillWins = false;
    if (level.mode === 'switcheroo') {
      const pinned = (sub.scraps || []).map((s) => s.pinnedAt ?? null);
      primaryStillWins = simulateBlink(sub, sol.placedArrows, pinned).won;
    } else {
      primaryStillWins = simulateBlink(sub, sub.arrows, sol.blinkPlacements[0]).won;
    }
    if (primaryStillWins) {
      // Check if removing it creates alternate solutions
      const r = runSearch(sub, { stopOnFirst: false, maxMs: 1200 });
      if (!r.aborted && r.rawSolutions === 1 && r.uniqueEffectiveSolutions === 1) {
        allWallsNecessary = false;
        break;
      }
    }
  }

  let allArrowsRelevant = true;
  let allArrowsNecessary = true;
  if (level.mode === 'standard') {
    const arrows = level.arrows || [];
    for (let i = 0; i < arrows.length; i++) {
      const aid = arrows[i].id;
      if (!traceInfo.relevantArrows.has(aid)) {
        allArrowsRelevant = false;
        const sub = { ...level, arrows: arrows.filter((_, idx) => idx !== i) };
        const r = runSearch(sub, { stopOnFirst: false, maxMs: 1200 });
        if (!r.aborted && r.rawSolutions === 1 && r.uniqueEffectiveSolutions === 1) {
          allArrowsNecessary = false;
          break;
        }
      }
    }
  }

  let allPinnedScrapsUseful = true;
  if (level.mode === 'switcheroo') {
    const scraps = level.scraps || [];
    for (let i = 0; i < scraps.length; i++) {
      const sub = { ...level, scraps: scraps.filter((_, idx) => idx !== i) };
      const pinned = sub.scraps.map((s) => s.pinnedAt ?? null);
      const primaryRes = simulateBlink(sub, sol.placedArrows, pinned);
      if (primaryRes.won) {
        // Removing this pinned scrap didn't break the winning run -> check if it at least prevented extra solutions!
        const r = runSearch(sub, { stopOnFirst: false, maxMs: 1200 });
        if (!r.aborted && r.rawSolutions === 1 && r.uniqueEffectiveSolutions === 1) {
          allPinnedScrapsUseful = false;
          break;
        }
      }
    }
  }

  return {
    allWallsRelevantHit,
    allWallsNecessary,
    allArrowsRelevant,
    allArrowsNecessary,
    allPinnedScrapsUseful,
  };
}

/**
 * Full strict audit wrapper. Returns null if rejected, or enriched candidate record.
 */
function fullAuditCandidate(level, opts = {}) {
  const {
    minNearMiss = 0,
    minDepth = 1,
    requireStrictCCW = true,
    requireNoChainBlock = true,
    requireCausalRequiredEvents = true,
    requireAllWallsNecessary = true,
    requireAllWallsRelevantHit = false,
    requireAllArrowsNecessary = true,
    requireAllArrowsRelevant = false,
    requireAllPinnedScrapsUseful = true,
    requireBothHandednessTurn = false,
    requireStagger = false,
    requireKeyholeBounce = false,
    minCCWTurnsSingle = 1,
    requireHairpinOnTarget = false,
    requireAntiVisualFit = false,
    maxMs = 2000,
  } = opts;

  const t0 = performance.now();
  const audit = solveLevel(level, { maxMs });
  const solveMs = performance.now() - t0;

  if (audit.aborted) return null;
  if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) return null;
  if (audit.nearMissCount < minNearMiss) return null;
  if (audit.couplingDepth < minDepth) return null;
  if (requireAntiVisualFit && audit.visualFitRisk) return null;

  const { status, warnings } = evaluateAudit(level, audit);
  if (status !== 'PASS' || warnings.length > 0) return null;

  const sol = audit.effectiveSolutions[0];
  if (!sol) return null;

  const traceInfo = analyzeSolutionTrace(level, sol);
  if (requireNoChainBlock && traceInfo.hasChainBlock) return null;
  if (!traceInfo.ccwRelTurned) return null;
  if (traceInfo.maxCCWTurnsSingle < minCCWTurnsSingle) return null;
  if (requireBothHandednessTurn && !traceInfo.cwRelTurned) return null;
  if (requireStagger && !traceInfo.parallelStaggered) return null;
  if (requireKeyholeBounce && !traceInfo.ccwKeyholeBounce) return null;
  if (requireHairpinOnTarget && !traceInfo.ccwHairpinOnTarget) return null;

  if (requireCausalRequiredEvents) {
    for (const ev of level.requiredEvents || []) {
      if (ev === 'OVERLAP_REQUIRED' || ev === 'MULTI_BLINK_REQUIRED') continue;
      if (!traceInfo.relevantEvents.has(ev)) return null;
    }
  }

  const ccwCheck = checkCCWNecessity(level, sol);
  if (!ccwCheck.breaksPrimary) return null;
  if (requireStrictCCW && !ccwCheck.strictCCW) return null;

  const util = checkStrictUtility(level, sol, traceInfo);
  if (requireAllWallsNecessary && !util.allWallsNecessary) return null;
  if (requireAllWallsRelevantHit && !util.allWallsRelevantHit) return null;
  if (requireAllArrowsNecessary && !util.allArrowsNecessary) return null;
  if (requireAllArrowsRelevant && !util.allArrowsRelevant) return null;
  if (requireAllPinnedScrapsUseful && !util.allPinnedScrapsUseful) return null;

  return {
    level,
    audit,
    sol,
    traceInfo,
    ccwCheck,
    util,
    solveMs,
  };
}

// ---------------------------------------------------------------------------
// Round 3 Adversarial-Critic Hardened Audits (Anti-Corner, Per-Scrap DOF,
// Anti-Extender, Zero-Gratuitous-Wanderers, Board Balance)
// ---------------------------------------------------------------------------
function hasCornerArrow(level) {
  const rMax = level.rows - 1;
  const cMax = level.cols - 1;
  return (level.arrows || []).some(
    (a) => (a.r === 0 || a.r === rMax) && (a.c === 0 || a.c === cMax)
  );
}

/**
 * For each scrap i at its winning anchor solAnchors[i], identify its winning
 * covered arrow subset W_i and count how many legal anchors of scrap i cover
 * ALL arrows in W_i while covering ZERO target cells.
 * Prevents corner-clamped / target-clamped jigsaw collapses.
 */
function computeScrapDegreesOfFreedom(level, solAnchors) {
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const dofs = [];
  for (let i = 0; i < (level.scraps || []).length; i++) {
    const scrap = level.scraps[i];
    const [ar, ac] = solAnchors[i];
    const coveredCells = new Set(scrap.shape.map(([dr, dc]) => `${ar + dr},${ac + dc}`));
    const winArrows = (level.arrows || []).filter((a) => coveredCells.has(`${a.r},${a.c}`));
    const legalAnchors = getLegalScrapAnchors(level, scrap);
    let count = 0;
    for (const [r, c] of legalAnchors) {
      const cells = new Set(scrap.shape.map(([dr, dc]) => `${r + dr},${c + dc}`));
      let hitsTarget = false;
      for (const tk of targetSet) {
        if (cells.has(tk)) {
          hitsTarget = true;
          break;
        }
      }
      if (hitsTarget) continue;
      let coversAll = true;
      for (const a of winArrows) {
        if (!cells.has(`${a.r},${a.c}`)) {
          coversAll = false;
          break;
        }
      }
      if (coversAll) count++;
    }
    dofs.push({ scrapId: scrap.id, winArrowCount: winArrows.length, dof: count });
  }
  return {
    dofs,
    minDof: dofs.length ? Math.min(...dofs.map((d) => d.dof)) : 0,
  };
}

/**
 * Anti-1-Cell-Extender Audit:
 * Reject if removing either scrap still runs >= 75% of the trace & hits all
 * non-overlap runtime events, OR stops an arrow just 1 cell short of its target,
 * OR if either scrap's exclusive cells are never used until the final tick.
 */
function checkAntiExtender(level, sol) {
  const scraps = level.scraps || [];
  if (scraps.length !== 2) return { ok: true, details: [] };
  const solAnchors = sol.blinkPlacements[0];
  const baseEvents = (sol.events || []).filter(
    (e) => e !== 'OVERLAP_REQUIRED' && e !== 'MULTI_BLINK_REQUIRED'
  );
  const details = [];

  for (let i = 0; i < 2; i++) {
    const other = 1 - i;
    const onlyOther = [null, null];
    onlyOther[other] = solAnchors[other];
    const subSim = simulateBlink(level, level.arrows, onlyOther, { recordFrames: false });

    const hitsAllCoreEvents = baseEvents.every((ev) => subSim.events.includes(ev));
    if (subSim.status === 'SETTLED' && subSim.ticks >= Math.ceil(sol.ticks * 0.75) && hitsAllCoreEvents) {
      return { ok: false, reason: `${scraps[i].id} is a late extender (${subSim.ticks}/${sol.ticks} ticks without it)` };
    }

    // Reject if removing scrap i still settles with N-1 targets filled and the missing target is 1 step away from a final arrow
    if (
      subSim.status === 'SETTLED' &&
      subSim.filledTargets === level.targets.length - 1 &&
      subSim.ticks >= Math.ceil(sol.ticks * 0.65)
    ) {
      const filledSet = new Set();
      for (const [tr, tc] of level.targets) {
        if (subSim.finalArrows.some((a) => a.r === tr && a.c === tc)) {
          filledSet.add(`${tr},${tc}`);
        }
      }
      const missingTarget = level.targets.find(([tr, tc]) => !filledSet.has(`${tr},${tc}`));
      if (missingTarget) {
        const minDist = Math.min(
          ...subSim.finalArrows.map(
            (a) => Math.abs(a.r - missingTarget[0]) + Math.abs(a.c - missingTarget[1])
          )
        );
        if (minDist <= 1 && hitsAllCoreEvents) {
          return { ok: false, reason: `${scraps[i].id} only extends final arrow by 1 cell` };
        }
      }
    }

    // Check first tick when an exclusive cell of scrap i wakes/keeps awake an arrow
    const [rI, cI] = solAnchors[i];
    const [rO, cO] = solAnchors[other];
    const cellsO = new Set(scraps[other].shape.map(([dr, dc]) => `${rO + dr},${cO + dc}`));
    const exclusiveI = new Set(
      scraps[i].shape
        .map(([dr, dc]) => `${rI + dr},${cI + dc}`)
        .filter((k) => !cellsO.has(k))
    );
    let firstUseTick = Infinity;
    for (const f of sol.frames || []) {
      for (const act of f.actions) {
        if (act.action !== 'FROZEN' && exclusiveI.has(`${act.from[0]},${act.from[1]}`)) {
          firstUseTick = Math.min(firstUseTick, f.tick);
        }
      }
    }
    if (firstUseTick >= sol.ticks) {
      return { ok: false, reason: `${scraps[i].id} exclusive cells unused until final tick (${firstUseTick}/${sol.ticks})` };
    }
    details.push({ id: scraps[i].id, subTicks: subSim.ticks, firstUseTick });
  }
  return { ok: true, details };
}

/**
 * Zero-Gratuitous-Wanderers Audit:
 * Every arrow must be either:
 *   (a) ending on a target, OR
 *   (b) a pure lit motionless statue bounced off in a causally-relevant STATUE_BOUNCE, OR
 *   (c) an early-freeze statue bounced off in a causally-relevant EARLY_FREEZE_STATUE.
 * Eliminates T1-T2 clash-padding arrows that wander off to blank squares doing nothing.
 */
function checkZeroGratuitousWanderers(level, sol, traceInfo) {
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const statueIds = new Set();
  for (const ev of sol.eventLog || []) {
    if (
      (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') &&
      traceInfo.relevantArrows.has(ev.arrows[0])
    ) {
      statueIds.add(ev.arrows[1]);
    }
  }
  for (const st of traceInfo.stats.values()) {
    const onTarget = targetSet.has(`${st.end[0]},${st.end[1]}`);
    const isStatue = statueIds.has(st.id);
    if (!onTarget && !isStatue) {
      return false;
    }
  }
  return true;
}

/**
 * Check that if P3 is present in the level, its lit keyhole is ACTUALLY used
 * (either an arrow stops/freezes in it, or stays frozen as a statue inside it,
 * or bounces off a statue inside it) — no unused P3 keyhole baggage.
 */
function checkP3KeyholeUsedIfPresent(level, sol, traceInfo) {
  const p3Idx = (level.scraps || []).findIndex((s) => s.id.startsWith('P3'));
  if (p3Idx === -1) return true;
  if (!traceInfo.keyholeCell || !traceInfo.keyholeLit) return false;
  const [kr, kc] = traceInfo.keyholeCell;
  for (const st of traceInfo.stats.values()) {
    if (st.end[0] === kr && st.end[1] === kc) return true;
  }
  return traceInfo.ccwKeyholeBounce || traceInfo.keyholeBounceCount > 0;
}

/**
 * Check board spatial balance on 6x6 (avoid 2x2 cramped corner with 3 dead rows/cols).
 */
function checkBoardBalance(level) {
  const pts = [
    ...(level.arrows || []).map((a) => [a.r, a.c]),
    ...(level.targets || []),
    ...(level.walls || []),
  ];
  let minR = Infinity, maxR = -Infinity, minC = Infinity, maxC = -Infinity;
  for (const [r, c] of pts) {
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  const spanR = maxR - minR + 1;
  const spanC = maxC - minC + 1;
  return Math.min(spanR, spanC) >= 3 && Math.max(spanR, spanC) >= 4;
}

// ---------------------------------------------------------------------------
// Shared Helpers
// ---------------------------------------------------------------------------
function getValidMovedFinals(arrows, finalArrows, wallSet) {
  const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
  const movedFinals = [];
  for (let i = 0; i < finalArrows.length; i++) {
    const fa = finalArrows[i];
    const k = `${fa.r},${fa.c}`;
    if (startSet.has(k)) continue;
    if (wallSet.has(k)) continue;
    movedFinals.push({ idx: i, id: fa.id, r: fa.r, c: fa.c, turn: fa.turn });
  }
  return movedFinals;
}

function sampleAnchorPair(rng, rows, cols, scraps, preferOverlap = true) {
  const a0List = getLegalScrapAnchors({ rows, cols }, scraps[0]);
  const a1List = getLegalScrapAnchors({ rows, cols }, scraps[1]);
  if (a0List.length === 0 || a1List.length === 0) return null;

  for (let tries = 0; tries < 20; tries++) {
    const p0 = pick(rng, a0List);
    const p1 = pick(rng, a1List);
    const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, scraps, [p0, p1]);
    if (!preferOverlap || hasScrapOverlap) {
      return { anchors: [p0, p1], grid, hasScrapOverlap };
    }
  }
  const p0 = pick(rng, a0List);
  const p1 = pick(rng, a1List);
  const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, scraps, [p0, p1]);
  return { anchors: [p0, p1], grid, hasScrapOverlap };
}

function getGridCellLists(rows, cols, grid) {
  const dark = [];
  const lit = [];
  const litAdjDark = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].hasOpaque) {
        dark.push([r, c]);
      } else {
        lit.push([r, c]);
        const adj =
          (r > 0 && grid[r - 1][c].hasOpaque) ||
          (r + 1 < rows && grid[r + 1][c].hasOpaque) ||
          (c > 0 && grid[r][c - 1].hasOpaque) ||
          (c + 1 < cols && grid[r][c + 1].hasOpaque);
        if (adj) litAdjDark.push([r, c]);
      }
    }
  }
  return { dark, lit, litAdjDark };
}

/**
 * Check if all dark cells in grid form a single 4-connected component (for clean Switcheroo boards).
 */
function isDarkConnected(rows, cols, grid) {
  let first = null;
  let total = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].hasOpaque) {
        total++;
        if (!first) first = [r, c];
      }
    }
  }
  if (total === 0) return false;
  const seen = new Set([`${first[0]},${first[1]}`]);
  const q = [first];
  let head = 0;
  while (head < q.length) {
    const [r, c] = q[head++];
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const k = `${nr},${nc}`;
      if (!seen.has(k) && grid[nr][nc].hasOpaque) {
        seen.add(k);
        q.push([nr, nc]);
      }
    }
  }
  return seen.size === total;
}

/**
 * Fast forward check: verify CW-only version of arrows fails on the target set under anchors.
 */
function quickCheckCWBreaks(proto, arrows, anchors, targets) {
  const cwArrows = arrows.map((a) => ({ ...a, turn: 'CW' }));
  const simCW = simulateBlink({ ...proto, targets }, cwArrows, anchors, { recordFrames: false });
  return !simCW.won;
}

// ---------------------------------------------------------------------------
// SLOT 1: ch3-00-left-hook (5x5, lesson, standard, 1 CCW arrow, 1 wall, 1 scrap, 1 target)
// ---------------------------------------------------------------------------
function mineSlot1LeftHook() {
  const candidates = [];
  const scrapOptions = ['L3_BR', 'L3_TR', 'L3', 'L3_TL', 'S2', 'H2', 'V2', 'H3', 'V3'];
  const rows = 5;
  const cols = 5;

  for (const sKey of scrapOptions) {
    const scrap = makeScrap(sKey, sKey);
    const anchors = getLegalScrapAnchors({ rows, cols }, scrap);

    for (const anchor of anchors) {
      const { grid } = computeVisibilityGrid(rows, cols, [scrap], [anchor]);
      const darkCells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (grid[r][c].hasOpaque) darkCells.push([r, c]);
        }
      }

      for (const [ar, ac] of darkCells) {
        for (const dir of DIRS) {
          const [dr, dc] = DIR_VECTORS[dir];
          for (let step = 1; step <= 3; step++) {
            const wr = ar + dr * step;
            const wc = ac + dc * step;
            if (wr < 0 || wr >= rows || wc < 0 || wc >= cols) break;
            if (wr === ar && wc === ac) continue;

            const proto = {
              rows,
              cols,
              walls: [[wr, wc]],
              targets: [],
              arrows: [{ id: 'A', r: ar, c: ac, dir, turn: 'CCW', color: 'black' }],
              scraps: [scrap],
            };
            const sim = simulateBlink(proto, proto.arrows, [anchor]);
            if (sim.status !== 'SETTLED' || sim.ticks < 3 || sim.ticks > 5) continue;
            if (!sim.events.includes('WALL_BOUNCE')) continue;
            const fa = sim.finalArrows[0];
            if ((fa.r === ar && fa.c === ac) || (fa.r === wr && fa.c === wc)) continue;

            const level = {
              id: 'ch3-00-left-hook',
              chapter: 3,
              title: 'Left Hook',
              role: 'lesson',
              mode: 'standard',
              rows,
              cols,
              blinks: 1,
              walls: [[wr, wc]],
              targets: [[fa.r, fa.c]],
              arrows: [{ id: 'A', r: ar, c: ac, dir, turn: 'CCW', color: 'black' }],
              scraps: [scrap],
              intent: '',
              expectedTrap: '',
              requiredEvents: ['WALL_BOUNCE'],
            };

            const quick = runSearch(level, { stopOnFirst: false });
            if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;

            const rec = fullAuditCandidate(level, {
              minNearMiss: 0,
              minDepth: 1,
              requireStrictCCW: true,
              requireNoChainBlock: true,
              requireAllWallsRelevantHit: true,
              requireAllArrowsRelevant: true,
            });
            if (!rec) continue;

            const centerDist =
              Math.abs(ar - 2) + Math.abs(ac - 2) +
              Math.abs(fa.r - 2) + Math.abs(fa.c - 2) +
              Math.abs(wr - 2) + Math.abs(wc - 2);
            const wallLitBonus = !grid[wr][wc].hasOpaque ? 2 : 0;
            const nmBonus = Math.min(rec.audit.nearMissCount, 4);
            const score = 20 - centerDist + wallLitBonus + nmBonus + (rec.audit.minTicks === 4 ? 3 : 0);
            candidates.push({ ...rec, sKey, dir, score });
          }
        }
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const picked = [];
  const pickBest = (pred) => {
    const found = candidates.find(pred);
    if (found) picked.push(found);
  };

  // A: L3_BR mirror of ch1-00-first-brake (R -> wall -> CCW U)
  pickBest((c) => c.sKey === 'L3_BR' && c.dir === 'R' && c.audit.minTicks === 4);
  if (picked.length === 0) pickBest((c) => c.sKey.startsWith('L3'));
  // B: S2 axis-neutral 2x2 square (different heading)
  pickBest((c) => c.sKey === 'S2' && (!picked[0] || c.dir !== picked[0].dir));
  // C: H2 or V2 minimal domino (3rd heading)
  pickBest((c) => (c.sKey === 'H2' || c.sKey === 'V2') && !picked.some((p) => p.dir === c.dir));

  return picked;
}

// ---------------------------------------------------------------------------
// SLOT 2: ch3-02-counterturn (5x6, exercise, standard)
// Opposite handedness (CW+CCW) + EARLY_FREEZE_STATUE + STATUE_BOUNCE (+ WALL_BOUNCE or OVERLAP_REQUIRED)
// Excess arrows (3-4 arrows for 2 targets), visualFitRisk === false, nm >= 10, no chain-block!
// ---------------------------------------------------------------------------
function mineSlot2Counterturn(seed = 30202) {
  const rng = makeRng(seed);
  const rows = 5;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['S2', 'L3_BR'],
    ['S2', 'L3_TR'],
    ['S2', 'L3'],
    ['S2', 'L3_TL'],
    ['S2', 'S2'],
    ['Plus', 'H2'],
    ['Plus', 'V2'],
    ['P3', 'S2'],
  ];

  const found = [];
  const maxIter = 80000;

  for (let iter = 0; iter < maxIter && found.length < 30; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, rng() < 0.75);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4) continue;

    const wallCount = pick(rng, [0, 1, 1, 2]);
    const walls = [];
    const occupied = new Set();
    const wallPool = litAdjDark.length > 0 ? litAdjDark : dark;
    for (let w = 0; w < wallCount; w++) {
      const cell = pick(rng, wallPool);
      const k = `${cell[0]},${cell[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cell);
      }
    }

    const numArrows = rng() < 0.5 ? 3 : 4;
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];
    const turns =
      numArrows === 3
        ? pick(rng, [
            ['CCW', 'CW', 'CCW'],
            ['CCW', 'CW', 'CW'],
          ])
        : pick(rng, [
            ['CCW', 'CW', 'CCW', 'CW'],
            ['CCW', 'CW', 'CCW', 'CCW'],
            ['CCW', 'CW', 'CW', 'CW'],
          ]);

    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const useDark = i < 2 ? true : rng() < 0.6;
      const pool = useDark ? dark : litAdjDark.length > 0 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[i],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: turns[i],
        color: 'black',
      });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 10) continue;
    if (!sim.events.includes('EARLY_FREEZE_STATUE') || !sim.events.includes('STATUE_BOUNCE')) continue;

    // Fast frames pre-check: require BOTH CW and CCW turned & NO chain-block!
    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    const turnedIds = new Set();
    for (const f of simF.frames) {
      for (const act of f.actions) {
        if (act.action === 'TURN') turnedIds.add(act.id);
      }
    }
    const cwT = arrows.some((a) => a.turn === 'CW' && turnedIds.has(a.id));
    const ccwT = arrows.some((a) => a.turn === 'CCW' && turnedIds.has(a.id));
    if (!cwT || !ccwT) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
        if (!relevantEvents.has('EARLY_FREEZE_STATUE') || !relevantEvents.has('STATUE_BOUNCE')) {
          continue;
        }
        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        const reqEvents = Array.from(relevantEvents);
        const level = {
          id: 'ch3-02-counterturn',
          chapter: 3,
          title: 'Counterturn',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: reqEvents,
        };

        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 10) continue;

        // Check overlap ablation quickly before fullAudit
        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) {
          level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
        }
        if (
          !level.requiredEvents.includes('WALL_BOUNCE') &&
          !level.requiredEvents.includes('OVERLAP_REQUIRED')
        ) {
          continue;
        }

        const rec = fullAuditCandidate(level, {
          minNearMiss: 10,
          minDepth: 3,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          requireBothHandednessTurn: true,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
        });
        if (!rec) continue;

        const isAxisNeutral = AXIS_NEUTRAL.has(k1) && AXIS_NEUTRAL.has(k2);
        const hasClash = rec.audit.eventsHit.some((e) => e.startsWith('CLASH_'));
        const hasWall = rec.audit.eventsHit.includes('WALL_BOUNCE');
        const mechTag = hasWall && !hasClash ? 'pureWallCounter' : !hasWall && !hasClash ? 'pureOverlapCounter' : 'clashCounter';

        const score =
          (isAxisNeutral ? 16 : 6) +
          (rec.util.allArrowsRelevant ? 14 : 0) +
          (!hasClash ? 8 : 4) +
          (hasWall ? 6 : 0) +
          rec.audit.couplingDepth * 5 +
          Math.min(rec.audit.nearMissCount, 50) * 0.5;

        found.push({ ...rec, scrapCombo: `${k1}+${k2}`, mechTag, score });
        break;
      }
      if (found.length >= 30) break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  // Dedicated pass for a PURE clash-free Counterturn (WALL_BOUNCE + EARLY_FREEZE_STATUE + STATUE_BOUNCE + OVERLAP_REQUIRED)
  const pureFound = [];
  const pureRng = makeRng(seed + 777);
  for (let iter = 0; iter < 60000 && pureFound.length < 10; iter++) {
    const [k1, k2] = pick(pureRng, [
      ['Plus', 'S2'],
      ['S2', 'L3_BR'],
      ['S2', 'L3_TR'],
      ['S2', 'L3'],
      ['S2', 'L3_TL'],
      ['P3', 'S2'],
      ['S2', 'S2'],
    ]);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(pureRng, rows, cols, scraps, true);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4 || litAdjDark.length < 1) continue;

    const wallCount = pick(pureRng, [1, 2]);
    const walls = [];
    const occupied = new Set();
    for (let w = 0; w < wallCount; w++) {
      const cell = pick(pureRng, litAdjDark);
      const k = `${cell[0]},${cell[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cell);
      }
    }
    if (walls.length === 0) continue;

    const numArrows = pick(pureRng, [3, 4]);
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];
    const turns =
      numArrows === 3
        ? pick(pureRng, [
            ['CCW', 'CW', 'CCW'],
            ['CCW', 'CW', 'CW'],
          ])
        : ['CCW', 'CW', 'CCW', 'CW'];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const pool = i < 2 ? dark : pureRng() < 0.6 ? dark : litAdjDark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(pureRng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({ id: ids[i], r: cell[0], c: cell[1], dir: pick(pureRng, DIRS), turn: turns[i], color: 'black' });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 10) continue;
    if (
      !sim.events.includes('EARLY_FREEZE_STATUE') ||
      !sim.events.includes('STATUE_BOUNCE') ||
      !sim.events.includes('WALL_BOUNCE')
    ) {
      continue;
    }
    if (sim.events.some((e) => e.startsWith('CLASH_'))) continue;

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;
    const turnedIds = new Set();
    for (const f of simF.frames) {
      for (const act of f.actions) if (act.action === 'TURN') turnedIds.add(act.id);
    }
    if (!arrows.some((a) => a.turn === 'CW' && turnedIds.has(a.id))) continue;
    if (!arrows.some((a) => a.turn === 'CCW' && turnedIds.has(a.id))) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
        if (
          !relevantEvents.has('EARLY_FREEZE_STATUE') ||
          !relevantEvents.has('STATUE_BOUNCE') ||
          !relevantEvents.has('WALL_BOUNCE')
        ) {
          continue;
        }
        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        const level = {
          id: 'ch3-02-counterturn',
          chapter: 3,
          title: 'Counterturn',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: Array.from(relevantEvents),
        };
        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 10) continue;

        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];

        const rec = fullAuditCandidate(level, {
          minNearMiss: 10,
          minDepth: 3,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          requireBothHandednessTurn: true,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
        });
        if (!rec) continue;
        const isAxisNeutral = AXIS_NEUTRAL.has(k1) && AXIS_NEUTRAL.has(k2);
        const score =
          32 +
          (isAxisNeutral ? 14 : 6) +
          (rec.util.allArrowsRelevant ? 14 : 0) +
          rec.audit.couplingDepth * 5 +
          Math.min(rec.audit.nearMissCount, 50) * 0.5;
        pureFound.push({ ...rec, scrapCombo: `${k1}+${k2}`, mechTag: 'pureWallCounter', score });
        break;
      }
      if (pureFound.length >= 10) break;
    }
  }
  pureFound.sort((a, b) => b.score - a.score);

  const combined = [...pureFound, ...found];
  combined.sort((a, b) => b.score - a.score);
  return selectDiverse(combined, 3, (c) => `${c.mechTag}|${c.scrapCombo}`);
}

// ---------------------------------------------------------------------------
// SLOT 3: ch3-stagger (5x6, exercise, standard)
// CW + CCW CLASH_HEAD_ON + CLASH_PARALLEL -> brake at DIFFERENT distances!
// Excess arrows (3-4 arrows for 2 targets), visualFitRisk === false, nm >= 8, no chain-block!
// ---------------------------------------------------------------------------
function mineSlot3Stagger(seed = 30302) {
  const rng = makeRng(seed);
  const rows = 5;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['P3', 'S2'],
    ['S2', 'L3_BR'],
    ['S2', 'L3_TR'],
    ['S2', 'L3'],
    ['S2', 'L3_TL'],
    ['S2', 'S2'],
    ['Plus', 'H2'],
    ['Plus', 'V2'],
  ];

  const found = [];
  const maxIter = 100000;

  for (let iter = 0; iter < maxIter && found.length < 36; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, rng() < 0.75);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4) continue;

    const darkSet = new Set(dark.map(([r, c]) => `${r},${c}`));
    const clashPairs = [];
    for (const [r, c] of dark) {
      for (const dist of [1, 3]) {
        if (c + dist < cols && darkSet.has(`${r},${c + dist}`)) {
          if (dist === 1 || (darkSet.has(`${r},${c + 1}`) && darkSet.has(`${r},${c + 2}`))) {
            clashPairs.push({ r1: r, c1: c, d1: 'R', r2: r, c2: c + dist, d2: 'L', axis: 'H' });
          }
        }
        if (r + dist < rows && darkSet.has(`${r + dist},${c}`)) {
          if (dist === 1 || (darkSet.has(`${r + 1},${c}`) && darkSet.has(`${r + 2},${c}`))) {
            clashPairs.push({ r1: r, c1: c, d1: 'D', r2: r + dist, c2: c, d2: 'U', axis: 'V' });
          }
        }
      }
    }
    if (clashPairs.length === 0) continue;

    const cp = pick(rng, clashPairs);
    const flipHand = rng() < 0.5;
    const occupied = new Set([`${cp.r1},${cp.c1}`, `${cp.r2},${cp.c2}`]);

    const arrows = [
      { id: 'A', r: cp.r1, c: cp.c1, dir: cp.d1, turn: flipHand ? 'CCW' : 'CW', color: 'black' },
      { id: 'B', r: cp.r2, c: cp.c2, dir: cp.d2, turn: flipHand ? 'CW' : 'CCW', color: 'black' },
    ];

    const extraArrows = rng() < 0.55 ? 1 : 2;
    const ids = ['C', 'D'];
    let ok = true;
    for (let e = 0; e < extraArrows; e++) {
      const pool = rng() < 0.5 && litAdjDark.length > 0 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[e],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: rng() < 0.5 ? 'CW' : 'CCW',
        color: 'black',
      });
    }
    if (!ok) continue;

    const walls = [];
    if (rng() < 0.4 && litAdjDark.length > 0) {
      const cand = pick(rng, litAdjDark);
      const k = `${cand[0]},${cand[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cand);
      }
    }

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 10) continue;
    if (!sim.events.includes('CLASH_HEAD_ON') || !sim.events.includes('CLASH_PARALLEL')) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const faA = sim.finalArrows[0];
    const faB = sim.finalArrows[1];
    if (startSet.has(`${faA.r},${faA.c}`) || startSet.has(`${faB.r},${faB.c}`)) continue;

    const clashEv = sim.eventLog.find((e) => e.event === 'CLASH_PARALLEL');
    if (!clashEv) continue;
    const [cr, cc] = clashEv.cell;
    const dA = Math.abs(faA.r - cr) + Math.abs(faA.c - cc);
    const dB = Math.abs(faB.r - cr) + Math.abs(faB.c - cc);
    if (Math.abs(dA - dB) < 1 && faA.dir === faB.dir) continue;

    const targets = [
      [faA.r, faA.c],
      [faB.r, faB.c],
    ];

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;
    if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

    const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
    if (!relevantEvents.has('CLASH_HEAD_ON') || !relevantEvents.has('CLASH_PARALLEL')) continue;

    const level = {
      id: 'ch3-stagger',
      chapter: 3,
      title: 'Stagger',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: Array.from(relevantEvents),
    };

    const quick = runSearch(level, { computeMetrics: true });
    if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
    if (quick.nearMissCount < 8) continue;

    const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
    if (noOv.rawSolutions === 0) {
      level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
    }

    const rec = fullAuditCandidate(level, {
      minNearMiss: 8,
      minDepth: 2,
      requireStrictCCW: true,
      requireNoChainBlock: true,
      requireCausalRequiredEvents: true,
      requireBothHandednessTurn: true,
      requireStagger: true,
      requireAntiVisualFit: true,
      requireAllWallsNecessary: true,
      requireAllWallsRelevantHit: true,
      requireAllArrowsNecessary: true,
    });
    if (!rec) continue;

    const isAxisNeutral = AXIS_NEUTRAL.has(k1) && AXIS_NEUTRAL.has(k2);
    const score =
      (isAxisNeutral ? 16 : 6) +
      (rec.util.allArrowsRelevant ? 14 : 0) +
      Math.min(rec.traceInfo.parallelStaggerGap, 3) * 4 +
      rec.audit.couplingDepth * 5 +
      Math.min(rec.audit.nearMissCount, 50) * 0.5;

    const mechTag = rec.audit.eventsHit.includes('EARLY_FREEZE_STATUE')
      ? 'earlyStatueStagger'
      : rec.audit.eventsHit.includes('STATUE_BOUNCE')
        ? 'statueStagger'
        : rec.audit.eventsHit.includes('WALL_BOUNCE')
          ? 'wallStagger'
          : 'pureEdgeStagger';
    found.push({ ...rec, scrapCombo: `${k1}+${k2}`, axis: cp.axis, mechTag, score });
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.mechTag}|${c.scrapCombo}`);
}

// ---------------------------------------------------------------------------
// SLOT 4: ch3-revolving (5x6, exercise, standard)
// P3 + 1 second scrap (S2/H2/V2/L3*), CCW orbiting/bouncing off keyhole statue!
// STATUE_BOUNCE + (OVERLAP_REQUIRED or EARLY_FREEZE_STATUE), visualFitRisk === false, nm >= 8
// ---------------------------------------------------------------------------
function mineSlot4Revolving(seed = 30402) {
  const rng = makeRng(seed);
  const rows = 5;
  const cols = 6;
  const secondScraps = ['S2', 'S2', 'L3', 'L3_BR', 'L3_TR', 'L3_TL', 'H2', 'V2'];
  const p3Scrap = makeScrap('P3', 'P3');
  const p3Anchors = getLegalScrapAnchors({ rows, cols }, p3Scrap);

  const found = [];
  const maxIter = 120000;

  for (let iter = 0; iter < maxIter && found.length < 36; iter++) {
    const k2 = pick(rng, secondScraps);
    const scraps = [makeScrap('P3', 'P3'), makeScrap(k2, k2)];
    const a0 = pick(rng, p3Anchors);
    const kr = a0[0] + 1;
    const kc = a0[1] + 1;

    const a1List = getLegalScrapAnchors({ rows, cols }, scraps[1]).filter(([r1, c1]) =>
      !scraps[1].shape.some(([dr, dc]) => r1 + dr === kr && c1 + dc === kc)
    );
    if (a1List.length === 0) continue;
    const a1 = pick(rng, a1List);
    const anchors = [a0, a1];
    const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
    if (grid[kr][kc].hasOpaque) continue;

    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    const occupied = new Set();
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];

    const earlyFreezeMode = rng() < 0.5;
    if (!earlyFreezeMode) {
      occupied.add(`${kr},${kc}`);
      arrows.push({
        id: 'A',
        r: kr,
        c: kc,
        dir: pick(rng, DIRS),
        turn: rng() < 0.5 ? 'CCW' : 'CW',
        color: 'black',
      });
    } else {
      const dirsToHole = [
        { r: kr - 1, c: kc, dir: 'D' },
        { r: kr + 1, c: kc, dir: 'U' },
        { r: kr, c: kc - 1, dir: 'R' },
        { r: kr, c: kc + 1, dir: 'L' },
      ];
      const ef = pick(rng, dirsToHole);
      occupied.add(`${ef.r},${ef.c}`);
      arrows.push({
        id: 'A',
        r: ef.r,
        c: ef.c,
        dir: ef.dir,
        turn: rng() < 0.5 ? 'CCW' : 'CW',
        color: 'black',
      });
    }

    const holeApproaches = [
      { r: kr, c: kc - 1, dir: 'R' },
      { r: kr, c: kc + 1, dir: 'L' },
      { r: kr - 1, c: kc, dir: 'D' },
      { r: kr + 1, c: kc, dir: 'U' },
      { r: kr, c: kc - 2, dir: 'R' },
      { r: kr, c: kc + 2, dir: 'L' },
      { r: kr - 2, c: kc, dir: 'D' },
      { r: kr + 2, c: kc, dir: 'U' },
    ].filter(
      (p) =>
        p.r >= 0 &&
        p.r < rows &&
        p.c >= 0 &&
        p.c < cols &&
        grid[p.r][p.c].hasOpaque &&
        !occupied.has(`${p.r},${p.c}`)
    );
    if (holeApproaches.length === 0) continue;
    const bApp = pick(rng, holeApproaches);
    occupied.add(`${bApp.r},${bApp.c}`);
    arrows.push({
      id: 'B',
      r: bApp.r,
      c: bApp.c,
      dir: bApp.dir,
      turn: 'CCW',
      color: 'black',
    });

    const totalArrows = rng() < 0.5 ? 3 : 4;
    let ok = true;
    while (arrows.length < totalArrows) {
      // Sometimes add a second approach to the keyhole for true dual-orbit!
      const pool = rng() < 0.7 ? dark : litAdjDark.length > 0 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k) && !(cand[0] === kr && cand[1] === kc)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[arrows.length],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: rng() < 0.7 ? 'CCW' : 'CW',
        color: 'black',
      });
    }
    if (!ok) continue;

    const walls = [];
    if (rng() < 0.25 && litAdjDark.length > 0) {
      const cand = pick(rng, litAdjDark);
      const k = `${cand[0]},${cand[1]}`;
      if (!occupied.has(k) && !(cand[0] === kr && cand[1] === kc)) {
        occupied.add(k);
        walls.push(cand);
      }
    }

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 10) continue;
    if (!sim.events.includes('STATUE_BOUNCE')) continue;

    const hitKeyholeByCCW = sim.eventLog.some((ev) => {
      if (ev.event !== 'STATUE_BOUNCE') return false;
      if (ev.cell[0] !== kr || ev.cell[1] !== kc) return false;
      const bouncer = arrows.find((a) => a.id === ev.arrows[0]);
      return bouncer && bouncer.turn === 'CCW';
    });
    if (!hitKeyholeByCCW) continue;

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        if (movedFinals[i].turn !== 'CCW' && movedFinals[j].turn !== 'CCW') continue;
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
        if (!relevantEvents.has('STATUE_BOUNCE')) continue;
        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        const level = {
          id: 'ch3-revolving',
          chapter: 3,
          title: 'Revolving',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: Array.from(relevantEvents),
        };

        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 8) continue;

        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) {
          level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
        }
        if (
          !level.requiredEvents.includes('OVERLAP_REQUIRED') &&
          !level.requiredEvents.includes('EARLY_FREEZE_STATUE')
        ) {
          continue;
        }

        const rec = fullAuditCandidate(level, {
          minNearMiss: 8,
          minDepth: 2,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          requireKeyholeBounce: true,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
        });
        if (!rec) continue;

        const score =
          (k2 === 'S2' ? 16 : 8) +
          (rec.util.allArrowsRelevant ? 14 : 0) +
          (rec.traceInfo.keyholeBounceCount >= 2 ? 12 : 0) +
          (rec.traceInfo.maxCCWTurnsSingle >= 2 ? 8 : 0) +
          rec.audit.couplingDepth * 5 +
          Math.min(rec.audit.nearMissCount, 50) * 0.5;

        const modeTag = rec.traceInfo.keyholeEarlyFreeze
          ? 'earlyKeyhole'
          : rec.traceInfo.keyholeBounceCount >= 2
            ? 'dualOrbitKeyhole'
            : 'statueKeyhole';
        const family = k2 === 'S2' ? 'P3+S2' : k2.startsWith('L3') ? 'P3+L3' : 'P3+domino';
        found.push({ ...rec, scrapCombo: `P3+${k2}`, family, modeTag, score });
        break;
      }
      if (found.length >= 36) break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.family}|${c.modeTag}`);
}

// ---------------------------------------------------------------------------
// SLOT 5: ch3-hairpin (6x6, exercise, standard)
// Single CCW arrow executes >= 2 turns (wall+statue, wall+wall, or clash+statue)
// Excess arrows + axis-neutral scraps (Plus, S2, P3), depth >= 2, nm >= 8, no chain-block!
// ---------------------------------------------------------------------------
function mineSlot5Hairpin(seed = 30502) {
  const rng = makeRng(seed);
  const rows = 6;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['P3', 'S2'],
    ['Plus', 'P3'],
    ['S2', 'S2'],
  ];

  const found = [];
  const maxIter = 120000;

  for (let iter = 0; iter < maxIter && found.length < 36; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, rng() < 0.75);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 5) continue;

    const occupied = new Set();
    const walls = [];
    const wallCount = pick(rng, [0, 1, 1, 2]);
    const wallPool = litAdjDark.length > 0 ? litAdjDark : dark;
    for (let w = 0; w < wallCount; w++) {
      const cell = pick(rng, wallPool);
      const k = `${cell[0]},${cell[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cell);
      }
    }

    const numArrows = rng() < 0.45 ? 3 : 4;
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const useDark = i === 0 ? true : i === 1 ? rng() < 0.8 : rng() < 0.55;
      const pool = useDark ? dark : litAdjDark.length > 0 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[i],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: i === 0 ? 'CCW' : rng() < 0.5 ? 'CCW' : 'CW',
        color: 'black',
      });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 14) continue;
    if (detectChainBlock(sim.frames, sim.eventLog)) continue;

    const ccwTurns = new Map();
    for (const a of arrows) {
      if (a.turn === 'CCW') ccwTurns.set(a.id, 0);
    }
    for (const f of sim.frames) {
      for (const act of f.actions) {
        if (act.action === 'TURN' && ccwTurns.has(act.id)) {
          ccwTurns.set(act.id, ccwTurns.get(act.id) + 1);
        }
      }
    }
    const hairpinIds = new Set();
    for (const [id, cnt] of ccwTurns) {
      if (cnt >= 2) hairpinIds.add(id);
    }
    if (hairpinIds.size === 0) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;
    if (!movedFinals.some((mf) => hairpinIds.has(mf.id))) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        if (!hairpinIds.has(movedFinals[i].id) && !hairpinIds.has(movedFinals[j].id)) continue;
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, sim.eventLog);
        if (relevantEvents.size === 0) continue;
        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        const level = {
          id: 'ch3-hairpin',
          chapter: 3,
          title: 'Hairpin',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: Array.from(relevantEvents),
        };

        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 8) continue;

        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) {
          level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
        }
        if (level.requiredEvents.length < 2) continue;

        const rec = fullAuditCandidate(level, {
          minNearMiss: 8,
          minDepth: 2,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          minCCWTurnsSingle: 2,
          requireHairpinOnTarget: true,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
        });
        if (!rec) continue;

        const evs = rec.audit.eventsHit;
        const mechTag = evs.some((e) => e.startsWith('CLASH_'))
          ? 'clashHairpin'
          : evs.includes('WALL_BOUNCE') && evs.includes('STATUE_BOUNCE')
            ? 'wallStatueHairpin'
            : evs.includes('STATUE_BOUNCE')
              ? 'statueHairpin'
              : 'wallHairpin';

        const score =
          (rec.util.allArrowsRelevant ? 16 : 0) +
          rec.traceInfo.maxCCWTurnsSingle * 6 +
          rec.audit.couplingDepth * 5 +
          Math.min(rec.audit.nearMissCount, 50) * 0.5;

        found.push({ ...rec, scrapCombo: `${k1}+${k2}`, mechTag, score });
        break;
      }
      if (found.length >= 36) break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.mechTag}|${c.scrapCombo}`);
}

// ---------------------------------------------------------------------------
// SLOT 6: ch3-mirrored (5x6, exercise, switcheroo)
// Connected pinned shadows (zero floating corner scraps!), 2-3 tray arrows (CW/CCW or paired CCW)
// Combines Switcheroo placement with CCW turning + EARLY_FREEZE_STATUE / STATUE_BOUNCE / CLASH_PARALLEL
// High nearMissCount >= 15, ratio <= 2%, raw=1, eff=1, no chain-block!
// ---------------------------------------------------------------------------
function mineSlot6Mirrored(seed = 30602) {
  const rng = makeRng(seed);
  const rows = 5;
  const cols = 6;

  // Compact connected pinned scrap palettes (1-3 scraps)
  const layouts = [
    ['P3'],
    ['P3', 'H2'],
    ['P3', 'V2'],
    ['Plus', 'H2'],
    ['Plus', 'V2'],
    ['L3_TR', 'S2'],
    ['L3_BR', 'L3_TL'],
    ['T4', 'H2'],
    ['T4_D', 'V2'],
    ['S2', 'H3'],
    ['H3', 'V2', 'H2'],
    ['L3', 'V3'],
  ];

  // Tray arrow rosters: 2-arrow paired CCW, 2-arrow CW+CCW, and 3-arrow role ambiguity (2 identical + 1)!
  const rosters = [
    // 0: Paired identical CCW arrows (pure role/parity ambiguity!)
    () => {
      const d = pick(rng, DIRS);
      return [
        { id: 'A1', dir: d, turn: 'CCW', color: 'black' },
        { id: 'A2', dir: d, turn: 'CCW', color: 'black' },
      ];
    },
    // 1: Opposite/perpendicular CCW arrows
    () => {
      const d1 = pick(rng, DIRS);
      const d2 = pick(rng, DIRS.filter((d) => d !== d1));
      return [
        { id: 'A1', dir: d1, turn: 'CCW', color: 'black' },
        { id: 'A2', dir: d2, turn: 'CCW', color: 'black' },
      ];
    },
    // 2: Opposing CW + CCW (parallel clash potential)
    () => {
      const d = pick(rng, DIRS);
      return [
        { id: 'A1', dir: d, turn: 'CW', color: 'black' },
        { id: 'A2', dir: OPP_DIR[d], turn: 'CCW', color: 'black' },
      ];
    },
    // 3: Same-heading CW + CCW (true mirrored handedness pair!)
    () => {
      const d = pick(rng, DIRS);
      return [
        { id: 'A1', dir: d, turn: 'CW', color: 'black' },
        { id: 'A2', dir: d, turn: 'CCW', color: 'black' },
      ];
    },
    // 4: 3-arrow role ambiguity: 1 CW + 2 identical CCW!
    () => {
      const d = pick(rng, DIRS);
      return [
        { id: 'A1', dir: d, turn: 'CW', color: 'black' },
        { id: 'A2', dir: OPP_DIR[d], turn: 'CCW', color: 'black' },
        { id: 'A3', dir: OPP_DIR[d], turn: 'CCW', color: 'black' },
      ];
    },
    // 5: 3-arrow role ambiguity: 2 identical CCW + 1 perpendicular CW!
    () => {
      const d1 = pick(rng, DIRS);
      const d2 = pick(rng, DIRS.filter((d) => d !== d1));
      return [
        { id: 'A1', dir: d1, turn: 'CCW', color: 'black' },
        { id: 'A2', dir: d1, turn: 'CCW', color: 'black' },
        { id: 'A3', dir: d2, turn: 'CW', color: 'black' },
      ];
    },
  ];

  const found = [];
  const maxIter = 100000;
  let threeArrowFullChecks = 0;

  for (let iter = 0; iter < maxIter && found.length < 30; iter++) {
    const lKeys = pick(rng, layouts);
    const scraps = [];
    const counts = {};
    for (const k of lKeys) {
      counts[k] = (counts[k] || 0) + 1;
      const id = counts[k] > 1 ? `${k}_${counts[k]}` : k;
      const base = makeScrap(id, k);
      const anchors = getLegalScrapAnchors({ rows, cols }, base);
      const pin = pick(rng, anchors);
      scraps.push(makeScrap(id, k, pin));
    }

    const { grid } = computeVisibilityGrid(rows, cols, scraps, null);
    // Require connected shadow landmass -> zero random floating junk scraps in corners!
    if (!isDarkConnected(rows, cols, grid)) continue;

    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4 || dark.length > 13) continue;

    const walls = [];
    const occupied = new Set();
    if (rng() < 0.45 && litAdjDark.length > 0) {
      const cell = pick(rng, litAdjDark);
      walls.push(cell);
      occupied.add(`${cell[0]},${cell[1]}`);
    }

    // Reserve budget for 3-arrow rosters so we definitely get great 3-arrow candidates too
    const needThreeArrow = found.filter((f) => f.level.trayArrows.length === 3).length < 4;
    const rosterIdx =
      needThreeArrow && threeArrowFullChecks < 70 && rng() < 0.35
        ? randInt(rng, 4, 5)
        : randInt(rng, 0, 3);
    const trayArrows = rosters[rosterIdx]();

    const placedArrows = [];
    let ok = true;
    for (let i = 0; i < trayArrows.length; i++) {
      // Allow 3rd arrow to start in light (pure statue!) ~50% of the time
      const useDark = i < 2 ? rng() < 0.9 : rng() < 0.5;
      const pool = useDark ? dark : litAdjDark.length > 0 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      placedArrows.push({
        ...trayArrows[i],
        r: cell[0],
        c: cell[1],
      });
    }
    if (!ok) continue;

    const pinned = scraps.map((s) => s.pinnedAt);
    const proto = { rows, cols, walls, targets: [], scraps };
    const sim = simulateBlink(proto, placedArrows, pinned, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 11) continue;

    const hasTargetMech =
      sim.events.includes('EARLY_FREEZE_STATUE') ||
      sim.events.includes('STATUE_BOUNCE') ||
      sim.events.includes('CLASH_PARALLEL');
    if (!hasTargetMech) continue;
    if (trayArrows.length === 3 && sim.events.length < 2) continue;

    const simF = simulateBlink(proto, placedArrows, pinned, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(placedArrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    const targets = [
      [movedFinals[0].r, movedFinals[0].c],
      [movedFinals[1].r, movedFinals[1].c],
    ];
    const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
    if (
      !relevantEvents.has('EARLY_FREEZE_STATUE') &&
      !relevantEvents.has('STATUE_BOUNCE') &&
      !relevantEvents.has('CLASH_PARALLEL')
    ) {
      continue;
    }
    if (!quickCheckCWBreaks(proto, placedArrows, pinned, targets)) continue;

    const level = {
      id: 'ch3-mirrored',
      chapter: 3,
      title: 'Mirrored',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: Array.from(relevantEvents),
    };

    if (trayArrows.length === 3) threeArrowFullChecks++;

    const quick = runSearch(level, { computeMetrics: true, maxMs: 1200 });
    if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
    if (quick.nearMissCount < 15) continue;

    const rec = fullAuditCandidate(level, {
      minNearMiss: 15,
      minDepth: 2,
      requireStrictCCW: true,
      requireNoChainBlock: true,
      requireCausalRequiredEvents: true,
      requireAllWallsNecessary: true,
      requireAllWallsRelevantHit: true,
      requireAllArrowsNecessary: false,
      requireAllPinnedScrapsUseful: true,
      maxMs: 2500,
    });
    if (!rec) continue;

    const mechTag = rec.audit.eventsHit.includes('CLASH_PARALLEL')
      ? 'parallelSwitch'
      : rec.audit.eventsHit.includes('EARLY_FREEZE_STATUE')
        ? 'paritySwitch'
        : 'statueSwitch';
    const rosterTag = `n${trayArrows.length}_${trayArrows.map((a) => a.turn).sort().join('+')}`;

    const score =
      (trayArrows.length === 3 ? 16 : 10) +
      (rec.audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 8 : 0) +
      (rec.audit.eventsHit.includes('STATUE_BOUNCE') ? 6 : 0) +
      rec.audit.couplingDepth * 7 +
      Math.min(rec.audit.nearMissCount, 150) * 0.2 +
      (rec.solveMs < 400 ? 6 : 0);

    found.push({ ...rec, mechTag, rosterTag, layoutTag: lKeys.join('+'), score });
  }

  found.sort((a, b) => b.score - a.score);
  // Dedicated fast search for a crisp 3-tray-arrow (2 identical CCW + 1 CW) role-ambiguity Switcheroo candidate!
  const threeFound = [];
  const rng3 = makeRng(seed + 888);
  let checks3 = 0;
  for (let iter = 0; iter < 50000 && threeFound.length < 3 && checks3 < 65; iter++) {
    const lKeys = pick(rng3, [
      ['H3', 'V2'],
      ['V3', 'H2'],
      ['L3_TR', 'V2'],
      ['L3_BR', 'H2'],
      ['S2', 'H2'],
      ['S2', 'V2'],
      ['Plus'],
      ['P3'],
    ]);
    const scraps = [];
    const counts = {};
    for (const k of lKeys) {
      counts[k] = (counts[k] || 0) + 1;
      const id = counts[k] > 1 ? `${k}_${counts[k]}` : k;
      const base = makeScrap(id, k);
      const pin = pick(rng3, getLegalScrapAnchors({ rows, cols }, base));
      scraps.push(makeScrap(id, k, pin));
    }
    const { grid } = computeVisibilityGrid(rows, cols, scraps, null);
    if (!isDarkConnected(rows, cols, grid)) continue;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4 || dark.length > 9 || litAdjDark.length < 2) continue;

    const walls = [];
    const occupied = new Set();
    if (rng3() < 0.25) {
      const cell = pick(rng3, litAdjDark);
      walls.push(cell);
      occupied.add(`${cell[0]},${cell[1]}`);
    }

    const d = pick(rng3, DIRS);
    const trayArrows =
      rng3() < 0.7
        ? [
            { id: 'A1', dir: d, turn: 'CW', color: 'black' },
            { id: 'A2', dir: OPP_DIR[d], turn: 'CCW', color: 'black' },
            { id: 'A3', dir: OPP_DIR[d], turn: 'CCW', color: 'black' },
          ]
        : [
            { id: 'A1', dir: d, turn: 'CCW', color: 'black' },
            { id: 'A2', dir: d, turn: 'CCW', color: 'black' },
            { id: 'A3', dir: pick(rng3, DIRS), turn: 'CW', color: 'black' },
          ];

    const placedArrows = [];
    let ok = true;
    for (let i = 0; i < 3; i++) {
      // Place 3rd arrow in open light adjacent to shadow as a living statue role!
      const pool = i === 2 && rng3() < 0.85 ? litAdjDark : dark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng3, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      placedArrows.push({ ...trayArrows[i], r: cell[0], c: cell[1] });
    }
    if (!ok) continue;

    const pinned = scraps.map((s) => s.pinnedAt);
    const proto = { rows, cols, walls, targets: [], scraps };
    const sim = simulateBlink(proto, placedArrows, pinned, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 10) continue;
    // Require rich 2+ events (e.g., CLASH_PARALLEL + STATUE_BOUNCE or EARLY_FREEZE_STATUE + STATUE_BOUNCE)
    if (
      !(
        (sim.events.includes('CLASH_PARALLEL') && sim.events.includes('STATUE_BOUNCE')) ||
        (sim.events.includes('EARLY_FREEZE_STATUE') && sim.events.includes('STATUE_BOUNCE'))
      )
    ) {
      continue;
    }

    const simF = simulateBlink(proto, placedArrows, pinned, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(placedArrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    const targets = [
      [movedFinals[0].r, movedFinals[0].c],
      [movedFinals[1].r, movedFinals[1].c],
    ];
    const { relevantArrows, relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
    // Require ALL 3 arrows causally relevant!
    if (relevantArrows.size < 3) continue;
    if (!quickCheckCWBreaks(proto, placedArrows, pinned, targets)) continue;

    const level = {
      id: 'ch3-mirrored',
      chapter: 3,
      title: 'Mirrored',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets,
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: Array.from(relevantEvents),
    };

    checks3++;
    const quick = runSearch(level, { computeMetrics: true, maxMs: 600 });
    if (quick.aborted || quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
    if (quick.nearMissCount < 15) continue;

    const rec = fullAuditCandidate(level, {
      minNearMiss: 15,
      minDepth: 2,
      requireStrictCCW: true,
      requireNoChainBlock: true,
      requireCausalRequiredEvents: true,
      requireAllWallsNecessary: true,
      requireAllWallsRelevantHit: true,
      requireAllArrowsNecessary: false,
      requireAllPinnedScrapsUseful: true,
      maxMs: 1200,
    });
    if (!rec) continue;
    const mechTag = rec.audit.eventsHit.includes('CLASH_PARALLEL') ? 'parallel3Switch' : 'parity3Switch';
    const score = 35 + rec.audit.couplingDepth * 7 + Math.min(rec.audit.nearMissCount, 200) * 0.1;
    threeFound.push({ ...rec, mechTag, rosterTag: 'n3_role', layoutTag: lKeys.join('+'), score });
  }
  threeFound.sort((a, b) => b.score - a.score);

  const combined = [...threeFound, ...found];
  combined.sort((a, b) => b.score - a.score);
  return selectDiverse(combined, 3, (c) => c.mechTag);
}

// ---------------------------------------------------------------------------
// SLOT 7: ch3-pivot (6x6, exam, standard)
// Synthesizes CLASH_HEAD_ON + CLASH_PARALLEL + STATUE_BOUNCE (+ EARLY_FREEZE_STATUE) + WALL_BOUNCE + OVERLAP_REQUIRED
// Excess arrows (3-4 arrows for 2-3 targets) + axis-neutral scraps (S2, Plus, P3)
// couplingDepth >= 4, visualFitRisk === false, nearMissCount >= 4, raw=1, eff=1
// ZERO chain-block ambiguity! 100% causally relevant events!
// ---------------------------------------------------------------------------
function mineSlot7Pivot(seed = 30702) {
  const rng = makeRng(seed);
  const rows = 6;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['P3', 'S2'],
    ['Plus', 'P3'],
    ['S2', 'S2'],
  ];

  const found = [];
  const maxIter = 240000;

  for (let iter = 0; iter < maxIter && found.length < 24; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, true);
    if (!sampled || !sampled.hasScrapOverlap) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 5 || litAdjDark.length < 2) continue;

    const darkSet = new Set(dark.map(([r, c]) => `${r},${c}`));
    const clashPairs = [];
    for (const [r, c] of dark) {
      for (const dist of [1, 3]) {
        if (c + dist < cols && darkSet.has(`${r},${c + dist}`)) {
          if (dist === 1 || (darkSet.has(`${r},${c + 1}`) && darkSet.has(`${r},${c + 2}`))) {
            clashPairs.push({ r1: r, c1: c, d1: 'R', r2: r, c2: c + dist, d2: 'L', axis: 'H' });
          }
        }
        if (r + dist < rows && darkSet.has(`${r + dist},${c}`)) {
          if (dist === 1 || (darkSet.has(`${r + 1},${c}`) && darkSet.has(`${r + 2},${c}`))) {
            clashPairs.push({ r1: r, c1: c, d1: 'D', r2: r + dist, c2: c, d2: 'U', axis: 'V' });
          }
        }
      }
    }
    if (clashPairs.length === 0) continue;

    const cp = pick(rng, clashPairs);
    const flipHand = rng() < 0.5;
    const occupied = new Set([`${cp.r1},${cp.c1}`, `${cp.r2},${cp.c2}`]);

    const arrows = [
      { id: 'A', r: cp.r1, c: cp.c1, dir: cp.d1, turn: flipHand ? 'CCW' : 'CW', color: 'black' },
      { id: 'B', r: cp.r2, c: cp.c2, dir: cp.d2, turn: flipHand ? 'CW' : 'CCW', color: 'black' },
    ];

    const walls = [];
    const wallCount = rng() < 0.7 ? 1 : 2;
    for (let w = 0; w < wallCount; w++) {
      const cand = pick(rng, litAdjDark);
      const k = `${cand[0]},${cand[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cand);
      }
    }
    if (walls.length === 0) continue;

    const numTotalArrows = rng() < 0.3 ? 3 : 4;
    const ids = ['C', 'D'];
    let ok = true;
    for (let e = 0; e < numTotalArrows - 2; e++) {
      const pool = e === 0 && rng() < 0.65 ? litAdjDark : rng() < 0.65 ? dark : litAdjDark;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[e],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: rng() < 0.5 ? 'CCW' : 'CW',
        color: 'black',
      });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 13) continue;

    if (
      !sim.events.includes('CLASH_HEAD_ON') ||
      !sim.events.includes('CLASH_PARALLEL') ||
      !sim.events.includes('WALL_BOUNCE') ||
      !sim.events.includes('STATUE_BOUNCE')
    ) {
      continue;
    }

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    const targetSets = [];
    if (numTotalArrows === 4 && movedFinals.length >= 3) {
      for (let i = 0; i < movedFinals.length; i++) {
        for (let j = i + 1; j < movedFinals.length; j++) {
          for (let k = j + 1; k < movedFinals.length; k++) {
            targetSets.push([
              [movedFinals[i].r, movedFinals[i].c],
              [movedFinals[j].r, movedFinals[j].c],
              [movedFinals[k].r, movedFinals[k].c],
            ]);
          }
        }
      }
    }
    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        targetSets.push([
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ]);
      }
    }

    for (const targets of targetSets) {
      if (targets.length >= arrows.length) continue;
      const { relevantEvents } = computeCausalRelevance(targets, sim.finalArrows, simF.eventLog);
      // ALL 4 core exam events MUST be on the causally relevant target-serving graph!
      if (
        !relevantEvents.has('CLASH_HEAD_ON') ||
        !relevantEvents.has('CLASH_PARALLEL') ||
        !relevantEvents.has('STATUE_BOUNCE') ||
        !relevantEvents.has('WALL_BOUNCE')
      ) {
        continue;
      }
      if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

      const reqEvents = Array.from(relevantEvents);
      reqEvents.push('OVERLAP_REQUIRED');

      const level = {
        id: 'ch3-pivot',
        chapter: 3,
        title: 'Pivot',
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls,
        targets,
        arrows,
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: reqEvents,
      };

      const quick = runSearch(level, { computeMetrics: true });
      if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
      if (quick.nearMissCount < 4) continue;

      const rec = fullAuditCandidate(level, {
        minNearMiss: 4,
        minDepth: 5,
        requireStrictCCW: true,
        requireNoChainBlock: true,
        requireCausalRequiredEvents: true,
        requireBothHandednessTurn: true,
        requireAntiVisualFit: true,
        requireAllWallsNecessary: true,
        requireAllWallsRelevantHit: true,
        requireAllArrowsNecessary: true,
      });
      if (!rec) continue;

      const score =
        (rec.util.allArrowsRelevant ? 18 : 0) +
        (targets.length === 3 ? 10 : 5) +
        (rec.audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 8 : 0) +
        rec.audit.couplingDepth * 6 +
        Math.min(rec.audit.nearMissCount, 35) * 0.6;

      found.push({
        ...rec,
        scrapCombo: `${k1}+${k2}`,
        axis: cp.axis,
        tCount: targets.length,
        score,
      });
      break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.scrapCombo}|${c.axis}|t${c.tCount}`);
}

// ---------------------------------------------------------------------------
// ROUND 3 REBUILD 1: ch3-02-counterturn-d/e/f (5x6, exercise, standard)
// STRICTLY ZERO CLASHES, ticks in [4, 6], depth in [2, 4], 100% axis-neutral scraps,
// CW + CCW opposite handedness (strictCCW), EARLY_FREEZE_STATUE + STATUE_BOUNCE,
// naive === 0 || naive >= 4, ZERO corner arrows, per-scrap DOF >= 3, anti-extender,
// zero gratuitous wanderers, nearMiss >= 15, raw=1, eff=1.
// ---------------------------------------------------------------------------
function mineSlot2CounterturnR3(seed = 30293) {
  const rng = makeRng(seed);
  const rows = 5;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['S2', 'S2'],
    ['Plus', 'Plus'],
    ['P3', 'S2'],
  ];

  const found = [];
  const maxIter = 200000;

  for (let iter = 0; iter < maxIter && found.length < 36; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, rng() < 0.7);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 4) continue;

    // Exclude corner cells for arrows to guarantee zero corner-clamping
    const nonCorner = ([r, c]) => !((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1));
    const darkNC = dark.filter(nonCorner);
    const litAdjNC = litAdjDark.filter(nonCorner);
    if (darkNC.length < 3) continue;

    const wallCount = pick(rng, [0, 1, 1, 2]);
    const walls = [];
    const occupied = new Set();
    const wallPool = litAdjDark.length > 0 ? litAdjDark : dark;
    for (let w = 0; w < wallCount; w++) {
      const cell = pick(rng, wallPool);
      const k = `${cell[0]},${cell[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cell);
      }
    }

    // Strongly favor 3 arrows / 2 targets for crisp post-Tandem pacing (allow 4 arrows 25% of the time for naive=0 bystanders)
    const numArrows = rng() < 0.75 ? 3 : 4;
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];
    const turns =
      numArrows === 3
        ? pick(rng, [
            ['CCW', 'CW', 'CCW'],
            ['CCW', 'CW', 'CW'],
          ])
        : pick(rng, [
            ['CCW', 'CW', 'CCW', 'CW'],
            ['CCW', 'CW', 'CCW', 'CCW'],
            ['CCW', 'CW', 'CW', 'CW'],
          ]);

    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      // At least 2 arrows in dark (one early-freezer, one bouncer); extra arrow can be dark OR lit bystander
      const useDark = i < 2 ? true : rng() < 0.55;
      const pool = useDark ? darkNC : litAdjNC.length > 0 ? litAdjNC : darkNC;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[i],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: turns[i],
        color: 'black',
      });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 6) continue;
    if (!sim.events.includes('EARLY_FREEZE_STATUE') || !sim.events.includes('STATUE_BOUNCE')) continue;
    // HARD GATE: STRICTLY ZERO CLASHES!
    if (sim.events.some((e) => e.startsWith('CLASH_'))) continue;

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    // Require at least one CCW turn; strongly prefer BOTH CW and CCW turning!
    const turnedIds = new Set();
    for (const f of simF.frames) {
      for (const act of f.actions) if (act.action === 'TURN') turnedIds.add(act.id);
    }
    if (!arrows.some((a) => a.turn === 'CCW' && turnedIds.has(a.id))) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantArrows, relevantEvents } = computeCausalRelevance(
          targets,
          sim.finalArrows,
          simF.eventLog
        );
        if (!relevantEvents.has('EARLY_FREEZE_STATUE') || !relevantEvents.has('STATUE_BOUNCE')) {
          continue;
        }
        // Zero gratuitous wanderers quick pre-check: every arrow must be on a target or a relevant statue!
        const targetSet = new Set(targets.map(([r, c]) => `${r},${c}`));
        const statueIds = new Set();
        for (const ev of simF.eventLog) {
          if (
            (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') &&
            relevantArrows.has(ev.arrows[0])
          ) {
            statueIds.add(ev.arrows[1]);
          }
        }
        const hasWanderer = sim.finalArrows.some(
          (fa) => !targetSet.has(`${fa.r},${fa.c}`) && !statueIds.has(fa.id)
        );
        if (hasWanderer) continue;

        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        // Pre-check per-scrap DOF >= 3 BEFORE running expensive solver!
        const dofPre = computeScrapDegreesOfFreedom({ rows, cols, targets, arrows, scraps }, anchors);
        if (dofPre.minDof < 3) continue;

        const level = {
          id: 'ch3-02-counterturn',
          chapter: 3,
          title: 'Counterturn',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: Array.from(relevantEvents),
        };

        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 15) continue;
        if (quick.naiveCoverCount > 0 && quick.naiveCoverCount < 4) continue;

        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) {
          level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
        }
        // Require WALL_BOUNCE or OVERLAP_REQUIRED alongside EARLY_FREEZE_STATUE + STATUE_BOUNCE
        if (
          !level.requiredEvents.includes('WALL_BOUNCE') &&
          !level.requiredEvents.includes('OVERLAP_REQUIRED')
        ) {
          continue;
        }
        if (level.requiredEvents.length < 2 || level.requiredEvents.length > 4) continue;

        const rec = fullAuditCandidate(level, {
          minNearMiss: 15,
          minDepth: 2,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          requireBothHandednessTurn: false,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
          requireAllArrowsRelevant: true,
        });
        if (!rec) continue;
        if (rec.audit.couplingDepth < 2 || rec.audit.couplingDepth > 4) continue;
        if (rec.audit.minTicks < 4 || rec.audit.minTicks > 6) continue;
        if (rec.audit.eventsHit.some((e) => e.startsWith('CLASH_'))) continue;
        if (hasCornerArrow(level)) continue;
        if (!checkP3KeyholeUsedIfPresent(level, rec.sol, rec.traceInfo)) continue;
        if (!checkZeroGratuitousWanderers(level, rec.sol, rec.traceInfo)) continue;

        const dofCheck = computeScrapDegreesOfFreedom(level, rec.sol.blinkPlacements[0]);
        if (dofCheck.minDof < 3) continue;
        const extCheck = checkAntiExtender(level, rec.sol);
        if (!extCheck.ok) continue;

        // Check if winning solution is NOT even a naive cover (bystander stays lit -> ultra anti-visual-fit!)
        const { grid: winGrid } = computeVisibilityGrid(rows, cols, scraps, rec.sol.blinkPlacements[0]);
        const hasLitBystander = arrows.some((a) => !winGrid[a.r][a.c].hasOpaque);
        const bothTurn = rec.traceInfo.cwRelTurned && rec.traceInfo.ccwRelTurned;
        const hasWall = rec.audit.eventsHit.includes('WALL_BOUNCE');
        const hasOverlap = rec.audit.eventsHit.includes('OVERLAP_REQUIRED');

        const score =
          (bothTurn ? 24 : 8) +
          (hasLitBystander ? 14 : 0) +
          (rec.audit.naiveCoverCount === 0 ? 14 : Math.min(rec.audit.naiveCoverCount, 20) * 0.8) +
          (numArrows === 3 ? 10 : 4) +
          (k1 !== 'P3' && k2 !== 'P3' ? 8 : 2) +
          (hasWall ? 6 : 0) +
          (hasOverlap ? 6 : 0) +
          Math.min(dofCheck.minDof, 8) * 1.5 +
          Math.min(rec.audit.nearMissCount, 60) * 0.4;

        const mechTag = `${bothTurn ? 'bothTurn' : 'ccwTurn'}|${hasWall ? 'wall' : 'nowall'}|${hasLitBystander ? 'byst' : 'allcov'}`;
        found.push({
          ...rec,
          scrapCombo: `${k1}+${k2}`,
          mechTag,
          dofCheck,
          extCheck,
          bothTurn,
          hasLitBystander,
          score,
        });
        break;
      }
      if (found.length >= 36) break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.scrapCombo}|${c.mechTag}`);
}

// ---------------------------------------------------------------------------
// ROUND 3 REBUILD 2: ch3-hairpin-d/e/f (6x6, exercise, standard)
// STRICTLY ticks in [6, 8], depth in [3, 4], 100% axis-neutral scraps,
// single CCW arrow executes >= 2 clean left turns onto a target (180° hairpin or 270° hook),
// naive === 0 || naive >= 5, ZERO corner arrows, per-scrap DOF >= 3,
// anti-1-cell-extender, ZERO gratuitous wanderers, balanced board spread,
// nearMiss >= 15, raw=1, eff=1, strictCCW === true.
// ---------------------------------------------------------------------------
function mineSlot5HairpinR3(seed = 30593) {
  const rng = makeRng(seed);
  const rows = 6;
  const cols = 6;
  const scrapPairs = [
    ['Plus', 'S2'],
    ['S2', 'S2'],
    ['Plus', 'Plus'],
    ['P3', 'S2'],
    ['Plus', 'P3'],
  ];

  const found = [];
  const maxIter = 240000;

  for (let iter = 0; iter < maxIter && found.length < 36; iter++) {
    const [k1, k2] = pick(rng, scrapPairs);
    const scraps = makeScrapPair(k1, k2);
    const sampled = sampleAnchorPair(rng, rows, cols, scraps, rng() < 0.7);
    if (!sampled) continue;
    const { anchors, grid } = sampled;
    const { dark, litAdjDark } = getGridCellLists(rows, cols, grid);
    if (dark.length < 5) continue;

    const nonCorner = ([r, c]) => !((r === 0 || r === rows - 1) && (c === 0 || c === cols - 1));
    const darkNC = dark.filter(nonCorner);
    const litAdjNC = litAdjDark.filter(nonCorner);
    if (darkNC.length < 3) continue;

    const occupied = new Set();
    const walls = [];
    const wallCount = pick(rng, [0, 1, 1, 2]);
    const wallPool = litAdjDark.length > 0 ? litAdjDark : dark;
    for (let w = 0; w < wallCount; w++) {
      const cell = pick(rng, wallPool);
      const k = `${cell[0]},${cell[1]}`;
      if (!occupied.has(k)) {
        occupied.add(k);
        walls.push(cell);
      }
    }

    const numArrows = rng() < 0.6 ? 3 : 4;
    const arrows = [];
    const ids = ['A', 'B', 'C', 'D'];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const useDark = i === 0 ? true : i === 1 ? rng() < 0.75 : rng() < 0.45;
      const pool = useDark ? darkNC : litAdjNC.length > 0 ? litAdjNC : darkNC;
      let cell = null;
      for (let t = 0; t < 10; t++) {
        const cand = pick(rng, pool);
        const k = `${cand[0]},${cand[1]}`;
        if (!occupied.has(k)) {
          cell = cand;
          occupied.add(k);
          break;
        }
      }
      if (!cell) {
        ok = false;
        break;
      }
      arrows.push({
        id: ids[i],
        r: cell[0],
        c: cell[1],
        dir: pick(rng, DIRS),
        turn: i === 0 ? 'CCW' : rng() < 0.5 ? 'CCW' : 'CW',
        color: 'black',
      });
    }
    if (!ok) continue;

    const proto = { rows, cols, walls, targets: [], arrows, scraps };
    const sim = simulateBlink(proto, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 6 || sim.ticks > 8) continue;
    if (sim.events.length < 2 || sim.events.length > 4) continue;

    const simF = simulateBlink(proto, arrows, anchors, { recordFrames: true });
    if (detectChainBlock(simF.frames, simF.eventLog)) continue;

    // Count CCW turns per arrow — require at least one CCW arrow executes 2 or 3 clean left turns!
    const ccwTurns = new Map();
    for (const a of arrows) if (a.turn === 'CCW') ccwTurns.set(a.id, 0);
    for (const f of simF.frames) {
      for (const act of f.actions) {
        if (act.action === 'TURN' && ccwTurns.has(act.id)) {
          ccwTurns.set(act.id, ccwTurns.get(act.id) + 1);
        }
      }
    }
    const hairpinIds = new Set();
    for (const [id, cnt] of ccwTurns) {
      if (cnt >= 2 && cnt <= 3) hairpinIds.add(id);
    }
    if (hairpinIds.size === 0) continue;

    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
    const movedFinals = getValidMovedFinals(arrows, sim.finalArrows, wallSet);
    if (movedFinals.length < 2) continue;
    if (!movedFinals.some((mf) => hairpinIds.has(mf.id))) continue;

    for (let i = 0; i < movedFinals.length; i++) {
      for (let j = i + 1; j < movedFinals.length; j++) {
        if (!hairpinIds.has(movedFinals[i].id) && !hairpinIds.has(movedFinals[j].id)) continue;
        const targets = [
          [movedFinals[i].r, movedFinals[i].c],
          [movedFinals[j].r, movedFinals[j].c],
        ];
        const { relevantArrows, relevantEvents } = computeCausalRelevance(
          targets,
          sim.finalArrows,
          simF.eventLog
        );
        if (relevantEvents.size < 2 || relevantEvents.size > 4) continue;

        // HARD GATE: Zero gratuitous off-target wanderers!
        const targetSet = new Set(targets.map(([r, c]) => `${r},${c}`));
        const statueIds = new Set();
        for (const ev of simF.eventLog) {
          if (
            (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') &&
            relevantArrows.has(ev.arrows[0])
          ) {
            statueIds.add(ev.arrows[1]);
          }
        }
        const hasWanderer = sim.finalArrows.some(
          (fa) => !targetSet.has(`${fa.r},${fa.c}`) && !statueIds.has(fa.id)
        );
        if (hasWanderer) continue;

        if (!checkBoardBalance({ arrows, targets, walls })) continue;
        if (!quickCheckCWBreaks(proto, arrows, anchors, targets)) continue;

        const dofPre = computeScrapDegreesOfFreedom({ rows, cols, targets, arrows, scraps }, anchors);
        if (dofPre.minDof < 3) continue;

        const level = {
          id: 'ch3-hairpin',
          chapter: 3,
          title: 'Hairpin',
          role: 'exercise',
          mode: 'standard',
          rows,
          cols,
          blinks: 1,
          walls,
          targets,
          arrows,
          scraps,
          intent: '',
          expectedTrap: '',
          requiredEvents: Array.from(relevantEvents),
        };

        const quick = runSearch(level, { computeMetrics: true });
        if (quick.rawSolutions !== 1 || quick.uniqueEffectiveSolutions !== 1) continue;
        if (quick.nearMissCount < 15) continue;
        if (quick.naiveCoverCount > 0 && quick.naiveCoverCount < 5) continue;

        const noOv = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
        if (noOv.rawSolutions === 0) {
          level.requiredEvents = [...level.requiredEvents, 'OVERLAP_REQUIRED'];
        }
        if (level.requiredEvents.length < 3 || level.requiredEvents.length > 4) continue;

        const rec = fullAuditCandidate(level, {
          minNearMiss: 15,
          minDepth: 3,
          requireStrictCCW: true,
          requireNoChainBlock: true,
          requireCausalRequiredEvents: true,
          minCCWTurnsSingle: 2,
          requireHairpinOnTarget: true,
          requireAntiVisualFit: true,
          requireAllWallsNecessary: true,
          requireAllWallsRelevantHit: true,
          requireAllArrowsNecessary: true,
          requireAllArrowsRelevant: true,
        });
        if (!rec) continue;
        if (rec.audit.couplingDepth < 3 || rec.audit.couplingDepth > 4) continue;
        if (rec.audit.minTicks < 6 || rec.audit.minTicks > 8) continue;
        if (hasCornerArrow(level)) continue;
        if (!checkP3KeyholeUsedIfPresent(level, rec.sol, rec.traceInfo)) continue;
        if (!checkZeroGratuitousWanderers(level, rec.sol, rec.traceInfo)) continue;

        const dofCheck = computeScrapDegreesOfFreedom(level, rec.sol.blinkPlacements[0]);
        if (dofCheck.minDof < 3) continue;
        const extCheck = checkAntiExtender(level, rec.sol);
        if (!extCheck.ok) continue;

        const evs = rec.audit.eventsHit;
        const hasClash = evs.some((e) => e.startsWith('CLASH_'));
        const mechTag = hasClash
          ? 'clashHairpin'
          : evs.includes('WALL_BOUNCE') && evs.includes('EARLY_FREEZE_STATUE')
            ? 'wallEarlyHairpin'
            : evs.includes('WALL_BOUNCE') && evs.includes('STATUE_BOUNCE')
              ? 'wallStatueHairpin'
              : 'statueHairpin';

        const score =
          (!hasClash ? 18 : 10) +
          (rec.audit.naiveCoverCount === 0 ? 14 : Math.min(rec.audit.naiveCoverCount, 20) * 0.7) +
          (rec.traceInfo.maxCCWTurnsSingle === 2 ? 12 : 10) +
          (k1 !== 'P3' && k2 !== 'P3' ? 8 : 3) +
          Math.min(dofCheck.minDof, 8) * 1.5 +
          Math.min(rec.audit.nearMissCount, 60) * 0.4;

        found.push({
          ...rec,
          scrapCombo: `${k1}+${k2}`,
          mechTag,
          dofCheck,
          extCheck,
          score,
        });
        break;
      }
      if (found.length >= 36) break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return selectDiverse(found, 3, (c) => `${c.mechTag}|${c.scrapCombo}`);
}

// ---------------------------------------------------------------------------
// Diversity Selector
// ---------------------------------------------------------------------------
function selectDiverse(sortedCandidates, count, bucketFn) {
  const chosen = [];
  const usedBuckets = new Set();
  const usedScrapCombos = new Set();

  for (const c of sortedCandidates) {
    if (chosen.length >= count) break;
    const b = bucketFn(c);
    const sc = c.scrapCombo || c.layoutTag || c.sKey || '';
    if (!usedBuckets.has(b) && (!sc || !usedScrapCombos.has(sc))) {
      chosen.push(c);
      usedBuckets.add(b);
      if (sc) usedScrapCombos.add(sc);
    }
  }
  for (const c of sortedCandidates) {
    if (chosen.length >= count) break;
    if (chosen.includes(c)) continue;
    const b = bucketFn(c);
    if (!usedBuckets.has(b)) {
      chosen.push(c);
      usedBuckets.add(b);
    }
  }
  for (const c of sortedCandidates) {
    if (chosen.length >= count) break;
    if (!chosen.includes(c)) chosen.push(c);
  }
  return chosen;
}

// ---------------------------------------------------------------------------
// Trace-Verified Curated Prose (checked against exact mined placementText)
// ---------------------------------------------------------------------------
const CURATED_PROSE = {
  'ch3-00-left-hook-a': {
    placement: 'L3_BR@[1,1]',
    intent:
      'First Lesson (zero aha): direct mirror of Shade—wake CCW arrow A@[2,1] with L3_BR@[1,1], bounce 90 degrees LEFT (upward) off wall [2,3], and brake into light on [0,2].',
    expectedTrap:
      'Shifting L3_BR left to [1,0] stops A early at [2,2] before reaching the wall; covering [0,2] makes A fly off-board.',
    builderPitch:
      'Mirror-twin of ch1-00-first-brake (Shade) with L3_BR: unmistakable 4-tick 1-wall CCW turn lesson, zero aha, strictCCW (0 CW solutions).',
  },
  'ch3-00-left-hook-b': {
    placement: 'S2@[1,2]',
    intent:
      'First Lesson (zero aha): wake downward CCW arrow A@[1,2] inside S2@[1,2], bounce 90 degrees LEFT (rightward) off wall [3,2], and exit shadow to brake on [2,4].',
    expectedTrap:
      'Placing S2@[1,1] stops A one cell short at [2,3]; placing S2@[0,2] freezes A at [2,2] before reaching wall [3,2].',
    builderPitch:
      'Compact axis-neutral S2 1st lesson proving downward CCW arrows hook rightward off a wall; 4 ticks, 3 clean near-misses, strictCCW.',
  },
  'ch3-00-left-hook-c': {
    placement: 'H2@[2,1]',
    intent:
      'First Lesson (zero aha): wake upward CCW arrow A@[2,2] with minimal domino H2@[2,1], immediately bounce 90 degrees LEFT off wall [1,2], and glide onto [2,0].',
    expectedTrap:
      'Placing H2@[2,2] turns A left onto [2,1] where it brakes one cell short of [2,0].',
    builderPitch:
      'Ultra-minimal 3-tick domino (H2) 1st lesson: immediate T1 wall bounce turns A leftward straight onto [2,0]; zero aha, strictCCW.',
  },
  'ch3-02-counterturn-a': {
    placement: 'Plus@[2,3], S2@[3,4]',
    intent:
      'Opposite-handed wall counterturn with 100% axis-neutral scraps: overlap Plus@[2,3] and S2@[3,4] so CCW A@[2,4] hooks LEFT off wall [1,4] onto [2,3], while C@[3,3] early-freezes at [4,3] to steer CW B@[4,5] up through vacated [2,4] to bounce RIGHT off the same wall [1,4] onto [2,5].',
    expectedTrap:
      'Non-overlapping placements that wake A onto [2,3] leave C or B stranded off-target; misreading A as CW collides with B’s lane.',
    builderPitch:
      'Pure clash-free Counterturn rebuild (Plus+S2, 3 arrows/2 targets, nm=38): CCW A and CW B bounce off the exact same wall [1,4] in opposite directions onto mirrored targets [2,3] and [2,5]!',
  },
  'ch3-02-counterturn-b': {
    placement: 'S2@[2,3], L3@[2,2]',
    intent:
      'Pure clash-free counterturn relay: overlap S2@[2,3] and L3@[2,2] so CW B@[2,4] hooks RIGHT off wall [1,4] onto [2,5] while D@[2,3] vacates to [2,1] as an early-freeze bumper; CCW A@[3,2] bounces off lit bystander C@[3,5], hooks LEFT off the same wall [1,4], and bounces off early-frozen D@[2,1] down to [4,2].',
    expectedTrap:
      'Waking bystander C@[3,5] removes the corner bumper for A; leaving D unmoved blocks A’s return along row 2 (67 near-misses).',
    builderPitch:
      '10-tick clash-free Counterturn with 4 arrows/2 targets (S2+L3, nm=67): CW B and CCW A share wall [1,4] in opposite directions, combining bystander C and early-frozen D with zero visual-fit risk.',
  },
  'ch3-02-counterturn-c': {
    placement: 'P3@[1,1], S2@[2,3]',
    intent:
      'Axis-neutral P3+S2 counterturn: overlap P3@[1,1] and S2@[2,3] so CCW A@[3,3] and CW B@[3,4] parallel-clash upward while C@[1,3] early-freezes at [0,3]; B hooks RIGHT off wall [1,4] onto [2,5] while A hooks LEFT off early-frozen C@[0,3] across the top of P3 to [1,0].',
    expectedTrap:
      'Shifting P3 to [0,2] solves B@[2,5] (1 of 2) but keeps C frozen on [1,3] and strands A in the keyhole at [2,1]; 21 naive covers defeat visual fit.',
    builderPitch:
      'High-coupling 6-event Counterturn (P3+S2, naive=21, nm=53, depth=6): pairs CW+CCW parallel clash with opposite left/right breakouts off early-frozen C@[0,3] and wall [1,4].',
  },
  'ch3-stagger-a': {
    placement: 'P3@[1,2], S2@[1,4]',
    intent:
      'Wall-free staggered parallel brake with P3+S2: overlap P3@[1,2] (keyhole on target [2,3]) and S2@[1,4] so CCW A@[2,2] and CW B@[3,2] parallel-clash rightward; A brakes after 1 step inside the lit keyhole [2,3], while B rides two steps farther to bounce CW off early-frozen C@[3,5] onto [4,4].',
    expectedTrap:
      'Landing A straight into [2,3] is tempting (61 near-misses), but without overlapping S2@[1,4] to carry C down to [3,5] B overshoots off-board.',
    builderPitch:
      'Zero-wall, 100% axis-neutral P3+S2 stagger (naive=6, nm=61, depth=5): vertical clash sends A & B right—A drops straight into P3’s lit keyhole on step 1 while B rides into early-frozen C@[3,5].',
  },
  'ch3-stagger-b': {
    placement: 'Plus@[1,1], S2@[2,0]',
    intent:
      'Wall-free horizontal-clash stagger with Plus+S2: overlap Plus@[1,1] and S2@[2,0] at [2,1] so CCW A@[2,0] and CW B@[2,1] parallel-clash upward while C@[1,2] early-freezes at [1,1]; A brakes immediately on [1,0], while B rebounds CW off C@[1,1] across Plus onto [2,4].',
    expectedTrap:
      'Sliding Plus up to [0,1] routes C onto [1,0] (1 of 2) while leaving A and B untouched; avoiding overlap fails to wake both clashers and C (68 near-misses).',
    builderPitch:
      'Ultra-crisp 5-tick wall-free Plus+S2 stagger (naive=7, nm=68, depth=5): A brakes immediately above the clash at [1,0] while B bounces off early-frozen C@[1,1] across the entire Plus wing to [2,4].',
  },
  'ch3-stagger-c': {
    placement: 'S2A@[0,4], S2B@[1,4]',
    intent:
      'Compact twin-S2 bystander stagger: overlap S2A@[0,4] and S2B@[1,4] to keep C@[1,3] frozen in light while CW A@[0,4] and CCW B@[1,4] parallel-clash leftward; A brakes on [0,3] after 1 step while B rebounds CCW off bystander C@[1,3] down column 4 to [3,4].',
    expectedTrap:
      'Waking C@[1,3] removes B’s bumper; separating S2A and S2B stops B early at [2,4] instead of carrying it down to [3,4] (59 near-misses).',
    builderPitch:
      'Minimalist 4-tick wall-free S2+S2 bystander stagger (3 arrows/2 targets, nm=59, depth=4): pure immediate brake vs CCW bystander deflection down column 4.',
  },
  'ch3-revolving-a': {
    placement: 'P3@[1,3], S2@[1,2]',
    intent:
      '270-degree CCW keyhole revolution with P3+S2: overlap P3@[1,3] (empty keyhole on target [2,4]) and S2@[1,2] so A@[3,4] steps into the keyhole on tick 1 while D@[1,5] glides to early-freeze at [1,1] and C@[0,3] stays frozen; CCW B@[2,2] revolves 3 left turns off A@[2,4], bystander C@[0,3], and D@[1,1] onto [3,2].',
    expectedTrap:
      'Trying to cover all 4 arrows fails completely (naive=0) because C@[0,3] must stay lit as the top bumper; placing P3 elsewhere strands B on [2,4] (62 near-misses).',
    builderPitch:
      'Wall-free 100% axis-neutral P3+S2 orbit (naive=0, nm=62): B literally revolves 270 degrees CCW off an empty-keyhole early-freezer (A), a lit bystander (C), and a second early-freezer (D).',
  },
  'ch3-revolving-b': {
    placement: 'P3@[0,1], L3_BR@[1,3]',
    intent:
      'Empty-keyhole CCW revolution with P3+L3_BR: overlap P3@[0,1] (keyhole on [1,2]) and L3_BR@[1,3] at [2,3] so A@[1,3] steps into the keyhole on tick 1 while C@[2,1] crosses to early-freeze at [2,5]; CCW B@[1,4] revolves 3 left turns off keyhole A@[1,2], wall [3,3], and C@[2,5] up to [0,4].',
    expectedTrap:
      'Placing P3@[0,1] fills [1,2] easily (48 near-misses), but without overlapping L3_BR@[1,3] to carry C to [2,5] and extend B’s exit corridor, B misses [0,4].',
    builderPitch:
      '3-arrow P3+L3_BR keyhole revolution (naive=4, nm=48, depth=4): combines empty-keyhole early-freeze, wall hook, and cross-board early-freeze bumper into a 270-degree CCW orbit.',
  },
  'ch3-revolving-c': {
    placement: 'P3@[0,2], L3@[2,3]',
    intent:
      'Pre-existing off-target keyhole pivot with P3+L3: overlap P3@[0,2] (centering its lit keyhole over off-target statue A@[1,3]) and L3@[2,3] so B@[1,4] bounces CCW down off A@[1,3] while C@[2,4] and D@[2,3] head-on clash; D also rebounds CCW off A@[1,3], while C early-freezes on [4,4] to hook B right onto [3,5].',
    expectedTrap:
      'Waking A@[1,3] removes the shared keyhole pivot for both B and D; avoiding overlap lets C reach [4,4] (1 of 2) while stranding B (24 near-misses).',
    builderPitch:
      'Wall-free pre-existing keyhole statue puzzle (P3+L3, naive=11, nm=24, depth=4): TWO CCW arrows (B and D) rebound off the same off-target keyhole statue A@[1,3] alongside a head-on clash.',
  },
  'ch3-hairpin-a': {
    placement: 'Plus@[2,2], S2@[3,1]',
    intent:
      '5-turn CCW corkscrew hairpin with Plus+S2: overlap Plus@[2,2] and S2@[3,1] so C@[2,3] early-freezes on [1,3] and D@[2,2] stays frozen while A@[3,1] and B@[4,2] converge-clash on [4,1]; B executes 5 CCW turns (clash, walls [5,2] and [4,4], early-frozen C@[1,3], bystander D@[2,2]) to drop straight down column 3 onto [5,3].',
    expectedTrap:
      'Waking D@[2,2] removes the final left-hand bumper that turns B downward into column 3; 80 near-misses solve [1,3] alone.',
    builderPitch:
      'Showstopper 6x6 Plus+S2 hairpin (naive=4, nm=80, depth=5, 11 ticks): CCW B chains 5 consecutive left turns (clash + 2 walls + early-freezer + bystander) into a vertical hairpin drop onto [5,3].',
  },
  'ch3-hairpin-b': {
    placement: 'S2A@[0,2], S2B@[1,3]',
    intent:
      '5-turn CCW figure-eight hairpin with twin S2s: overlap S2A@[0,2] and S2B@[1,3] at [1,3] leaving bystander D@[0,4] lit; B@[2,4] and C@[2,3] head-on clash while A@[1,4] bounces off D@[0,4] and converge-clashes C onto [2,2], then A chains early-frozen B@[3,4], wall [2,5], and D@[0,4] a second time to reach [1,1].',
    expectedTrap:
      'Shifting S2A off [0,2] solves C@[2,2] (1 of 2) but stops A short on [1,2] or overshoots to [1,0]; covering D@[0,4] breaks both of A’s upper bounces.',
    builderPitch:
      'Maximum-coupling 6-event 6x6 twin-S2 hairpin (naive=4, nm=20, depth=6): CCW A uses bystander D@[0,4] TWICE amid head-on clash, convergence clash, early-freeze, and wall bounce.',
  },
  'ch3-hairpin-c': {
    placement: 'Plus@[2,3], P3@[2,1]',
    intent:
      'CCW hairpin + grand-tour relay with Plus+P3: overlap Plus@[2,3] and P3@[2,1] (empty keyhole [3,2]) so B@[2,2] early-freezes in the keyhole while A@[4,2] and D@[3,3] converge-clash; CCW A executes a crisp 180-degree hairpin (clash then keyhole B@[3,2]) onto [4,0], then catches CW C@[2,4] off wall [5,4] to send C around wall [1,1] all the way to [2,5].',
    expectedTrap:
      'Solving A@[4,0] alone via P3@[2,1] yields 24 near-misses while leaving C trapped; 14 naive covers defeat visual guessing.',
    builderPitch:
      'Epic 14-tick 6x6 Plus+P3 hairpin (naive=14, nm=24, depth=5): CCW A flips 180 degrees via converge-clash + keyhole B onto [4,0], then serves as an early-freeze bumper launching CW C across the entire board.',
  },
  'ch3-mirrored-a': {
    placement: 'A1@[3,4], A2@[1,4], A3@[1,5]',
    intent:
      'Switcheroo 3-arrow role ambiguity on a single Plus: park one identical CCW arrow A3@[1,5] in open light as a double-duty statue; CCW A2@[1,4] bounces UP off A3 onto [0,4], while CW A1@[3,4] bounces off wall [3,3] up to [1,4], rebounds off early-frozen A2@[0,4] and the same twin statue A3@[1,5] straight back down to [4,4].',
    expectedTrap:
      'Dropping all three arrows inside Plus@[1,3] or using the mirrored CCW pair symmetrically leaves no statue to reverse A1 downward (414 near-misses).',
    builderPitch:
      'Crown-jewel 3-tray-arrow Switcheroo on ONE Plus (ratio=0.01%, nm=414, 199ms): identical CCW twins A2/A3 split roles—A3@[1,5] in open light bounces BOTH A2 upward AND A1 downward!',
  },
  'ch3-mirrored-b': {
    placement: 'A1@[2,1], A2@[3,1]',
    intent:
      'Mirrored-handedness Switcheroo order puzzle: both arrows face UP, so CW A1 must lead at [2,1] to early-freeze on [1,1], while CCW A2 trails at [3,1] to bounce LEFT off A1@[1,1] into wall [2,0] and hook DOWN through [3,1] onto [4,1].',
    expectedTrap:
      'Swapping the two UP arrows (putting CCW A2 in front and CW A1 behind) bounces CW A1 rightward into open shadow instead of left into wall [2,0] (108 near-misses).',
    builderPitch:
      'Purest embodiment of "Mirrored" (2 arrows, nm=108, 12.6ms): two identical-heading UP arrows with opposite CW/CCW barbs force exact front/back ordering off wall [2,0].',
  },
  'ch3-mirrored-c': {
    placement: 'A1@[2,2], A2@[1,2]',
    intent:
      'Wall-free Switcheroo staggered parallel clash: stage CW A1(U)@[2,2] directly beneath CCW A2(D)@[1,2] so both turn RIGHT side-by-side—A2 immediately brakes on [1,3] while A1 rides the connected L3_TL corridor out to [2,5].',
    expectedTrap:
      'Spacing A1 and A2 apart or staging them on column 1/3 solves only one target (62 near-misses) or swaps them into a non-parallel divergence.',
    builderPitch:
      'Cleanest 0-wall Switcheroo parallel-clash exercise (2 arrows, nm=62, 4 ticks, 12.2ms): sharp juxtaposition of vertical head-on staging with staggered horizontal exits.',
  },
  'ch3-pivot-a': {
    placement: 'S2A@[2,3], S2B@[3,3]',
    intent:
      'Chapter 3 Exam (twin-S2 synthesis, 0 untaught twists): overlap S2A@[2,3] and S2B@[3,3] so CCW A@[4,3] and CW B@[4,4] parallel-clash upward while C@[3,3] vacates to [3,5] and CCW D@[2,4] bounces off wall [2,5] onto [1,4]; B climbs column 4, rebounds off early-frozen D@[1,4] and the same wall [2,5] to pivot straight back down to [5,4].',
    expectedTrap:
      'Non-overlapping S2 placements easily fill 2 of 3 targets (35 near-misses), but without overlapping along row 3 either A+B fail to clash or B stops early on [4,4].',
    builderPitch:
      'Ultra-crisp 6-event Chapter 3 Exam with twin S2 blocks (4 arrows/3 targets, nm=35, depth=6, 31ms): parallel clash + vacating lane + shared wall [2,5] + early-freeze 180-degree pivot, zero chain-blocks.',
  },
  'ch3-pivot-b': {
    placement: 'Plus@[1,1], S2@[1,3]',
    intent:
      'Chapter 3 Exam (Plus+S2 symmetric counter-pivots, 0 untaught twists): overlap Plus@[1,1] and S2@[1,3] at [2,3] leaving bystander C@[2,5] lit; CW A@[2,2] and CCW B@[2,3] parallel-clash downward while D@[3,2] early-freezes on [3,1]—then A pivots CW off wall [4,2] and D@[3,1] up to [0,2] while B pivots CCW off wall [3,3] and C@[2,5] up to [0,4].',
    expectedTrap:
      'Covering C@[2,5] breaks B’s upward pivot; placing S2@[2,2] solves A and D (2 of 3) while stranding B at [2,4] (24 near-misses).',
    builderPitch:
      'Crown-jewel Chapter 3 Exam (Plus+S2, 4 arrows/3 targets, nm=24, depth=6, 46ms): CW A and CCW B parallel-clash down, then execute symmetric opposite-handed 180-degree pivots up columns 2 & 4!',
  },
  'ch3-pivot-c': {
    placement: 'Plus@[1,2], P3@[2,2]',
    intent:
      'Chapter 3 Exam (Plus+P3 synthesis, 0 untaught twists): overlap Plus@[1,2] and P3@[2,2] (filling P3’s center hole [3,3]) so CCW A@[4,3] and CW B@[4,4] parallel-clash upward while C@[2,2] drops to [5,2] and D@[2,4] early-freezes at [1,4]; B bounces CW off D@[1,4] onto [2,5] while A rides through [3,3] to hook CCW off wall [0,3] onto [1,2].',
    expectedTrap:
      'Leaving P3’s keyhole [3,3] unplugged stops A at [3,3] while solving B and C (2 of 3, 12 near-misses); 11 naive covers defeat visual fit.',
    builderPitch:
      'High-elegance 6-tick Chapter 3 Exam (Plus+P3, naive=11, nm=12, depth=6, 20ms): overlapping Plus plugs P3’s keyhole so A rides straight through [3,3] to wall [0,3] while B rebounds off early-frozen D.',
  },
};

// ---------------------------------------------------------------------------
// Formatting & CLI
// ---------------------------------------------------------------------------
function buildSwarmRecord(slot, suffix, rec, pitch = '') {
  const id = `${slot}-${suffix}`;
  const { audit, sol } = rec;
  const curated = CURATED_PROSE[id];
  const matchedCurated = curated && curated.placement === sol.placementText ? curated : null;
  if (curated && !matchedCurated) {
    throw new Error(
      `Curated prose mismatch for ${id}: expected placement "${curated.placement}", got "${sol.placementText}"`
    );
  }

  const level = {
    ...rec.level,
    id,
    intent: matchedCurated ? matchedCurated.intent : rec.level.intent || `Mined ${slot} (${sol.placementText})`,
    expectedTrap: matchedCurated
      ? matchedCurated.expectedTrap
      : rec.level.expectedTrap || `Near-miss traps (${audit.nearMissCount}) fill all but one target.`,
  };
  const asciiBoard = formatAsciiBoard(level);
  return {
    ...level,
    _swarm: {
      slot,
      builderPitch:
        pitch ||
        (matchedCurated
          ? matchedCurated.builderPitch
          : `Mined ${slot} candidate (${suffix}): ${audit.eventsHit.join('+')}, nm=${audit.nearMissCount}, depth=${audit.couplingDepth}.`),
      metrics: {
        rawSolutions: audit.rawSolutions,
        uniqueEffectiveSolutions: audit.uniqueEffectiveSolutions,
        totalPlacements: audit.totalPlacements,
        solutionRatio: Number(audit.solutionRatio.toFixed(6)),
        naiveCoverCount: audit.naiveCoverCount,
        nearMissCount: audit.nearMissCount,
        couplingDepth: audit.couplingDepth,
        ticks: audit.minTicks,
        eventsHit: audit.eventsHit,
      },
      placementText: sol.placementText,
      traceText: sol.traceText,
      asciiBoard,
    },
  };
}

function printCandidateDetail(tag, rec) {
  const { level, audit, sol, util, ccwCheck, traceInfo } = rec;
  console.log(`\n=== ${tag} (${level.rows}x${level.cols} ${level.mode}) ===`);
  console.log(
    `Scraps: ${level.scraps.map((s) => s.id + (s.pinnedAt ? `@[${s.pinnedAt}]` : '')).join(', ')} | Walls: ${JSON.stringify(level.walls)} | Targets: ${JSON.stringify(level.targets)}`
  );
  if (level.mode === 'standard') {
    console.log(
      `Arrows: ${level.arrows.map((a) => `${a.id}@${a.r},${a.c}(${a.dir},${a.turn})`).join(' ')}`
    );
  } else {
    console.log(
      `Tray: ${level.trayArrows.map((a) => `${a.id}(${a.dir},${a.turn})`).join(' ')}`
    );
  }
  console.log(
    `Metrics: raw=${audit.rawSolutions}/${audit.uniqueEffectiveSolutions} (${(audit.solutionRatio * 100).toFixed(2)}% of ${audit.totalPlacements}) | naive=${audit.naiveCoverCount} | nm=${audit.nearMissCount} | depth=${audit.couplingDepth} | ticks=${audit.minTicks} | ${rec.solveMs.toFixed(1)}ms`
  );
  console.log(
    `Events: ${audit.eventsHit.join(', ')} | req=${level.requiredEvents.join(',')} | strictCCW=${ccwCheck.strictCCW} | chainBlock=${traceInfo.hasChainBlock} | allWallsRelHit=${util.allWallsRelevantHit} | allArrowsRel=${util.allArrowsRelevant} | maxCCWTurns=${traceInfo.maxCCWTurnsSingle}`
  );
  console.log(`Placement: ${sol.placementText}`);
  console.log(`Trace:     ${sol.traceText}`);
  console.log(formatAsciiBoard(level));
}

function main() {
  const args = process.argv.slice(2);
  const slotArgIdx = args.indexOf('--slot');
  const onlySlot = slotArgIdx !== -1 ? args[slotArgIdx + 1] : null;
  const verbose = args.includes('--verbose');
  const write = args.includes('--write');

  const slotJobs = [
    { slot: 'ch3-00-left-hook', suffixes: ['a', 'b', 'c'], run: () => mineSlot1LeftHook() },
    { slot: 'ch3-02-counterturn', suffixes: ['d', 'e', 'f'], run: () => mineSlot2CounterturnR3() },
    { slot: 'ch3-stagger', suffixes: ['a', 'b', 'c'], run: () => mineSlot3Stagger() },
    { slot: 'ch3-revolving', suffixes: ['a', 'b', 'c'], run: () => mineSlot4Revolving() },
    { slot: 'ch3-hairpin', suffixes: ['d', 'e', 'f'], run: () => mineSlot5HairpinR3() },
    { slot: 'ch3-mirrored', suffixes: ['a', 'b', 'c'], run: () => mineSlot6Mirrored() },
    { slot: 'ch3-pivot', suffixes: ['a', 'b', 'c'], run: () => mineSlot7Pivot() },
  ];

  const allRecords = [];

  for (const job of slotJobs) {
    if (onlySlot && job.slot !== onlySlot) continue;
    const t0 = performance.now();
    const picks = job.run();
    const dt = ((performance.now() - t0) / 1000).toFixed(2);
    console.log(`\n>>> Slot ${job.slot}: found ${picks.length} candidate(s) in ${dt}s`);
    picks.forEach((rec, idx) => {
      const suf = job.suffixes[idx] || String(idx);
      const record = buildSwarmRecord(job.slot, suf, rec);
      allRecords.push(record);
      if (verbose) {
        printCandidateDetail(`${job.slot}-${suf}`, rec);
        if (rec.dofCheck) {
          console.log(
            `R3 Audit:  minDof=${rec.dofCheck.minDof} (${rec.dofCheck.dofs.map((d) => `${d.scrapId}:dof=${d.dof}[${d.winArrowCount}a]`).join(', ')}) | antiExtender=${rec.extCheck?.ok} (${(rec.extCheck?.details || []).map((x) => `${x.id}:t1st=${x.firstUseTick},subT=${x.subTicks}`).join(', ')})`
          );
        }
      } else {
        const m = record._swarm.metrics;
        console.log(
          `  - ${record.id.padEnd(22)} | sols=${m.rawSolutions}/${m.uniqueEffectiveSolutions} (${(m.solutionRatio * 100).toFixed(2)}% of ${m.totalPlacements}) | naive=${m.naiveCoverCount ?? '-'} nm=${m.nearMissCount} depth=${m.couplingDepth} ticks=${m.ticks} | ${m.eventsHit.join(',')}`
        );
      }
    });
  }

  if (write) {
    const outPath = path.resolve(process.cwd(), 'src/levels/ch3_candidates.json');
    fs.writeFileSync(outPath, JSON.stringify(allRecords, null, 2) + '\n', 'utf8');
    console.log(`\nWrote ${allRecords.length} candidates to ${outPath}`);
  }
}

main();
