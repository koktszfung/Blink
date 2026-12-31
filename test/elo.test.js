import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  INITIAL_ELO,
  buildExportCsv,
  buildExportPayload,
  computeMatchDeltas,
  kFactor,
  pairKey,
  pearsonR,
  pickNextPair,
  recomputeRatings,
  spearmanRho,
} from '../src/elo_core.js';
import { analyzeEloDataset } from '../tools/elo_analyze.js';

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
