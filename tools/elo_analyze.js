#!/usr/bin/env node
/**
 * BLINK— Elo vs. Solver Metric Correlation Analyzer
 * Usage:
 *   node tools/elo_analyze.js <exported-elo.json> [--min-games 1] [--json]
 *
 * Merges exported pairwise Elo rankings from /?rank=1 with live exhaustive solver
 * metrics from src/solver_core.js across campaign.json + expansion_prototypes.json,
 * then outputs Pearson r and Spearman rho correlations plus top positive/negative predictors.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUNTIME_EVENTS } from '../src/engine.js';
import { pearsonR, recomputeRatings, spearmanRho } from '../src/elo_core.js';
import { solveLevel } from '../src/solver_core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const TRACKED_EVENTS = [...RUNTIME_EVENTS, 'OVERLAP_REQUIRED', 'MULTI_BLINK_REQUIRED'];

function parseArgs(argv) {
  const args = { input: null, minGames: 1, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--min-games' && argv[i + 1]) args.minGames = Math.max(0, Number(argv[++i]) || 0);
    else if (!a.startsWith('-') && !args.input) args.input = a;
  }
  return args;
}

function loadLevelCatalog() {
  const sources = [
    { file: path.join(ROOT_DIR, 'src/levels/campaign.json'), source: 'campaign' },
    { file: path.join(ROOT_DIR, 'src/levels/expansion_prototypes.json'), source: 'prototypes' },
  ];
  const map = new Map();
  for (const { file, source } of sources) {
    if (!fs.existsSync(file)) continue;
    const arr = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(arr)) continue;
    for (const lvl of arr) {
      if (lvl?.id && !map.has(lvl.id)) {
        map.set(lvl.id, { ...lvl, _source: source });
      }
    }
  }
  return map;
}

function extractRatings(rawExport, catalogIds) {
  if (rawExport && rawExport.ratings && typeof rawExport.ratings === 'object' && !Array.isArray(rawExport.ratings)) {
    return rawExport.ratings;
  }
  if (rawExport && Array.isArray(rawExport.leaderboard)) {
    const out = {};
    for (const row of rawExport.leaderboard) {
      if (row?.id) out[row.id] = row;
    }
    return out;
  }
  if (rawExport && Array.isArray(rawExport.matches)) {
    return recomputeRatings(catalogIds, rawExport.matches);
  }
  throw new Error('Input JSON must contain "ratings", "leaderboard", or "matches".');
}

export function extractLevelFeatures(level, audit) {
  const primarySol = audit.intendedSolutions[0] || audit.effectiveSolutions[0] || null;
  const eventsSet = new Set(audit.eventsHit || []);
  const eventLogLen = Array.isArray(primarySol?.eventLog) ? primarySol.eventLog.length : 0;
  const mode = level.mode || 'standard';
  const arrowCount = mode === 'switcheroo' ? (level.trayArrows || []).length : (level.arrows || []).length;
  const scrapCount = (level.scraps || []).length;
  const edgeWallCount = Array.isArray(level.edgeWalls) ? level.edgeWalls.length : 0;
  const legalSpace = audit.totalPlacements || 0;

  const features = {
    legalSpace,
    logLegalSpace: legalSpace > 0 ? Math.log10(legalSpace) : 0,
    naiveCoverCount: audit.naiveCoverCount, // nullable for non-monochrome/multi-blink
    nearMissCount: audit.nearMissCount,
    nearMissRatio: legalSpace > 0 ? audit.nearMissCount / legalSpace : 0,
    couplingDepth: audit.couplingDepth,
    ticks: audit.minTicks,
    maxTicks: audit.maxTicks,
    eventCount: eventsSet.size,
    eventLogCount: eventLogLen,
    offBoardCount: audit.offBoardCount,
    offBoardRatio: legalSpace > 0 ? audit.offBoardCount / legalSpace : 0,
    loopCount: audit.loopCount,
    loopRatio: legalSpace > 0 ? audit.loopCount / legalSpace : 0,
    isPerimeterSealed: audit.isPerimeterSealed ? 1 : 0,
    hasEdgeWalls: edgeWallCount > 0 ? 1 : 0,
    edgeWallCount,
    arrowCount,
    scrapCount,
    targetCount: (level.targets || []).length,
    wallCount: (level.walls || []).length,
    boardArea: (level.rows || 0) * (level.cols || 0),
    solutionRatio: audit.solutionRatio,
    uniqueEffectiveSolutions: audit.uniqueEffectiveSolutions,
    blinks: level.blinks || 1,
    isSwitcheroo: mode === 'switcheroo' ? 1 : 0,
  };

  for (const ev of TRACKED_EVENTS) {
    features[`ev_${ev}`] = eventsSet.has(ev) ? 1 : 0;
  }

  return features;
}

export function analyzeEloDataset(rawExport, catalog, { minGames = 1 } = {}) {
  const catalogIds = Array.from(catalog.keys());
  const ratingsMap = extractRatings(rawExport, catalogIds);
  const totalMatches = Array.isArray(rawExport?.matches)
    ? rawExport.matches.length
    : Number(rawExport?.totalMatches) || 0;

  const rows = [];
  for (const [id, r] of Object.entries(ratingsMap)) {
    const games = Number(r?.games) || 0;
    if (games < minGames) continue;
    const level = catalog.get(id);
    if (!level) continue;
    const elo = Number(r.elo);
    if (!Number.isFinite(elo)) continue;
    const audit = solveLevel(level);
    const features = extractLevelFeatures(level, audit);
    rows.push({
      id,
      title: level.title || id,
      source: level._source,
      chapter: level.chapter ?? 0,
      role: level.role || 'exercise',
      elo,
      games,
      wins: Number(r.wins) || 0,
      losses: Number(r.losses) || 0,
      ties: Number(r.ties) || 0,
      features,
    });
  }

  rows.sort((a, b) => b.elo - a.elo);

  const featureNames = rows.length > 0 ? Object.keys(rows[0].features) : [];
  const correlations = [];
  for (const name of featureNames) {
    const xs = [];
    const ys = [];
    for (const row of rows) {
      const val = row.features[name];
      if (val === null || val === undefined || !Number.isFinite(val)) continue;
      xs.push(val);
      ys.push(row.elo);
    }
    const r = pearsonR(xs, ys);
    const rho = spearmanRho(xs, ys);
    if (r === null && rho === null) continue;
    correlations.push({
      feature: name,
      n: xs.length,
      pearsonR: r,
      spearmanRho: rho,
    });
  }

  correlations.sort((a, b) => {
    const sa = Math.abs(a.spearmanRho ?? a.pearsonR ?? 0);
    const sb = Math.abs(b.spearmanRho ?? b.pearsonR ?? 0);
    return sb - sa;
  });

  const positives = correlations
    .filter((c) => (c.spearmanRho ?? c.pearsonR ?? 0) > 0)
    .slice(0, 8);
  const negatives = correlations
    .filter((c) => (c.spearmanRho ?? c.pearsonR ?? 0) < 0)
    .slice(0, 8);

  return {
    totalMatches,
    matchedLevels: rows.length,
    minGamesFilter: minGames,
    eloMin: rows.length ? rows[rows.length - 1].elo : null,
    eloMax: rows.length ? rows[0].elo : null,
    correlations,
    topPositive: positives,
    topNegative: negatives,
    rows,
  };
}

function fmtSigned(v) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '   n/a';
  return (v >= 0 ? '+' : '') + v.toFixed(3);
}

function printReport(report) {
  console.log('# BLINK— Elo vs. Solver Metric Correlation Analysis');
  console.log(
    `Matched levels: ${report.matchedLevels} (minGames >= ${report.minGamesFilter}) | Total matches: ${report.totalMatches} | Elo range: ${report.eloMin?.toFixed(1) ?? '—'} .. ${report.eloMax?.toFixed(1) ?? '—'}`
  );
  console.log('');

  if (report.matchedLevels < 3) {
    console.log('Need at least 3 rated levels to compute Pearson r and Spearman rho correlations.');
    return;
  }

  console.log('## All Metric Correlations (sorted by |Spearman rho|)');
  console.log('Feature                       |  N  | Pearson r | Spearman rho');
  console.log('------------------------------+-----+-----------+-------------');
  for (const c of report.correlations) {
    console.log(
      `${c.feature.padEnd(29)} | ${String(c.n).padStart(3)} |   ${fmtSigned(c.pearsonR)}  |    ${fmtSigned(c.spearmanRho)}`
    );
  }

  console.log('');
  console.log('## Top Positive Predictors of Elo');
  if (report.topPositive.length === 0) {
    console.log('  (none)');
  } else {
    for (const c of report.topPositive) {
      console.log(`  + ${c.feature.padEnd(26)} rho=${fmtSigned(c.spearmanRho)}  r=${fmtSigned(c.pearsonR)}  (n=${c.n})`);
    }
  }

  console.log('');
  console.log('## Top Negative Predictors of Elo');
  if (report.topNegative.length === 0) {
    console.log('  (none)');
  } else {
    for (const c of report.topNegative) {
      console.log(`  - ${c.feature.padEnd(26)} rho=${fmtSigned(c.spearmanRho)}  r=${fmtSigned(c.pearsonR)}  (n=${c.n})`);
    }
  }

  const showSlice = (heading, slice) => {
    console.log('');
    console.log(heading);
    for (const row of slice) {
      const f = row.features;
      console.log(
        `  ${row.elo.toFixed(1).padStart(6)} (${row.games}g) | ${row.id.padEnd(24)} | |S|=${f.legalSpace} ticks=${f.ticks} depth=${f.couplingDepth} nm=${f.nearMissCount} evs=${f.eventCount}`
      );
    }
  };

  showSlice('## Highest-Rated Levels', report.rows.slice(0, 5));
  if (report.rows.length > 5) {
    showSlice('## Lowest-Rated Levels', report.rows.slice(-5).reverse());
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.input) {
    console.error('Usage: node tools/elo_analyze.js <exported-elo.json> [--min-games 1] [--json]');
    process.exit(1);
  }
  const fullPath = path.resolve(process.cwd(), args.input);
  const raw = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const catalog = loadLevelCatalog();
  const report = analyzeEloDataset(raw, catalog, { minGames: args.minGames });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
