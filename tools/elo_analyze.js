#!/usr/bin/env node
/**
 * BLINK— Multi-File Pairwise Elo, Shuffled Elo, Bradley-Terry & Feature Correlation Analyzer
 * Usage:
 *   node tools/elo_analyze.js <export1.json> [export2.json ...] [--min-games 1] [--passes 500] [--metrics docs/level_metrics.json] [--json]
 *
 * - Merges & deduplicates matches chronologically across one or more exported JSON files.
 * - Computes three ranking views side-by-side:
 *     1. Standard Elo (chronological replay, K = 32 -> 16)
 *     2. Multi-Pass Shuffled Elo (mean over 500 deterministic seeded orderings)
 *     3. Bradley-Terry MLE (regularized log-strength fit with virtual draw prior)
 * - Runs Duplicate / Repeat Consistency Check (including campaign <-> duplicate proto-* aliases).
 * - Loads precomputed features from docs/level_metrics.json and computes Pearson r & Spearman rho
 *   against Bradley-Terry strength and Standard Elo for every numeric/boolean feature.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INITIAL_ELO,
  analyzeRepeatConsistency,
  computeBradleyTerry,
  computeShuffledElo,
  detectDuplicatePrototypes,
  extractMatchesFromPayload,
  mergeMatches,
  pearsonR,
  recomputeRatings,
  spearmanRho,
} from '../src/elo_core.js';
import { computeLevelMetrics } from './export_level_metrics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_METRICS_PATH = path.join(ROOT_DIR, 'docs/level_metrics.json');

const NON_FEATURE_KEYS = new Set([
  'id',
  'source',
  'chapter',
  'title',
  'role',
  'mode',
  'symmetryClass',
]);

function parseArgs(argv) {
  const args = {
    inputs: [],
    minGames: 1,
    passes: 500,
    seed: 0x51a7e10,
    priorDraws: 0.5,
    metricsPath: DEFAULT_METRICS_PATH,
    json: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--min-games' && argv[i + 1]) args.minGames = Math.max(0, Number(argv[++i]) || 0);
    else if (a === '--passes' && argv[i + 1]) args.passes = Math.max(1, Number(argv[++i]) || 500);
    else if (a === '--seed' && argv[i + 1]) args.seed = Number(argv[++i]) >>> 0;
    else if (a === '--prior' && argv[i + 1]) args.priorDraws = Math.max(1e-4, Number(argv[++i]) || 0.5);
    else if (a === '--metrics' && argv[i + 1]) args.metricsPath = path.resolve(process.cwd(), argv[++i]);
    else if (!a.startsWith('-')) args.inputs.push(a);
  }
  return args;
}

export function loadLevelCatalog() {
  const campPath = path.join(ROOT_DIR, 'src/levels/campaign.json');
  const protoPath = path.join(ROOT_DIR, 'src/levels/expansion_prototypes.json');
  const campaignLevels = fs.existsSync(campPath) ? JSON.parse(fs.readFileSync(campPath, 'utf8')) : [];
  const protoLevels = fs.existsSync(protoPath) ? JSON.parse(fs.readFileSync(protoPath, 'utf8')) : [];

  const catalog = new Map();
  for (const lvl of campaignLevels) {
    if (lvl?.id && !catalog.has(lvl.id)) {
      catalog.set(lvl.id, { ...lvl, _source: 'campaign' });
    }
  }
  for (const lvl of protoLevels) {
    if (lvl?.id && !catalog.has(lvl.id)) {
      catalog.set(lvl.id, { ...lvl, _source: 'prototypes' });
    }
  }

  const dupInfo = detectDuplicatePrototypes(campaignLevels, protoLevels);
  return { catalog, campaignLevels, protoLevels, dupInfo };
}

export function loadPrecomputedMetrics(metricsPath = DEFAULT_METRICS_PATH) {
  const map = new Map();
  if (!metricsPath || !fs.existsSync(metricsPath)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(metricsPath, 'utf8'));
    const list = Array.isArray(raw) ? raw : Array.isArray(raw?.levels) ? raw.levels : [];
    for (const item of list) {
      if (item?.id) map.set(item.id, item);
    }
  } catch (_) {
    // Fall back to on-demand computation if unreadable
  }
  return map;
}

/**
 * Convert a precomputed docs/level_metrics.json record into a flat numeric feature dictionary
 * (booleans -> 1/0, nulls preserved for pair-wise skip) plus derived scale-free ratios/aliases.
 */
export function buildNumericFeaturesFromMetricRecord(rec) {
  const features = {};
  for (const [k, v] of Object.entries(rec)) {
    if (NON_FEATURE_KEYS.has(k)) continue;
    if (typeof v === 'boolean') {
      features[k] = v ? 1 : 0;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      features[k] = v;
    } else if (v === null) {
      features[k] = null;
    }
  }

  const legalSpace = rec.totalPlacements || 0;
  features.legalSpace = legalSpace;
  features.logLegalSpace = legalSpace > 0 ? Math.log10(legalSpace) : 0;
  features.ticks = rec.minTicks ?? 0;
  features.boardArea = (rec.rows || 0) * (rec.cols || 0);
  features.nearMissRatio = legalSpace > 0 ? (rec.nearMissCount || 0) / legalSpace : 0;
  features.offBoardRatio = legalSpace > 0 ? (rec.offBoardCount || 0) / legalSpace : 0;
  features.loopRatio = legalSpace > 0 ? (rec.loopCount || 0) / legalSpace : 0;
  features.isSwitcheroo = rec.mode === 'switcheroo' ? 1 : 0;
  features.isSymmetric = rec.symmetryClass && rec.symmetryClass !== 'NONE' ? 1 : 0;

  return features;
}

/**
 * Extract merged matches from one or more raw export payloads.
 * Falls back to static ratings map only when none of the inputs provide a `matches` array.
 */
function resolveMergedInputs(rawInputOrList, catalogIds) {
  const payloads = Array.isArray(rawInputOrList) ? rawInputOrList : [rawInputOrList];
  const hasAnyMatchesArray = payloads.some(
    (p) => Array.isArray(p) || (p && typeof p === 'object' && Array.isArray(p.matches))
  );

  if (hasAnyMatchesArray) {
    const allIncoming = [];
    for (const p of payloads) {
      allIncoming.push(...extractMatchesFromPayload(p));
    }
    const merged = mergeMatches([], allIncoming);
    return {
      hasMatchLog: true,
      matches: merged.matches,
      addedCount: merged.addedCount,
      duplicateCount: merged.duplicateCount,
      inputFilesCount: payloads.length,
      staticRatings: null,
    };
  }

  // Fallback for legacy single export without `matches` array
  const first = payloads[0];
  if (first && first.ratings && typeof first.ratings === 'object' && !Array.isArray(first.ratings)) {
    return {
      hasMatchLog: false,
      matches: [],
      addedCount: 0,
      duplicateCount: 0,
      inputFilesCount: payloads.length,
      staticRatings: first.ratings,
    };
  }
  if (first && Array.isArray(first.leaderboard)) {
    const out = {};
    for (const row of first.leaderboard) {
      if (row?.id) out[row.id] = row;
    }
    return {
      hasMatchLog: false,
      matches: [],
      addedCount: 0,
      duplicateCount: 0,
      inputFilesCount: payloads.length,
      staticRatings: out,
    };
  }
  throw new Error('Input JSON must contain "matches", "ratings", or "leaderboard".');
}

function assignRanks(rows, scoreFn, fieldName) {
  const sorted = [...rows].sort((a, b) => {
    const diff = scoreFn(b) - scoreFn(a);
    if (Math.abs(diff) > 1e-12) return diff;
    if (b.games !== a.games) return b.games - a.games;
    return a.id.localeCompare(b.id);
  });
  sorted.forEach((row, idx) => {
    row[fieldName] = idx + 1;
  });
}

export function analyzeEloDataset(
  rawInputOrList,
  catalog,
  {
    minGames = 1,
    passes = 500,
    seed = 0x51a7e10,
    priorDraws = 0.5,
    metricsMap = null,
    protoToCampaign = null,
  } = {}
) {
  const catalogIds = Array.from(catalog.keys());
  const precomputed = metricsMap || loadPrecomputedMetrics(DEFAULT_METRICS_PATH);

  // Derive protoToCampaign automatically if not supplied
  let aliasMap = protoToCampaign;
  if (!aliasMap) {
    const camps = [];
    const protos = [];
    for (const lvl of catalog.values()) {
      if (lvl._source === 'prototypes') protos.push(lvl);
      else camps.push(lvl);
    }
    aliasMap = detectDuplicatePrototypes(camps, protos).protoToCampaign;
  }

  const resolved = resolveMergedInputs(rawInputOrList, catalogIds);
  const stdRatings = resolved.hasMatchLog
    ? recomputeRatings(catalogIds, resolved.matches)
    : resolved.staticRatings;

  const shuffledRatings = resolved.hasMatchLog
    ? computeShuffledElo(catalogIds, resolved.matches, { passes, seed })
    : null;

  const btResult = resolved.hasMatchLog
    ? computeBradleyTerry(catalogIds, resolved.matches, { priorDraws })
    : null;

  const repeatConsistency = resolved.hasMatchLog
    ? analyzeRepeatConsistency(resolved.matches, aliasMap)
    : {
        totalRepeatedPairs: 0,
        aliasRepeatedPairs: 0,
        consistentPairs: 0,
        totalRepeatComparisons: 0,
        agreeComparisons: 0,
        decisiveFlipComparisons: 0,
        agreementRate: null,
        flipFlops: [],
        selfAliasMatches: [],
      };

  const rows = [];
  for (const [id, r] of Object.entries(stdRatings)) {
    const games = Number(r?.games) || 0;
    if (games < minGames) continue;
    const level = catalog.get(id);
    if (!level) continue;
    const elo = Number(r.elo);
    if (!Number.isFinite(elo)) continue;

    let metricRec = precomputed.get(id);
    if (!metricRec) {
      metricRec = computeLevelMetrics(level, level._source || 'campaign');
    }
    const features = buildNumericFeaturesFromMetricRecord(metricRec);

    const shuf = shuffledRatings?.[id];
    const bt = btResult?.ratings?.[id];

    rows.push({
      id,
      title: level.title || id,
      source: level._source || metricRec.source || 'campaign',
      chapter: level.chapter ?? metricRec.chapter ?? 0,
      role: level.role || metricRec.role || 'exercise',
      elo,
      shuffledElo: shuf ? shuf.meanElo : elo,
      shuffledStd: shuf ? shuf.stdElo : 0,
      btTheta: bt ? bt.theta : (elo - INITIAL_ELO) * (Math.LN10 / 400),
      btElo: bt ? bt.btElo : elo,
      games,
      wins: Number(r.wins) || 0,
      losses: Number(r.losses) || 0,
      ties: Number(r.ties) || 0,
      features,
    });
  }

  assignRanks(rows, (row) => row.btTheta, 'rankBt');
  assignRanks(rows, (row) => row.shuffledElo, 'rankShuffled');
  assignRanks(rows, (row) => row.elo, 'rankElo');

  // Primary table ordering: Bradley-Terry strength descending
  rows.sort((a, b) => a.rankBt - b.rankBt);

  const featureNameSet = new Set();
  for (const row of rows) {
    for (const k of Object.keys(row.features)) featureNameSet.add(k);
  }
  const featureNames = Array.from(featureNameSet);

  const correlations = [];
  for (const name of featureNames) {
    const xs = [];
    const ysBt = [];
    const ysElo = [];
    for (const row of rows) {
      const val = row.features[name];
      if (val === null || val === undefined || !Number.isFinite(val)) continue;
      xs.push(val);
      ysBt.push(row.btTheta);
      ysElo.push(row.elo);
    }
    const btR = pearsonR(xs, ysBt);
    const btRho = spearmanRho(xs, ysBt);
    const eloR = pearsonR(xs, ysElo);
    const eloRho = spearmanRho(xs, ysElo);
    if (btR === null && btRho === null && eloR === null && eloRho === null) continue;
    correlations.push({
      feature: name,
      n: xs.length,
      btPearsonR: btR,
      btSpearmanRho: btRho,
      eloPearsonR: eloR,
      eloSpearmanRho: eloRho,
      // Backward-compatible primary aliases (Bradley-Terry strength)
      pearsonR: btR,
      spearmanRho: btRho,
    });
  }

  correlations.sort((a, b) => {
    const sa = Math.abs(a.btSpearmanRho ?? a.btPearsonR ?? a.eloSpearmanRho ?? 0);
    const sb = Math.abs(b.btSpearmanRho ?? b.btPearsonR ?? b.eloSpearmanRho ?? 0);
    return sb - sa || a.feature.localeCompare(b.feature);
  });

  const topPositive = correlations
    .filter((c) => (c.btSpearmanRho ?? c.btPearsonR ?? 0) > 0)
    .slice(0, 10);
  const topNegative = correlations
    .filter((c) => (c.btSpearmanRho ?? c.btPearsonR ?? 0) < 0)
    .slice(0, 10);

  const byEloCorr = [...correlations].sort((a, b) => {
    const sa = Math.abs(a.eloSpearmanRho ?? a.eloPearsonR ?? 0);
    const sb = Math.abs(b.eloSpearmanRho ?? b.eloPearsonR ?? 0);
    return sb - sa || a.feature.localeCompare(b.feature);
  });
  const topPositiveElo = byEloCorr
    .filter((c) => (c.eloSpearmanRho ?? c.eloPearsonR ?? 0) > 0)
    .slice(0, 8);
  const topNegativeElo = byEloCorr
    .filter((c) => (c.eloSpearmanRho ?? c.eloPearsonR ?? 0) < 0)
    .slice(0, 8);

  const elos = rows.map((r) => r.elo);
  const btElos = rows.map((r) => r.btElo);
  const shufElos = rows.map((r) => r.shuffledElo);

  return {
    inputFilesCount: resolved.inputFilesCount,
    hasMatchLog: resolved.hasMatchLog,
    totalMatches: resolved.hasMatchLog
      ? resolved.matches.length
      : Number((Array.isArray(rawInputOrList) ? rawInputOrList[0] : rawInputOrList)?.totalMatches) || 0,
    duplicatesSkipped: resolved.duplicateCount,
    shuffledPasses: passes,
    bradleyTerry: btResult
      ? {
          priorDraws,
          iterations: btResult.iterations,
          converged: btResult.converged,
          maxDelta: btResult.maxDelta,
        }
      : null,
    matchedLevels: rows.length,
    minGamesFilter: minGames,
    eloMin: elos.length ? Math.min(...elos) : null,
    eloMax: elos.length ? Math.max(...elos) : null,
    btEloMin: btElos.length ? Math.min(...btElos) : null,
    btEloMax: btElos.length ? Math.max(...btElos) : null,
    methodAgreement: {
      btVsShuffledRho: spearmanRho(btElos, shufElos),
      btVsStdEloRho: spearmanRho(btElos, elos),
      shuffledVsStdEloRho: spearmanRho(shufElos, elos),
    },
    repeatConsistency,
    correlations,
    topPositive,
    topNegative,
    topPositiveElo,
    topNegativeElo,
    rows,
  };
}

function fmtSigned(v, digits = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '   n/a';
  return (v >= 0 ? '+' : '') + v.toFixed(digits);
}

function printReport(report) {
  console.log('# BLINK— Pairwise Elo, Shuffled Elo, Bradley-Terry & Feature Analysis');
  console.log(
    `Inputs: ${report.inputFilesCount} file(s) | Unique matches: ${report.totalMatches} (${report.duplicatesSkipped} duplicates skipped) | Matched levels: ${report.matchedLevels} (minGames >= ${report.minGamesFilter})`
  );
  if (report.bradleyTerry) {
    console.log(
      `Bradley-Terry MLE: priorDraws=${report.bradleyTerry.priorDraws}, converged=${report.bradleyTerry.converged} in ${report.bradleyTerry.iterations} iters | Shuffled Elo: ${report.shuffledPasses} passes`
    );
  }
  const ma = report.methodAgreement;
  if (ma.btVsStdEloRho !== null) {
    console.log(
      `Ranker Agreement (Spearman rho): BT vs Shuffled=${fmtSigned(ma.btVsShuffledRho)} | BT vs StdElo=${fmtSigned(ma.btVsStdEloRho)} | Shuffled vs StdElo=${fmtSigned(ma.shuffledVsStdEloRho)}`
    );
  }
  console.log('');

  // 1. Side-by-side 3-method ranking table
  console.log('## Ranking Comparison (Bradley-Terry MLE vs Shuffled Elo vs Standard Elo)');
  console.log(
    'Rank | Level ID                 |  G |  W-L-T  |   BT θ | BT Elo | Shuf Elo | Std Elo | ΔRank(Elo->BT)'
  );
  console.log(
    '-----+--------------------------+----+---------+--------+--------+----------+---------+---------------'
  );
  for (const row of report.rows) {
    const wlt = `${row.wins}-${row.losses}-${row.ties}`;
    const dRank = row.rankElo - row.rankBt;
    const dStr = dRank === 0 ? '  0' : dRank > 0 ? ` +${dRank}` : ` ${dRank}`;
    console.log(
      `${String(row.rankBt).padStart(4)} | ${row.id.padEnd(24)} | ${String(row.games).padStart(2)} | ${wlt.padStart(7)} | ${fmtSigned(row.btTheta, 2).padStart(6)} | ${row.btElo.toFixed(1).padStart(6)} | ${row.shuffledElo.toFixed(1).padStart(8)} | ${row.elo.toFixed(1).padStart(7)} | ${dStr.padStart(6)} (#${row.rankElo}->#${row.rankBt})`
    );
  }

  // 2. Duplicate / Repeat Consistency Check
  console.log('');
  console.log('## Duplicate / Repeat Consistency Check');
  const rc = report.repeatConsistency;
  if (rc.totalRepeatedPairs === 0 && rc.selfAliasMatches.length === 0) {
    console.log('  No repeated pairs (direct or campaign<->prototype alias) found in merged match log.');
  } else {
    const agreePct =
      rc.agreementRate !== null ? `${(rc.agreementRate * 100).toFixed(1)}% (${rc.agreeComparisons}/${rc.totalRepeatComparisons} comparisons)` : 'n/a';
    console.log(
      `  Repeated pairs: ${rc.totalRepeatedPairs} (${rc.aliasRepeatedPairs} via campaign<->proto alias) | Unanimous pairs: ${rc.consistentPairs}/${rc.totalRepeatedPairs} | Agreement rate: ${agreePct}`
    );
    if (rc.selfAliasMatches.length > 0) {
      console.log(`  Self-alias matches (campaign vs its own duplicate proto): ${rc.selfAliasMatches.length}`);
      for (const sm of rc.selfAliasMatches) {
        console.log(`    * ${sm.idA} vs ${sm.idB} -> ${sm.outcome} (${sm.timestamp || 'no-ts'}) [canonical: ${sm.canonicalId}]`);
      }
    }
    if (rc.flipFlops.length === 0) {
      console.log('  Flip-flopped matchups: none (100% consistent)');
    } else {
      console.log(`  Flip-flopped matchups (${rc.flipFlops.length}):`);
      for (const ff of rc.flipFlops) {
        const tag = ff.hasDecisiveFlip ? 'REVERSAL' : 'SOFT-DIFF';
        const aliasTag = ff.viaAlias ? ' [alias]' : '';
        const summary = ff.occurrences
          .map((o) => `${o.idA} vs ${o.idB}=${o.outcome}(win:${o.winnerId})@${o.timestamp || '?'}`)
          .join(' ; ');
        console.log(`    - [${tag}]${aliasTag} ${ff.id1} vs ${ff.id2} (${ff.count}x, agree=${(ff.agreementRate * 100).toFixed(0)}%): ${summary}`);
      }
    }
  }

  console.log('');
  if (report.matchedLevels < 3) {
    console.log('Need at least 3 rated levels to compute Pearson r and Spearman rho correlations.');
    return;
  }

  // 3. Feature Correlations against Bradley-Terry strength and Standard Elo
  console.log('## Precomputed Feature Correlations (sorted by |BT Spearman rho|)');
  console.log('Feature                       |  N  |  BT r   |  BT rho |  Elo r  | Elo rho');
  console.log('------------------------------+-----+---------+---------+---------+--------');
  for (const c of report.correlations) {
    console.log(
      `${c.feature.padEnd(29)} | ${String(c.n).padStart(3)} | ${fmtSigned(c.btPearsonR).padStart(7)} | ${fmtSigned(c.btSpearmanRho).padStart(7)} | ${fmtSigned(c.eloPearsonR).padStart(7)} | ${fmtSigned(c.eloSpearmanRho).padStart(7)}`
    );
  }

  console.log('');
  console.log('## Top Positive Predictors (Bradley-Terry Strength)');
  if (report.topPositive.length === 0) {
    console.log('  (none)');
  } else {
    for (const c of report.topPositive) {
      console.log(
        `  + ${c.feature.padEnd(26)} BT rho=${fmtSigned(c.btSpearmanRho)}  BT r=${fmtSigned(c.btPearsonR)} | Elo rho=${fmtSigned(c.eloSpearmanRho)}  (n=${c.n})`
      );
    }
  }

  console.log('');
  console.log('## Top Negative Predictors (Bradley-Terry Strength)');
  if (report.topNegative.length === 0) {
    console.log('  (none)');
  } else {
    for (const c of report.topNegative) {
      console.log(
        `  - ${c.feature.padEnd(26)} BT rho=${fmtSigned(c.btSpearmanRho)}  BT r=${fmtSigned(c.btPearsonR)} | Elo rho=${fmtSigned(c.eloSpearmanRho)}  (n=${c.n})`
      );
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.inputs.length === 0) {
    console.error(
      'Usage: node tools/elo_analyze.js <export1.json> [export2.json ...] [--min-games 1] [--passes 500] [--metrics docs/level_metrics.json] [--json]'
    );
    process.exit(1);
  }

  const rawPayloads = args.inputs.map((p) => {
    const fullPath = path.resolve(process.cwd(), p);
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  });

  const { catalog, dupInfo } = loadLevelCatalog();
  const metricsMap = loadPrecomputedMetrics(args.metricsPath);
  const report = analyzeEloDataset(rawPayloads, catalog, {
    minGames: args.minGames,
    passes: args.passes,
    seed: args.seed,
    priorDraws: args.priorDraws,
    metricsMap,
    protoToCampaign: dupInfo.protoToCampaign,
  });

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
