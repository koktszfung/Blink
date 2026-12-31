/**
 * BLINK— Pure Pairwise Elo Rating, Smart Matchmaking, Export & Correlation Core
 * DOM-free ES module shared by src/ui/ranker.js, tools/elo_analyze.js, and unit tests.
 */

export const INITIAL_ELO = 1500;
export const K_NEW = 32;
export const K_MATURE = 16;
export const K_THRESHOLD_GAMES = 10;

export function kFactor(gamesPlayed) {
  return gamesPlayed < K_THRESHOLD_GAMES ? K_NEW : K_MATURE;
}

export function expectedScore(eloA, eloB) {
  return 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
}

/**
 * Compute standard Elo rating deltas for one pairwise match.
 * @param {number} eloA
 * @param {number} gamesA
 * @param {number} eloB
 * @param {number} gamesB
 * @param {'A'|'B'|'TIE'} outcome
 */
export function computeMatchDeltas(eloA, gamesA, eloB, gamesB, outcome) {
  const expA = expectedScore(eloA, eloB);
  const expB = 1 - expA;
  const scoreA = outcome === 'A' ? 1 : outcome === 'B' ? 0 : 0.5;
  const scoreB = 1 - scoreA;
  const deltaA = kFactor(gamesA) * (scoreA - expA);
  const deltaB = kFactor(gamesB) * (scoreB - expB);
  return { deltaA, deltaB };
}

/**
 * Canonical unordered pair key for cycle deduplication.
 */
export function pairKey(idA, idB) {
  return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
}

/**
 * Recompute exact ratings map from an ordered match history.
 * Guaranteeing zero drift across Undo, pool changes, and reload.
 */
export function recomputeRatings(levelIds, matches = []) {
  const ratings = {};
  const ensure = (id) => {
    if (!ratings[id]) {
      ratings[id] = {
        id,
        elo: INITIAL_ELO,
        wins: 0,
        losses: 0,
        ties: 0,
        games: 0,
      };
    }
    return ratings[id];
  };

  for (const id of levelIds) ensure(id);

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    if (!m || !m.idA || !m.idB) continue;
    const ra = ensure(m.idA);
    const rb = ensure(m.idB);
    const { deltaA, deltaB } = computeMatchDeltas(ra.elo, ra.games, rb.elo, rb.games, m.outcome);
    ra.elo += deltaA;
    rb.elo += deltaB;
    ra.games++;
    rb.games++;
    if (m.outcome === 'A') {
      ra.wins++;
      rb.losses++;
    } else if (m.outcome === 'B') {
      rb.wins++;
      ra.losses++;
    } else {
      ra.ties++;
      rb.ties++;
    }
  }

  return ratings;
}

/**
 * Smart pair matchmaking:
 * - Prefers pairs with fewest total games played (minimizing min(gamesA, gamesB) then gamesA + gamesB)
 *   and closest current Elo (|eloA - eloB|).
 * - Avoids repeating the exact same unordered pair until all pairs in the active pool cycle.
 * - Randomizes A/B side to eliminate left/right position bias.
 *
 * Returns { idA, idB, cycleReset } or null if poolIds.length < 2.
 */
export function pickNextPair(
  poolIds,
  ratings,
  seenPairsSet = new Set(),
  lastPairKey = null,
  rng = Math.random
) {
  const n = poolIds.length;
  if (n < 2) return null;

  const getStats = (id) => ratings[id] || { elo: INITIAL_ELO, games: 0 };

  const gatherCandidates = (ignoreSeen, ignoreLast) => {
    const cands = [];
    for (let i = 0; i < n; i++) {
      const id1 = poolIds[i];
      const s1 = getStats(id1);
      for (let j = i + 1; j < n; j++) {
        const id2 = poolIds[j];
        const key = pairKey(id1, id2);
        if (!ignoreSeen && seenPairsSet.has(key)) continue;
        if (!ignoreLast && lastPairKey && key === lastPairKey) continue;
        const s2 = getStats(id2);
        cands.push({
          id1,
          id2,
          minGames: Math.min(s1.games, s2.games),
          sumGames: s1.games + s2.games,
          eloDiff: Math.abs(s1.elo - s2.elo),
        });
      }
    }
    return cands;
  };

  let cycleReset = false;
  let candidates = gatherCandidates(false, false);
  if (candidates.length === 0) {
    // Either only lastPairKey remained unseen, or all pairs in the pool have cycled
    const withoutLastGuard = gatherCandidates(false, true);
    if (withoutLastGuard.length > 0) {
      candidates = withoutLastGuard;
    } else {
      cycleReset = true;
      candidates = gatherCandidates(true, false);
      if (candidates.length === 0) {
        candidates = gatherCandidates(true, true);
      }
    }
  }

  // Sort by fewest games first (minGames, then sumGames), then closest Elo
  candidates.sort((a, b) => {
    if (a.minGames !== b.minGames) return a.minGames - b.minGames;
    if (a.sumGames !== b.sumGames) return a.sumGames - b.sumGames;
    return a.eloDiff - b.eloDiff;
  });

  // Sample randomly among top-tier tied/near-tied pairs (within 15 Elo of best in same game-count bucket)
  const best = candidates[0];
  let bandEnd = 1;
  while (
    bandEnd < candidates.length &&
    candidates[bandEnd].minGames === best.minGames &&
    candidates[bandEnd].sumGames === best.sumGames &&
    candidates[bandEnd].eloDiff <= best.eloDiff + 15
  ) {
    bandEnd++;
  }
  const chosen = candidates[Math.floor(rng() * bandEnd)];

  // Randomize A/B left-right assignment to eliminate position bias
  if (rng() < 0.5) {
    return { idA: chosen.id1, idB: chosen.id2, cycleReset };
  }
  return { idA: chosen.id2, idB: chosen.id1, cycleReset };
}

/**
 * Return sorted leaderboard entries for the given levels & ratings map.
 */
export function buildLeaderboard(levels, ratings) {
  const rows = levels.map((lvl) => {
    const r = ratings[lvl.id] || { elo: INITIAL_ELO, wins: 0, losses: 0, ties: 0, games: 0 };
    return {
      id: lvl.id,
      title: lvl.title || lvl.id,
      source: lvl._source || 'campaign',
      chapter: lvl.chapter ?? 0,
      role: lvl.role || 'exercise',
      elo: Math.round(r.elo * 10) / 10,
      eloRaw: r.elo,
      wins: r.wins,
      losses: r.losses,
      ties: r.ties,
      games: r.games,
    };
  });

  rows.sort((a, b) => {
    if (b.eloRaw !== a.eloRaw) return b.eloRaw - a.eloRaw;
    if (b.games !== a.games) return b.games - a.games;
    return a.id.localeCompare(b.id);
  });

  return rows.map((row, idx) => ({
    rank: idx + 1,
    ...row,
  }));
}

/**
 * Build JSON export payload consumed by tools/elo_analyze.js.
 */
export function buildExportPayload(levels, matches, ratings) {
  const leaderboard = buildLeaderboard(levels, ratings).map(({ eloRaw, ...rest }) => rest);
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    initialElo: INITIAL_ELO,
    totalMatches: matches.length,
    ratings: Object.fromEntries(
      Object.entries(ratings).map(([id, r]) => [
        id,
        {
          elo: Math.round(r.elo * 100) / 100,
          wins: r.wins,
          losses: r.losses,
          ties: r.ties,
          games: r.games,
        },
      ])
    ),
    leaderboard,
    matches,
  };
}

/**
 * Escape a CSV field safely.
 */
function csvCell(val) {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Build CSV export string for spreadsheet analysis.
 */
export function buildExportCsv(levels, ratings) {
  const board = buildLeaderboard(levels, ratings);
  const lines = ['rank,id,title,source,chapter,role,elo,wins,losses,ties,games'];
  for (const row of board) {
    lines.push(
      [
        row.rank,
        row.id,
        row.title,
        row.source,
        row.chapter,
        row.role,
        row.elo.toFixed(1),
        row.wins,
        row.losses,
        row.ties,
        row.games,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return lines.join('\n') + '\n';
}

// =====================================================================
// STATISTICAL CORRELATION HELPERS (PEARSON r & SPEARMAN rho)
// =====================================================================

/**
 * Compute Pearson product-moment correlation coefficient r for paired numeric arrays.
 * Returns null if fewer than 3 pairs or either array has zero variance.
 */
export function pearsonR(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return null;
  return num / den;
}

/**
 * Compute average ranks (handling ties cleanly) for Spearman's rho.
 */
function averageRanks(values) {
  const n = values.length;
  const indexed = values.map((v, idx) => ({ v, idx })).sort((a, b) => a.v - b.v);
  const ranks = new Float64Array(n);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && indexed[j + 1].v === indexed[i].v) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].idx] = avgRank;
    i = j + 1;
  }
  return ranks;
}

/**
 * Compute Spearman rank correlation coefficient rho (with exact tie handling).
 */
export function spearmanRho(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const rx = averageRanks(xs.slice(0, n));
  const ry = averageRanks(ys.slice(0, n));
  return pearsonR(rx, ry);
}
