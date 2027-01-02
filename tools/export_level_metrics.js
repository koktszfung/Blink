#!/usr/bin/env node
/**
 * BLINK— Precomputed Expanded Solver Metrics Exporter
 * Read-only script that audits every level in src/levels/campaign.json and
 * src/levels/expansion_prototypes.json and writes docs/level_metrics.json.
 *
 * Reuses src/engine.js, src/solver_core.js, tools/gold_metrics.js, and
 * tools/expansion_audit.js — zero duplicated simulation logic.
 *
 * Usage:
 *   node tools/export_level_metrics.js [--out docs/level_metrics.json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RUNTIME_EVENTS,
  computeVisibilityGrid,
  isArrowHidden,
  isPerimeterEdgeWall,
  isValidEdgeWall,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  enumerateSingleBlinkPlacements,
  hashArrowState,
  isMonochromeOpaqueStandard,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';
import { SHAPES, detectSilentChainBlocks, isKeyholeShape } from './gold_metrics.js';
import { verifyGeometricSymmetry } from './expansion_audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT_DIR, 'docs/level_metrics.json');

export const KEY_EVENT_FLAGS = Object.freeze([
  ...RUNTIME_EVENTS,
  'OVERLAP_REQUIRED',
  'MULTI_BLINK_REQUIRED',
]);

/**
 * Count legal 1-blink monochrome placements that wake the exact same set of arrows
 * as the winning solution (returns null for non-monochrome / switcheroo / multi-blink).
 */
function computeWakeExactWinSet(level, primarySol) {
  if (!primarySol || !isMonochromeOpaqueStandard(level)) return null;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const winAnchors = primarySol.blinkPlacements?.[0];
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
 * Count distinct settled non-trivial Blink-1 arrow states (`uniqB1`) for blinks === 2 levels.
 */
function computeUniqB1(level) {
  if ((level.blinks || 1) !== 2 || (level.mode || 'standard') !== 'standard') return null;
  const placements = enumerateSingleBlinkPlacements(level);
  const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
  const states = new Set();
  for (let p = 0; p < placements.length; p++) {
    const res = simulateBlink(level, baseArrows, placements[p], {
      recordFrames: false,
      recordEventLog: false,
      skipEventsArray: true,
    });
    if (res.status === 'SETTLED' && res.ticks > 0 && res.finalArrows) {
      states.add(hashArrowState(res.finalArrows));
    }
  }
  return states.size;
}

/**
 * Count same-tick vacates: arrows executing MOVE into a cell that another arrow vacates on the same tick.
 */
function countVacates(sim) {
  if (!sim) return 0;
  let total = 0;
  const blinks = sim.blinkResults || [sim];
  for (const br of blinks) {
    for (const frame of br.frames || []) {
      const vacatedBy = new Map();
      for (const act of frame.actions || []) {
        if (act.action === 'MOVE') {
          vacatedBy.set(`${act.from[0]},${act.from[1]}`, act.id);
        }
      }
      if (vacatedBy.size === 0) continue;
      for (const act of frame.actions || []) {
        if (act.action !== 'MOVE') continue;
        const prevOwner = vacatedBy.get(`${act.to[0]},${act.to[1]}`);
        if (prevOwner && prevOwner !== act.id) {
          total++;
        }
      }
    }
  }
  return total;
}

/**
 * Classify geometric symmetry into a single canonical class:
 * "NONE" | "LR" | "TB" | "ROT180" | "ROT90"
 */
function classifySymmetry(level) {
  const { symmetries } = verifyGeometricSymmetry(level);
  if (symmetries.includes('ROT90')) return 'ROT90';
  if (symmetries.includes('ROT180')) return 'ROT180';
  if (symmetries.includes('LR')) return 'LR';
  if (symmetries.includes('TB')) return 'TB';
  return 'NONE';
}

/**
 * Count valid non-perimeter edge walls on a level.
 */
function countInternalEdgeWalls(level) {
  const edgeWalls = Array.isArray(level.edgeWalls) ? level.edgeWalls : [];
  let count = 0;
  for (const ew of edgeWalls) {
    if (isValidEdgeWall(level.rows, level.cols, ew) && !isPerimeterEdgeWall(level.rows, level.cols, ew[0], ew[1], ew[2])) {
      count++;
    }
  }
  return count;
}

/**
 * Compute all precomputed metrics for a single level object.
 */
export function computeLevelMetrics(level, source = 'campaign') {
  const mode = level.mode || 'standard';
  const blinks = level.blinks || 1;
  const scraps = level.scraps || [];
  const arrowsSource = mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];

  const audit = solveLevel(level);
  const primarySol = audit.intendedSolutions[0] || audit.effectiveSolutions[0] || null;

  const sim = primarySol
    ? mode === 'switcheroo'
      ? simulateLevel(level, { placedArrows: primarySol.placedArrows, recordFrames: true })
      : simulateLevel(level, { blinkPlacements: primarySol.blinkPlacements, recordFrames: true })
    : null;

  // Anti-Visual-Fit Metrics
  const wakeExactWinSet = computeWakeExactWinSet(level, primarySol);
  const uniqB1 = computeUniqB1(level);
  const internalEdgeWallCount = countInternalEdgeWalls(level);

  // Axiom-Ablation Win Counts (null when N/A)
  let ablationOverlapDisabled = null;
  if (mode === 'standard') {
    if (scraps.length < 2) {
      ablationOverlapDisabled = audit.rawSolutions;
    } else if (audit.requiresOverlap) {
      ablationOverlapDisabled = 0;
    } else {
      ablationOverlapDisabled = runSearch(level, {
        forbidOverlap: true,
        stopOnFirst: false,
        includeEventLog: false,
      }).rawSolutions;
    }
  }

  let ablationCCWToCW = null;
  if (arrowsSource.some((a) => a.turn === 'CCW')) {
    const arrKey = mode === 'switcheroo' ? 'trayArrows' : 'arrows';
    const allCWLevel = {
      ...level,
      [arrKey]: arrowsSource.map((a) => ({ ...a, turn: 'CW' })),
    };
    ablationCCWToCW = runSearch(allCWLevel, {
      stopOnFirst: false,
      includeEventLog: false,
    }).rawSolutions;
  }

  let ablationP3ToS3 = null;
  if (scraps.some((s) => isKeyholeShape(s.shape))) {
    const solidLevel = {
      ...level,
      scraps: scraps.map((s) => (isKeyholeShape(s.shape) ? { ...s, shape: SHAPES.S3 } : s)),
    };
    ablationP3ToS3 = runSearch(solidLevel, {
      stopOnFirst: false,
      includeEventLog: false,
    }).rawSolutions;
  }

  let ablationSingleBlink = null;
  if (blinks > 1) {
    ablationSingleBlink = runSearch(
      { ...level, blinks: 1 },
      {
        stopOnFirst: false,
        includeEventLog: false,
      }
    ).rawSolutions;
  }

  let ablationOpticsDisabled = null;
  if (scraps.some((s) => s.kind === 'red' || s.kind === 'blue')) {
    const opaqueLevel = {
      ...level,
      scraps: scraps.map((s) => ({ ...s, kind: 'opaque' })),
    };
    ablationOpticsDisabled = runSearch(opaqueLevel, {
      stopOnFirst: false,
      includeEventLog: false,
    }).rawSolutions;
  }

  // Winning-Trace Micro-Event Counts
  const eventsSet = new Set(audit.eventsHit || []);
  const chainBlockCount = sim ? detectSilentChainBlocks(sim).length : 0;
  const vacateCount = countVacates(sim);
  const symmetryClass = classifySymmetry(level);

  const record = {
    // Core Solver Metrics
    id: level.id,
    source,
    chapter: level.chapter ?? null,
    title: level.title || level.id,
    role: level.role || 'exercise',
    mode,
    rows: level.rows,
    cols: level.cols,
    blinks,
    rawSolutions: audit.rawSolutions,
    effectiveSolutions: audit.uniqueEffectiveSolutions,
    totalPlacements: audit.totalPlacements,
    solutionRatio: audit.solutionRatio,
    minTicks: audit.minTicks,
    naiveCoverCount: audit.naiveCoverCount,
    nearMissCount: audit.nearMissCount,
    couplingDepth: audit.couplingDepth,
    offBoardCount: audit.offBoardCount,
    loopCount: audit.loopCount,

    // Anti-Visual-Fit Metrics
    wakeExactWinSet,
    uniqB1,
    arrowCount: arrowsSource.length,
    targetCount: (level.targets || []).length,
    scrapCount: scraps.length,
    wallCount: (level.walls || []).length,
    internalEdgeWallCount,
    isPerimeterSealed: Boolean(audit.isPerimeterSealed),
    hasLightArrows: Boolean(audit.hasLightArrows),
    isPureLight: Boolean(audit.isPureLight),
    isMixedPolarity: Boolean(audit.isMixedPolarity),
    hasDeadDumpOverlap: Boolean(audit.hasDeadDumpOverlap),

    // Axiom-Ablation Win Counts
    ablationOverlapDisabled,
    ablationCCWToCW,
    ablationP3ToS3,
    ablationSingleBlink,
    ablationOpticsDisabled,

    // Winning-Trace Micro-Event Counts
    eventCount: eventsSet.size,
    chainBlockCount,
    vacateCount,
    edgeWallsHit: audit.distinctEdgeWallsHit,
    distinctPerimeterSidesHit: audit.distinctPerimeterSidesHit,
    symmetryClass,
  };

  for (const ev of KEY_EVENT_FLAGS) {
    record[ev] = eventsSet.has(ev);
  }

  return record;
}

function parseArgs(argv) {
  let outPath = DEFAULT_OUT;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outPath = path.resolve(process.cwd(), argv[++i]);
    }
  }
  return { outPath };
}

function main() {
  const t0 = performance.now();
  const { outPath } = parseArgs(process.argv.slice(2));

  const campaignPath = path.join(ROOT_DIR, 'src/levels/campaign.json');
  const protoPath = path.join(ROOT_DIR, 'src/levels/expansion_prototypes.json');
  const lightProtoPath = path.join(ROOT_DIR, 'src/levels/light_prototypes.json');
  const lightCandPath = path.join(ROOT_DIR, 'src/levels/swarm_candidates_light.json');

  const campaignLevels = JSON.parse(fs.readFileSync(campaignPath, 'utf8'));
  const protoLevels = JSON.parse(fs.readFileSync(protoPath, 'utf8'));
  const lightProtoLevels = fs.existsSync(lightProtoPath)
    ? JSON.parse(fs.readFileSync(lightProtoPath, 'utf8'))
    : [];
  const lightCandLevels = fs.existsSync(lightCandPath)
    ? JSON.parse(fs.readFileSync(lightCandPath, 'utf8'))
    : [];

  const entries = [];
  for (const lvl of campaignLevels) {
    entries.push(computeLevelMetrics(lvl, 'campaign'));
  }
  for (const lvl of protoLevels) {
    entries.push(computeLevelMetrics(lvl, 'prototypes'));
  }
  for (const lvl of lightProtoLevels) {
    entries.push(computeLevelMetrics(lvl, 'light_prototypes'));
  }
  for (const lvl of lightCandLevels) {
    entries.push(computeLevelMetrics(lvl, 'light_candidates'));
  }

  const elapsedMs = Math.round(performance.now() - t0);
  const payload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalLevels: entries.length,
    campaignCount: campaignLevels.length,
    prototypeCount: protoLevels.length,
    lightPrototypeCount: lightProtoLevels.length,
    lightCandidateCount: lightCandLevels.length,
    levels: entries,
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  console.log(
    `Exported ${entries.length} level metrics (${campaignLevels.length} campaign + ${protoLevels.length} prototypes + ${lightProtoLevels.length} light_prototypes + ${lightCandLevels.length} light_candidates) -> ${path.relative(ROOT_DIR, outPath)} in ${elapsedMs}ms`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
