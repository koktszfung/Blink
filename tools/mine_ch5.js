#!/usr/bin/env node
/**
 * BLINK— Chapter 5 (Double Blink) Procedural Level Miner & Candidate Exporter
 *
 * Usage:
 *   node tools/mine_ch5.js            # Certify all 15 procedurally mined finalists + write src/levels/ch5_candidates.json
 *   node tools/mine_ch5.js --discover # Run fresh seeded procedural discovery across all 5 slots and print top pools
 *
 * Uses ../src/engine.js and ../src/solver_core.js exclusively as single source of truth.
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
  formatAsciiBoard,
  getLegalScrapAnchors,
  solveLevel,
} from '../src/solver_core.js';

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

function popcount30(x) {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}

// ---------------------------------------------------------------------------
// Canonical Scrap Library (matching src/levels/campaign.json conventions)
// ---------------------------------------------------------------------------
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

function makeOpaqueScrap(shapeKey, idOverride = null) {
  return { id: idOverride || shapeKey, kind: 'opaque', shape: SHAPES[shapeKey].map((p) => [...p]) };
}

function makeGelScrap(kind, shapeKey, idOverride = null) {
  const prefix = kind === 'red' ? 'Red' : 'Blue';
  const idMap = {
    R2x2: `${prefix}2x2`,
    R2x3: `${prefix}2x3`,
    R3x2: `${prefix}3x2`,
    S3: `${prefix}3x3`,
    L3: `${prefix}L3`,
    L3_BR: `${prefix}L3`,
    L3_TL: `${prefix}L3_TL`,
    L3_TR: `${prefix}L3_TR`,
  };
  return {
    id: idOverride || idMap[shapeKey] || `${prefix}${shapeKey}`,
    kind,
    shape: SHAPES[shapeKey].map((p) => [...p]),
  };
}

// ---------------------------------------------------------------------------
// Precomputed Visibility Masks & Fast 2-Blink Forward Trajectory Harvester
// ---------------------------------------------------------------------------
const placementCache = new Map();

function getPrecomputedPlacements(rows, cols, scraps) {
  const key = `${rows}x${cols}|${scraps.map((s) => `${s.kind}:${JSON.stringify(s.shape)}`).join('|')}`;
  if (placementCache.has(key)) return placementCache.get(key);

  const dummyLevel = { rows, cols, scraps };
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(dummyLevel, s));
  const placements = [];
  const chosen = new Array(scraps.length);

  function dfs(idx) {
    if (idx === scraps.length) {
      const anchors = chosen.slice();
      const { grid } = computeVisibilityGrid(rows, cols, scraps, anchors);
      let maskBlack = 0;
      let maskRed = 0;
      let maskBlue = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const bit = 1 << (r * cols + c);
          const cell = grid[r][c];
          if (isArrowHidden(cell, 'black')) maskBlack |= bit;
          if (isArrowHidden(cell, 'red')) maskRed |= bit;
          if (isArrowHidden(cell, 'blue')) maskBlue |= bit;
        }
      }
      placements.push({ anchors, maskBlack, maskRed, maskBlue });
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

function anyArrowAwake(arrows, cols, p) {
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    const bit = 1 << (a.r * cols + a.c);
    if (a.color === 'red') {
      if (p.maskRed & bit) return true;
    } else if (a.color === 'blue') {
      if (p.maskBlue & bit) return true;
    } else if (p.maskBlack & bit) {
      return true;
    }
  }
  return false;
}

function arrowsToMask(arrows, cols) {
  let m = 0;
  for (let i = 0; i < arrows.length; i++) m |= 1 << (arrows[i].r * cols + arrows[i].c);
  return m;
}

function hashArrows(arrows) {
  let s = '';
  for (let i = 0; i < arrows.length; i++) {
    if (i > 0) s += '|';
    s += `${arrows[i].r},${arrows[i].c},${arrows[i].dir}`;
  }
  return s;
}

function maskToTargets(mask, cols) {
  const out = [];
  for (let idx = 0; idx < 30; idx++) {
    if (mask & (1 << idx)) out.push([Math.floor(idx / cols), idx % cols]);
  }
  return out;
}

function getSubsetsOfSize(bits, k) {
  const out = [];
  function rec(start, chosen, rem) {
    if (rem === 0) {
      out.push(chosen);
      return;
    }
    for (let i = start; i <= bits.length - rem; i++) {
      rec(i + 1, chosen | bits[i], rem - 1);
    }
  }
  rec(0, 0, k);
  return out;
}

function randomDistinctCells(rng, rows, cols, count) {
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) cells.push([r, c]);
  }
  return shuffle(rng, cells).slice(0, count);
}

/**
 * Forward-harvests all 2-blink settled outcomes for a board without targets,
 * then extracts every target subset with rawSolutions === 1, 0 1-blink bypasses,
 * and nearMissCount >= minNearMiss using 30-bit masks.
 */
export function harvestCandidates(baseLevel, { targetCounts, minNearMiss, filterRecord, filterTargetMask }) {
  const { rows, cols, arrows, scraps } = baseLevel;
  const placements = getPrecomputedPlacements(rows, cols, scraps);
  const initMask = arrowsToMask(arrows, cols);

  const b1WinMasks = [];
  const b1Frontier = new Map();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    if (!anyArrowAwake(arrows, cols, p)) continue;
    const res = simulateBlink(baseLevel, arrows, p.anchors, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks === 0) continue;

    const m = arrowsToMask(res.finalArrows, cols);
    b1WinMasks.push(m);

    const h = hashArrows(res.finalArrows);
    let bucket = b1Frontier.get(h);
    if (!bucket) {
      bucket = {
        arrows: res.finalArrows,
        mask: m,
        count: 0,
        sampleRes: res,
        samplePlacement: p.anchors,
      };
      b1Frontier.set(h, bucket);
    }
    bucket.count++;
  }

  if (b1Frontier.size === 0) return [];

  const b2Records = [];
  for (const b1 of b1Frontier.values()) {
    for (let j = 0; j < placements.length; j++) {
      const p = placements[j];
      if (!anyArrowAwake(b1.arrows, cols, p)) continue;
      const res = simulateBlink(baseLevel, b1.arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      b2Records.push({
        mask: arrowsToMask(res.finalArrows, cols),
        prefCount: b1.count,
        b1,
        b2Res: res,
        b2Placement: p.anchors,
      });
    }
  }

  if (b2Records.length === 0) return [];

  const seenTargetMasks = new Set();
  const hits = [];

  for (let rIdx = 0; rIdx < b2Records.length; rIdx++) {
    const rec = b2Records[rIdx];
    if (rec.prefCount !== 1) continue;

    const mergedEvents = new Set(rec.b1.sampleRes.events);
    for (const ev of rec.b2Res.events) mergedEvents.add(ev);
    if (filterRecord && !filterRecord(rec, mergedEvents, initMask)) continue;

    const bits = [];
    for (let idx = 0; idx < 30; idx++) {
      const b = 1 << idx;
      if (rec.mask & b) bits.push(b);
    }

    for (const k of targetCounts) {
      if (k > bits.length) continue;
      const subsets = getSubsetsOfSize(bits, k);
      for (const tMask of subsets) {
        if (seenTargetMasks.has(tMask)) continue;
        seenTargetMasks.add(tMask);

        if (filterTargetMask && !filterTargetMask(tMask, rec, initMask, cols, arrows)) continue;

        let bypassed = false;
        for (let b = 0; b < b1WinMasks.length; b++) {
          if ((b1WinMasks[b] & tMask) === tMask) {
            bypassed = true;
            break;
          }
        }
        if (bypassed) continue;

        let raw = 0;
        let nm = 0;
        for (let q = 0; q < b2Records.length; q++) {
          const other = b2Records[q];
          const inter = other.mask & tMask;
          if (inter === tMask) {
            raw += other.prefCount;
            if (raw > 1) break;
          } else if (popcount30(inter) === k - 1) {
            nm += other.prefCount;
          }
        }

        if (raw === 1 && nm >= minNearMiss) {
          hits.push({
            targets: maskToTargets(tMask, cols),
            tMask,
            nearMissEstimate: nm,
            rec,
            mergedEvents: Array.from(mergedEvents),
          });
        }
      }
    }
  }

  return hits;
}

// ---------------------------------------------------------------------------
// Deep Trace Inspector & Strict Slot-Specific Certification
// ---------------------------------------------------------------------------
function inspectWinningSim(level, sol) {
  const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const b1 = sim.blinkResults[0];
  const b2 = sim.blinkResults[1];

  const movedIds = new Set();
  const turnedIds = new Set();
  const ccwTurnedB1 = new Set();
  const ccwTurnedB2 = new Set();
  const eventArrowIds = new Set();
  const wallBounceCells = new Set();

  sim.blinkResults.forEach((br, bIdx) => {
    for (const f of br.frames || []) {
      for (const act of f.actions) {
        if (act.action === 'MOVE') movedIds.add(act.id);
        if (act.action === 'TURN') {
          turnedIds.add(act.id);
          if (act.turn === 'CCW') {
            if (bIdx === 0) ccwTurnedB1.add(act.id);
            else ccwTurnedB2.add(act.id);
          }
        }
      }
    }
    for (const ev of br.eventLog || []) {
      for (const aid of ev.arrows || []) eventArrowIds.add(aid);
      if (ev.event === 'WALL_BOUNCE' && ev.cell) {
        wallBounceCells.add(`${ev.cell[0]},${ev.cell[1]}`);
      }
    }
  });

  const allArrowsParticipate = level.arrows.every(
    (a) => movedIds.has(a.id) || turnedIds.has(a.id) || eventArrowIds.has(a.id)
  );
  const allWallsBounced = (level.walls || []).every(([r, c]) => wallBounceCells.has(`${r},${c}`));

  return {
    sim,
    b1,
    b2,
    movedIds,
    turnedIds,
    ccwTurnedB1,
    ccwTurnedB2,
    eventArrowIds,
    wallBounceCells,
    allArrowsParticipate,
    allWallsBounced,
  };
}

function assertInvariant(cond, msg) {
  if (!cond) throw new Error(`INVARIANT FAILED: ${msg}`);
}

/**
 * Fully certifies a candidate against official solveLevel() + evaluateAudit()
 * plus every slot-specific mathematical ablation and builds the export object.
 */
function certifyAndPackage(spec) {
  const { slot, builderPitch, level } = spec;

  assertInvariant(level.title.length <= 12, `${level.id}: title "${level.title}" > 12 chars`);
  assertInvariant(level.chapter === 5 && level.mode === 'standard' && level.blinks === 2, `${level.id}: invalid chapter/mode/blinks`);
  assertInvariant(level.requiredEvents.includes('MULTI_BLINK_REQUIRED'), `${level.id}: missing MULTI_BLINK_REQUIRED in requiredEvents`);

  const t0 = performance.now();
  const audit = solveLevel(level);
  const verifyMs = performance.now() - t0;
  const evalRes = evaluateAudit(level, audit);

  assertInvariant(evalRes.status === 'PASS' && evalRes.warnings.length === 0, `${level.id}: audit failed: ${evalRes.status} [${evalRes.warnings.join('; ')}]`);
  assertInvariant(audit.rawSolutions === 1 && audit.uniqueEffectiveSolutions === 1, `${level.id}: expected 1/1 sols, got ${audit.rawSolutions}/${audit.uniqueEffectiveSolutions}`);
  assertInvariant(audit.requiresMultiBlink && !audit.bypassesMultiBlink, `${level.id}: failed multi-blink ablation`);
  assertInvariant(audit.redundantPieces.length === 0, `${level.id}: redundant pieces [${audit.redundantPieces.join(',')}]`);
  assertInvariant(audit.missingRequiredEvents.length === 0 && audit.bypassedRequiredEvents.length === 0, `${level.id}: requiredEvents mismatch`);

  const sol = audit.effectiveSolutions[0];
  const info = inspectWinningSim(level, sol);
  assertInvariant(info.allArrowsParticipate, `${level.id}: dead decorative arrow detected`);
  assertInvariant(info.allWallsBounced, `${level.id}: unbounced wall detected`);

  const targetSet = new Set(level.targets.map(([r, c]) => `${r},${c}`));
  const initFilledTargets = level.arrows.filter((a) => targetSet.has(`${a.r},${a.c}`)).length;

  // Slot-specific mathematical certifications
  if (slot === 'ch5-waypoint') {
    assertInvariant(level.rows === 5 && level.cols === 5 && level.scraps.length === 1 && level.role === 'lesson', `${level.id}: waypoint geometry/role mismatch`);
    assertInvariant(initFilledTargets === 0, `${level.id}: waypoint must start with 0 filled targets`);
    assertInvariant(info.b1.filledTargets === 0, `${level.id}: waypoint Blink 1 must end with filledTargets === 0 (got ${info.b1.filledTargets})`);
    assertInvariant(
      audit.eventsHit.some((e) => ['STATUE_BOUNCE', 'WALL_BOUNCE', 'CLASH_CONVERGE', 'CLASH_HEAD_ON'].includes(e)),
      `${level.id}: waypoint missing core runtime interaction`
    );
    assertInvariant(verifyMs < 50, `${level.id}: waypoint solve time ${verifyMs.toFixed(1)}ms too slow`);
  } else if (slot === 'ch5-shutter') {
    assertInvariant(level.rows === 5 && level.cols === 6 && level.scraps.length === 1 && level.scraps[0].id === 'P3' && level.role === 'exercise', `${level.id}: shutter geometry/scrap mismatch`);
    assertInvariant(audit.eventsHit.includes('STATUE_BOUNCE'), `${level.id}: shutter missing STATUE_BOUNCE`);
    assertInvariant(audit.nearMissCount >= 6 && audit.solutionRatio <= 0.02, `${level.id}: shutter nearMiss=${audit.nearMissCount} ratio=${audit.solutionRatio}`);
    // Keyhole load-bearing ablation: replacing P3 with solid 3x3 MUST fail
    const solidSim = simulateLevel({ ...level, scraps: [makeOpaqueScrap('S3')] }, { blinkPlacements: sol.blinkPlacements });
    assertInvariant(!solidSim.won, `${level.id}: shutter keyhole ablation failed (solid S3 still wins)`);
    assertInvariant(verifyMs < 50, `${level.id}: shutter solve time ${verifyMs.toFixed(1)}ms too slow`);
  } else if (slot === 'ch5-windup') {
    assertInvariant(level.rows === 6 && level.cols === 5 && level.scraps.length === 1 && level.role === 'exercise', `${level.id}: windup geometry/role mismatch`);
    assertInvariant(audit.nearMissCount >= 6 && audit.solutionRatio <= 0.02, `${level.id}: windup nearMiss=${audit.nearMissCount} ratio=${audit.solutionRatio}`);
    assertInvariant(audit.eventsHit.length >= 3, `${level.id}: windup needs MULTI_BLINK_REQUIRED + >=2 runtime events`);
    assertInvariant(info.ccwTurnedB1.size > 0, `${level.id}: windup CCW arrow must turn CCW during Blink 1`);
    // Chirality ablation: flipping CCW -> CW MUST make level unsolvable
    const cwAudit = solveLevel({ ...level, arrows: level.arrows.map((a) => ({ ...a, turn: 'CW' })) });
    assertInvariant(cwAudit.rawSolutions === 0, `${level.id}: windup CW chirality ablation failed (${cwAudit.rawSolutions} CW sols)`);
    assertInvariant(verifyMs < 50, `${level.id}: windup solve time ${verifyMs.toFixed(1)}ms too slow`);
  } else if (slot === 'ch5-carousel') {
    assertInvariant(level.rows === 5 && level.cols === 6 && level.scraps.length === 1 && level.arrows.length === 3 && level.role === 'exercise', `${level.id}: carousel geometry/role mismatch`);
    assertInvariant(audit.nearMissCount >= 6 && audit.solutionRatio <= 0.02, `${level.id}: carousel nearMiss=${audit.nearMissCount} ratio=${audit.solutionRatio}`);
    assertInvariant(initFilledTargets >= 1 && initFilledTargets < level.targets.length, `${level.id}: carousel must start with 1-2 pre-filled targets`);
    // Explicit musical-chairs vacate + handoff check
    const preFilledArrows = level.arrows.filter((a) => targetSet.has(`${a.r},${a.c}`));
    const handoffs = preFilledArrows.filter((ia) => {
      const afterB1 = info.b1.finalArrows.find((a) => a.id === ia.id);
      const claimer = info.b2.finalArrows.find((a) => a.r === ia.r && a.c === ia.c);
      return (afterB1.r !== ia.r || afterB1.c !== ia.c) && claimer && claimer.id !== ia.id;
    });
    assertInvariant(handoffs.length >= 1, `${level.id}: carousel missing Blink 1 vacate + Blink 2 different-arrow claim`);
    assertInvariant(verifyMs < 50, `${level.id}: carousel solve time ${verifyMs.toFixed(1)}ms too slow`);
  } else if (slot === 'ch5-exposure') {
    assertInvariant(level.rows === 5 && level.cols === 5 && level.scraps.length === 2 && level.role === 'exercise', `${level.id}: exposure geometry/role mismatch`);
    const kinds = new Set(level.scraps.map((s) => s.kind));
    assertInvariant(kinds.has('red') && kinds.has('blue'), `${level.id}: exposure must have 1 red + 1 blue gel`);
    assertInvariant(
      audit.eventsHit.some((e) => ['OPAQUE_POCKET_WAKE', 'SHARED_GEL_STATUE', 'SINGLE_GEL_BRAKE_BLACK'].includes(e)),
      `${level.id}: exposure missing core optics event`
    );
    assertInvariant(audit.nearMissCount >= 10 && audit.solutionRatio <= 0.02, `${level.id}: exposure nearMiss=${audit.nearMissCount} ratio=${audit.solutionRatio}`);
    assertInvariant(verifyMs < 200, `${level.id}: exposure solve time ${verifyMs.toFixed(1)}ms exceeded 200ms cap`);
  }

  return {
    exported: {
      ...level,
      _swarm: {
        slot,
        builderPitch,
        metrics: {
          rawSolutions: audit.rawSolutions,
          uniqueEffectiveSolutions: audit.uniqueEffectiveSolutions,
          totalPlacements: audit.totalPlacements,
          solutionRatio: Number(audit.solutionRatio.toFixed(6)),
          naiveCoverCount: audit.naiveCoverCount,
          nearMissCount: audit.nearMissCount,
          couplingDepth: audit.couplingDepth,
          ticks: sol.ticks,
          eventsHit: audit.eventsHit,
        },
        placementText: sol.placementText,
        traceText: sol.traceText,
        asciiBoard: formatAsciiBoard(level),
      },
    },
    verifyMs,
  };
}

// ---------------------------------------------------------------------------
// 15 Procedurally Mined & Curated Chapter 5 Finalists (3 distinct per slot)
// Every board below was discovered by harvestCandidates() in our procedural passes.
// ---------------------------------------------------------------------------
const FINALIST_SPECS = [
  // ===================== SLOT 1: ch5-waypoint (Further Lesson, 5x5, 1 scrap) =====================
  {
    slot: 'ch5-waypoint',
    builderPitch:
      'Purest stepping-stone lesson (0 walls, 2 arrows, 1 target, L3): Blink 1 fills ZERO target rings—A walks down to blank cell [3,1] solely to build B’s turning post; Blink 2 bounces B off newly staged A onto [1,2].',
    level: {
      id: 'ch5-waypoint-a',
      chapter: 5,
      title: 'Waypoint',
      role: 'lesson',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[1, 2]],
      arrows: [
        { id: 'A', r: 1, c: 1, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'B', r: 3, c: 3, dir: 'L', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('L3')],
      intent:
        'Further Lesson (pure off-target stepping stone): Blink 1 moves A to blank cell [3,1] with 0 targets filled, solely to become a statue; Blink 2 reuses L3@[2,2] to bounce B off A onto the lone target [1,2].',
      expectedTrap:
        'Moving B first walks B straight past column 2 with no statue to turn it upward; stopping A at [2,1] leaves row 3 unobstructed.',
      requiredEvents: ['STATUE_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-waypoint',
    builderPitch:
      'Ultra-crisp 4-tick off-target alignment lesson (0 walls, 2 arrows, 2 targets, L3_TR): Blink 1 nudges B 1 cell onto blank cell [1,2] (0 targets filled!) purely to line up a Blink 2 diagonal converge clash that launches both arrows onto their targets.',
    level: {
      id: 'ch5-waypoint-b',
      chapter: 5,
      title: 'Waypoint',
      role: 'lesson',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 3], [1, 1]],
      arrows: [
        { id: 'A', r: 2, c: 3, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'B', r: 0, c: 2, dir: 'D', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('L3_TR')],
      intent:
        'Further Lesson (off-target timing/alignment staging): Blink 1 drops B 1 cell onto blank cell [1,2] (0 targets filled) to align diagonally with A; Blink 2 shifts L3_TR down 1 row so A and B converge-clash on [2,2], landing on [0,3] and [1,1].',
      expectedTrap:
        'Sending B all the way down to [2,2] on Blink 1 misses the diagonal timing and turns Blink 2 into a statue bounce instead of a mutual clash.',
      requiredEvents: ['CLASH_CONVERGE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-waypoint',
    builderPitch:
      'Axis-neutral S2 heading re-alignment lesson (1 wall, 2 arrows, 2 targets): Blink 1 bounces A off B onto blank cell [3,2] facing D (0 targets filled!); Blink 2 shifts S2 down-right to wake BOTH arrows at once—A wall-bounces off [4,2] onto [3,1] while B drops onto [4,3].',
    level: {
      id: 'ch5-waypoint-c',
      chapter: 5,
      title: 'Waypoint',
      role: 'lesson',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [[4, 2]],
      targets: [[3, 1], [4, 3]],
      arrows: [
        { id: 'A', r: 2, c: 2, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 3, dir: 'D', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('S2')],
      intent:
        'Further Lesson (off-target heading re-align): Blink 1 places S2@[1,1] to bounce A off frozen B@[2,3] onto blank waypoint [3,2] facing D (0 targets filled); Blink 2 slides S2@[2,2] to wake both arrows simultaneously—A wall-bounces off [4,2] to [3,1] while B steps to [4,3].',
      expectedTrap:
        'Waking B on Blink 1 removes A’s only turning statue and leaves A stranded moving right across row 2.',
      requiredEvents: ['STATUE_BOUNCE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },

  // ===================== SLOT 2: ch5-shutter (Exercise, 5x6, 1 P3 keyhole) =====================
  {
    slot: 'ch5-shutter',
    builderPitch:
      'Zero-wall dual-keyhole masterpiece (khUses=2, nm=21, depth=4): Blink 1 brakes B INSIDE empty keyhole [3,2]; Blink 2 shifts the keyhole to [2,3]—C early-freezes on [0,3], A+B converge-clash so B brakes inside keyhole [2,3] while A ricochets off C onto [1,5].',
    level: {
      id: 'ch5-shutter-a',
      chapter: 5,
      title: 'Shutter',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[0, 3], [1, 5]],
      arrows: [
        { id: 'A', r: 1, c: 4, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'B', r: 4, c: 2, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 1, c: 3, dir: 'U', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        'Double Blink + Peephole exercise (0 walls, both blinks use empty keyhole as internal brake): Blink 1 (P3@[2,1]) steps B into keyhole [3,2]; Blink 2 (P3@[1,2]) lets C early-freeze on [0,3] while A and B converge-clash on [1,2], braking B in keyhole [2,3] and bouncing A off C to [1,5].',
      expectedTrap:
        'Waking A and C on Blink 1 lands C on [0,3] temptingly (1 of 2) but pushes A off-target without B’s converge-clash turn.',
      requiredEvents: ['STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'CLASH_CONVERGE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-shutter',
    builderPitch:
      'Double-converge-clash keyhole choreography (1 wall, khUses=2, nm=15, depth=4): Blink 1 converge-clashes A+B so A brakes INSIDE keyhole [1,4] while B statue-bounces off C to [2,2]; Blink 2 wall-bounces B off [2,1] into a SECOND converge clash with A, sending A to [0,3] while B brakes inside keyhole [2,3].',
    level: {
      id: 'ch5-shutter-b',
      chapter: 5,
      title: 'Shutter',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[2, 1]],
      targets: [[0, 3], [3, 5]],
      arrows: [
        { id: 'A', r: 0, c: 5, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 3, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'C', r: 3, c: 4, dir: 'R', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        'Double Blink + Peephole exercise: Blink 1 (P3@[0,3]) converge-clashes A+B so A brakes in keyhole [1,4] while B bounces off C@[3,4] to [2,2]; Blink 2 (P3@[1,2]) wakes all three—C steps onto [3,5], B wall-bounces off [2,1] to converge-clash again with A, launching A onto [0,3] while B brakes in keyhole [2,3].',
      expectedTrap:
        'Moving C onto [3,5] during Blink 1 removes the statue B needs to reverse leftward toward wall [2,1].',
      requiredEvents: ['STATUE_BOUNCE', 'CLASH_CONVERGE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-shutter',
    builderPitch:
      'Visually magnetic twin-target overshoot decoy (1 wall, khUses=2, nm=12, depth=4): twin arrows B and C sit directly below twin targets [3,2],[3,3]. Blink 1 brakes C in keyhole [3,3] while B overshoots to the ceiling; Blink 2 brakes A in keyhole [1,3] so B wall-bounces off [0,2] and early-freeze ricochets off A straight back down onto [3,2].',
    level: {
      id: 'ch5-shutter-c',
      chapter: 5,
      title: 'Shutter',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[0, 2]],
      targets: [[3, 2], [3, 3]],
      arrows: [
        { id: 'A', r: 1, c: 4, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'B', r: 4, c: 2, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 4, c: 3, dir: 'U', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('P3')],
      intent:
        'Double Blink + Peephole overshoot exercise: Blink 1 (P3@[2,2]) brakes C inside keyhole [3,3] while B rides up the left rim to [1,2]; Blink 2 (P3@[0,2]) brakes A inside keyhole [1,3] as an early-freeze statue so B bounces off wall [0,2] and A, returning straight onto [3,2].',
      expectedTrap:
        'Trying to stop both B and C simultaneously on row 3 fails because P3’s 3x3 frame only has one keyhole, forcing B to overshoot and rebound.',
      requiredEvents: ['STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },

  // ===================== SLOT 3: ch5-windup (Exercise, 6x5, 1 scrap, CCW staging) =====================
  {
    slot: 'ch5-windup',
    builderPitch:
      'Zero-wall T4 CCW double-turn workout (strictCCW=true, nm=18, depth=4): Blink 1 wakes A(CCW) behind C so C early-freezes on [1,1] and A turns CCW (L->D) to stage at [2,2]; Blink 2 converge-clashes A(CCW) and B(CW) on [3,2], turning A CCW again out of the way while B drops onto [4,1].',
    level: {
      id: 'ch5-windup-a',
      chapter: 5,
      title: 'Windup',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[1, 1], [4, 1]],
      arrows: [
        { id: 'A', r: 1, c: 3, dir: 'L', turn: 'CCW', color: 'black' },
        { id: 'B', r: 3, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'C', r: 1, c: 2, dir: 'L', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('T4')],
      intent:
        'CCW Blink 1 staging exercise (0 walls): Blink 1 (T4@[0,2]) freezes C on [1,1] while CCW arrow A early-freeze bounces off C turning CCW (L->D) to stage at [2,2]; Blink 2 (T4@[2,1]) converge-clashes A and B on [3,2], deflecting B downward onto [4,1] while A turns CCW out to [2,3].',
      expectedTrap:
        'Expecting A to turn CW upward off C fails; waking B on Blink 1 sends B straight off the right side of the board with no clash partner.',
      requiredEvents: ['STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'CLASH_CONVERGE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-windup',
    builderPitch:
      'Zero-wall L3_TR double-clash 180° boomerang (strictCCW=true, nm=20, depth=3): Blink 1 walks CCW A right PAST target [4,2] to bounce CCW off C onto [3,2]; Blink 2 triggers TWO consecutive converge clashes with B, spinning A 180° CCW back onto [4,2] and B 180° CW back onto [2,0]!',
    level: {
      id: 'ch5-windup-b',
      chapter: 5,
      title: 'Windup',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 0], [4, 2]],
      arrows: [
        { id: 'A', r: 4, c: 1, dir: 'R', turn: 'CCW', color: 'black' },
        { id: 'B', r: 2, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'C', r: 4, c: 3, dir: 'D', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('L3_TR')],
      intent:
        'CCW Blink 1 staging exercise (0 walls): Blink 1 (L3_TR@[4,1]) drives CCW arrow A past target [4,2] to bounce CCW off C@[4,3] onto [3,2] facing U; Blink 2 (L3_TR@[2,1]) locks A(CCW) and B(CW) into a double converge clash that spins both 180° back onto [4,2] and [2,0].',
      expectedTrap:
        'Parking A directly on [4,2] on Blink 1 looks solved (1 of 2) but leaves B pointing right with no partner to reverse B toward [2,0].',
      requiredEvents: ['STATUE_BOUNCE', 'CLASH_CONVERGE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-windup',
    builderPitch:
      'Zero-wall axis-neutral S2 parallel descent + CCW split (strictCCW=true, nm=17, depth=4): Blink 1 parallel head-on clashes A(CCW) and B(CW) downward side-by-side to [2,2],[2,1]; Blink 2 wakes both so B drops to [3,1] while A bounces CCW off C@[3,2] right onto [2,3]—distinct inversion of Pendulum with 0 walls!',
    level: {
      id: 'ch5-windup-c',
      chapter: 5,
      title: 'Windup',
      role: 'exercise',
      mode: 'standard',
      rows: 6,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 3], [3, 1]],
      arrows: [
        { id: 'A', r: 0, c: 2, dir: 'L', turn: 'CCW', color: 'black' },
        { id: 'B', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'black' },
        { id: 'C', r: 3, c: 2, dir: 'L', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('S2')],
      intent:
        'CCW Blink 1 staging exercise (0 walls, axis-neutral S2): Blink 1 (S2@[0,1]) parallel head-on clashes A(CCW) and B(CW) so both descend in tandem to [2,2] and [2,1]; Blink 2 (S2@[1,1]) drops B onto [3,1] while A bounces CCW (D->R) off frozen statue C@[3,2] onto [2,3].',
      expectedTrap:
        'Covering row 3 on Blink 2 wakes C and removes the statue A needs to veer right onto [2,3].',
      requiredEvents: ['CLASH_HEAD_ON', 'CLASH_PARALLEL', 'STATUE_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },

  // ===================== SLOT 4: ch5-carousel (Exercise, 5x6, 1 scrap, 3-arrow vacate) =====================
  {
    slot: 'ch5-carousel',
    builderPitch:
      'Zero-wall axis-neutral S2 three-arrow chain-block carousel (nm=6, depth=4, all 3 move!): Blink 1 vacates pre-filled B from [2,0] while staging A at [1,1]; Blink 2 wakes ALL THREE inside S2@[0,0] for a simultaneous converge-clash + chain-block turn—A early-freezes on [1,2], C claims B’s vacated [2,0], and B ricochets off A onto [2,1]!',
    level: {
      id: 'ch5-carousel-a',
      chapter: 5,
      title: 'Carousel',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[1, 2], [2, 0], [2, 1]],
      arrows: [
        { id: 'A', r: 3, c: 1, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 0, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('S2')],
      intent:
        '3-arrow vacate musical-chairs exercise (0 walls, axis-neutral S2): B starts pre-filled on [2,0]. Blink 1 (S2@[2,0]) vacates B to [1,0] and lifts A to [1,1]; Blink 2 (S2@[0,0]) triggers a 3-arrow converge-clash chain block so A early-freezes on [1,2], C drops into B’s vacated [2,0], and B bounces off A onto [2,1].',
      expectedTrap:
        'Leaving B parked on [2,0] traps C gliding across row 0 with no way to reach [2,1] or turn downward.',
      requiredEvents: ['CLASH_CONVERGE', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-carousel',
    builderPitch:
      'Zero-wall axis-neutral Plus clash-vacate relay (nm=8, depth=3, all 3 move!): A starts pre-filled on [3,2] nose-to-nose with C. Blink 1 head-on clashes A+C so A vacates [3,2] onto [3,0] while C claims [4,3] as a statue; Blink 2 shifts Plus to bounce B off newly parked C straight into A’s vacated [3,2].',
    level: {
      id: 'ch5-carousel-b',
      chapter: 5,
      title: 'Carousel',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [],
      targets: [[3, 0], [3, 2], [4, 3]],
      arrows: [
        { id: 'A', r: 3, c: 2, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 3, dir: 'D', turn: 'CW', color: 'black' },
        { id: 'C', r: 4, c: 2, dir: 'U', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('Plus')],
      intent:
        '3-arrow vacate exercise (0 walls, axis-neutral Plus): A starts pre-filled on [3,2]. Blink 1 (Plus@[2,1]) head-on clashes A and C so A vacates [3,2] leftward to [3,0] while C lands on [4,3] as a statue; Blink 2 (Plus@[1,2]) bounces B off C straight into A’s vacated target [3,2].',
      expectedTrap:
        'Trying to preserve A on [3,2] leaves B dropping straight onto [4,3] with no arrow able to reach [3,0].',
      requiredEvents: ['CLASH_HEAD_ON', 'STATUE_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },
  {
    slot: 'ch5-carousel',
    builderPitch:
      '2-of-3 pre-filled 270° pinball vacate loop (T4_L, 1 wall, nm=10, depth=3): A@[2,2] and B@[2,4] both start on targets! Blink 1 sends A on a wild 3-bounce loop off C, frozen B, and wall [3,3]—shooting RIGHT BACK through [2,2] to vacate onto [2,1]; Blink 2 drops C straight into A’s vacated [2,2].',
    level: {
      id: 'ch5-carousel-c',
      chapter: 5,
      title: 'Carousel',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls: [[3, 3]],
      targets: [[2, 1], [2, 2], [2, 4]],
      arrows: [
        { id: 'A', r: 2, c: 2, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'B', r: 2, c: 4, dir: 'U', turn: 'CW', color: 'black' },
        { id: 'C', r: 1, c: 2, dir: 'D', turn: 'CW', color: 'black' },
      ],
      scraps: [makeOpaqueScrap('T4_L')],
      intent:
        '3-arrow vacate exercise (2 of 3 targets pre-filled: A@[2,2] and B@[2,4]): Blink 1 (T4_L@[1,2]) wakes only A to bounce off C@[1,2], frozen B@[2,4], and wall [3,3], looping 270° back through [2,2] to vacate onto [2,1]; Blink 2 (T4_L@[0,2]) drops C directly into A’s vacated target [2,2].',
      expectedTrap:
        'Waking C on Blink 1 bounces C off A instead of letting A use C as its first corner post, stranding [2,1] empty.',
      requiredEvents: ['STATUE_BOUNCE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED'],
    },
  },

  // ===================== SLOT 5: ch5-exposure (Exercise, 5x5, 2 gels: Red + Blue) =====================
  {
    slot: 'ch5-exposure',
    builderPitch:
      'Cleanest 2-arrow (K1+R1) Double Blink + Optics warmup (0 walls, Red2x3+BlueL3, nm=17, depth=5, <35ms): Blink 1 vacates R1 onto [4,1] while K1 wakes in the opaque pocket and brakes under Red-only [4,2]; Blink 2 leaves Red parked and swings ONLY Blue over [4,1],[4,2]—Blue-only freezes R1 as a statue while K1 bounces off R1 to [2,2]!',
    level: {
      id: 'ch5-exposure-a',
      chapter: 5,
      title: 'Exposure',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[2, 2], [4, 1]],
      arrows: [
        { id: 'K1', r: 4, c: 4, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'R1', r: 4, c: 2, dir: 'L', turn: 'CW', color: 'red' },
      ],
      scraps: [makeGelScrap('red', 'R2x3'), makeGelScrap('blue', 'L3_BR')],
      intent:
        'Double Blink + Optics warmup (0 walls, 2 arrows): Blink 1 (Red2x3@[3,2], BlueL3@[3,3]) sends R1 onto [4,1] under Red-only while K1 wakes in the overlap and brakes on Red-only [4,2]; Blink 2 keeps Red2x3@[3,2] fixed and swings BlueL3@[3,1] so Blue-only freezes R1 as a statue while K1 bounces off R1 up to [2,2].',
      expectedTrap:
        'Sliding Red2x3 left on Blink 2 wakes R1 off its solved target [4,1] instead of keeping R1 frozen under Blue-only as K1’s turning statue.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch5-exposure',
    builderPitch:
      'Pure Red+Blue chromatic duet—zero black arrows, zero walls (RedL3+Blue2x3, nm=511, depth=5, <35ms): Blink 1 climbs column 0 in staggered gels; Blink 2 stacks gels over BOTH arrows (dual-color OPAQUE_POCKET_WAKE!) so B1 early-freezes on [0,0] while R1 bounces off B1 and brakes under Blue-only target [1,1].',
    level: {
      id: 'ch5-exposure-b',
      chapter: 5,
      title: 'Exposure',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 0], [1, 1]],
      arrows: [
        { id: 'R1', r: 4, c: 0, dir: 'U', turn: 'CW', color: 'red' },
        { id: 'B1', r: 3, c: 0, dir: 'U', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'L3'), makeGelScrap('blue', 'R2x3')],
      intent:
        'Double Blink + Optics warmup (0 walls, Red+Blue duet): Blink 1 (RedL3@[3,0], Blue2x3@[2,0]) advances R1 to Blue-only [2,0] and B1 to [1,0]; Blink 2 (RedL3@[1,0], Blue2x3@[1,0]) wakes both together in the shared opaque pocket so B1 early-freezes on [0,0] while R1 bounces off B1 and brakes under Blue-only [1,1].',
      expectedTrap:
        'Assuming R1 cannot brake on [1,1] while Blue2x3 covers it, or failing to align both gels on Blink 2 to create the shared opaque pocket.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'EARLY_FREEZE_STATUE',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
  {
    slot: 'ch5-exposure',
    builderPitch:
      'Separate-then-stack 3-color bridge directly into Crosshair (0 walls, Red3x3+Blue2x2, K1+R1+B1, nm=566, depth=5, <30ms): Blink 1 keeps gels SEPARATE—Blue delivers B1 to [0,2] while Red stages R1 onto blank corner [4,0] as a statue; Blink 2 STACKS Red+Blue over K1 to bounce off newly staged R1 and brake under Red-only [2,1].',
    level: {
      id: 'ch5-exposure-c',
      chapter: 5,
      title: 'Exposure',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 5,
      blinks: 2,
      walls: [],
      targets: [[0, 2], [2, 1]],
      arrows: [
        { id: 'K1', r: 4, c: 2, dir: 'L', turn: 'CW', color: 'black' },
        { id: 'R1', r: 1, c: 0, dir: 'D', turn: 'CW', color: 'red' },
        { id: 'B1', r: 0, c: 4, dir: 'L', turn: 'CW', color: 'blue' },
      ],
      scraps: [makeGelScrap('red', 'S3'), makeGelScrap('blue', 'R2x2')],
      intent:
        'Double Blink + Optics warmup (0 walls, separate-then-stack): Blink 1 keeps Red3x3@[1,0] and Blue2x2@[0,3] separate—B1 claims [0,2] while R1 stages at blank corner [4,0] as a statue; Blink 2 stacks Red3x3@[2,1] and Blue2x2@[3,1] to wake K1, bounce off R1@[4,0], and brake K1 under Red-only target [2,1].',
      expectedTrap:
        'Overlapping gels on Blink 1 wakes K1 before R1 reaches [4,0], sending K1 off the left edge; covering [2,1] with Blue2x2 on Blink 2 makes K1 overshoot.',
      requiredEvents: [
        'OPAQUE_POCKET_WAKE',
        'SINGLE_GEL_BRAKE_BLACK',
        'STATUE_BOUNCE',
        'OVERLAP_REQUIRED',
        'MULTI_BLINK_REQUIRED',
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// Exact Critic B Adversarial Metrics Evaluator (Round 3 Quality Gates)
// ---------------------------------------------------------------------------
function countSilentChainBlocks(sim) {
  let count = 0;
  for (const br of sim.blinkResults || []) {
    for (const f of br.frames || []) {
      const tickEvs = (br.eventLog || []).filter((e) => e.tick === f.tick);
      for (const act of f.actions) {
        if (act.action !== 'TURN') continue;
        const explained = tickEvs.some((ev) => {
          if (ev.event === 'WALL_BOUNCE') return ev.arrows[0] === act.id;
          if (ev.event === 'STATUE_BOUNCE') return ev.arrows[0] === act.id;
          if (ev.event === 'CLASH_HEAD_ON') return ev.arrows.includes(act.id);
          if (ev.event === 'CLASH_CONVERGE') return ev.arrows.includes(act.id);
          return false;
        });
        if (!explained) count++;
      }
    }
  }
  return count;
}

function hasKissingArrows(arrows) {
  const vec = { U: [-1, 0], R: [0, 1], D: [1, 0], L: [0, -1] };
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    const [dr, dc] = vec[a.dir];
    for (let j = i + 1; j < arrows.length; j++) {
      const b = arrows[j];
      const [br, bc] = vec[b.dir];
      if (a.r + dr === b.r && a.c + dc === b.c && b.r + br === a.r && b.c + bc === a.c) {
        return true;
      }
    }
  }
  return false;
}

function computeAdversarialMetrics(level, audit) {
  const sol = audit.effectiveSolutions[0];
  const sim = simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
  const silentChainBlocks = countSilentChainBlocks(sim);

  const placements = getPrecomputedPlacements(level.rows, level.cols, level.scraps);
  const arrows = level.arrows;
  const targets = level.targets;
  const tMask = targets.reduce((m, [r, c]) => m | (1 << (r * level.cols + c)), 0);

  // Blink 1 full analysis: uniqB1States, b1ExactWake, perScrapPin
  const winB1Anchors = sol.blinkPlacements[0];
  const { grid: winB1Grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, winB1Anchors);
  let winB1WakeMask = 0;
  const winB1WakeArrows = [];
  for (let i = 0; i < arrows.length; i++) {
    const a = arrows[i];
    if (isArrowHidden(winB1Grid[a.r][a.c], a.color)) {
      winB1WakeMask |= 1 << i;
      winB1WakeArrows.push(a);
    }
  }

  // Per-scrap pin in Blink 1 (how many legal anchors of each scrap cover its required Blink-1 waking arrows)
  const perScrapPin = level.scraps.map((scrap) => {
    const anchors = getLegalScrapAnchors(level, scrap);
    const reqArrows = winB1WakeArrows.filter((a) => {
      if (scrap.kind === 'opaque') return true;
      if (scrap.kind === 'red') return a.color === 'red' || a.color === 'black';
      if (scrap.kind === 'blue') return a.color === 'blue' || a.color === 'black';
      return false;
    });
    if (reqArrows.length === 0) return anchors.length;
    let valid = 0;
    for (const [ar, ac] of anchors) {
      const covered = new Set(scrap.shape.map(([dr, dc]) => `${ar + dr},${ac + dc}`));
      if (reqArrows.every((a) => covered.has(`${a.r},${a.c}`))) valid++;
    }
    return valid;
  });

  // Also check single-arrow pin for EVERY arrow covered by each scrap in Blink 1
  const minSingleArrowPin = level.scraps.reduce((minP, scrap, sIdx) => {
    const anchors = getLegalScrapAnchors(level, scrap);
    const [war, wac] = winB1Anchors[sIdx];
    const winCovered = new Set(scrap.shape.map(([dr, dc]) => `${war + dr},${wac + dc}`));
    let localMin = minP;
    for (const a of winB1WakeArrows) {
      if (!winCovered.has(`${a.r},${a.c}`)) continue;
      let cnt = 0;
      for (const [ar, ac] of anchors) {
        if (scrap.shape.some(([dr, dc]) => ar + dr === a.r && ac + dc === a.c)) cnt++;
      }
      if (cnt < localMin) localMin = cnt;
    }
    return localMin;
  }, Infinity);

  let b1ExactWake = 0;
  const b1Frontier = new Map();
  for (const p of placements) {
    let wMask = 0;
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      const bit = 1 << (a.r * level.cols + a.c);
      const hid =
        a.color === 'red' ? (p.maskRed & bit) !== 0 :
        a.color === 'blue' ? (p.maskBlue & bit) !== 0 :
        (p.maskBlack & bit) !== 0;
      if (hid) wMask |= 1 << i;
    }
    if (wMask === winB1WakeMask) b1ExactWake++;
    if (wMask === 0) continue;

    const res = simulateBlink(level, arrows, p.anchors, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks === 0) continue;
    const h = hashArrows(res.finalArrows);
    let bucket = b1Frontier.get(h);
    if (!bucket) {
      bucket = { arrows: res.finalArrows, b1Filled: res.filledTargets, count: 0 };
      b1Frontier.set(h, bucket);
    }
    bucket.count++;
  }

  // Blink 2 near-miss decomposition: uniqEnd, uniqEndPos, freshNearMiss, fromB1Already
  const nmStateSet = new Set();
  const nmPosSet = new Set();
  let nmTotal = 0;
  let freshNearMiss = 0;
  let fromB1Already = 0;

  for (const b1 of b1Frontier.values()) {
    for (const p of placements) {
      if (!anyArrowAwake(b1.arrows, level.cols, p)) continue;
      const res = simulateBlink(level, b1.arrows, p.anchors, { recordFrames: false });
      if (res.status !== 'SETTLED' || res.ticks === 0) continue;
      if (!res.won && res.filledTargets === targets.length - 1) {
        nmTotal += b1.count;
        nmStateSet.add(hashArrows(res.finalArrows));
        nmPosSet.add(
          res.finalArrows
            .map((a) => `${a.r},${a.c}`)
            .sort()
            .join('|')
        );
        if (b1.b1Filled < targets.length - 1) freshNearMiss += b1.count;
        else fromB1Already += b1.count;
      }
    }
  }

  return {
    silentChainBlocks,
    uniqB1States: b1Frontier.size,
    b1ExactWake,
    perScrapPin,
    minSingleArrowPin,
    nmTotal,
    uniqEnd: nmStateSet.size,
    uniqEndPos: nmPosSet.size,
    freshNearMiss,
    fromB1Already,
    b1Ticks: sim.blinkResults[0].ticks,
    b2Ticks: sim.blinkResults[1].ticks,
    b1Events: sim.blinkResults[0].events,
    b2Events: sim.blinkResults[1].events,
  };
}

// ---------------------------------------------------------------------------
// Round 3 Procedural Miner 1: ch5-carousel-d/e/f (5x6, 1 scrap, 3-arrow musical chairs)
// ---------------------------------------------------------------------------
function mineCarouselR3() {
  console.log('\n=== ROUND 3 MINER: ch5-carousel-d/e/f (5x6, 1 scrap, all 3 move, balanced B1 & B2) ===');
  const rng = mulberry32(20261231);
  // Strictly >= 15 anchors on 5x6 so solutionRatio <= 0.5%!
  const scraps = ['S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'H3', 'V3', 'H2', 'V2'];
  const pool = [];
  const seen = new Set();

  for (let t = 0; t < 55000 && pool.length < 40; t++) {
    const scrapId = pick(rng, scraps);
    const scrap = makeOpaqueScrap(scrapId);
    const wallsN = t % 3 === 0 ? 1 : 0;
    const pts = randomDistinctCells(rng, 5, 6, wallsN + 3);
    const walls = pts.slice(0, wallsN);
    const arrows = pts.slice(wallsN).map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: 'CW',
      color: 'black',
    }));

    // Ban nose-to-nose kissing arrows!
    if (hasKissingArrows(arrows)) continue;

    const base = {
      id: 'ch5-carousel-r3-tmp',
      chapter: 5,
      title: 'Carousel',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps: [scrap],
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const hits = harvestCandidates(base, {
      targetCounts: [3],
      minNearMiss: 12,
      filterRecord: (rec) => {
        // BOTH blinks MUST have ticks >= 2 AND >= 1 causal event!
        if (rec.b1.sampleRes.ticks < 2 || rec.b2Res.ticks < 2) return false;
        if (rec.b1.sampleRes.events.length === 0 || rec.b2Res.events.length === 0) return false;
        const tot = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
        if (tot < 5 || tot > 12) return false;
        return true;
      },
      filterTargetMask: (tMask, rec, initMask, cols, initArrows) => {
        const pre = popcount30(initMask & tMask);
        if (pre < 1 || pre >= 3) return false;
        const b1Arrows = rec.b1.arrows;
        const b2Arrows = rec.b2Res.finalArrows;
        // Require at least 1 pre-filled target vacated on B1 & claimed by a DIFFERENT arrow on B2
        for (let i = 0; i < initArrows.length; i++) {
          const ia = initArrows[i];
          if (!(tMask & (1 << (ia.r * cols + ia.c)))) continue;
          if (b1Arrows[i].r === ia.r && b1Arrows[i].c === ia.c) continue;
          const claimer = b2Arrows.find((a) => a.r === ia.r && a.c === ia.c);
          if (claimer && claimer.id !== ia.id) return true;
        }
        return false;
      },
    });

    for (const h of hits) {
      const draft = { ...base, targets: h.targets };
      const t0 = performance.now();
      const audit = solveLevel(draft);
      const ms = performance.now() - t0;
      if (ms > 50 || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.bypassesMultiBlink || !audit.requiresMultiBlink) continue;
      if (audit.redundantPieces.length > 0 || audit.solutionRatio > 0.005) continue;
      if (audit.nearMissCount < 12) continue;

      const reqEvents = Array.from(new Set([...audit.eventsHit]));
      const level = { ...draft, requiredEvents: reqEvents };
      const evalRes = evaluateAudit(level, { ...audit, missingRequiredEvents: [], bypassedRequiredEvents: [] });
      if (evalRes.status !== 'PASS' || evalRes.warnings.length > 0) continue;

      const sol = audit.effectiveSolutions[0];
      const info = inspectWinningSim(level, sol);
      // ALL 3 arrows MUST move (zero permanently static statues!)
      if (info.movedIds.size !== 3) continue;
      if (!info.allWallsBounced) continue;
      if (info.b1.ticks < 2 || info.b2.ticks < 2) continue;
      if (info.b1.events.length === 0 || info.b2.events.length === 0) continue;

      const adv = computeAdversarialMetrics(level, audit);
      if (adv.silentChainBlocks > 0) continue;
      if (adv.uniqEnd < 5 || adv.uniqEndPos < 5) continue;
      if (adv.uniqB1States < 6) continue;
      if (adv.freshNearMiss < 4) continue;

      // Exact handoffs & preFilled count
      const targetSet = new Set(level.targets.map(([r, c]) => `${r},${c}`));
      const preFilled = level.arrows.filter((a) => targetSet.has(`${a.r},${a.c}`));
      const handoffs = [];
      for (const ia of preFilled) {
        const afterB1 = info.b1.finalArrows.find((a) => a.id === ia.id);
        const claimer = info.b2.finalArrows.find((a) => a.r === ia.r && a.c === ia.c);
        if ((afterB1.r !== ia.r || afterB1.c !== ia.c) && claimer && claimer.id !== ia.id) {
          handoffs.push({ cell: [ia.r, ia.c], vacatedBy: ia.id, claimedBy: claimer.id });
        }
      }
      if (handoffs.length === 0) continue;

      const sig = `w${wallsN}|${scrapId}|pre${preFilled.length}|ho${handoffs.length}|b1:${info.b1.events.sort().join('+')}|b2:${info.b2.events.sort().join('+')}`;
      if (seen.has(sig)) continue;
      seen.add(sig);

      pool.push({ level, audit, sol, info, adv, ms, scrapId, preFilledCount: preFilled.length, handoffs });
      break;
    }
  }

  console.log(`Found ${pool.length} Round-3-certified ch5-carousel candidates!`);
  const sorted = [...pool].sort(
    (a, b) =>
      (b.preFilledCount === 2 ? 20 : 0) - (a.preFilledCount === 2 ? 20 : 0) ||
      b.adv.uniqEndPos - a.adv.uniqEndPos ||
      b.adv.uniqB1States - a.adv.uniqB1States ||
      b.audit.nearMissCount - a.audit.nearMissCount
  );
  for (let i = 0; i < Math.min(sorted.length, 18); i++) {
    const x = sorted[i];
    console.log(
      `[${i}] scrap=${x.scrapId} w=${x.level.walls.length} pre=${x.preFilledCount} ho=${JSON.stringify(x.handoffs)} | ratio=${(x.audit.solutionRatio * 100).toFixed(2)}% nm=${x.audit.nearMissCount} uniqEnd=${x.adv.uniqEnd}/${x.adv.uniqEndPos} fresh=${x.adv.freshNearMiss} uniqB1=${x.adv.uniqB1States} | ticks=${x.adv.b1Ticks}+${x.adv.b2Ticks} depth=${x.audit.couplingDepth} ms=${x.ms.toFixed(1)}`
    );
    console.log(`    b1Ev=[${x.adv.b1Events.join(',')}] b2Ev=[${x.adv.b2Events.join(',')}]`);
    console.log(`    place: ${x.sol.placementText}`);
    console.log(`    trace: ${x.sol.traceText}`);
    console.log(`    walls=${JSON.stringify(x.level.walls)} targets=${JSON.stringify(x.level.targets)} arrows=${JSON.stringify(x.level.arrows)}`);
  }
  return sorted;
}

// ---------------------------------------------------------------------------
// Round 3 Procedural Miner 2: ch5-exposure-d/e/f (5x5, 2 compact gels, K1 + color)
// ---------------------------------------------------------------------------
function mineExposureR3() {
  console.log('\n=== ROUND 3 MINER: ch5-exposure-d/e/f (5x5, 2 compact gels area 3-4, >=12 anchors, K1 + color) ===');
  const rng = mulberry32(20261232);
  // Compact shapes ONLY: area 3..4, >= 12 legal anchors on 5x5!
  const compactShapes = ['S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'H3', 'V3'];
  const corners = new Set(['0,0', '0,4', '4,0', '4,4']);
  const nonCornerCells = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (!corners.has(`${r},${c}`)) nonCornerCells.push([r, c]);
    }
  }

  const configs = [
    { colors: ['black', 'red'], targetCounts: [2], wallsN: 0, trials: 1800, tag: '2a-KR-nowall' },
    { colors: ['black', 'blue'], targetCounts: [2], wallsN: 0, trials: 1800, tag: '2a-KB-nowall' },
    { colors: ['black', 'red', 'blue'], targetCounts: [2, 3], wallsN: 0, trials: 1800, tag: '3a-KRB-nowall' },
    { colors: ['black', 'red'], targetCounts: [2], wallsN: 1, trials: 1200, tag: '2a-KR-1wall' },
    { colors: ['black', 'red', 'blue'], targetCounts: [2, 3], wallsN: 1, trials: 1200, tag: '3a-KRB-1wall' },
  ];

  const pool = [];
  const seen = new Set();
  const opticalEvents = new Set(['OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK', 'SHARED_GEL_STATUE']);
  const spatialEvents = new Set(['STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'SHARED_GEL_STATUE', 'CLASH_CONVERGE', 'CLASH_HEAD_ON', 'WALL_BOUNCE']);

  for (const cfg of configs) {
    let foundTag = 0;
    for (let t = 0; t < cfg.trials && foundTag < 10; t++) {
      const rk = pick(rng, compactShapes);
      const bk = pick(rng, compactShapes);
      const redScrap = makeGelScrap('red', rk);
      const blueScrap = makeGelScrap('blue', bk);
      // Quick pre-check: avoid huge pair > 60k if both 16-anchor? Actually 16x16=256 is still <150ms, let's check runtime strictly!
      const pts = shuffle(rng, nonCornerCells).slice(0, cfg.wallsN + cfg.colors.length);
      const walls = pts.slice(0, cfg.wallsN);
      const arrows = pts.slice(cfg.wallsN).map(([r, c], i) => {
        const color = cfg.colors[i];
        return {
          id: color === 'black' ? 'K1' : color === 'red' ? 'R1' : 'B1',
          r,
          c,
          dir: pick(rng, DIRS),
          turn: 'CW',
          color,
        };
      });

      const base = {
        id: 'ch5-exposure-r3-tmp',
        chapter: 5,
        title: 'Exposure',
        role: 'exercise',
        mode: 'standard',
        rows: 5,
        cols: 5,
        blinks: 2,
        walls,
        targets: [],
        arrows,
        scraps: [redScrap, blueScrap],
        intent: '',
        expectedTrap: '',
        requiredEvents: [],
      };

      const hits = harvestCandidates(base, {
        targetCounts: cfg.targetCounts,
        minNearMiss: 10,
        filterRecord: (rec, mergedEvents) => {
          // BOTH Blink 1 and Blink 2 must have ticks >= 2 and >= 1 causal/optical event!
          if (rec.b1.sampleRes.ticks < 2 || rec.b2Res.ticks < 2) return false;
          if (rec.b1.sampleRes.events.length === 0 || rec.b2Res.events.length === 0) return false;
          // Require BOTH an optics event AND a spatial bounce/clash interaction!
          let hasOpt = false;
          let hasSpa = false;
          for (const e of mergedEvents) {
            if (opticalEvents.has(e)) hasOpt = true;
            if (spatialEvents.has(e)) hasSpa = true;
          }
          if (!hasOpt || !hasSpa) return false;
          const tot = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
          if (tot < 4 || tot > 10) return false;
          return true;
        },
        filterTargetMask: (tMask, rec, initMask) => (initMask & tMask) === 0,
      });

      for (const h of hits) {
        // Fast anti-junk check on near-miss count
        if (h.nearMissEstimate > 190) continue;

        const draft = { ...base, targets: h.targets };
        const t0 = performance.now();
        const audit = solveLevel(draft);
        const ms = performance.now() - t0;
        if (ms > 195 || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
        if (audit.bypassesMultiBlink || !audit.requiresMultiBlink) continue;
        if (audit.redundantPieces.length > 0 || audit.solutionRatio > 0.02) continue;
        if (audit.nearMissCount < 10 || audit.nearMissCount > 190) continue;
        if (audit.couplingDepth > 6) continue;

        const level = { ...draft, requiredEvents: Array.from(new Set([...audit.eventsHit])) };
        const evalRes = evaluateAudit(level, { ...audit, missingRequiredEvents: [], bypassedRequiredEvents: [] });
        if (evalRes.status !== 'PASS' || evalRes.warnings.length > 0) continue;

        const sol = audit.effectiveSolutions[0];
        const info = inspectWinningSim(level, sol);
        if (!info.allArrowsParticipate || !info.allWallsBounced) continue;
        if (info.b1.ticks < 2 || info.b2.ticks < 2) continue;
        if (info.b1.events.length === 0 || info.b2.events.length === 0) continue;

        // Every arrow that moves must not be a decoupled 1-step filler peg!
        // Require every arrow to either interact in eventLog OR share/cross a cell with another arrow
        const adv = computeAdversarialMetrics(level, audit);
        if (adv.silentChainBlocks > 0) continue;
        if (adv.perScrapPin.some((p) => p < 2)) continue;
        if (adv.minSingleArrowPin < 2) continue;
        if (adv.b1ExactWake < 4) continue;
        if (adv.uniqB1States < 6) continue;
        if (adv.uniqEnd < 5 || adv.uniqEndPos < 5) continue;
        if (adv.freshNearMiss < 3) continue;

        const sig = `${cfg.tag}|${rk}+${bk}|b1:${info.b1.events.sort().join('+')}|b2:${info.b2.events.sort().join('+')}`;
        if (seen.has(sig)) continue;
        seen.add(sig);

        pool.push({ level, audit, sol, info, adv, ms, tag: cfg.tag, rk, bk });
        foundTag++;
        break;
      }
    }
  }

  console.log(`Found ${pool.length} Round-3-certified ch5-exposure candidates!`);
  const sorted = [...pool].sort(
    (a, b) =>
      (b.level.walls.length === 0 ? 15 : 0) - (a.level.walls.length === 0 ? 15 : 0) ||
      (b.audit.eventsHit.includes('SHARED_GEL_STATUE') ? 20 : 0) - (a.audit.eventsHit.includes('SHARED_GEL_STATUE') ? 20 : 0) ||
      b.adv.freshNearMiss - a.adv.freshNearMiss ||
      b.adv.uniqEndPos - a.adv.uniqEndPos
  );
  for (let i = 0; i < Math.min(sorted.length, 18); i++) {
    const x = sorted[i];
    console.log(
      `[${i}] ${x.tag} gels=${x.level.scraps[0].id}(${x.rk})+${x.level.scraps[1].id}(${x.bk}) | pin=[${x.adv.perScrapPin.join(',')}] exactWake=${x.adv.b1ExactWake} uniqB1=${x.adv.uniqB1States} | nm=${x.audit.nearMissCount} uniqEnd=${x.adv.uniqEnd}/${x.adv.uniqEndPos} fresh=${x.adv.freshNearMiss} | ticks=${x.adv.b1Ticks}+${x.adv.b2Ticks} depth=${x.audit.couplingDepth} ms=${x.ms.toFixed(1)}`
    );
    console.log(`    b1Ev=[${x.adv.b1Events.join(',')}] b2Ev=[${x.adv.b2Events.join(',')}]`);
    console.log(`    place: ${x.sol.placementText}`);
    console.log(`    trace: ${x.sol.traceText}`);
    console.log(`    walls=${JSON.stringify(x.level.walls)} targets=${JSON.stringify(x.level.targets)} arrows=${JSON.stringify(x.level.arrows)}`);
  }
  return sorted;
}

// ---------------------------------------------------------------------------
// Extra Round 3 Targeted Search for 3rd Distinct Slot Candidates (--mine-r3-extra)
// ---------------------------------------------------------------------------
function mineCarouselR3Extra() {
  console.log('\n=== EXTRA R3 CAROUSEL (non-S2/non-T4 scraps: L3*, H3, V3, T4_D/L/R, H2, V2) ===');
  const rng = mulberry32(20269901);
  const scraps = ['L3', 'L3_TL', 'L3_TR', 'L3_BR', 'H3', 'V3', 'T4_D', 'T4_L', 'T4_R', 'H2', 'V2'];
  const pool = [];
  const seen = new Set();

  for (let t = 0; t < 75000 && pool.length < 15; t++) {
    const scrapId = pick(rng, scraps);
    const scrap = makeOpaqueScrap(scrapId);
    const wallsN = t % 2 === 0 ? 1 : 0;
    const pts = randomDistinctCells(rng, 5, 6, wallsN + 3);
    const walls = pts.slice(0, wallsN);
    const arrows = pts.slice(wallsN).map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: 'CW',
      color: 'black',
    }));
    if (hasKissingArrows(arrows)) continue;

    const base = {
      id: 'ch5-carousel-r3x-tmp',
      chapter: 5,
      title: 'Carousel',
      role: 'exercise',
      mode: 'standard',
      rows: 5,
      cols: 6,
      blinks: 2,
      walls,
      targets: [],
      arrows,
      scraps: [scrap],
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const hits = harvestCandidates(base, {
      targetCounts: [3],
      minNearMiss: 12,
      filterRecord: (rec) => {
        if (rec.b1.sampleRes.ticks < 2 || rec.b2Res.ticks < 2) return false;
        if (rec.b1.sampleRes.events.length === 0 || rec.b2Res.events.length === 0) return false;
        const tot = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
        return tot >= 5 && tot <= 12;
      },
      filterTargetMask: (tMask, rec, initMask, cols, initArrows) => {
        const pre = popcount30(initMask & tMask);
        if (pre < 1 || pre >= 3) return false;
        const b1Arrows = rec.b1.arrows;
        const b2Arrows = rec.b2Res.finalArrows;
        for (let i = 0; i < initArrows.length; i++) {
          const ia = initArrows[i];
          if (!(tMask & (1 << (ia.r * cols + ia.c)))) continue;
          if (b1Arrows[i].r === ia.r && b1Arrows[i].c === ia.c) continue;
          const claimer = b2Arrows.find((a) => a.r === ia.r && a.c === ia.c);
          if (claimer && claimer.id !== ia.id) return true;
        }
        return false;
      },
    });

    for (const h of hits) {
      const draft = { ...base, targets: h.targets };
      const t0 = performance.now();
      const audit = solveLevel(draft);
      const ms = performance.now() - t0;
      if (ms > 50 || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.bypassesMultiBlink || !audit.requiresMultiBlink) continue;
      if (audit.redundantPieces.length > 0 || audit.solutionRatio > 0.005) continue;
      if (audit.nearMissCount < 12) continue;

      const level = { ...draft, requiredEvents: Array.from(new Set([...audit.eventsHit])) };
      const evalRes = evaluateAudit(level, { ...audit, missingRequiredEvents: [], bypassedRequiredEvents: [] });
      if (evalRes.status !== 'PASS' || evalRes.warnings.length > 0) continue;

      const sol = audit.effectiveSolutions[0];
      const info = inspectWinningSim(level, sol);
      if (info.movedIds.size !== 3 || !info.allWallsBounced) continue;
      if (info.b1.ticks < 2 || info.b2.ticks < 2 || info.b1.events.length === 0 || info.b2.events.length === 0) continue;

      const adv = computeAdversarialMetrics(level, audit);
      if (adv.silentChainBlocks > 0 || adv.uniqEnd < 5 || adv.uniqEndPos < 5 || adv.uniqB1States < 6 || adv.freshNearMiss < 4) continue;

      const targetSet = new Set(level.targets.map(([r, c]) => `${r},${c}`));
      const preFilled = level.arrows.filter((a) => targetSet.has(`${a.r},${a.c}`));
      const handoffs = [];
      for (const ia of preFilled) {
        const afterB1 = info.b1.finalArrows.find((a) => a.id === ia.id);
        const claimer = info.b2.finalArrows.find((a) => a.r === ia.r && a.c === ia.c);
        if ((afterB1.r !== ia.r || afterB1.c !== ia.c) && claimer && claimer.id !== ia.id) {
          handoffs.push({ cell: [ia.r, ia.c], vacatedBy: ia.id, claimedBy: claimer.id });
        }
      }
      if (handoffs.length === 0) continue;

      const sig = `${scrapId}|w${wallsN}|pre${preFilled.length}|b1:${info.b1.events.sort().join('+')}|b2:${info.b2.events.sort().join('+')}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      pool.push({ level, audit, sol, info, adv, ms, scrapId, preFilledCount: preFilled.length, handoffs });
      console.log(
        `[CAR ${pool.length}] scrap=${scrapId} w=${wallsN} pre=${preFilled.length} ho=${JSON.stringify(handoffs)} | ratio=${(audit.solutionRatio * 100).toFixed(2)}% nm=${audit.nearMissCount} uniqEnd=${adv.uniqEnd}/${adv.uniqEndPos} fresh=${adv.freshNearMiss} uniqB1=${adv.uniqB1States} | ticks=${adv.b1Ticks}+${adv.b2Ticks} depth=${audit.couplingDepth} ms=${ms.toFixed(1)}`
      );
      console.log(`    b1Ev=[${adv.b1Events.join(',')}] b2Ev=[${adv.b2Events.join(',')}]`);
      console.log(`    place: ${sol.placementText}`);
      console.log(`    trace: ${sol.traceText}`);
      console.log(`    walls=${JSON.stringify(level.walls)} targets=${JSON.stringify(level.targets)} arrows=${JSON.stringify(level.arrows)}`);
      break;
    }
  }
}

function mineExposureR3Extra() {
  console.log('\n=== EXTRA R3 EXPOSURE (2-arrow K+R/K+B & 0-wall S2/H3/V3/L3/T4 coupled gems) ===');
  const rng = mulberry32(20269902);
  const compactShapes = ['S2', 'L3', 'L3_TL', 'L3_TR', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R', 'H3', 'V3'];
  const corners = new Set(['0,0', '0,4', '4,0', '4,4']);
  const nonCornerCells = [];
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (!corners.has(`${r},${c}`)) nonCornerCells.push([r, c]);
    }
  }

  const configs = [
    { colors: ['black', 'red'], targetCounts: [2], wallsN: 0, trials: 3500, tag: '2a-KR-nowall' },
    { colors: ['black', 'blue'], targetCounts: [2], wallsN: 0, trials: 3500, tag: '2a-KB-nowall' },
    { colors: ['black', 'red'], targetCounts: [2], wallsN: 1, trials: 2000, tag: '2a-KR-1wall' },
    { colors: ['black', 'red', 'blue'], targetCounts: [2, 3], wallsN: 0, trials: 2500, tag: '3a-KRB-nowall' },
  ];

  const opticalEvents = new Set(['OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK', 'SHARED_GEL_STATUE']);
  const spatialEvents = new Set(['STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'SHARED_GEL_STATUE', 'CLASH_CONVERGE', 'CLASH_HEAD_ON', 'WALL_BOUNCE']);
  let found = 0;

  for (const cfg of configs) {
    let foundTag = 0;
    for (let t = 0; t < cfg.trials && foundTag < 6; t++) {
      const rk = pick(rng, compactShapes);
      const bk = pick(rng, compactShapes);
      // Avoid repeating T4+L3_BR or T4+T4_R
      if ((rk === 'T4' && bk === 'L3_BR') || (rk === 'T4' && bk === 'T4_R')) continue;
      const redScrap = makeGelScrap('red', rk);
      const blueScrap = makeGelScrap('blue', bk);
      const pts = shuffle(rng, nonCornerCells).slice(0, cfg.wallsN + cfg.colors.length);
      const walls = pts.slice(0, cfg.wallsN);
      const arrows = pts.slice(cfg.wallsN).map(([r, c], i) => {
        const color = cfg.colors[i];
        return { id: color === 'black' ? 'K1' : color === 'red' ? 'R1' : 'B1', r, c, dir: pick(rng, DIRS), turn: 'CW', color };
      });

      const base = {
        id: 'ch5-exposure-r3x-tmp',
        chapter: 5,
        title: 'Exposure',
        role: 'exercise',
        mode: 'standard',
        rows: 5,
        cols: 5,
        blinks: 2,
        walls,
        targets: [],
        arrows,
        scraps: [redScrap, blueScrap],
        intent: '',
        expectedTrap: '',
        requiredEvents: [],
      };

      const hits = harvestCandidates(base, {
        targetCounts: cfg.targetCounts,
        minNearMiss: 10,
        filterRecord: (rec, mergedEvents) => {
          if (rec.b1.sampleRes.ticks < 2 || rec.b2Res.ticks < 2) return false;
          if (rec.b1.sampleRes.events.length === 0 || rec.b2Res.events.length === 0) return false;
          let hasOpt = false;
          let hasSpa = false;
          for (const e of mergedEvents) {
            if (opticalEvents.has(e)) hasOpt = true;
            if (spatialEvents.has(e)) hasSpa = true;
          }
          if (!hasOpt || !hasSpa) return false;
          const tot = rec.b1.sampleRes.ticks + rec.b2Res.ticks;
          return tot >= 4 && tot <= 10;
        },
        filterTargetMask: (tMask, rec, initMask) => (initMask & tMask) === 0,
      });

      for (const h of hits) {
        if (h.nearMissEstimate > 180) continue;
        const draft = { ...base, targets: h.targets };
        const t0 = performance.now();
        const audit = solveLevel(draft);
        const ms = performance.now() - t0;
        if (ms > 195 || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
        if (audit.bypassesMultiBlink || !audit.requiresMultiBlink) continue;
        if (audit.redundantPieces.length > 0 || audit.solutionRatio > 0.02) continue;
        if (audit.nearMissCount < 10 || audit.nearMissCount > 180 || audit.couplingDepth > 6) continue;

        const level = { ...draft, requiredEvents: Array.from(new Set([...audit.eventsHit])) };
        const evalRes = evaluateAudit(level, { ...audit, missingRequiredEvents: [], bypassedRequiredEvents: [] });
        if (evalRes.status !== 'PASS' || evalRes.warnings.length > 0) continue;

        const sol = audit.effectiveSolutions[0];
        const info = inspectWinningSim(level, sol);
        if (!info.allArrowsParticipate || !info.allWallsBounced) continue;
        if (info.b1.ticks < 2 || info.b2.ticks < 2 || info.b1.events.length === 0 || info.b2.events.length === 0) continue;

        const adv = computeAdversarialMetrics(level, audit);
        if (adv.silentChainBlocks > 0) continue;
        if (adv.perScrapPin.some((p) => p < 2) || adv.minSingleArrowPin < 2) continue;
        if (adv.b1ExactWake < 4 || adv.uniqB1States < 6) continue;
        if (adv.uniqEnd < 5 || adv.uniqEndPos < 5 || adv.freshNearMiss < 3) continue;

        found++;
        foundTag++;
        console.log(
          `[EXP ${found}] ${cfg.tag} gels=${redScrap.id}(${rk})+${blueScrap.id}(${bk}) | pin=[${adv.perScrapPin.join(',')}] exactWake=${adv.b1ExactWake} uniqB1=${adv.uniqB1States} | nm=${audit.nearMissCount} uniqEnd=${adv.uniqEnd}/${adv.uniqEndPos} fresh=${adv.freshNearMiss} | ticks=${adv.b1Ticks}+${adv.b2Ticks} depth=${audit.couplingDepth} ms=${ms.toFixed(1)}`
        );
        console.log(`    b1Ev=[${adv.b1Events.join(',')}] b2Ev=[${adv.b2Events.join(',')}]`);
        console.log(`    place: ${sol.placementText}`);
        console.log(`    trace: ${sol.traceText}`);
        console.log(`    walls=${JSON.stringify(level.walls)} targets=${JSON.stringify(level.targets)} arrows=${JSON.stringify(level.arrows)}`);
        break;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Main: Certify All Finalists & Export src/levels/ch5_candidates.json
// ---------------------------------------------------------------------------
function main() {
  if (process.argv.includes('--mine-r3')) {
    const t0 = performance.now();
    mineCarouselR3();
    mineExposureR3();
    console.log(`\nTotal Round 3 mining time: ${((performance.now() - t0) / 1000).toFixed(2)}s`);
    return;
  }
  if (process.argv.includes('--mine-r3-extra')) {
    const t0 = performance.now();
    mineCarouselR3Extra();
    mineExposureR3Extra();
    console.log(`\nTotal Extra Round 3 mining time: ${((performance.now() - t0) / 1000).toFixed(2)}s`);
    return;
  }

  const exportedLevels = [];
  console.log('Certifying all Chapter 5 candidates with solveLevel() + evaluateAudit() + slot ablations...\n');

  for (const spec of FINALIST_SPECS) {
    const { exported, verifyMs } = certifyAndPackage(spec);
    exportedLevels.push(exported);
    const m = exported._swarm.metrics;
    console.log(
      `PASS | ${exported.id.padEnd(16)} | ${exported._swarm.slot.padEnd(13)} | ${exported.rows}x${exported.cols} | sols=${m.rawSolutions}/${m.uniqueEffectiveSolutions} (${(m.solutionRatio * 100).toFixed(2)}% of ${m.totalPlacements}) | nm=${String(m.nearMissCount).padStart(3)} depth=${m.couplingDepth} ticks=${m.ticks} | ${verifyMs.toFixed(1).padStart(5)}ms`
    );
    console.log(`     place: ${exported._swarm.placementText}`);
    console.log(`     trace: ${exported._swarm.traceText}`);
  }

  const outPath = path.resolve(process.cwd(), 'src/levels/ch5_candidates.json');
  fs.writeFileSync(outPath, JSON.stringify(exportedLevels, null, 2) + '\n', 'utf8');
  console.log(`\nWrote ${exportedLevels.length} certified candidates to ${outPath}`);
}

main();
