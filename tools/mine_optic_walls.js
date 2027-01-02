#!/usr/bin/env node
/**
 * BLINK— Deterministic Seeded Miner & Minimal-Board Shrinker for Optic Filter Walls
 * Generates 14 verified, structurally distinct candidates across 4 buckets:
 *   - OW-INTRO   (3): Crisp colored-wall intro (3x4 or 4x4, Std 1B, 1 colored wall, 4-5 ticks)
 *   - OW-SPLIT   (4): Cross-color split, clash & optical brake (3x4/4x4/4x5, Std 1B, 4-7 ticks)
 *   - OW-CHAMBER (4): Selective clockwork box (3x3 or 4x4, sealed box + 1-2 colored internal baffles, 5-8 ticks)
 *   - OW-SW      (3): Multi-topology optics Switcheroo (3x3/3x4/4x4, Sw 1B, 4-7 ticks)
 *
 * Uses src/engine.js, src/solver_core.js, and tools/eval_fun_metric.js directly (zero duplicated sim).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EV_CLASH_CONVERGE,
  EV_CLASH_HEAD_ON,
  EV_CLASH_PARALLEL,
  EV_COLOR_WALL_BOUNCE,
  EV_COLOR_WALL_PASS,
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
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { evaluateFunMetric } from './eval_fun_metric.js';
import { ablateCellWalls, ablateOptics } from './expansion_audit.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const DIRS = ['U', 'R', 'D', 'L'];
const TURNS = ['CW', 'CCW'];

const CAMPAIGN_TITLES = new Set(
  JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src/levels/campaign.json'), 'utf8')).map((l) =>
    String(l.title || '').toLowerCase()
  )
);

// Curated optical/architectural titles (all <= 12 chars, zero collisions with campaign.json)
const TITLE_POOLS = {
  'OW-INTRO': ['Baffle', 'Filter', 'Sieve', 'Split', 'Slit', 'Vane'],
  'OW-SPLIT': ['Prism', 'Weir', 'Louvre', 'Dichro', 'Sluice', 'Grating', 'Foil', 'Pellicle'],
  'OW-CHAMBER': ['Vault', 'Cavity', 'Bellows', 'Casement', 'Chamber', 'Locket', 'Cellar', 'Coffer'],
  'OW-SW': ['Loom', 'Lattice', 'Pane', 'Muntin', 'Trellis', 'Fretwork'],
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

const SPLIT_SPECIAL_EVENTS = [
  'CLASH_HEAD_ON',
  'CLASH_PARALLEL',
  'CLASH_CONVERGE',
  'OPAQUE_POCKET_WAKE',
  'SINGLE_GEL_BRAKE_BLACK',
  'SHARED_GEL_STATUE',
];

const COUP_MASK =
  EV_CLASH_HEAD_ON |
  EV_CLASH_PARALLEL |
  EV_CLASH_CONVERGE |
  EV_STATUE_BOUNCE |
  EV_SHARED_GEL_STATUE;

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function allInternalEdges(rows, cols) {
  const out = [];
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) out.push([r, c, 'H']);
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) out.push([r, c, 'V']);
  }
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

function makeScrap(rng, id, kind, rows, cols, tinyOnly = false) {
  const pool = (tinyOnly ? TINY_SHAPES : COMPACT_SHAPES).filter(([, sh]) => {
    let maxR = 0;
    let maxC = 0;
    for (const [dr, dc] of sh) {
      if (dr > maxR) maxR = dr;
      if (dc > maxC) maxC = dc;
    }
    return maxR + 1 <= rows && maxC + 1 <= cols;
  });
  const [name, shape] = pick(rng, pool);
  return { id: `${id}_${name}`, kind, shape: shape.map(([r, c]) => [r, c]) };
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
      const ek = keyFn(tr, tc);
      const ec = edgeMap.get(ek);
      if (ec === 'red' || ec === 'blue') {
        coloredSides++;
      } else if (ec === 'black' || nr < 0 || nr >= rows || nc < 0 || nc >= cols || wallSet.has(`${nr},${nc}`)) {
        blockedSides++;
      }
    }
    if (coloredSides >= 1 && blockedSides + coloredSides === 4 && blockedSides >= 2) {
      return true;
    }
  }
  return false;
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
    const anchors = sol.blinkPlacements?.[0] || [];
    (level.scraps || []).forEach((s, i) => {
      const anc = anchors[i];
      if (!anc) return;
      for (const [dr, dc] of s.shape) mark(anc[0] + dr, anc[1] + dc);
    });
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
  if (newRows < 2 || newCols < 2) return null;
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

  const out = {
    ...level,
    rows: newRows,
    cols: newCols,
    walls,
    edgeWalls,
    targets,
  };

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
  { isSwitcheroo, keepSquare = false, minTopK = 0 }
) {
  const origGrid = `${initialLevel.rows}×${initialLevel.cols}`;
  let cur = initialLevel;
  let curAudit = initialAudit;
  let curFun = initialFun;
  const origEventsKey = [...initialAudit.eventsHit].sort().join(',');
  const origMinTicks = initialAudit.minTicks;
  const priorMin = isSwitcheroo ? 0.3 : 0.15;

  let croppedAny = false;
  let keepReasons = [];

  const testCandidate = (candidate, label) => {
    if (!candidate) return { ok: false, reason: `crop ${label} invalid` };
    const nextAudit = solveLevel(candidate);
    const nextEval = evaluateAudit(candidate, nextAudit);
    if (nextAudit.rawSolutions !== 1 || nextAudit.uniqueEffectiveSolutions !== 1) {
      return { ok: false, reason: `crop ${label} → raw=${nextAudit.rawSolutions}` };
    }
    if (!nextAudit.coloredEdgeWallAudit?.allStrictPassed) {
      return { ok: false, reason: `crop ${label} breaks dual-ablation` };
    }
    const nextEventsKey = [...nextAudit.eventsHit].sort().join(',');
    if (nextEventsKey !== origEventsKey || nextAudit.minTicks !== origMinTicks) {
      return { ok: false, reason: `crop ${label} alters events/ticks` };
    }
    if (nextAudit.totalPlacements < 24) {
      return { ok: false, reason: `crop ${label} → |S|=${nextAudit.totalPlacements}<24` };
    }
    if (nextAudit.nearMissCount < 6) {
      return { ok: false, reason: `crop ${label} drops nm ${curAudit.nearMissCount}→${nextAudit.nearMissCount}` };
    }
    const nextFun = evaluateFunMetric(candidate, { audit: nextAudit });
    if (nextFun.isVisuallyForced) {
      return { ok: false, reason: `crop ${label} → forced` };
    }
    const priorVal = isSwitcheroo ? nextFun.solPriorActivePct : nextFun.solPriorPercentile;
    if ((priorVal ?? 0) < priorMin) {
      return { ok: false, reason: `crop ${label} drops prior ${(priorVal ?? 0).toFixed(2)}` };
    }
    if (minTopK > 0 && (nextFun.naiveTopKFailClean ?? 0) < minTopK) {
      return { ok: false, reason: `crop ${label} drops topK ${(nextFun.naiveTopKFailClean ?? 0).toFixed(2)}` };
    }
    if (!nextFun.hygienePass || nextEval.status !== 'PASS') {
      return { ok: false, reason: `crop ${label} flags ${[...nextFun.hygieneFlags, ...nextEval.warnings].join('/')}` };
    }
    return { ok: true, candidate, nextAudit, nextFun };
  };

  while (true) {
    const sol = curAudit.intendedSolutions[0] || curAudit.effectiveSolutions[0];
    const bounds = getOccupiedBounds(cur, sol);
    const emptyRows = [];
    const emptyCols = [];
    if (bounds.minR > 0) emptyRows.push({ side: 'top', label: 'row 0' });
    if (bounds.maxR < cur.rows - 1) emptyRows.push({ side: 'bottom', label: `row ${cur.rows - 1}` });
    if (bounds.minC > 0) emptyCols.push({ side: 'left', label: 'col 0' });
    if (bounds.maxC < cur.cols - 1) emptyCols.push({ side: 'right', label: `col ${cur.cols - 1}` });

    const emptySides = [...emptyRows, ...emptyCols];
    if (emptySides.length === 0) {
      keepReasons = [];
      break;
    }

    let adopted = false;
    keepReasons = [];

    if (keepSquare) {
      if (emptyRows.length > 0 && emptyCols.length > 0) {
        for (const rObj of emptyRows) {
          for (const cObj of emptyCols) {
            const step1 = cropSide(cur, rObj.side);
            const step2 = step1 ? cropSide(step1, cObj.side) : null;
            const res = testCandidate(step2, `${rObj.label}+${cObj.label}`);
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
          if (adopted) break;
        }
      } else {
        for (const { side, label } of emptySides) {
          const res = testCandidate(cropSide(cur, side), label);
          if (!res.ok) keepReasons.push(res.reason);
          else keepReasons.push(`1-side crop ${label} is non-square`);
        }
      }
    } else {
      for (const { side, label } of emptySides) {
        const res = testCandidate(cropSide(cur, side), label);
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
    }

    if (!adopted) break;
  }

  const finalGrid = `${cur.rows}×${cur.cols}`;
  let shrinkNote;
  if (croppedAny && keepReasons.length === 0) {
    shrinkNote = `cropped ${origGrid}→${finalGrid}`;
  } else if (croppedAny) {
    shrinkNote = `cropped ${origGrid}→${finalGrid} (${keepReasons[0]})`;
  } else if (keepReasons.length === 0) {
    shrinkNote = `${finalGrid} tight`;
  } else {
    shrinkNote = `${finalGrid} (${keepReasons[0]})`;
  }

  return {
    level: cur,
    audit: curAudit,
    evalAudit: evaluateAudit(cur, curAudit),
    fun: curFun,
    shrinkNote,
  };
}

function chooseRole(bucket, totalPlacements) {
  if (bucket === 'OW-INTRO') {
    return totalPlacements < 50 ? 'lesson' : 'exercise';
  }
  return 'exam';
}

function pickRequiredEvents(bucket, eventsHit) {
  const req = ['COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'];
  if (bucket === 'OW-CHAMBER' && eventsHit.includes('PERIMETER_WALL_BOUNCE')) {
    req.push('PERIMETER_WALL_BOUNCE');
  }
  const priority = [
    'CLASH_HEAD_ON',
    'CLASH_PARALLEL',
    'CLASH_CONVERGE',
    'OPAQUE_POCKET_WAKE',
    'SINGLE_GEL_BRAKE_BLACK',
    'SHARED_GEL_STATUE',
    'STATUE_BOUNCE',
  ];
  for (const ev of priority) {
    if (eventsHit.includes(ev) && !req.includes(ev)) {
      req.push(ev);
      if (bucket === 'OW-INTRO' && req.length >= 3) break;
      if (req.length >= 4) break;
    }
  }
  return req;
}

function evaluateAndShrinkCandidate(rawLevel, bucket, stats) {
  const isSwitcheroo = (rawLevel.mode || 'standard') === 'switcheroo';
  stats.simHit++;

  const fast = runSearch(rawLevel, {
    stopOnFirst: false,
    earlyAbortMaxRaw: 1,
    includeEventLog: false,
    maxStates: 40000,
  });
  if (fast.aborted || fast.earlyDiverged || fast.rawSolutions !== 1 || fast.uniqueEffectiveSolutions !== 1) {
    stats.failUniq++;
    return null;
  }
  if (fast.totalPlacements < 24 || fast.totalPlacements > 25000) {
    stats.failSpace++;
    return null;
  }

  if (!fastStrictDualAblation(rawLevel)) {
    stats.failDualAbl++;
    return null;
  }

  let curLevel = { ...rawLevel };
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
  // Iteratively prune any redundant solid (non-colored) internal edge walls
  for (let pass = 0; pass < 3; pass++) {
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
  if (tempAudit.nearMissCount < 6) {
    stats.failNM++;
    return null;
  }

  const evSet = new Set(tempAudit.eventsHit);
  if (!evSet.has('COLOR_WALL_PASS') || !evSet.has('COLOR_WALL_BOUNCE')) return null;

  const ticks = tempAudit.minTicks;
  if (bucket === 'OW-INTRO' && (ticks < 4 || ticks > 5)) return null;
  if (bucket === 'OW-SPLIT') {
    if (ticks < 4 || ticks > 7) return null;
    const specialHits = SPLIT_SPECIAL_EVENTS.filter((e) => evSet.has(e));
    if (specialHits.length < 2) return null;
    const hasClashOrBrake =
      evSet.has('CLASH_HEAD_ON') ||
      evSet.has('CLASH_PARALLEL') ||
      evSet.has('CLASH_CONVERGE') ||
      evSet.has('OPAQUE_POCKET_WAKE') ||
      evSet.has('SINGLE_GEL_BRAKE_BLACK');
    if (!hasClashOrBrake) return null;
  }
  if (bucket === 'OW-CHAMBER' && (ticks < 5 || ticks > 8 || !evSet.has('PERIMETER_WALL_BOUNCE'))) return null;
  if (bucket === 'OW-SW' && (ticks < 4 || ticks > 7)) return null;

  const optAbl = ablateOptics(curLevel);
  if (optAbl.hasGels && optAbl.opaqueWins !== 0) {
    stats.failOpticsAbl++;
    return null;
  }

  curLevel.role = chooseRole(bucket, tempAudit.totalPlacements);
  curLevel.requiredEvents = pickRequiredEvents(bucket, tempAudit.eventsHit);

  const audit = solveLevel(curLevel);
  const evalAudit = evaluateAudit(curLevel, audit);
  if (evalAudit.status !== 'PASS') {
    stats.failEval++;
    return null;
  }

  const fun = evaluateFunMetric(curLevel, { audit });
  if (!fun.hygienePass || fun.isVisuallyForced || fun.hasDecoupledArrow || (fun.localLoopRate ?? 0) >= 0.15) {
    stats.failFun++;
    return null;
  }

  if (isSwitcheroo) {
    if ((fun.solPriorActivePct ?? 0) < 0.3) {
      stats.failPrior++;
      return null;
    }
    if (bucket === 'OW-SW' && (fun.naiveTopKFailClean ?? 0) < 0.6) {
      stats.failTopK++;
      return null;
    }
  } else {
    if ((fun.solPriorPercentile ?? 0) < 0.15) {
      stats.failPrior++;
      return null;
    }
  }

  const shrunk = minimalBoardShrinkPass(curLevel, audit, fun, {
    isSwitcheroo,
    keepSquare: bucket === 'OW-CHAMBER',
    minTopK: bucket === 'OW-SW' ? 0.6 : 0,
  });
  if (shrunk.evalAudit.status !== 'PASS' || !shrunk.fun.hygienePass) return null;
  if (bucket === 'OW-CHAMBER' && shrunk.shrinkNote.includes('1-side crop')) return null;

  const optAblAfter = ablateOptics(shrunk.level);
  if (optAblAfter.hasGels && optAblAfter.opaqueWins !== 0) return null;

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

const COMPACT_2_4 = [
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
];

function makeCompact24Scrap(rng, id, kind, rows, cols) {
  const pool = COMPACT_2_4.filter(([, sh]) => {
    let maxR = 0;
    let maxC = 0;
    for (const [dr, dc] of sh) {
      if (dr > maxR) maxR = dr;
      if (dc > maxC) maxC = dc;
    }
    return maxR + 1 <= rows && maxC + 1 <= cols;
  });
  const [name, shape] = pick(rng, pool);
  return { id: `${id}_${name}`, kind, shape: shape.map(([r, c]) => [r, c]) };
}

function anchorMask(cols, shape, anc) {
  let m = 0;
  const ar = anc[0];
  const ac = anc[1];
  for (let i = 0; i < shape.length; i++) {
    m |= 1 << ((ar + shape[i][0]) * cols + (ac + shape[i][1]));
  }
  return m;
}

function edgeAdjacentMask(rows, cols, ew) {
  const [er, ec, orient] = ew;
  let m = 0;
  if (orient === 'V') {
    if (ec - 1 >= 0) m |= 1 << (er * cols + (ec - 1));
    if (ec < cols) m |= 1 << (er * cols + ec);
  } else {
    if (er - 1 >= 0) m |= 1 << ((er - 1) * cols + ec);
    if (er < rows) m |= 1 << (er * cols + ec);
  }
  return m;
}

/**
 * Exhaustive sweep of pre-filtered active scrap pairs on a Standard 1B board skeleton,
 * testing all 4 (turnA, turnB) combinations when 2 arrows are present.
 * Pre-filtering via 32-bit cell masks guarantees both arrows wake and colored edge(s)
 * are reachable, giving 30-50x higher simHit throughput while preserving exact full solving later.
 */
function sweepStandardSkeleton(proto, bucket, minT, maxT, sweepTurns = false) {
  const { rows, cols, scraps, arrows } = proto;
  const l0 = getLegalScrapAnchors(proto, scraps[0]);
  const l1 = getLegalScrapAnchors(proto, scraps[1]);
  if (l0.length === 0 || l1.length === 0) return [];
  const totalPairs = l0.length * l1.length;
  if (totalPairs < 24 || totalPairs > 500) return [];

  const m0 = l0.map((anc) => anchorMask(cols, scraps[0].shape, anc));
  const m1 = l1.map((anc) => anchorMask(cols, scraps[1].shape, anc));
  const k0 = scraps[0].kind;
  const k1 = scraps[1].kind;

  // Build start-cell masks by arrow color (on 2-arrow boards, both MUST start awake)
  let redStart = 0;
  let blueStart = 0;
  let blackStart = 0;
  for (let i = 0; i < arrows.length; i++) {
    const bit = 1 << (arrows[i].r * cols + arrows[i].c);
    const col = arrows[i].color || 'black';
    if (col === 'red') redStart |= bit;
    else if (col === 'blue') blueStart |= bit;
    else blackStart |= bit;
  }
  const requireAllAwake = arrows.length === 2;

  const coloredEdges = (proto.edgeWalls || []).filter(isColoredEdgeWall);
  const edgeAdjMasks = coloredEdges.map((ew) => ({
    color: ew[3],
    mask: edgeAdjacentMask(rows, cols, ew),
  }));

  // Collect only pairs (i0, i1) where required arrows start awake & colored edges have awake coverage
  const activePairs = [];
  for (let i0 = 0; i0 < l0.length; i0++) {
    const mask0 = m0[i0];
    if (k0 === 'red' && k1 === 'blue' && requireAllAwake) {
      if ((mask0 & (redStart | blackStart)) !== (redStart | blackStart)) continue;
    }
    for (let i1 = 0; i1 < l1.length; i1++) {
      const mask1 = m1[i1];
      let redCov = 0;
      let blueCov = 0;
      let opCov = 0;
      if (k0 === 'red') redCov |= mask0;
      else if (k0 === 'blue') blueCov |= mask0;
      else opCov |= mask0;
      if (k1 === 'red') redCov |= mask1;
      else if (k1 === 'blue') blueCov |= mask1;
      else opCov |= mask1;
      const overlap = redCov & blueCov;
      const awakeRed = redCov | opCov;
      const awakeBlue = blueCov | opCov;
      const awakeBlack = overlap | opCov;

      if (requireAllAwake) {
        if ((awakeRed & redStart) !== redStart) continue;
        if ((awakeBlue & blueStart) !== blueStart) continue;
        if ((awakeBlack & blackStart) !== blackStart) continue;
      } else {
        let woken = 0;
        for (let a = 0; a < arrows.length; a++) {
          const bit = 1 << (arrows[a].r * cols + arrows[a].c);
          const col = arrows[a].color || 'black';
          if (
            (col === 'red' && (awakeRed & bit)) ||
            (col === 'blue' && (awakeBlue & bit)) ||
            (col === 'black' && (awakeBlack & bit))
          ) {
            woken++;
          }
        }
        if (woken < 2) continue;
      }

      let edgesReachable = true;
      for (let e = 0; e < edgeAdjMasks.length; e++) {
        const { color, mask } = edgeAdjMasks[e];
        const passCov = color === 'red' ? awakeRed : awakeBlue;
        if ((passCov & mask) === 0) {
          edgesReachable = false;
          break;
        }
        let bounceCov = 0;
        if (color === 'red') {
          if (blueStart) bounceCov |= awakeBlue;
          if (blackStart) bounceCov |= awakeBlack;
        } else {
          if (redStart) bounceCov |= awakeRed;
          if (blackStart) bounceCov |= awakeBlack;
        }
        if ((bounceCov & mask) === 0) {
          edgesReachable = false;
          break;
        }
      }
      if (!edgesReachable) continue;

      activePairs.push([l0[i0], l1[i1]]);
    }
  }
  if (activePairs.length === 0) return [];

  const needPerWallCheck = coloredEdges.length >= 2;
  const comp = compileLevel(proto);
  const hits = [];
  const seenKey = new Set();

  const turnVariants =
    sweepTurns && arrows.length === 2
      ? [
          ['CW', 'CW'],
          ['CW', 'CCW'],
          ['CCW', 'CW'],
          ['CCW', 'CCW'],
        ]
      : [arrows.map((a) => a.turn)];

  for (let tv = 0; tv < turnVariants.length && hits.length < 3; tv++) {
    const turns = turnVariants[tv];
    const testArrows =
      sweepTurns && arrows.length === 2
        ? [
            { ...arrows[0], turn: turns[0] },
            { ...arrows[1], turn: turns[1] },
          ]
        : arrows;

    for (let p = 0; p < activePairs.length && hits.length < 3; p++) {
      const s = simulateBlink(proto, testArrows, activePairs[p], {
        compiled: comp,
        recordFrames: false,
        recordEventLog: needPerWallCheck,
        skipEventsArray: true,
      });
      if (s.status !== 'SETTLED') continue;
      if (s.ticks < minT || s.ticks > maxT) continue;
      const em = s.eventMask;
      if ((em & EV_COLOR_WALL_PASS) === 0 || (em & EV_COLOR_WALL_BOUNCE) === 0) continue;
      if (bucket === 'OW-CHAMBER' && (em & EV_PERIMETER_WALL_BOUNCE) === 0) continue;
      if ((em & COUP_MASK) === 0) continue;

      if (bucket === 'OW-SPLIT') {
        let sp = 0;
        if (em & EV_CLASH_HEAD_ON) sp++;
        if (em & EV_CLASH_PARALLEL) sp++;
        if (em & EV_CLASH_CONVERGE) sp++;
        if (em & EV_OPAQUE_POCKET_WAKE) sp++;
        if (em & EV_SINGLE_GEL_BRAKE_BLACK) sp++;
        if (em & EV_SHARED_GEL_STATUE) sp++;
        if (sp < 2) continue;
        const hasClashOrBrake =
          (em &
            (EV_CLASH_HEAD_ON |
              EV_CLASH_PARALLEL |
              EV_CLASH_CONVERGE |
              EV_OPAQUE_POCKET_WAKE |
              EV_SINGLE_GEL_BRAKE_BLACK)) !==
          0;
        if (!hasClashOrBrake) continue;
      }

      if (needPerWallCheck) {
        const passedKeys = new Set();
        const bouncedKeys = new Set();
        for (const ev of s.eventLog || []) {
          if (ev.event === 'COLOR_WALL_PASS' && ev.edge) {
            passedKeys.add(edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]));
          } else if (ev.event === 'COLOR_WALL_BOUNCE' && ev.edge) {
            bouncedKeys.add(edgeWallKey(ev.edge[0], ev.edge[1], ev.edge[2]));
          }
        }
        let allHitBoth = true;
        for (const ce of coloredEdges) {
          const k = edgeWallKey(ce[0], ce[1], ce[2]);
          if (!passedKeys.has(k) || !bouncedKeys.has(k)) {
            allHitBoth = false;
            break;
          }
        }
        if (!allHitBoth) continue;
      }

      const finals = s.finalArrows;
      const movedFinals = finals.filter((fa, idx) => fa.r !== testArrows[idx].r || fa.c !== testArrows[idx].c);
      if (movedFinals.length < 2) continue;

      const targetSets = [finals.map((fa) => [fa.r, fa.c])];
      if (testArrows.length === 3 && movedFinals.length >= 2) {
        targetSets.push(movedFinals.slice(0, 2).map((fa) => [fa.r, fa.c]));
      }
      for (const targets of targetSets) {
        const tk = `${turns.join('')}:${targets.map(([r, c]) => `${r},${c}`).sort().join('|')}`;
        if (seenKey.has(tk)) continue;
        seenKey.add(tk);
        hits.push({ ...proto, arrows: testArrows, targets });
        if (hits.length >= 3) break;
      }
    }
  }
  return hits;
}

/**
 * Pick 1-2 deflector cell walls at Manhattan distance 1-2 from the colored wall ew0
 * (never blocking the 2 cells directly straddling ew0) so post-split arrows bend back to interact.
 */
function pickNearDeflectorWalls(rng, rows, cols, ew0, nw) {
  if (nw <= 0) return [];
  const [er, ec, orient] = ew0;
  const isV = orient === 'V';
  const pool = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const dist = isV
        ? Math.abs(r - er) + Math.min(Math.abs(c - (ec - 1)), Math.abs(c - ec))
        : Math.min(Math.abs(r - (er - 1)), Math.abs(r - er)) + Math.abs(c - ec);
      if (dist >= 1 && dist <= 2) pool.push([r, c]);
    }
  }
  if (pool.length < nw) return null;
  const walls = [];
  const ws = new Set();
  for (let i = 0; i < nw; i++) {
    const w = pick(rng, pool);
    const k = `${w[0]},${w[1]}`;
    if (!ws.has(k)) {
      ws.add(k);
      walls.push(w);
    }
  }
  return walls;
}

/**
 * Bucket 1 (OW-INTRO): 3x4/4x3/4x4, 2 arrows (Red+Blue or Red/Blue+Black), 1 colored thin wall,
 * 1-2 gels, 1-2 deflector cell walls (auto-pruned if unused), 4-5 ticks.
 */
function sampleIntroCandidates(rng) {
  const [rows, cols] = pick(rng, [
    [3, 4],
    [4, 3],
    [4, 4],
    [4, 4],
  ]);
  const isV = rng() < 0.5;
  const er = isV ? (rows === 4 ? pick(rng, [1, 2]) : pick(rng, [0, 1, 2])) : 1 + Math.floor(rng() * (rows - 1));
  const ec = isV ? 1 + Math.floor(rng() * (cols - 1)) : cols === 4 ? pick(rng, [1, 2]) : pick(rng, [0, 1, 2]);
  const col0 = rng() < 0.55 ? 'red' : 'blue';
  const opp0 = col0 === 'red' ? 'blue' : 'red';
  const ew0 = [er, ec, isV ? 'V' : 'H', col0];

  const nw = pick(rng, [1, 1, 2, 2]);
  const walls = pickNearDeflectorWalls(rng, rows, cols, ew0, nw);
  if (!walls) return [];
  const ws = new Set(walls.map(([r, c]) => `${r},${c}`));

  const lane0 = laneCellsForEdge(rows, cols, ew0).filter(({ r, c }) => !ws.has(`${r},${c}`));
  const core = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (ws.has(`${r},${c}`)) continue;
      const dist = isV
        ? Math.abs(r - er) + Math.min(Math.abs(c - (ec - 1)), Math.abs(c - ec))
        : Math.min(Math.abs(r - (er - 1)), Math.abs(r - er)) + Math.abs(c - ec);
      if (dist <= 1) core.push([r, c]);
    }
  }
  if (lane0.length < 1 || core.length < 2) return [];

  let pA, dirA;
  if (rng() < 0.85) {
    const la = pick(rng, lane0);
    pA = [la.r, la.c];
    dirA = rng() < 0.9 ? la.dirToward : pickInwardDir(rng, la.r, la.c, rows, cols, false);
  } else {
    pA = pick(rng, core);
    dirA = pickInwardDir(rng, pA[0], pA[1], rows, cols, false);
  }

  let pB, dirB;
  const laneAvailB = lane0.filter(({ r, c }) => r !== pA[0] || c !== pA[1]);
  if (laneAvailB.length > 0 && rng() < 0.72) {
    const lb = pick(rng, laneAvailB);
    pB = [lb.r, lb.c];
    dirB = rng() < 0.85 ? lb.dirToward : pickInwardDir(rng, lb.r, lb.c, rows, cols, false);
  } else {
    const coreAvailB = core.filter(([r, c]) => r !== pA[0] || c !== pA[1]);
    if (coreAvailB.length === 0) return [];
    pB = pick(rng, coreAvailB);
    dirB = pickInwardDir(rng, pB[0], pB[1], rows, cols, false);
  }

  const bColor = col0 === 'red' ? (rng() < 0.65 ? 'blue' : 'black') : rng() < 0.8 ? 'red' : 'black';
  const arrows = [
    { id: 'A', r: pA[0], c: pA[1], dir: dirA, turn: 'CW', color: col0 },
    { id: 'B', r: pB[0], c: pB[1], dir: dirB, turn: 'CW', color: bColor },
  ];

  const scraps =
    rng() < 0.15
      ? [makeCompact24Scrap(rng, 'G1', col0, rows, cols), makeCompact24Scrap(rng, 'O1', 'opaque', rows, cols)]
      : [makeCompact24Scrap(rng, 'R1', 'red', rows, cols), makeCompact24Scrap(rng, 'B1', 'blue', rows, cols)];

  const proto = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exercise',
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

  return sweepStandardSkeleton(proto, 'OW-INTRO', 4, 5, true);
}

/**
 * Bucket 2 (OW-SPLIT): 3x4/4x3/4x4/4x5, 2-3 arrows, 2 gels (red+blue),
 * 1-2 colored walls (+ 0-2 solid internal baffles / 0-2 deflector walls, auto-pruned if unused),
 * lane+core seeding, 4-way turn sweep.
 */
function sampleSplitCandidates(rng) {
  const [rows, cols] = pick(rng, [
    [3, 4],
    [4, 3],
    [4, 4],
    [4, 4],
    [4, 5],
  ]);

  const vr = 1 + Math.floor(rng() * (rows - 1));
  const vc = 1 + Math.floor(rng() * (cols - 1));
  const incident = [
    [vr - 1, vc, 'V'],
    [vr, vc, 'V'],
    [vr, vc - 1, 'H'],
    [vr, vc, 'H'],
  ].filter((e) => isValidEdgeWall(rows, cols, e) && !isPerimeterEdgeWall(rows, cols, e[0], e[1], e[2]));
  if (incident.length < 2) return [];

  const modeRoll = rng();
  const edgeWalls = [];
  const c1 = rng() < 0.5 ? 'red' : 'blue';
  const opp1 = c1 === 'red' ? 'blue' : 'red';
  const e1 = pick(rng, incident);
  const ew1 = [e1[0], e1[1], e1[2], c1];
  const others = incident.filter((e) => e !== e1);
  const intPool = allInternalEdges(rows, cols);
  const usedEdgeKeys = new Set([edgeWallKey(e1[0], e1[1], e1[2])]);

  if (modeRoll < 0.15) {
    // Dual-color L-junction
    const e2 = pick(rng, others);
    edgeWalls.push(ew1, [e2[0], e2[1], e2[2], opp1]);
    usedEdgeKeys.add(edgeWallKey(e2[0], e2[1], e2[2]));
  } else if (modeRoll < 0.65) {
    // 1 colored wall + 1-2 solid internal baffles (pocket/corridor, auto-pruned if unused)
    edgeWalls.push(ew1);
    const numSolid = rng() < 0.55 ? 1 : 2;
    for (let s = 0; s < numSolid; s++) {
      const cand = s === 0 && rng() < 0.6 ? pick(rng, others) : pick(rng, intPool);
      const k = edgeWallKey(cand[0], cand[1], cand[2]);
      if (!usedEdgeKeys.has(k)) {
        usedEdgeKeys.add(k);
        edgeWalls.push([cand[0], cand[1], cand[2]]);
      }
    }
  } else {
    // Clean single colored wall + cell-wall deflectors
    edgeWalls.push(ew1);
  }

  const nw = edgeWalls.length >= 3 ? pick(rng, [0, 0, 1]) : pick(rng, [0, 1, 1, 2]);
  const walls = nw > 0 ? pickNearDeflectorWalls(rng, rows, cols, ew1, nw) : [];
  if (!walls) return [];
  const ws = new Set(walls.map(([r, c]) => `${r},${c}`));

  const lane1 = laneCellsForEdge(rows, cols, ew1).filter(({ r, c }) => !ws.has(`${r},${c}`));
  const core = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (ws.has(`${r},${c}`)) continue;
      if (Math.abs(r - (vr - 0.5)) <= 1.6 && Math.abs(c - (vc - 0.5)) <= 1.6) {
        core.push([r, c]);
      }
    }
  }
  const numArrows = rng() < 0.55 ? 2 : 3;
  if (core.length < numArrows) return [];

  const arrowColors =
    numArrows === 2
      ? rng() < 0.45
        ? [c1, opp1]
        : [c1, 'black']
      : ['red', 'blue', 'black'];

  const usedCells = new Set(ws);
  const arrows = [];
  for (let idx = 0; idx < numArrows; idx++) {
    let r, c, dir;
    const laneAvail = lane1.filter((x) => !usedCells.has(`${x.r},${x.c}`));
    if (idx < 2 && laneAvail.length > 0 && rng() < 0.78) {
      const lp = pick(rng, laneAvail);
      r = lp.r;
      c = lp.c;
      dir = rng() < 0.88 ? lp.dirToward : pickInwardDir(rng, r, c, rows, cols, false);
    } else {
      const avail = core.filter(([cr, cc]) => !usedCells.has(`${cr},${cc}`));
      if (!avail.length) return [];
      [r, c] = pick(rng, avail);
      dir = pickInwardDir(rng, r, c, rows, cols, false);
    }
    usedCells.add(`${r},${c}`);
    arrows.push({
      id: String.fromCharCode(65 + idx),
      r,
      c,
      dir,
      turn: pick(rng, TURNS),
      color: arrowColors[idx],
    });
  }

  const scraps = [
    makeCompact24Scrap(rng, 'R1', 'red', rows, cols),
    makeCompact24Scrap(rng, 'B1', 'blue', rows, cols),
  ];

  const proto = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exam',
    mode: 'standard',
    rows,
    cols,
    blinks: 1,
    walls,
    edgeWalls,
    targets: [],
    arrows,
    scraps,
    requiredEvents: [],
  };

  return sweepStandardSkeleton(proto, 'OW-SPLIT', 4, 7, numArrows === 2);
}

/**
 * Bucket 3a (OW-CHAMBER-STD): Sealed 3x3 or 4x4 clockwork box with 1 colored internal baffle (+ optional 1 solid baffle)
 * and lane-aligned 2 arrows (guaranteed 0 DECOUPLED_ARROW when COUP fires!).
 */
function sampleChamberStdCandidates(rng) {
  const [rows, cols] = rng() < 0.78 ? [4, 4] : [3, 3];
  const edgeWalls = getPerimeterEdgeWalls(rows, cols);
  const intPool = allInternalEdges(rows, cols);
  const chosenEdgeKeys = new Set(edgeWalls.map(([r, c, o]) => edgeWallKey(r, c, o)));

  const e0 = pick(rng, intPool);
  chosenEdgeKeys.add(edgeWallKey(e0[0], e0[1], e0[2]));
  const c0 = pick(rng, ['red', 'blue']);
  const opp0 = c0 === 'red' ? 'blue' : 'red';
  const ew0 = [e0[0], e0[1], e0[2], c0];
  edgeWalls.push(ew0);

  if (rows === 4 && rng() < 0.3) {
    const cand = pick(rng, intPool);
    const k = edgeWallKey(cand[0], cand[1], cand[2]);
    if (!chosenEdgeKeys.has(k)) {
      chosenEdgeKeys.add(k);
      edgeWalls.push([cand[0], cand[1], cand[2]]);
    }
  }

  const arrowColors = rng() < 0.65 ? [c0, opp0] : [c0, 'black'];
  const lane0 = laneCellsForEdge(rows, cols, ew0);
  const usedCells = new Set();
  const arrows = [];
  for (let idx = 0; idx < 2; idx++) {
    let r, c, dir;
    const laneAvail = lane0.filter((x) => !usedCells.has(`${x.r},${x.c}`));
    if (laneAvail.length > 0 && rng() < 0.75) {
      const lp = pick(rng, laneAvail);
      r = lp.r;
      c = lp.c;
      dir = rng() < 0.8 ? lp.dirToward : pick(rng, DIRS);
    } else {
      const cell = pickUniqueCells(rng, rows, cols, 1, usedCells);
      if (!cell) return [];
      [r, c] = cell[0];
      dir = pick(rng, DIRS);
    }
    usedCells.add(`${r},${c}`);
    arrows.push({
      id: String.fromCharCode(65 + idx),
      r,
      c,
      dir,
      turn: pick(rng, TURNS),
      color: arrowColors[idx],
    });
  }

  const scraps = [];
  if (rows === 3) {
    const s2Pool = [
      ['H2', SHAPES.H2],
      ['V2', SHAPES.V2],
    ];
    const [n1, sh1] = pick(rng, s2Pool);
    const [n2, sh2] = pick(rng, s2Pool);
    scraps.push({ id: `R1_${n1}`, kind: 'red', shape: sh1.map(([r, c]) => [r, c]) });
    scraps.push({ id: `B1_${n2}`, kind: 'blue', shape: sh2.map(([r, c]) => [r, c]) });
  } else {
    scraps.push(makeScrap(rng, 'R1', 'red', rows, cols, true));
    scraps.push(makeScrap(rng, 'B1', 'blue', rows, cols, true));
  }

  const proto = {
    id: 'tmp',
    chapter: 4,
    title: 'Tmp',
    role: 'exam',
    mode: 'standard',
    rows,
    cols,
    blinks: 1,
    walls: [],
    edgeWalls,
    targets: [],
    arrows,
    scraps,
    requiredEvents: [],
  };

  return sweepStandardSkeleton(proto, 'OW-CHAMBER', 5, 8);
}

/**
 * Bucket 3b & 4 (OW-CHAMBER-SW & OW-SW): Multi-topology Optics Switcheroo.
 */
function sampleSwitcherooCandidate(rng, bucket) {
  const sealed = bucket === 'OW-CHAMBER';
  const [rows, cols] = sealed
    ? pick(rng, [
        [3, 3],
        [4, 4],
      ])
    : pick(rng, [
        [3, 4],
        [4, 3],
        [4, 4],
      ]);

  const numArrows = rows * cols <= 9 ? 2 : pick(rng, [2, 3]);
  const numWalls = sealed ? 0 : rng() < 0.7 ? 0 : 1;
  const numColorEdges = pick(rng, [1, 2]);
  const tiny = rows * cols <= 12 || sealed;

  const scraps = [];
  const gelKinds = ['red', 'blue'];
  for (let i = 0; i < gelKinds.length; i++) {
    const s = makeScrap(rng, gelKinds[i] === 'red' ? 'R1' : 'B1', gelKinds[i], rows, cols, tiny);
    const leg = getLegalScrapAnchors({ rows, cols }, s);
    if (!leg.length) return null;
    s.pinnedAt = pick(rng, leg);
    scraps.push(s);
  }

  const edgeWalls = sealed ? getPerimeterEdgeWalls(rows, cols) : [];
  const intPool = allInternalEdges(rows, cols);
  const chosenEdgeKeys = new Set(edgeWalls.map(([r, c, o]) => edgeWallKey(r, c, o)));
  const wallColors = [];
  const coloredEdgesOnly = [];
  for (let i = 0; i < numColorEdges; i++) {
    let e = null;
    for (let tries = 0; tries < 10; tries++) {
      const cand = pick(rng, intPool);
      const k = edgeWallKey(cand[0], cand[1], cand[2]);
      if (!chosenEdgeKeys.has(k)) {
        chosenEdgeKeys.add(k);
        e = cand;
        break;
      }
    }
    if (!e) return null;
    const col = i === 0 ? pick(rng, ['red', 'blue']) : wallColors[0] === 'red' ? 'blue' : 'red';
    wallColors.push(col);
    const ew = [e[0], e[1], e[2], col];
    edgeWalls.push(ew);
    coloredEdgesOnly.push(ew);
  }

  const walls = numWalls > 0 ? pickUniqueCells(rng, rows, cols, numWalls) : [];
  if (!walls) return null;
  const wallSet = new Set(walls.map(([r, c]) => `${r},${c}`));

  const { grid } = computeVisibilityGrid(rows, cols, scraps, null);

  const c0 = wallColors[0];
  const opp0 = c0 === 'red' ? 'blue' : 'red';
  const arrowColors =
    numArrows === 2
      ? rng() < 0.7
        ? [c0, opp0]
        : [c0, 'black']
      : rng() < 0.65
        ? ['red', 'blue', 'black']
        : [c0, opp0, pick(rng, ['red', 'blue'])];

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
  if (awakeByColor[c0].length === 0) return null;

  const lane0 = laneCellsForEdge(rows, cols, coloredEdgesOnly[0]).filter(({ r, c }) => !wallSet.has(`${r},${c}`));
  const laneDirMap = new Map(lane0.map(({ r, c, dirToward }) => [`${r},${c}`, dirToward]));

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
  const minT = sealed ? 5 : 4;
  const maxT = sealed ? 8 : 7;

  for (let trial = 0; trial < 18; trial++) {
    const used = new Set();
    const placedArrows = [];
    let ok = true;
    for (let idx = 0; idx < numArrows; idx++) {
      const col = arrowColors[idx];
      const basePool = awakeByColor[col].length > 0 && rng() < 0.85 ? awakeByColor[col] : allFree;
      const laneAwake = basePool.filter(([r, c]) => !used.has(`${r},${c}`) && laneDirMap.has(`${r},${c}`));
      const pool =
        idx < 2 && laneAwake.length > 0 && rng() < 0.65
          ? laneAwake
          : basePool.filter(([r, c]) => !used.has(`${r},${c}`));
      if (pool.length === 0) {
        ok = false;
        break;
      }
      const [r, c] = pick(rng, pool);
      used.add(`${r},${c}`);
      const laneDir = laneDirMap.get(`${r},${c}`);
      const dir = laneDir && rng() < 0.7 ? laneDir : pickInwardDir(rng, r, c, rows, cols, sealed);
      placedArrows.push({
        id: `A${idx + 1}`,
        r,
        c,
        dir,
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

    if (sim.status !== 'SETTLED') continue;
    if (sim.ticks < minT || sim.ticks > maxT) continue;

    const em = sim.eventMask;
    if ((em & EV_COLOR_WALL_PASS) === 0 || (em & EV_COLOR_WALL_BOUNCE) === 0) continue;
    if (sealed && (em & EV_PERIMETER_WALL_BOUNCE) === 0) continue;

    const startSet = new Set(placedArrows.map((a) => `${a.r},${a.c}`));
    const finals = sim.finalArrows;
    const validTargets = finals.filter((fa) => !startSet.has(`${fa.r},${fa.c}`));
    if (validTargets.length < 2) continue;

    const targets = validTargets.map((fa) => [fa.r, fa.c]);
    const trayArrows = placedArrows.map(({ id, dir, turn, color }) => ({ id, dir, turn, color }));
    const out = { ...proto, targets, trayArrows };
    if (getLegalArrowCells(out).length < trayArrows.length) continue;
    return out;
  }

  return null;
}

/**
 * Color-swap invariant structural key so red<->blue mirror twins are never duplicated.
 */
function structuralKey(level) {
  const ewCoords = [...(level.edgeWalls || [])]
    .filter((e) => !isPerimeterEdgeWall(level.rows, level.cols, e[0], e[1], e[2]) || isColoredEdgeWall(e))
    .map((e) => `${e[0]},${e[1]},${e[2]},${e[3] ? 'C' : 'B'}`)
    .sort()
    .join(';');
  const sc = (level.scraps || []).map((s) => `${s.shape.length}`).sort().join(',');
  const tg = (level.targets || []).map(([r, c]) => `${r},${c}`).sort().join(';');
  return `${level.mode}:${level.rows}x${level.cols}:${ewCoords}:${sc}:${tg}`;
}

function scoreCandidate(entry, bucket) {
  const { audit, fun, level } = entry;
  const evSet = new Set(audit.eventsHit);
  let score = 0;
  score += Math.max(0, 20 - level.rows * level.cols) * 2.5;
  const prior = level.mode === 'switcheroo' ? fun.solPriorActivePct : fun.solPriorPercentile;
  score += Math.min(0.6, prior ?? 0) * 30;
  score += Math.min(40, audit.nearMissCount) * 0.4;
  score += (fun.naiveTopKFailClean ?? 0) * 15;
  if (fun.hasCrossColorCoupling) score += 14;
  if (evSet.has('CLASH_HEAD_ON') || evSet.has('CLASH_PARALLEL') || evSet.has('CLASH_CONVERGE')) score += 20;
  if (evSet.has('OPAQUE_POCKET_WAKE')) score += 10;
  if (evSet.has('SINGLE_GEL_BRAKE_BLACK')) score += 9;
  if (evSet.has('SHARED_GEL_STATUE')) score += 6;
  if ((level.walls || []).length === 0) score += 6;
  score -= (fun.localLoopRate ?? 0) * 50;
  const colors = new Set((level.edgeWalls || []).filter(isColoredEdgeWall).map((e) => e[3]));
  if (bucket !== 'OW-INTRO' && colors.size === 2) score += 12;
  if (bucket === 'OW-SW' && evSet.has('STATUE_BOUNCE')) score += 8;
  return score;
}

function mineBucket(bucket, targetCount, maxAttempts, seed, sampler, label, globalMetricSigs = new Set()) {
  const rng = mulberry32(seed);
  const found = [];
  const seenKeys = new Set();
  const poolTarget =
    bucket === 'OW-INTRO' || bucket === 'OW-SPLIT' ? targetCount + 1 : targetCount * 4;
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
  };

  for (let attempt = 0; attempt < maxAttempts && found.length < poolTarget; attempt++) {
    const rawList = sampler(rng);
    for (const raw of rawList) {
      if (found.length >= poolTarget) break;
      const evaluated = evaluateAndShrinkCandidate(raw, bucket, stats);
      if (!evaluated) continue;

      const sk = structuralKey(evaluated.level);
      if (seenKeys.has(sk)) continue;
      const metricSig = `${evaluated.level.mode}:${Math.min(evaluated.level.rows, evaluated.level.cols)}x${Math.max(evaluated.level.rows, evaluated.level.cols)}:${evaluated.audit.totalPlacements}:${evaluated.audit.nearMissCount}:${evaluated.audit.minTicks}:${[...evaluated.audit.eventsHit].sort().join(',')}`;
      if (globalMetricSigs.has(metricSig)) continue;
      seenKeys.add(sk);

      found.push({
        ...evaluated,
        bucket,
        metricSig,
        score: scoreCandidate(evaluated, bucket),
      });
    }
  }

  found.sort((a, b) => b.score - a.score);

  const selected = [];
  const usedSignatures = new Set();
  const usedMetricSigs = new Set(globalMetricSigs);
  for (const item of found) {
    if (selected.length >= targetCount) break;
    if (usedMetricSigs.has(item.metricSig)) continue;
    const cwColors = [...new Set((item.level.edgeWalls || []).filter(isColoredEdgeWall).map((e) => e[3]))]
      .sort()
      .join('+');
    const divSig = `${item.level.mode}:${item.level.rows}x${item.level.cols}:${cwColors}:${item.audit.minTicks}`;
    if (usedSignatures.has(divSig) && found.length > targetCount * 1.5) continue;
    usedMetricSigs.add(item.metricSig);
    globalMetricSigs.add(item.metricSig);
    usedSignatures.add(divSig);
    selected.push(item);
  }
  for (const item of found) {
    if (selected.length >= targetCount) break;
    if (selected.includes(item)) continue;
    if (usedMetricSigs.has(item.metricSig)) continue;
    usedMetricSigs.add(item.metricSig);
    globalMetricSigs.add(item.metricSig);
    selected.push(item);
  }

  console.log(
    `[${label}] found=${found.length} sel=${selected.length} | simHit=${stats.simHit} uniq=${stats.failUniq} sp=${stats.failSpace} dual=${stats.failDualAbl} door=${stats.failTargetDoor} red=${stats.failRedundant} nm=${stats.failNM} opt=${stats.failOpticsAbl} eval=${stats.failEval} fun=${stats.failFun} pr=${stats.failPrior} topK=${stats.failTopK}`
  );
  return selected;
}

function buildIntentText(bucket, level, audit) {
  const cw = (level.edgeWalls || []).filter(isColoredEdgeWall);
  const cols = [...new Set(cw.map((e) => e[3]))].join('/');
  const evs = audit.eventsHit.filter((e) => !['WALL_BOUNCE', 'EDGE_WALL_BOUNCE'].includes(e)).slice(0, 4);
  if (bucket === 'OW-INTRO') {
    return `Crisp ${cols} thin-wall split (${evs.join(' + ')}) on ${level.rows}×${level.cols}.`;
  }
  if (bucket === 'OW-SPLIT') {
    return `Cross-color ${cols} thin-wall split coupled with ${evs.join(' + ')}.`;
  }
  if (bucket === 'OW-CHAMBER') {
    return `Sealed ${level.rows}×${level.cols} clockwork box split by ${cols} internal baffle(s) (${evs.join(' + ')}).`;
  }
  return `Multi-topology Switcheroo where mixed-color darts read different mazes across ${cols} thin wall(s) (${evs.join(' + ')}).`;
}

function main() {
  const t0 = performance.now();
  const globalMetricSigs = new Set();
  const intro = mineBucket('OW-INTRO', 3, 5500000, 20270501, (rng) => sampleIntroCandidates(rng), 'OW-INTRO', globalMetricSigs);
  const split = mineBucket('OW-SPLIT', 4, 9500000, 20270502, (rng) => sampleSplitCandidates(rng), 'OW-SPLIT', globalMetricSigs);
  const chamberStd = mineBucket('OW-CHAMBER', 2, 120000, 20270403, (rng) => sampleChamberStdCandidates(rng), 'OW-CHAMBER-STD', globalMetricSigs);
  const chamberSw = mineBucket('OW-CHAMBER', 2, 60000, 20270105, (rng) => [sampleSwitcherooCandidate(rng, 'OW-CHAMBER')].filter(Boolean), 'OW-CHAMBER-SW', globalMetricSigs);
  const sw = mineBucket('OW-SW', 3, 240000, 20270106, (rng) => [sampleSwitcherooCandidate(rng, 'OW-SW')].filter(Boolean), 'OW-SW', globalMetricSigs);

  const all = [...intro, ...split, ...chamberStd, ...chamberSw, ...sw];
  const usedTitles = new Set(CAMPAIGN_TITLES);
  const bucketCounters = {};
  const finalLevels = [];
  const metaRows = [];

  for (const item of all) {
    const b = item.bucket;
    bucketCounters[b] = (bucketCounters[b] || 0) + 1;
    const idx = bucketCounters[b];
    const pool = TITLE_POOLS[b];
    let title = null;
    for (const t of pool) {
      if (t.length <= 12 && !usedTitles.has(t.toLowerCase())) {
        title = t;
        usedTitles.add(t.toLowerCase());
        break;
      }
    }
    if (!title) throw new Error(`Ran out of unique titles for bucket ${b}`);

    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const prefix = b.toLowerCase();
    const id = `${prefix}-${String(idx).padStart(2, '0')}-${slug}`;

    const clean = {
      id,
      chapter: 4,
      title,
      role: item.level.role,
      mode: item.level.mode,
      rows: item.level.rows,
      cols: item.level.cols,
      blinks: item.level.blinks,
      walls: item.level.walls,
      edgeWalls: item.level.edgeWalls,
      targets: item.level.targets,
      ...(item.level.mode === 'standard' ? { arrows: item.level.arrows } : {}),
      scraps: item.level.scraps,
      ...(item.level.mode === 'switcheroo' ? { trayArrows: item.level.trayArrows } : {}),
      intent: buildIntentText(b, item.level, item.audit),
      requiredEvents: item.level.requiredEvents,
      _opticWalls: {
        bucket: b,
        shrinkNote: item.shrinkNote,
      },
    };

    finalLevels.push(clean);
    metaRows.push({
      bucket: b,
      id,
      title,
      mode: clean.mode,
      grid: `${clean.rows}×${clean.cols}`,
      shrinkNote: item.shrinkNote,
      audit: item.audit,
      fun: item.fun,
    });
  }

  const outPath = path.join(ROOT_DIR, 'src/levels/optic_wall_candidates.json');
  fs.writeFileSync(outPath, JSON.stringify(finalLevels, null, 2) + '\n', 'utf8');
  const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
  console.log(`\nWrote ${finalLevels.length} verified candidates to ${outPath} in ${elapsed}s\n`);

  for (const m of metaRows) {
    const a = m.audit;
    const f = m.fun;
    const prior =
      m.mode === 'switcheroo'
        ? `act=${(f.solPriorActivePct * 100).toFixed(0)}%`
        : `pr=${(f.solPriorPercentile * 100).toFixed(0)}%`;
    const topK = `${(f.naiveTopKFailClean * 100).toFixed(0)}%`;
    const da = a.coloredEdgeWallAudit.results
      .map((r) => `${r.edge[3][0].toUpperCase()}(rm:${r.removeRawSolutions},sol:${r.solidifyRawSolutions})`)
      .join(' ');
    console.log(
      `${m.bucket.padEnd(10)} | ${m.id.padEnd(24)} | ${m.title.padEnd(10)} | ${m.mode.slice(0, 3)} | ${m.shrinkNote.padEnd(36)} | |S|=${String(a.totalPlacements).padStart(4)} nm=${String(a.nearMissCount).padStart(3)} ${prior.padEnd(8)} topK=${topK.padEnd(4)} t=${a.minTicks} | xCol=${f.hasCrossColorCoupling} | ${da} | ${a.eventsHit.filter((e) => !['WALL_BOUNCE', 'EDGE_WALL_BOUNCE'].includes(e)).join(',')}`
    );
  }
}

main();
