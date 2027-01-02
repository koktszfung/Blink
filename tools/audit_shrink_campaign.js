#!/usr/bin/env node
/**
 * BLINK— Non-Destructive Shrink Audit of All 80 Campaign Levels
 *
 * Audits every level in src/levels/campaign.json to identify outer rows/columns
 * that can be cropped WITHOUT affecting puzzle design.
 *
 * Classifications:
 *   - SAFE-SHRINK:    Passes ALL strict uniqueness, event, ablation, hygiene,
 *                     symmetry, and red-herring preservation gates.
 *   - BORDERLINE:     Passes raw=1, eff=1, 0 WARN, same events/ticks/ablations/symmetry,
 *                     but alters red-herring metrics (NM, density, wakeExact, VFTrap,
 *                     prior, loop rate, or Switcheroo lit-statue cells).
 *   - TIGHT / LOCKED: Already minimal against winning trace, symmetry, or sealed perimeter,
 *                     or cropping breaks uniqueness/events/ablations.
 *
 * Outputs ONLY SAFE-SHRINK levels to src/levels/campaign_shrunk_preview.json
 * (never modifies src/levels/campaign.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisibilityGrid,
  edgeWallKey,
  getPerimeterEdgeWalls,
  isColoredEdgeWall,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  isValidEdgeWall,
  simulateLevel,
} from '../src/engine.js';
import {
  auditInternalEdgeWalls,
  evaluateAudit,
  getLegalScrapAnchors,
  isMonochromeOpaqueStandard,
  solveLevel,
} from '../src/solver_core.js';
import { evaluateFunMetric } from './eval_fun_metric.js';
import { ablateCCW, ablateKeyhole, verifyGeometricSymmetry } from './expansion_audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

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

function cropLevel(level, top, bottom, left, right) {
  const { rows, cols } = level;
  const newRows = rows - top - bottom;
  const newCols = cols - left - right;
  if (newRows < 2 || newCols < 2) return null;
  if ((level.blinks || 1) === 2 && newRows === 3 && newCols === 3) return null;

  const sealed = isPerimeterSealed(level);
  const dr = -top;
  const dc = -left;

  const walls = (level.walls || []).map(([r, c]) => [r + dr, c + dc]);
  for (const [r, c] of walls) {
    if (r < 0 || r >= newRows || c < 0 || c >= newCols) return null;
  }

  const targets = (level.targets || []).map(([r, c]) => [r + dr, c + dc]);
  for (const [r, c] of targets) {
    if (r < 0 || r >= newRows || c < 0 || c >= newCols) return null;
  }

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
    const shifted = ew.length >= 4 ? [nr, nc, orient, ew[3]] : [nr, nc, orient];
    if (!isValidEdgeWall(newRows, newCols, shifted)) return null;
    edgeWalls.push(shifted);
  }

  const out = {
    ...level,
    rows: newRows,
    cols: newCols,
    walls,
    ...(edgeWalls.length > 0 || level.edgeWalls ? { edgeWalls } : {}),
    targets,
  };

  if ((level.mode || 'standard') === 'standard') {
    out.arrows = (level.arrows || []).map((a) => ({ ...a, r: a.r + dr, c: a.c + dc }));
    for (const a of out.arrows) {
      if (a.r < 0 || a.r >= newRows || a.c < 0 || a.c >= newCols) return null;
    }
    out.scraps = (level.scraps || []).map((s) => ({ ...s, shape: s.shape.map(([r, c]) => [r, c]) }));
  } else {
    out.trayArrows = (level.trayArrows || []).map((a) => ({ ...a }));
    out.scraps = (level.scraps || []).map((s) => {
      const next = { ...s, shape: s.shape.map(([r, c]) => [r, c]) };
      if (s.pinnedAt) {
        next.pinnedAt = [s.pinnedAt[0] + dr, s.pinnedAt[1] + dc];
        for (const [sr, sc] of next.shape) {
          const rr = next.pinnedAt[0] + sr;
          const cc = next.pinnedAt[1] + sc;
          if (rr < 0 || rr >= newRows || cc < 0 || cc >= newCols) return null;
        }
      }
      return next;
    });
  }

  for (const s of out.scraps || []) {
    if (getLegalScrapAnchors(out, s).length === 0) return null;
  }

  return out;
}

/**
 * Determine whether the winning solution breaks the level's geometric symmetry.
 */
function computeBreaksSymmetry(level, sol, symmetryClass) {
  if (!sol || symmetryClass === 'NONE') return false;
  const { rows, cols } = level;
  const mode = level.mode || 'standard';

  const makeTransform = (sym) => {
    if (sym === 'LR') {
      return { cell: (r, c) => [r, cols - 1 - c], dir: { U: 'U', D: 'D', L: 'R', R: 'L' } };
    }
    if (sym === 'TB') {
      return { cell: (r, c) => [rows - 1 - r, c], dir: { U: 'D', D: 'U', L: 'L', R: 'R' } };
    }
    if (sym === 'ROT180') {
      return { cell: (r, c) => [rows - 1 - r, cols - 1 - c], dir: { U: 'D', D: 'U', L: 'R', R: 'L' } };
    }
    if (sym === 'ROT90') {
      return { cell: (r, c) => [c, rows - 1 - r], dir: { U: 'R', R: 'D', D: 'L', L: 'U' } };
    }
    return null;
  };

  const T = makeTransform(symmetryClass);
  if (!T) return false;

  if (mode === 'standard') {
    const scraps = level.scraps || [];
    for (const anchors of sol.blinkPlacements || []) {
      const cellsA = new Set();
      const cellsB = new Set();
      scraps.forEach((s, i) => {
        const anc = anchors[i];
        if (!anc) return;
        for (const [dr, dc] of s.shape) {
          const r = anc[0] + dr;
          const c = anc[1] + dc;
          cellsA.add(`${r},${c}`);
          const [tr, tc] = T.cell(r, c);
          cellsB.add(`${tr},${tc}`);
        }
      });
      if (cellsA.size !== cellsB.size) return true;
      for (const k of cellsA) if (!cellsB.has(k)) return true;
    }
    return false;
  }

  // Switcheroo
  const aA = new Set((sol.placedArrows || []).map((a) => `${a.r},${a.c},${a.dir}`));
  const aB = new Set((sol.placedArrows || []).map((a) => `${T.cell(a.r, a.c).join(',')},${T.dir[a.dir]}`));
  if (aA.size !== aB.size) return true;
  for (const k of aA) if (!aB.has(k)) return true;
  return false;
}

/**
 * Count Switcheroo plausible lit-statue cells (uncovered non-wall, non-target cells
 * orthogonally adjacent to a pinned scrap or target) and total lit legal cells.
 */
function countSwitcherooLitStatueCells(level) {
  if ((level.mode || 'standard') !== 'switcheroo') return { plausibleLit: null, totalLit: null };
  const { rows, cols } = level;
  const scraps = level.scraps || [];
  const { grid } = computeVisibilityGrid(rows, cols, scraps, scraps.map((s) => s.pinnedAt ?? null));
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));

  let totalLit = 0;
  let plausibleLit = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (wallSet.has(k) || targetSet.has(k)) continue;
      if (grid[r][c].scrapCount === 0) {
        totalLit++;
        let adj = false;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) {
            if (grid[nr][nc].scrapCount > 0 || targetSet.has(`${nr},${nc}`)) {
              adj = true;
              break;
            }
          }
        }
        if (adj) plausibleLit++;
      }
    }
  }
  return { plausibleLit, totalLit };
}

function measureLevel(level) {
  const audit = solveLevel(level);
  const evalRes = evaluateAudit(level, audit);
  const fun = evaluateFunMetric(level, { audit });
  const sol = audit.intendedSolutions[0] || audit.effectiveSolutions[0] || null;
  const sym = verifyGeometricSymmetry(level);
  const breaksSymmetry = computeBreaksSymmetry(level, sol, fun.symmetryClass);
  const ccw = ablateCCW(level);
  const keyhole = ablateKeyhole(level);
  const internalEw = auditInternalEdgeWalls(level, { baseResult: audit });
  const swLit = countSwitcherooLitStatueCells(level);
  const isMonoStd1B = isMonochromeOpaqueStandard(level) && (level.blinks || 1) === 1;

  return {
    level,
    audit,
    evalRes,
    fun,
    sol,
    sym,
    breaksSymmetry,
    ccw,
    keyhole,
    internalEw,
    swLit,
    isMonoStd1B,
  };
}

function formatCropTag(top, bottom, left, right) {
  const parts = [];
  if (top > 0) parts.push(top === 1 ? 'T' : `T${top}`);
  if (bottom > 0) parts.push(bottom === 1 ? 'B' : `B${bottom}`);
  if (left > 0) parts.push(left === 1 ? 'L' : `L${left}`);
  if (right > 0) parts.push(right === 1 ? 'R' : `R${right}`);
  return parts.join('+');
}

function enumerateValidCropTuples(level, bounds, symmetries, sealed) {
  const maxT = Math.max(0, bounds.minR);
  const maxB = Math.max(0, level.rows - 1 - bounds.maxR);
  const maxL = Math.max(0, bounds.minC);
  const maxR = Math.max(0, level.cols - 1 - bounds.maxC);

  const symLR = symmetries.includes('LR');
  const symTB = symmetries.includes('TB');
  const symRot180 = symmetries.includes('ROT180');
  const symRot90 = symmetries.includes('ROT90');

  const tuples = [];
  for (let t = 0; t <= maxT; t++) {
    for (let b = 0; b <= maxB; b++) {
      for (let l = 0; l <= maxL; l++) {
        for (let r = 0; r <= maxR; r++) {
          if (t === 0 && b === 0 && l === 0 && r === 0) continue;

          // Symmetry protection
          if (symRot90 && !(t === b && b === l && l === r)) continue;
          if (symRot180 && (t !== b || l !== r)) continue;
          if (symLR && l !== r) continue;
          if (symTB && t !== b) continue;

          // Sealed-box: outer ring of cells must be completely empty & unused on any cropped side
          // (Already guaranteed by t <= maxT, b <= maxB, l <= maxL, r <= maxR;
          // additionally require full ring if sealed AND square-symmetric, handled above).
          // Enforce: if sealed and cropping only part of ring, check no non-empty cell was touched
          // (bounds already covers walls, targets, arrows, pinned scraps, winning scraps, visited path, internal edges).
          if (sealed) {
            // For sealed boxes, prompt says: "test shifting outer solid border wall(s) inward 1 unit ONLY if the outer ring of cells is completely empty and unused"
            // Check whether full outer ring is empty if cropping all 4, or if any side is empty
            // Wait: literally "outer ring of cells is completely empty and unused" -> check full outer ring!
            const ringDepth = Math.min(maxT, maxB, maxL, maxR);
            if (ringDepth === 0) continue;
            if (!(t === b && b === l && l === r && t <= ringDepth)) continue;
          }

          const newRows = level.rows - t - b;
          const newCols = level.cols - l - r;
          if (newRows < 2 || newCols < 2) continue;
          if ((level.blinks || 1) === 2 && newRows === 3 && newCols === 3) continue;

          tuples.push({ t, b, l, r, area: newRows * newCols });
        }
      }
    }
  }

  // Sort smallest area first
  tuples.sort((a, b) => a.area - b.area || (a.t + a.b + a.l + a.r) - (b.t + b.b + b.l + b.r));
  return tuples;
}

function compareCrop(orig, cand) {
  const mode = orig.level.mode || 'standard';
  const blinks = orig.level.blinks || 1;
  const hardFails = [];
  const borderlineReasons = [];

  // 1. Uniqueness & solver status
  if (cand.audit.rawSolutions !== 1 || cand.audit.uniqueEffectiveSolutions !== 1) {
    hardFails.push(`sols=${cand.audit.rawSolutions}/${cand.audit.uniqueEffectiveSolutions}`);
  }
  if (cand.evalRes.status !== 'PASS' || cand.evalRes.warnings.length > 0) {
    hardFails.push(`status=${cand.evalRes.status}(${cand.evalRes.warnings.join(',')})`);
  }

  // 2. Identical eventsHit, minTicks, symmetryClass, breaksSymmetry
  const origEv = [...orig.audit.eventsHit].sort().join(',');
  const candEv = [...cand.audit.eventsHit].sort().join(',');
  if (origEv !== candEv) hardFails.push('eventsHit changed');
  if (orig.audit.minTicks !== cand.audit.minTicks) {
    hardFails.push(`minTicks ${orig.audit.minTicks}→${cand.audit.minTicks}`);
  }
  if (orig.fun.symmetryClass !== cand.fun.symmetryClass) {
    hardFails.push(`sym ${orig.fun.symmetryClass}→${cand.fun.symmetryClass}`);
  }
  if (orig.breaksSymmetry !== cand.breaksSymmetry) {
    hardFails.push(`breaksSym ${orig.breaksSymmetry}→${cand.breaksSymmetry}`);
  }

  // 3. Identical ablation outcomes
  if (orig.audit.requiresOverlap !== cand.audit.requiresOverlap) hardFails.push('OVERLAP_REQUIRED changed');
  if (orig.keyhole.essential !== cand.keyhole.essential || (orig.keyhole.solidWins === 0) !== (cand.keyhole.solidWins === 0)) {
    hardFails.push('keyholeAblation changed');
  }
  if (orig.ccw.allEssential !== cand.ccw.allEssential) hardFails.push('ccwAblation changed');
  if (orig.audit.bypassesMultiBlink !== cand.audit.bypassesMultiBlink) hardFails.push('bypassesMultiBlink changed');
  if (orig.audit.requiresMultiBlink !== cand.audit.requiresMultiBlink) hardFails.push('requiresMultiBlink changed');
  if (orig.audit.hasDeadDumpOverlap !== cand.audit.hasDeadDumpOverlap) hardFails.push('hasDeadDumpOverlap changed');
  if (orig.internalEw.allLoadBearing !== cand.internalEw.allLoadBearing) {
    hardFails.push('auditInternalEdgeWalls changed');
  }

  // 4. Identical hygiene flags
  if (orig.fun.hasDecoupledArrow !== cand.fun.hasDecoupledArrow) hardFails.push('hasDecoupledArrow changed');
  if (orig.fun.isVisuallyForced !== cand.fun.isVisuallyForced) hardFails.push('isVisuallyForced changed');
  if (orig.fun.isFrontLoadedMopUp !== cand.fun.isFrontLoadedMopUp) hardFails.push('isFrontLoadedMopUp changed');
  if (blinks === 2 && (cand.fun.b2PayoffRatio ?? 0) < (orig.fun.b2PayoffRatio ?? 0) - 1e-9) {
    hardFails.push(`b2PayoffRatio ${(orig.fun.b2PayoffRatio ?? 0).toFixed(2)}→${(cand.fun.b2PayoffRatio ?? 0).toFixed(2)}`);
  }
  if (orig.fun.hygieneFlags.join(',') !== cand.fun.hygieneFlags.join(',')) {
    hardFails.push(`hygieneFlags [${orig.fun.hygieneFlags.join(',')}]→[${cand.fun.hygieneFlags.join(',')}]`);
  }

  if (hardFails.length > 0) {
    return { classification: 'REJECT', hardFails, borderlineReasons };
  }

  // 5. Red-herring preservation (distinguishes SAFE-SHRINK vs BORDERLINE)
  const origNM = orig.audit.nearMissCount;
  const candNM = cand.audit.nearMissCount;
  const nmOk = candNM >= origNM || (candNM >= 0.85 * origNM && candNM >= 12);
  if (!nmOk) {
    borderlineReasons.push(`NM ${origNM}→${candNM}`);
  }
  if (cand.fun.trapDensity < orig.fun.trapDensity - 1e-9) {
    borderlineReasons.push(
      `NM/|S| ${(orig.fun.trapDensity * 100).toFixed(1)}%→${(cand.fun.trapDensity * 100).toFixed(1)}%`
    );
  }

  // wakeExactWinSet (Std 1B mono)
  if (orig.isMonoStd1B && orig.fun.wakeExactWinSet !== null) {
    const ow = orig.fun.wakeExactWinSet;
    const cw = cand.fun.wakeExactWinSet;
    const wakeOk = cw >= 0.85 * ow || cw >= 6;
    if (!wakeOk) {
      borderlineReasons.push(`wakeExact ${ow}→${cw}`);
    }
  }

  // visualFitTrapCount (Std 1B)
  if (mode === 'standard' && blinks === 1 && orig.fun.visualFitTrapCount !== null) {
    if ((cand.fun.visualFitTrapCount ?? 0) < orig.fun.visualFitTrapCount) {
      borderlineReasons.push(`vfTrap ${orig.fun.visualFitTrapCount}→${cand.fun.visualFitTrapCount}`);
    }
  }

  // solPriorPercentile / solPriorActivePct: drop <= 0.03
  if (mode === 'switcheroo') {
    const op = orig.fun.solPriorActivePct ?? 0;
    const cp = cand.fun.solPriorActivePct ?? 0;
    if (op - cp > 0.03 + 1e-9) {
      borderlineReasons.push(`actPrior ${(op * 100).toFixed(1)}%→${(cp * 100).toFixed(1)}%`);
    }
    // Check Switcheroo plausible lit-statue cells preservation
    if (cand.swLit.plausibleLit < orig.swLit.plausibleLit) {
      borderlineReasons.push(`litStatueCells ${orig.swLit.plausibleLit}→${cand.swLit.plausibleLit}`);
    }
  } else if (blinks === 1) {
    const op = orig.fun.solPriorPercentile ?? 0;
    const cp = cand.fun.solPriorPercentile ?? 0;
    if (op - cp > 0.03 + 1e-9) {
      borderlineReasons.push(`prior ${(op * 100).toFixed(1)}%→${(cp * 100).toFixed(1)}%`);
    }
  }

  // localLoopRate increase <= 0.02
  const origLR = orig.fun.localLoopRate ?? 0;
  const candLR = cand.fun.localLoopRate ?? 0;
  if (candLR - origLR > 0.02 + 1e-9) {
    borderlineReasons.push(`localLoop ${(origLR * 100).toFixed(1)}%→${(candLR * 100).toFixed(1)}%`);
  }

  if (borderlineReasons.length > 0) {
    return { classification: 'BORDERLINE', hardFails: [], borderlineReasons };
  }

  return { classification: 'SAFE-SHRINK', hardFails: [], borderlineReasons: [] };
}

function main() {
  const args = process.argv.slice(2);
  const asJson = args.includes('--json');
  const writePreview = !args.includes('--no-write');

  const campaignPath = path.join(ROOT_DIR, 'src/levels/campaign.json');
  const campaign = JSON.parse(fs.readFileSync(campaignPath, 'utf8'));

  const safeList = [];
  const borderlineList = [];
  const tightList = [];
  const previewLevels = [];

  for (const level of campaign) {
    const orig = measureLevel(level);
    const bounds = getOccupiedBounds(level, orig.sol);
    const sealed = isPerimeterSealed(level);
    const tuples = enumerateValidCropTuples(level, bounds, orig.sym.symmetries, sealed);

    if (tuples.length === 0) {
      const reason = sealed
        ? 'sealed perimeter tight'
        : orig.sym.symmetries.length > 0
          ? `symmetry (${orig.fun.symmetryClass}) / trace tight`
          : 'winning trace touches all 4 borders';
      tightList.push({ level, orig, reason });
      continue;
    }

    let bestSafe = null;
    let bestBorderline = null;
    const rejectSample = [];

    for (const tup of tuples) {
      const cropped = cropLevel(level, tup.t, tup.b, tup.l, tup.r);
      if (!cropped) continue;
      const cand = measureLevel(cropped);
      const cmp = compareCrop(orig, cand);

      if (cmp.classification === 'SAFE-SHRINK') {
        if (
          !bestSafe ||
          tup.area < bestSafe.tup.area ||
          (tup.area === bestSafe.tup.area && cand.fun.trapDensity > bestSafe.cand.fun.trapDensity)
        ) {
          bestSafe = { tup, cand, cmp };
        }
      } else if (cmp.classification === 'BORDERLINE') {
        if (
          !bestBorderline ||
          cmp.borderlineReasons.length < bestBorderline.cmp.borderlineReasons.length ||
          (cmp.borderlineReasons.length === bestBorderline.cmp.borderlineReasons.length &&
            tup.area < bestBorderline.tup.area)
        ) {
          bestBorderline = { tup, cand, cmp };
        }
      } else {
        if (rejectSample.length < 2) {
          rejectSample.push(`${formatCropTag(tup.t, tup.b, tup.l, tup.r)}: ${cmp.hardFails.join('; ')}`);
        }
      }
    }

    if (bestSafe) {
      const { tup, cand } = bestSafe;
      const cropStr = formatCropTag(tup.t, tup.b, tup.l, tup.r);
      safeList.push({ level, orig, cand, tup, cropStr });

      const previewLvl = {
        ...cand.level,
        _shrinkMeta: {
          from: `${level.rows}×${level.cols}`,
          to: `${cand.level.rows}×${cand.level.cols}`,
          crop: cropStr,
          origRatio: Number((orig.audit.solutionRatio * 100).toFixed(2)),
          newRatio: Number((cand.audit.solutionRatio * 100).toFixed(2)),
          origNM: orig.audit.nearMissCount,
          newNM: cand.audit.nearMissCount,
        },
      };
      previewLevels.push(previewLvl);
    } else if (bestBorderline) {
      const { tup, cand, cmp } = bestBorderline;
      const cropStr = formatCropTag(tup.t, tup.b, tup.l, tup.r);
      borderlineList.push({ level, orig, cand, tup, cropStr, reasons: cmp.borderlineReasons });
    } else {
      tightList.push({
        level,
        orig,
        reason: rejectSample.length ? `crops fail hard gate (${rejectSample[0]})` : 'no valid crop',
      });
    }
  }

  if (writePreview) {
    const outPath = path.join(ROOT_DIR, 'src/levels/campaign_shrunk_preview.json');
    fs.writeFileSync(outPath, `${JSON.stringify(previewLevels, null, 2)}\n`, 'utf8');
  }

  if (asJson) {
    const serialize = (item) => ({
      chapter: item.level.chapter,
      id: item.level.id,
      title: item.level.title,
      role: item.level.role,
      mode: item.level.mode || 'standard',
      blinks: item.level.blinks || 1,
      from: `${item.level.rows}×${item.level.cols}`,
      to: item.cand ? `${item.cand.level.rows}×${item.cand.level.cols}` : null,
      crop: item.cropStr || null,
      origS: item.orig.audit.totalPlacements,
      newS: item.cand?.audit.totalPlacements ?? null,
      origNM: item.orig.audit.nearMissCount,
      newNM: item.cand?.audit.nearMissCount ?? null,
      origDensity: item.orig.fun.trapDensity,
      newDensity: item.cand?.fun.trapDensity ?? null,
      origWake: item.orig.fun.wakeExactWinSet,
      newWake: item.cand?.fun.wakeExactWinSet ?? null,
      origVF: item.orig.fun.visualFitTrapCount,
      newVF: item.cand?.fun.visualFitTrapCount ?? null,
      origPrior:
        (item.level.mode || 'standard') === 'switcheroo'
          ? item.orig.fun.solPriorActivePct
          : item.orig.fun.solPriorPercentile,
      newPrior: item.cand
        ? (item.level.mode || 'standard') === 'switcheroo'
          ? item.cand.fun.solPriorActivePct
          : item.cand.fun.solPriorPercentile
        : null,
      origUniqB1: item.orig.fun.uniqB1 ?? null,
      newUniqB1: item.cand?.fun.uniqB1 ?? null,
      origLitStatue: item.orig.swLit.plausibleLit,
      newLitStatue: item.cand?.swLit.plausibleLit ?? null,
      reasons: item.reasons || (item.reason ? [item.reason] : []),
    });
    console.log(
      JSON.stringify(
        {
          total: campaign.length,
          safeCount: safeList.length,
          borderlineCount: borderlineList.length,
          tightCount: tightList.length,
          safe: safeList.map(serialize),
          borderline: borderlineList.map(serialize),
          tight: tightList.map(serialize),
        },
        null,
        2
      )
    );
    return;
  }

  console.log(
    `Campaign Shrink Audit (80 levels): SAFE-SHRINK=${safeList.length} | BORDERLINE=${borderlineList.length} | TIGHT/LOCKED=${tightList.length}`
  );
  console.log('\n=== SAFE-SHRINK ===');
  for (const s of safeList) {
    const modeTag = `${(s.level.mode || 'standard').slice(0, 3)}/B${s.level.blinks || 1}`;
    const op =
      (s.level.mode || 'standard') === 'switcheroo'
        ? s.orig.fun.solPriorActivePct
        : s.orig.fun.solPriorPercentile;
    const cp =
      (s.level.mode || 'standard') === 'switcheroo'
        ? s.cand.fun.solPriorActivePct
        : s.cand.fun.solPriorPercentile;
    console.log(
      `  Ch${s.level.chapter} | ${s.level.id.padEnd(22)} | ${s.level.title.padEnd(12)} | ${modeTag} | ${s.level.rows}x${s.level.cols}→${s.cand.level.rows}x${s.cand.level.cols} (${s.cropStr}) | |S|:${s.orig.audit.totalPlacements}→${s.cand.audit.totalPlacements} | NM:${s.orig.audit.nearMissCount}→${s.cand.audit.nearMissCount} (${(s.orig.fun.trapDensity * 100).toFixed(0)}%→${(s.cand.fun.trapDensity * 100).toFixed(0)}%) | prior:${op !== null && op !== undefined ? (op * 100).toFixed(0) + '%→' + (cp * 100).toFixed(0) + '%' : '—'} | uniqB1:${s.orig.fun.uniqB1 ?? '—'}→${s.cand.fun.uniqB1 ?? '—'}`
    );
  }
  console.log('\n=== BORDERLINE ===');
  for (const b of borderlineList) {
    const modeTag = `${(b.level.mode || 'standard').slice(0, 3)}/B${b.level.blinks || 1}`;
    console.log(
      `  Ch${b.level.chapter} | ${b.level.id.padEnd(22)} | ${b.level.title.padEnd(12)} | ${modeTag} | ${b.level.rows}x${b.level.cols}→${b.cand.level.rows}x${b.cand.level.cols} (${b.cropStr}) | |S|:${b.orig.audit.totalPlacements}→${b.cand.audit.totalPlacements} | held back: ${b.reasons.join(', ')}`
    );
  }
}

main();
