import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  INITIAL_ELO,
  analyzeRepeatConsistency,
  buildExportCsv,
  buildExportPayload,
  computeBradleyTerry,
  computeMatchDeltas,
  computeShuffledElo,
  detectDuplicatePrototypes,
  kFactor,
  mergeMatches,
  pairKey,
  pearsonR,
  pickNextPair,
  recomputeRatings,
  spearmanRho,
} from '../src/elo_core.js';
import { analyzeEloDataset, loadLevelCatalog, loadPrecomputedMetrics } from '../tools/elo_analyze.js';

test('Elo K-factor, updates, tie handling, and exact Undo recomputation', () => {
  assert.equal(kFactor(0), 32);
  assert.equal(kFactor(9), 32);
  assert.equal(kFactor(10), 16);
  assert.equal(kFactor(25), 16);

  const dWin = computeMatchDeltas(1500, 0, 1500, 0, 'A');
  assert.equal(dWin.deltaA, 16);
  assert.equal(dWin.deltaB, -16);

  const dTie = computeMatchDeltas(1500, 0, 1500, 0, 'TIE');
  assert.equal(dTie.deltaA, 0);
  assert.equal(dTie.deltaB, 0);

  const ids = ['L1', 'L2', 'L3'];
  const matches = [
    { timestamp: '2026-01-01T00:00:00Z', idA: 'L1', idB: 'L2', outcome: 'A', deltaA: 16, deltaB: -16 },
    { timestamp: '2026-01-01T00:01:00Z', idA: 'L2', idB: 'L3', outcome: 'TIE', deltaA: 0, deltaB: 0 },
  ];
  const r2 = recomputeRatings(ids, matches);
  assert.equal(r2.L1.elo, 1516);
  assert.equal(r2.L1.wins, 1);
  assert.equal(r2.L2.games, 2);
  assert.equal(r2.L3.ties, 1);

  // Undoing last match returns exact state after match 1
  const r1 = recomputeRatings(ids, matches.slice(0, 1));
  assert.equal(r1.L1.elo, 1516);
  assert.equal(r1.L2.elo, 1484);
  assert.equal(r1.L3.elo, INITIAL_ELO);
  assert.equal(r1.L3.games, 0);
});

test('Smart pair matchmaking prefers fewest games, closest Elo, cycles cleanly, and avoids repeats', () => {
  const poolIds = ['A', 'B', 'C', 'D'];
  const ratings = {
    A: { elo: 1550, games: 2 },
    B: { elo: 1500, games: 0 },
    C: { elo: 1505, games: 0 },
    D: { elo: 1450, games: 2 },
  };
  const seen = new Set();
  const picked = pickNextPair(poolIds, ratings, seen, null, () => 0.1);
  assert.ok(picked);
  // B and C both have 0 games -> must be paired together first!
  assert.equal(pairKey(picked.idA, picked.idB), pairKey('B', 'C'));
  assert.equal(picked.cycleReset, false);

  // Cycle exhaustion across 3 levels (3 unique unordered pairs)
  const smallPool = ['X', 'Y', 'Z'];
  const smallRatings = recomputeRatings(smallPool, []);
  const smallSeen = new Set();
  for (let i = 0; i < 3; i++) {
    const p = pickNextPair(smallPool, smallRatings, smallSeen, null, () => 0.25);
    assert.equal(p.cycleReset, false);
    const k = pairKey(p.idA, p.idB);
    assert.ok(!smallSeen.has(k), `Repeated pair before cycle completed: ${k}`);
    smallSeen.add(k);
  }
  const p4 = pickNextPair(smallPool, smallRatings, smallSeen, null, () => 0.25);
  assert.equal(p4.cycleReset, true);
});

test('Pearson r, Spearman rho, CSV/JSON export, and elo_analyze integration', () => {
  assert.ok(Math.abs(pearsonR([1, 2, 3, 4], [2, 4, 6, 8]) - 1) < 1e-9);
  assert.ok(Math.abs(pearsonR([1, 2, 3, 4], [8, 6, 4, 2]) + 1) < 1e-9);
  assert.equal(pearsonR([5, 5, 5, 5], [1, 2, 3, 4]), null);
  assert.ok(Math.abs(spearmanRho([1, 2, 3, 4], [10, 20, 100, 1000]) - 1) < 1e-9);

  const camp = JSON.parse(fs.readFileSync(new URL('../src/levels/campaign.json', import.meta.url), 'utf8'));
  const sample = camp.slice(0, 6);
  const catalog = new Map(sample.map((l) => [l.id, { ...l, _source: 'campaign' }]));
  const ids = sample.map((l) => l.id);
  const matches = [
    { timestamp: '2026-01-01T00:00:00Z', idA: ids[0], idB: ids[1], outcome: 'B' },
    { timestamp: '2026-01-01T00:01:00Z', idA: ids[2], idB: ids[3], outcome: 'B' },
    { timestamp: '2026-01-01T00:02:00Z', idA: ids[4], idB: ids[5], outcome: 'B' },
    { timestamp: '2026-01-01T00:03:00Z', idA: ids[1], idB: ids[5], outcome: 'B' },
  ];
  const ratings = recomputeRatings(ids, matches);
  const payload = buildExportPayload(sample, matches, ratings);
  const csv = buildExportCsv(sample, ratings);
  assert.equal(payload.totalMatches, 4);
  assert.ok(csv.startsWith('rank,id,title,source,chapter,role,elo,wins,losses,ties,games\n'));

  const analysis = analyzeEloDataset(payload, catalog, { minGames: 1 });
  assert.equal(analysis.matchedLevels, 6);
  assert.ok(analysis.correlations.length > 0);
  assert.ok(analysis.correlations.some((c) => c.feature === 'legalSpace'));
  assert.ok(analysis.correlations.some((c) => c.feature === 'ticks'));
});

test('mergeMatches deduplicates exact keys and sorts chronologically', () => {
  const existing = [
    { timestamp: '2026-05-01T10:05:00Z', idA: 'L1', idB: 'L2', outcome: 'A' },
    { timestamp: '2026-05-01T10:10:00Z', idA: 'L2', idB: 'L3', outcome: 'B' },
  ];
  const incoming = [
    // Duplicate of existing[0]
    { timestamp: '2026-05-01T10:05:00Z', idA: 'L1', idB: 'L2', outcome: 'A' },
    // Earlier timestamp from mobile device
    { timestamp: '2026-05-01T09:00:00Z', idA: 'L1', idB: 'L3', outcome: 'TIE' },
    // Duplicate within incoming itself
    { timestamp: '2026-05-01T09:00:00Z', idA: 'L1', idB: 'L3', outcome: 'TIE' },
    // Same pair & outcome but distinct timestamp -> NOT a duplicate
    { timestamp: '2026-05-01T11:00:00Z', idA: 'L1', idB: 'L2', outcome: 'A' },
  ];
  const res = mergeMatches(existing, incoming);
  assert.equal(res.addedCount, 2);
  assert.equal(res.duplicateCount, 2);
  assert.equal(res.matches.length, 4);
  assert.equal(res.matches[0].timestamp, '2026-05-01T09:00:00Z');
  assert.equal(res.matches[3].timestamp, '2026-05-01T11:00:00Z');
});

test('detectDuplicatePrototypes identifies all 9 campaign duplicates (100 -> 91 unique)', () => {
  const { campaignLevels, protoLevels, dupInfo } = loadLevelCatalog();
  assert.equal(campaignLevels.length, 80);
  assert.equal(protoLevels.length, 20);
  assert.equal(dupInfo.duplicateProtoIds.size, 9);
  assert.equal(campaignLevels.length + protoLevels.length - dupInfo.duplicateProtoIds.size, 91);
  assert.equal(dupInfo.protoToCampaign.get('proto-b2-03-pinhole'), 'ch4-07-pinhole');
  assert.equal(dupInfo.protoToCampaign.get('proto-b3-03-ratchet'), 'ch3-07-ratchet');
  assert.equal(dupInfo.protoToCampaign.get('proto-b3-01-escapement'), 'ch6-05-escapement');
});

test('Shuffled Elo, Bradley-Terry MLE, and repeat/alias consistency work accurately', () => {
  const ids = ['ch1-04-canal', 'ch3-07-sluice', 'ch4-07-tintgate', 'proto-r1-01-sluice'];
  const matches = [
    { timestamp: '2026-05-01T10:00:00Z', idA: 'ch1-04-canal', idB: 'ch3-07-sluice', outcome: 'A' },
    { timestamp: '2026-05-01T10:01:00Z', idA: 'ch3-07-sluice', idB: 'ch4-07-tintgate', outcome: 'A' },
    { timestamp: '2026-05-01T10:02:00Z', idA: 'ch1-04-canal', idB: 'ch4-07-tintgate', outcome: 'A' },
    // Repeat via prototype alias (proto-r1-01-sluice === ch3-07-sluice), reversing earlier outcome!
    { timestamp: '2026-05-01T10:03:00Z', idA: 'proto-r1-01-sluice', idB: 'ch1-04-canal', outcome: 'A' },
    // Direct consistent repeat
    { timestamp: '2026-05-01T10:04:00Z', idA: 'ch1-04-canal', idB: 'ch4-07-tintgate', outcome: 'A' },
  ];

  // Deterministic 500-pass Shuffled Elo
  const shuf1 = computeShuffledElo(ids, matches, { passes: 500, seed: 42 });
  const shuf2 = computeShuffledElo(ids, matches, { passes: 500, seed: 42 });
  assert.equal(shuf1['ch1-04-canal'].meanElo, shuf2['ch1-04-canal'].meanElo);
  assert.ok(shuf1['ch1-04-canal'].meanElo > shuf1['ch4-07-tintgate'].meanElo);

  // Regularized Bradley-Terry MLE stays finite even for undefeated/winless levels
  const bt = computeBradleyTerry(ids, matches, { priorDraws: 0.5 });
  assert.equal(bt.converged, true);
  assert.ok(Number.isFinite(bt.ratings['proto-r1-01-sluice'].theta));
  assert.ok(Number.isFinite(bt.ratings['ch4-07-tintgate'].theta));
  assert.ok(bt.ratings['ch1-04-canal'].theta > bt.ratings['ch4-07-tintgate'].theta);

  // Repeat & alias consistency check
  const aliasMap = new Map([['proto-r1-01-sluice', 'ch3-07-sluice']]);
  const rc = analyzeRepeatConsistency(matches, aliasMap);
  assert.equal(rc.totalRepeatedPairs, 2);
  assert.equal(rc.aliasRepeatedPairs, 1);
  assert.equal(rc.consistentPairs, 1);
  assert.equal(rc.flipFlops.length, 1);
  assert.equal(rc.flipFlops[0].viaAlias, true);
  assert.equal(rc.flipFlops[0].hasDecisiveFlip, true);
  assert.equal(rc.agreementRate, 0.5);
});

test('Precomputed docs/level_metrics.json covers campaign, prototypes, light_prototypes, and swarm_candidates_light with complete schema', () => {
  const { catalog } = loadLevelCatalog();
  const metrics = loadPrecomputedMetrics();
  assert.ok(metrics.size >= catalog.size, `Expected at least ${catalog.size} metric entries, got ${metrics.size}`);
  for (const id of catalog.keys()) {
    assert.ok(metrics.has(id), `Missing precomputed metrics for ${id}`);
  }
  for (const [id, rec] of metrics.entries()) {
    assert.ok(rec, `Missing precomputed metrics for ${id}`);
    assert.equal(typeof rec.totalPlacements, 'number');
    assert.equal(typeof rec.minTicks, 'number');
    assert.equal(typeof rec.chainBlockCount, 'number');
    assert.equal(typeof rec.vacateCount, 'number');
    assert.ok(['NONE', 'LR', 'TB', 'ROT180', 'ROT90'].includes(rec.symmetryClass));
    assert.equal(typeof rec.WALL_BOUNCE, 'boolean');
    assert.equal(typeof rec.OVERLAP_REQUIRED, 'boolean');
    assert.equal(typeof rec.MULTI_BLINK_REQUIRED, 'boolean');
    assert.equal(typeof rec.hasLightArrows, 'boolean');
    if (rec.blinks === 1) assert.equal(rec.ablationSingleBlink, null);
    if (rec.mode === 'switcheroo') assert.equal(rec.ablationOverlapDisabled, null);
  }
});
