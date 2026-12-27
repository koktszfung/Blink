#!/usr/bin/env node
/**
 * BLINK— Chapter 1 (Shadows) Deterministic Procedural Miner (Round 3)
 *
 * Mines, audits, and ranks candidates for:
 *   1. ch1-02-early-statue ("Relay", lesson, 5x5) — EARLY_FREEZE_STATUE + STATUE_BOUNCE
 *   2. ch1-04-clash-cross ("Intersection", lesson, 5x5) — CLASH_CONVERGE
 *   3. ch1-05-keyhole-relay ("Stand-In", surprise, 5x5 or 5x6) — P3 empty keyhole EARLY_FREEZE_STATUE + STATUE_BOUNCE + OVERLAP_REQUIRED
 *
 * Usage:
 *   node tools/mine_ch1.js --explore   (prints full diagnostic tables of top candidates per slot)
 *   node tools/mine_ch1.js             (writes verified final candidates to src/levels/ch1_candidates.json)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DIR_VECTORS,
  DIRS,
  TURN_CW,
  computeVisibilityGrid,
  isArrowHidden,
  simulateBlink,
} from '../src/engine.js';
import {
  evaluateAudit,
  formatAsciiBoard,
  getLegalScrapAnchors,
  solveLevel,
} from '../src/solver_core.js';

// Deterministic PRNG (Mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Canonical opaque scrap definitions
const SHAPES = {
  S2: [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1],
  ],
  Plus: [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, 2],
    [2, 1],
  ],
  P3: [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 0],
    [1, 2],
    [2, 0],
    [2, 1],
    [2, 2],
  ],
  H2: [
    [0, 0],
    [0, 1],
  ],
  V2: [
    [0, 0],
    [1, 0],
  ],
  H3: [
    [0, 0],
    [0, 1],
    [0, 2],
  ],
  V3: [
    [0, 0],
    [1, 0],
    [2, 0],
  ],
  L3_TL: [
    [0, 0],
    [0, 1],
    [1, 0],
  ],
  L3_TR: [
    [0, 0],
    [0, 1],
    [1, 1],
  ],
  L3_BL: [
    [0, 0],
    [1, 0],
    [1, 1],
  ],
  L3_BR: [
    [0, 1],
    [1, 0],
    [1, 1],
  ],
  T4_U: [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, 2],
  ],
  T4_D: [
    [0, 0],
    [0, 1],
    [0, 2],
    [1, 1],
  ],
  T4_L: [
    [0, 1],
    [1, 0],
    [1, 1],
    [2, 1],
  ],
  T4_R: [
    [0, 0],
    [1, 0],
    [1, 1],
    [2, 0],
  ],
};

function makeScrap(id, shapeName = id) {
  return {
    id,
    kind: 'opaque',
    shape: SHAPES[shapeName].map(([r, c]) => [r, c]),
  };
}

function isAxisNeutral(shapeName) {
  return shapeName === 'S2' || shapeName === 'Plus' || shapeName === 'P3';
}

function inBounds(r, c, rows, cols) {
  return r >= 0 && r < rows && c >= 0 && c < cols;
}

function isCorner(r, c, rows, cols) {
  return (r === 0 || r === rows - 1) && (c === 0 || c === cols - 1);
}

function isInterior(r, c, rows, cols) {
  return r > 0 && r < rows - 1 && c > 0 && c < cols - 1;
}

/**
 * Compute per-scrap anchor masks (BigInt bitmask on rows*cols) for fast set-cover matching.
 */
function buildScrapAnchorMasks(rows, cols, scraps) {
  return scraps.map((s) => {
    const anchors = getLegalScrapAnchors({ rows, cols }, s);
    return anchors.map((anchor) => {
      let mask = 0n;
      for (const [dr, dc] of s.shape) {
        const bit = BigInt((anchor[0] + dr) * cols + (anchor[1] + dc));
        mask |= 1n << bit;
      }
      return { anchor, mask };
    });
  });
}

function cellsToMask(cells, cols) {
  let m = 0n;
  for (const [r, c] of cells) {
    m |= 1n << BigInt(r * cols + c);
  }
  return m;
}

/**
 * Adversarial quality diagnostics on a fully solved level (raw=1, eff=1).
 */
function analyzeCandidateQuality(level, audit) {
  const sol = audit.effectiveSolutions[0];
  const anchors = sol.blinkPlacements[0];
  const rows = level.rows;
  const cols = level.cols;
  const targetMask = cellsToMask(level.targets, cols);
  const { grid } = computeVisibilityGrid(rows, cols, level.scraps, anchors);

  // 1. Check arrow interior/border status & awake-at-start arrows
  const awakeAtT0 = level.arrows.filter((a) => isArrowHidden(grid[a.r][a.c], a.color || 'black'));
  const frozenAtT0 = level.arrows.filter((a) => !isArrowHidden(grid[a.r][a.c], a.color || 'black'));
  const cornerArrowCount = level.arrows.filter((a) => isCorner(a.r, a.c, rows, cols)).length;
  const interiorArrowCount = level.arrows.filter((a) => isInterior(a.r, a.c, rows, cols)).length;

  // 2. Per-scrap cover freedom: for each scrap, how many legal target-dodging anchors cover
  //    at least the winning awake arrow(s) it covers?
  const scrapFreedoms = level.scraps.map((scrap, idx) => {
    const winAnchor = anchors[idx];
    const winCells = new Set(scrap.shape.map(([dr, dc]) => `${winAnchor[0] + dr},${winAnchor[1] + dc}`));
    const arrowsCoveredByScrap = awakeAtT0.filter((a) => winCells.has(`${a.r},${a.c}`));
    const legal = getLegalScrapAnchors(level, scrap);
    let targetDodgingCount = 0;
    for (const [ar, ac] of legal) {
      let hitsTarget = false;
      const cellSet = new Set();
      for (const [dr, dc] of scrap.shape) {
        const rr = ar + dr;
        const cc = ac + dc;
        if ((targetMask & (1n << BigInt(rr * cols + cc))) !== 0n) {
          hitsTarget = true;
          break;
        }
        cellSet.add(`${rr},${cc}`);
      }
      if (hitsTarget) continue;
      if (arrowsCoveredByScrap.every((a) => cellSet.has(`${a.r},${a.c}`))) {
        targetDodgingCount++;
      }
    }
    return { id: scrap.id, arrowsCovered: arrowsCoveredByScrap.length, freedom: targetDodgingCount };
  });

  const minScrapFreedom = Math.min(...scrapFreedoms.map((x) => x.freedom));

  // 3. Shadow utilization: how many distinct covered cells are stepped on / started on by awake arrows?
  const visitedAwake = new Set();
  for (const a of awakeAtT0) visitedAwake.add(`${a.r},${a.c}`);
  for (const f of sol.frames || []) {
    for (const act of f.actions) {
      if (act.action === 'MOVE') {
        visitedAwake.add(`${act.from[0]},${act.from[1]}`);
        visitedAwake.add(`${act.to[0]},${act.to[1]}`);
      } else if (act.action === 'TURN') {
        visitedAwake.add(`${act.from[0]},${act.from[1]}`);
      }
    }
  }
  let totalShadowCells = 0;
  let usedShadowCells = 0;
  const perScrapUsage = level.scraps.map((scrap, idx) => {
    const [ar, ac] = anchors[idx];
    let used = 0;
    for (const [dr, dc] of scrap.shape) {
      if (visitedAwake.has(`${ar + dr},${ac + dc}`)) used++;
    }
    return { id: scrap.id, used, total: scrap.shape.length };
  });
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].scrapCount > 0) {
        totalShadowCells++;
        if (visitedAwake.has(`${r},${c}`)) usedShadowCells++;
      }
    }
  }

  // 4. Naive cover breakdown: how many naive covers fail as near-misses vs 0-target vs OOB?
  const targetSet = new Set(level.targets.map(([r, c]) => r * cols + c));
  const offTargetArrows = level.arrows.filter((a) => !targetSet.has(a.r * cols + a.c));
  const anchorLists = level.scraps.map((s) => getLegalScrapAnchors(level, s));
  const sigs = level.scraps.map((s) => `${s.kind}:${s.shape.map(([r, c]) => `${r},${c}`).sort().join(';')}`);
  let naiveNearMiss = 0;
  let naiveSettledFail = 0;
  let naiveOobFail = 0;
  let naiveWin = 0;

  if (level.scraps.length === 2) {
    const sameSig = sigs[0] === sigs[1];
    for (let i = 0; i < anchorLists[0].length; i++) {
      const startJ = sameSig ? i : 0;
      for (let j = startJ; j < anchorLists[1].length; j++) {
        const pair = [anchorLists[0][i], anchorLists[1][j]];
        const { grid: g } = computeVisibilityGrid(rows, cols, level.scraps, pair);
        let ok = true;
        for (const a of offTargetArrows) {
          if (!isArrowHidden(g[a.r][a.c], a.color || 'black')) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        for (const [tr, tc] of level.targets) {
          if (g[tr][tc].scrapCount > 0) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const sim = simulateBlink(level, level.arrows, pair, { recordFrames: false });
        if (sim.won) naiveWin++;
        else if (sim.status === 'OFF_BOARD') naiveOobFail++;
        else {
          naiveSettledFail++;
          if (sim.filledTargets === level.targets.length - 1) naiveNearMiss++;
        }
      }
    }
  }

  // 5. Anti-extender check: when removing each scrap individually, does a core required event vanish or does an arrow fail to wake?
  let isOneCellExtender = false;
  for (let i = 0; i < level.scraps.length; i++) {
    const partialAnchors = anchors.map((a, idx) => (idx === i ? null : a));
    const simPartial = simulateBlink(level, level.arrows, partialAnchors, { recordFrames: false });
    // If removing scrap i still triggers ALL non-overlap runtime events AND ticks >= 0.8 * sol.ticks, flag potential extender
    const runtimeReqs = (level.requiredEvents || []).filter((e) => e !== 'OVERLAP_REQUIRED');
    const stillHitsReqs = runtimeReqs.every((ev) => simPartial.events.includes(ev));
    if (stillHitsReqs && simPartial.ticks >= Math.ceil(sol.ticks * 0.8) && simPartial.status === 'SETTLED') {
      isOneCellExtender = true;
    }
  }

  return {
    awakeCount: awakeAtT0.length,
    frozenCount: frozenAtT0.length,
    cornerArrowCount,
    interiorArrowCount,
    scrapFreedoms,
    minScrapFreedom,
    usedShadowCells,
    totalShadowCells,
    shadowUsageRatio: totalShadowCells > 0 ? usedShadowCells / totalShadowCells : 0,
    perScrapUsage,
    naiveNearMiss,
    naiveSettledFail,
    naiveOobFail,
    naiveWin,
    isOneCellExtender,
  };
}

/**
 * ============================================================================
 * SLOT 1: ch1-02-early-statue ("Relay", lesson, 5x5, 0 walls, 2 arrows, 2 targets)
 * Constructive exhaustive miner over early-freeze skeletons + clean scrap pairs
 * ============================================================================
 */
function mineRelay() {
  const rows = 5;
  const cols = 5;
  const scrapPairs = [
    ['S2A', 'S2', 'S2B', 'S2'],
    ['Plus', 'Plus', 'S2', 'S2'],
    ['S2', 'S2', 'L3_BL', 'L3_BL'],
    ['S2', 'S2', 'L3_TR', 'L3_TR'],
    ['S2', 'S2', 'L3_TL', 'L3_TL'],
    ['S2', 'S2', 'L3_BR', 'L3_BR'],
    ['S2', 'S2', 'H2', 'H2'],
    ['S2', 'S2', 'V2', 'V2'],
    ['S2', 'S2', 'H3', 'H3'],
    ['S2', 'S2', 'V3', 'V3'],
    ['L3_BL', 'L3_BL', 'L3_TR', 'L3_TR'],
    ['L3_TL', 'L3_TL', 'L3_BR', 'L3_BR'],
    ['H2', 'H2', 'V2', 'V2'],
    ['S2', 'S2', 'T4_U', 'T4_U'],
    ['S2', 'S2', 'T4_D', 'T4_D'],
  ];

  // Build constructive early-freeze skeletons (fix dirA = 'D' to mod out 4x rotational symmetry,
  // or keep all 4 dirs? Fix dirA = 'D' for speed, then we can rotate winning boards if needed—
  // wait: non-symmetric scrap pairs like S2+L3_BL depend on orientation, so test dirA in ['D', 'R']!)
  const skeletons = [];
  const seenSkel = new Set();

  for (const dirA of ['D', 'R', 'U', 'L']) {
    const [drA, dcA] = DIR_VECTORS[dirA];
    for (let t1r = 0; t1r < rows; t1r++) {
      for (let t1c = 0; t1c < cols; t1c++) {
        for (let dA = 1; dA <= 2; dA++) {
          const rA = t1r - dA * drA;
          const cA = t1c - dA * dcA;
          if (!inBounds(rA, cA, rows, cols)) continue;

          for (const dirB of DIRS) {
            if (dirB === dirA) continue; // B approaches T1 from another direction
            const [drB, dcB] = DIR_VECTORS[dirB];
            const turnR = t1r - drB;
            const turnC = t1c - dcB;
            if (!inBounds(turnR, turnC, rows, cols)) continue;

            const dirOut = TURN_CW[dirB];
            const [drO, dcO] = DIR_VECTORS[dirOut];

            for (let dB = dA; dB <= 3; dB++) {
              const rB = t1r - (dB + 1) * drB;
              const cB = t1c - (dB + 1) * dcB;
              if (!inBounds(rB, cB, rows, cols)) continue;
              if (rB === rA && cB === cA) continue;

              for (let dOut = 1; dOut <= 3; dOut++) {
                const totalTicks = dB + 1 + dOut;
                if (totalTicks < 4 || totalTicks > 5) continue;

                const t2r = turnR + dOut * drO;
                const t2c = turnC + dOut * dcO;
                if (!inBounds(t2r, t2c, rows, cols)) continue;
                if (t2r === t1r && t2c === t1c) continue;
                if ((t2r === rA && t2c === cA) || (t2r === rB && t2c === cB)) continue;
                if ((t1r === rA && t1c === cA) || (t1r === rB && t1c === cB)) continue;

                // Collect MUST_DARK cells and MUST_LIGHT cells
                const mustDark = [];
                let conflict = false;
                for (let k = 0; k < dA; k++) {
                  const cr = rA + k * drA;
                  const cc = cA + k * dcA;
                  if ((cr === t1r && cc === t1c) || (cr === t2r && cc === t2c)) conflict = true;
                  mustDark.push([cr, cc]);
                }
                for (let k = 0; k <= dB; k++) {
                  const cr = rB + k * drB;
                  const cc = cB + k * dcB;
                  if ((cr === t1r && cc === t1c) || (cr === t2r && cc === t2c)) conflict = true;
                  mustDark.push([cr, cc]);
                }
                for (let k = 1; k < dOut; k++) {
                  const cr = turnR + k * drO;
                  const cc = turnC + k * dcO;
                  if ((cr === t1r && cc === t1c) || (cr === t2r && cc === t2c)) conflict = true;
                  mustDark.push([cr, cc]);
                }
                if (conflict) continue;

                const key = `${rA},${cA},${dirA}|${rB},${cB},${dirB}|${t1r},${t1c}|${t2r},${t2c}`;
                if (seenSkel.has(key)) continue;
                seenSkel.add(key);

                skeletons.push({
                  rA,
                  cA,
                  dirA,
                  rB,
                  cB,
                  dirB,
                  t1r,
                  t1c,
                  t2r,
                  t2c,
                  dA,
                  dB,
                  dOut,
                  mustDarkMask: cellsToMask(mustDark, cols),
                  mustLightMask: cellsToMask(
                    [
                      [t1r, t1c],
                      [t2r, t2c],
                    ],
                    cols
                  ),
                });
              }
            }
          }
        }
      }
    }
  }

  const hits = [];
  const seenBoards = new Set();

  for (const [id1, sh1, id2, sh2] of scrapPairs) {
    const scraps = [makeScrap(id1, sh1), makeScrap(id2, sh2)];
    const masks = buildScrapAnchorMasks(rows, cols, scraps);
    const sameShape = sh1 === sh2;

    // Precompute all union masks for this scrap pair
    const pairUnions = [];
    for (let i = 0; i < masks[0].length; i++) {
      const startJ = sameShape ? i : 0;
      for (let j = startJ; j < masks[1].length; j++) {
        pairUnions.push({
          anchors: [masks[0][i].anchor, masks[1][j].anchor],
          union: masks[0][i].mask | masks[1][j].mask,
        });
      }
    }

    for (const sk of skeletons) {
      // Only consider skeletons where at least 1 anchor pair covers mustDark and avoids mustLight
      let matchingAnchor = null;
      let matchCount = 0;
      for (let u = 0; u < pairUnions.length; u++) {
        const union = pairUnions[u].union;
        if ((union & sk.mustDarkMask) === sk.mustDarkMask && (union & sk.mustLightMask) === 0n) {
          matchingAnchor = pairUnions[u].anchors;
          matchCount++;
          if (matchCount > 2) break; // likely multiple solutions
        }
      }
      if (matchCount !== 1) continue;

      const level = {
        id: 'ch1-02-early-statue',
        chapter: 1,
        title: 'Relay',
        role: 'lesson',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        targets: [
          [sk.t1r, sk.t1c],
          [sk.t2r, sk.t2c],
        ],
        arrows: [
          { id: 'A', r: sk.rA, c: sk.cA, dir: sk.dirA, turn: 'CW', color: 'black' },
          { id: 'B', r: sk.rB, c: sk.cB, dir: sk.dirB, turn: 'CW', color: 'black' },
        ],
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: ['EARLY_FREEZE_STATUE', 'STATUE_BOUNCE'],
      };

      // Quick simulate check before full solve
      const quick = simulateBlink(level, level.arrows, matchingAnchor, { recordFrames: false });
      if (!quick.won) continue;
      if (quick.ticks < 4 || quick.ticks > 5) continue;
      if (!quick.events.includes('EARLY_FREEZE_STATUE')) continue;
      if (quick.events.some((e) => e.startsWith('CLASH_'))) continue;

      // Full exhaustive solver audit
      const audit = solveLevel(level);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0) continue;
      if (audit.naiveCoverCount < 4) continue;
      if (audit.nearMissCount < 6) continue;

      const { status, warnings } = evaluateAudit(level, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      // Also check that if OVERLAP_REQUIRED is true, we record it cleanly
      const sol = audit.effectiveSolutions[0];
      if (sol.events.some((e) => e.startsWith('CLASH_'))) continue;

      const qual = analyzeCandidateQuality(level, audit);
      if (qual.isOneCellExtender) continue;
      if (qual.minScrapFreedom < 2) continue; // Zero border-clamped scraps!

      // Deduplicate rotational twins within the same scrap shape pair
      const pairTag = `${sh1}+${sh2}`;
      const sigKey = `${pairTag}|${sk.dA}|${sk.dB}|${sk.dOut}|${audit.naiveCoverCount}|${audit.nearMissCount}|${audit.requiresOverlap}|${qual.interiorArrowCount}|${qual.cornerArrowCount}`;
      if (seenBoards.has(sigKey)) continue;
      seenBoards.add(sigKey);

      const axisNeutralBonus = (isAxisNeutral(sh1) ? 20 : 0) + (isAxisNeutral(sh2) ? 20 : 0);
      const score =
        axisNeutralBonus +
        qual.interiorArrowCount * 15 -
        qual.cornerArrowCount * 25 +
        Math.min(audit.naiveCoverCount, 16) * 2.5 +
        Math.min(audit.nearMissCount, 30) * 1.5 +
        qual.naiveNearMiss * 4 +
        qual.minScrapFreedom * 3 +
        qual.shadowUsageRatio * 20 +
        (sk.dA === 2 ? 12 : 0) + // 2-step A journey makes early-freeze timing super vivid!
        (audit.requiresOverlap ? 8 : 0);

      hits.push({
        pairTag,
        level,
        audit,
        qual,
        sk,
        score,
      });
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return hits;
}

/**
 * ============================================================================
 * SLOT 2: ch1-04-clash-cross ("Intersection", lesson, 5x5, 0 walls, 2 arrows, 2 targets)
 * Constructive exhaustive miner over CLASH_CONVERGE skeletons + unclamped scraps
 * ============================================================================
 */
function mineIntersection() {
  const rows = 5;
  const cols = 5;
  const scrapPairs = [
    ['S2A', 'S2', 'S2B', 'S2'],
    ['Plus', 'Plus', 'S2', 'S2'],
    ['S2', 'S2', 'L3_BL', 'L3_BL'],
    ['S2', 'S2', 'L3_TR', 'L3_TR'],
    ['S2', 'S2', 'L3_TL', 'L3_TL'],
    ['S2', 'S2', 'L3_BR', 'L3_BR'],
    ['S2', 'S2', 'H2', 'H2'],
    ['S2', 'S2', 'V2', 'V2'],
    ['S2', 'S2', 'H3', 'H3'],
    ['S2', 'S2', 'V3', 'V3'],
    ['L3_BL', 'L3_BL', 'L3_TR', 'L3_TR'],
    ['L3_TL', 'L3_TL', 'L3_BR', 'L3_BR'],
    ['H2', 'H2', 'V2', 'V2'],
    ['H3', 'H3', 'V2', 'V2'],
    ['H2', 'H2', 'V3', 'V3'],
    ['S2', 'S2', 'T4_U', 'T4_U'],
    ['S2', 'S2', 'T4_D', 'T4_D'],
    ['S2', 'S2', 'T4_L', 'T4_L'],
    ['S2', 'S2', 'T4_R', 'T4_R'],
  ];

  const skeletons = [];
  const seenSkel = new Set();

  // Constructive CLASH_CONVERGE skeletons: A and B approach clash cell (xr, xc) from dirs dirA, dirB
  // with equal pre-clash distance dPre in {1, 2}.
  for (let xr = 0; xr < rows; xr++) {
    for (let xc = 0; xc < cols; xc++) {
      for (let iA = 0; iA < 4; iA++) {
        for (let iB = iA + 1; iB < 4; iB++) {
          const dirA = DIRS[iA];
          const dirB = DIRS[iB];
          const isPerp = (iB - iA) % 2 === 1;
          const [drA, dcA] = DIR_VECTORS[dirA];
          const [drB, dcB] = DIR_VECTORS[dirB];

          for (let dPre = 1; dPre <= 2; dPre++) {
            const rA = xr - dPre * drA;
            const cA = xc - dPre * dcA;
            const rB = xr - dPre * drB;
            const cB = xc - dPre * dcB;
            if (!inBounds(rA, cA, rows, cols) || !inBounds(rB, cB, rows, cols)) continue;

            // Enforce unclamped interior preference: skip corner arrows outright
            if (isCorner(rA, cA, rows, cols) || isCorner(rB, cB, rows, cols)) continue;

            // Clash positions (cells A and B occupy at tick dPre when both propose (xr, xc))
            const pAr = xr - drA;
            const pAc = xc - dcA;
            const pBr = xr - drB;
            const pBc = xc - dcB;

            const outA = TURN_CW[dirA];
            const outB = TURN_CW[dirB];
            const [drOA, dcOA] = DIR_VECTORS[outA];
            const [drOB, dcOB] = DIR_VECTORS[outB];

            for (let dAOut = 1; dAOut <= 4; dAOut++) {
              const t1r = pAr + dAOut * drOA;
              const t1c = pAc + dAOut * dcOA;
              if (!inBounds(t1r, t1c, rows, cols)) break;

              for (let dBOut = 1; dBOut <= 4; dBOut++) {
                const totalTicks = dPre + Math.max(dAOut, dBOut);
                if (totalTicks < 4 || totalTicks > 5) continue;

                const t2r = pBr + dBOut * drOB;
                const t2c = pBc + dBOut * dcOB;
                if (!inBounds(t2r, t2c, rows, cols)) break;

                if (t1r === t2r && t1c === t2c) continue;
                if ((t1r === rA && t1c === cA) || (t1r === rB && t1c === cB)) continue;
                if ((t2r === rA && t2c === cA) || (t2r === rB && t2c === cB)) continue;

                const mustDark = [];
                let conflict = false;
                for (let k = 0; k < dPre; k++) {
                  mustDark.push([rA + k * drA, cA + k * dcA]);
                  mustDark.push([rB + k * drB, cB + k * dcB]);
                }
                for (let k = 1; k < dAOut; k++) {
                  mustDark.push([pAr + k * drOA, pAc + k * dcOA]);
                }
                for (let k = 1; k < dBOut; k++) {
                  mustDark.push([pBr + k * drOB, pBc + k * dcOB]);
                }
                for (const [mr, mc] of mustDark) {
                  if ((mr === t1r && mc === t1c) || (mr === t2r && mc === t2c)) {
                    conflict = true;
                    break;
                  }
                }
                if (conflict) continue;

                const key = `${rA},${cA},${dirA}|${rB},${cB},${dirB}|${t1r},${t1c}|${t2r},${t2c}`;
                if (seenSkel.has(key)) continue;
                seenSkel.add(key);

                skeletons.push({
                  rA,
                  cA,
                  dirA,
                  rB,
                  cB,
                  dirB,
                  t1r,
                  t1c,
                  t2r,
                  t2c,
                  xr,
                  xc,
                  dPre,
                  dAOut,
                  dBOut,
                  isPerp,
                  mustDarkMask: cellsToMask(mustDark, cols),
                  mustLightMask: cellsToMask(
                    [
                      [t1r, t1c],
                      [t2r, t2c],
                    ],
                    cols
                  ),
                });
              }
            }
          }
        }
      }
    }
  }

  const hits = [];
  const seenBoards = new Set();

  for (const [id1, sh1, id2, sh2] of scrapPairs) {
    const scraps = [makeScrap(id1, sh1), makeScrap(id2, sh2)];
    const masks = buildScrapAnchorMasks(rows, cols, scraps);
    const sameShape = sh1 === sh2;

    const pairUnions = [];
    for (let i = 0; i < masks[0].length; i++) {
      const startJ = sameShape ? i : 0;
      for (let j = startJ; j < masks[1].length; j++) {
        pairUnions.push({
          anchors: [masks[0][i].anchor, masks[1][j].anchor],
          union: masks[0][i].mask | masks[1][j].mask,
        });
      }
    }

    for (const sk of skeletons) {
      let matchingAnchor = null;
      let matchCount = 0;
      for (let u = 0; u < pairUnions.length; u++) {
        const union = pairUnions[u].union;
        if ((union & sk.mustDarkMask) === sk.mustDarkMask && (union & sk.mustLightMask) === 0n) {
          matchingAnchor = pairUnions[u].anchors;
          matchCount++;
          if (matchCount > 2) break;
        }
      }
      if (matchCount !== 1) continue;

      const level = {
        id: 'ch1-04-clash-cross',
        chapter: 1,
        title: 'Intersection',
        role: 'lesson',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        targets: [
          [sk.t1r, sk.t1c],
          [sk.t2r, sk.t2c],
        ],
        arrows: [
          { id: 'A', r: sk.rA, c: sk.cA, dir: sk.dirA, turn: 'CW', color: 'black' },
          { id: 'B', r: sk.rB, c: sk.cB, dir: sk.dirB, turn: 'CW', color: 'black' },
        ],
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: ['CLASH_CONVERGE'],
      };

      const quick = simulateBlink(level, level.arrows, matchingAnchor, { recordFrames: false });
      if (!quick.won) continue;
      if (quick.ticks < 4 || quick.ticks > 5) continue;
      if (!quick.events.includes('CLASH_CONVERGE')) continue;
      // Pure CLASH_CONVERGE lesson: no head-on clash (Ch2) and no extraneous statue bounce
      if (quick.events.includes('CLASH_HEAD_ON') || quick.events.includes('STATUE_BOUNCE')) continue;

      const audit = solveLevel(level);
      if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
      if (audit.redundantPieces.length > 0) continue;
      if (audit.naiveCoverCount < 4) continue;
      if (audit.nearMissCount < 4) continue;

      const { status, warnings } = evaluateAudit(level, audit);
      if (status !== 'PASS' || warnings.length > 0) continue;

      const qual = analyzeCandidateQuality(level, audit);
      if (qual.isOneCellExtender) continue;
      if (qual.minScrapFreedom < 2) continue;

      const pairTag = `${sh1}+${sh2}`;
      const sigKey = `${pairTag}|${sk.isPerp}|${sk.dPre}|${sk.dAOut}|${sk.dBOut}|${audit.naiveCoverCount}|${audit.nearMissCount}|${audit.requiresOverlap}|${qual.interiorArrowCount}`;
      if (seenBoards.has(sigKey)) continue;
      seenBoards.add(sigKey);

      const axisNeutralBonus = (isAxisNeutral(sh1) ? 20 : 0) + (isAxisNeutral(sh2) ? 20 : 0);
      const score =
        axisNeutralBonus +
        (sk.isPerp ? 25 : 0) + // Perpendicular intersection matches "Intersection" & Crossfire!
        (sk.dPre === 2 ? 18 : 0) + // Step-in before clash makes the convergence visibly readable!
        qual.interiorArrowCount * 22 + // Strongly prefer BOTH arrows strictly interior!
        Math.min(audit.naiveCoverCount, 16) * 2.5 +
        Math.min(audit.nearMissCount, 30) * 1.8 +
        qual.naiveNearMiss * 4 +
        qual.minScrapFreedom * 4 +
        qual.shadowUsageRatio * 20 +
        (audit.requiresOverlap ? 6 : 0);

      hits.push({
        pairTag,
        level,
        audit,
        qual,
        sk,
        score,
      });
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return hits;
}

/**
 * ============================================================================
 * SLOT 3: ch1-05-keyhole-relay ("Stand-In", surprise, 5x5 or 5x6)
 * P3 + 1 axis-neutral/unclamped scrap (S2/H2/V2/L3/Plus)
 * Empty keyhole early-freeze stand-in: EARLY_FREEZE_STATUE (at P3's hole!) +
 * STATUE_BOUNCE + OVERLAP_REQUIRED, zero clashes, zero hole-plugging!
 * Searches BOTH:
 *   - 3 arrows / 2 targets (blank keyhole stand-in OR target keyhole + lit bystander)
 *   - 2 arrows / 2 targets (target keyhole stand-in with naiveCoverCount >= 4!)
 * ============================================================================
 */
function mineStandIn() {
  const rng = makeRng(20260301);
  const configs = [
    { rows: 5, cols: 5, s2Id: 'S2', s2Shape: 'S2' },
    { rows: 5, cols: 6, s2Id: 'S2', s2Shape: 'S2' },
    { rows: 5, cols: 5, s2Id: 'H2', s2Shape: 'H2' },
    { rows: 5, cols: 6, s2Id: 'H2', s2Shape: 'H2' },
    { rows: 5, cols: 5, s2Id: 'V2', s2Shape: 'V2' },
    { rows: 5, cols: 6, s2Id: 'V2', s2Shape: 'V2' },
    { rows: 5, cols: 5, s2Id: 'Plus', s2Shape: 'Plus' },
    { rows: 5, cols: 6, s2Id: 'Plus', s2Shape: 'Plus' },
    { rows: 5, cols: 6, s2Id: 'L3_BL', s2Shape: 'L3_BL' },
  ];

  const hits = [];
  const seenKeys = new Set();

  for (const cfg of configs) {
    const { rows, cols, s2Id, s2Shape } = cfg;
    const scraps = [makeScrap('P3', 'P3'), makeScrap(s2Id, s2Shape)];
    const p3Anchors = getLegalScrapAnchors({ rows, cols }, scraps[0]);
    const s2Anchors = getLegalScrapAnchors({ rows, cols }, scraps[1]);

    // Precompute valid OVERLAPPING (p3Anchor, s2Anchor) pairs that DO NOT PLUG P3's hole!
    const validOverlaps = [];
    for (const p3a of p3Anchors) {
      const hr = p3a[0] + 1;
      const hc = p3a[1] + 1;
      for (const s2a of s2Anchors) {
        const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, scraps, [p3a, s2a]);
        if (!hasScrapOverlap) continue;
        // Hard anti-hole-plugging rule: keyhole [hr, hc] MUST remain LIT!
        if (grid[hr][hc].scrapCount !== 0) continue;
        // Also ensure s2 is NOT completely swallowed inside P3 (otherwise s2 would be redundant)
        let s2Outside = 0;
        for (const [dr, dc] of scraps[1].shape) {
          if (grid[s2a[0] + dr][s2a[1] + dc].scrapCount === 1) s2Outside++;
        }
        if (s2Outside === 0) continue;
        validOverlaps.push({ p3a, s2a, hr, hc, grid });
      }
    }

    // Helper to evaluate a candidate arrow set under (p3a, s2a)
    function tryCandidate(ov, arrows, archetype) {
      const baseLevel = {
        id: 'ch1-05-keyhole-relay',
        chapter: 1,
        title: 'Stand-In',
        role: 'surprise',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls: [],
        targets: [],
        arrows,
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: ['EARLY_FREEZE_STATUE', 'STATUE_BOUNCE', 'OVERLAP_REQUIRED'],
      };

      const sim = simulateBlink(baseLevel, arrows, [ov.p3a, ov.s2a], { recordFrames: false });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 7) return;
      if (sim.events.some((e) => e.startsWith('CLASH_'))) return;

      // HARD CHECK: EARLY_FREEZE_STATUE MUST occur AT P3's keyhole [hr, hc]!
      const keyholeEarlyFreeze = sim.eventLog.some(
        (e) => e.event === 'EARLY_FREEZE_STATUE' && e.cell[0] === ov.hr && e.cell[1] === ov.hc
      );
      if (!keyholeEarlyFreeze) return;

      // Identify which arrow froze inside the keyhole
      const keyholeArrow = sim.finalArrows.find((a) => a.r === ov.hr && a.c === ov.hc);
      if (!keyholeArrow) return;

      // Determine candidate target pairs (2 targets!)
      // Option 1 (blank-keyhole stand-in, 3 arrows): targets = final positions of the OTHER 2 arrows
      // Option 2 (target-keyhole stand-in, 2 or 3 arrows): target 1 = [hr, hc], target 2 = final pos of another moved arrow
      const targetOptions = [];
      const movedFinal = sim.finalArrows.filter((fa, idx) => {
        const init = arrows[idx];
        return fa.r !== init.r || fa.c !== init.c;
      });

      if (arrows.length === 2) {
        if (movedFinal.length !== 2) return;
        targetOptions.push({
          targets: [
            [sim.finalArrows[0].r, sim.finalArrows[0].c],
            [sim.finalArrows[1].r, sim.finalArrows[1].c],
          ],
          holeIsBlank: false,
        });
      } else if (arrows.length === 3) {
        const others = sim.finalArrows.filter((fa) => fa.id !== keyholeArrow.id);
        const othersMoved = others.every((fa) => {
          const init = arrows.find((a) => a.id === fa.id);
          return fa.r !== init.r || fa.c !== init.c;
        });
        // Blank keyhole stand-in: BOTH non-keyhole arrows moved onto the 2 targets!
        if (othersMoved && !(others[0].r === others[1].r && others[0].c === others[1].c)) {
          targetOptions.push({
            targets: [
              [others[0].r, others[0].c],
              [others[1].r, others[1].c],
            ],
            holeIsBlank: true,
          });
        }
        // Target keyhole + bystander: hole is target 1, one moved non-keyhole arrow is target 2, 3rd arrow stays lit bystander!
        for (const fa of others) {
          const init = arrows.find((a) => a.id === fa.id);
          if (fa.r === init.r && fa.c === init.c) continue;
          const third = others.find((x) => x.id !== fa.id);
          const thirdInit = arrows.find((a) => a.id === third.id);
          // Only interesting if the 3rd arrow actually participated (bounced off!)
          const thirdUsed = sim.eventLog.some((e) => e.arrows.includes(third.id));
          if (thirdUsed && third.r === thirdInit.r && third.c === thirdInit.c) {
            targetOptions.push({
              targets: [
                [ov.hr, ov.hc],
                [fa.r, fa.c],
              ],
              holeIsBlank: false,
            });
          }
        }
      }

      for (const opt of targetOptions) {
        // Ensure no arrow starts directly on a target (keeps Stand-In clean!)
        if (
          opt.targets.some(([tr, tc]) => arrows.some((a) => a.r === tr && a.c === tc))
        ) {
          continue;
        }
        // Ensure targets are distinct
        if (opt.targets[0][0] === opt.targets[1][0] && opt.targets[0][1] === opt.targets[1][1]) {
          continue;
        }

        const candLevel = { ...baseLevel, targets: opt.targets };

        // Quick dedup before full solve
        const boardKey = `${rows}x${cols}|${s2Shape}|${arrows.map((a) => `${a.r},${a.c},${a.dir}`).join(';')}|${opt.targets.map(([r, c]) => `${r},${c}`).join(';')}`;
        if (seenKeys.has(boardKey)) continue;
        seenKeys.add(boardKey);

        const audit = solveLevel(candLevel);
        if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) continue;
        if (!audit.requiresOverlap) continue;
        if (audit.redundantPieces.length > 0) continue;
        if (audit.nearMissCount < 10) continue;

        // Hard Anti-Visual-Fit Gate: naiveCoverCount === 0 OR naiveCoverCount >= 4
        if (audit.naiveCoverCount > 0 && audit.naiveCoverCount < 4) continue;

        const { status, warnings } = evaluateAudit(candLevel, audit);
        if (status !== 'PASS' || warnings.length > 0) continue;

        const sol = audit.effectiveSolutions[0];
        if (sol.events.some((e) => e.startsWith('CLASH_'))) continue;

        const qual = analyzeCandidateQuality(candLevel, audit);
        if (qual.isOneCellExtender) continue;
        if (qual.cornerArrowCount > 0) continue;
        // If 2 arrows, enforce zero clamped scraps!
        if (arrows.length === 2 && qual.minScrapFreedom < 2) continue;

        // Check P3 shadow usage: at least 3 of 8 P3 cells visited (no dead-ring bloat!)
        const p3Usage = qual.perScrapUsage.find((u) => u.id === 'P3');
        if (!p3Usage || p3Usage.used < 3) continue;

        // Check if EVERY arrow actually participates in an event or claims a target
        const targetSet = new Set(opt.targets.map(([r, c]) => `${r},${c}`));
        const allUseful = sim.finalArrows.every(
          (fa) => targetSet.has(`${fa.r},${fa.c}`) || sim.eventLog.some((e) => e.arrows.includes(fa.id))
        );
        if (!allUseful) continue;

        // Bonus: check how many arrows bounce off the keyhole stand-in!
        const keyholeBounces = sim.eventLog.filter(
          (e) => e.event === 'EARLY_FREEZE_STATUE' && e.cell[0] === ov.hr && e.cell[1] === ov.hc
        ).length;

        // Bonus: if holeIsBlank, check if snapping P3's hole onto a target creates near-misses!
        let targetSnapFails = true;
        if (opt.holeIsBlank) {
          for (const [tr, tc] of opt.targets) {
            if (tr === ov.hr && tc === ov.hc) targetSnapFails = false;
          }
        }

        const score =
          (isAxisNeutral(s2Shape) ? 35 : 0) +
          (opt.holeIsBlank ? 35 : 0) +
          (audit.naiveCoverCount === 0 ? 25 : Math.min(audit.naiveCoverCount, 12) * 3) +
          Math.min(audit.nearMissCount, 50) * 1.2 +
          keyholeBounces * 25 +
          p3Usage.used * 8 +
          qual.shadowUsageRatio * 20 +
          qual.interiorArrowCount * 6 +
          (sol.ticks <= 5 ? 10 : sol.ticks === 6 ? 5 : 0) +
          (targetSnapFails ? 5 : 0);

        hits.push({
          pairTag: `P3+${s2Shape}`,
          gridTag: `${rows}x${cols}`,
          archetype: opt.holeIsBlank ? '3A-blank-hole' : arrows.length === 3 ? '3A-target-hole+bystander' : '2A-target-hole',
          keyholeBounces,
          p3Used: p3Usage.used,
          level: candLevel,
          audit,
          qual,
          hole: [ov.hr, ov.hc],
          score,
        });
      }
    }

    // 1) Structured search for 2-arrow target-hole candidates (exhaustive over validOverlaps!)
    for (const ov of validOverlaps) {
      const darkCells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (ov.grid[r][c].scrapCount > 0) darkCells.push([r, c]);
        }
      }
      // Arrow A starts 1 step adjacent to hole facing into hole (freezes on T1!)
      const aCandidates = [];
      for (const d of DIRS) {
        const [dr, dc] = DIR_VECTORS[d];
        const ar = ov.hr - dr;
        const ac = ov.hc - dc;
        if (inBounds(ar, ac, rows, cols) && ov.grid[ar][ac].scrapCount > 0) {
          aCandidates.push({ r: ar, c: ac, dir: d });
        }
      }
      // Also allow A starting 2 steps from hole facing into hole
      for (const d of DIRS) {
        const [dr, dc] = DIR_VECTORS[d];
        const ar = ov.hr - 2 * dr;
        const ac = ov.hc - 2 * dc;
        const mr = ov.hr - dr;
        const mc = ov.hc - dc;
        if (
          inBounds(ar, ac, rows, cols) &&
          ov.grid[ar][ac].scrapCount > 0 &&
          ov.grid[mr][mc].scrapCount > 0
        ) {
          aCandidates.push({ r: ar, c: ac, dir: d });
        }
      }

      for (const aStart of aCandidates) {
        // B must start on a dark cell (preferring one covered ONLY by s2 so s2 wakes B!) and face toward hole's row/col
        for (const [br, bc] of darkCells) {
          if (br === aStart.r && bc === aStart.c) continue;
          if (br !== ov.hr && bc !== ov.hc) continue; // B aimed straight at hole row/col
          const bDir = br === ov.hr ? (bc < ov.hc ? 'R' : 'L') : br < ov.hr ? 'D' : 'U';
          // Distance of B to hole must be >= 2 so B doesn't arrive before A freezes
          const distB = Math.abs(br - ov.hr) + Math.abs(bc - ov.hc);
          if (distB < 2) continue;

          tryCandidate(
            ov,
            [
              { id: 'A', r: aStart.r, c: aStart.c, dir: aStart.dir, turn: 'CW', color: 'black' },
              { id: 'B', r: br, c: bc, dir: bDir, turn: 'CW', color: 'black' },
            ],
            '2A'
          );
        }
      }
    }

    // 2) Deterministic sampled + structured search for 3-arrow candidates (blank keyhole stand-in & target keyhole + bystander!)
    // For each overlap, construct A stepping into hole on T1, B aimed at hole, C either aimed at hole (shared stand-in!) OR lit bystander / secondary runner!
    const samplePerOverlap = s2Shape === 'S2' ? 90 : 35;
    for (const ov of validOverlaps) {
      const darkCells = [];
      const litCells = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (r === ov.hr && c === ov.hc) continue;
          if (ov.grid[r][c].scrapCount > 0) darkCells.push([r, c]);
          else litCells.push([r, c]);
        }
      }
      const aStarts = [];
      for (const d of DIRS) {
        const [dr, dc] = DIR_VECTORS[d];
        const ar = ov.hr - dr;
        const ac = ov.hc - dc;
        if (inBounds(ar, ac, rows, cols) && ov.grid[ar][ac].scrapCount > 0) {
          aStarts.push({ r: ar, c: ac, dir: d });
        }
      }
      // B candidates aimed straight at hole (dist >= 2)
      const bStarts = [];
      for (const [br, bc] of darkCells) {
        if (br !== ov.hr && bc !== ov.hc) continue;
        const distB = Math.abs(br - ov.hr) + Math.abs(bc - ov.hc);
        if (distB < 2) continue;
        const bDir = br === ov.hr ? (bc < ov.hc ? 'R' : 'L') : br < ov.hr ? 'D' : 'U';
        bStarts.push({ r: br, c: bc, dir: bDir });
      }
      if (aStarts.length === 0 || bStarts.length === 0) continue;

      // 2a. Structured double-duty blank keyhole stand-in: BOTH B and C aimed at hole [hr, hc] (or C anywhere dark)!
      for (const aS of aStarts) {
        for (let bi = 0; bi < bStarts.length; bi++) {
          const bS = bStarts[bi];
          if (bS.r === aS.r && bS.c === aS.c) continue;
          for (let ci = bi + 1; ci < bStarts.length; ci++) {
            const cS = bStarts[ci];
            if (cS.r === aS.r && cS.c === aS.c) continue;
            tryCandidate(
              ov,
              [
                { id: 'A', r: aS.r, c: aS.c, dir: aS.dir, turn: 'CW', color: 'black' },
                { id: 'B', r: bS.r, c: bS.c, dir: bS.dir, turn: 'CW', color: 'black' },
                { id: 'C', r: cS.r, c: cS.c, dir: cS.dir, turn: 'CW', color: 'black' },
              ],
              '3A-double'
            );
          }
        }
      }

      // 2b. Sampled 3rd arrow C (either dark runner bouncing off B/A, or lit bystander deflecting B!)
      for (let t = 0; t < samplePerOverlap; t++) {
        const aS = aStarts[Math.floor(rng() * aStarts.length)];
        const bS = bStarts[Math.floor(rng() * bStarts.length)];
        if (bS.r === aS.r && bS.c === aS.c) continue;

        const pickLit = rng() < 0.45 && litCells.length > 0;
        const pool = pickLit ? litCells : darkCells;
        const [cr, cc] = pool[Math.floor(rng() * pool.length)];
        if ((cr === aS.r && cc === aS.c) || (cr === bS.r && cc === bS.c)) continue;
        const cDir = DIRS[Math.floor(rng() * 4)];

        tryCandidate(
          ov,
          [
            { id: 'A', r: aS.r, c: aS.c, dir: aS.dir, turn: 'CW', color: 'black' },
            { id: 'B', r: bS.r, c: bS.c, dir: bS.dir, turn: 'CW', color: 'black' },
            { id: 'C', r: cr, c: cc, dir: cDir, turn: 'CW', color: 'black' },
          ],
          '3A-mixed'
        );
      }
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return hits;
}

function printTopHits(label, hits, limit = 15) {
  console.log(`\n==================== ${label} (${hits.length} verified hits) ====================`);
  const shown = hits.slice(0, limit);
  shown.forEach((h, idx) => {
    const sol = h.audit.effectiveSolutions[0];
    const extra = h.archetype ? ` | arch=${h.archetype} hole=[${h.hole}] kb=${h.keyholeBounces} p3u=${h.p3Used}/8` : '';
    const skInfo = h.sk
      ? h.sk.isPerp !== undefined
        ? ` | perp=${h.sk.isPerp} dPre=${h.sk.dPre} dOut=${h.sk.dAOut}/${h.sk.dBOut}`
        : ` | dA=${h.sk.dA} dB=${h.sk.dB} dOut=${h.sk.dOut}`
      : '';
    console.log(
      `#${idx + 1} [score=${h.score.toFixed(1)}] ${h.level.rows}x${h.level.cols} ${h.pairTag} | sols=${h.audit.rawSolutions}/${h.audit.uniqueEffectiveSolutions} (${(h.audit.solutionRatio * 100).toFixed(2)}% of ${h.audit.totalPlacements}) | naive=${h.audit.naiveCoverCount} (nNM=${h.qual.naiveNearMiss}) nm=${h.audit.nearMissCount} | ticks=${sol.ticks} ov=${h.audit.requiresOverlap} | intA=${h.qual.interiorArrowCount}/${h.level.arrows.length} minFree=${h.qual.minScrapFreedom} shUse=${h.qual.usedShadowCells}/${h.qual.totalShadowCells}${skInfo}${extra}`
    );
    console.log(`   sol: ${sol.placementText}`);
    console.log(`   trace: ${sol.traceText}`);
    console.log(`   events: ${sol.events.join(', ')}`);
    console.log(`   targets: ${JSON.stringify(h.level.targets)} | arrows: ${h.level.arrows.map((a) => `${a.id}@[${a.r},${a.c}](${a.dir})`).join(', ')}`);
  });
}

function main() {
  const explore = process.argv.includes('--explore');
  const t0 = performance.now();

  const relayHits = mineRelay();
  const t1 = performance.now();
  console.log(`Mined ch1-02-early-statue (Relay): ${relayHits.length} verified hits in ${(t1 - t0).toFixed(0)}ms`);

  const interHits = mineIntersection();
  const t2 = performance.now();
  console.log(`Mined ch1-04-clash-cross (Intersection): ${interHits.length} verified hits in ${(t2 - t1).toFixed(0)}ms`);

  const standInHits = mineStandIn();
  const t3 = performance.now();
  console.log(`Mined ch1-05-keyhole-relay (Stand-In): ${standInHits.length} verified hits in ${(t3 - t2).toFixed(0)}ms`);

  if (explore) {
    printTopHits('SLOT 1: ch1-02-early-statue (Relay)', relayHits, 20);
    printTopHits('SLOT 2: ch1-04-clash-cross (Intersection)', interHits, 20);
    printTopHits('SLOT 3: ch1-05-keyhole-relay (Stand-In)', standInHits, 25);
  }
}

main();
