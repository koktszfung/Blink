#!/usr/bin/env node
/**
 * BLINK— Deterministic 6-Bucket Light-Moving Arrow Chapter Miner
 *
 * Mines strictly monochrome (kind: "opaque", color: "black") high-bar candidates
 * across 6 curated buckets with rigorous anti-slop, decoupling, and ablation gates:
 *   L1: Pure Light "Carve the Light" & Early-Statue (4 candidates)
 *   L2: Pure Light Sealed 4x4 Clockwork Boxes (4 candidates: 2 standard + 2 switcheroo)
 *   L3: Mixed Polarity Seam Ballet (5 candidates)
 *   L4: Mixed Polarity Switcheroo (5 candidates)
 *   L5: Mixed Polarity Double Blink (5 candidates)
 *   L6: Polarity-Broken Symmetry (2-3) & Edge-Wall Ribbons (2-3) (5 candidates)
 *
 * Outputs 28 verified candidates -> src/levels/swarm_candidates_light.json
 *
 * Usage:
 *   node tools/mine_light_chapter.js [--bucket L1|L2|L3|L4|L5|L6|ALL] [--no-write]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIRS,
  computeVisibilityGrid,
  edgeWallKey,
  getPerimeterEdgeWalls,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  auditInternalEdgeWalls,
  enumerateSingleBlinkPlacements,
  evaluateAudit,
  formatAsciiBoard,
  getLegalScrapAnchors,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import {
  ablateCCW,
  ablateCellWalls,
  ablateKeyhole,
  auditDoubleBlink,
  checkAllArrowsActive,
  makeRng,
  pick,
  shuffle,
  verifyGeometricSymmetry,
} from './expansion_audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_PATH = path.join(ROOT_DIR, 'src/levels/swarm_candidates_light.json');

// =====================================================================
// SHAPE LIBRARY
// =====================================================================
const SHAPES = {
  H2: [[0, 0], [0, 1]],
  V2: [[0, 0], [1, 0]],
  H3: [[0, 0], [0, 1], [0, 2]],
  V3: [[0, 0], [1, 0], [2, 0]],
  H4: [[0, 0], [0, 1], [0, 2], [0, 3]],
  V4: [[0, 0], [1, 0], [2, 0], [3, 0]],
  S2: [[0, 0], [0, 1], [1, 0], [1, 1]],
  L3_TL: [[0, 0], [0, 1], [1, 0]],
  L3_TR: [[0, 0], [0, 1], [1, 1]],
  L3_BL: [[0, 0], [1, 0], [1, 1]],
  L3_BR: [[0, 1], [1, 0], [1, 1]],
  T4_D: [[0, 0], [0, 1], [0, 2], [1, 1]],
  T4_U: [[0, 1], [1, 0], [1, 1], [1, 2]],
  T4_R: [[0, 0], [1, 0], [2, 0], [1, 1]],
  T4_L: [[0, 1], [1, 0], [1, 1], [2, 1]],
  L4_BL: [[0, 0], [1, 0], [2, 0], [2, 1]],
  L4_TR: [[0, 0], [0, 1], [1, 1], [2, 1]],
  L4_TL: [[0, 0], [0, 1], [1, 0], [2, 0]],
  L4_BR: [[0, 1], [1, 1], [2, 0], [2, 1]],
  Z4_H: [[0, 0], [0, 1], [1, 1], [1, 2]],
  S4_H: [[0, 1], [0, 2], [1, 0], [1, 1]],
  Z4_V: [[0, 1], [1, 0], [1, 1], [2, 0]],
  S4_V: [[0, 0], [1, 0], [1, 1], [2, 1]],
  Plus: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]],
  P3: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ],
  Rect2x3: [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
  ],
  Rect3x2: [
    [0, 0], [0, 1],
    [1, 0], [1, 1],
    [2, 0], [2, 1],
  ],
};

function makeScrap(key, suffix = '', pinnedAt = undefined) {
  const s = {
    id: suffix ? `${key}_${suffix}` : key,
    kind: 'opaque',
    shape: SHAPES[key].map(([r, c]) => [r, c]),
  };
  if (pinnedAt) s.pinnedAt = [pinnedAt[0], pinnedAt[1]];
  return s;
}

function makeScrapList(keys) {
  const counts = new Map();
  return keys.map((k) => {
    const c = (counts.get(k) || 0) + 1;
    counts.set(k, c);
    return makeScrap(k, c > 1 ? String(c) : '');
  });
}

function scrapArea(scraps) {
  return (scraps || []).reduce((acc, s) => acc + (s.shape?.length || 0), 0);
}

// =====================================================================
// UNIQUE TITLE POOL (verified zero collision with campaign/light/proto)
// =====================================================================
const RESERVED_TITLES = (() => {
  const set = new Set();
  for (const rel of [
    'src/levels/campaign.json',
    'src/levels/light_prototypes.json',
    'src/levels/expansion_prototypes.json',
  ]) {
    const full = path.join(ROOT_DIR, rel);
    if (!fs.existsSync(full)) continue;
    const arr = JSON.parse(fs.readFileSync(full, 'utf8'));
    for (const lvl of arr) {
      if (lvl?.title) set.add(lvl.title.trim().toLowerCase());
    }
  }
  return set;
})();

const BUCKET_TITLES = {
  L1: ['Umbra', 'Gnomon', 'Sundial', 'Solstice', 'Corona', 'Daybreak'],
  L2: ['Prismbox', 'Lantern', 'Alidade', 'Orrery', 'Sextant', 'Bellows'],
  L3: ['Twilight', 'Duskline', 'Terminator', 'Halfshade', 'Equinox', 'Silhouette', 'Limb'],
  L4: ['Sunbeam', 'Backlight', 'Counterlit', 'Rimlight', 'Crosscut', 'Dapple', 'Contrast'],
  L5: ['Afterglow', 'Flashback', 'Overexpose', 'Relight', 'Strobe', 'Reprise', 'Afterimage'],
  L6: ['Antumbra', 'Polarize', 'Splitbeam', 'Caustic', 'Collimator', 'Lightwell', 'Beamline', 'Vernier'],
};

// Sanity-check title pool upfront
for (const [b, list] of Object.entries(BUCKET_TITLES)) {
  for (const t of list) {
    if (t.length > 12) throw new Error(`Title "${t}" in ${b} exceeds 12 chars`);
    if (RESERVED_TITLES.has(t.toLowerCase())) throw new Error(`Title "${t}" collides with existing level`);
  }
}

// =====================================================================
// GEOMETRY, ANTI-SLOP, DECOUPLING & ABLATION HELPERS
// =====================================================================

function analyzePlacementCoverage(rows, cols, scraps, anchors) {
  const size = rows * cols;
  const counts = new Uint8Array(size);
  const soleOwner = new Int8Array(size).fill(-1);
  let overlapCells = 0;

  for (let s = 0; s < scraps.length; s++) {
    const anchor = anchors[s];
    if (!anchor) continue;
    const [ar, ac] = anchor;
    for (const [dr, dc] of scraps[s].shape) {
      const idx = (ar + dr) * cols + (ac + dc);
      counts[idx]++;
      if (counts[idx] === 1) {
        soleOwner[idx] = s;
      } else {
        if (counts[idx] === 2) overlapCells++;
        soleOwner[idx] = -1;
      }
    }
  }

  let noDeadDump = true;
  if (scraps.length >= 2) {
    for (let s = 0; s < scraps.length; s++) {
      const anchor = anchors[s];
      if (!anchor) continue;
      const [ar, ac] = anchor;
      let uniq = 0;
      for (const [dr, dc] of scraps[s].shape) {
        if (counts[(ar + dr) * cols + (ac + dc)] === 1) uniq++;
      }
      if (uniq === 0) {
        noDeadDump = false;
        break;
      }
    }
  }

  return { counts, soleOwner, overlapCells, hasOverlap: overlapCells > 0, noDeadDump };
}

/**
 * Strict dead-dump check for ALL multi-scrap (>= 2) standard boards across ALL blinks.
 */
function hasStrictDeadDump(level, solution) {
  if ((level.mode || 'standard') !== 'standard') return false;
  const scraps = level.scraps || [];
  if (scraps.length < 2 || !solution?.blinkPlacements) return false;
  for (const anchors of solution.blinkPlacements) {
    const cov = analyzePlacementCoverage(level.rows, level.cols, scraps, anchors);
    if (!cov.noDeadDump) return true;
  }
  return false;
}

/**
 * Anti-Visual-Fit Metric (`naiveLightCoverCount`) for 1-blink standard boards:
 * Counts legal placements where:
 *   - every Pure Light target (target settled by a light arrow) is covered,
 *   - every Dark target (target settled by a dark arrow) is uncovered,
 *   - every Pure Light start is uncovered,
 *   - every Dark start is covered.
 */
export function computeNaiveLightCoverCount(level, solution, simRes) {
  if ((level.mode || 'standard') !== 'standard' || (level.blinks || 1) !== 1) return null;
  if (!solution || !simRes) return null;

  const { rows, cols } = level;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const finalArrows = simRes.finalArrows || [];
  const targetSet = new Set((level.targets || []).map(([r, c]) => r * cols + c));

  const mustCover = new Set();
  const mustUncover = new Set();

  for (const a of arrows) {
    const idx = a.r * cols + a.c;
    if ((a.polarity || 'dark') === 'light') mustUncover.add(idx);
    else mustCover.add(idx);
  }
  for (const fa of finalArrows) {
    const idx = fa.r * cols + fa.c;
    if (!targetSet.has(idx)) continue;
    if ((fa.polarity || 'dark') === 'light') mustCover.add(idx);
    else mustUncover.add(idx);
  }

  // If a cell appears in both (e.g., light starts on dark target), impossible for both simultaneously; handle cleanly
  const mustCoverArr = Array.from(mustCover);
  const mustUncoverArr = Array.from(mustUncover);

  const placements = enumerateSingleBlinkPlacements(level);
  const cov = new Uint8Array(rows * cols);
  let count = 0;

  for (let p = 0; p < placements.length; p++) {
    cov.fill(0);
    const anchors = placements[p];
    for (let s = 0; s < scraps.length; s++) {
      const a = anchors[s];
      if (!a) continue;
      const [ar, ac] = a;
      const shape = scraps[s].shape;
      for (let k = 0; k < shape.length; k++) {
        cov[(ar + shape[k][0]) * cols + (ac + shape[k][1])] = 1;
      }
    }
    let ok = true;
    for (let i = 0; i < mustCoverArr.length; i++) {
      if (cov[mustCoverArr[i]] === 0) {
        ok = false;
        break;
      }
    }
    if (ok) {
      for (let i = 0; i < mustUncoverArr.length; i++) {
        if (cov[mustUncoverArr[i]] !== 0) {
          ok = false;
          break;
        }
      }
    }
    if (ok) count++;
  }
  return count;
}

/**
 * Check zero decoupled arrows:
 * Every arrow must be active AND connected to all other arrows via either:
 *   1. Direct arrow-arrow event (clash/statue/seam) or chain-block / same-tick vacate
 *   2. Shared load-bearing scrap (or connected scrap-overlap cluster)
 *   3. Shared internal edge-wall bounce
 */
export function checkArrowCoupling(level, solution, simRes) {
  const mode = level.mode || 'standard';
  const arrows = mode === 'switcheroo' ? solution.placedArrows : level.arrows || [];
  const n = arrows.length;
  const idToIdx = new Map(arrows.map((a, i) => [a.id, i]));
  const adj = Array.from({ length: n }, () => new Set());
  const directAdj = Array.from({ length: n }, () => new Set());
  const addEdge = (u, v, isDirect = false) => {
    if (u === undefined || v === undefined || u === v) return;
    adj[u].add(v);
    adj[v].add(u);
    if (isDirect) {
      directAdj[u].add(v);
      directAdj[v].add(u);
    }
  };

  const scraps = level.scraps || [];
  const { rows, cols } = level;

  let samePinnedScrapDualRole = false;

  const blinks = simRes.blinkResults || [simRes];
  for (let b = 0; b < blinks.length; b++) {
    const br = blinks[b];
    // 1. Direct interaction events
    const edgeUsers = new Map();
    for (const ev of br.eventLog || []) {
      if (Array.isArray(ev.arrows) && ev.arrows.length >= 2) {
        for (let i = 0; i < ev.arrows.length; i++) {
          for (let j = i + 1; j < ev.arrows.length; j++) {
            addEdge(idToIdx.get(ev.arrows[i]), idToIdx.get(ev.arrows[j]), true);
          }
        }
      }
      if (ev.event === 'EDGE_WALL_BOUNCE' && ev.edge && ev.arrows?.length) {
        const [er, ec, o] = ev.edge;
        if (!isPerimeterEdgeWall(rows, cols, er, ec, o)) {
          const k = edgeWallKey(er, ec, o);
          if (!edgeUsers.has(k)) edgeUsers.set(k, new Set());
          edgeUsers.get(k).add(idToIdx.get(ev.arrows[0]));
        }
      }
    }
    for (const users of edgeUsers.values()) {
      const list = Array.from(users);
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) addEdge(list[i], list[j], false);
      }
    }

    // 2. Same-tick vacate & chain-block detection from frames
    for (const f of br.frames || []) {
      const fromMap = new Map();
      const blockedTurnCells = new Map();
      for (const act of f.actions || []) {
        const idx = idToIdx.get(act.id);
        if (act.action === 'MOVE') {
          fromMap.set(`${act.from[0]},${act.from[1]}`, idx);
        } else if (act.action === 'TURN') {
          blockedTurnCells.set(`${act.from[0]},${act.from[1]}`, idx);
        }
      }
      for (const act of f.actions || []) {
        const idx = idToIdx.get(act.id);
        if (act.action === 'MOVE') {
          const prev = fromMap.get(`${act.to[0]},${act.to[1]}`);
          if (prev !== undefined && prev !== idx) addEdge(idx, prev, true);
        } else if (act.action === 'TURN') {
          // Check if the cell ahead in fromDir was held by another turning arrow (chain block)
          const vec = { U: [-1, 0], R: [0, 1], D: [1, 0], L: [0, -1] }[act.fromDir];
          if (vec) {
            const aheadKey = `${act.from[0] + vec[0]},${act.from[1] + vec[1]}`;
            const blocker = blockedTurnCells.get(aheadKey);
            if (blocker !== undefined && blocker !== idx) addEdge(idx, blocker, true);
          }
        }
      }
    }

    // 3. Shared scrap (or connected overlap cluster) interaction
    const anchors =
      mode === 'switcheroo'
        ? scraps.map((s) => s.pinnedAt ?? null)
        : solution.blinkPlacements[b];
    if (anchors && scraps.length > 0) {
      const cellToScraps = Array.from({ length: rows * cols }, () => []);
      for (let s = 0; s < scraps.length; s++) {
        const a = anchors[s];
        if (!a) continue;
        for (const [dr, dc] of scraps[s].shape) {
          const r = a[0] + dr;
          const c = a[1] + dc;
          if (r >= 0 && r < rows && c >= 0 && c < cols) {
            cellToScraps[r * cols + c].push(s);
          }
        }
      }

      // Track which arrows touch each scrap (start cell, visited cells, or catch cell)
      const scrapDarkUsers = Array.from({ length: scraps.length }, () => new Set());
      const scrapLightUsers = Array.from({ length: scraps.length }, () => new Set());
      const scrapAllUsers = Array.from({ length: scraps.length }, () => new Set());

      // Collect cells occupied by each arrow during this blink
      const arrowVisited = Array.from({ length: n }, () => new Set());
      const startArrows = b === 0 ? arrows : blinks[b - 1].finalArrows || arrows;
      for (let i = 0; i < n; i++) {
        arrowVisited[i].add(startArrows[i].r * cols + startArrows[i].c);
      }
      for (const f of br.frames || []) {
        for (const act of f.actions || []) {
          const idx = idToIdx.get(act.id);
          if (idx === undefined) continue;
          arrowVisited[idx].add(act.from[0] * cols + act.from[1]);
          if (act.to && act.to[0] >= 0 && act.to[0] < rows && act.to[1] >= 0 && act.to[1] < cols) {
            arrowVisited[idx].add(act.to[0] * cols + act.to[1]);
          }
        }
      }

      for (let i = 0; i < n; i++) {
        const pol = arrows[i].polarity || 'dark';
        for (const cellIdx of arrowVisited[i]) {
          for (const s of cellToScraps[cellIdx]) {
            scrapAllUsers[s].add(i);
            if (pol === 'light') scrapLightUsers[s].add(i);
            else scrapDarkUsers[s].add(i);
          }
        }
      }

      // Build scrap overlap connected components so overlapping scraps link their users too
      const scrapParent = scraps.map((_, i) => i);
      const find = (x) => (scrapParent[x] === x ? x : (scrapParent[x] = find(scrapParent[x])));
      const union = (x, y) => {
        const rx = find(x);
        const ry = find(y);
        if (rx !== ry) scrapParent[rx] = ry;
      };
      for (let ci = 0; ci < rows * cols; ci++) {
        const sl = cellToScraps[ci];
        for (let k = 1; k < sl.length; k++) union(sl[0], sl[k]);
      }

      const compUsers = new Map();
      for (let s = 0; s < scraps.length; s++) {
        if (scrapDarkUsers[s].size > 0 && scrapLightUsers[s].size > 0) {
          samePinnedScrapDualRole = true;
        }
        const root = find(s);
        if (!compUsers.has(root)) compUsers.set(root, new Set());
        for (const u of scrapAllUsers[s]) compUsers.get(root).add(u);
      }
      for (const users of compUsers.values()) {
        const list = Array.from(users);
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) addEdge(list[i], list[j], false);
        }
      }
    }
  }

  // BFS connectivity check on adj
  const visited = new Set([0]);
  const q = [0];
  while (q.length > 0) {
    const u = q.shift();
    for (const v of adj[u]) {
      if (!visited.has(v)) {
        visited.add(v);
        q.push(v);
      }
    }
  }
  const connected = visited.size === n;

  // Direct arrow-arrow connectivity count
  let directCoupledArrows = 0;
  for (let i = 0; i < n; i++) {
    if (directAdj[i].size > 0) directCoupledArrows++;
  }

  return { connected, directCoupledArrows, samePinnedScrapDualRole };
}

/**
 * Prune redundant cell walls (preserving raw=1, eff=1, and key events).
 */
function pruneRedundantWalls(level, maxStates = 60000) {
  let cur = { ...level, walls: (level.walls || []).map((w) => [...w]) };
  if (cur.walls.length === 0) return cur;
  const baseAudit = solveLevel(cur, { maxStates });
  if (baseAudit.aborted || baseAudit.rawSolutions !== 1) return cur;
  const baseEv = baseAudit.eventsHit.slice().sort().join(',');

  let changed = true;
  while (changed && cur.walls.length > 0) {
    changed = false;
    for (let i = 0; i < cur.walls.length; i++) {
      const trial = { ...cur, walls: cur.walls.filter((_, idx) => idx !== i) };
      const ta = solveLevel(trial, { maxStates });
      if (
        !ta.aborted &&
        ta.rawSolutions === 1 &&
        ta.uniqueEffectiveSolutions === 1 &&
        ta.eventsHit.slice().sort().join(',') === baseEv &&
        !ta.hasDeadDumpOverlap &&
        ta.redundantPieces.length === 0
      ) {
        cur = trial;
        changed = true;
        break;
      }
    }
  }
  return cur;
}

/**
 * Prune redundant internal edge walls (non-symmetric boards).
 */
function pruneInternalEdgeWalls(level, maxStates = 60000) {
  let cur = { ...level, edgeWalls: (level.edgeWalls || []).map((e) => [...e]) };
  let changed = true;
  while (changed) {
    changed = false;
    const baseRes = runSearch(cur, { maxStates });
    if (baseRes.aborted || baseRes.rawSolutions !== 1 || baseRes.uniqueEffectiveSolutions !== 1) return null;
    const ea = auditInternalEdgeWalls(cur, { baseResult: baseRes, maxStates });
    if (ea.redundantInternalEdgeWalls.length === 0) break;
    const dropKey = edgeWallKey(...ea.redundantInternalEdgeWalls[0]);
    const sub = {
      ...cur,
      edgeWalls: cur.edgeWalls.filter((e) => edgeWallKey(...e) !== dropKey),
    };
    const subRes = runSearch(sub, { maxStates });
    if (!subRes.aborted && subRes.rawSolutions === 1 && subRes.uniqueEffectiveSolutions === 1) {
      cur = sub;
      changed = true;
    } else {
      break;
    }
  }
  return cur;
}

/**
 * Prune redundant pinned scraps in Switcheroo mode so every pinned scrap is strictly load-bearing!
 */
function pruneRedundantPinnedScraps(level, requiredCheck, maxStates = 40000) {
  let cur = { ...level, scraps: level.scraps.map((s) => ({ ...s })) };
  let changed = true;
  while (changed && cur.scraps.length > 1) {
    changed = false;
    for (let i = cur.scraps.length - 1; i >= 0; i--) {
      const trial = { ...cur, scraps: cur.scraps.filter((_, idx) => idx !== i) };
      const ta = solveLevel(trial, { maxStates });
      if (!ta.aborted && ta.rawSolutions === 1 && ta.uniqueEffectiveSolutions === 1 && requiredCheck(ta)) {
        cur = trial;
        changed = true;
        break;
      }
    }
  }
  return cur;
}

/**
 * Verify every pinned scrap in Switcheroo is strictly load-bearing (removing any one changes solution set).
 */
function verifyAllPinnedScrapsLoadBearing(level, baseAudit, maxStates = 40000) {
  const scraps = level.scraps || [];
  if ((level.mode || 'standard') !== 'switcheroo' || scraps.length <= 1) return true;
  const baseKey = baseAudit.effectiveSolutions[0]?.effectiveKey;
  for (let i = 0; i < scraps.length; i++) {
    const sub = { ...level, scraps: scraps.filter((_, idx) => idx !== i) };
    const sr = runSearch(sub, { maxStates, includeEventLog: false });
    if (
      !sr.aborted &&
      sr.rawSolutions === 1 &&
      sr.uniqueEffectiveSolutions === 1 &&
      sr.effectiveSolutions[0]?.effectiveKey === baseKey
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Master Hard Design & Anti-Slop Gate Verifier (applies to EVERY candidate).
 */
function verifyAllHardGates(level, opts = {}) {
  const {
    minNearMiss = 6,
    maxStates = 80000,
    allowSymmetry = false,
    requireSymmetry = null, // 'LR_OR_TB'
    requirePolarityBreak = false,
    requireMinInternalEdges = 0,
  } = opts;

  const mode = level.mode || 'standard';
  const blinks = level.blinks || 1;
  const scraps = level.scraps || [];
  const arrows = mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];

  // Gate 2 & 3: Strictly monochrome & permanent bans
  if (level.allowUnusedScraps) return { pass: false, reason: 'allowUnusedScraps banned' };
  if (blinks >= 3) return { pass: false, reason: 'blinks >= 3 banned' };
  if (blinks === 2 && level.rows === 3 && level.cols === 3) return { pass: false, reason: '3x3 2B banned' };
  if (scraps.some((s) => (s.kind || 'opaque') !== 'opaque')) return { pass: false, reason: 'non-opaque scrap' };
  if (arrows.some((a) => (a.color || 'black') !== 'black')) return { pass: false, reason: 'non-black arrow' };
  if (!arrows.some((a) => a.polarity === 'light')) return { pass: false, reason: 'no light arrow' };

  // Gate 4: Scope
  if (arrows.length < 2 || arrows.length > 4) return { pass: false, reason: 'arrow count out of [2,4]' };
  if (mode === 'standard' && (scraps.length < 1 || scraps.length > 4)) return { pass: false, reason: 'scrap count' };
  if (mode === 'switcheroo' && (scraps.length < 1 || scraps.length > 3)) return { pass: false, reason: 'pinned scrap count' };

  // Gate 1: Full solver audit
  const audit = solveLevel(level, { maxStates });
  if (audit.aborted) return { pass: false, reason: 'solver aborted' };
  if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1) {
    return { pass: false, reason: `raw=${audit.rawSolutions}, eff=${audit.uniqueEffectiveSolutions}` };
  }
  if (audit.redundantPieces.length > 0) return { pass: false, reason: 'redundant pieces' };
  if (audit.redundantInternalEdgeWalls.length > 0) return { pass: false, reason: 'redundant internal edges' };
  if (audit.minTicks < 4 || audit.maxTicks > 9) return { pass: false, reason: `ticks=${audit.minTicks}` };
  if (!audit.eventsHit.includes('LIGHT_CATCH')) return { pass: false, reason: 'no LIGHT_CATCH' };
  if (audit.hasDeadDumpOverlap) return { pass: false, reason: 'solver dead-dump' };

  // Search space floor
  const minS = mode === 'standard' && blinks === 2 && scraps.length === 1 ? 64 : 36;
  if (audit.totalPlacements < minS) return { pass: false, reason: `|S|=${audit.totalPlacements} < ${minS}` };

  // Near-miss floor
  const reqNM = mode === 'switcheroo' ? Math.max(minNearMiss, 10) : Math.max(minNearMiss, 6);
  if (audit.nearMissCount < reqNM) return { pass: false, reason: `nm=${audit.nearMissCount} < ${reqNM}` };

  // Evaluate pedagogical audit
  const trialLvl = { ...level, requiredEvents: [...audit.eventsHit] };
  const ev = evaluateAudit(trialLvl, audit);
  if (ev.status !== 'PASS') return { pass: false, reason: `audit=${ev.status}: ${ev.warnings.join('; ')}` };

  const sol = audit.effectiveSolutions[0];
  const simRes =
    mode === 'switcheroo'
      ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: true })
      : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });

  // Strict dead-dump check for ALL multi-scrap standard boards (scraps >= 2, all blinks)
  if (hasStrictDeadDump(level, sol)) return { pass: false, reason: 'strict multi-scrap dead-dump' };

  // Cell wall ablation (zero decorative cell walls)
  const cw = ablateCellWalls(level, audit);
  if (cw.redundantCellWalls.length > 0) return { pass: false, reason: 'redundant cell wall' };

  // Switcheroo pinned scrap load-bearing check
  if (mode === 'switcheroo' && !verifyAllPinnedScrapsLoadBearing(level, audit, maxStates)) {
    return { pass: false, reason: 'redundant pinned scrap' };
  }

  // Symmetry check (ban ROT180; enforce LR/TB if requested)
  const sym = verifyGeometricSymmetry(level);
  if (sym.symmetries.includes('ROT180')) return { pass: false, reason: 'ROT180 banned' };
  if (requireSymmetry === 'LR_OR_TB') {
    if (!sym.symmetries.includes('LR') && !sym.symmetries.includes('TB')) {
      return { pass: false, reason: 'missing LR/TB symmetry' };
    }
  } else if (!allowSymmetry && sym.symmetric) {
    // Allow accidental non-ROT180 symmetry only if non-trivial, actually fine, just ROT180 banned
  }

  // Polarity-break ablation for L6 Sub-pool A
  let polarityAblation = null;
  if (requirePolarityBreak) {
    const arrKey = mode === 'switcheroo' ? 'trayArrows' : 'arrows';
    const allDark = { ...level, [arrKey]: arrows.map((a) => ({ ...a, polarity: 'dark' })) };
    const allLight = { ...level, [arrKey]: arrows.map((a) => ({ ...a, polarity: 'light' })) };
    const dWins = runSearch(allDark, { stopOnFirst: true, maxStates }).rawSolutions;
    const lWins = runSearch(allLight, { stopOnFirst: true, maxStates }).rawSolutions;
    if (dWins > 0 || lWins > 0) {
      return { pass: false, reason: `polarity ablation failed (allD=${dWins}, allL=${lWins})` };
    }
    polarityAblation = { allDarkWins: dWins, allLightWins: lWins };
  }

  // Internal edge wall count check
  const internalEdges = (level.edgeWalls || []).filter(
    (e) => !isPerimeterEdgeWall(level.rows, level.cols, e[0], e[1], e[2])
  );
  if (requireMinInternalEdges > 0) {
    if (internalEdges.length < requireMinInternalEdges || audit.distinctInternalEdgeWallsHit < 1) {
      return { pass: false, reason: 'insufficient load-bearing internal edge walls' };
    }
  }

  // Zero decoupled arrows & all arrows active
  const act = checkAllArrowsActive(level, simRes);
  if (!act.allActive) return { pass: false, reason: `inactive arrows: ${act.inactive.join(',')}` };
  const coupling = checkArrowCoupling(level, sol, simRes);
  if (!coupling.connected) return { pass: false, reason: 'decoupled arrow detected' };

  // Anti-Visual-Fit naiveLightCoverCount
  const naiveLightCoverCount = computeNaiveLightCoverCount(level, sol, simRes);

  // Ban Slit-type Pure Light standard boards
  const totalArea = scrapArea(scraps);
  if (audit.isPureLight && mode === 'standard') {
    if (scraps.length <= 2 && totalArea <= 4) {
      return { pass: false, reason: 'Slit-type tiny 2-scrap pure light banned' };
    }
    const isCarveRich =
      scraps.length >= 3 &&
      totalArea >= 7 &&
      naiveLightCoverCount !== null &&
      naiveLightCoverCount >= 4 &&
      audit.requiresOverlap;
    const isActiveStatue =
      audit.eventsHit.includes('EARLY_FREEZE_STATUE') && audit.eventsHit.includes('STATUE_BOUNCE');
    if (!isCarveRich && !isActiveStatue) {
      return { pass: false, reason: 'Pure Light standard lacks 3-scrap carving or active-shadow statue' };
    }
    if (blinks === 1 && naiveLightCoverCount !== null && naiveLightCoverCount <= 3) {
      const exceptionOk =
        audit.requiresOverlap &&
        audit.eventsHit.includes('EARLY_FREEZE_STATUE') &&
        audit.nearMissCount >= 8;
      if (!exceptionOk) {
        return { pass: false, reason: `Pure Light naiveLightCoverCount=${naiveLightCoverCount} <= 3` };
      }
    }
  }

  // Ban Suntrap-type Pure Light switcheroo & sparse 2-arrow single-clash boards
  if (audit.isPureLight && mode === 'switcheroo') {
    if (arrows.length < 3) return { pass: false, reason: 'Pure Light switcheroo requires >= 3 trayArrows' };
  }
  if (arrows.length === 2) {
    const nonCatch = audit.eventsHit.filter((e) => e !== 'LIGHT_CATCH');
    if (nonCatch.length <= 1 && nonCatch[0] === 'CLASH_HEAD_ON') {
      return { pass: false, reason: 'sparse 2-arrow single CLASH_HEAD_ON banned' };
    }
  }

  // Multi-scrap standard overlap rule
  if (mode === 'standard' && scraps.length >= 2) {
    const seamException = audit.eventsHit.includes('SEAM_CLASH') && audit.nearMissCount >= 10;
    if (!audit.requiresOverlap && !seamException) {
      return { pass: false, reason: 'multi-scrap standard missing OVERLAP_REQUIRED' };
    }
  }

  // CCW ablation
  const ccw = ablateCCW(level);
  if (ccw.hasCCW && (ccw.allCWWins !== 0 || !ccw.allEssential)) {
    return { pass: false, reason: `CCW ablation failed (allCW=${ccw.allCWWins}, cosmetic=${ccw.cosmeticIds.join(',')})` };
  }

  // Keyhole P3 ablation
  const keyhole = ablateKeyhole(level);
  if (keyhole.hasP3 && keyhole.solidWins !== 0) {
    return { pass: false, reason: `P3->S3 ablation failed (${keyhole.solidWins})` };
  }

  // Double-blink checks
  let doubleBlink = null;
  if (blinks === 2) {
    if (audit.bypassesMultiBlink || !audit.requiresMultiBlink) {
      return { pass: false, reason: 'bypasses multi-blink' };
    }
    doubleBlink = auditDoubleBlink(level, sol);
    if (!doubleBlink || doubleBlink.b1Ticks < 1 || !doubleBlink.b1HasRealEvent || doubleBlink.uniqB1 < 4) {
      return {
        pass: false,
        reason: `weak Blink 1 (ticks=${doubleBlink?.b1Ticks}, ev=${doubleBlink?.b1Events?.length}, uB1=${doubleBlink?.uniqB1})`,
      };
    }
    // Verify Blink 1 actually changes arrow state vs initial arrows
    const b1Final = simRes.blinkResults[0]?.finalArrows || [];
    const initArrows = level.arrows || [];
    const changed = b1Final.some(
      (fa, i) => fa.r !== initArrows[i].r || fa.c !== initArrows[i].c || fa.dir !== initArrows[i].dir
    );
    if (!changed) return { pass: false, reason: 'cosmetic Blink 1 (no state change)' };
  }

  return {
    pass: true,
    audit,
    solution: sol,
    simRes,
    naiveLightCoverCount,
    ccw,
    keyhole,
    doubleBlink,
    symmetry: sym,
    polarityAblation,
    coupling,
    internalEdgeCount: internalEdges.length,
    totalArea,
  };
}

// =====================================================================
// BUCKET L1 — Pure Light "Carve the Light" & Early-Statue (4 candidates)
// =====================================================================
function mineBucketL1(seed = 1011, maxIter = 240000) {
  const rng = makeRng(seed);
  const scrapTriples = [
    ['H3', 'V3', 'L3_BR'],
    ['H3', 'V3', 'L3_TL'],
    ['H3', 'V3', 'L3_TR'],
    ['H3', 'V3', 'L3_BL'],
    ['H3', 'L3_TL', 'L3_BR'],
    ['V3', 'L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_BR', 'L3_TR'],
    ['S2', 'H3', 'V2'],
    ['S2', 'V3', 'H2'],
    ['S2', 'L3_TL', 'H2'],
    ['S2', 'L3_BR', 'V2'],
    ['L3_TL', 'L3_BR', 'H2'],
    ['L3_TR', 'L3_BL', 'V2'],
    ['L3_TL', 'L3_TR', 'V2'],
    ['L3_BL', 'L3_BR', 'H2'],
    ['T4_D', 'H2', 'V2'],
    ['T4_R', 'H2', 'V2'],
    ['T4_U', 'H2', 'V2'],
    ['T4_L', 'H2', 'V2'],
    ['T4_D', 'L3_BR', 'H2'],
    ['T4_R', 'L3_TL', 'V2'],
    ['S2', 'L3_TR', 'L3_BL'],
    ['H3', 'V3', 'H2'],
    ['H3', 'V3', 'V2'],
    ['Z4_H', 'L3_TL', 'H2'],
    ['S4_H', 'L3_BR', 'V2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 30; iter++) {
    const use4x5 = rng() < 0.55;
    const rows = 4;
    const cols = use4x5 ? 5 : 4;
    const tripleKeys = pick(rng, scrapTriples);
    const scraps = makeScrapList(tripleKeys);
    if (scrapArea(scraps) < 7) continue;

    const wallCount = rng() < 0.4 ? 0 : rng() < 0.8 ? 1 : 2;
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump) continue;

    const litOpen = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] === 0);
    const numArrows = rng() < 0.82 ? 3 : 2;
    if (litOpen.length < numArrows) continue;
    const starts = shuffle(rng, litOpen).slice(0, numArrows);
    const arrows = starts.map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: rng() < 0.6 ? 'CW' : 'CCW',
      color: 'black',
      polarity: 'light',
    }));

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 9) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    const hasCore =
      (sim.events.includes('EARLY_FREEZE_STATUE') && sim.events.includes('STATUE_BOUNCE')) ||
      sim.events.includes('CLASH_CONVERGE') ||
      sim.events.includes('CLASH_PARALLEL');
    if (!hasCore) continue;

    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => covInfo.counts[fa.r * cols + fa.c] === 0)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    if (numArrows === 3) {
      const owned = new Set();
      for (const fa of finals) {
        const owner = covInfo.soleOwner[fa.r * cols + fa.c];
        if (owner !== -1) owned.add(owner);
      }
      if (owned.size !== 3) continue;
    }

    let cand = {
      id: 'tmp-l1',
      chapter: 7,
      title: 'TmpL1',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 40000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.foundNonOverlappingWin) continue;
    if (fast.naiveCoverCount === null || fast.naiveCoverCount < 4) continue;
    if (fast.nearMissCount < 8) continue;

    cand = pruneRedundantWalls(cand, 55000);
    const ver = verifyAllHardGates(cand, { minNearMiss: 8, maxStates: 60000 });
    if (!ver.pass) continue;
    if (ver.naiveLightCoverCount === null || ver.naiveLightCoverCount < 4) continue;
    const evs = ver.audit.eventsHit;
    if (
      !(evs.includes('EARLY_FREEZE_STATUE') && evs.includes('STATUE_BOUNCE')) &&
      !evs.includes('CLASH_CONVERGE') &&
      !evs.includes('CLASH_PARALLEL')
    ) {
      continue;
    }

    cand.requiredEvents = [...evs];
    const key = `${rows}x${cols}|${tripleKeys.slice().sort().join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      ver.audit.couplingDepth * 14 +
      Math.min(ver.audit.nearMissCount, 100) * 0.4 +
      Math.min(ver.naiveLightCoverCount, 40) * 0.8 +
      (evs.includes('EARLY_FREEZE_STATUE') ? 16 : 0) +
      (evs.includes('CLASH_CONVERGE') ? 18 : 0) +
      (evs.includes('CLASH_PARALLEL') ? 18 : 0) +
      ver.coupling.directCoupledArrows * 8 +
      (cand.walls.length === 0 ? 10 : cand.walls.length === 1 ? 4 : -4) +
      (ver.audit.minTicks >= 5 && ver.audit.minTicks <= 8 ? 8 : 0);

    found.push({
      bucket: 'L1',
      subType: evs.includes('CLASH_PARALLEL')
        ? 'Pure Light Carve + Parallel Clash'
        : evs.includes('CLASH_CONVERGE')
          ? 'Pure Light Carve + Converge'
          : 'Pure Light Carve + Early Statue',
      score,
      level: cand,
      ver,
      diversityKey: `${rows}x${cols}|${tripleKeys.slice().sort().join('+')}|${evs.includes('CLASH_PARALLEL') ? 'P' : evs.includes('CLASH_CONVERGE') ? 'C' : 'S'}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L2 — Pure Light Sealed 4x4 Clockwork Boxes (4 candidates: 2 std + 2 sw)
// =====================================================================
function mineBucketL2Standard(seed = 2021, maxIter = 75000) {
  const rng = makeRng(seed);
  const rows = 4;
  const cols = 4;
  const perimEdges = getPerimeterEdgeWalls(rows, cols);
  const allCells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

  const scrapCombos = [
    ['H3', 'V2'],
    ['V3', 'H2'],
    ['L3_TL', 'H2'],
    ['L3_BR', 'V2'],
    ['L3_TR', 'L3_BL'],
    ['L3_TL', 'L3_BR'],
    ['S2', 'H2'],
    ['S2', 'V2'],
    ['H3', 'V3'],
    ['T4_D', 'H2'],
    ['T4_R', 'V2'],
    ['L3_TL', 'L3_BR', 'H2'],
    ['L3_TR', 'L3_BL', 'V2'],
    ['H3', 'V2', 'H2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 24; iter++) {
    const sKeys = pick(rng, scrapCombos);
    const scraps = makeScrapList(sKeys);
    const edgeWalls = perimEdges.map((e) => [...e]);

    const tempLvl = { rows, cols, walls: [], edgeWalls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump) continue;

    const litOpen = allCells.filter(([r, c]) => covInfo.counts[r * cols + c] === 0);
    const numArrows = scraps.length === 3 ? 3 : rng() < 0.4 ? 2 : 3;
    if (litOpen.length < numArrows) continue;
    const starts = shuffle(rng, litOpen).slice(0, numArrows);
    const arrows = starts.map(([r, c], i) => ({
      id: ['A', 'B', 'C'][i],
      r,
      c,
      dir: pick(rng, DIRS),
      turn: rng() < 0.55 ? 'CW' : 'CCW',
      color: 'black',
      polarity: 'light',
    }));

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    if (!sim.events.includes('PERIMETER_WALL_BOUNCE') || !sim.events.includes('LIGHT_CATCH')) continue;
    const hasStatue = sim.events.includes('EARLY_FREEZE_STATUE') && sim.events.includes('STATUE_BOUNCE');
    const hasClash =
      sim.events.includes('CLASH_HEAD_ON') ||
      sim.events.includes('CLASH_CONVERGE') ||
      sim.events.includes('CLASH_PARALLEL');
    if (scraps.length === 2 && !hasStatue) continue; // Anti-Slit gate requires active-shadow statue for 2-scrap pure light!
    if (scraps.length === 3 && !hasStatue && !hasClash) continue;

    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => covInfo.counts[fa.r * cols + fa.c] === 0)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    const cand = {
      id: 'tmp-l2s',
      chapter: 7,
      title: 'TmpL2S',
      role: 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls: [],
      edgeWalls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 35000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.foundNonOverlappingWin) continue;
    if (fast.loopCount < 3 || fast.nearMissCount < 8) continue;

    const ver = verifyAllHardGates(cand, { minNearMiss: 8, maxStates: 45000 });
    if (!ver.pass) continue;
    if (!ver.audit.isPerimeterSealed || ver.audit.distinctPerimeterSidesHit < 2) continue;
    if (ver.audit.loopCount < 3) continue;

    cand.requiredEvents = [...ver.audit.eventsHit];
    const key = `${sKeys.slice().sort().join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      ver.audit.couplingDepth * 14 +
      ver.audit.distinctPerimeterSidesHit * 10 +
      Math.min(ver.audit.loopCount, 60) * 0.4 +
      Math.min(ver.audit.nearMissCount, 80) * 0.4 +
      (ver.naiveLightCoverCount >= 4 ? 12 : 0) +
      (ver.audit.eventsHit.includes('CLASH_PARALLEL') ? 14 : 0) +
      (ver.audit.eventsHit.includes('CLASH_CONVERGE') ? 12 : 0) +
      (ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 12 : 0);

    found.push({
      bucket: 'L2',
      subType: 'Pure Light Sealed Box (Std)',
      score,
      level: cand,
      ver,
      diversityKey: `std|${sKeys.slice().sort().join('+')}|${ver.audit.distinctPerimeterSidesHit}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

function mineBucketL2Switcheroo(seed = 2029, maxIter = 280000) {
  const rng = makeRng(seed);
  const rows = 4;
  const cols = 4;
  const perimEdges = getPerimeterEdgeWalls(rows, cols);
  const allCells = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

  const pinnedCombos = [
    ['T4_D'],
    ['T4_R'],
    ['T4_U'],
    ['T4_L'],
    ['L4_BL'],
    ['L4_TR'],
    ['Z4_H'],
    ['S4_H'],
    ['Plus'],
    ['Rect2x3'],
    ['Rect3x2'],
    ['H3', 'V2'],
    ['V3', 'H2'],
    ['L3_TL', 'L3_BR'],
    ['L3_TR', 'L3_BL'],
    ['L3_TL', 'H2'],
    ['L3_BR', 'V2'],
    ['S2', 'H2'],
    ['S2', 'V2'],
    ['H3', 'V3'],
    ['T4_D', 'H2'],
    ['T4_R', 'V2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 24; iter++) {
    const sKeys = pick(rng, pinnedCombos);
    const scraps = makeScrapList(sKeys);
    const edgeWalls = perimEdges.map((e) => [...e]);
    const wallCount = rng() < 0.55 ? 0 : 1;
    const walls = wallCount > 0 ? [pick(rng, allCells)] : [];
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempBase = { rows, cols, walls, edgeWalls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempBase, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const pinnedAnchors = anchorLists.map((l) => pick(rng, l));
    for (let i = 0; i < scraps.length; i++) scraps[i].pinnedAt = pinnedAnchors[i];

    const cov = new Uint8Array(rows * cols);
    for (let i = 0; i < scraps.length; i++) {
      const [ar, ac] = pinnedAnchors[i];
      for (const [dr, dc] of scraps[i].shape) cov[(ar + dr) * cols + (ac + dc)] = 1;
    }

    const litCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 0);
    const darkCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 1);
    if (litCells.length < 4 || darkCells.length < 3) continue;

    // 3 Pure Light tray arrows with diverse headings to avoid trivial perimeter-shift multiplicity
    const starts = shuffle(rng, litCells).slice(0, 3);
    const dirs = shuffle(rng, DIRS).slice(0, 3);
    const placedArrows = starts.map(([r, c], i) => ({
      id: `A${i + 1}`,
      r,
      c,
      dir: rng() < 0.7 ? dirs[i] : pick(rng, DIRS),
      turn: rng() < 0.5 ? 'CW' : 'CCW',
      color: 'black',
      polarity: 'light',
    }));

    const sim = simulateBlink(tempBase, placedArrows, pinnedAnchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    if (!sim.events.includes('PERIMETER_WALL_BOUNCE') || !sim.events.includes('LIGHT_CATCH')) continue;
    const hasCore =
      sim.events.includes('EARLY_FREEZE_STATUE') ||
      sim.events.includes('CLASH_HEAD_ON') ||
      sim.events.includes('CLASH_CONVERGE') ||
      sim.events.includes('CLASH_PARALLEL');
    if (!hasCore) continue;

    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === placedArrows[i].r && fa.c === placedArrows[i].c)) continue;
    if (finals.some((fa) => cov[fa.r * cols + fa.c] === 0)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    const trayArrows = placedArrows.map((a) => ({
      id: a.id,
      dir: a.dir,
      turn: a.turn,
      color: 'black',
      polarity: 'light',
    }));

    let cand = {
      id: 'tmp-l2sw',
      chapter: 7,
      title: 'TmpL2SW',
      role: 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      edgeWalls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 25000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.loopCount < 3 || fast.nearMissCount < 10) continue;

    cand = pruneRedundantWalls(cand, 35000);
    cand = pruneRedundantPinnedScraps(
      cand,
      (ta) => ta.eventsHit.includes('PERIMETER_WALL_BOUNCE') && ta.eventsHit.includes('LIGHT_CATCH'),
      35000
    );

    const ver = verifyAllHardGates(cand, { minNearMiss: 10, maxStates: 45000 });
    if (!ver.pass) continue;
    if (!ver.audit.isPerimeterSealed || ver.audit.distinctPerimeterSidesHit < 2) continue;
    if (ver.audit.loopCount < 3 || ver.audit.couplingDepth < 4) continue;

    cand.requiredEvents = [...ver.audit.eventsHit];
    const key = `${JSON.stringify(cand.walls)}|${JSON.stringify(cand.scraps)}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.trayArrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      ver.audit.couplingDepth * 14 +
      ver.audit.distinctPerimeterSidesHit * 10 +
      Math.min(ver.audit.loopCount, 120) * 0.25 +
      Math.min(ver.audit.nearMissCount, 150) * 0.25 +
      (ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 14 : 0) +
      (ver.audit.eventsHit.includes('CLASH_PARALLEL') ? 14 : 0) +
      (ver.audit.eventsHit.includes('CLASH_CONVERGE') ? 12 : 0) +
      (cand.walls.length === 0 ? 14 : 0) +
      (cand.scraps.length === 1 ? 8 : 4);

    found.push({
      bucket: 'L2',
      subType: 'Pure Light Sealed Box (Sw)',
      score,
      level: cand,
      ver,
      diversityKey: `sw|w${cand.walls.length}|${cand.scraps.map((s) => s.id).join('+')}|${ver.audit.eventsHit.includes('CLASH_CONVERGE') ? 'C' : ver.audit.eventsHit.includes('CLASH_PARALLEL') ? 'P' : 'S'}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L3 — Mixed Polarity Seam Ballet (5 candidates)
// =====================================================================
function mineBucketL3(seed = 3031, maxIter = 700000) {
  const rng = makeRng(seed);
  const gridChoices = [
    [4, 4],
    [4, 5],
    [5, 5],
  ];
  const scrapSets2 = [
    ['H3', 'V3'],
    ['H4', 'V3'],
    ['H3', 'L3_BR'],
    ['V3', 'L3_TL'],
    ['L3_TL', 'L3_BR'],
    ['L3_TR', 'L3_BL'],
    ['S2', 'H3'],
    ['S2', 'V3'],
    ['T4_D', 'H3'],
    ['T4_R', 'V3'],
    ['T4_U', 'L3_BR'],
    ['L4_BL', 'H3'],
    ['L4_TR', 'V3'],
    ['Z4_H', 'V3'],
    ['S4_H', 'H3'],
    ['P3', 'H2'],
    ['P3', 'V2'],
    ['P3', 'H3'],
    ['P3', 'V3'],
  ];
  const scrapSets3 = [
    ['H3', 'V2', 'L3_BR'],
    ['V3', 'H2', 'L3_TL'],
    ['L3_TL', 'L3_BR', 'H2'],
    ['S2', 'H2', 'V2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 48; iter++) {
    const [rows, cols] = pick(rng, gridChoices);
    const use3Scraps = rng() < 0.2;
    const sKeys = pick(rng, use3Scraps ? scrapSets3 : scrapSets2);
    if (sKeys.includes('P3') && (rows < 4 || cols < 4)) continue;
    const scraps = makeScrapList(sKeys);

    const wallCount = rng() < 0.48 ? 0 : rng() < 0.85 ? 1 : 2;
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump) continue;

    const darkCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] > 0);
    const litCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && covInfo.counts[r * cols + c] === 0);
    if (darkCells.length < 2 || litCells.length < 2) continue;

    const numArrows = rng() < 0.3 ? 2 : 3;
    const pols =
      numArrows === 2
        ? ['dark', 'light']
        : rng() < 0.5
          ? ['dark', 'dark', 'light']
          : ['dark', 'light', 'light'];

    const usedStarts = new Set();
    const arrows = [];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const pol = pols[i];
      const pool = (pol === 'dark' ? darkCells : litCells).filter(([r, c]) => !usedStarts.has(`${r},${c}`));
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      usedStarts.add(`${r},${c}`);
      arrows.push({
        id: 'X',
        r,
        c,
        dir: pick(rng, DIRS),
        turn: rng() < 0.52 ? 'CW' : 'CCW',
        color: 'black',
        polarity: pol,
      });
    }
    if (!ok) continue;

    let dN = 0;
    let lN = 0;
    for (const a of arrows) a.id = a.polarity === 'dark' ? `D${++dN}` : `L${++lN}`;

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 9) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    const hasSeam = sim.events.includes('SEAM_CLASH');
    const hasShared = sim.events.includes('SHARED_SHADOW_STATUE');
    if (!hasSeam && !hasShared) continue;

    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => usedStarts.has(`${fa.r},${fa.c}`))) continue;

    let cand = {
      id: 'tmp-l3',
      chapter: 7,
      title: 'TmpL3',
      role: numArrows === 3 ? 'exam' : 'exercise',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 35000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.foundNonOverlappingWin) continue;
    if (fast.nearMissCount < 8) continue;

    cand = pruneRedundantWalls(cand, 45000);
    const ver = verifyAllHardGates(cand, { minNearMiss: 8, maxStates: 50000 });
    if (!ver.pass) continue;
    const evs = ver.audit.eventsHit;
    if (!evs.includes('OVERLAP_REQUIRED')) continue;
    if (!evs.includes('SEAM_CLASH') && !evs.includes('SHARED_SHADOW_STATUE')) continue;

    cand.requiredEvents = [...evs];
    const key = `${rows}x${cols}|${sKeys.slice().sort().join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const isSeamParallel = evs.includes('SEAM_CLASH') && evs.includes('CLASH_PARALLEL');
    const is3ArrowChoreo = numArrows === 3 && evs.includes('SHARED_SHADOW_STATUE') && evs.includes('EARLY_FREEZE_STATUE');
    const isBothSeamAndShared = evs.includes('SEAM_CLASH') && evs.includes('SHARED_SHADOW_STATUE');
    const polTag = `${dN}D+${lN}L`;

    const score =
      ver.audit.couplingDepth * 14 +
      (isBothSeamAndShared ? 28 : 0) +
      (isSeamParallel ? 24 : 0) +
      (is3ArrowChoreo ? 22 : 0) +
      (ver.keyhole.hasP3 ? 18 : 0) +
      (ver.naiveLightCoverCount >= 4 ? 18 : ver.naiveLightCoverCount >= 2 ? 10 : -14) +
      ver.coupling.directCoupledArrows * 8 +
      Math.min(ver.audit.nearMissCount, 100) * 0.35 +
      (cand.walls.length === 0 ? 12 : cand.walls.length === 1 ? 4 : -4) +
      (ver.audit.minTicks >= 5 && ver.audit.minTicks <= 8 ? 8 : 0);

    const subType = isBothSeamAndShared
      ? `Mixed Seam+Statue (${polTag})`
      : isSeamParallel
        ? `Mixed Seam Parallel (${polTag})`
        : is3ArrowChoreo
          ? `Mixed 3-Arrow Statue (${polTag})`
          : evs.includes('SEAM_CLASH')
            ? `Mixed Seam Clash (${polTag})`
            : `Mixed Shared Statue (${polTag})`;

    found.push({
      bucket: 'L3',
      subType,
      isSeamParallel,
      is3ArrowChoreo,
      isBothSeamAndShared,
      polTag,
      score,
      level: cand,
      ver,
      diversityKey: `${rows}x${cols}|${polTag}|${isSeamParallel ? 'SP' : isBothSeamAndShared ? 'SS' : is3ArrowChoreo ? '3S' : 'M'}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L4 — Mixed Polarity Switcheroo (5 candidates)
// =====================================================================
function mineBucketL4(seed = 4041, maxIter = 95000) {
  const rng = makeRng(seed);
  const gridChoices = [
    [4, 4],
    [4, 5],
    [5, 5],
  ];
  const pinnedSets = [
    ['H3', 'V3'],
    ['H3', 'L3_BR'],
    ['V3', 'L3_TL'],
    ['L3_TL', 'L3_BR'],
    ['S2', 'H3'],
    ['S2', 'V3'],
    ['T4_D', 'H2'],
    ['T4_R', 'V2'],
    ['H4', 'V2'],
    ['L4_BL', 'H2'],
    ['L4_TR', 'V2'],
    ['Z4_H', 'V2'],
    ['Plus'],
    ['P3'],
    ['Rect2x3'],
    ['T4_D'],
    ['L4_BL'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 40; iter++) {
    const [rows, cols] = pick(rng, gridChoices);
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

    const sKeys = pick(rng, pinnedSets);
    if (sKeys.includes('P3') && (rows < 4 || cols < 4)) continue;
    const scraps = makeScrapList(sKeys);

    const tempBase = { rows, cols, walls: [], targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempBase, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const pinnedAnchors = anchorLists.map((l) => pick(rng, l));
    for (let i = 0; i < scraps.length; i++) scraps[i].pinnedAt = pinnedAnchors[i];

    const cov = new Uint8Array(rows * cols);
    for (let i = 0; i < scraps.length; i++) {
      const [ar, ac] = pinnedAnchors[i];
      for (const [dr, dc] of scraps[i].shape) cov[(ar + dr) * cols + (ac + dc)] = 1;
    }

    const wallCount = rng() < 0.45 ? 0 : rng() < 0.85 ? 1 : 2;
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const darkCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 1);
    const litCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov[r * cols + c] === 0);
    if (darkCells.length < 2 || litCells.length < 2) continue;

    // Prefer 3 arrows on 4x5 / 5x5; allow 2 or 3 on 4x4
    const numArrows = rows === 4 && cols === 4 ? (rng() < 0.5 ? 2 : 3) : rng() < 0.82 ? 3 : 2;
    const pols =
      numArrows === 2
        ? ['dark', 'light']
        : rng() < 0.5
          ? ['dark', 'dark', 'light']
          : ['dark', 'light', 'light'];

    const usedStarts = new Set();
    const placedArrows = [];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const pol = pols[i];
      const pool = (pol === 'dark' ? darkCells : litCells).filter(([r, c]) => !usedStarts.has(`${r},${c}`));
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      usedStarts.add(`${r},${c}`);
      placedArrows.push({
        id: 'X',
        r,
        c,
        dir: pick(rng, DIRS),
        turn: rng() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: pol,
      });
    }
    if (!ok) continue;

    let dN = 0;
    let lN = 0;
    for (const a of placedArrows) a.id = a.polarity === 'dark' ? `D${++dN}` : `L${++lN}`;

    const tempLvl = { rows, cols, walls, targets: [], scraps };
    const sim = simulateBlink(tempLvl, placedArrows, pinnedAnchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 9) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    const hasCore =
      sim.events.includes('SEAM_CLASH') ||
      sim.events.includes('SHARED_SHADOW_STATUE') ||
      sim.events.includes('EARLY_FREEZE_STATUE');
    if (!hasCore) continue;

    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === placedArrows[i].r && fa.c === placedArrows[i].c)) continue;
    if (finals.some((fa) => usedStarts.has(`${fa.r},${fa.c}`))) continue;

    const trayArrows = placedArrows.map((a) => ({
      id: a.id,
      dir: a.dir,
      turn: a.turn,
      color: 'black',
      polarity: a.polarity,
    }));

    let cand = {
      id: 'tmp-l4',
      chapter: 7,
      title: 'TmpL4',
      role: numArrows === 3 ? 'exam' : 'exercise',
      mode: 'switcheroo',
      rows,
      cols,
      blinks: 1,
      walls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      scraps,
      trayArrows,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 25000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.nearMissCount < 10) continue;

    cand = pruneRedundantWalls(cand, 35000);
    cand = pruneRedundantPinnedScraps(
      cand,
      (ta) =>
        ta.eventsHit.includes('LIGHT_CATCH') &&
        (ta.eventsHit.includes('SEAM_CLASH') ||
          ta.eventsHit.includes('SHARED_SHADOW_STATUE') ||
          ta.eventsHit.includes('EARLY_FREEZE_STATUE')),
      35000
    );

    const ver = verifyAllHardGates(cand, { minNearMiss: 10, maxStates: 45000 });
    if (!ver.pass) continue;
    const evs = ver.audit.eventsHit;
    if (
      !evs.includes('SEAM_CLASH') &&
      !evs.includes('SHARED_SHADOW_STATUE') &&
      !evs.includes('EARLY_FREEZE_STATUE')
    ) {
      continue;
    }

    cand.requiredEvents = [...evs];
    const key = `${rows}x${cols}|${JSON.stringify(cand.scraps)}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.trayArrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const polTag = `${dN}D+${lN}L`;
    const score =
      ver.audit.couplingDepth * 14 +
      (ver.coupling.samePinnedScrapDualRole ? 28 : 0) +
      (evs.includes('SEAM_CLASH') ? 20 : 0) +
      (evs.includes('SHARED_SHADOW_STATUE') ? 18 : 0) +
      (evs.includes('EARLY_FREEZE_STATUE') ? 12 : 0) +
      (evs.includes('CLASH_PARALLEL') ? 14 : 0) +
      (ver.keyhole.hasP3 ? 16 : 0) +
      Math.min(ver.audit.nearMissCount, 120) * 0.3 +
      (cand.scraps.length === 1 ? 12 : 0) +
      (numArrows === 3 ? 10 : 0) +
      (cand.walls.length === 0 ? 10 : cand.walls.length === 1 ? 4 : -4);

    found.push({
      bucket: 'L4',
      subType: `Mixed Switcheroo (${polTag}${ver.coupling.samePinnedScrapDualRole ? ', Dual-Role' : ''})`,
      dualRole: ver.coupling.samePinnedScrapDualRole,
      polTag,
      score,
      level: cand,
      ver,
      diversityKey: `${rows}x${cols}|${polTag}|sc${cand.scraps.length}|${evs.includes('SEAM_CLASH') ? 'SM' : 'ST'}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L5 — Mixed Polarity Double Blink (5 candidates)
// =====================================================================
function mineBucketL5(seed = 5051, maxIter = 750000) {
  const oneScrapPool = mineBucketL5Sub(seed, Math.floor(maxIter * 0.65), true);
  const twoScrapPool = mineBucketL5Sub(seed + 8, Math.floor(maxIter * 0.35), false);
  return [...oneScrapPool, ...twoScrapPool].sort((a, b) => b.score - a.score);
}

function mineBucketL5Sub(seed, maxIter, use1Scrap) {
  const rng = makeRng(seed);
  const gridChoices = use1Scrap
    ? [
        [4, 4],
        [4, 5],
      ]
    : [[4, 4]];
  const singleScraps = ['L3_TL', 'L3_TR', 'L3_BL', 'L3_BR', 'H3', 'V3', 'T4_D', 'T4_R', 'T4_U', 'T4_L', 'S2', 'L4_BL', 'L4_TR', 'Z4_H', 'S4_H', 'H2', 'V2'];
  const pairScraps = [
    ['H4', 'V4'],
    ['H4', 'L3_BR'],
    ['H4', 'L3_TL'],
    ['V4', 'L3_TR'],
    ['V4', 'L3_BL'],
    ['H4', 'S2'],
    ['V4', 'S2'],
    ['T4_D', 'H3'],
    ['T4_R', 'V3'],
    ['T4_D', 'S2'],
    ['T4_R', 'S2'],
    ['H3', 'V3'],
    ['S2', 'H3'],
    ['S2', 'V3'],
    ['L3_TL', 'H3'],
    ['L3_BR', 'V3'],
    ['H4', 'T4_D'],
    ['V4', 'T4_R'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 24; iter++) {
    const [rows, cols] = pick(rng, gridChoices);
    const sKeys = use1Scrap ? [pick(rng, singleScraps)] : pick(rng, pairScraps);
    const scraps = makeScrapList(sKeys);

    const wallCount = rng() < 0.35 ? 0 : rng() < 0.8 ? 1 : 2;
    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);
    const walls = shuffle(rng, allCells).slice(0, wallCount);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    const tempLvl = { rows, cols, walls, targets: [], scraps, blinks: 2 };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const singleSpace = anchorLists.reduce((acc, l) => acc * l.length, 1);
    if (use1Scrap && singleSpace * singleSpace < 64) continue;
    if (!use1Scrap && singleSpace * singleSpace > 24000) continue;

    const b1Anchors = anchorLists.map((l) => pick(rng, l));
    const b2Anchors = anchorLists.map((l) => pick(rng, l));
    if (JSON.stringify(b1Anchors) === JSON.stringify(b2Anchors)) continue;

    const cov1 = analyzePlacementCoverage(rows, cols, scraps, b1Anchors);
    const cov2 = analyzePlacementCoverage(rows, cols, scraps, b2Anchors);
    if (!use1Scrap && (!cov1.noDeadDump || !cov2.noDeadDump)) continue;
    if (!use1Scrap && !cov1.hasOverlap && !cov2.hasOverlap) continue;

    const numArrows = rng() < 0.42 ? 2 : 3;
    const pols =
      numArrows === 2
        ? ['dark', 'light']
        : rng() < 0.5
          ? ['dark', 'dark', 'light']
          : ['dark', 'light', 'light'];

    // Bias 50% of runs toward pin-then-release (at least 1 Dark and 1 Light inside Blink 1 shadow!)
    const dark1 = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`) && cov1.counts[r * cols + c] > 0);
    const openCells = allCells.filter(([r, c]) => !wallSet.has(`${r},${c}`));
    let starts;
    if (rng() < 0.5 && dark1.length >= 2) {
      const s0 = pick(rng, dark1);
      const restDark = dark1.filter(([r, c]) => !(r === s0[0] && c === s0[1]));
      const s1 = pick(rng, restDark);
      const used = new Set([`${s0[0]},${s0[1]}`, `${s1[0]},${s1[1]}`]);
      starts = [s0, s1];
      if (numArrows === 3) {
        const rem = openCells.filter(([r, c]) => !used.has(`${r},${c}`));
        if (rem.length === 0) continue;
        starts.push(pick(rng, rem));
      }
      // Put Dark at s0 and Light at s1 (so Light is pinned inside Blink 1 shadow!)
      if (pols.length === 3 && pols[1] === 'dark') {
        [pols[1], pols[2]] = [pols[2], pols[1]];
      }
    } else {
      starts = shuffle(rng, openCells).slice(0, numArrows);
    }

    const arrows = starts.map(([r, c], i) => ({
      id: 'X',
      r,
      c,
      dir: pick(rng, DIRS),
      turn: rng() < 0.55 ? 'CW' : 'CCW',
      color: 'black',
      polarity: pols[i],
    }));
    let dN = 0;
    let lN = 0;
    for (const a of arrows) a.id = a.polarity === 'dark' ? `D${++dN}` : `L${++lN}`;

    const sim1 = simulateBlink(tempLvl, arrows, b1Anchors, { recordFrames: false });
    if (sim1.status !== 'SETTLED' || sim1.ticks < 1 || sim1.ticks > 6 || sim1.events.length === 0) continue;

    const sim2 = simulateBlink(tempLvl, sim1.finalArrows, b2Anchors, { recordFrames: false });
    if (sim2.status !== 'SETTLED' || sim2.ticks < 1) continue;

    const totalTicks = sim1.ticks + sim2.ticks;
    if (totalTicks < 4 || totalTicks > 9) continue;

    const combinedEvents = new Set([...sim1.events, ...sim2.events]);
    if (!combinedEvents.has('LIGHT_CATCH')) continue;
    if (!combinedEvents.has('SHARED_SHADOW_STATUE') && !combinedEvents.has('SEAM_CLASH')) continue;

    const finals = sim2.finalArrows;
    const startSet = new Set(starts.map(([r, c]) => `${r},${c}`));
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => startSet.has(`${fa.r},${fa.c}`))) continue;

    let cand = {
      id: 'tmp-l5',
      chapter: 7,
      title: 'TmpL5',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 2,
      walls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const oneB = runSearch({ ...cand, blinks: 1 }, { stopOnFirst: true, maxStates: 5000 });
    if (oneB.rawSolutions > 0) continue;

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 30000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.nearMissCount < 6) continue;

    cand = pruneRedundantWalls(cand, 35000);
    const ver = verifyAllHardGates(cand, { minNearMiss: 6, maxStates: 45000 });
    if (!ver.pass) continue;
    const evs = ver.audit.eventsHit;
    if (!evs.includes('MULTI_BLINK_REQUIRED')) continue;
    if (!evs.includes('SHARED_SHADOW_STATUE') && !evs.includes('SEAM_CLASH')) continue;

    cand.requiredEvents = [...evs];
    const key = `${rows}x${cols}|${sKeys.join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const polTag = `${dN}D+${lN}L`;
    const score =
      ver.audit.couplingDepth * 14 +
      (scraps.length === 1 ? 22 : 10) +
      (numArrows === 3 ? 18 : 6) +
      (evs.includes('SEAM_CLASH') ? 18 : 0) +
      (evs.includes('SHARED_SHADOW_STATUE') ? 16 : 0) +
      (evs.includes('EARLY_FREEZE_STATUE') ? 10 : 0) +
      (evs.includes('CLASH_PARALLEL') ? 12 : 0) +
      Math.min(ver.audit.nearMissCount, 80) * 0.4 +
      Math.min(ver.doubleBlink.uniqB1, 20) * 0.8 +
      (cand.walls.length === 0 ? 10 : cand.walls.length === 1 ? 4 : -4);

    found.push({
      bucket: 'L5',
      subType: `Mixed 2B (${scraps.length}sc, ${polTag})`,
      oneScrap: scraps.length === 1,
      numArrows,
      polTag,
      score,
      level: cand,
      ver,
      diversityKey: `${rows}x${cols}|sc${scraps.length}|${polTag}|${evs.includes('SEAM_CLASH') ? 'SM' : 'ST'}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L6A — Polarity-Broken Mirror Symmetry (LR or TB, 2-3 candidates)
// =====================================================================
function makeMirrorTransform(kind, rows, cols) {
  if (kind === 'LR') {
    return {
      name: 'LR',
      cell: (r, c) => [r, cols - 1 - c],
      edge: (r, c, o) => (o === 'H' ? [r, cols - 1 - c, 'H'] : [r, cols - c, 'V']),
      dir: { U: 'U', D: 'D', L: 'R', R: 'L' },
    };
  }
  return {
    name: 'TB',
    cell: (r, c) => [rows - 1 - r, c],
    edge: (r, c, o) => (o === 'H' ? [rows - r, c, 'H'] : [rows - 1 - r, c, 'V']),
    dir: { U: 'D', D: 'U', L: 'L', R: 'R' },
  };
}

function dedupeCoords(arr) {
  const seen = new Set();
  const out = [];
  for (const [r, c] of arr) {
    const k = `${r},${c}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push([r, c]);
    }
  }
  return out;
}

function dedupeEdges(arr) {
  const seen = new Set();
  const out = [];
  for (const e of arr) {
    const k = edgeWallKey(e[0], e[1], e[2]);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(e);
    }
  }
  return out;
}

/**
 * Extract symmetric target sets (size >= 2) from final arrow positions under mirror T.
 */
function extractMirrorTargetSets(finals, T) {
  const posSet = new Set(finals.map((a) => `${a.r},${a.c}`));
  const pairs = [];
  const axis = [];
  const seen = new Set();
  for (const fa of finals) {
    const k = `${fa.r},${fa.c}`;
    if (seen.has(k)) continue;
    const [mr, mc] = T.cell(fa.r, fa.c);
    const mk = `${mr},${mc}`;
    if (mk === k) {
      axis.push([fa.r, fa.c]);
      seen.add(k);
    } else if (posSet.has(mk)) {
      pairs.push([[fa.r, fa.c], [mr, mc]]);
      seen.add(k);
      seen.add(mk);
    }
  }
  const sets = [];
  if (pairs.length >= 1) {
    for (const p of pairs) sets.push([p[0], p[1]]);
    if (axis.length >= 1) sets.push([pairs[0][0], pairs[0][1], axis[0]]);
  }
  if (pairs.length >= 2) {
    sets.push([pairs[0][0], pairs[0][1], pairs[1][0], pairs[1][1]]);
  }
  if (axis.length >= 2) {
    sets.push([axis[0], axis[1]]);
  }
  return sets;
}

function mineBucketL6Symmetry(seed = 6061, maxIter = 750000) {
  const rng = makeRng(seed);
  const gridChoices = [
    [4, 4],
    [5, 5],
  ];
  const symScrapCombos = [
    ['H3', 'V3'],
    ['S2', 'H3'],
    ['S2', 'V3'],
    ['S2', 'H2'],
    ['S2', 'V2'],
    ['H2', 'V3'],
    ['H3', 'V2'],
    ['Plus', 'H2'],
    ['Plus', 'V2'],
    ['Plus', 'S2'],
    ['P3', 'H2'],
    ['P3', 'V2'],
    ['H3', 'H2'],
    ['V3', 'V2'],
    ['H2', 'V2'],
    ['Rect2x3', 'V2'],
    ['Rect3x2', 'H2'],
  ];
  const lrOnlyCombos = [
    ['L3_TL', 'L3_TR'],
    ['L3_BL', 'L3_BR'],
    ['T4_D', 'H2'],
    ['T4_U', 'H2'],
    ['T4_D', 'V2'],
    ['T4_U', 'V2'],
  ];
  const tbOnlyCombos = [
    ['L3_TL', 'L3_BL'],
    ['L3_TR', 'L3_BR'],
    ['T4_L', 'V2'],
    ['T4_R', 'V2'],
    ['T4_L', 'H2'],
    ['T4_R', 'H2'],
  ];

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 24; iter++) {
    const [rows, cols] = pick(rng, gridChoices);
    const symKind = rng() < 0.5 ? 'LR' : 'TB';
    const T = makeMirrorTransform(symKind, rows, cols);

    const pool = [...symScrapCombos, ...(symKind === 'LR' ? lrOnlyCombos : tbOnlyCombos)];
    const sKeys = pick(rng, pool);
    if (sKeys.includes('P3') && rows < 4) continue;
    const scraps = makeScrapList(sKeys);

    // Symmetric walls (prefer 0 walls, or 1 axis wall, or 1 mirror pair)
    const rawWalls = [];
    const wRoll = rng();
    if (wRoll < 0.22 && rows === 5) {
      if (symKind === 'LR') rawWalls.push([Math.floor(rng() * rows), 2]);
      else rawWalls.push([2, Math.floor(rng() * cols)]);
    } else if (wRoll < 0.45) {
      const wr = Math.floor(rng() * rows);
      const wc = Math.floor(rng() * cols);
      rawWalls.push([wr, wc], T.cell(wr, wc));
    }
    const walls = dedupeCoords(rawWalls);
    const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

    // Optional symmetric internal edge wall(s)
    const rawEdges = [];
    const eRoll = rng();
    if (eRoll < 0.35) {
      if (symKind === 'LR' && cols % 2 === 0) {
        rawEdges.push([Math.floor(rng() * rows), cols / 2, 'V']);
      } else if (symKind === 'TB' && rows % 2 === 0) {
        rawEdges.push([rows / 2, Math.floor(rng() * cols), 'H']);
      } else if (symKind === 'LR' && cols === 5) {
        rawEdges.push([1 + Math.floor(rng() * (rows - 1)), 2, 'H']);
      } else if (symKind === 'TB' && rows === 5) {
        rawEdges.push([2, 1 + Math.floor(rng() * (cols - 1)), 'V']);
      }
    }
    const edgeWalls = dedupeEdges(rawEdges);

    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      if (!wallSet.has(`${r},${c}`)) allCells.push([r, c]);
    }
    const leftSideCells = allCells.filter(([r, c]) =>
      symKind === 'LR' ? c < Math.floor(cols / 2) : r < Math.floor(rows / 2)
    );
    if (leftSideCells.length < 1) continue;

    // Pair 1: mirror-image Dark + Light arrows!
    const [r1, c1] = pick(rng, leftSideCells);
    const [r2, c2] = T.cell(r1, c1);
    // Strongly bias arrows toward facing each other across the mirror axis (triggers SEAM_CLASH / parallel clash!)
    const towardAxis = symKind === 'LR' ? 'R' : 'D';
    const d1 = rng() < 0.55 ? towardAxis : pick(rng, DIRS);
    const d2 = T.dir[d1];
    const t1 = rng() < 0.55 ? 'CW' : 'CCW';
    const t2 = rng() < 0.65 ? (t1 === 'CW' ? 'CCW' : 'CW') : t1;

    const arrows = [
      { id: 'D1', r: r1, c: c1, dir: d1, turn: t1, color: 'black', polarity: 'dark' },
      { id: 'L1', r: r2, c: c2, dir: d2, turn: t2, color: 'black', polarity: 'light' },
    ];

    // 45% chance: add a 3rd arrow on the 5x5 mirror axis OR a 2nd mirror pair (4 arrows)
    if (rows === 5 && rng() < 0.45) {
      const axisCells = allCells.filter(([r, c]) => {
        const [mr, mc] = T.cell(r, c);
        return mr === r && mc === c;
      });
      if (axisCells.length > 0) {
        const [ar, ac] = pick(rng, axisCells);
        const adir = symKind === 'LR' ? pick(rng, ['U', 'D']) : pick(rng, ['L', 'R']);
        const apol = rng() < 0.5 ? 'dark' : 'light';
        arrows.push({
          id: apol === 'dark' ? 'D2' : 'L2',
          r: ar,
          c: ac,
          dir: adir,
          turn: rng() < 0.6 ? 'CW' : 'CCW',
          color: 'black',
          polarity: apol,
        });
      }
    } else if (leftSideCells.length >= 2 && rng() < 0.28) {
      const otherLeft = leftSideCells.filter(([r, c]) => !(r === r1 && c === c1));
      const [r3, c3] = pick(rng, otherLeft);
      const [r4, c4] = T.cell(r3, c3);
      const d3 = pick(rng, DIRS);
      const d4 = T.dir[d3];
      const p3 = rng() < 0.5 ? 'dark' : 'light';
      const p4 = p3 === 'dark' ? 'light' : 'dark';
      arrows.push(
        { id: p3 === 'dark' ? 'D2' : 'L2', r: r3, c: c3, dir: d3, turn: rng() < 0.5 ? 'CW' : 'CCW', color: 'black', polarity: p3 },
        { id: p4 === 'dark' ? 'D2' : 'L2', r: r4, c: c4, dir: d4, turn: rng() < 0.5 ? 'CW' : 'CCW', color: 'black', polarity: p4 }
      );
      // Re-number IDs cleanly
      let dn = 0;
      let ln = 0;
      for (const a of arrows) a.id = a.polarity === 'dark' ? `D${++dn}` : `L${++ln}`;
    }

    const tempLvl = { rows, cols, walls, edgeWalls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.noDeadDump) continue;

    // Require every dark arrow covered and every light arrow uncovered at T0
    let validWake = true;
    for (const a of arrows) {
      const covered = covInfo.counts[a.r * cols + a.c] > 0;
      if (a.polarity === 'dark' && !covered) validWake = false;
      if (a.polarity === 'light' && covered) validWake = false;
    }
    if (!validWake) continue;

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 9) continue;
    if (!sim.events.includes('LIGHT_CATCH')) continue;
    if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;

    const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;

    const targetSets = extractMirrorTargetSets(finals, T).filter(
      (ts) => ts.length >= 2 && ts.every(([tr, tc]) => !startSet.has(`${tr},${tc}`))
    );
    if (targetSets.length === 0) continue;

    for (const targets of targetSets) {
      const cand = {
        id: 'tmp-l6a',
        chapter: 7,
        title: 'TmpL6A',
        role: 'exam',
        mode: 'standard',
        rows,
        cols,
        blinks: 1,
        walls,
        ...(edgeWalls.length > 0 ? { edgeWalls } : {}),
        targets,
        arrows,
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: [],
      };

      const fast = runSearch(cand, {
        computeMetrics: true,
        includeEventLog: false,
        earlyAbortMaxRaw: 1,
        maxStates: 35000,
      });
      if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
      if (fast.nearMissCount < 8) continue;

      const ver = verifyAllHardGates(cand, {
        minNearMiss: 8,
        maxStates: 45000,
        requireSymmetry: 'LR_OR_TB',
        requirePolarityBreak: true,
      });
      if (!ver.pass) continue;

      cand.requiredEvents = [...ver.audit.eventsHit];
      const key = `${symKind}|${rows}x${cols}|${sKeys.slice().sort().join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const score =
        ver.audit.couplingDepth * 14 +
        (ver.audit.eventsHit.includes('SEAM_CLASH') ? 22 : 0) +
        (ver.audit.eventsHit.includes('SHARED_SHADOW_STATUE') ? 18 : 0) +
        (ver.audit.eventsHit.includes('CLASH_PARALLEL') ? 14 : 0) +
        (ver.audit.eventsHit.includes('OVERLAP_REQUIRED') ? 16 : 0) +
        (ver.keyhole.hasP3 ? 16 : 0) +
        (arrows.length === targets.length ? 10 : 4) +
        Math.min(ver.audit.nearMissCount, 80) * 0.4 +
        (walls.length === 0 ? 12 : 2);

      found.push({
        bucket: 'L6',
        subPool: 'A',
        symKind,
        subType: `Polarity Symmetry (${symKind})`,
        score,
        level: cand,
        ver,
        diversityKey: `sym|${symKind}|${rows}x${cols}|a${arrows.length}|${sKeys.slice().sort().join('+')}`,
      });
      break;
    }
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// BUCKET L6B — Edge-Wall Ribbons & Split-Lane Light/Mixed (2-3 candidates)
// =====================================================================
function mineBucketL6Ribbons(seed = 6069, maxIter = 240000) {
  const rng = makeRng(seed);
  const gridChoices = [
    [2, 6],
    [3, 5],
    [4, 4],
  ];

  const scrapByGrid = {
    '2x6': [
      ['H3', 'H2'],
      ['H4', 'H2'],
      ['S2', 'H2'],
      ['L3_TL', 'H2'],
      ['L3_BR', 'H2'],
      ['L3_TR', 'L3_BL'],
      ['Z4_H', 'H2'],
      ['S4_H', 'H2'],
      ['T4_D', 'H2'],
      ['T4_U', 'H2'],
      ['H3', 'L3_BR'],
      ['H3', 'S2'],
    ],
    '3x5': [
      ['H3', 'V3'],
      ['H4', 'V2'],
      ['L3_TL', 'L3_BR'],
      ['S2', 'H3'],
      ['T4_D', 'V2'],
      ['Z4_H', 'V2'],
      ['H3', 'L3_BR'],
      ['V3', 'L3_TL'],
      ['L3_TL', 'V2', 'H2'],
    ],
    '4x4': [
      ['H3', 'V3'],
      ['L3_TL', 'L3_BR'],
      ['S2', 'H3'],
      ['T4_D', 'V2'],
      ['H3', 'L3_BR'],
      ['L3_TR', 'L3_BL', 'H2'],
    ],
  };

  const found = [];
  const seenKeys = new Set();

  for (let iter = 0; iter < maxIter && found.length < 30; iter++) {
    const [rows, cols] = pick(rng, gridChoices);
    const gKey = `${rows}x${cols}`;
    const sKeys = pick(rng, scrapByGrid[gKey]);
    const scraps = makeScrapList(sKeys);

    const allIntEdges = [];
    for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) allIntEdges.push([r, c, 'H']);
    for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) allIntEdges.push([r, c, 'V']);
    const numEdges = rng() < 0.35 ? 1 : rng() < 0.8 ? 2 : 3;
    const edgeWalls = shuffle(rng, allIntEdges).slice(0, numEdges);

    const allCells = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) allCells.push([r, c]);

    const tempLvl = { rows, cols, walls: [], edgeWalls, targets: [], scraps };
    const anchorLists = scraps.map((s) => getLegalScrapAnchors(tempLvl, s));
    if (anchorLists.some((l) => l.length === 0)) continue;
    const anchors = anchorLists.map((l) => pick(rng, l));
    const covInfo = analyzePlacementCoverage(rows, cols, scraps, anchors);
    if (!covInfo.hasOverlap || !covInfo.noDeadDump) continue;

    const darkCells = allCells.filter(([r, c]) => covInfo.counts[r * cols + c] > 0);
    const litCells = allCells.filter(([r, c]) => covInfo.counts[r * cols + c] === 0);

    const isMixed = rng() < 0.72;
    const numArrows = rng() < 0.45 ? 2 : 3;
    let pols;
    if (isMixed) {
      if (darkCells.length < 2 || litCells.length < 2) continue;
      pols =
        numArrows === 2
          ? ['dark', 'light']
          : rng() < 0.5
            ? ['dark', 'dark', 'light']
            : ['dark', 'light', 'light'];
    } else {
      if (litCells.length < numArrows) continue;
      pols = Array(numArrows).fill('light');
    }

    const usedStarts = new Set();
    const arrows = [];
    let ok = true;
    for (let i = 0; i < numArrows; i++) {
      const pol = pols[i];
      const pool = (pol === 'dark' ? darkCells : litCells).filter(([r, c]) => !usedStarts.has(`${r},${c}`));
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      usedStarts.add(`${r},${c}`);
      arrows.push({
        id: 'X',
        r,
        c,
        dir: pick(rng, DIRS),
        turn: rng() < 0.55 ? 'CW' : 'CCW',
        color: 'black',
        polarity: pol,
      });
    }
    if (!ok) continue;

    if (isMixed) {
      let dN = 0;
      let lN = 0;
      for (const a of arrows) a.id = a.polarity === 'dark' ? `D${++dN}` : `L${++lN}`;
    } else {
      arrows.forEach((a, i) => {
        a.id = ['A', 'B', 'C'][i];
      });
    }

    const sim = simulateBlink(tempLvl, arrows, anchors, { recordFrames: false });
    if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 9) continue;
    if (!sim.events.includes('LIGHT_CATCH') || !sim.events.includes('EDGE_WALL_BOUNCE')) continue;
    if (isMixed) {
      if (!sim.events.includes('SEAM_CLASH') && !sim.events.includes('SHARED_SHADOW_STATUE')) continue;
    } else {
      if (!sim.events.includes('EARLY_FREEZE_STATUE') || !sim.events.includes('STATUE_BOUNCE')) continue;
    }

    const finals = sim.finalArrows;
    if (finals.some((fa, i) => fa.r === arrows[i].r && fa.c === arrows[i].c)) continue;
    if (finals.some((fa) => usedStarts.has(`${fa.r},${fa.c}`))) continue;

    let cand = {
      id: 'tmp-l6b',
      chapter: 7,
      title: 'TmpL6B',
      role: 'exam',
      mode: 'standard',
      rows,
      cols,
      blinks: 1,
      walls: [],
      edgeWalls,
      targets: finals.map((fa) => [fa.r, fa.c]),
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [],
    };

    const fast = runSearch(cand, {
      computeMetrics: true,
      includeEventLog: false,
      earlyAbortMaxRaw: 1,
      maxStates: 35000,
    });
    if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
    if (fast.nearMissCount < 8) continue;

    cand = pruneInternalEdgeWalls(cand, 45000);
    if (!cand || !cand.edgeWalls || cand.edgeWalls.length < 1 || cand.edgeWalls.length > 3) continue;

    const ver = verifyAllHardGates(cand, {
      minNearMiss: 8,
      maxStates: 50000,
      requireMinInternalEdges: 1,
    });
    if (!ver.pass) continue;
    if (!ver.audit.eventsHit.includes('EDGE_WALL_BOUNCE')) continue;

    cand.requiredEvents = [...ver.audit.eventsHit];
    const key = `${gKey}|${JSON.stringify(cand.edgeWalls)}|${sKeys.slice().sort().join('+')}|${JSON.stringify(cand.targets)}|${JSON.stringify(cand.arrows)}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const score =
      ver.audit.couplingDepth * 14 +
      cand.edgeWalls.length * 10 +
      (gKey === '2x6' ? 18 : gKey === '3x5' ? 14 : 6) +
      (ver.audit.eventsHit.includes('SEAM_CLASH') ? 18 : 0) +
      (ver.audit.eventsHit.includes('SHARED_SHADOW_STATUE') ? 16 : 0) +
      (ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') ? 14 : 0) +
      (ver.audit.eventsHit.includes('CLASH_PARALLEL') ? 12 : 0) +
      Math.min(ver.audit.nearMissCount, 80) * 0.35;

    found.push({
      bucket: 'L6',
      subPool: 'B',
      subType: `${isMixed ? 'Mixed' : 'Pure Light'} Edge Ribbon (${gKey})`,
      gKey,
      isMixed,
      score,
      level: cand,
      ver,
      diversityKey: `rib|${gKey}|${isMixed ? 'M' : 'P'}|e${cand.edgeWalls.length}`,
    });
  }

  found.sort((a, b) => b.score - a.score);
  return found;
}

// =====================================================================
// DIVERSE SELECTION & METADATA FORMATTING
// =====================================================================

function selectDiverse(candidates, count, mustIncludePredicates = []) {
  const picked = [];
  const usedIdx = new Set();
  const usedDiv = new Map();
  const usedScrapSigs = new Map();

  const scrapSig = (c) =>
    (c.level.scraps || [])
      .map((s) => s.id.replace(/_\d+$/, ''))
      .sort()
      .join('+');

  for (const pred of mustIncludePredicates) {
    if (picked.length >= count) break;
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (usedIdx.has(i)) continue;
      if (!pred(candidates[i])) continue;
      const divPen = (usedDiv.get(candidates[i].diversityKey) || 0) * 40;
      const scPen = (usedScrapSigs.get(scrapSig(candidates[i])) || 0) * 20;
      const val = candidates[i].score - divPen - scPen;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      usedIdx.add(bestIdx);
      const c = candidates[bestIdx];
      picked.push(c);
      usedDiv.set(c.diversityKey, (usedDiv.get(c.diversityKey) || 0) + 1);
      usedScrapSigs.set(scrapSig(c), (usedScrapSigs.get(scrapSig(c)) || 0) + 1);
    }
  }

  while (picked.length < count) {
    let bestIdx = -1;
    let bestVal = -Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (usedIdx.has(i)) continue;
      const c = candidates[i];
      const divPen = (usedDiv.get(c.diversityKey) || 0) * 45;
      const scPen = (usedScrapSigs.get(scrapSig(c)) || 0) * 18;
      const val = c.score - divPen - scPen;
      if (val > bestVal) {
        bestVal = val;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    usedIdx.add(bestIdx);
    const c = candidates[bestIdx];
    picked.push(c);
    usedDiv.set(c.diversityKey, (usedDiv.get(c.diversityKey) || 0) + 1);
    usedScrapSigs.set(scrapSig(c), (usedScrapSigs.get(scrapSig(c)) || 0) + 1);
  }

  return picked;
}

function buildIntentAndTrap(item) {
  const { level, ver, subType, bucket } = item;
  const evs = ver.audit.eventsHit;
  const solText = ver.solution.placementText;
  const polDesc = ver.audit.isPureLight ? 'Pure Light' : 'Mixed Polarity';

  const mechNotes = [];
  if (evs.includes('PERIMETER_WALL_BOUNCE')) {
    mechNotes.push(`perimeter ricochet (${ver.audit.distinctPerimeterSidesHit} sides)`);
  }
  if (evs.includes('EDGE_WALL_BOUNCE') && ver.internalEdgeCount > 0) {
    mechNotes.push(`${ver.internalEdgeCount} load-bearing internal edge wall${ver.internalEdgeCount > 1 ? 's' : ''}`);
  }
  if (evs.includes('SEAM_CLASH') && evs.includes('CLASH_PARALLEL')) {
    mechNotes.push('parallel seam clash across the light/dark boundary');
  } else if (evs.includes('SEAM_CLASH')) {
    mechNotes.push('seam clash across the light/dark boundary');
  }
  if (evs.includes('SHARED_SHADOW_STATUE')) {
    mechNotes.push('shared-shadow statue interaction');
  }
  if (evs.includes('EARLY_FREEZE_STATUE')) {
    mechNotes.push('early-freeze statue pivot');
  }
  if (evs.includes('CLASH_CONVERGE')) {
    mechNotes.push('convergence clash');
  } else if (evs.includes('CLASH_PARALLEL') && !evs.includes('SEAM_CLASH')) {
    mechNotes.push('parallel clash');
  }
  if (evs.includes('OVERLAP_REQUIRED')) {
    mechNotes.push('mandatory scrap overlap');
  }
  if (evs.includes('MULTI_BLINK_REQUIRED')) {
    mechNotes.push('2-blink sequencing');
  }

  const intent = `${bucket} ${subType} (${polDesc}): ${mechNotes.join(', ')} — unique solution ${solText}.`;
  let expectedTrap = '';
  if (level.mode === 'switcheroo') {
    expectedTrap = 'Dropping light arrows inside shadow freezes them on T0; misaligned starts miss the required clash/statue timing and scatter into near-misses.';
  } else if (level.blinks === 2) {
    expectedTrap = 'Attempting to settle targets in 1 Blink fails; Blink 1 must stage an intermediate statue/position without overshooting or locking Blink 2.';
  } else if (evs.includes('OVERLAP_REQUIRED')) {
    expectedTrap = 'Spreading scraps without overlapping blocks bright lanes or starves the seam/statue choreography, producing near-miss settles or off-board escapes.';
  } else {
    expectedTrap = 'Naive target-covering placements break the seam clash alignment or catch light arrows one cell early.';
  }
  return { intent, expectedTrap };
}

function formatAblations(ver) {
  const parts = [];
  if (ver.symmetry?.symmetries?.length) parts.push(`sym:${ver.symmetry.symmetries.join('/')}`);
  if (ver.polarityAblation) parts.push(`allD:0,allL:0`);
  if (ver.ccw?.hasCCW) parts.push(`CCW→CW:${ver.ccw.allCWWins}`);
  if (ver.keyhole?.hasP3) parts.push(`P3→S3:${ver.keyhole.solidWins}`);
  if (ver.doubleBlink) parts.push(`1B:0,uB1:${ver.doubleBlink.uniqB1}`);
  if (ver.internalEdgeCount > 0) parts.push(`intEdge:${ver.internalEdgeCount}LB`);
  if (ver.audit.isPerimeterSealed) parts.push(`perim:${ver.audit.distinctPerimeterSidesHit}S`);
  return parts.length ? parts.join(', ') : 'clean';
}

// =====================================================================
// MAIN RUNNER
// =====================================================================
function parseArgs(argv) {
  const args = { bucket: 'ALL', write: true };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--bucket' && argv[i + 1]) args.bucket = argv[++i].toUpperCase();
    else if (argv[i] === '--no-write') args.write = false;
  }
  return args;
}

function main() {
  const t0 = performance.now();
  const args = parseArgs(process.argv.slice(2));
  const selected = [];

  const runBucket = (name, fn) => {
    if (args.bucket !== 'ALL' && args.bucket !== name) return;
    const bt0 = performance.now();
    const res = fn();
    const dt = ((performance.now() - bt0) / 1000).toFixed(2);
    console.log(`\n[${name}] mined & selected ${res.length} candidates in ${dt}s`);
    for (const item of res) {
      const { level: l, ver } = item;
      const a = ver.audit;
      console.log(
        `  ${item.subType.padEnd(34)} | ${l.rows}x${l.cols} ${l.mode.slice(0, 3)}/B${l.blinks} | sc=${l.scraps.length} ar=${(l.mode === 'switcheroo' ? l.trayArrows : l.arrows).length} | |S|=${a.totalPlacements} nm=${a.nearMissCount} naive=${ver.naiveLightCoverCount ?? '-'} ticks=${a.minTicks} | ${formatAblations(ver)} | ${a.eventsHit.join(', ')}`
      );
    }
    selected.push(...res);
  };

  runBucket('L1', () => {
    const raw = mineBucketL1(1011, 1400000);
    console.log(`  (L1 raw verified pool: ${raw.length})`);
    return selectDiverse(raw, 4, [
      (c) => c.ver.audit.eventsHit.includes('CLASH_PARALLEL'),
      (c) => c.ver.audit.eventsHit.includes('CLASH_CONVERGE'),
      (c) => c.ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') && c.level.rows === 4 && c.level.cols === 4,
      (c) => c.ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') && c.level.cols === 5,
    ]);
  });

  runBucket('L2', () => {
    const stdRaw = mineBucketL2Standard(2021, 110000);
    const swRaw = mineBucketL2Switcheroo(2029, 320000);
    console.log(`  (L2 raw verified pools: std=${stdRaw.length}, sw=${swRaw.length})`);
    const stdPick = selectDiverse(stdRaw, 2, [
      (c) => c.level.scraps.length === 3 && c.ver.naiveLightCoverCount >= 4,
      (c) => c.ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE') && c.ver.naiveLightCoverCount >= 4,
    ]);
    const swPick = selectDiverse(swRaw, 2, [
      (c) => c.ver.audit.eventsHit.includes('CLASH_CONVERGE') || c.ver.audit.eventsHit.includes('CLASH_PARALLEL'),
      (c) => c.ver.audit.eventsHit.includes('EARLY_FREEZE_STATUE'),
    ]);
    return [...stdPick, ...swPick];
  });

  runBucket('L3', () => {
    const raw = mineBucketL3(3031, 700000);
    console.log(`  (L3 raw verified pool: ${raw.length})`);
    return selectDiverse(raw, 5, [
      (c) => c.isSeamParallel && c.ver.ccw.hasCCW && c.ver.naiveLightCoverCount >= 3,
      (c) => c.isBothSeamAndShared,
      (c) => c.is3ArrowChoreo && c.polTag === '2D+1L' && c.ver.naiveLightCoverCount >= 3,
      (c) => c.is3ArrowChoreo && c.polTag === '1D+2L' && c.ver.naiveLightCoverCount >= 3,
      (c) => c.ver.keyhole.hasP3 || (c.isSeamParallel && c.ver.ccw.hasCCW),
    ]);
  });

  runBucket('L4', () => {
    const raw = mineBucketL4(4041, 120000);
    console.log(`  (L4 raw verified pool: ${raw.length})`);
    return selectDiverse(raw, 5, [
      (c) => c.dualRole && c.ver.audit.eventsHit.includes('SEAM_CLASH') && c.level.trayArrows.length === 3,
      (c) => c.dualRole && c.ver.audit.eventsHit.includes('SHARED_SHADOW_STATUE') && c.ver.keyhole.hasP3,
      (c) => c.dualRole && c.polTag === '1D+2L' && c.level.trayArrows.length === 3,
      (c) => c.dualRole && c.level.rows === 4 && c.level.cols === 4,
      (c) => c.dualRole && c.ver.audit.eventsHit.includes('CLASH_CONVERGE') && c.level.trayArrows.length === 3,
    ]);
  });

  runBucket('L5', () => {
    const raw = mineBucketL5(5051, 800000);
    console.log(`  (L5 raw verified pool: ${raw.length})`);
    return selectDiverse(raw, 5, [
      (c) => c.oneScrap && c.numArrows === 3,
      (c) => c.oneScrap && c.ver.audit.eventsHit.includes('SEAM_CLASH'),
      (c) => c.oneScrap && c.ver.audit.eventsHit.includes('SHARED_SHADOW_STATUE') && c.level.rows === 4 && c.level.cols === 4,
      (c) => !c.oneScrap && c.numArrows === 3,
      (c) => !c.oneScrap || (c.numArrows === 3 && c.ver.audit.eventsHit.includes('SEAM_CLASH')),
    ]);
  });

  runBucket('L6', () => {
    const symRaw = mineBucketL6Symmetry(6061, 750000);
    const ribRaw = mineBucketL6Ribbons(6069, 320000);
    console.log(`  (L6 raw verified pools: sym=${symRaw.length}, rib=${ribRaw.length})`);
    const symPick = selectDiverse(symRaw, 2, [
      (c) => c.symKind === 'LR',
      (c) => c.symKind === 'TB',
    ]);
    const ribPick = selectDiverse(ribRaw, 3, [
      (c) => c.gKey === '2x6' && c.isMixed,
      (c) => c.ver.audit.eventsHit.includes('SEAM_CLASH'),
      (c) => !c.isMixed || (c.gKey === '3x5' && c.isMixed),
    ]);
    if (symPick.length + ribPick.length < 5) {
      const moreSym = selectDiverse(symRaw, 3, [(c) => c.symKind === 'LR', (c) => c.symKind === 'TB']);
      const moreRib = selectDiverse(ribRaw, 5 - moreSym.length);
      return [...moreSym, ...moreRib].slice(0, 5);
    }
    return [...symPick, ...ribPick];
  });

  // Assign crisp unique IDs, titles, intents, and metadata
  const usedTitles = new Set(RESERVED_TITLES);
  const bucketCounts = new Map();
  const outputLevels = [];

  for (const item of selected) {
    const b = item.bucket;
    const idx = (bucketCounts.get(b) || 0) + 1;
    bucketCounts.set(b, idx);

    const pool = BUCKET_TITLES[b];
    const title = pool.find((t) => !usedTitles.has(t.toLowerCase()));
    if (!title) throw new Error(`Ran out of unique titles for bucket ${b}`);
    usedTitles.add(title.toLowerCase());

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const id = `light-${b.toLowerCase()}-${String(idx).padStart(2, '0')}-${slug}`;
    const { intent, expectedTrap } = buildIntentAndTrap(item);

    const finalLevel = {
      ...item.level,
      id,
      chapter: 7,
      title,
      intent,
      expectedTrap,
      requiredEvents: [...item.ver.audit.eventsHit],
      _swarm: {
        slot: b,
        bucket: b,
        rank: idx,
        subType: item.subType,
        naiveLightCoverCount: item.ver.naiveLightCoverCount,
        ablations: formatAblations(item.ver),
        samePinnedScrapDualRole: item.ver.coupling.samePinnedScrapDualRole,
      },
    };

    outputLevels.push(finalLevel);
  }

  console.log(`\n=============================================================`);
  console.log(`TOTAL MINED & VERIFIED: ${outputLevels.length} candidates in ${((performance.now() - t0) / 1000).toFixed(2)}s`);

  if (args.write && args.bucket === 'ALL') {
    fs.writeFileSync(OUT_PATH, JSON.stringify(outputLevels, null, 2) + '\n', 'utf8');
    console.log(`Wrote ${outputLevels.length} candidates -> ${path.relative(ROOT_DIR, OUT_PATH)}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
