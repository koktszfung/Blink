#!/usr/bin/env node
/**
 * BLINK— Deterministic Parallel Seeded Miner & Minimal-Board Shrinker for Optic Filter Walls (v2.2)
 *
 * Mines 10-12 high-thinking, anti-slop candidates across 5 targeted buckets:
 *   - OW2-INTRO (1):   Clean 1CW tutorial (role: "lesson", 3x4/4x4 Std 1B, zero EARLY_FREEZE_STATUE)
 *   - OW2-CLASH (2-3): 2CW (Red + Blue) + CLASH_HEAD_ON / CLASH_PARALLEL (Std 1B, zero EARLY_FREEZE_STATUE)
 *   - OW2-SW    (2-3): 2CW (Red + Blue) multi-topology Switcheroo (Sw 1B, zero EARLY_FREEZE_STATUE)
 *                      (or up to 1 3x3 sealed 1CW + CLASH_HEAD_ON/PARALLEL if 2CW < 3)
 *   - OW2-BOX   (2):   Sealed clockwork box + 2CW (Red + Blue) internal baffles (3x3/4x4, 1B only, zero EARLY_FREEZE_STATUE)
 *   - OW2-2B    (2-3): Double Blink + 1-2CW (3x4/4x3/4x4/4x5, blinks: 2, 1B:0, B2 causal payoff, crossBlinkWallReuse)
 *
 * Supports parallel multi-core execution via child workers (`--worker <job>`).
 * Imports src/engine.js, src/solver_core.js, and tools/eval_fun_metric.js directly.
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EV_CLASH_CONVERGE,
  EV_CLASH_HEAD_ON,
  EV_CLASH_PARALLEL,
  EV_COLOR_WALL_BOUNCE,
  EV_COLOR_WALL_PASS,
  EV_EARLY_FREEZE_STATUE,
  EV_OPAQUE_POCKET_WAKE,
  EV_PERIMETER_WALL_BOUNCE,
  EV_SHARED_GEL_STATUE,
  EV_SINGLE_GEL_BRAKE_BLACK,
  EV_STATUE_BOUNCE,
  compileLevel,
  computeVisibilityGrid,
  edgeWallKey,
  getPerimeterEdgeWalls,
  isArrowHidden,
  isColoredEdgeWall,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  isValidEdgeWall,
  simulateBlink,
} from '../src/engine.js';
import {
  evaluateAudit,
  getLegalArrowCells,
  getLegalScrapAnchors,
  hashArrowState,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { evaluateFunMetric } from './eval_fun_metric.js';
import { ablateCellWalls, ablateOptics, verifyGeometricSymmetry } from './expansion_audit.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DIRS = ['U', 'R', 'D', 'L'];
const TURNS = ['CW', 'CCW'];
const DR = { U: -1, D: 1, L: 0, R: 0 };
const DC = { U: 0, D: 0, L: -1, R: 1 };

const CAMPAIGN_TITLES = new Set(
  JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/levels/campaign.json'), 'utf8')).map((l) =>
    String(l.title || '').toLowerCase()
  )
);
CAMPAIGN_TITLES.add('louvre');
CAMPAIGN_TITLES.add('dichro');

const TITLE_POOLS = {
  'OW2-INTRO': ['Sieve', 'Baffle', 'Filter', 'Slit', 'Vane'],
  'OW2-CLASH': ['Prism', 'Sluice', 'Grating', 'Foil', 'Pellicle', 'Splitter', 'Weir'],
  'OW2-SW': ['Loom', 'Lattice', 'Pane', 'Muntin', 'Trellis', 'Fretwork'],
  'OW2-BOX': ['Vault', 'Cavity', 'Bellows', 'Casement', 'Locket', 'Coffer', 'Chamber'],
  'OW2-2B': ['Reticle', 'Vernier', 'Diaphragm', 'Calcite', 'Brewster', 'Etalon', 'Strobe'],
};

const COMPACT_SHAPES = [
  ['H2', SHAPES.H2],
  ['V2', SHAPES.V2],
  ['H3', SHAPES.H3],
  ['V3', SHAPES.V3],
  ['S2', SHAPES.S2],
  ['L3', SHAPES.L3],
  ['L3_TL', SHAPES.L3_TL],
  ['L3_TR', SHAPES.L3_TR],
  ['L3_BR', SHAPES.L3_BR],
  ['T4', SHAPES.T4],
  ['T4_D', SHAPES.T4_D],
  ['T4_R', SHAPES.T4_R],
  ['T4_L', SHAPES.T4_L],
  ['Z4_H', SHAPES.Z4_H],
  ['S4_H', SHAPES.S4_H],
  ['Z4_V', SHAPES.Z4_V],
  ['S4_V', SHAPES.S4_V],
  ['L4_1', SHAPES.L4_1],
  ['L4_2', SHAPES.L4_2],
  ['L4_3', SHAPES.L4_3],
  ['L4_4', SHAPES.L4_4],
  ['R2x3', SHAPES.R2x3],
  ['R3x2', SHAPES.R3x2],
  ['Plus', SHAPES.Plus],
];

// 16 core 3-to-5 cell shapes for exhaustive Stage-2 sweeps on Stage-1 choreographies
const SWEEP_SHAPES_16 = [
  ['H3', SHAPES.H3],
  ['V3', SHAPES.V3],
  ['S2', SHAPES.S2],
  ['L3', SHAPES.L3],
  ['L3_TL', SHAPES.L3_TL],
  ['L3_TR', SHAPES.L3_TR],
  ['L3_BR', SHAPES.L3_BR],
  ['T4', SHAPES.T4],
  ['T4_D', SHAPES.T4_D],
  ['T4_R', SHAPES.T4_R],
  ['T4_L', SHAPES.T4_L],
  ['Z4_H', SHAPES.Z4_H],
  ['S4_H', SHAPES.S4_H],
  ['L4_1', SHAPES.L4_1],
  ['R2x3', SHAPES.R2x3],
  ['Plus', SHAPES.Plus],
];

const TINY_SHAPES = [
  ['H2', SHAPES.H2],
  ['V2', SHAPES.V2],
  ['H3', SHAPES.H3],
  ['V3', SHAPES.V3],
  ['S2', SHAPES.S2],
  ['L3', SHAPES.L3],
  ['L3_TL', SHAPES.L3_TL],
  ['L3_TR', SHAPES.L3_TR],
  ['L3_BR', SHAPES.L3_BR],
  ['T4', SHAPES.T4],
  ['T4_D', SHAPES.T4_D],
  ['T4_R', SHAPES.T4_R],
  ['T4_L', SHAPES.T4_L],
];

const LARGE_2B_SHAPES = [
  ['H3', SHAPES.H3],
  ['V3', SHAPES.V3],
  ['S2', SHAPES.S2],
  ['L3', SHAPES.L3],
  ['L3_TL', SHAPES.L3_TL],
  ['L3_TR', SHAPES.L3_TR],
  ['L3_BR', SHAPES.L3_BR],
  ['T4', SHAPES.T4],
  ['T4_D', SHAPES.T4_D],
  ['T4_R', SHAPES.T4_R],
  ['T4_L', SHAPES.T4_L],
  ['Z4_H', SHAPES.Z4_H],
  ['S4_H', SHAPES.S4_H],
  ['Z4_V', SHAPES.Z4_V],
  ['S4_V', SHAPES.S4_V],
  ['L4_1', SHAPES.L4_1],
  ['L4_2', SHAPES.L4_2],
  ['L4_3', SHAPES.L4_3],
  ['L4_4', SHAPES.L4_4],
  ['R2x3', SHAPES.R2x3],
  ['R3x2', SHAPES.R3x2],
  ['Plus', SHAPES.Plus],
];

const B2_PAYOFF_MASK =
  EV_CLASH_HEAD_ON |
  EV_CLASH_CONVERGE |
  EV_CLASH_PARALLEL |
  EV_STATUE_BOUNCE |
  EV_SHARED_GEL_STATUE |
  EV_PERIMETER_WALL_BOUNCE;

const B1_MAIN_MASK =
  EV_CLASH_HEAD_ON |
  EV_CLASH_CONVERGE |
  EV_CLASH_PARALLEL |
  EV_STATUE_BOUNCE |
  EV_SHARED_GEL_STATUE;

const DIRECT_COUP = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'SHARED_GEL_STATUE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
]);

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function allInternalEdges(rows, cols) {
  const out = [];
  for (let r = 1; r < rows; r++) for (let c = 0; c < cols; c++) out.push([r, c, 'H']);
  for (let r = 0; r < rows; r++) for (let c = 1; c < cols; c++) out.push([r, c, 'V']);
  return out;
}

function pickUniqueCells(rng, rows, cols, count, forbidden = new Set()) {
  const avail = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!forbidden.has(`${r},${c}`)) avail.push([r, c]);
    }
  }
  if (avail.length < count) return null;
  const res = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.floor(rng() * avail.length);
    res.push(avail[idx]);
    avail[idx] = avail[avail.length - 1];
    avail.pop();
  }
  return res;
}

function makeScrapFromPool(rng, id, kind, rows, cols, poolSrc) {
  const pool = poolSrc.filter(([, sh]) => sh.every(([dr, dc]) => dr < rows && dc < cols));
  if (!pool.length) return null;
  const [name, shape] = pick(rng, pool);
  return { id: `${id}_${name}`, kind, shape: shape.map(([r, c]) => [r, c]) };
}

function anchorMask(cols, shape, anc) {
  let m = 0;
  for (let i = 0; i < shape.length; i++) {
    m |= 1 << ((anc[0] + shape[i][0]) * cols + (anc[1] + shape[i][1]));
  }
  return m;
}

function edgeAdjMask(rows, cols, ew) {
  const [er, ec, o] = ew;
  let m = 0;
  if (o === 'V') {
    if (ec > 0) m |= 1 << (er * cols + (ec - 1));
    if (ec < cols) m |= 1 << (er * cols + ec);
  } else {
    if (er > 0) m |= 1 << ((er - 1) * cols + ec);
    if (er < rows) m |= 1 << (er * cols + ec);
  }
  return m;
}

function hasColorLockedTargetDoor(level) {
  const { rows, cols } = level;
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  const edgeMap = new Map();
  for (const ew of level.edgeWalls || []) {
    edgeMap.set(edgeWallKey(ew[0], ew[1], ew[2]), ew[3] || 'black');
  }
  const dirs = [
    [-1, 0, (r, c) => edgeWallKey(r, c, 'H')],
    [1, 0, (r, c) => edgeWallKey(r + 1, c, 'H')],
    [0, -1, (r, c) => edgeWallKey(r, c, 'V')],
    [0, 1, (r, c) => edgeWallKey(r, c + 1, 'V')],
  ];
  for (const [tr, tc] of level.targets || []) {
    let blockedSides = 0;
    let coloredSides = 0;
    for (const [dr, dc, keyFn] of dirs) {
      const nr = tr + dr;
      const nc = tc + dc;
      const ec = edgeMap.get(keyFn(tr, tc));
      if (ec === 'red' || ec === 'blue') coloredSides++;
      else if (ec === 'black' || nr < 0 || nr >= rows || nc < 0 || nc >= cols || wallSet.has(`${nr},${nc}`)) {
        blockedSides++;
      }
    }
    if (coloredSides >= 1 && blockedSides + coloredSides === 4 && blockedSides >= 2) return true;
  }
  return false;
}

function checkAllColoredWallsDualHit(eventLogs, coloredEdges) {
  const passedKeys = new Set();
  const bouncedKeys = new Set();
  for (const log of eventLogs) {
    for (const ev of log || []) {
      if (ev.event === 'COLOR_WALL_PASS' && ev.edge) {
        passedKeys.add(edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]));
      } else if (ev.event === 'COLOR_WALL_BOUNCE' && ev.edge) {
        bouncedKeys.add(edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]));
      }
    }
  }
  for (const ce of coloredEdges) {
    const k = edgeWallKey(ce[0], ce[1], ce[2]);
    if (!passedKeys.has(k) || !bouncedKeys.has(k)) return false;
  }
  return true;
}

function isCoupledWithChainBlock(arrows, sim, maxTick = 40, requireXCol = true) {
  const col = new Map(arrows.map((a) => [a.id, a.color || 'black']));
  const adj = new Map(arrows.map((a) => [a.id, new Set()]));
  let xCol = false;
  for (const ev of sim.eventLog || []) {
    if (ev.tick > maxTick || !DIRECT_COUP.has(ev.event)) continue;
    const ids = ev.arrows || [];
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        adj.get(ids[i])?.add(ids[j]);
        adj.get(ids[j])?.add(ids[i]);
        const c1 = col.get(ids[i]);
        const c2 = col.get(ids[j]);
        if ((c1 === 'red' && c2 === 'blue') || (c1 === 'blue' && c2 === 'red')) xCol = true;
      }
    }
  }
  for (const f of sim.frames || []) {
    if (f.tick > maxTick) break;
    const occ = new Map();
    for (const act of f.actions || []) {
      if (act.action !== 'MOVE') occ.set(`${act.from[0]},${act.from[1]}`, act.id);
    }
    for (const act of f.actions || []) {
      if (act.action !== 'TURN') continue;
      const nr = act.from[0] + (DR[act.dirBefore] ?? 0);
      const nc = act.from[1] + (DC[act.dirBefore] ?? 0);
      const bl = occ.get(`${nr},${nc}`);
      if (bl && bl !== act.id) {
        adj.get(act.id)?.add(bl);
        adj.get(bl)?.add(act.id);
        const c1 = col.get(act.id);
        const c2 = col.get(bl);
        if ((c1 === 'red' && c2 === 'blue') || (c1 === 'blue' && c2 === 'red')) xCol = true;
      }
    }
  }
  if (requireXCol && !xCol) return false;
  const vis = new Set([arrows[0].id]);
  const q = [arrows[0].id];
  while (q.length) {
    const u = q.shift();
    for (const v of adj.get(u) || []) {
      if (!vis.has(v)) {
        vis.add(v);
        q.push(v);
      }
    }
  }
  return vis.size === arrows.length;
}

function fastStrictDualAblation(level) {
  const edgeWalls = level.edgeWalls || [];
  let coloredCnt = 0;
  for (let i = 0; i < edgeWalls.length; i++) {
    const ew = edgeWalls[i];
    if (!isColoredEdgeWall(ew)) continue;
    coloredCnt++;
    const subRemove = { ...level, edgeWalls: edgeWalls.filter((_, idx) => idx !== i) };
    if (runSearch(subRemove, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) return false;
    const subSolid = {
      ...level,
      edgeWalls: edgeWalls.map((e, idx) => (idx === i ? [e[0], e[1], e[2]] : e)),
    };
    if (runSearch(subSolid, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) return false;
  }
  return coloredCnt > 0;
}

function getOccupiedBounds(level, sol) {
  const { rows, cols } = level;
  const sealed = isPerimeterSealed(level);
  let minR = rows;
  let maxR = -1;
  let minC = cols;
  let maxC = -1;
  const mark = (r, c) => {
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  };

  for (const [r, c] of level.walls || []) mark(r, c);
  for (const [r, c] of level.targets || []) mark(r, c);

  const mode = level.mode || 'standard';
  if (mode === 'standard') {
    for (const a of level.arrows || []) mark(a.r, a.c);
    for (const anchors of sol.blinkPlacements || []) {
      (level.scraps || []).forEach((s, i) => {
        const anc = anchors[i];
        if (!anc) return;
        for (const [dr, dc] of s.shape) mark(anc[0] + dr, anc[1] + dc);
      });
    }
  } else {
    for (const a of sol.placedArrows || []) mark(a.r, a.c);
    for (const s of level.scraps || []) {
      const anc = s.pinnedAt;
      if (!anc) continue;
      for (const [dr, dc] of s.shape) mark(anc[0] + dr, anc[1] + dc);
    }
  }

  for (const f of sol.frames || []) {
    for (const act of f.actions || []) {
      if (act.from) mark(act.from[0], act.from[1]);
      if (act.to && act.action === 'MOVE') mark(act.to[0], act.to[1]);
    }
  }

  for (const ew of level.edgeWalls || []) {
    const [er, ec, orient] = ew;
    const isPerim = isPerimeterEdgeWall(rows, cols, er, ec, orient);
    if (sealed && isPerim && !isColoredEdgeWall(ew)) continue;
    if (orient === 'H') {
      if (er < rows) mark(er, ec);
      if (er > 0) mark(er - 1, ec);
    } else {
      if (ec < cols) mark(er, ec);
      if (ec > 0) mark(er, ec - 1);
    }
  }

  return { minR, maxR, minC, maxC };
}

function cropSide(level, side) {
  const { rows, cols } = level;
  const sealed = isPerimeterSealed(level);
  const newRows = side === 'top' || side === 'bottom' ? rows - 1 : rows;
  const newCols = side === 'left' || side === 'right' ? cols - 1 : cols;
  if (newRows < 3 || newCols < 3) return null;
  const dr = side === 'top' ? -1 : 0;
  const dc = side === 'left' ? -1 : 0;

  const walls = (level.walls || []).map(([r, c]) => [r + dr, c + dc]);
  const targets = (level.targets || []).map(([r, c]) => [r + dr, c + dc]);

  const edgeWalls = [];
  if (sealed) {
    for (const pe of getPerimeterEdgeWalls(newRows, newCols)) edgeWalls.push(pe);
  }
  for (const ew of level.edgeWalls || []) {
    const [er, ec, orient] = ew;
    const isPerim = isPerimeterEdgeWall(rows, cols, er, ec, orient);
    if (sealed && isPerim && !isColoredEdgeWall(ew)) continue;
    const nr = er + dr;
    const nc = ec + dc;
    const shifted = ew.length === 4 ? [nr, nc, orient, ew[3]] : [nr, nc, orient];
    if (!isValidEdgeWall(newRows, newCols, shifted)) return null;
    edgeWalls.push(shifted);
  }

  const out = { ...level, rows: newRows, cols: newCols, walls, edgeWalls, targets };
  if ((level.mode || 'standard') === 'standard') {
    out.arrows = (level.arrows || []).map((a) => ({ ...a, r: a.r + dr, c: a.c + dc }));
    out.scraps = (level.scraps || []).map((s) => ({ ...s, shape: s.shape.map(([r, c]) => [r, c]) }));
  } else {
    out.trayArrows = (level.trayArrows || []).map((a) => ({ ...a }));
    out.scraps = (level.scraps || []).map((s) => ({
      ...s,
      shape: s.shape.map(([r, c]) => [r, c]),
      ...(s.pinnedAt ? { pinnedAt: [s.pinnedAt[0] + dr, s.pinnedAt[1] + dc] } : {}),
    }));
  }

  for (const s of out.scraps || []) {
    if (getLegalScrapAnchors(out, s).length === 0) return null;
  }
  return out;
}

function minimalBoardShrinkPass(
  initialLevel,
  initialAudit,
  initialFun,
  { bucket, isSwitcheroo, isDoubleBlink, keepSquare = false, minTrapDensity = 0.22, minTopK = 0 }
) {
  const origGrid = `${initialLevel.rows}×${initialLevel.cols}`;
  let cur = initialLevel;
  let curAudit = initialAudit;
  let curFun = initialFun;
  const origEventsKey = [...initialAudit.eventsHit].sort().join(',');
  const origMinTicks = initialAudit.minTicks;
  const origTrapDensity = initialFun.trapDensity ?? 0;
  const priorMin = isSwitcheroo ? 0.3 : 0.15;
  const isStdNonTutorial = !isSwitcheroo && !isDoubleBlink && bucket !== 'OW2-INTRO';

  let croppedAny = false;
  let keepReasons = [];

  const testCandidate = (candidate, label) => {
    if (!candidate) return { ok: false, reason: `crop ${label} invalid` };
    if (isDoubleBlink && candidate.rows === 3 && candidate.cols === 3) {
      return { ok: false, reason: `crop ${label} → 2B on 3×3 banned` };
    }
    const nextAudit = solveLevel(candidate);
    const nextEval = evaluateAudit(candidate, nextAudit);
    if (nextAudit.rawSolutions !== 1 || nextAudit.uniqueEffectiveSolutions !== 1) {
      return { ok: false, reason: `crop ${label} → raw=${nextAudit.rawSolutions}` };
    }
    if (!nextAudit.coloredEdgeWallAudit?.allStrictPassed) {
      return { ok: false, reason: `crop ${label} breaks dual-ablation` };
    }
    if (isDoubleBlink && (!nextAudit.requiresMultiBlink || nextAudit.bypassesMultiBlink)) {
      return { ok: false, reason: `crop ${label} breaks 1B:0` };
    }
    const nextEventsKey = [...nextAudit.eventsHit].sort().join(',');
    if (nextEventsKey !== origEventsKey || nextAudit.minTicks !== origMinTicks) {
      return { ok: false, reason: `crop ${label} alters events/ticks` };
    }
    const nextFun = evaluateFunMetric(candidate, { audit: nextAudit });
    if (!isDoubleBlink) {
      if (nextFun.trapDensity < minTrapDensity - 1e-9 || nextFun.trapDensity < origTrapDensity - 1e-9) {
        return {
          ok: false,
          reason: `crop ${label} drops NM/|S| ${(origTrapDensity * 100).toFixed(0)}%→${(nextFun.trapDensity * 100).toFixed(0)}%`,
        };
      }
      if (isStdNonTutorial && nextFun.isVisuallyForced) {
        return { ok: false, reason: `crop ${label} → forced` };
      }
      if (isStdNonTutorial && (nextFun.visualFitTrapCount ?? 0) < 2) {
        return { ok: false, reason: `crop ${label} drops VFTrap→${nextFun.visualFitTrapCount}` };
      }
      const priorVal = isSwitcheroo ? nextFun.solPriorActivePct : nextFun.solPriorPercentile;
      if ((priorVal ?? 0) < priorMin - 1e-9) {
        return { ok: false, reason: `crop ${label} drops prior ${(priorVal ?? 0).toFixed(2)}` };
      }
      if (minTopK > 0 && (nextFun.naiveTopKFailClean ?? 0) < minTopK - 1e-9) {
        return { ok: false, reason: `crop ${label} drops topK ${(nextFun.naiveTopKFailClean ?? 0).toFixed(2)}` };
      }
    } else {
      if (!nextFun.b2HasCausalPayoff || nextFun.isFrontLoadedMopUp || (nextFun.b1Entropy ?? 1) > 0.4) {
        return { ok: false, reason: `crop ${label} degrades 2B structure` };
      }
      if (initialFun.crossBlinkWallReuse && !nextFun.crossBlinkWallReuse) {
        return { ok: false, reason: `crop ${label} loses crossBlinkWallReuse` };
      }
      if (nextFun.trapDensity < origTrapDensity - 1e-9) {
        return {
          ok: false,
          reason: `crop ${label} drops NM/|S| ${(origTrapDensity * 100).toFixed(0)}%→${(nextFun.trapDensity * 100).toFixed(0)}%`,
        };
      }
    }
    if (!nextFun.hygienePass || nextEval.status !== 'PASS') {
      return { ok: false, reason: `crop ${label} flags ${[...nextFun.hygieneFlags, ...nextEval.warnings].join('/')}` };
    }
    const optAbl = ablateOptics(candidate);
    if (optAbl.hasGels && optAbl.opaqueWins !== 0) {
      return { ok: false, reason: `crop ${label} breaks optics ablation` };
    }
    return { ok: true, candidate, nextAudit, nextFun };
  };

  while (true) {
    const sol = curAudit.intendedSolutions[0] || curAudit.effectiveSolutions[0];
    const bounds = getOccupiedBounds(cur, sol);
    const hasTop = bounds.minR > 0;
    const hasBottom = bounds.maxR < cur.rows - 1;
    const hasLeft = bounds.minC > 0;
    const hasRight = bounds.maxC < cur.cols - 1;

    const { symmetries } = verifyGeometricSymmetry(cur);
    const symLR = symmetries.includes('LR');
    const symTB = symmetries.includes('TB');
    const symRot = symmetries.includes('ROT180') || symmetries.includes('ROT90');

    const candidateMoves = [];
    if (keepSquare) {
      const rOpts = [];
      const cOpts = [];
      if (hasTop) rOpts.push({ side: 'top', label: 'row 0' });
      if (hasBottom) rOpts.push({ side: 'bottom', label: `row ${cur.rows - 1}` });
      if (hasLeft) cOpts.push({ side: 'left', label: 'col 0' });
      if (hasRight) cOpts.push({ side: 'right', label: `col ${cur.cols - 1}` });
      if (rOpts.length && cOpts.length) {
        for (const rObj of rOpts) {
          for (const cObj of cOpts) {
            const s1 = cropSide(cur, rObj.side);
            const s2 = s1 ? cropSide(s1, cObj.side) : null;
            candidateMoves.push({ cand: s2, label: `${rObj.label}+${cObj.label}` });
          }
        }
      }
    } else if (symRot) {
      if (hasTop && hasBottom) {
        const s1 = cropSide(cur, 'top');
        const s2 = s1 ? cropSide(s1, 'bottom') : null;
        candidateMoves.push({ cand: s2, label: `row 0+row ${cur.rows - 1}` });
      }
      if (hasLeft && hasRight) {
        const s1 = cropSide(cur, 'left');
        const s2 = s1 ? cropSide(s1, 'right') : null;
        candidateMoves.push({ cand: s2, label: `col 0+col ${cur.cols - 1}` });
      }
    } else {
      if (symTB) {
        if (hasTop && hasBottom) {
          const s1 = cropSide(cur, 'top');
          const s2 = s1 ? cropSide(s1, 'bottom') : null;
          candidateMoves.push({ cand: s2, label: `row 0+row ${cur.rows - 1}` });
        }
      } else {
        if (hasTop) candidateMoves.push({ cand: cropSide(cur, 'top'), label: 'row 0' });
        if (hasBottom) candidateMoves.push({ cand: cropSide(cur, 'bottom'), label: `row ${cur.rows - 1}` });
      }
      if (symLR) {
        if (hasLeft && hasRight) {
          const s1 = cropSide(cur, 'left');
          const s2 = s1 ? cropSide(s1, 'right') : null;
          candidateMoves.push({ cand: s2, label: `col 0+col ${cur.cols - 1}` });
        }
      } else {
        if (hasLeft) candidateMoves.push({ cand: cropSide(cur, 'left'), label: 'col 0' });
        if (hasRight) candidateMoves.push({ cand: cropSide(cur, 'right'), label: `col ${cur.cols - 1}` });
      }
    }

    if (candidateMoves.length === 0) {
      keepReasons = [];
      break;
    }

    let adopted = false;
    keepReasons = [];
    for (const { cand, label } of candidateMoves) {
      const res = testCandidate(cand, label);
      if (res.ok) {
        cur = res.candidate;
        curAudit = res.nextAudit;
        curFun = res.nextFun;
        croppedAny = true;
        adopted = true;
        break;
      } else {
        keepReasons.push(res.reason);
      }
    }
    if (!adopted) break;
  }

  const finalGrid = `${cur.rows}×${cur.cols}`;
  let shrinkNote;
  if (croppedAny && keepReasons.length === 0) shrinkNote = `cropped ${origGrid}→${finalGrid}`;
  else if (croppedAny) shrinkNote = `cropped ${origGrid}→${finalGrid} (${keepReasons[0]})`;
  else if (keepReasons.length === 0) shrinkNote = `${finalGrid} tight`;
  else shrinkNote = `${finalGrid} (${keepReasons[0]})`;

  return {
    level: cur,
    audit: curAudit,
    evalAudit: evaluateAudit(cur, curAudit),
    fun: curFun,
    shrinkNote,
  };
}

function chooseRole(bucket) {
  return bucket === 'OW2-INTRO' ? 'lesson' : 'exam';
}

function pickRequiredEvents(bucket, eventsHit) {
  const req = ['COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'];
  if (bucket === 'OW2-BOX' && eventsHit.includes('PERIMETER_WALL_BOUNCE')) req.push('PERIMETER_WALL_BOUNCE');
  if (bucket === 'OW2-2B' && eventsHit.includes('MULTI_BLINK_REQUIRED')) req.push('MULTI_BLINK_REQUIRED');
  const priority = [
    'CLASH_HEAD_ON',
    'CLASH_PARALLEL',
    'CLASH_CONVERGE',
    'SINGLE_GEL_BRAKE_BLACK',
    'OPAQUE_POCKET_WAKE',
    'SHARED_GEL_STATUE',
    'STATUE_BOUNCE',
  ];
  for (const ev of priority) {
    if (eventsHit.includes(ev) && !req.includes(ev)) {
      req.push(ev);
      if (bucket === 'OW2-INTRO' && req.length >= 3) break;
      if (req.length >= 4) break;
    }
  }
  return req;
}

/**
 * Surgical Dual-Ablation Repair (for open 2CW OW2-CLASH / OW2-SW):
 * When a candidate already has rawSolutions===1 and sol===0 on all colored walls,
 * but removing one colored wall leaves >=1 cheese win(s), place 1 cell wall on a
 * cell traversed by the rm-cheese solution that is NEVER touched by the winning run.
 */
function tryRepairDualAblationWithWall(level) {
  if (isPerimeterSealed(level)) return null;
  const edgeWalls = level.edgeWalls || [];
  const coloredIdxs = [];
  for (let i = 0; i < edgeWalls.length; i++) {
    if (isColoredEdgeWall(edgeWalls[i])) coloredIdxs.push(i);
  }
  if (coloredIdxs.length === 0) return null;

  // Verify sol===0 first (solidify failure can't be fixed by adding a wall)
  const failedRm = [];
  for (const idx of coloredIdxs) {
    const subSolid = {
      ...level,
      edgeWalls: edgeWalls.map((e, i) => (i === idx ? [e[0], e[1], e[2]] : e)),
    };
    if (runSearch(subSolid, { stopOnFirst: true, includeEventLog: false }).rawSolutions !== 0) return null;

    const subRm = { ...level, edgeWalls: edgeWalls.filter((_, i) => i !== idx) };
    const rmRes = runSearch(subRm, { stopOnFirst: false, earlyAbortMaxRaw: 4, includeEventLog: false, maxStates: 20000 });
    if (rmRes.aborted || rmRes.earlyDiverged) return null;
    if (rmRes.rawSolutions > 0) failedRm.push({ idx, rmRes });
  }
  if (failedRm.length === 0) return level;

  const baseAudit = solveLevel(level);
  const prim = baseAudit.effectiveSolutions[0];
  if (!prim) return null;

  const forbidden = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  for (const [r, c] of level.targets || []) forbidden.add(`${r},${c}`);
  if ((level.mode || 'standard') === 'standard') {
    for (const a of level.arrows || []) forbidden.add(`${a.r},${a.c}`);
  } else {
    for (const a of prim.placedArrows || []) forbidden.add(`${a.r},${a.c}`);
  }
  for (const f of prim.frames || []) {
    for (const act of f.actions || []) {
      if (act.from) forbidden.add(`${act.from[0]},${act.from[1]}`);
      if (act.to && act.action === 'MOVE') forbidden.add(`${act.to[0]},${act.to[1]}`);
    }
  }

  // Collect candidate blocker cells from first failing rm cheese run
  const cheeseCells = new Set();
  const { rmRes } = failedRm[0];
  const subRmLevel = { ...level, edgeWalls: edgeWalls.filter((_, i) => i !== failedRm[0].idx) };
  for (const ex of rmRes.effectiveSolutions.slice(0, 3)) {
    const sim =
      (level.mode || 'standard') === 'switcheroo'
        ? simulateBlink(subRmLevel, ex.placedArrows, null, { recordFrames: true })
        : simulateBlink(subRmLevel, level.arrows, ex.blinkPlacements[0], { recordFrames: true });
    for (const f of sim.frames || []) {
      for (const act of f.actions || []) {
        if (act.from && !forbidden.has(`${act.from[0]},${act.from[1]}`)) cheeseCells.add(`${act.from[0]},${act.from[1]}`);
        if (act.to && act.action === 'MOVE' && !forbidden.has(`${act.to[0]},${act.to[1]}`)) {
          cheeseCells.add(`${act.to[0]},${act.to[1]}`);
        }
      }
    }
  }

  let tried = 0;
  for (const k of cheeseCells) {
    if (tried++ >= 6) break;
    const [wr, wc] = k.split(',').map(Number);
    const patched = { ...level, walls: [...(level.walls || []), [wr, wc]] };
    const f = runSearch(patched, { earlyAbortMaxRaw: 1, includeEventLog: false, maxStates: 25000 });
    if (f.aborted || f.earlyDiverged || f.rawSolutions !== 1 || f.uniqueEffectiveSolutions !== 1) continue;
    if (fastStrictDualAblation(patched)) return patched;
  }
  return null;
}

/**
 * Surgical Switcheroo Pinned-Gel Polisher (for 2CW OW2-SW / OW2-BOX-SW):
 * When a 2CW Switcheroo already passes raw=1, dual-ablation, optics-ablation, and ef=false,
 * but misses NM/|S| >= 0.25 or actPrior >= 0.30, mutate 1 pinned gel across TINY_SHAPES/anchors
 * while keeping the winning solution valid to lift decoy density & active prior over threshold.
 */
function tryPolishSwitcherooGels(level, bucket, origAudit, minTrapDensity) {
  const sol = origAudit.effectiveSolutions[0];
  if (!sol || !sol.placedArrows) return null;
  const { rows, cols, scraps } = level;
  if (!scraps || scraps.length !== 2) return null;
  const cws = (level.edgeWalls || []).filter(isColoredEdgeWall);
  const pool = COMPACT_SHAPES.filter(([, sh]) => sh.every(([r, c]) => r < rows && c < cols));

  let budget = 0;
  for (let slot = 0; slot < 2 && budget < 180; slot++) {
    const kind = scraps[slot].kind;
    for (const [name, sh] of pool) {
      if (budget >= 180) break;
      const candScrap = { id: `${kind === 'red' ? 'R1' : kind === 'blue' ? 'B1' : 'O1'}_${name}`, kind, shape: sh.map(([r, c]) => [r, c]) };
      const ancs = getLegalScrapAnchors({ rows, cols }, candScrap);
      for (const anc of ancs) {
        if (budget >= 180) break;
        const mutScraps = scraps.map((s, i) => (i === slot ? { ...candScrap, pinnedAt: anc } : s));
        const mut = { ...level, scraps: mutScraps };
        const sim = simulateBlink(mut, sol.placedArrows, null, { recordFrames: false, recordEventLog: true, skipEventsArray: true });
        if (sim.status !== 'SETTLED' || !sim.won || sim.ticks < 1 || sim.ticks > 8) continue;
        if (sim.eventMask & EV_EARLY_FREEZE_STATUE) continue;
        if (!(sim.eventMask & EV_COLOR_WALL_PASS) || !(sim.eventMask & EV_COLOR_WALL_BOUNCE)) continue;
        if (bucket === 'OW2-BOX') {
          if (!(sim.eventMask & EV_PERIMETER_WALL_BOUNCE)) continue;
          if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL | EV_SINGLE_GEL_BRAKE_BLACK))) continue;
        }
        if (!checkAllColoredWallsDualHit([sim.eventLog], cws)) continue;
        budget++;

        const fast = runSearch(mut, { earlyAbortMaxRaw: 1, includeEventLog: false, maxStates: 25000 });
        if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
        if (!fastStrictDualAblation(mut)) continue;
        const mAudit = solveLevel(mut);
        if (!mAudit.coloredEdgeWallAudit?.allStrictPassed || mAudit.redundantPieces.length > 0 || mAudit.hasDeadDumpOverlap) continue;
        if (ablateOptics(mut).opaqueWins !== 0) continue;
        mut.requiredEvents = pickRequiredEvents(bucket, mAudit.eventsHit);
        const mEval = evaluateAudit(mut, mAudit);
        if (mEval.status !== 'PASS') continue;
        const mFun = evaluateFunMetric(mut, { audit: mAudit });
        if (
          mFun.hygienePass &&
          !mFun.hasEarlyFreezeStatue &&
          mFun.trapDensity >= minTrapDensity &&
          (mFun.solPriorActivePct ?? 0) >= 0.3 &&
          (mFun.naiveTopKFailClean ?? 0) >= 0.6 &&
          (mFun.localLoopRate ?? 0) < 0.15
        ) {
          return { level: mut, audit: mAudit, fun: mFun };
        }
      }
    }
  }
  return null;
}

/**
 * Surgical Standard-1B Gel Shape Polisher (for 2CW OW2-CLASH):
 * When a 2CW OW2-CLASH already passes raw=1, strict dual-ablation, optics-ablation,
 * CLASH_HEAD_ON/PARALLEL, and ef=false, mutate 1 gel shape across COMPACT_SHAPES
 * (testing all legal anchors for the mutated shape) to lift prior >= 0.15, NM/|S| >= 0.22,
 * VFTrap >= 2, and localLoopRate < 0.15 without ever relaxing any gate.
 */
function tryPolishStandardGels(level, bucket, origAudit, minTrapDensity) {
  const sol = origAudit.effectiveSolutions[0];
  if (!sol || !sol.blinkPlacements?.[0]) return null;
  const { rows, cols, scraps } = level;
  if (!scraps || scraps.length !== 2) return null;
  const cws = (level.edgeWalls || []).filter(isColoredEdgeWall);
  const pool = COMPACT_SHAPES.filter(([, sh]) => sh.every(([r, c]) => r < rows && c < cols));

  let budget = 0;
  for (let slot = 0; slot < 2 && budget < 140; slot++) {
    const kind = scraps[slot].kind;
    const otherAnc = sol.blinkPlacements[0][1 - slot];
    for (const [name, sh] of pool) {
      if (budget >= 140) break;
      const candScrap = { id: `${kind === 'red' ? 'R1' : 'B1'}_${name}`, kind, shape: sh.map(([r, c]) => [r, c]) };
      const ancs = getLegalScrapAnchors({ rows, cols }, candScrap);
      const mutScraps = scraps.map((s, i) => (i === slot ? candScrap : s));
      const mut = { ...level, scraps: mutScraps };
      let hasValidSim = false;
      for (const anc of ancs) {
        const bp = slot === 0 ? [anc, otherAnc] : [otherAnc, anc];
        const sim = simulateBlink(mut, mut.arrows, bp, { recordFrames: false, recordEventLog: true, skipEventsArray: true });
        if (sim.status !== 'SETTLED' || !sim.won || sim.ticks < 1 || sim.ticks > 8) continue;
        if (sim.eventMask & EV_EARLY_FREEZE_STATUE) continue;
        if (!(sim.eventMask & EV_COLOR_WALL_PASS) || !(sim.eventMask & EV_COLOR_WALL_BOUNCE)) continue;
        if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL))) continue;
        if (!checkAllColoredWallsDualHit([sim.eventLog], cws)) continue;
        hasValidSim = true;
        break;
      }
      if (!hasValidSim) continue;
      budget++;

      const fast = runSearch(mut, { earlyAbortMaxRaw: 1, includeEventLog: false, maxStates: 25000 });
      if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) continue;
      if (!fastStrictDualAblation(mut)) continue;
      const mAudit = solveLevel(mut);
      if (!mAudit.coloredEdgeWallAudit?.allStrictPassed || mAudit.redundantPieces.length > 0 || mAudit.hasDeadDumpOverlap) continue;
      if (ablateOptics(mut).opaqueWins !== 0) continue;
      mut.requiredEvents = pickRequiredEvents(bucket, mAudit.eventsHit);
      const mEval = evaluateAudit(mut, mAudit);
      if (mEval.status !== 'PASS') continue;
      const mFun = evaluateFunMetric(mut, { audit: mAudit });
      if (
        mFun.hygienePass &&
        (mFun.localLoopRate ?? 0) < 0.15 &&
        !mFun.hasEarlyFreezeStatue &&
        !mFun.hasDecoupledArrow &&
        !mFun.isVisuallyForced &&
        mFun.hasCrossColorCoupling &&
        mFun.trapDensity >= minTrapDensity &&
        (mFun.visualFitTrapCount ?? 0) >= 2 &&
        (mFun.solPriorPercentile ?? 0) >= 0.15
      ) {
        return { level: mut, audit: mAudit, fun: mFun };
      }
    }
  }
  return null;
}

function evaluateAndShrinkCandidate(rawLevel, bucket, stats, opts = {}) {
  const isSwitcheroo = (rawLevel.mode || 'standard') === 'switcheroo';
  const isDoubleBlink = (rawLevel.blinks || 1) === 2;
  const requireBothColors = opts.requireBothColors ?? false;
  const requireClashForSw1CW = opts.requireClashForSw1CW ?? false;
  stats.simHit++;

  if (isDoubleBlink && rawLevel.rows === 3 && rawLevel.cols === 3) return null;

  if (isDoubleBlink) {
    const b1Check = runSearch({ ...rawLevel, blinks: 1 }, { stopOnFirst: true, includeEventLog: false });
    if (b1Check.rawSolutions > 0) {
      stats.fail1B++;
      return null;
    }
  }

  const fast = runSearch(rawLevel, {
    stopOnFirst: false,
    earlyAbortMaxRaw: 1,
    includeEventLog: false,
    maxStates: isDoubleBlink ? 60000 : 40000,
  });
  if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) {
    stats.failUniq++;
    return null;
  }
  if (!isDoubleBlink && (fast.totalPlacements < 12 || fast.totalPlacements > 25000)) {
    stats.failSpace++;
    return null;
  }

  let curLevel = { ...rawLevel };
  if (!fastStrictDualAblation(curLevel)) {
    const repaired = !isDoubleBlink && requireBothColors ? tryRepairDualAblationWithWall(curLevel) : null;
    if (!repaired) {
      stats.failDualAbl++;
      return null;
    }
    curLevel = repaired;
  }
  if ((curLevel.walls || []).length > 0) {
    const preAudit = solveLevel(curLevel);
    const cw = ablateCellWalls(curLevel, preAudit);
    if (cw.redundantCellWalls.length > 0) {
      const drop = new Set(cw.redundantCellWalls.map(([r, c]) => `${r},${c}`));
      curLevel = {
        ...curLevel,
        walls: curLevel.walls.filter(([r, c]) => !drop.has(`${r},${c}`)),
      };
    }
  }
  for (let pass = 0; pass < 4; pass++) {
    const preAudit = solveLevel(curLevel);
    const redSolid = (preAudit.redundantInternalEdgeWalls || []).filter((ew) => !isColoredEdgeWall(ew));
    if (redSolid.length === 0) break;
    const dropKey = edgeWallKey(redSolid[0][0], redSolid[0][1], redSolid[0][2]);
    curLevel = {
      ...curLevel,
      edgeWalls: (curLevel.edgeWalls || []).filter((ew) => edgeWallKey(ew[0], ew[1], ew[2]) !== dropKey),
    };
  }

  if (hasColorLockedTargetDoor(curLevel)) {
    stats.failTargetDoor++;
    return null;
  }

  const tempAudit = solveLevel(curLevel);
  if (tempAudit.aborted || tempAudit.rawSolutions !== 1 || tempAudit.uniqueEffectiveSolutions !== 1) {
    stats.failUniq++;
    return null;
  }
  if (!tempAudit.coloredEdgeWallAudit?.allStrictPassed) {
    stats.failDualAbl++;
    return null;
  }
  if (tempAudit.redundantPieces.length > 0 || tempAudit.redundantInternalEdgeWalls.length > 0 || tempAudit.hasDeadDumpOverlap) {
    stats.failRedundant++;
    return null;
  }
  if (isDoubleBlink && (!tempAudit.requiresMultiBlink || tempAudit.bypassesMultiBlink)) {
    stats.fail1B++;
    return null;
  }

  const evSet = new Set(tempAudit.eventsHit);
  if (!evSet.has('COLOR_WALL_PASS') || !evSet.has('COLOR_WALL_BOUNCE')) return null;

  if (tempAudit.minTicks < 1 || tempAudit.maxTicks > 8) {
    stats.failTicks++;
    return null;
  }

  if (evSet.has('EARLY_FREEZE_STATUE')) {
    stats.failEF++;
    return null;
  }

  if (bucket === 'OW2-INTRO') {
    if (!evSet.has('STATUE_BOUNCE') && !evSet.has('CLASH_HEAD_ON') && !evSet.has('CLASH_PARALLEL')) return null;
  }
  if (bucket === 'OW2-CLASH') {
    if (!evSet.has('CLASH_HEAD_ON') && !evSet.has('CLASH_PARALLEL')) {
      stats.failEvent++;
      return null;
    }
  }
  if (bucket === 'OW2-BOX') {
    if (!evSet.has('PERIMETER_WALL_BOUNCE')) {
      stats.failEvent++;
      return null;
    }
    if (!evSet.has('CLASH_HEAD_ON') && !evSet.has('CLASH_PARALLEL') && !evSet.has('SINGLE_GEL_BRAKE_BLACK')) {
      stats.failEvent++;
      return null;
    }
  }
  if (requireClashForSw1CW) {
    if (!evSet.has('CLASH_HEAD_ON') && !evSet.has('CLASH_PARALLEL')) {
      stats.failEvent++;
      return null;
    }
  }

  const optAbl = ablateOptics(curLevel);
  if (optAbl.hasGels && optAbl.opaqueWins !== 0) {
    stats.failOpticsAbl++;
    return null;
  }

  curLevel.role = chooseRole(bucket);
  curLevel.requiredEvents = pickRequiredEvents(bucket, tempAudit.eventsHit);

  let audit = solveLevel(curLevel);
  const evalAudit = evaluateAudit(curLevel, audit);
  if (evalAudit.status !== 'PASS') {
    stats.failEval++;
    return null;
  }

  let fun = evaluateFunMetric(curLevel, { audit });
  const minTrapDensity =
    bucket === 'OW2-2B' ? 0 : isSwitcheroo || bucket === 'OW2-BOX' ? 0.25 : 0.22;

  const trackNearMiss = (reason) => {
    if (!stats.bestNear || fun.trapDensity > stats.bestNear.trapDensity) {
      stats.bestNear = {
        grid: `${curLevel.rows}×${curLevel.cols}`,
        mode: curLevel.mode,
        S: audit.totalPlacements,
        nm: audit.nearMissCount,
        trapDensity: Number(fun.trapDensity.toFixed(3)),
        prior: Number(((isSwitcheroo ? fun.solPriorActivePct : fun.solPriorPercentile) ?? 0).toFixed(3)),
        vf: fun.visualFitTrapCount,
        topK: fun.naiveTopKFailClean !== null && fun.naiveTopKFailClean !== undefined ? Number(fun.naiveTopKFailClean.toFixed(2)) : null,
        ticks: audit.minTicks,
        events: audit.eventsHit.filter((e) => !['WALL_BOUNCE', 'EDGE_WALL_BOUNCE'].includes(e)),
        reason,
      };
    }
  };

  if (requireBothColors && !fun.hasBothWallColors) {
    stats.failBothCol++;
    return null;
  }
  if (fun.hasEarlyFreezeStatue) {
    stats.failEF++;
    return null;
  }

  if (bucket === 'OW2-CLASH' && !isSwitcheroo && !isDoubleBlink) {
    const stdPasses =
      fun.hygienePass &&
      (fun.localLoopRate ?? 0) < 0.15 &&
      !fun.hasDecoupledArrow &&
      !fun.isVisuallyForced &&
      fun.hasCrossColorCoupling &&
      fun.trapDensity >= minTrapDensity &&
      (fun.visualFitTrapCount ?? 0) >= 2 &&
      (fun.solPriorPercentile ?? 0) >= 0.15;
    if (!stdPasses) {
      const polished = tryPolishStandardGels(curLevel, bucket, audit, minTrapDensity);
      if (polished) {
        curLevel = polished.level;
        audit = polished.audit;
        fun = polished.fun;
      }
    }
  }

  if (!fun.hygienePass || (fun.localLoopRate ?? 0) >= 0.15) {
    stats.failFun++;
    trackNearMiss(`hygiene=${fun.hygienePass},loop=${(fun.localLoopRate ?? 0).toFixed(2)},flags=${(fun.hygieneFlags || []).join(',')}`);
    return null;
  }

  if (isDoubleBlink) {
    if (fun.isFrontLoadedMopUp || !fun.b2HasCausalPayoff || (fun.b1Entropy ?? 1) > 0.4) {
      stats.fail2B++;
      return null;
    }
  } else if (isSwitcheroo) {
    const swPasses =
      fun.trapDensity >= minTrapDensity &&
      (fun.solPriorActivePct ?? 0) >= 0.3 &&
      (fun.naiveTopKFailClean ?? 0) >= 0.6;
    if (!swPasses && requireBothColors) {
      const polished = tryPolishSwitcherooGels(curLevel, bucket, audit, minTrapDensity);
      if (polished) {
        curLevel = polished.level;
        audit = polished.audit;
        fun = polished.fun;
      }
    }
    if (fun.trapDensity < minTrapDensity) {
      stats.failNM++;
      trackNearMiss(`NM/|S|=${(fun.trapDensity * 100).toFixed(0)}%<${(minTrapDensity * 100).toFixed(0)}%`);
      return null;
    }
    if ((fun.solPriorActivePct ?? 0) < 0.3) {
      stats.failPrior++;
      trackNearMiss(`actPrior=${(fun.solPriorActivePct ?? 0).toFixed(2)}<0.30`);
      return null;
    }
    if ((fun.naiveTopKFailClean ?? 0) < 0.6) {
      stats.failTopK++;
      trackNearMiss(`topK=${(fun.naiveTopKFailClean ?? 0).toFixed(2)}<0.60`);
      return null;
    }
  } else {
    if (fun.hasDecoupledArrow) {
      stats.failFun++;
      trackNearMiss('hasDecoupledArrow');
      return null;
    }
    if (bucket !== 'OW2-INTRO') {
      if (fun.isVisuallyForced) {
        stats.failVF++;
        trackNearMiss('visually forced');
        return null;
      }
      if (fun.trapDensity < minTrapDensity) {
        stats.failNM++;
        trackNearMiss(`NM/|S|=${(fun.trapDensity * 100).toFixed(0)}%<${(minTrapDensity * 100).toFixed(0)}%`);
        return null;
      }
      if ((fun.visualFitTrapCount ?? 0) < 2) {
        stats.failVF++;
        trackNearMiss(`VFTrap=${fun.visualFitTrapCount}<2`);
        return null;
      }
      if ((fun.solPriorPercentile ?? 0) < 0.15) {
        stats.failPrior++;
        trackNearMiss(`prior=${(fun.solPriorPercentile ?? 0).toFixed(2)}<0.15`);
        return null;
      }
      if (bucket === 'OW2-CLASH' && !fun.hasCrossColorCoupling) {
        stats.failFun++;
        trackNearMiss('no cross-color coupling');
        return null;
      }
    } else {
      if (fun.trapDensity < 0.22 || (fun.solPriorPercentile ?? 0) < 0.15 || (fun.visualFitTrapCount ?? 0) < 2) {
        stats.failPrior++;
        trackNearMiss('intro prior/density');
        return null;
      }
    }
  }

  const shrunk = minimalBoardShrinkPass(curLevel, audit, fun, {
    bucket,
    isSwitcheroo,
    isDoubleBlink,
    keepSquare: bucket === 'OW2-BOX',
    minTrapDensity,
    minTopK: isSwitcheroo ? 0.6 : 0,
  });
  if (shrunk.evalAudit.status !== 'PASS' || !shrunk.fun.hygienePass) return null;
  if (isDoubleBlink && shrunk.level.rows === 3 && shrunk.level.cols === 3) return null;

  return shrunk;
}

function pickInwardDir(rng, r, c, rows, cols, sealed) {
  if (sealed) return pick(rng, DIRS);
  const ok = [];
  if (r > 0) ok.push('U');
  if (r < rows - 1) ok.push('D');
  if (c > 0) ok.push('L');
  if (c < cols - 1) ok.push('R');
  return ok.length ? pick(rng, ok) : pick(rng, DIRS);
}

function laneCellsForEdge(rows, cols, ew) {
  const [er, ec, orient] = ew;
  const out = [];
  if (orient === 'V') {
    for (let c = 0; c < ec; c++) out.push({ r: er, c, dirToward: 'R' });
    for (let c = ec; c < cols; c++) out.push({ r: er, c, dirToward: 'L' });
  } else {
    for (let r = 0; r < er; r++) out.push({ r, c: ec, dirToward: 'D' });
    for (let r = er; r < rows; r++) out.push({ r, c: ec, dirToward: 'U' });
  }
  return out;
}

/**
 * Bucket 1 (OW2-INTRO): Clean 1CW tutorial with ef=false (2A or 3A, 1G+1O or 2G, CLASH_HEAD_ON/PARALLEL or unmoved STATUE_BOUNCE).
 */
function sampleIntroV2(rng) {
  const [rows, cols] = pick(rng, [[3, 4], [4, 3], [4, 4]]);
  const e0 = pick(rng, allInternalEdges(rows, cols));
  const col0 = rng() < 0.5 ? 'red' : 'blue';
  const opp0 = col0 === 'red' ? 'blue' : 'red';
  const ew0 = [e0[0], e0[1], e0[2], col0];

  const nw = pick(rng, [1, 2]);
  const walls = pickUniqueCells(rng, rows, cols, nw) || [];
  const ws = new Set(walls.map(([r, c]) => `${r},${c}`));
  const lane0 = laneCellsForEdge(rows, cols, ew0).filter(({ r, c }) => !ws.has(`${r},${c}`));
  if (lane0.length < 1) return [];

  const numArrows = pick(rng, [2, 3, 3]);
  const used = new Set(ws);
  const arrows = [];
  const colors =
    numArrows === 2
      ? [col0, rng() < 0.75 ? opp0 : 'black']
      : pick(rng, [
          ['red', 'blue', 'black'],
          [col0, opp0, col0],
          [col0, opp0, opp0],
        ]);

  for (let i = 0; i < numArrows; i++) {
    const la = lane0.filter((x) => !used.has(`${x.r},${x.c}`));
    let r, c, dir;
    if (i < 2 && la.length > 0 && rng() < 0.75) {
      const p = pick(rng, la);
      r = p.r;
      c = p.c;
      dir = rng() < 0.8 ? p.dirToward : pickInwardDir(rng, r, c, rows, cols, false);
    } else {
      const cell = pickUniqueCells(rng, rows, cols, 1, used);
      if (!cell) return [];
      [r, c] = cell[0];
      dir = pickInwardDir(rng, r, c, rows, cols, false);
    }
    used.add(`${r},${c}`);
    arrows.push({
      id: String.fromCharCode(65 + i),
      r,
      c,
      dir,
      turn: i === 0 ? 'CW' : i === 1 ? 'CCW' : pick(rng, TURNS),
      color: colors[i],
    });
  }

  const scraps =
    rng() < 0.4
      ? [makeScrapFromPool(rng, 'G1', col0, rows, cols, TINY_SHAPES), makeScrapFromPool(rng, 'O1', 'opaque', rows, cols, TINY_SHAPES)]
      : [makeScrapFromPool(rng, 'R1', 'red', rows, cols, COMPACT_SHAPES), makeScrapFromPool(rng, 'B1', 'blue', rows, cols, COMPACT_SHAPES)];
  if (!scraps[0] || !scraps[1]) return [];

  const proto = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'lesson',
    mode: 'standard',
    rows,
    cols,
    blinks: 1,
    walls,
    edgeWalls: [ew0],
    targets: [],
    arrows,
    scraps,
    requiredEvents: [],
  };
  const l0 = getLegalScrapAnchors(proto, scraps[0]);
  const l1 = getLegalScrapAnchors(proto, scraps[1]);
  if (l0.length * l1.length < 16 || l0.length * l1.length > 220) return [];
  const comp = compileLevel(proto);
  const hits = [];
  const seenT = new Set();

  for (let i0 = 0; i0 < l0.length && hits.length < 2; i0++) {
    for (let i1 = 0; i1 < l1.length && hits.length < 2; i1++) {
      const s = simulateBlink(proto, arrows, [l0[i0], l1[i1]], {
        compiled: comp,
        recordFrames: false,
        recordEventLog: false,
        skipEventsArray: true,
      });
      if (s.status !== 'SETTLED' || s.ticks < 2 || s.ticks > 7) continue;
      if (s.eventMask & EV_EARLY_FREEZE_STATUE) continue;
      if (!(s.eventMask & EV_COLOR_WALL_PASS) || !(s.eventMask & EV_COLOR_WALL_BOUNCE)) continue;
      if (!(s.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL | EV_STATUE_BOUNCE))) continue;
      const s2 = simulateBlink(proto, arrows, [l0[i0], l1[i1]], {
        compiled: comp,
        recordFrames: true,
        recordEventLog: true,
        skipEventsArray: true,
      });
      if (!isCoupledWithChainBlock(arrows, s2, 8, false)) continue;
      const finals = s2.finalArrows;
      const tOpts = [finals.map((a) => [a.r, a.c])];
      if (arrows.length === 3) {
        tOpts.push([
          [finals[0].r, finals[0].c],
          [finals[1].r, finals[1].c],
        ]);
      }
      for (const targets of tOpts) {
        const tk = targets.map(([r, c]) => `${r},${c}`).sort().join('|');
        if (seenT.has(tk)) continue;
        seenT.add(tk);
        hits.push({ ...proto, targets });
      }
    }
  }
  return hits;
}

/**
 * Exhaustive fast Stage-2 gel sweep over SWEEP_SHAPES_16 pairs on a Stage-1 connected 2CW choreography.
 */
function sweepGelsOnChoreography(protoBase, cws, bucket, maxHits = 3) {
  const { rows, cols, arrows } = protoBase;
  const shapesFit = SWEEP_SHAPES_16.filter(([, sh]) => sh.every(([r, c]) => r < rows && c < cols));
  const ancCache = shapesFit.map(([name, sh]) => {
    const ancs = getLegalScrapAnchors({ rows, cols }, { shape: sh });
    const masks = ancs.map((anc) => anchorMask(cols, sh, anc));
    return { name, sh, ancs, masks };
  });

  const ea0 = edgeAdjMask(rows, cols, cws[0]);
  const ea1 = edgeAdjMask(rows, cols, cws[1]);
  let rStart = 0;
  let bStart = 0;
  let kStart = 0;
  for (const a of arrows) {
    const bit = 1 << (a.r * cols + a.c);
    if (a.color === 'red') rStart |= bit;
    else if (a.color === 'blue') bStart |= bit;
    else kStart |= bit;
  }

  const hits = [];
  const seenKey = new Set();

  for (let sr = 0; sr < ancCache.length && hits.length < maxHits; sr++) {
    const R = ancCache[sr];
    // Pre-filter Red anchors that touch at least the red wall (or both if no black arrow) and wake >=1 red start
    const validR = [];
    for (let i = 0; i < R.ancs.length; i++) {
      const m = R.masks[i];
      if ((m & ea0) === 0 && (m & ea1) === 0) continue;
      if (!kStart && ((m & ea0) === 0 || (m & ea1) === 0)) continue;
      if (rStart && (m & rStart) === 0) continue;
      validR.push(i);
    }
    if (validR.length === 0) continue;

    for (let sb = 0; sb < ancCache.length && hits.length < maxHits; sb++) {
      const B = ancCache[sb];
      if (R.ancs.length * B.ancs.length < 16 || R.ancs.length * B.ancs.length > 280) continue;
      const validB = [];
      for (let j = 0; j < B.ancs.length; j++) {
        const m = B.masks[j];
        if ((m & ea0) === 0 && (m & ea1) === 0) continue;
        if (!kStart && ((m & ea0) === 0 || (m & ea1) === 0)) continue;
        if (bStart && (m & bStart) === 0) continue;
        validB.push(j);
      }
      if (validB.length === 0) continue;

      const scraps = [
        { id: `R1_${R.name}`, kind: 'red', shape: R.sh.map(([x, y]) => [x, y]) },
        { id: `B1_${B.name}`, kind: 'blue', shape: B.sh.map(([x, y]) => [x, y]) },
      ];
      const proto = { ...protoBase, scraps };
      const comp = compileLevel(proto);

      let foundForPair = false;
      for (let vi = 0; vi < validR.length && !foundForPair; vi++) {
        const i0 = validR[vi];
        for (let vj = 0; vj < validB.length && !foundForPair; vj++) {
          const i1 = validB[vj];
          const sim = simulateBlink(proto, arrows, [R.ancs[i0], B.ancs[i1]], {
            compiled: comp,
            recordFrames: false,
            recordEventLog: false,
            skipEventsArray: true,
          });
          if (sim.status !== 'SETTLED' || sim.ticks < 1 || sim.ticks > 8) continue;
          if (sim.eventMask & EV_EARLY_FREEZE_STATUE) continue;
          if (!(sim.eventMask & EV_COLOR_WALL_PASS) || !(sim.eventMask & EV_COLOR_WALL_BOUNCE)) continue;
          if (bucket === 'OW2-CLASH') {
            if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL))) continue;
          } else if (bucket === 'OW2-BOX') {
            if (!(sim.eventMask & EV_PERIMETER_WALL_BOUNCE)) continue;
            if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL | EV_SINGLE_GEL_BRAKE_BLACK))) continue;
          }

          const sim2 = simulateBlink(proto, arrows, [R.ancs[i0], B.ancs[i1]], {
            compiled: comp,
            recordFrames: true,
            recordEventLog: true,
            skipEventsArray: true,
          });
          if (!checkAllColoredWallsDualHit([sim2.eventLog], cws)) continue;
          if (!isCoupledWithChainBlock(arrows, sim2, 8, bucket === 'OW2-CLASH')) continue;

          const finals = sim2.finalArrows;
          const tOpts = [finals.map((a) => [a.r, a.c])];
          if (finals.length >= 3) {
            tOpts.push(
              [
                [finals[0].r, finals[0].c],
                [finals[1].r, finals[1].c],
              ],
              [
                [finals[0].r, finals[0].c],
                [finals[2].r, finals[2].c],
              ],
              [
                [finals[1].r, finals[1].c],
                [finals[2].r, finals[2].c],
              ]
            );
          }

          for (const targets of tOpts) {
            const tk = `${R.name}:${B.name}:${targets.map(([r, c]) => `${r},${c}`).sort().join('|')}`;
            if (seenKey.has(tk)) continue;
            seenKey.add(tk);
            hits.push({ ...proto, targets });
            foundForPair = true;
            if (hits.length >= maxHits) break;
          }
        }
      }
    }
  }
  return hits;
}

function sampleStage1Connected2CW(rng, rows, cols, nArr, requireClash = true) {
  const intE = allInternalEdges(rows, cols);
  const e1 = pick(rng, intE);
  const k1 = edgeWallKey(e1[0], e1[1], e1[2]);
  const near = intE.filter(
    (e) =>
      edgeWallKey(e[0], e[1], e[2]) !== k1 &&
      Math.abs(e[0] - e1[0]) + Math.abs(e[1] - e1[1]) <= 1
  );
  const e2 = pick(rng, near.length ? near : intE.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== k1));
  const cws = [
    [e1[0], e1[1], e1[2], 'red'],
    [e2[0], e2[1], e2[2], 'blue'],
  ];
  const perim = getPerimeterEdgeWalls(rows, cols);
  const edgeWalls = [...perim, ...cws];

  const free = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) free.push([r, c]);
  const colsArr =
    nArr === 3
      ? pick(rng, [
          ['red', 'blue', 'black'],
          ['red', 'blue', 'red'],
          ['red', 'blue', 'blue'],
        ])
      : pick(rng, [
          ['red', 'blue', 'red', 'blue'],
          ['red', 'blue', 'black', 'red'],
          ['red', 'blue', 'black', 'blue'],
        ]);
  const arrows = [];
  for (let i = 0; i < nArr; i++) {
    const idx = Math.floor(rng() * free.length);
    const [ar, ac] = free.splice(idx, 1)[0];
    arrows.push({
      id: String.fromCharCode(65 + i),
      r: ar,
      c: ac,
      dir: pick(rng, DIRS),
      turn: pick(rng, TURNS),
      color: colsArr[i],
    });
  }

  const fullShape = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) fullShape.push([r, c]);
  const proto = {
    rows,
    cols,
    walls: [],
    edgeWalls,
    targets: [],
    arrows,
    scraps: [{ id: 'F', kind: 'opaque', shape: fullShape }],
  };
  const s = simulateBlink(proto, arrows, [[0, 0]], {
    recordFrames: true,
    recordEventLog: true,
    skipEventsArray: true,
  });
  if (!(s.eventMask & EV_COLOR_WALL_PASS) || !(s.eventMask & EV_COLOR_WALL_BOUNCE)) return null;
  if (requireClash && !(s.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL))) return null;

  let hitT = -1;
  for (let T = 2; T <= 7; T++) {
    const sub = (s.eventLog || []).filter((e) => e.tick <= T);
    if (!checkAllColoredWallsDualHit([sub], cws)) continue;
    if (requireClash && !sub.some((e) => e.event === 'CLASH_HEAD_ON' || e.event === 'CLASH_PARALLEL')) continue;
    if (!isCoupledWithChainBlock(arrows, s, T, requireClash)) continue;
    hitT = T;
    break;
  }
  if (hitT === -1) return null;
  return { rows, cols, cws, edgeWalls, arrows, hitT, eventLog: s.eventLog };
}

function pickTwoColoredInternalEdges(rng, rows, cols) {
  const mode = rng();
  const intPool = allInternalEdges(rows, cols);
  if (intPool.length < 2) return null;

  if (mode < 0.48) {
    const vr = 1 + Math.floor(rng() * (rows - 1));
    const vc = 1 + Math.floor(rng() * (cols - 1));
    const incident = [
      [vr - 1, vc, 'V'],
      [vr, vc, 'V'],
      [vr, vc - 1, 'H'],
      [vr, vc, 'H'],
    ].filter((e) => isValidEdgeWall(rows, cols, e) && !isPerimeterEdgeWall(rows, cols, e[0], e[1], e[2]));
    if (incident.length >= 2) {
      const e1 = pick(rng, incident);
      const e2 = pick(rng, incident.filter((e) => e !== e1));
      return [
        [e1[0], e1[1], e1[2], 'red'],
        [e2[0], e2[1], e2[2], 'blue'],
      ];
    }
  } else if (mode < 0.8) {
    const r = Math.floor(rng() * rows);
    const c = Math.floor(rng() * cols);
    const pairs = [];
    if (c > 0 && c < cols - 1) pairs.push([[r, c, 'V'], [r, c + 1, 'V']]);
    if (r > 0 && r < rows - 1) pairs.push([[r, c, 'H'], [r + 1, c, 'H']]);
    if (pairs.length > 0) {
      const [e1, e2] = pick(rng, pairs);
      return rng() < 0.5
        ? [[e1[0], e1[1], e1[2], 'red'], [e2[0], e2[1], e2[2], 'blue']]
        : [[e1[0], e1[1], e1[2], 'blue'], [e2[0], e2[1], e2[2], 'red']];
    }
  }

  const e1 = pick(rng, intPool);
  const k1 = edgeWallKey(e1[0], e1[1], e1[2]);
  const near = intPool.filter(
    (e) => edgeWallKey(e[0], e[1], e[2]) !== k1 && Math.abs(e[0] - e1[0]) + Math.abs(e[1] - e1[1]) <= 2
  );
  const e2 = pick(rng, near.length ? near : intPool.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== k1));
  if (!e2) return null;
  return [
    [e1[0], e1[1], e1[2], 'red'],
    [e2[0], e2[1], e2[2], 'blue'],
  ];
}

/**
 * Bucket 2 (OW2-CLASH): Embed Stage-1 3x3/3x4 2CW+CLASH choreographies into 4x4/4x5 OPEN boards
 * without discarding 4-side-bounced choreographies (pads up to 4x4/4x5 and keeps remaining bounced
 * sides as minimal solid edge baffles, auto-pruned if unused).
 */
function sampleClashV2(rng) {
  const [bR, bC] = rng() < 0.72 ? [3, 3] : pick(rng, [[3, 4], [4, 3]]);
  const nArr = rng() < 0.65 ? 3 : 4;
  const kine = sampleStage1Connected2CW(rng, bR, bC, nArr, true);
  if (!kine) return [];

  const bouncedPerim = new Set();
  for (const ev of kine.eventLog || []) {
    if (ev.tick <= kine.hitT + 1 && ev.event === 'PERIMETER_WALL_BOUNCE' && ev.edge) {
      bouncedPerim.add(edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]));
    }
  }

  // Always embed into 4x4 (from 3x3) or 4x5/5x4 (from 3x4/4x3) so 100% of kine hits survive!
  const rows = bR === 3 ? 4 : bR;
  const cols = bC === 3 ? (rows === 4 && rng() < 0.35 ? 5 : 4) : bC;
  const dr = rows > bR ? (rng() < 0.5 ? 0 : 1) : 0;
  const dc = cols > bC ? (rng() < 0.5 ? 0 : 1) : 0;

  const newArrows = kine.arrows.map((a) => ({ ...a, r: a.r + dr, c: a.c + dc }));
  const newCws = kine.cws.map((e) => [e[0] + dr, e[1] + dc, e[2], e[3]]);
  const newWalls = [];
  const ws = new Set();
  const newEdgeWalls = [...newCws];
  const useEdgeBaffle = rng() < 0.35;

  for (const bk of bouncedPerim) {
    const [er, ec, o] = bk.split(',');
    const rr = Number(er), cc = Number(ec);
    let outR = -1, outC = -1;
    if (o === 'H' && rr === 0) { outR = dr - 1; outC = cc + dc; }
    else if (o === 'H' && rr === bR) { outR = bR + dr; outC = cc + dc; }
    else if (o === 'V' && cc === 0) { outR = rr + dr; outC = dc - 1; }
    else if (o === 'V' && cc === bC) { outR = rr + dr; outC = bC + dc; }
    if (!useEdgeBaffle && outR >= 0 && outR < rows && outC >= 0 && outC < cols) {
      if (!ws.has(`${outR},${outC}`)) {
        ws.add(`${outR},${outC}`);
        newWalls.push([outR, outC]);
      }
    } else {
      newEdgeWalls.push([rr + dr, cc + dc, o]);
    }
  }

  const protoBase = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exam',
    mode: 'standard',
    rows,
    cols,
    blinks: 1,
    walls: newWalls,
    edgeWalls: newEdgeWalls,
    targets: [],
    arrows: newArrows,
    scraps: [],
    requiredEvents: [],
  };
  return sweepGelsOnChoreography(protoBase, newCws, 'OW2-CLASH', 10);
}

/**
 * Bucket 4a (OW2-BOX-STD): Exhaustive Stage-2 gel sweep on sealed 4x4 (and 3x3) 2CW choreographies.
 */
function sampleBoxStdV2(rng) {
  const [rows, cols] = rng() < 0.8 ? [4, 4] : [3, 3];
  const nArr = rows === 3 ? 3 : pick(rng, [3, 4]);
  const kine = sampleStage1Connected2CW(rng, rows, cols, nArr, true);
  if (!kine) return [];

  const protoBase = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exam',
    mode: 'standard',
    rows,
    cols,
    blinks: 1,
    walls: [],
    edgeWalls: kine.edgeWalls,
    targets: [],
    arrows: kine.arrows,
    scraps: [],
    requiredEvents: [],
  };
  return sweepGelsOnChoreography(protoBase, kine.cws, 'OW2-BOX', 6);
}

function getPartialPerimeterSides(rows, cols, sides) {
  const out = [];
  if (sides.includes('T')) for (let c = 0; c < cols; c++) out.push([0, c, 'H']);
  if (sides.includes('B')) for (let c = 0; c < cols; c++) out.push([rows, c, 'H']);
  if (sides.includes('L')) for (let r = 0; r < rows; r++) out.push([r, 0, 'V']);
  if (sides.includes('R')) for (let r = 0; r < rows; r++) out.push([r, cols, 'V']);
  return out;
}

/**
 * Bucket 3 & 4b (OW2-SW, OW2-SW-1CW-FALLBACK, OW2-BOX-SW):
 * Direct pinned-gel Switcheroo sampler using pickTwoColoredInternalEdges (L-junction / opposite-sides).
 */
function sampleSwitcherooDirect(rng, mode) {
  const sealed = mode === 'BOX-SW' || mode === 'SW-1CW-BOX';
  const singleCW = mode === 'SW-1CW-BOX';
  const [rows, cols] =
    mode === 'SW-1CW-BOX' || mode === 'BOX-SW'
      ? [3, 3]
      : pick(rng, [[3, 3], [3, 3], [3, 3], [3, 4], [4, 3]]);

  const numArrows =
    mode === 'BOX-SW' || mode === 'SW-2CW' ? 3 : pick(rng, [2, 3]);
  const tiny = rows * cols <= 12 || sealed;

  const scraps = [];
  const gelCombo =
    mode === 'BOX-SW' || mode === 'SW-2CW'
      ? ['red', 'blue']
      : rng() < 0.85
        ? ['red', 'blue']
        : rng() < 0.5
          ? ['red', 'opaque']
          : ['blue', 'opaque'];
  for (let i = 0; i < gelCombo.length; i++) {
    const kind = gelCombo[i];
    const s = makeScrapFromPool(
      rng,
      kind === 'red' ? 'R1' : kind === 'blue' ? 'B1' : 'O1',
      kind,
      rows,
      cols,
      tiny ? TINY_SHAPES : COMPACT_SHAPES
    );
    if (!s) return [];
    const leg = getLegalScrapAnchors({ rows, cols }, s);
    if (!leg.length) return [];
    s.pinnedAt = pick(rng, leg);
    scraps.push(s);
  }

  let edgeWalls;
  if (sealed) {
    edgeWalls = getPerimeterEdgeWalls(rows, cols);
  } else {
    const topoRoll = rng();
    if (topoRoll < 0.68) {
      // U-shaped 3-sided perimeter frame (1 open OFF_BOARD hazard edge)
      const openSide = pick(rng, ['T', 'B', 'L', 'R']);
      const kept = ['T', 'B', 'L', 'R'].filter((s) => s !== openSide);
      edgeWalls = getPartialPerimeterSides(rows, cols, kept);
    } else if (topoRoll < 0.92) {
      // L-corner 2-sided perimeter frame
      const corner = pick(rng, [['T', 'L'], ['T', 'R'], ['B', 'L'], ['B', 'R']]);
      edgeWalls = getPartialPerimeterSides(rows, cols, corner);
    } else {
      edgeWalls = [];
    }
  }
  const intPool = allInternalEdges(rows, cols);
  let cws;
  if (singleCW) {
    const e0 = pick(rng, intPool);
    cws = [[e0[0], e0[1], e0[2], rng() < 0.5 ? 'red' : 'blue']];
  } else if (rng() < 0.5) {
    const e1 = pick(rng, intPool);
    const k1 = edgeWallKey(e1[0], e1[1], e1[2]);
    const e2 = pick(rng, intPool.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== k1));
    cws = [
      [e1[0], e1[1], e1[2], 'red'],
      [e2[0], e2[1], e2[2], 'blue'],
    ];
  } else {
    cws = pickTwoColoredInternalEdges(rng, rows, cols);
    if (!cws) return [];
  }
  edgeWalls.push(...cws);

  const usedE = new Set(edgeWalls.map((e) => edgeWallKey(e[0], e[1], e[2])));
  if (!sealed && rng() < 0.45) {
    const nb = 1;
    for (let k = 0; k < nb; k++) {
      const e = pick(rng, intPool);
      const ek = edgeWallKey(e[0], e[1], e[2]);
      if (!usedE.has(ek)) {
        usedE.add(ek);
        edgeWalls.push([e[0], e[1], e[2]]);
      }
    }
  }
  const numWalls = sealed ? 0 : rows * cols <= 9 ? 0 : pick(rng, [0, 1]);
  const walls = numWalls > 0 ? pickUniqueCells(rng, rows, cols, numWalls) : [];
  if (!walls) return [];
  const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

  const { grid } = computeVisibilityGrid(rows, cols, scraps, null);
  const awakeByColor = { red: [], blue: [], black: [] };
  const allFree = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallSet.has(`${r},${c}`)) continue;
      allFree.push([r, c]);
      if (isArrowHidden(grid[r][c], 'red', 'dark')) awakeByColor.red.push([r, c]);
      if (isArrowHidden(grid[r][c], 'blue', 'dark')) awakeByColor.blue.push([r, c]);
      if (isArrowHidden(grid[r][c], 'black', 'dark')) awakeByColor.black.push([r, c]);
    }
  }
  if (awakeByColor.red.length < 1 || awakeByColor.blue.length < 1) return [];

  const arrowColors =
    numArrows === 2
      ? ['red', 'blue']
      : pick(rng, [
          ['red', 'blue', 'black'],
          ['red', 'blue', 'red'],
          ['red', 'blue', 'blue'],
        ]);
  if (arrowColors.includes('black') && awakeByColor.black.length === 0) return [];

  const proto = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exam',
    mode: 'switcheroo',
    rows,
    cols,
    blinks: 1,
    walls,
    edgeWalls,
    targets: [],
    scraps,
    trayArrows: [],
    requiredEvents: [],
  };

  const comp = compileLevel(proto);
  const hits = [];
  const trials = sealed ? 30 : 36;
  for (let trial = 0; trial < trials && hits.length < 3; trial++) {
    const used = new Set();
    const placedArrows = [];
    let ok = true;
    for (let idx = 0; idx < numArrows; idx++) {
      const col = arrowColors[idx];
      const basePool = awakeByColor[col].length > 0 && (idx < 2 || rng() < 0.8) ? awakeByColor[col] : allFree;
      const pool = basePool.filter(([r, c]) => !used.has(`${r},${c}`));
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      used.add(`${r},${c}`);
      placedArrows.push({
        id: `A${idx + 1}`,
        r,
        c,
        dir: pickInwardDir(rng, r, c, rows, cols, sealed),
        turn: pick(rng, TURNS),
        color: col,
      });
    }
    if (!ok) continue;

    const sim = simulateBlink(proto, placedArrows, null, {
      compiled: comp,
      recordFrames: false,
      recordEventLog: false,
      skipEventsArray: true,
    });
    if (sim.status !== 'SETTLED' || sim.ticks < 1 || sim.ticks > 8) continue;
    if (sim.eventMask & EV_EARLY_FREEZE_STATUE) continue;
    if (!(sim.eventMask & EV_COLOR_WALL_PASS) || !(sim.eventMask & EV_COLOR_WALL_BOUNCE)) continue;
    if (mode === 'BOX-SW') {
      if (!(sim.eventMask & EV_PERIMETER_WALL_BOUNCE)) continue;
      if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL | EV_SINGLE_GEL_BRAKE_BLACK))) continue;
    } else if (mode === 'SW-1CW-BOX') {
      if (!(sim.eventMask & (EV_CLASH_HEAD_ON | EV_CLASH_PARALLEL))) continue;
    }

    const sim2 = simulateBlink(proto, placedArrows, null, {
      compiled: comp,
      recordFrames: false,
      recordEventLog: true,
      skipEventsArray: true,
    });
    if (!checkAllColoredWallsDualHit([sim2.eventLog], cws)) continue;

    const startSet = new Set(placedArrows.map((a) => `${a.r},${a.c}`));
    const validTargets = sim2.finalArrows.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (validTargets.length < 2) continue;

    const trayArrows = placedArrows.map(({ id, dir, turn, color }) => ({ id, dir, turn, color }));
    const tSets = [validTargets.map((fa) => [fa.r, fa.c])];
    if (validTargets.length === 3) {
      tSets.push(
        [
          [validTargets[0].r, validTargets[0].c],
          [validTargets[1].r, validTargets[1].c],
        ],
        [
          [validTargets[0].r, validTargets[0].c],
          [validTargets[2].r, validTargets[2].c],
        ],
        [
          [validTargets[1].r, validTargets[1].c],
          [validTargets[2].r, validTargets[2].c],
        ]
      );
    }
    for (const targets of tSets) {
      const out = { ...proto, targets, trayArrows };
      if (getLegalArrowCells(out).length >= trayArrows.length) {
        hits.push(out);
        if (hits.length >= 4) break;
      }
    }
  }
  return hits;
}

/**
 * Bucket 5 (OW2-2B): Double Blink + 1-2 Colored Thin Walls (3x4/4x3/4x4/4x5, blinks: 2).
 */
function sampleDoubleBlinkV2(rng) {
  const [rows, cols] = pick(rng, [[3, 4], [4, 3], [4, 4], [4, 4], [4, 5]]);

  const useTwoCW = rng() < 0.4;
  let coloredEdges;
  if (useTwoCW) {
    const intPool = allInternalEdges(rows, cols);
    const e1 = pick(rng, intPool);
    const k1 = edgeWallKey(e1[0], e1[1], e1[2]);
    const near = intPool.filter(
      (e) => edgeWallKey(e[0], e[1], e[2]) !== k1 && Math.abs(e[0] - e1[0]) + Math.abs(e[1] - e1[1]) <= 2
    );
    const e2 = pick(rng, near.length ? near : intPool.filter((e) => edgeWallKey(e[0], e[1], e[2]) !== k1));
    coloredEdges = [
      [e1[0], e1[1], e1[2], 'red'],
      [e2[0], e2[1], e2[2], 'blue'],
    ];
  } else {
    const intPool = allInternalEdges(rows, cols);
    const e0 = pick(rng, intPool);
    coloredEdges = [[e0[0], e0[1], e0[2], rng() < 0.5 ? 'red' : 'blue']];
  }

  const edgeWalls = [...coloredEdges];
  const nw = pick(rng, [0, 0, 1, 1]);
  const walls = nw > 0 ? pickUniqueCells(rng, rows, cols, nw) : [];
  if (!walls) return [];
  const ws = new Set(walls.map(([r, c]) => `${r},${c}`));

  const use1G1O = rng() < 0.3;
  const c0 = coloredEdges[0][3];
  const scraps = use1G1O
    ? [
        makeScrapFromPool(rng, 'G1', c0, rows, cols, LARGE_2B_SHAPES),
        makeScrapFromPool(rng, 'O1', 'opaque', rows, cols, LARGE_2B_SHAPES),
      ]
    : [
        makeScrapFromPool(rng, 'R1', 'red', rows, cols, LARGE_2B_SHAPES),
        makeScrapFromPool(rng, 'B1', 'blue', rows, cols, LARGE_2B_SHAPES),
      ];
  if (!scraps[0] || !scraps[1]) return [];

  const l0 = getLegalScrapAnchors({ rows, cols }, scraps[0]);
  const l1 = getLegalScrapAnchors({ rows, cols }, scraps[1]);
  const s1Size = l0.length * l1.length;
  if (s1Size < 6 || s1Size > 48) return [];

  const numArrows = pick(rng, [2, 2, 3]);
  const opp0 = c0 === 'red' ? 'blue' : 'red';
  const arrowColors =
    numArrows === 2 ? (rng() < 0.72 ? [c0, opp0] : [c0, 'black']) : ['red', 'blue', 'black'];

  const lane0 = laneCellsForEdge(rows, cols, coloredEdges[0]).filter(({ r, c }) => !ws.has(`${r},${c}`));
  const used = new Set(ws);
  const arrows = [];
  for (let i = 0; i < numArrows; i++) {
    const la = lane0.filter((x) => !used.has(`${x.r},${x.c}`));
    let r, c, dir;
    if (i < 2 && la.length > 0 && rng() < 0.7) {
      const lp = pick(rng, la);
      r = lp.r;
      c = lp.c;
      dir = rng() < 0.8 ? lp.dirToward : pickInwardDir(rng, r, c, rows, cols, false);
    } else {
      const cell = pickUniqueCells(rng, rows, cols, 1, used);
      if (!cell) return [];
      [r, c] = cell[0];
      dir = pickInwardDir(rng, r, c, rows, cols, false);
    }
    used.add(`${r},${c}`);
    arrows.push({
      id: String.fromCharCode(65 + i),
      r,
      c,
      dir,
      turn: i === 0 ? 'CW' : i === 1 ? 'CCW' : pick(rng, TURNS),
      color: arrowColors[i],
    });
  }

  const proto = {
    id: 'tmp',
    chapter: 5,
    title: 'Tmp',
    role: 'exam',
    mode: 'standard',
    rows,
    cols,
    blinks: 2,
    walls,
    edgeWalls,
    targets: [],
    arrows,
    scraps,
    requiredEvents: [],
  };

  const comp = compileLevel(proto);
  const pls = [];
  for (let i0 = 0; i0 < l0.length; i0++) {
    for (let i1 = 0; i1 < l1.length; i1++) pls.push([l0[i0], l1[i1]]);
  }

  const b1ByHash = new Map();
  for (let p = 0; p < pls.length; p++) {
    const r1 = simulateBlink(proto, arrows, pls[p], {
      compiled: comp,
      recordFrames: false,
      recordEventLog: true,
      skipEventsArray: true,
    });
    if (r1.status === 'SETTLED' && r1.ticks > 0 && r1.finalArrows) {
      const h = hashArrowState(r1.finalArrows);
      if (!b1ByHash.has(h)) b1ByHash.set(h, { r1, pl: pls[p] });
    }
  }
  if (b1ByHash.size === 0 || b1ByHash.size / pls.length > 0.4) return [];

  const b1Pool = Array.from(b1ByHash.values()).filter(
    ({ r1 }) =>
      r1.ticks >= 1 &&
      r1.ticks <= 4 &&
      (r1.eventMask & EV_EARLY_FREEZE_STATUE) === 0 &&
      (r1.eventMask & B1_MAIN_MASK) === 0
  );
  if (b1Pool.length === 0) return [];
  b1Pool.sort((a, b) => {
    const aCW = (a.r1.eventMask & (EV_COLOR_WALL_PASS | EV_COLOR_WALL_BOUNCE)) !== 0 ? 1 : 0;
    const bCW = (b.r1.eventMask & (EV_COLOR_WALL_PASS | EV_COLOR_WALL_BOUNCE)) !== 0 ? 1 : 0;
    return bCW - aCW;
  });

  const hits = [];
  const seenT = new Set();
  const maxB1 = Math.min(12, b1Pool.length);

  for (let bi = 0; bi < maxB1 && hits.length < 2; bi++) {
    const { r1 } = b1Pool[bi];
    const b1Finals = r1.finalArrows;
    for (let p2 = 0; p2 < pls.length && hits.length < 2; p2++) {
      const r2 = simulateBlink(proto, b1Finals, pls[p2], {
        compiled: comp,
        recordFrames: false,
        recordEventLog: true,
        skipEventsArray: true,
      });
      if (r2.status !== 'SETTLED' || r2.ticks < 1) continue;
      if (r1.ticks + r2.ticks > 8) continue;
      if ((r2.eventMask & EV_EARLY_FREEZE_STATUE) !== 0) continue;
      if ((r2.eventMask & B2_PAYOFF_MASK) === 0) continue;

      const combMask = r1.eventMask | r2.eventMask;
      if ((combMask & EV_COLOR_WALL_PASS) === 0 || (combMask & EV_COLOR_WALL_BOUNCE) === 0) continue;
      if (!checkAllColoredWallsDualHit([r1.eventLog, r2.eventLog], coloredEdges)) continue;

      const finals = r2.finalArrows;
      const movedFromStart = finals.filter((fa, idx) => fa.r !== arrows[idx].r || fa.c !== arrows[idx].c);
      if (movedFromStart.length < 2) continue;

      const targetSets = [finals.map((fa) => [fa.r, fa.c])];
      if (arrows.length === 3 && movedFromStart.length >= 2) {
        targetSets.push(movedFromStart.slice(0, 2).map((fa) => [fa.r, fa.c]));
      }
      for (const targets of targetSets) {
        const tk = targets.map(([r, c]) => `${r},${c}`).sort().join('|');
        if (seenT.has(tk)) continue;
        seenT.add(tk);
        hits.push({ ...proto, targets });
        if (hits.length >= 2) break;
      }
    }
  }
  return hits;
}

function structuralKey(level) {
  const ewCoords = [...(level.edgeWalls || [])]
    .filter((e) => !isPerimeterEdgeWall(level.rows, level.cols, e[0], e[1], e[2]) || isColoredEdgeWall(e))
    .map((e) => `${e[0]},${e[1]},${e[2]},${e[3] ? 'C' : 'B'}`)
    .sort()
    .join(';');
  const sc = (level.scraps || []).map((s) => `${s.shape.length}`).sort().join(',');
  const tg = (level.targets || []).map(([r, c]) => `${r},${c}`).sort().join(';');
  return `${level.mode}:${level.blinks || 1}:${level.rows}x${level.cols}:${ewCoords}:${sc}:${tg}`;
}

function scoreCandidate(entry, bucket) {
  const { audit, fun, level } = entry;
  const evSet = new Set(audit.eventsHit);
  let score = 0;

  score += Math.max(0, 20 - level.rows * level.cols) * 2.5;
  score += Math.min(0.6, fun.trapDensity ?? 0) * 60;
  if ((fun.trapDensity ?? 0) >= 0.28) score += 12;
  if ((fun.trapDensity ?? 0) >= 0.35) score += 10;

  const prior = level.mode === 'switcheroo' ? fun.solPriorActivePct : fun.solPriorPercentile;
  if (prior !== null && prior !== undefined) score += Math.min(0.65, prior) * 35;
  if (fun.visualFitTrapCount !== null && fun.visualFitTrapCount !== undefined) {
    score += Math.min(12, fun.visualFitTrapCount) * 1.5;
  }
  if (fun.naiveTopKFailClean !== null && fun.naiveTopKFailClean !== undefined) {
    score += fun.naiveTopKFailClean * 15;
  }

  if (fun.hasBothWallColors) score += 24;
  if (fun.hasCrossColorCoupling) score += 12;
  if (evSet.has('CLASH_PARALLEL')) score += 24;
  else if (evSet.has('CLASH_HEAD_ON')) score += 18;
  else if (evSet.has('CLASH_CONVERGE')) score += 8;
  if (evSet.has('SINGLE_GEL_BRAKE_BLACK')) score += 14;
  if (evSet.has('OPAQUE_POCKET_WAKE')) score += 8;
  if (evSet.has('SHARED_GEL_STATUE')) score += 5;
  if ((level.walls || []).length === 0) score += 5;

  if (bucket === 'OW2-2B') {
    if (fun.crossBlinkWallReuse) score += 30;
    if ((fun.b2PayoffRatio ?? 0) >= 0.8) score += 15;
    score += Math.max(0, 0.4 - (fun.b1Entropy ?? 0.4)) * 30;
  }

  if (bucket === 'OW2-INTRO') {
    if ((level.scraps || []).some((s) => s.kind === 'opaque')) score += 12;
    if ((level.arrows || []).length === 2) score += 10;
  }

  score -= (fun.localLoopRate ?? 0) * 60;
  return score;
}

function runWorkerJob(jobName) {
  const JOBS = {
    'OW2-INTRO': {
      bucket: 'OW2-INTRO',
      targetCount: 1,
      maxAttempts: 220000,
      seed: 20270601,
      poolTarget: 4,
      opts: {},
      sampler: (rng) => sampleIntroV2(rng),
    },
    'OW2-CLASH-A': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1100000,
      seed: 20270602,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-CLASH-B': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1100000,
      seed: 20270622,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-CLASH-C': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1100000,
      seed: 20270642,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-CLASH-D': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1100000,
      seed: 20270662,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-CLASH-E': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1200000,
      seed: 20270682,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-CLASH-F': {
      bucket: 'OW2-CLASH',
      targetCount: 2,
      maxAttempts: 1200000,
      seed: 20270702,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleClashV2(rng),
    },
    'OW2-SW-A': {
      bucket: 'OW2-SW',
      targetCount: 2,
      maxAttempts: 550000,
      seed: 20270603,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-2CW'),
    },
    'OW2-SW-B': {
      bucket: 'OW2-SW',
      targetCount: 2,
      maxAttempts: 550000,
      seed: 20270623,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-2CW'),
    },
    'OW2-SW-C': {
      bucket: 'OW2-SW',
      targetCount: 2,
      maxAttempts: 550000,
      seed: 20270643,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-2CW'),
    },
    'OW2-SW-D': {
      bucket: 'OW2-SW',
      targetCount: 2,
      maxAttempts: 550000,
      seed: 20270663,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-2CW'),
    },
    'OW2-SW-E': {
      bucket: 'OW2-SW',
      targetCount: 2,
      maxAttempts: 550000,
      seed: 20270683,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-2CW'),
    },
    'OW2-SW-1CW': {
      bucket: 'OW2-SW',
      targetCount: 1,
      maxAttempts: 120000,
      seed: 20270613,
      poolTarget: 3,
      opts: { requireBothColors: false, requireClashForSw1CW: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'SW-1CW-BOX'),
    },
    'OW2-BOX-STD': {
      bucket: 'OW2-BOX',
      targetCount: 1,
      maxAttempts: 550000,
      seed: 20270604,
      poolTarget: 3,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleBoxStdV2(rng),
    },
    'OW2-BOX-SW-A': {
      bucket: 'OW2-BOX',
      targetCount: 2,
      maxAttempts: 500000,
      seed: 20270605,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'BOX-SW'),
    },
    'OW2-BOX-SW-B': {
      bucket: 'OW2-BOX',
      targetCount: 2,
      maxAttempts: 500000,
      seed: 20270625,
      poolTarget: 4,
      opts: { requireBothColors: true },
      sampler: (rng) => sampleSwitcherooDirect(rng, 'BOX-SW'),
    },
    'OW2-2B': {
      bucket: 'OW2-2B',
      targetCount: 3,
      maxAttempts: 240000,
      seed: 20270606,
      poolTarget: 10,
      opts: {},
      sampler: (rng) => sampleDoubleBlinkV2(rng),
    },
  };

  const cfg = JOBS[jobName];
  if (!cfg) throw new Error(`Unknown worker job: ${jobName}`);

  const rng = mulberry32(cfg.seed);
  const found = [];
  const seenKeys = new Set();
  const seenMetricSigs = new Set();
  const stats = {
    simHit: 0,
    failUniq: 0,
    failSpace: 0,
    failDualAbl: 0,
    failTargetDoor: 0,
    failRedundant: 0,
    failNM: 0,
    failOpticsAbl: 0,
    failEval: 0,
    failFun: 0,
    failPrior: 0,
    failTopK: 0,
    failEF: 0,
    failTicks: 0,
    failEvent: 0,
    failBothCol: 0,
    failVF: 0,
    fail1B: 0,
    fail2B: 0,
    bestNear: null,
  };

  const t0 = performance.now();
  for (let attempt = 0; attempt < cfg.maxAttempts && found.length < cfg.poolTarget; attempt++) {
    const rawList = cfg.sampler(rng);
    for (const raw of rawList) {
      if (found.length >= cfg.poolTarget) break;
      const evaluated = evaluateAndShrinkCandidate(raw, cfg.bucket, stats, cfg.opts);
      if (!evaluated) continue;

      const sk = structuralKey(evaluated.level);
      if (seenKeys.has(sk)) continue;
      const metricSig = `${evaluated.level.mode}:${evaluated.level.blinks || 1}:${Math.min(evaluated.level.rows, evaluated.level.cols)}x${Math.max(evaluated.level.rows, evaluated.level.cols)}:${evaluated.audit.totalPlacements}:${evaluated.audit.nearMissCount}:${evaluated.audit.minTicks}:${[...evaluated.audit.eventsHit].sort().join(',')}`;
      if (seenMetricSigs.has(metricSig)) continue;
      seenKeys.add(sk);
      seenMetricSigs.add(metricSig);

      found.push({
        bucket: cfg.bucket,
        jobName,
        level: evaluated.level,
        shrinkNote: evaluated.shrinkNote,
        metricSig,
        score: scoreCandidate(evaluated, cfg.bucket),
      });
    }
  }

  found.sort((a, b) => b.score - a.score);
  const elapsed = Number(((performance.now() - t0) / 1000).toFixed(1));
  return { jobName, bucket: cfg.bucket, targetCount: cfg.targetCount, elapsed, stats, found };
}

function runWorkerProcess(jobName, outFile) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [__filename, '--worker', jobName, '--out', outFile], {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`Worker ${jobName} failed (code ${code}): ${stderr}`));
      } else {
        const res = JSON.parse(fs.readFileSync(outFile, 'utf8'));
        fs.rmSync(outFile, { force: true });
        resolve(res);
      }
    });
  });
}

async function runPool(jobNames, concurrency = 4) {
  const results = new Map();
  let nextIdx = 0;
  async function runner() {
    while (nextIdx < jobNames.length) {
      const idx = nextIdx++;
      const jobName = jobNames[idx];
      const outFile = path.join(os.tmpdir(), `blink_ow2_${jobName}_${process.pid}.json`);
      const res = await runWorkerProcess(jobName, outFile);
      results.set(jobName, res);
      const st = res.stats;
      console.log(
        `[${jobName}] found=${res.found.length} (${res.elapsed}s) | simHit=${st.simHit} uniq=${st.failUniq} dual=${st.failDualAbl} red=${st.failRedundant} ef=${st.failEF} ev=${st.failEvent} nm=${st.failNM} vf=${st.failVF} pr=${st.failPrior} topK=${st.failTopK} opt=${st.failOpticsAbl} 1B=${st.fail1B} 2B=${st.fail2B} fun=${st.failFun} eval=${st.failEval}`
      );
      if (res.found.length < res.targetCount && st.bestNear) {
        console.log(`  [${jobName} NEAREST FAIL]`, JSON.stringify(st.bestNear));
      }
    }
  }
  const workers = [];
  for (let i = 0; i < Math.min(concurrency, jobNames.length); i++) workers.push(runner());
  await Promise.all(workers);
  return results;
}

function buildIntentText(bucket, level, audit) {
  const cw = (level.edgeWalls || []).filter(isColoredEdgeWall);
  const cols = [...new Set(cw.map((e) => e[3]))].sort().join('+');
  const evs = audit.eventsHit.filter((e) => !['WALL_BOUNCE', 'EDGE_WALL_BOUNCE'].includes(e)).slice(0, 4);
  if (bucket === 'OW2-INTRO') return `Clean ${cols} thin-wall lesson (${evs.join(' + ')}) on ${level.rows}×${level.cols}.`;
  if (bucket === 'OW2-CLASH') return `Dual-color (${cols}) thin-wall clash (${evs.join(' + ')}) on ${level.rows}×${level.cols}.`;
  if (bucket === 'OW2-SW') return `Multi-topology Switcheroo across ${cols} thin wall(s) (${evs.join(' + ')}).`;
  if (bucket === 'OW2-BOX') return `Sealed ${level.rows}×${level.cols} clockwork box split by ${cols} internal baffles (${evs.join(' + ')}).`;
  return `Double-Blink ${cols} thin-wall puzzle (${evs.join(' + ')}) with Blink-2 causal climax.`;
}

function selectDiverse(pool, count, globalMetricSigs) {
  const selected = [];
  const usedDiv = new Set();
  for (const item of pool) {
    if (selected.length >= count) break;
    if (globalMetricSigs.has(item.metricSig)) continue;
    const cwColors = [...new Set((item.level.edgeWalls || []).filter(isColoredEdgeWall).map((e) => e[3]))].sort().join('+');
    const divSig = `${item.level.mode}:${item.level.rows}x${item.level.cols}:${cwColors}:${item.level.arrows?.length ?? item.level.trayArrows?.length}`;
    if (usedDiv.has(divSig) && pool.length > count * 1.5) continue;
    globalMetricSigs.add(item.metricSig);
    usedDiv.add(divSig);
    selected.push(item);
  }
  for (const item of pool) {
    if (selected.length >= count) break;
    if (selected.includes(item) || globalMetricSigs.has(item.metricSig)) continue;
    globalMetricSigs.add(item.metricSig);
    selected.push(item);
  }
  return selected;
}

async function main() {
  const argv = process.argv.slice(2);
  const wIdx = argv.indexOf('--worker');
  if (wIdx !== -1 && argv[wIdx + 1]) {
    const jobName = argv[wIdx + 1];
    const oIdx = argv.indexOf('--out');
    const outFile = oIdx !== -1 ? argv[oIdx + 1] : null;
    const res = runWorkerJob(jobName);
    if (outFile) fs.writeFileSync(outFile, JSON.stringify(res), 'utf8');
    else console.log(JSON.stringify(res, null, 2));
    return;
  }

  const t0 = performance.now();
  const jobNames = [
    'OW2-BOX-SW-A',
    'OW2-BOX-SW-B',
    'OW2-SW-A',
    'OW2-SW-B',
    'OW2-SW-C',
    'OW2-SW-D',
    'OW2-SW-E',
    'OW2-CLASH-A',
    'OW2-CLASH-B',
    'OW2-CLASH-C',
    'OW2-CLASH-D',
    'OW2-CLASH-E',
    'OW2-CLASH-F',
    'OW2-2B',
    'OW2-INTRO',
    'OW2-SW-1CW',
  ];
  const results = await runPool(jobNames, Math.min(4, os.cpus().length || 4));
  const globalMetricSigs = new Set();

  const mergePools = (...names) =>
    names.flatMap((n) => results.get(n)?.found || []).sort((a, b) => b.score - a.score);

  // 1. OW2-INTRO (1 candidate; fallback to verified v1 ow-intro-03-sieve if ef=false pool empty)
  let introSel = selectDiverse(mergePools('OW2-INTRO'), 1, globalMetricSigs);
  if (introSel.length === 0) {
    const v1Path = path.join(ROOT_DIR, 'src/levels/optic_wall_candidates_v1_backup.json');
    if (fs.existsSync(v1Path)) {
      const v1 = JSON.parse(fs.readFileSync(v1Path, 'utf8'));
      const sieve = v1.find((l) => l.id === 'ow-intro-03-sieve');
      if (sieve) {
        const cleanSieve = { ...sieve, role: 'lesson' };
        delete cleanSieve._opticWalls;
        introSel = [{ bucket: 'OW2-INTRO', level: cleanSieve, shrinkNote: '4×4 (kept v1 Sieve 1G+1O 22% lesson; crop col 0 → |S|=16)', metricSig: 'v1-sieve' }];
      }
    }
  }

  // 2. OW2-CLASH (2-3)
  const clashSel = selectDiverse(
    mergePools('OW2-CLASH-A', 'OW2-CLASH-B', 'OW2-CLASH-C', 'OW2-CLASH-D', 'OW2-CLASH-E', 'OW2-CLASH-F'),
    3,
    globalMetricSigs
  );

  // 3. OW2-SW (2-3; prioritize 2CW, allow at most 1 3x3 sealed 1CW+CLASH if 2CW < 3)
  const sw2cw = selectDiverse(mergePools('OW2-SW-A', 'OW2-SW-B', 'OW2-SW-C', 'OW2-SW-D', 'OW2-SW-E'), 3, globalMetricSigs);
  const sw1cw = sw2cw.length < 3 ? selectDiverse(mergePools('OW2-SW-1CW'), 1, globalMetricSigs) : [];
  const swSel = [...sw2cw, ...sw1cw];

  // 4. OW2-BOX (2; sealed 2CW boxes)
  const boxSel = selectDiverse(mergePools('OW2-BOX-SW-A', 'OW2-BOX-SW-B'), 2, globalMetricSigs);

  // 5. OW2-2B (3)
  const twoBSel = selectDiverse(mergePools('OW2-2B'), 3, globalMetricSigs);

  const all = [...introSel, ...clashSel, ...swSel, ...boxSel, ...twoBSel];
  const usedTitles = new Set(CAMPAIGN_TITLES);
  const bucketCounters = {};
  const finalLevels = [];

  for (const item of all) {
    const bucket = item.bucket;
    bucketCounters[bucket] = (bucketCounters[bucket] || 0) + 1;
    const idx = bucketCounters[bucket];
    const pool = TITLE_POOLS[bucket] || ['Optic'];
    let title = item.metricSig === 'v1-sieve' ? 'Sieve' : pool.find((t) => !usedTitles.has(t.toLowerCase()));
    if (!title) title = `Optic ${finalLevels.length + 1}`;
    usedTitles.add(title.toLowerCase());

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const bucketSlug = bucket.toLowerCase();
    const id = `${bucketSlug}-${String(idx).padStart(2, '0')}-${slug}`;

    const lvl = { ...item.level };
    lvl.id = id;
    lvl.title = title;
    lvl.chapter = lvl.blinks === 2 ? 5 : 4;
    const audit = solveLevel(lvl);
    lvl.intent = buildIntentText(bucket, lvl, audit);
    lvl._opticWalls = {
      bucket,
      shrinkNote: item.shrinkNote,
    };
    finalLevels.push(lvl);
  }

  const outPath = path.join(ROOT_DIR, 'src/levels/optic_wall_candidates.json');
  fs.writeFileSync(outPath, `${JSON.stringify(finalLevels, null, 2)}\n`, 'utf8');

  const elapsed = ((performance.now() - t0) / 1000).toFixed(1);
  console.log(`\nWrote ${finalLevels.length} v2 candidates to ${outPath} in ${elapsed}s`);
  for (const lvl of finalLevels) {
    const audit = solveLevel(lvl);
    const fun = evaluateFunMetric(lvl, { audit });
    const cwCols = (lvl.edgeWalls || []).filter(isColoredEdgeWall).map((e) => e[3][0].toUpperCase()).join('+');
    const prVal = lvl.mode === 'switcheroo' ? fun.solPriorActivePct : fun.solPriorPercentile;
    console.log(
      `  ${lvl._opticWalls.bucket.padEnd(9)} | ${lvl.id.padEnd(24)} | ${lvl.title.padEnd(10)} | ${lvl.mode.slice(0, 3)}/B${lvl.blinks || 1} ${lvl.rows}x${lvl.cols} | CW=${cwCols.padEnd(3)} | |S|=${String(audit.totalPlacements).padStart(4)} nm=${String(audit.nearMissCount).padStart(3)} (${(fun.trapDensity * 100).toFixed(0)}%) | pr=${prVal !== null && prVal !== undefined ? prVal.toFixed(2) : '—'} vf=${fun.visualFitTrapCount ?? '-'} topK=${fun.naiveTopKFailClean !== null && fun.naiveTopKFailClean !== undefined ? fun.naiveTopKFailClean.toFixed(2) : '—'} t=${audit.minTicks} ef=${fun.hasEarlyFreezeStatue} xr=${fun.crossBlinkWallReuse ?? '-'} | ${lvl._opticWalls.shrinkNote}`
    );
  }
}

main();
