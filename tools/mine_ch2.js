#!/usr/bin/env node
/**
 * BLINK— Chapter 2 (Switcheroo) Deterministic Procedural Miner
 * Mines 3 genuinely distinct, solver-verified candidates for each of the 5 new Chapter 2 slots:
 *   1. ch2-00-tacked    (lesson, 4x5 or 5x5, 1 pinned scrap + 1 tray arrow + 1 wall + 1 target)
 *   2. ch2-offset       (exercise, 5x6, CLASH_HEAD_ON decoy exercise)
 *   3. ch2-bumper       (exercise, 5x6, 3 identical arrows for 2 targets, 1 pure lit statue bumper)
 *   4. ch2-slipstream   (exercise, 6x5, same-tick vacate/follow and/or chain-block exercise)
 *   5. ch2-clockwork    (exam, 6x6, 3 arrows synthesizing EARLY_FREEZE_STATUE + CLASH_HEAD_ON + STATUE_BOUNCE)
 *
 * Usage:
 *   node tools/mine_ch2.js [--write]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  computeVisibilityGrid,
  DIR_VECTORS,
  isArrowHidden,
  isValidScrapPlacement,
  simulateBlink,
} from '../src/engine.js';
import {
  arrowSignature,
  evaluateAudit,
  formatAsciiBoard,
  getLegalArrowCells,
  solveLevel,
} from '../src/solver_core.js';

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------
function createRng(seed) {
  let s = seed >>> 0;
  return function rng() {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// ---------------------------------------------------------------------------
// Standard Opaque Scrap Palette
// ---------------------------------------------------------------------------
const SCRAP_DEFS = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  H4: [[0, 0], [0, 1], [0, 2], [0, 3]],
  V4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3: [[0, 0], [1, 0], [1, 1]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  T4: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  T4_R: [[0, 0], [1, 0], [1, 1], [2, 0]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2], [2, 0], [2, 1], [2, 2]],
  R2x3: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2]],
  R3x2: [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]],
};

const RICH_SCRAPS = Object.keys(SCRAP_DEFS);

function makeScrap(name, pinnedAt, suffix = '') {
  return {
    id: suffix ? `${name}_${suffix}` : name,
    kind: 'opaque',
    shape: SCRAP_DEFS[name].map(([r, c]) => [r, c]),
    pinnedAt: [pinnedAt[0], pinnedAt[1]],
  };
}

function getValidAnchorsForShape(rows, cols, shape) {
  const anchors = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isValidScrapPlacement(rows, cols, { shape }, [r, c])) {
        anchors.push([r, c]);
      }
    }
  }
  return anchors;
}

function hasRedundantScrapOverlap(rows, cols, scraps) {
  const counts = Array.from({ length: rows }, () => new Uint8Array(cols));
  for (const s of scraps) {
    const [ar, ac] = s.pinnedAt;
    for (const [dr, dc] of s.shape) {
      counts[ar + dr][ac + dc]++;
    }
  }
  for (const s of scraps) {
    const [ar, ac] = s.pinnedAt;
    let unique = 0;
    for (const [dr, dc] of s.shape) {
      if (counts[ar + dr][ac + dc] === 1) unique++;
    }
    const minUnique = s.shape.length <= 2 ? 1 : Math.ceil(s.shape.length * 0.5);
    if (unique < minUnique) return true;
  }
  return false;
}

function countShadowComponents(rows, cols, scraps) {
  const { grid } = computeVisibilityGrid(rows, cols, scraps, null);
  const vis = Array.from({ length: rows }, () => new Uint8Array(cols));
  let comps = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (vis[r][c] || !isArrowHidden(grid[r][c], 'black')) continue;
      comps++;
      const q = [[r, c]];
      vis[r][c] = 1;
      for (let h = 0; h < q.length; h++) {
        const [cr, cc] = q[h];
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = cr + dr;
          const nc = cc + dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          if (vis[nr][nc] || !isArrowHidden(grid[nr][nc], 'black')) continue;
          vis[nr][nc] = 1;
          q.push([nr, nc]);
        }
      }
    }
  }
  return comps;
}

function generateScrapLayout(rng, rows, cols, count, pool = RICH_SCRAPS, maxComponents = 1) {
  const scraps = [];
  const usedNames = new Map();
  for (let i = 0; i < count; i++) {
    let placed = false;
    for (let tries = 0; tries < 28; tries++) {
      const name = pick(rng, pool);
      const anchors = getValidAnchorsForShape(rows, cols, SCRAP_DEFS[name]);
      if (anchors.length === 0) continue;
      const anchor = pick(rng, anchors);
      const prevCount = usedNames.get(name) || 0;
      const suffix = prevCount > 0 ? String(prevCount + 1) : '';
      const cand = makeScrap(name, anchor, suffix);
      const next = [...scraps, cand];
      if (!hasRedundantScrapOverlap(rows, cols, next)) {
        usedNames.set(name, prevCount + 1);
        scraps.push(cand);
        placed = true;
        break;
      }
    }
    if (!placed) return null;
  }
  if (countShadowComponents(rows, cols, scraps) > maxComponents) return null;

  // Normalize duplicate names to A/B
  const nameTotals = new Map();
  for (const s of scraps) {
    const base = s.id.replace(/_\d+$/, '');
    nameTotals.set(base, (nameTotals.get(base) || 0) + 1);
  }
  const seen = new Map();
  for (const s of scraps) {
    const base = s.id.replace(/_\d+$/, '');
    if (nameTotals.get(base) > 1) {
      const idx = (seen.get(base) || 0) + 1;
      seen.set(base, idx);
      s.id = `${base}${String.fromCharCode(64 + idx)}`;
    } else {
      s.id = base;
    }
  }
  return scraps;
}

function getCoveredAndLitCells(rows, cols, scraps, walls) {
  const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));
  const { grid } = computeVisibilityGrid(rows, cols, scraps, null);
  const covered = [];
  const lit = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (isArrowHidden(grid[r][c], 'black')) covered.push([r, c]);
      else lit.push([r, c]);
    }
  }
  return { grid, covered, lit };
}

function canonicalTrayArrows(dirs) {
  const sorted = [...dirs].sort();
  return sorted.map((dir, i) => ({
    id: `A${i + 1}`,
    dir,
    turn: 'CW',
    color: 'black',
  }));
}

// ---------------------------------------------------------------------------
// Frame, Coupling & Geometry Analyzers
// ---------------------------------------------------------------------------
function analyzeSlipstreamFrames(level, frames) {
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  const vacateFollows = [];
  const chainBlocks = [];

  for (const f of frames) {
    const actions = f.actions;
    const frozenPos = new Set();
    const posToAction = new Map();
    const proposedBy = new Map();

    for (const a of actions) {
      const posKey = `${a.from[0]},${a.from[1]}`;
      posToAction.set(posKey, a);
      if (a.action === 'FROZEN') {
        frozenPos.add(posKey);
      } else {
        const [dr, dc] = DIR_VECTORS[a.fromDir];
        const nr = a.from[0] + dr;
        const nc = a.from[1] + dc;
        const nKey = `${nr},${nc}`;
        if (!proposedBy.has(nKey)) proposedBy.set(nKey, []);
        proposedBy.get(nKey).push(a);
      }
    }

    for (const a of actions) {
      if (a.action !== 'MOVE') continue;
      const toKey = `${a.to[0]},${a.to[1]}`;
      const b = posToAction.get(toKey);
      if (b && b.id !== a.id && b.action === 'MOVE') {
        vacateFollows.push({
          tick: f.tick,
          follower: a.id,
          leader: b.id,
          cell: [...a.to],
          inline: a.fromDir === b.fromDir,
        });
      }
    }

    for (const a of actions) {
      if (a.action !== 'TURN') continue;
      const [dr, dc] = DIR_VECTORS[a.fromDir];
      const nr = a.from[0] + dr;
      const nc = a.from[1] + dc;
      const nKey = `${nr},${nc}`;
      if (wallSet.has(nKey) || frozenPos.has(nKey)) continue;
      const proposers = proposedBy.get(nKey) || [];
      if (proposers.length >= 2) continue;
      const b = posToAction.get(nKey);
      if (!b || b.id === a.id || b.action !== 'TURN') continue;
      const [bdr, bdc] = DIR_VECTORS[b.fromDir];
      const bnr = b.from[0] + bdr;
      const bnc = b.from[1] + bdc;
      if (bnr === a.from[0] && bnc === a.from[1]) continue;
      chainBlocks.push({
        tick: f.tick,
        blocked: a.id,
        blocker: b.id,
        cell: [nr, nc],
        inline: a.fromDir === b.fromDir,
      });
    }
  }

  return {
    vacateFollows,
    chainBlocks,
    hasVacateFollow: vacateFollows.length > 0,
    hasInlineFollow: vacateFollows.some((v) => v.inline),
    hasChainBlock: chainBlocks.length > 0,
  };
}

/**
 * Verify that EVERY arrow in the solution is causally coupled to at least one other arrow
 * (via clash, statue bounce, vacate/follow, or chain-block) — no detached lone-wolf side runners!
 */
function areAllArrowsCoupled(level, sol) {
  const ids = sol.placedArrows.map((a) => a.id);
  if (ids.length <= 1) return true;
  const adj = new Map(ids.map((id) => [id, new Set()]));
  const link = (a, b) => {
    if (a && b && a !== b && adj.has(a) && adj.has(b)) {
      adj.get(a).add(b);
      adj.get(b).add(a);
    }
  };

  for (const ev of sol.eventLog || []) {
    if (ev.arrows && ev.arrows.length >= 2) {
      for (let i = 0; i < ev.arrows.length; i++) {
        for (let j = i + 1; j < ev.arrows.length; j++) {
          link(ev.arrows[i], ev.arrows[j]);
        }
      }
    }
  }

  const slip = analyzeSlipstreamFrames(level, sol.frames || []);
  for (const v of slip.vacateFollows) link(v.follower, v.leader);
  for (const cb of slip.chainBlocks) link(cb.blocked, cb.blocker);

  // Check full connectivity of interaction graph
  const visited = new Set([ids[0]]);
  const queue = [ids[0]];
  for (let h = 0; h < queue.length; h++) {
    for (const nb of adj.get(queue[h])) {
      if (!visited.has(nb)) {
        visited.add(nb);
        queue.push(nb);
      }
    }
  }
  return visited.size === ids.length;
}

/**
 * Compute board framing / centering balance score (higher = better centered, fewer blank strips).
 */
function boardFramingScore(level) {
  let minR = level.rows, maxR = -1, minC = level.cols, maxC = -1;
  const mark = (r, c) => {
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  };
  for (const [r, c] of level.walls || []) mark(r, c);
  for (const [r, c] of level.targets || []) mark(r, c);
  for (const s of level.scraps || []) {
    for (const [dr, dc] of s.shape) mark(s.pinnedAt[0] + dr, s.pinnedAt[1] + dc);
  }
  const spanR = maxR - minR + 1;
  const spanC = maxC - minC + 1;
  const centerErr =
    Math.abs((minR + maxR) / 2 - (level.rows - 1) / 2) +
    Math.abs((minC + maxC) / 2 - (level.cols - 1) / 2);
  return spanR * 4 + spanC * 4 - centerErr * 8;
}

/**
 * Try shifting all scraps, walls, and targets to better center the puzzle on the grid,
 * accepting a shift ONLY if fullVerify still passes with equal-or-better nearMissCount and identical events!
 */
function tryCenterLevel(level, baseAudit, maxSolveMs = 460) {
  let minR = level.rows, maxR = -1, minC = level.cols, maxC = -1;
  const mark = (r, c) => {
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  };
  for (const [r, c] of level.walls || []) mark(r, c);
  for (const [r, c] of level.targets || []) mark(r, c);
  for (const s of level.scraps || []) {
    for (const [dr, dc] of s.shape) mark(s.pinnedAt[0] + dr, s.pinnedAt[1] + dc);
  }
  for (const a of baseAudit.effectiveSolutions[0].placedArrows) mark(a.r, a.c);

  const idealDr = Math.round((level.rows - 1 - (minR + maxR)) / 2);
  const idealDc = Math.round((level.cols - 1 - (minC + maxC)) / 2);
  if (idealDr === 0 && idealDc === 0) return { level, audit: baseAudit };

  const shifts = [[idealDr, idealDc]];
  if (idealDr !== 0 && idealDc !== 0) {
    shifts.push([idealDr, 0], [0, idealDc]);
  }

  for (const [dr, dc] of shifts) {
    if (minR + dr < 0 || maxR + dr >= level.rows || minC + dc < 0 || maxC + dc >= level.cols) continue;
    const shifted = {
      ...level,
      walls: level.walls.map(([r, c]) => [r + dr, c + dc]),
      targets: level.targets.map(([r, c]) => [r + dr, c + dc]),
      scraps: level.scraps.map((s) => ({
        ...s,
        pinnedAt: [s.pinnedAt[0] + dr, s.pinnedAt[1] + dc],
      })),
    };
    const ver = fullVerify(shifted, maxSolveMs);
    if (
      ver &&
      ver.audit.couplingDepth >= baseAudit.couplingDepth &&
      ver.audit.nearMissCount >= Math.floor(baseAudit.nearMissCount * 0.85)
    ) {
      return { level: shifted, audit: ver.audit, solveMs: ver.solveMs };
    }
  }
  return { level, audit: baseAudit };
}

function analyzeLitStatues(level, sol) {
  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || [], null);
  const litStarted = [];
  for (const a of sol.placedArrows) {
    if (!isArrowHidden(grid[a.r][a.c], a.color || 'black')) {
      litStarted.push(a);
    }
  }
  const bouncedOffLit = [];
  for (const a of litStarted) {
    const hits = (sol.eventLog || []).filter(
      (e) => e.event === 'STATUE_BOUNCE' && e.arrows[1] === a.id
    );
    if (hits.length > 0) {
      bouncedOffLit.push({ arrow: a, hitCount: hits.length, hitters: [...new Set(hits.map((h) => h.arrows[0]))] });
    }
  }
  return { litStarted, bouncedOffLit };
}

function getEventFirstTick(sol, eventName) {
  const hit = (sol.eventLog || []).find((e) => e.event === eventName);
  return hit ? hit.tick : null;
}

// ---------------------------------------------------------------------------
// Fast Early-Exit Solution Counter & Pruning Helpers
// ---------------------------------------------------------------------------
function findSolutionsFast(level, maxFind = 2) {
  const trayArrows = level.trayArrows || [];
  const legalCells = getLegalArrowCells(level);
  const sigs = trayArrows.map(arrowSignature);
  const pinnedPlacements = (level.scraps || []).map((s) => s.pinnedAt ?? null);
  const usedCellIdx = new Uint8Array(legalCells.length);
  const chosenIndices = new Int32Array(trayArrows.length);
  const sols = [];

  function dfs(idx) {
    if (sols.length >= maxFind) return;
    if (idx === trayArrows.length) {
      const placedArrows = trayArrows.map((ta, i) => {
        const [r, c] = legalCells[chosenIndices[i]];
        return { id: ta.id, r, c, dir: ta.dir, turn: ta.turn || 'CW', color: ta.color || 'black' };
      });
      const res = simulateBlink(level, placedArrows, pinnedPlacements, { recordFrames: false });
      if (res.won) {
        sols.push({ placedArrows, res });
      }
      return;
    }
    const startCell = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosenIndices[idx - 1] + 1 : 0;
    for (let cIdx = startCell; cIdx < legalCells.length; cIdx++) {
      if (usedCellIdx[cIdx]) continue;
      usedCellIdx[cIdx] = 1;
      chosenIndices[idx] = cIdx;
      dfs(idx + 1);
      usedCellIdx[cIdx] = 0;
      if (sols.length >= maxFind) return;
    }
  }

  if (trayArrows.length <= legalCells.length) dfs(0);
  return sols;
}

function tryPruneWithOneWall(level, intendedPlaced, maxWalls) {
  if ((level.walls || []).length >= maxWalls) return null;
  const sols = findSolutionsFast(level, 6);
  if (sols.length === 1) return level;
  if (sols.length === 0 || sols.length >= 6) return null;

  const pinnedPlacements = level.scraps.map((s) => s.pinnedAt);
  const intendedSim = simulateBlink(level, intendedPlaced, pinnedPlacements, { recordFrames: true });
  if (!intendedSim.won) return null;

  const protectedCells = new Set();
  for (const [tr, tc] of level.targets) protectedCells.add(`${tr},${tc}`);
  for (const [wr, wc] of level.walls) protectedCells.add(`${wr},${wc}`);
  for (const a of intendedPlaced) protectedCells.add(`${a.r},${a.c}`);
  for (const f of intendedSim.frames) {
    for (const a of f.actions) {
      protectedCells.add(`${a.from[0]},${a.from[1]}`);
      protectedCells.add(`${a.to[0]},${a.to[1]}`);
    }
  }

  const altCounts = new Map();
  for (const s of sols) {
    const key = s.placedArrows.map((a) => `${a.dir}@${a.r},${a.c}`).sort().join('|');
    const intKey = intendedPlaced.map((a) => `${a.dir}@${a.r},${a.c}`).sort().join('|');
    if (key === intKey) continue;
    const altSim = simulateBlink(level, s.placedArrows, pinnedPlacements, { recordFrames: true });
    const altVisited = new Set();
    for (const a of s.placedArrows) altVisited.add(`${a.r},${a.c}`);
    for (const f of altSim.frames) {
      for (const a of f.actions) {
        altVisited.add(`${a.from[0]},${a.from[1]}`);
        altVisited.add(`${a.to[0]},${a.to[1]}`);
      }
    }
    for (const ck of altVisited) {
      if (!protectedCells.has(ck)) {
        altCounts.set(ck, (altCounts.get(ck) || 0) + 1);
      }
    }
  }

  const candidates = [...altCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  for (const [ck] of candidates) {
    const [r, c] = ck.split(',').map(Number);
    const nextLevel = { ...level, walls: [...level.walls, [r, c]] };
    const reSim = simulateBlink(nextLevel, intendedPlaced, pinnedPlacements, { recordFrames: false });
    if (!reSim.won) continue;
    if (findSolutionsFast(nextLevel, 2).length === 1) return nextLevel;
  }
  return null;
}

function stripUselessWalls(level, minWalls = 0, maxLegalCells = Infinity) {
  let cur = level;
  let changed = true;
  while (changed && cur.walls.length > minWalls) {
    changed = false;
    for (let i = 0; i < cur.walls.length; i++) {
      const test = { ...cur, walls: cur.walls.filter((_, idx) => idx !== i) };
      if (getLegalArrowCells(test).length > maxLegalCells) continue;
      const sols = findSolutionsFast(test, 2);
      if (sols.length === 1) {
        const evs = new Set(sols[0].res.events);
        if ((cur.requiredEvents || []).every((e) => evs.has(e))) {
          cur = test;
          changed = true;
          break;
        }
      }
    }
  }
  return cur;
}

function fullVerify(level, maxSolveMs = 460) {
  const t0 = performance.now();
  const audit = solveLevel(level);
  const solveMs = performance.now() - t0;
  const evalRes = evaluateAudit(level, audit);
  if (
    evalRes.status !== 'PASS' ||
    evalRes.warnings.length > 0 ||
    audit.rawSolutions !== 1 ||
    audit.uniqueEffectiveSolutions !== 1 ||
    audit.redundantPieces.length > 0 ||
    audit.missingRequiredEvents.length > 0 ||
    audit.bypassedRequiredEvents.length > 0 ||
    solveMs > maxSolveMs
  ) {
    return null;
  }
  return { audit, evalRes, solveMs };
}

function buildCandidateRecord(level, audit, slot, builderPitch) {
  const sol = audit.effectiveSolutions[0];
  return {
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
        eventsHit: sol.events,
      },
      placementText: sol.placementText,
      traceText: sol.traceText,
      asciiBoard: formatAsciiBoard(level),
    },
  };
}

/**
 * Trim any pinned scrap whose removal STILL passes fullVerify with identical couplingDepth,
 * equal-or-higher nearMissCount, full arrow coupling, and all slot invariants intact.
 * Then re-center the trimmed board if possible!
 */
function trimZeroValueScraps(level, baseAudit, invariantCheck = null, maxSolveMs = 480) {
  let curLevel = level;
  let curAudit = baseAudit;
  let changed = true;

  while (changed && curLevel.scraps.length > 1) {
    changed = false;
    for (let i = 0; i < curLevel.scraps.length; i++) {
      const candidate = {
        ...curLevel,
        scraps: curLevel.scraps.filter((_, idx) => idx !== i),
      };
      if (countShadowComponents(candidate.rows, candidate.cols, candidate.scraps) > 1) continue;
      const ver = fullVerify(candidate, maxSolveMs);
      if (!ver) continue;
      if (ver.audit.couplingDepth < curAudit.couplingDepth) continue;
      if (ver.audit.nearMissCount < curAudit.nearMissCount) continue;
      const sol = ver.audit.effectiveSolutions[0];
      if (!areAllArrowsCoupled(candidate, sol)) continue;
      if (invariantCheck && !invariantCheck(candidate, ver.audit)) continue;

      curLevel = candidate;
      curAudit = ver.audit;
      changed = true;
      break;
    }
  }

  // Re-center after trimming if any scrap was removed
  if (curLevel !== level) {
    const centered = tryCenterLevel(curLevel, curAudit, maxSolveMs);
    if (!invariantCheck || invariantCheck(centered.level, centered.audit)) {
      curLevel = centered.level;
      curAudit = centered.audit;
    }
  }

  return { level: curLevel, audit: curAudit };
}

// ---------------------------------------------------------------------------
// SLOT 1: ch2-00-tacked (lesson, 4x5 or 5x5, 1 pinned scrap + 1 wall + 1 arrow + 1 target)
// ---------------------------------------------------------------------------
function mineTacked() {
  console.log('\n=== Mining Slot 1: ch2-00-tacked ===');
  const found = [];
  const shapes = ['V2', 'H2', 'V3', 'H3', 'L3', 'L3_TR', 'L3_BR', 'L3_TL', 'T4', 'T4_D', 'T4_L', 'T4_R'];
  const dirs = ['R', 'D', 'L', 'U'];
  const dims = [[4, 5], [5, 5]];

  for (const [rows, cols] of dims) {
    for (const shapeName of shapes) {
      const shape = SCRAP_DEFS[shapeName];
      const anchors = getValidAnchorsForShape(rows, cols, shape);
      for (const anchor of anchors) {
        const scrap = makeScrap(shapeName, anchor);
        const { grid, covered } = getCoveredAndLitCells(rows, cols, [scrap], []);
        for (const dir of dirs) {
          const [dr, dc] = DIR_VECTORS[dir];
          for (const [sr, sc] of covered) {
            for (const dist of [1, 2]) {
              const wr = sr + dr * dist;
              const wc = sc + dc * dist;
              if (wr < 0 || wr >= rows || wc < 0 || wc >= cols) continue;
              if (isArrowHidden(grid[wr][wc], 'black')) continue;

              const baseLevel = {
                id: 'tmp',
                chapter: 2,
                title: 'Tacked',
                role: 'lesson',
                mode: 'switcheroo',
                rows,
                cols,
                blinks: 1,
                walls: [[wr, wc]],
                targets: [],
                scraps: [scrap],
                trayArrows: [{ id: 'A1', dir, turn: 'CW', color: 'black' }],
                intent: '',
                expectedTrap: '',
                requiredEvents: ['WALL_BOUNCE'],
              };

              const startArrow = [{ id: 'A1', r: sr, c: sc, dir, turn: 'CW', color: 'black' }];
              const sim = simulateBlink(baseLevel, startArrow, [anchor], { recordFrames: false });
              if (sim.status !== 'SETTLED' || !sim.events.includes('WALL_BOUNCE')) continue;
              if (sim.ticks < 3 || sim.ticks > 5) continue;
              const fin = sim.finalArrows[0];
              if (fin.r === sr && fin.c === sc) continue;
              if (isArrowHidden(grid[fin.r][fin.c], 'black')) continue;

              const candLevel = { ...baseLevel, targets: [[fin.r, fin.c]] };
              if (findSolutionsFast(candLevel, 2).length !== 1) continue;

              const ver = fullVerify(candLevel);
              if (!ver) continue;

              const centerDist =
                Math.abs(sr - (rows - 1) / 2) +
                Math.abs(sc - (cols - 1) / 2) +
                Math.abs(fin.r - (rows - 1) / 2) +
                Math.abs(fin.c - (cols - 1) / 2);
              const sizeBonus = shape.length === 3 ? 12 : shape.length === 4 ? 10 : 8;
              const tickBonus = sim.ticks === 3 ? 10 : sim.ticks === 4 ? 12 : 6;
              const score = sizeBonus + tickBonus - centerDist * 2 + (dist === 1 ? 4 : 0);

              found.push({
                level: candLevel,
                audit: ver.audit,
                solveMs: ver.solveMs,
                shapeName,
                dir,
                rows,
                cols,
                score,
              });
            }
          }
        }
      }
    }
  }

  found.sort((a, b) => b.score - a.score);
  console.log(`  Found ${found.length} verified Tacked candidates.`);

  const chosen = [];
  const usedFamilies = new Set();
  const usedDirs = new Set();
  const shapeFamily = (n) => (n.startsWith('H') || n.startsWith('V') ? 'BAR' : n.startsWith('L3') ? 'L3' : 'T4');

  for (const item of found) {
    const fam = shapeFamily(item.shapeName);
    if (usedFamilies.has(fam) || usedDirs.has(item.dir)) continue;
    if (chosen.length === 1 && item.rows === chosen[0].rows) continue;
    usedFamilies.add(fam);
    usedDirs.add(item.dir);
    chosen.push(item);
    if (chosen.length === 3) break;
  }

  const letters = ['a', 'b', 'c'];
  return chosen.map((item, i) => {
    const sol = item.audit.effectiveSolutions[0];
    const a0 = sol.placedArrows[0];
    const [wr, wc] = item.level.walls[0];
    const [tr, tc] = item.level.targets[0];
    const lvl = {
      ...item.level,
      id: `ch2-00-tacked-${letters[i]}`,
      intent: `First Switcheroo lesson (zero aha): pinned ${item.shapeName} stays fixed; place A1(${item.dir}) under shadow at [${a0.r},${a0.c}] so it bounces CW off wall [${wr},${wc}] and brakes on lit target [${tr},${tc}].`,
      expectedTrap: `Placing A1 in open light freezes it immediately; placing it on another shadow cell misses wall [${wr},${wc}] and exits off-target.`,
    };
    const pitch = `Clean ${item.rows}x${item.cols} first Switcheroo lesson with pinned ${item.shapeName}, 1 wall, and 1 tray arrow (${item.dir}); only [${a0.r},${a0.c}] turns off [${wr},${wc}] onto [${tr},${tc}] (${sol.ticks} ticks, zero aha).`;
    return buildCandidateRecord(lvl, item.audit, 'ch2-00-tacked', pitch);
  });
}

// ---------------------------------------------------------------------------
// SLOT 2: ch2-offset (exercise, 5x6, CLASH_HEAD_ON decoy exercise — 3 distinct mechanisms)
// ---------------------------------------------------------------------------
function mineOffset() {
  console.log('\n=== Mining Slot 2: ch2-offset ===');
  const rng = createRng(20260207);
  const rows = 5;
  const cols = 6;
  const found = [];
  const seenKeys = new Set();

  // Sub-archetype 1: Perpendicular wall-turned into delayed head-on clash (2 arrows)
  // Sub-archetype 2: Antiparallel (R+L / D+U) head-on clash + early-freeze/wall follow-through (2 arrows)
  // Sub-archetype 3: Antiparallel head-on clash with wall-free / multi-pocket decoy lanes (2 arrows, or 3 arrows with lit statue)
  const perpPairs = [['R', 'U'], ['L', 'D'], ['R', 'D'], ['U', 'L']];
  const antiPairs = [['R', 'L'], ['D', 'U']];

  const TRIALS = 50000;
  for (let t = 0; t < TRIALS && found.length < 60; t++) {
    const wantAnti = t % 2 === 0;
    const scrapCount = pick(rng, [2, 2, 3]);
    const scraps = generateScrapLayout(rng, rows, cols, scrapCount, RICH_SCRAPS, 1);
    if (!scraps) continue;

    const wallCount = wantAnti ? pick(rng, [0, 0, 1, 2]) : pick(rng, [1, 1, 2]);
    const walls = [];
    const wallKeySet = new Set();
    for (let w = 0; w < wallCount; w++) {
      const wr = randInt(rng, 0, rows - 1);
      const wc = randInt(rng, 0, cols - 1);
      const k = `${wr},${wc}`;
      if (!wallKeySet.has(k)) {
        wallKeySet.add(k);
        walls.push([wr, wc]);
      }
    }

    const { grid, covered } = getCoveredAndLitCells(rows, cols, scraps, walls);
    if (covered.length < 6 || covered.length > 17) continue;

    const pair = pick(rng, wantAnti ? antiPairs : perpPairs);
    const trayArrows = canonicalTrayArrows(pair);
    const pinnedPlacements = scraps.map((s) => s.pinnedAt);

    const baseLevel = {
      id: 'tmp',
      chapter: 2,
      title: 'Offset',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: ['CLASH_HEAD_ON'],
    };

    for (let sTry = 0; sTry < 16; sTry++) {
      const c1 = pick(rng, covered);
      const c2 = pick(rng, covered);
      if (c1[0] === c2[0] && c1[1] === c2[1]) continue;

      const placed = [
        { ...trayArrows[0], r: c1[0], c: c1[1] },
        { ...trayArrows[1], r: c2[0], c: c2[1] },
      ];
      const sim = simulateBlink(baseLevel, placed, pinnedPlacements, { recordFrames: false });
      if (sim.status !== 'SETTLED' || !sim.events.includes('CLASH_HEAD_ON')) continue;
      if (sim.ticks < 4 || sim.ticks > 12) continue;

      const headOnTick = (sim.eventLog.find((e) => e.event === 'CLASH_HEAD_ON') || {}).tick || 1;
      const hasWall = sim.events.includes('WALL_BOUNCE');
      const hasEarly = sim.events.includes('EARLY_FREEZE_STATUE');
      // For antiparallel, require either headOnTick >= 2, or early-freeze, or wall bounce, or rich >= 5 tick decoy travel
      if (wantAnti && headOnTick < 2 && !hasEarly && !hasWall && sim.ticks < 5) continue;
      if (!wantAnti && headOnTick < 2) continue;

      const f0 = sim.finalArrows[0];
      const f1 = sim.finalArrows[1];
      if (f0.r === f1.r && f0.c === f1.c) continue;
      if (isArrowHidden(grid[f0.r][f0.c], 'black') || isArrowHidden(grid[f1.r][f1.c], 'black')) continue;
      const startKeys = new Set([`${c1[0]},${c1[1]}`, `${c2[0]},${c2[1]}`]);
      if (startKeys.has(`${f0.r},${f0.c}`) || startKeys.has(`${f1.r},${f1.c}`)) continue;

      const reqEvents = ['CLASH_HEAD_ON'];
      if (hasWall) reqEvents.push('WALL_BOUNCE');
      if (sim.events.includes('STATUE_BOUNCE')) reqEvents.push('STATUE_BOUNCE');
      if (hasEarly) reqEvents.push('EARLY_FREEZE_STATUE');

      let cand = {
        ...baseLevel,
        targets: [[f0.r, f0.c], [f1.r, f1.c]],
        requiredEvents: reqEvents,
      };

      const fast = findSolutionsFast(cand, 5);
      if (fast.length === 0) continue;
      if (fast.length > 1) {
        const pruned = tryPruneWithOneWall(cand, placed, 2);
        if (!pruned) continue;
        cand = pruned;
      }
      cand = stripUselessWalls(cand, 0);

      const ver = fullVerify(cand);
      if (!ver) continue;
      if (ver.audit.nearMissCount < 35) continue;
      if (ver.audit.solutionRatio > 0.02) continue;

      const sol = ver.audit.effectiveSolutions[0];
      if (!areAllArrowsCoupled(cand, sol)) continue;

      const actualHeadOnTick = getEventFirstTick(sol, 'CLASH_HEAD_ON');
      if (!actualHeadOnTick) continue;

      const dedupKey = `${cand.scraps.map((s) => s.id + '@' + s.pinnedAt).join(',')}|${cand.targets.join(';')}|${pair.join('')}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const centered = tryCenterLevel(cand, ver.audit);
      const finalCand = centered.level;
      const finalAudit = centered.audit;
      const finalSol = finalAudit.effectiveSolutions[0];
      const finalHeadOn = getEventFirstTick(finalSol, 'CLASH_HEAD_ON');

      const archetype = !wantAnti
        ? 'WALL_TURNED_HEAD_ON'
        : finalSol.events.includes('EARLY_FREEZE_STATUE')
          ? 'ANTI_CLASH_EARLY_FREEZE'
          : finalCand.walls.length === 0
            ? 'WALL_FREE_ANTI_DECOY'
            : 'ANTI_CLASH_WALL_BANK';

      const score =
        Math.min(finalAudit.nearMissCount, 200) * 1.1 +
        finalAudit.couplingDepth * 45 +
        (finalHeadOn >= 2 ? 35 : 0) +
        (finalHeadOn >= 3 ? 25 : 0) +
        (finalSol.events.includes('EARLY_FREEZE_STATUE') ? 60 : 0) +
        boardFramingScore(finalCand) * 1.2 -
        finalCand.walls.length * 8 -
        finalCand.scraps.length * 4;

      found.push({
        level: finalCand,
        audit: finalAudit,
        headOnTick: finalHeadOn,
        archetype,
        pairKey: pair.join(''),
        score,
      });
      break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  const byArch = {};
  for (const f of found) byArch[f.archetype] = (byArch[f.archetype] || 0) + 1;
  console.log(`  Found ${found.length} verified Offset candidates:`, byArch);

  const chosen = [];
  const usedArch = new Set();
  const usedPairs = new Set();
  const pickFirst = (pred) => {
    for (const item of found) {
      if (chosen.includes(item)) continue;
      if (pred(item)) {
        chosen.push(item);
        usedArch.add(item.archetype);
        usedPairs.add(item.pairKey);
        return true;
      }
    }
    return false;
  };

  // Aim for 3 genuinely distinct Offset mechanisms:
  // 1) Antiparallel head-on clash + early-freeze statue relay (or wall-free decoy pockets)
  pickFirst((it) => it.archetype === 'ANTI_CLASH_EARLY_FREEZE');
  // 2) Perpendicular wall-turned into delayed head-on clash
  pickFirst((it) => it.archetype === 'WALL_TURNED_HEAD_ON');
  // 3) Wall-free antiparallel decoy OR antiparallel post-clash wall bank on a distinct direction pair
  pickFirst((it) => it.archetype === 'WALL_FREE_ANTI_DECOY' && !usedPairs.has(it.pairKey));
  pickFirst((it) => it.archetype === 'ANTI_CLASH_WALL_BANK' && !usedPairs.has(it.pairKey));
  while (chosen.length < 3) {
    if (!pickFirst((it) => !usedArch.has(it.archetype))) {
      if (!pickFirst((it) => !usedPairs.has(it.pairKey))) {
        if (!pickFirst(() => true)) break;
      }
    }
  }

  const letters = ['a', 'b', 'c'];
  return chosen.map((item, i) => {
    const trimmed = trimZeroValueScraps(item.level, item.audit);
    const level = trimmed.level;
    const audit = trimmed.audit;
    const sol = audit.effectiveSolutions[0];
    const headOnTick = getEventFirstTick(sol, 'CLASH_HEAD_ON') || item.headOnTick;
    const archDesc = {
      ANTI_CLASH_EARLY_FREEZE: `antiparallel head-on clash + early-freeze statue relay`,
      WALL_TURNED_HEAD_ON: `wall-turned offset head-on clash on tick ${headOnTick}`,
      WALL_FREE_ANTI_DECOY: `wall-free antiparallel head-on clash across decoy shadow lanes`,
      ANTI_CLASH_WALL_BANK: `antiparallel head-on clash with post-clash wall bank`,
    }[item.archetype];

    const lvl = {
      ...level,
      id: `ch2-offset-${letters[i]}`,
      intent: `5x6 head-on swap decoy exercise (${archDesc}): place ${sol.placementText} to trigger ${sol.events.join(' + ')} and claim both targets while resisting ${audit.nearMissCount} 1-of-2 decoy placements.`,
      expectedTrap: `Shifting either arrow by 1 cell turns the head-on swap into a convergence clash or strands one arrow off-target (${audit.nearMissCount} 1-of-2 near misses).`,
    };
    const pitch = `5x6 Switcheroo (${archDesc}) hitting ${sol.events.join(' + ')} in ${sol.ticks} ticks with ${audit.nearMissCount} near misses and ${(audit.solutionRatio * 100).toFixed(2)}% ratio.`;
    return buildCandidateRecord(lvl, audit, 'ch2-offset', pitch);
  });
}

// ---------------------------------------------------------------------------
// SLOT 3: ch2-bumper (exercise, 5x6, 3 identical arrows for 2 targets, 1 pure lit statue)
// ---------------------------------------------------------------------------
function mineBumper() {
  console.log('\n=== Mining Slot 3: ch2-bumper ===');
  const rng = createRng(20260309);
  const rows = 5;
  const cols = 6;
  const found = [];
  const seenKeys = new Set();
  const dirs = ['R', 'D', 'L', 'U'];

  const TRIALS = 45000;
  for (let t = 0; t < TRIALS && found.length < 45; t++) {
    const scrapCount = pick(rng, [2, 2, 3]);
    // Single connected shadow silhouette makes Bumper boards visually iconic and clean!
    const scraps = generateScrapLayout(rng, rows, cols, scrapCount, RICH_SCRAPS, 1);
    if (!scraps) continue;

    const wallCount = pick(rng, [0, 1, 1, 2]);
    const walls = [];
    const wallKeySet = new Set();
    for (let w = 0; w < wallCount; w++) {
      const wr = randInt(rng, 0, rows - 1);
      const wc = randInt(rng, 0, cols - 1);
      const k = `${wr},${wc}`;
      if (!wallKeySet.has(k)) {
        wallKeySet.add(k);
        walls.push([wr, wc]);
      }
    }

    const { grid, covered, lit } = getCoveredAndLitCells(rows, cols, scraps, walls);
    if (covered.length < 5 || covered.length > 16 || lit.length < 5) continue;

    const litAdj = lit.filter(([r, c]) => {
      const nbs = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
      return nbs.some(([nr, nc]) => nr >= 0 && nr < rows && nc >= 0 && nc < cols && isArrowHidden(grid[nr][nc], 'black'));
    });
    if (litAdj.length === 0) continue;

    const dir = pick(rng, dirs);
    const trayArrows = canonicalTrayArrows([dir, dir, dir]);
    const pinnedPlacements = scraps.map((s) => s.pinnedAt);

    const baseLevel = {
      id: 'tmp',
      chapter: 2,
      title: 'Bumper',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: ['STATUE_BOUNCE'],
    };

    for (let sTry = 0; sTry < 20; sTry++) {
      const bCell = pick(rng, litAdj);
      const c1 = pick(rng, covered);
      const c2 = pick(rng, covered);
      if (c1[0] === c2[0] && c1[1] === c2[1]) continue;

      const placed = [
        { ...trayArrows[0], r: c1[0], c: c1[1] },
        { ...trayArrows[1], r: c2[0], c: c2[1] },
        { ...trayArrows[2], r: bCell[0], c: bCell[1] },
      ];
      const sim = simulateBlink(baseLevel, placed, pinnedPlacements, { recordFrames: false });
      if (sim.status !== 'SETTLED' || !sim.events.includes('STATUE_BOUNCE')) continue;
      if (sim.ticks < 4 || sim.ticks > 12) continue;

      const litHits = sim.eventLog.filter((e) => e.event === 'STATUE_BOUNCE' && e.arrows[1] === 'A3');
      if (litHits.length === 0) continue;

      const f0 = sim.finalArrows[0];
      const f1 = sim.finalArrows[1];
      if (f0.r === f1.r && f0.c === f1.c) continue;
      if (isArrowHidden(grid[f0.r][f0.c], 'black') || isArrowHidden(grid[f1.r][f1.c], 'black')) continue;
      const startKeys = new Set([`${c1[0]},${c1[1]}`, `${c2[0]},${c2[1]}`, `${bCell[0]},${bCell[1]}`]);
      if (startKeys.has(`${f0.r},${f0.c}`) || startKeys.has(`${f1.r},${f1.c}`)) continue;

      const reqEvents = ['STATUE_BOUNCE'];
      if (sim.events.includes('WALL_BOUNCE')) reqEvents.push('WALL_BOUNCE');
      if (sim.events.includes('EARLY_FREEZE_STATUE')) reqEvents.push('EARLY_FREEZE_STATUE');
      if (sim.events.includes('CLASH_CONVERGE')) reqEvents.push('CLASH_CONVERGE');
      if (sim.events.includes('CLASH_HEAD_ON')) reqEvents.push('CLASH_HEAD_ON');

      const hitters = new Set(litHits.map((h) => h.arrows[0]));
      const doubleDuty = hitters.size >= 2;
      if (!doubleDuty && reqEvents.length < 2) continue;

      let cand = {
        ...baseLevel,
        targets: [[f0.r, f0.c], [f1.r, f1.c]],
        requiredEvents: reqEvents,
      };

      const fast = findSolutionsFast(cand, 5);
      if (fast.length === 0) continue;
      if (fast.length > 1) {
        const pruned = tryPruneWithOneWall(cand, placed, 2);
        if (!pruned) continue;
        cand = pruned;
      }
      cand = stripUselessWalls(cand, 0);

      const ver = fullVerify(cand);
      if (!ver) continue;
      if (ver.audit.nearMissCount < 40) continue;
      if (ver.audit.solutionRatio > 0.02) continue;

      const sol = ver.audit.effectiveSolutions[0];
      if (!areAllArrowsCoupled(cand, sol)) continue;

      const litInfo = analyzeLitStatues(cand, sol);
      if (litInfo.litStarted.length !== 1 || litInfo.bouncedOffLit.length !== 1) continue;

      const centered = tryCenterLevel(cand, ver.audit);
      const finalCand = centered.level;
      const finalAudit = centered.audit;
      const finalSol = finalAudit.effectiveSolutions[0];
      const finalLit = analyzeLitStatues(finalCand, finalSol);
      if (finalLit.litStarted.length !== 1 || finalLit.bouncedOffLit.length !== 1) continue;

      const actualDoubleDuty = finalLit.bouncedOffLit[0].hitters.length >= 2;
      const dedupKey = `${finalCand.scraps.map((s) => s.id + '@' + s.pinnedAt).join(',')}|${dir}|${finalCand.targets.join(';')}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const hasEarlyFreeze = finalSol.events.includes('EARLY_FREEZE_STATUE');
      const hasWallBounce = finalSol.events.includes('WALL_BOUNCE');
      const hasClash = finalSol.events.includes('CLASH_CONVERGE') || finalSol.events.includes('CLASH_HEAD_ON');
      const score =
        Math.min(finalAudit.nearMissCount, 350) * 0.7 +
        finalAudit.couplingDepth * 45 +
        (actualDoubleDuty ? 80 : 0) +
        (hasEarlyFreeze ? 55 : 0) +
        (hasWallBounce ? 25 : 0) +
        (hasClash ? 45 : 0) +
        boardFramingScore(finalCand) * 1.4 -
        finalCand.walls.length * 10 -
        finalCand.scraps.length * 5;

      found.push({
        level: finalCand,
        audit: finalAudit,
        dir,
        doubleDuty: actualDoubleDuty,
        hasEarlyFreeze,
        hasWallBounce,
        hasClash,
        litArrow: finalLit.bouncedOffLit[0].arrow,
        score,
      });
      break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  console.log(`  Found ${found.length} verified Bumper candidates.`);

  const chosen = [];
  const usedDirs = new Set();
  const pickFirst = (pred) => {
    for (const item of found) {
      if (chosen.includes(item)) continue;
      if (pred(item)) {
        chosen.push(item);
        usedDirs.add(item.dir);
        return true;
      }
    }
    return false;
  };

  // 1) Shared double-duty lit bumper (BOTH runners bounce off the 1 lit bumper!)
  pickFirst((it) => it.doubleDuty);
  // 2) Pinball 3-event bumper (STATUE_BOUNCE + EARLY_FREEZE_STATUE + WALL_BOUNCE) on distinct dir
  pickFirst((it) => it.hasEarlyFreeze && it.hasWallBounce && !usedDirs.has(it.dir));
  // 3) Wall-free (or clash-coupled) lit bumper on a 3rd distinct dir
  pickFirst((it) => (it.level.walls.length === 0 || it.hasClash) && !usedDirs.has(it.dir));
  while (chosen.length < 3) {
    if (!pickFirst((it) => !usedDirs.has(it.dir))) {
      if (!pickFirst(() => true)) break;
    }
  }

  const letters = ['a', 'b', 'c'];
  return chosen.map((item, i) => {
    const trimmed = trimZeroValueScraps(item.level, item.audit, (cand, aud) => {
      const li = analyzeLitStatues(cand, aud.effectiveSolutions[0]);
      return li.litStarted.length === 1 && li.bouncedOffLit.length === 1;
    });
    const level = trimmed.level;
    const audit = trimmed.audit;
    const sol = audit.effectiveSolutions[0];
    const li = analyzeLitStatues(level, sol);
    const b = li.bouncedOffLit[0].arrow;
    const doubleDuty = li.bouncedOffLit[0].hitters.length >= 2;
    const roleDesc = doubleDuty
      ? `shared lit bumper deflecting BOTH runners`
      : sol.events.includes('EARLY_FREEZE_STATUE') && sol.events.includes('WALL_BOUNCE')
        ? `lit bumper completing a 3-event wall + early-freeze relay`
        : sol.events.includes('EARLY_FREEZE_STATUE')
          ? `wall-free lit bumper paired with an early-freeze statue`
          : `lit bumper coupled with ${sol.events.filter((e) => e !== 'STATUE_BOUNCE').join(' + ')}`;

    const lvl = {
      ...level,
      id: `ch2-bumper-${letters[i]}`,
      intent: `5x6 lit-statue 2-target decoy exercise (3 identical ${item.dir} arrows): park ${b.id} in open light at [${b.r},${b.c}] as a ${roleDesc}, routing the other two onto ${level.targets.map((t) => `[${t}]`).join(' and ')}.`,
      expectedTrap: `Dropping all three identical ${item.dir} arrows into shadow—or parking the bumper one cell off—fills at most one target (${audit.nearMissCount} near misses).`,
    };
    const pitch = `3 identical ${item.dir} arrows on 5x6 with ${b.id}@[${b.r},${b.c}] acting as a ${roleDesc}; hits ${sol.events.join(' + ')} (${audit.nearMissCount} near misses, ${(audit.solutionRatio * 100).toFixed(2)}% ratio).`;
    return buildCandidateRecord(lvl, audit, 'ch2-bumper', pitch);
  });
}

// ---------------------------------------------------------------------------
// SLOT 4: ch2-slipstream (exercise, 6x5, same-tick vacate/follow and/or chain-block)
// ---------------------------------------------------------------------------
function mineSlipstream() {
  console.log('\n=== Mining Slot 4: ch2-slipstream ===');
  const rng = createRng(20260419);
  const rows = 6;
  const cols = 5;
  const found = [];
  const seenKeys = new Set();

  const dirSets = [
    ['D', 'D'],
    ['U', 'U'],
    ['R', 'R'],
    ['L', 'L'],
    ['D', 'R'],
    ['D', 'L'],
    ['U', 'R'],
    ['U', 'L'],
    ['D', 'D', 'R'],
    ['D', 'D', 'L'],
    ['U', 'U', 'R'],
    ['R', 'R', 'D'],
    ['L', 'L', 'U'],
  ];

  const TRIALS = 55000;
  for (let t = 0; t < TRIALS && found.length < 60; t++) {
    const scrapCount = pick(rng, [2, 2, 3]);
    const scraps = generateScrapLayout(rng, rows, cols, scrapCount, RICH_SCRAPS, 1);
    if (!scraps) continue;

    const wallCount = pick(rng, [0, 1, 1, 2]);
    const walls = [];
    const wallKeySet = new Set();
    for (let w = 0; w < wallCount; w++) {
      const wr = randInt(rng, 0, rows - 1);
      const wc = randInt(rng, 0, cols - 1);
      const k = `${wr},${wc}`;
      if (!wallKeySet.has(k)) {
        wallKeySet.add(k);
        walls.push([wr, wc]);
      }
    }

    const { grid, covered, lit } = getCoveredAndLitCells(rows, cols, scraps, walls);
    if (covered.length < 5 || covered.length > 17) continue;

    const dirs = pick(rng, dirSets);
    const trayArrows = canonicalTrayArrows(dirs);
    const pinnedPlacements = scraps.map((s) => s.pinnedAt);

    const covSet = new Set(covered.map(([r, c]) => `${r},${c}`));
    const adjacentPairs = [];
    for (const [r, c] of covered) {
      for (const d of ['U', 'R', 'D', 'L']) {
        const [dr, dc] = DIR_VECTORS[d];
        if (covSet.has(`${r + dr},${c + dc}`)) {
          adjacentPairs.push([[r, c], [r + dr, c + dc], d]);
        }
      }
    }
    if (adjacentPairs.length === 0) continue;

    const baseLevel = {
      id: 'tmp',
      chapter: 2,
      title: 'Slipstream',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    for (let sTry = 0; sTry < 16; sTry++) {
      const [backCell, frontCell, stepDir] = pick(rng, adjacentPairs);
      let placed;
      if (trayArrows.length === 2) {
        const idxMatch = trayArrows.findIndex((a) => a.dir === stepDir);
        if (idxMatch === 0) {
          placed = [
            { ...trayArrows[0], r: backCell[0], c: backCell[1] },
            { ...trayArrows[1], r: frontCell[0], c: frontCell[1] },
          ];
        } else if (idxMatch === 1) {
          placed = [
            { ...trayArrows[0], r: frontCell[0], c: frontCell[1] },
            { ...trayArrows[1], r: backCell[0], c: backCell[1] },
          ];
        } else {
          const c1 = pick(rng, covered);
          const c2 = pick(rng, covered);
          if (c1[0] === c2[0] && c1[1] === c2[1]) continue;
          placed = [
            { ...trayArrows[0], r: c1[0], c: c1[1] },
            { ...trayArrows[1], r: c2[0], c: c2[1] },
          ];
        }
      } else {
        const pool3 = rng() < 0.75 ? covered : lit;
        if (pool3.length === 0) continue;
        const c3 = pick(rng, pool3);
        if (
          (c3[0] === backCell[0] && c3[1] === backCell[1]) ||
          (c3[0] === frontCell[0] && c3[1] === frontCell[1])
        ) {
          continue;
        }
        const cells = [backCell, frontCell, c3];
        if (trayArrows[0].dir !== stepDir && trayArrows[2].dir === stepDir) {
          [cells[0], cells[2]] = [cells[2], cells[0]];
        }
        placed = trayArrows.map((ta, i) => ({ ...ta, r: cells[i][0], c: cells[i][1] }));
      }

      const sim = simulateBlink(baseLevel, placed, pinnedPlacements, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.events.length === 0) continue;
      if (sim.ticks < 3 || sim.ticks > 12) continue;

      const slip = analyzeSlipstreamFrames(baseLevel, sim.frames);
      if (!slip.hasVacateFollow && !slip.hasChainBlock) continue;

      const startKeys = new Set(placed.map((a) => `${a.r},${a.c}`));
      const targetCandidates = [];
      const seenFin = new Set();
      for (const fa of sim.finalArrows) {
        const fk = `${fa.r},${fa.c}`;
        if (startKeys.has(fk) || seenFin.has(fk)) continue;
        if (isArrowHidden(grid[fa.r][fa.c], 'black')) continue;
        seenFin.add(fk);
        targetCandidates.push([fa.r, fa.c]);
      }
      if (targetCandidates.length < 2) continue;

      let cand = {
        ...baseLevel,
        targets: targetCandidates,
        requiredEvents: [...sim.events],
      };

      const fast = findSolutionsFast(cand, 5);
      if (fast.length === 0) continue;
      if (fast.length > 1) {
        const pruned = tryPruneWithOneWall(cand, placed, 2);
        if (!pruned) continue;
        cand = pruned;
      }
      cand = stripUselessWalls(cand, 0);

      const ver = fullVerify(cand);
      if (!ver) continue;
      if (ver.audit.nearMissCount < 25) continue;
      if (ver.audit.solutionRatio > 0.02) continue;

      const sol = ver.audit.effectiveSolutions[0];
      // Enforce full causal coupling of EVERY arrow (no detached 1-step side runners!)
      if (!areAllArrowsCoupled(cand, sol)) continue;

      const realSlip = analyzeSlipstreamFrames(cand, sol.frames);
      if (!realSlip.hasVacateFollow && !realSlip.hasChainBlock) continue;

      const centered = tryCenterLevel(cand, ver.audit);
      const finalCand = centered.level;
      const finalAudit = centered.audit;
      const finalSol = finalAudit.effectiveSolutions[0];
      const finalSlip = analyzeSlipstreamFrames(finalCand, finalSol.frames);
      if (!finalSlip.hasVacateFollow && !finalSlip.hasChainBlock) continue;

      const dedupKey = `${finalCand.scraps.map((s) => s.id + '@' + s.pinnedAt).join(',')}|${dirs.join('')}|${finalCand.targets.join(';')}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const both = finalSlip.hasVacateFollow && finalSlip.hasChainBlock;
      const hasInlineChain = finalSlip.chainBlocks.some((cb) => cb.inline);
      const score =
        (both ? 120 : 0) +
        (finalSlip.hasInlineFollow ? 65 : 0) +
        (hasInlineChain ? 55 : 0) +
        (finalSlip.hasChainBlock ? 45 : 0) +
        (finalSlip.hasVacateFollow ? 35 : 0) +
        Math.min(finalAudit.nearMissCount, 200) * 0.75 +
        finalAudit.couplingDepth * 35 +
        boardFramingScore(finalCand) * 1.3 -
        finalCand.walls.length * 8;

      found.push({
        level: finalCand,
        audit: finalAudit,
        solveMs: centered.solveMs || ver.solveMs,
        slip: finalSlip,
        dirKey: dirs.join(''),
        arrowCount: trayArrows.length,
        both,
        hasInlineChain,
        score,
      });
      break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  console.log(`  Found ${found.length} verified fully-coupled Slipstream candidates.`);

  const chosen = [];
  const usedDirKeys = new Set();
  const pickFirst = (pred) => {
    for (const item of found) {
      if (chosen.includes(item)) continue;
      if (pred(item)) {
        chosen.push(item);
        usedDirKeys.add(item.dirKey);
        return true;
      }
    }
    return false;
  };

  // 1) BOTH inline vacate/follow AND chain-block (the ultimate Slipstream combo!)
  pickFirst((it) => it.both && it.slip.hasInlineFollow);
  // 2) Clean 2-arrow inline vacate/follow (e.g. same-heading drafting + early-freeze statue!)
  pickFirst((it) => it.arrowCount === 2 && it.slip.hasInlineFollow && !usedDirKeys.has(it.dirKey));
  // 3) Clean 2-arrow chain-block peel-off (or 3-arrow combo on a distinct dirKey)
  pickFirst((it) => it.arrowCount === 2 && it.slip.hasChainBlock && !usedDirKeys.has(it.dirKey));
  while (chosen.length < 3) {
    if (!pickFirst((it) => !usedDirKeys.has(it.dirKey))) {
      if (!pickFirst(() => true)) break;
    }
  }

  const letters = ['a', 'b', 'c'];
  return chosen.map((item, i) => {
    const trimmed = trimZeroValueScraps(item.level, item.audit, (cand, aud) => {
      const sl = analyzeSlipstreamFrames(cand, aud.effectiveSolutions[0].frames);
      return sl.hasVacateFollow || sl.hasChainBlock;
    });
    const level = trimmed.level;
    const audit = trimmed.audit;
    const sol = audit.effectiveSolutions[0];
    const slip = analyzeSlipstreamFrames(level, sol.frames);
    const parts = [];
    if (slip.hasVacateFollow) {
      const v = slip.vacateFollows.find((x) => x.inline) || slip.vacateFollows[0];
      parts.push(`${v.inline ? 'inline ' : ''}same-tick vacate/follow (${v.follower} steps into [${v.cell}] vacated by ${v.leader} on T${v.tick})`);
    }
    if (slip.hasChainBlock) {
      const cb = slip.chainBlocks[0];
      parts.push(`chain-block (${cb.blocker}'s turn at [${cb.cell}] forces ${cb.blocked} to turn on T${cb.tick})`);
    }
    const mechSummary = parts.join(' + ');
    const lvl = {
      ...level,
      id: `ch2-slipstream-${letters[i]}`,
      intent: `6x5 slipstream exercise (${item.arrowCount} coupled arrows) featuring ${mechSummary}, triggering ${sol.events.join(' + ')} (${sol.placementText}).`,
      expectedTrap: `Spacing the trailing arrow 1 cell back—or swapping arrow positions—breaks the simultaneous vacate/chain-block timing (${audit.nearMissCount} near misses).`,
    };
    const pitch = `6x5 fully-coupled Switcheroo featuring ${mechSummary} with ${sol.events.join(' + ')}; ${audit.nearMissCount} near misses, ${(audit.solutionRatio * 100).toFixed(2)}% ratio.`;
    return buildCandidateRecord(lvl, audit, 'ch2-slipstream', pitch);
  });
}

// ---------------------------------------------------------------------------
// SLOT 5 (Round 3 Rebuild): ch2-clockwork
// 3 tray arrows (at least 2 identical) + 2 targets on 5x6 or 6x6
// TRUE 3-PILLAR PROOF:
//   1. Pure lit motionless statue S (!isArrowHidden at T0, FROZEN all ticks, hit in STATUE_BOUNCE)
//   2. Different early-freeze statue E (isArrowHidden at T0, moved, hit in EARLY_FREEZE_STATUE)
//   3. CLASH_HEAD_ON between the two moving arrows
//   4. Zero untouched pinned scraps; removing ANY pinned scrap breaks solvability
//   5. ticks 5..8, nearMiss >= 40, raw=1 eff=1, solveMs < 480, zero warnings
// ---------------------------------------------------------------------------
function verifyClockwork3Pillars(level, audit) {
  if (!audit || audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) return null;
  if (audit.redundantPieces.length > 0) return null;
  if (audit.nearMissCount < 40) return null;
  if ((level.trayArrows || []).length !== 3 || (level.targets || []).length !== 2) return null;

  // At least 2 identical arrows for role ambiguity, all black CW
  const dirs = level.trayArrows.map((a) => a.dir);
  if (new Set(dirs).size > 2) return null;
  if (level.trayArrows.some((a) => (a.turn || 'CW') !== 'CW' || (a.color || 'black') !== 'black')) return null;
  if (level.scraps.some((s) => (s.kind || 'opaque') !== 'opaque')) return null;

  const sol = audit.effectiveSolutions[0];
  if (sol.ticks < 5 || sol.ticks > 8) return null;

  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, null);
  const frames = sol.frames || [];
  const eventLog = sol.eventLog || [];

  // Pillar 1: Pure lit motionless statue S
  const pureLitStatues = [];
  for (const a of sol.placedArrows) {
    if (isArrowHidden(grid[a.r][a.c], 'black')) continue;
    const neverMoved = frames.every((f) => {
      const fa = f.actions.find((x) => x.id === a.id);
      return fa && fa.action === 'FROZEN';
    });
    if (!neverMoved) continue;
    const hitEvents = eventLog.filter((ev) => ev.event === 'STATUE_BOUNCE' && ev.arrows[1] === a.id);
    if (hitEvents.length > 0) {
      pureLitStatues.push({ arrow: a, hits: hitEvents });
    }
  }
  if (pureLitStatues.length !== 1) return null;
  const S = pureLitStatues[0].arrow;

  // Pillar 2: Different early-freeze statue E (started covered, moved, hit in EARLY_FREEZE_STATUE)
  const earlyStatues = [];
  for (const a of sol.placedArrows) {
    if (a.id === S.id) continue;
    if (!isArrowHidden(grid[a.r][a.c], 'black')) continue;
    const didMove = frames.some((f) => {
      const fa = f.actions.find((x) => x.id === a.id);
      return fa && fa.action === 'MOVE';
    });
    if (!didMove) continue;
    const efEvents = eventLog.filter((ev) => ev.event === 'EARLY_FREEZE_STATUE' && ev.arrows[1] === a.id);
    if (efEvents.length > 0) {
      earlyStatues.push({ arrow: a, hits: efEvents });
    }
  }
  if (earlyStatues.length < 1) return null;
  const E = earlyStatues[0].arrow;

  // Pillar 3: CLASH_HEAD_ON between the two moving arrows
  const headOnEv = eventLog.find(
    (ev) => ev.event === 'CLASH_HEAD_ON' && !ev.arrows.includes(S.id)
  );
  if (!headOnEv) return null;

  const R = sol.placedArrows.find((a) => a.id !== S.id && a.id !== E.id);
  if (!R) return null;

  // Pillar 4: Zero untouched pinned scraps & every scrap strictly necessary
  const visitedCells = new Set();
  for (const a of sol.placedArrows) visitedCells.add(`${a.r},${a.c}`);
  for (const f of frames) {
    for (const a of f.actions) {
      visitedCells.add(`${a.from[0]},${a.from[1]}`);
      visitedCells.add(`${a.to[0]},${a.to[1]}`);
    }
  }

  for (const sc of level.scraps) {
    const [ar, ac] = sc.pinnedAt;
    const touched = sc.shape.some(([dr, dc]) => visitedCells.has(`${ar + dr},${ac + dc}`));
    if (!touched) return null;
  }

  // Check shadow utilization (avoid bloated dead shadow wings)
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  let totalCov = 0;
  let visitedCov = 0;
  for (let r = 0; r < level.rows; r++) {
    for (let c = 0; c < level.cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      if (isArrowHidden(grid[r][c], 'black')) {
        totalCov++;
        if (visitedCells.has(`${r},${c}`)) visitedCov++;
      }
    }
  }
  const utilization = totalCov > 0 ? visitedCov / totalCov : 0;
  if (utilization < 0.5) return null;

  // Ablation: removing ANY single pinned scrap MUST break solvability
  for (let i = 0; i < level.scraps.length; i++) {
    const withoutScrap = {
      ...level,
      scraps: level.scraps.filter((_, idx) => idx !== i),
    };
    const withoutPlacements = withoutScrap.scraps.map((s) => s.pinnedAt);
    const replay = simulateBlink(withoutScrap, sol.placedArrows, withoutPlacements, { recordFrames: false });
    if (replay.won) return null;
    if (findSolutionsFast(withoutScrap, 1).length > 0) return null;
  }

  return {
    S,
    E,
    R,
    litHits: pureLitStatues[0].hits,
    earlyHits: earlyStatues[0].hits,
    headOnTick: headOnEv.tick,
    utilization,
    visitedCov,
    totalCov,
  };
}

/**
 * Fast forward-sim filter for True 3-Pillar Clockwork trajectories before running uniqueness search.
 */
function quickCheck3PillarsSim(grid, placed, sim, litArrowId) {
  if (sim.status !== 'SETTLED') return false;
  if (sim.ticks < 5 || sim.ticks > 8) return false;
  if (
    !sim.events.includes('CLASH_HEAD_ON') ||
    !sim.events.includes('EARLY_FREEZE_STATUE') ||
    !sim.events.includes('STATUE_BOUNCE')
  ) {
    return false;
  }
  // Pure lit statue must be hit in STATUE_BOUNCE
  if (!sim.eventLog.some((e) => e.event === 'STATUE_BOUNCE' && e.arrows[1] === litArrowId)) {
    return false;
  }
  // A DIFFERENT arrow must be hit in EARLY_FREEZE_STATUE
  if (!sim.eventLog.some((e) => e.event === 'EARLY_FREEZE_STATUE' && e.arrows[1] !== litArrowId)) {
    return false;
  }
  // Both moving arrows must end on distinct lit non-start cells (exact 2 targets!)
  const startKeys = new Set(placed.map((a) => `${a.r},${a.c}`));
  const targets = [];
  const seen = new Set();
  for (const fa of sim.finalArrows) {
    if (fa.id === litArrowId) continue;
    const fk = `${fa.r},${fa.c}`;
    if (startKeys.has(fk) || seen.has(fk)) return false;
    if (isArrowHidden(grid[fa.r][fa.c], 'black')) return false;
    seen.add(fk);
    targets.push([fa.r, fa.c]);
  }
  if (targets.length !== 2) return false;
  return targets;
}

function mineClockworkPass({ seed, rows, cols, maxHits, trials, mode, label }) {
  const t0 = performance.now();
  const rng = createRng(seed);
  const found = [];
  const seenKeys = new Set();

  // Compact shapes that minimize dead shadow space
  const CW_SCRAPS = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3', 'L3_TR', 'L3_BR', 'L3_TL', 'T4', 'T4_D', 'T4_L', 'T4_R', 'Plus', 'R2x3', 'R3x2', 'P3'];

  const antiTriples = [
    ['R', 'L', 'L'],
    ['L', 'R', 'R'],
    ['D', 'U', 'U'],
    ['U', 'D', 'D'],
  ];
  const perpTriples = [
    ['R', 'R', 'D'], ['R', 'R', 'U'],
    ['L', 'L', 'D'], ['L', 'L', 'U'],
    ['D', 'D', 'R'], ['D', 'D', 'L'],
    ['U', 'U', 'R'], ['U', 'U', 'L'],
  ];
  const identicalTriples = [
    ['R', 'R', 'R'],
    ['L', 'L', 'L'],
    ['D', 'D', 'D'],
    ['U', 'U', 'U'],
  ];

  const triplePool =
    mode === 'anti' ? antiTriples : mode === 'perp' ? perpTriples : identicalTriples;

  let simHits = 0;

  for (let t = 0; t < trials && found.length < maxHits; t++) {
    // 1 or 2 compact connected scraps -> tight shadow, zero dead space!
    const scrapCount = pick(rng, [1, 2, 2]);
    const scraps = generateScrapLayout(rng, rows, cols, scrapCount, CW_SCRAPS, 1);
    if (!scraps) continue;

    // Precompute shadow and shadow-adjacent lit cells BEFORE picking walls!
    const { grid: baseGrid, covered: baseCovered, lit: baseLit } = getCoveredAndLitCells(rows, cols, scraps, []);
    if (baseCovered.length < 4 || baseCovered.length > 12) continue;

    const allLitAdj = baseLit.filter(([r, c]) => {
      const nbs = [[r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]];
      return nbs.some(([nr, nc]) => nr >= 0 && nr < rows && nc >= 0 && nc < cols && isArrowHidden(baseGrid[nr][nc], 'black'));
    });
    // Need >= 2 walls + 1 lit statue S + 2 targets on litAdj -> need at least 5 litAdj cells
    if (allLitAdj.length < 5) continue;

    // By the CW 270-degree return theorem, 2 or 3 walls adjacent to shadow + lit statue S
    // form the exact turning pocket needed for a runner to loop back and hit its early-frozen clash partner!
    const wallCount = pick(rng, [2, 2, 3, 3]);
    const walls = [];
    const usedWallIdx = new Set();
    for (let w = 0; w < wallCount; w++) {
      const idx = randInt(rng, 0, allLitAdj.length - 1);
      if (!usedWallIdx.has(idx)) {
        usedWallIdx.add(idx);
        walls.push(allLitAdj[idx]);
      }
    }
    if (walls.length < 2) continue;

    const litAdj = allLitAdj.filter((_, idx) => !usedWallIdx.has(idx));
    if (litAdj.length < 3) continue;

    const dirs = pick(rng, triplePool);
    const trayArrows = canonicalTrayArrows(dirs);
    const pinnedPlacements = scraps.map((s) => s.pinnedAt);

    const baseLevel = {
      id: 'tmp',
      chapter: 2,
      title: 'Clockwork',
      role: 'exam',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: [],
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: ['CLASH_HEAD_ON', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE'],
    };

    // Build candidate starting triples (2 arrows in baseCovered, 1 pure lit statue S in litAdj)
    const testTriples = [];

    if (mode === 'anti') {
      const singleIdx = trayArrows[0].dir === trayArrows[1].dir ? 2 : 0;
      const pairIdxA = singleIdx === 0 ? 1 : 0;
      const pairIdxB = singleIdx === 0 ? 2 : 1;
      const singleDir = trayArrows[singleIdx].dir;
      const isHoriz = singleDir === 'R' || singleDir === 'L';
      const [dr, dc] = DIR_VECTORS[singleDir];

      // Enumerate ALL facing covered pairs on the same row/col!
      const facingPairs = [];
      for (let i = 0; i < baseCovered.length; i++) {
        for (let j = 0; j < baseCovered.length; j++) {
          if (i === j) continue;
          const a = baseCovered[i];
          const b = baseCovered[j];
          if (isHoriz ? a[0] !== b[0] : a[1] !== b[1]) continue;
          const delta = isHoriz ? (b[1] - a[1]) * dc : (b[0] - a[0]) * dr;
          if (delta > 0 && delta <= 3) {
            facingPairs.push([a, b]);
          }
        }
      }
      if (facingPairs.length === 0) continue;

      // Test every facing pair x every litAdj cell for S (exhaustive on compact shadows!)
      const maxPairs = Math.min(facingPairs.length, 14);
      for (let p = 0; p < maxPairs; p++) {
        const [aCell, bCell] = facingPairs[p];
        for (let sIdx = 0; sIdx < litAdj.length; sIdx++) {
          const sCell = litAdj[sIdx];
          const placed = new Array(3);
          placed[singleIdx] = { ...trayArrows[singleIdx], r: aCell[0], c: aCell[1] };
          placed[pairIdxA] = { ...trayArrows[pairIdxA], r: bCell[0], c: bCell[1] };
          placed[pairIdxB] = { ...trayArrows[pairIdxB], r: sCell[0], c: sCell[1] };
          testTriples.push({ placed, litId: placed[pairIdxB].id });
        }
      }
    } else if (mode === 'perp') {
      const singleIdx = trayArrows[0].dir === trayArrows[1].dir ? 2 : 0;
      const pairIdxA = singleIdx === 0 ? 1 : 0;
      const pairIdxB = singleIdx === 0 ? 2 : 1;
      // Sample 60 targeted pairs (one of the pair or the singleton parked in litAdj!)
      for (let k = 0; k < 60; k++) {
        const c1 = pick(rng, baseCovered);
        const c2 = pick(rng, baseCovered);
        if (c1[0] === c2[0] && c1[1] === c2[1]) continue;
        const sCell = pick(rng, litAdj);
        const litIsPair = rng() < 0.7;
        const placed = new Array(3);
        if (litIsPair) {
          placed[singleIdx] = { ...trayArrows[singleIdx], r: c1[0], c: c1[1] };
          placed[pairIdxA] = { ...trayArrows[pairIdxA], r: c2[0], c: c2[1] };
          placed[pairIdxB] = { ...trayArrows[pairIdxB], r: sCell[0], c: sCell[1] };
          testTriples.push({ placed, litId: placed[pairIdxB].id });
        } else {
          placed[pairIdxA] = { ...trayArrows[pairIdxA], r: c1[0], c: c1[1] };
          placed[pairIdxB] = { ...trayArrows[pairIdxB], r: c2[0], c: c2[1] };
          placed[singleIdx] = { ...trayArrows[singleIdx], r: sCell[0], c: sCell[1] };
          testTriples.push({ placed, litId: placed[singleIdx].id });
        }
      }
    } else {
      // All 3 identical!
      for (let k = 0; k < 70; k++) {
        const c1 = pick(rng, baseCovered);
        const c2 = pick(rng, baseCovered);
        if (c1[0] === c2[0] && c1[1] === c2[1]) continue;
        const sCell = pick(rng, litAdj);
        const placed = [
          { ...trayArrows[0], r: c1[0], c: c1[1] },
          { ...trayArrows[1], r: c2[0], c: c2[1] },
          { ...trayArrows[2], r: sCell[0], c: sCell[1] },
        ];
        testTriples.push({ placed, litId: 'A3' });
      }
    }

    let hitOnBoard = false;
    for (const { placed, litId } of testTriples) {
      if (hitOnBoard) break;

      const sim = simulateBlink(baseLevel, placed, pinnedPlacements, { recordFrames: false });
      const targets = quickCheck3PillarsSim(baseGrid, placed, sim, litId);
      if (!targets) continue;

      const reqEvents = ['CLASH_HEAD_ON', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE'];
      if (sim.events.includes('WALL_BOUNCE')) reqEvents.push('WALL_BOUNCE');
      if (sim.events.includes('CLASH_CONVERGE')) reqEvents.push('CLASH_CONVERGE');

      let cand = {
        ...baseLevel,
        targets,
        requiredEvents: reqEvents,
      };

      if (getLegalArrowCells(cand).length > 32) continue;
      simHits++;

      const fast = findSolutionsFast(cand, 4);
      if (fast.length === 0) continue;
      if (fast.length > 1) {
        const pruned = tryPruneWithOneWall(cand, placed, 4);
        if (!pruned) continue;
        cand = pruned;
      }

      // Strip any wall that is neither bounced off nor required for uniqueness
      const bouncedWallKeys = new Set(
        sim.eventLog.filter((e) => e.event === 'WALL_BOUNCE').map((e) => `${e.cell[0]},${e.cell[1]}`)
      );
      for (let wi = cand.walls.length - 1; wi >= 0; wi--) {
        const wk = `${cand.walls[wi][0]},${cand.walls[wi][1]}`;
        if (bouncedWallKeys.has(wk)) continue;
        const test = { ...cand, walls: cand.walls.filter((_, idx) => idx !== wi) };
        if (getLegalArrowCells(test).length > 32) continue;
        if (findSolutionsFast(test, 2).length === 1) {
          cand = test;
        }
      }

      const ver = fullVerify(cand, 460);
      if (!ver) continue;

      const pillars = verifyClockwork3Pillars(cand, ver.audit);
      if (!pillars) continue;

      // Center cleanly on the board while preserving all 3 pillars!
      const centered = tryCenterLevel(cand, ver.audit, 460);
      let finalCand = cand;
      let finalAudit = ver.audit;
      let finalPillars = pillars;
      let finalMs = ver.solveMs;

      const cPillars = verifyClockwork3Pillars(centered.level, centered.audit);
      if (cPillars) {
        finalCand = centered.level;
        finalAudit = centered.audit;
        finalPillars = cPillars;
        finalMs = centered.solveMs || ver.solveMs;
      }

      const dedupKey = `${finalCand.rows}x${finalCand.cols}|${finalCand.scraps.map((s) => s.id + '@' + s.pinnedAt).join(',')}|${dirs.join('')}|${finalCand.targets.join(';')}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const sol = finalAudit.effectiveSolutions[0];
      const allWallsBounced = finalCand.walls.every(([wr, wc]) =>
        sol.eventLog.some((e) => e.event === 'WALL_BOUNCE' && e.cell[0] === wr && e.cell[1] === wc)
      );

      const score =
        finalPillars.utilization * 120 +
        (allWallsBounced ? 60 : 0) +
        (finalCand.scraps.length === 1 ? 50 : finalCand.scraps.length === 2 ? 30 : 0) +
        (dirs[0] === dirs[1] && dirs[1] === dirs[2] ? 45 : 0) +
        (finalPillars.headOnTick >= 2 ? 30 : 0) +
        Math.min(finalAudit.nearMissCount, 300) * 0.45 +
        finalAudit.couplingDepth * 25 +
        (sol.ticks >= 6 && sol.ticks <= 7 ? 20 : 10) +
        boardFramingScore(finalCand) * 1.2 -
        finalCand.walls.length * 15;

      found.push({
        level: finalCand,
        audit: finalAudit,
        pillars: finalPillars,
        solveMs: finalMs,
        mode,
        dirKey: dirs.join(''),
        allWallsBounced,
        score,
      });

      console.log(
        `  [${label} #${found.length}] ${finalCand.rows}x${finalCand.cols} trial=${t} simHits=${simHits} dirs=${dirs.join('')} scraps=${finalCand.scraps.map((s) => s.id).join('+')} walls=${finalCand.walls.length}(allHit=${allWallsBounced}) util=${finalPillars.visitedCov}/${finalPillars.totalCov} ticks=${sol.ticks} nm=${finalAudit.nearMissCount} ms=${finalMs.toFixed(0)}`
      );
      hitOnBoard = true;
    }
  }

  console.log(`  [${label}] Found ${found.length} verified 3-pillar Clockwork candidates (${simHits} simHits) in ${((performance.now() - t0) / 1000).toFixed(1)}s.`);
  return found;
}

function mineClockwork() {
  console.log('\n=== Mining Slot 5 (Round 3 Rebuild): ch2-clockwork ===');
  const pool = [
    ...mineClockworkPass({ seed: 20260601, rows: 5, cols: 6, maxHits: 12, trials: 18000, mode: 'anti', label: '5x6-anti' }),
    ...mineClockworkPass({ seed: 20260617, rows: 5, cols: 6, maxHits: 8, trials: 25000, mode: 'perp', label: '5x6-perp' }),
    ...mineClockworkPass({ seed: 20260631, rows: 5, cols: 6, maxHits: 6, trials: 25000, mode: 'identical', label: '5x6-ident' }),
    ...mineClockworkPass({ seed: 20260647, rows: 6, cols: 6, maxHits: 8, trials: 18000, mode: 'anti', label: '6x6-anti' }),
  ];

  pool.sort((a, b) => b.score - a.score);
  console.log(`  Total verified 3-pillar Clockwork pool: ${pool.length}`);

  const chosen = [];
  const usedDirKeys = new Set();
  const usedShapes = new Set();

  const pickFirst = (pred) => {
    for (const item of pool) {
      if (chosen.includes(item)) continue;
      if (pred(item)) {
        chosen.push(item);
        usedDirKeys.add(item.dirKey);
        usedShapes.add(item.level.scraps.map((s) => s.id).sort().join('+'));
        return true;
      }
    }
    return false;
  };

  // Pick 3 genuinely distinct 3-pillar Clockwork gems:
  // 1) Best 5x6 antiparallel (or highest-scoring overall with allWallsBounced & high utilization)
  pickFirst((it) => it.level.rows === 5 && it.level.cols === 6 && it.mode === 'anti' && it.allWallsBounced);
  // 2) Best perpendicular wall/statue-turned head-on OR all-3-identical 5x6 candidate
  pickFirst((it) => (it.mode === 'perp' || it.mode === 'identical') && !usedDirKeys.has(it.dirKey));
  // 3) Best 6x6 (or contrasting axis/scrap 5x6) candidate!
  pickFirst((it) => it.level.rows === 6 && it.level.cols === 6 && !usedDirKeys.has(it.dirKey));
  while (chosen.length < 3) {
    if (!pickFirst((it) => !usedDirKeys.has(it.dirKey) && !usedShapes.has(it.level.scraps.map((s) => s.id).sort().join('+')))) {
      if (!pickFirst((it) => !usedDirKeys.has(it.dirKey))) {
        if (!pickFirst(() => true)) break;
      }
    }
  }

  const letters = ['d', 'e', 'f'];
  return chosen.map((item, i) => {
    const level = item.level;
    const audit = item.audit;
    const sol = audit.effectiveSolutions[0];
    const p = item.pillars;
    const dirList = level.trayArrows.map((a) => a.dir).join('/');
    const lvl = {
      ...level,
      id: `ch2-clockwork-${letters[i]}`,
      intent: `Chapter 2 Mastery Exam (${level.rows}x${level.cols}, 3 arrows ${dirList} for 2 targets): park ${p.S.id} in open light at [${p.S.r},${p.S.c}] as a motionless statue while ${p.E.id} and ${p.R.id} execute a T${p.headOnTick} head-on swap clash; ${p.E.id} freezes early on target to deflect ${p.R.id} (together with pure lit ${p.S.id}) onto the second target (${sol.placementText}).`,
      expectedTrap: `Dropping all three arrows into shadow—or swapping the roles of the identical arrows—breaks either the pure lit statue bounce off ${p.S.id}@[${p.S.r},${p.S.c}] or the early-freeze relay off ${p.E.id} (${audit.nearMissCount} near misses).`,
    };
    const pitch = `True 3-pillar ${level.rows}x${level.cols} Mastery Exam (${dirList}, 2 targets, ${p.visitedCov}/${p.totalCov} shadow cells used, 0 dead scraps): pure lit statue ${p.S.id}@[${p.S.r},${p.S.c}] + T${p.headOnTick} CLASH_HEAD_ON + early-freeze statue ${p.E.id}; ${sol.ticks} ticks, ${audit.nearMissCount} near misses, ${(audit.solutionRatio * 100).toFixed(2)}% ratio.`;
    return buildCandidateRecord(lvl, audit, 'ch2-clockwork', pitch);
  });
}

// ---------------------------------------------------------------------------
// Main Runner
// ---------------------------------------------------------------------------
function main() {
  const write = process.argv.includes('--write');
  const onlyClockwork = process.argv.includes('--only-clockwork');
  const tStart = performance.now();

  let allCandidates;
  if (onlyClockwork) {
    const outPath = path.resolve(process.cwd(), 'src/levels/ch2_candidates.json');
    const existing = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    const kept = existing.filter((c) => c._swarm?.slot !== 'ch2-clockwork');
    const rebuiltClockwork = mineClockwork();
    allCandidates = [...kept, ...rebuiltClockwork];
  } else {
    allCandidates = [
      ...mineTacked(),
      ...mineOffset(),
      ...mineBumper(),
      ...mineSlipstream(),
      ...mineClockwork(),
    ];
  }

  console.log(`\n========================================`);
  console.log(`Prepared ${allCandidates.length} total candidates in ${((performance.now() - tStart) / 1000).toFixed(1)}s`);
  console.log(`========================================\n`);

  const toPrint = onlyClockwork
    ? allCandidates.filter((c) => c._swarm?.slot === 'ch2-clockwork')
    : allCandidates;

  for (const c of toPrint) {
    const m = c._swarm.metrics;
    console.log(
      `${c.id.padEnd(20)} | ${c.role.padEnd(8)} | ${c.rows}x${c.cols} | raw=${m.rawSolutions} eff=${m.uniqueEffectiveSolutions} | ratio=${(m.solutionRatio * 100).toFixed(2)}% (${m.totalPlacements}) | nm=${m.nearMissCount} | depth=${m.couplingDepth} | ticks=${m.ticks} | events=[${m.eventsHit.join(',')}]`
    );
    console.log(`  Tray:  ${c.trayArrows.map((a) => `${a.id}(${a.dir})`).join(', ')} | Scraps: ${c.scraps.map((s) => `${s.id}@[${s.pinnedAt}]`).join(', ')} | Walls: ${c.walls.map((w) => `[${w}]`).join(', ')}`);
    console.log(`  Place: ${c._swarm.placementText}`);
    console.log(`  Trace: ${c._swarm.traceText}`);
    console.log(c._swarm.asciiBoard.split('\n').map((l) => '  ' + l).join('\n'));
    console.log('');
  }

  if (write) {
    const outPath = path.resolve(process.cwd(), 'src/levels/ch2_candidates.json');
    fs.writeFileSync(outPath, JSON.stringify(allCandidates, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${allCandidates.length} candidates to ${outPath}`);
  }
}

main();
