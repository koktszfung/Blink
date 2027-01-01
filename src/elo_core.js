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

// =====================================================================
// MATCH DEDUPLICATION, CHRONOLOGICAL MERGING & DUPLICATE PROTOTYPE MAP
// =====================================================================

/**
 * Exact deduplication key for a pairwise match record.
 */
export function matchDedupKey(match) {
  return `${match?.timestamp ?? ''}::${match?.idA ?? ''}::${match?.idB ?? ''}::${match?.outcome ?? ''}`;
}

/**
 * Validate whether an object looks like a valid pairwise match record.
 */
export function isValidMatchRecord(m) {
  return Boolean(
    m &&
      typeof m === 'object' &&
      typeof m.idA === 'string' &&
      m.idA.length > 0 &&
      typeof m.idB === 'string' &&
      m.idB.length > 0 &&
      (m.outcome === 'A' || m.outcome === 'B' || m.outcome === 'TIE')
  );
}

/**
 * Extract an array of match records from an exported ranker JSON payload (or bare array).
 */
export function extractMatchesFromPayload(raw) {
  if (Array.isArray(raw)) return raw.filter(isValidMatchRecord);
  if (raw && typeof raw === 'object' && Array.isArray(raw.matches)) {
    return raw.matches.filter(isValidMatchRecord);
  }
  return [];
}

/**
 * Compare two match records chronologically (ISO timestamp parse, then string tie-break, then stable index).
 */
function compareMatchChrono(a, b) {
  const ta = Date.parse(a.m.timestamp || '');
  const tb = Date.parse(b.m.timestamp || '');
  const aValid = Number.isFinite(ta);
  const bValid = Number.isFinite(tb);
  if (aValid && bValid && ta !== tb) return ta - tb;
  const sa = String(a.m.timestamp || '');
  const sb = String(b.m.timestamp || '');
  if (sa !== sb) return sa < sb ? -1 : 1;
  return a.idx - b.idx;
}

/**
 * Merge incoming matches into existing matches:
 * - Deduplicates on exact key (timestamp + idA + idB + outcome)
 * - Sorts chronologically
 * - Returns { matches, addedCount, duplicateCount }
 */
export function mergeMatches(existingMatches = [], incomingMatches = []) {
  const seen = new Set();
  const indexed = [];
  let seq = 0;

  for (const m of existingMatches || []) {
    if (!isValidMatchRecord(m)) continue;
    const key = matchDedupKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    indexed.push({ m: { ...m }, idx: seq++ });
  }

  let addedCount = 0;
  let duplicateCount = 0;
  for (const m of incomingMatches || []) {
    if (!isValidMatchRecord(m)) continue;
    const key = matchDedupKey(m);
    if (seen.has(key)) {
      duplicateCount++;
      continue;
    }
    seen.add(key);
    indexed.push({ m: { ...m }, idx: seq++ });
    addedCount++;
  }

  indexed.sort(compareMatchChrono);
  return {
    matches: indexed.map((entry) => entry.m),
    addedCount,
    duplicateCount,
  };
}

/**
 * Normalize a level title for cross-pool duplicate detection.
 */
export function normalizeLevelTitle(title) {
  return String(title || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Canonical geometry + piece fingerprint for exact board duplicate detection.
 */
export function levelGeometryFingerprint(level) {
  if (!level || typeof level !== 'object') return '';
  const sortTuples = (arr) =>
    [...(arr || [])]
      .map((item) => (Array.isArray(item) ? item.join(',') : String(item)))
      .sort()
      .join('|');
  const sortArrows = (arr) =>
    [...(arr || [])]
      .map((a) => `${a.r ?? ''},${a.c ?? ''},${a.dir || ''},${a.turn || 'CW'},${a.color || 'black'}`)
      .sort()
      .join('|');
  const sortScraps = (arr) =>
    [...(arr || [])]
      .map((s) => {
        const sh = [...(s.shape || [])]
          .sort((a, b) => a[0] - b[0] || a[1] - b[1])
          .map(([r, c]) => `${r},${c}`)
          .join(';');
        const pin = Array.isArray(s.pinnedAt) ? s.pinnedAt.join(',') : '';
        return `${s.kind || 'opaque'}:${sh}:${pin}`;
      })
      .sort()
      .join('|');

  return JSON.stringify({
    mode: level.mode || 'standard',
    rows: level.rows || 0,
    cols: level.cols || 0,
    blinks: level.blinks || 1,
    walls: sortTuples(level.walls),
    edgeWalls: sortTuples(level.edgeWalls),
    targets: sortTuples(level.targets),
    arrows: sortArrows(level.arrows),
    trayArrows: sortArrows(level.trayArrows),
    scraps: sortScraps(level.scraps),
  });
}

/**
 * Detect prototype levels that duplicate a campaign level by normalized title
 * OR identical board geometry/scraps/arrows/targets.
 */
export function detectDuplicatePrototypes(campaignLevels = [], protoLevels = []) {
  const byTitle = new Map();
  const byGeometry = new Map();

  for (const lvl of campaignLevels) {
    if (!lvl?.id) continue;
    const nt = normalizeLevelTitle(lvl.title);
    if (nt && !byTitle.has(nt)) byTitle.set(nt, lvl.id);
    const fp = levelGeometryFingerprint(lvl);
    if (fp && !byGeometry.has(fp)) byGeometry.set(fp, lvl.id);
  }

  const duplicateProtoIds = new Set();
  const protoToCampaign = new Map();
  const campaignToProtos = new Map();
  const duplicates = [];

  for (const proto of protoLevels) {
    if (!proto?.id) continue;
    const nt = normalizeLevelTitle(proto.title);
    const fp = levelGeometryFingerprint(proto);
    const titleMatch = nt ? byTitle.get(nt) || null : null;
    const geomMatch = fp ? byGeometry.get(fp) || null : null;
    const campaignId = geomMatch || titleMatch;
    if (!campaignId) continue;

    duplicateProtoIds.add(proto.id);
    protoToCampaign.set(proto.id, campaignId);
    if (!campaignToProtos.has(campaignId)) campaignToProtos.set(campaignId, []);
    campaignToProtos.get(campaignId).push(proto.id);

    const matchedBy =
      geomMatch && titleMatch && geomMatch === titleMatch
        ? 'title+geometry'
        : geomMatch
          ? 'geometry'
          : 'title';
    duplicates.push({
      protoId: proto.id,
      campaignId,
      title: proto.title || proto.id,
      matchedBy,
    });
  }

  return {
    duplicateProtoIds,
    protoToCampaign,
    campaignToProtos,
    duplicates,
  };
}

// =====================================================================
// DETERMINISTIC MULTI-PASS SHUFFLED ELO & BRADLEY-TERRY MLE
// =====================================================================

/**
 * Fast deterministic Mulberry32 PRNG.
 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Multi-Pass Shuffled Elo:
 * Mean rating over `passes` (default 500) deterministic random orderings of matches
 * to eliminate chronological order bias.
 */
export function computeShuffledElo(levelIds, matches = [], { passes = 500, seed = 0x51a7e10 } = {}) {
  const idList = [];
  const idToIdx = new Map();
  const addId = (id) => {
    if (!id || idToIdx.has(id)) return;
    idToIdx.set(id, idList.length);
    idList.push(id);
  };
  for (const id of levelIds || []) addId(id);

  const validMatches = [];
  for (const m of matches || []) {
    if (!isValidMatchRecord(m)) continue;
    addId(m.idA);
    addId(m.idB);
    validMatches.push({
      a: idToIdx.get(m.idA),
      b: idToIdx.get(m.idB),
      scoreA: m.outcome === 'A' ? 1 : m.outcome === 'B' ? 0 : 0.5,
    });
  }

  const n = idList.length;
  const mLen = validMatches.length;
  const numPasses = Math.max(1, Math.floor(passes));
  const sum = new Float64Array(n);
  const sumSq = new Float64Array(n);
  const minArr = new Float64Array(n).fill(Infinity);
  const maxArr = new Float64Array(n).fill(-Infinity);

  if (mLen === 0) {
    const out = {};
    for (let i = 0; i < n; i++) {
      out[idList[i]] = {
        id: idList[i],
        elo: INITIAL_ELO,
        meanElo: INITIAL_ELO,
        stdElo: 0,
        minElo: INITIAL_ELO,
        maxElo: INITIAL_ELO,
      };
    }
    return out;
  }

  const rng = mulberry32(seed);
  const order = new Int32Array(mLen);
  for (let i = 0; i < mLen; i++) order[i] = i;

  const elo = new Float64Array(n);
  const games = new Int32Array(n);

  for (let p = 0; p < numPasses; p++) {
    // Fisher-Yates shuffle
    for (let i = mLen - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    elo.fill(INITIAL_ELO);
    games.fill(0);

    for (let k = 0; k < mLen; k++) {
      const match = validMatches[order[k]];
      const a = match.a;
      const b = match.b;
      const ea = elo[a];
      const eb = elo[b];
      const expA = 1 / (1 + Math.pow(10, (eb - ea) / 400));
      const scoreA = match.scoreA;
      const kA = games[a] < K_THRESHOLD_GAMES ? K_NEW : K_MATURE;
      const kB = games[b] < K_THRESHOLD_GAMES ? K_NEW : K_MATURE;
      elo[a] = ea + kA * (scoreA - expA);
      elo[b] = eb + kB * ((1 - scoreA) - (1 - expA));
      games[a]++;
      games[b]++;
    }

    for (let i = 0; i < n; i++) {
      const v = elo[i];
      sum[i] += v;
      sumSq[i] += v * v;
      if (v < minArr[i]) minArr[i] = v;
      if (v > maxArr[i]) maxArr[i] = v;
    }
  }

  const out = {};
  for (let i = 0; i < n; i++) {
    const mean = sum[i] / numPasses;
    const variance = Math.max(0, sumSq[i] / numPasses - mean * mean);
    out[idList[i]] = {
      id: idList[i],
      elo: mean,
      meanElo: mean,
      stdElo: Math.sqrt(variance),
      minElo: minArr[i],
      maxElo: maxArr[i],
    };
  }
  return out;
}

/**
 * Regularized Bradley-Terry MLE via Hunter's MM algorithm.
 * Uses a light virtual draw prior (`priorDraws`, default 0.5 virtual draw = 0.25 win + 0.25 loss
 * against a fixed reference anchor at log-strength 0) so undefeated/winless levels stay finite
 * and disconnected graphs remain uniquely identifiable.
 *
 * Returns { ratings: { [id]: { id, theta, btElo, strength, games } }, iterations, converged, maxDelta }.
 */
export function computeBradleyTerry(
  levelIds,
  matches = [],
  { priorDraws = 0.5, maxIter = 500, tol = 1e-8 } = {}
) {
  const idList = [];
  const idToIdx = new Map();
  const addId = (id) => {
    if (!id || idToIdx.has(id)) return;
    idToIdx.set(id, idList.length);
    idList.push(id);
  };
  for (const id of levelIds || []) addId(id);

  // Pairwise win/count adjacency lists for fast MM iterations
  const pairCounts = new Map(); // "lo:hi" -> { lo, hi, n, wLo, wHi }
  const gamesByIdx = [];

  for (const m of matches || []) {
    if (!isValidMatchRecord(m) || m.idA === m.idB) continue;
    addId(m.idA);
    addId(m.idB);
    const a = idToIdx.get(m.idA);
    const b = idToIdx.get(m.idB);
    gamesByIdx[a] = (gamesByIdx[a] || 0) + 1;
    gamesByIdx[b] = (gamesByIdx[b] || 0) + 1;

    const lo = a < b ? a : b;
    const hi = a < b ? b : a;
    const pk = `${lo}:${hi}`;
    let entry = pairCounts.get(pk);
    if (!entry) {
      entry = { lo, hi, n: 0, wLo: 0, wHi: 0 };
      pairCounts.set(pk, entry);
    }
    entry.n += 1;
    if (m.outcome === 'A') {
      if (a === lo) entry.wLo += 1;
      else entry.wHi += 1;
    } else if (m.outcome === 'B') {
      if (b === lo) entry.wLo += 1;
      else entry.wHi += 1;
    } else {
      entry.wLo += 0.5;
      entry.wHi += 0.5;
    }
  }

  const n = idList.length;
  const alpha = Math.max(1e-6, Number(priorDraws) || 0.5);
  const wins = new Float64Array(n).fill(alpha / 2);
  const adj = Array.from({ length: n }, () => []);

  for (const entry of pairCounts.values()) {
    wins[entry.lo] += entry.wLo;
    wins[entry.hi] += entry.wHi;
    adj[entry.lo].push([entry.hi, entry.n]);
    adj[entry.hi].push([entry.lo, entry.n]);
  }

  const p = new Float64Array(n).fill(1.0);
  let iterations = 0;
  let converged = false;
  let maxDelta = 0;

  for (let iter = 1; iter <= maxIter; iter++) {
    iterations = iter;
    maxDelta = 0;
    for (let i = 0; i < n; i++) {
      if ((gamesByIdx[i] || 0) === 0) continue;
      let denom = alpha / (p[i] + 1.0);
      const neighbors = adj[i];
      for (let k = 0; k < neighbors.length; k++) {
        const [j, nij] = neighbors[k];
        denom += nij / (p[i] + p[j]);
      }
      const nextP = wins[i] / denom;
      const delta = Math.abs(Math.log(nextP) - Math.log(p[i]));
      if (delta > maxDelta) maxDelta = delta;
      p[i] = nextP;
    }
    if (maxDelta < tol) {
      converged = true;
      break;
    }
  }

  // Center log-strengths across played levels so mean theta = 0 (btElo = 1500)
  let sumTheta = 0;
  let playedCount = 0;
  const rawTheta = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if ((gamesByIdx[i] || 0) > 0) {
      rawTheta[i] = Math.log(p[i]);
      sumTheta += rawTheta[i];
      playedCount++;
    }
  }
  const meanTheta = playedCount > 0 ? sumTheta / playedCount : 0;
  const eloScale = 400 / Math.LN10;

  const ratings = {};
  for (let i = 0; i < n; i++) {
    const games = gamesByIdx[i] || 0;
    const theta = games > 0 ? rawTheta[i] - meanTheta : 0;
    ratings[idList[i]] = {
      id: idList[i],
      theta,
      btElo: INITIAL_ELO + eloScale * theta,
      strength: Math.exp(theta),
      games,
    };
  }

  return { ratings, iterations, converged, maxDelta };
}

/**
 * Duplicate / Repeat Consistency Check across merged matches, mapping duplicate
 * prototype IDs to their canonical campaign IDs when `protoToCampaign` is provided.
 */
export function analyzeRepeatConsistency(matches = [], protoToCampaign = new Map()) {
  const resolveId = (id) => (protoToCampaign && protoToCampaign.get(id)) || id;
  const groups = new Map();
  const selfAliasMatches = [];

  for (const m of matches || []) {
    if (!isValidMatchRecord(m)) continue;
    const canonA = resolveId(m.idA);
    const canonB = resolveId(m.idB);
    const usedAlias = canonA !== m.idA || canonB !== m.idB;

    if (canonA === canonB) {
      selfAliasMatches.push({
        canonicalId: canonA,
        idA: m.idA,
        idB: m.idB,
        outcome: m.outcome,
        timestamp: m.timestamp || null,
      });
      continue;
    }

    const lowId = canonA < canonB ? canonA : canonB;
    const highId = canonA < canonB ? canonB : canonA;
    const key = `${lowId}::${highId}`;

    let normOutcome = 'TIE';
    if (m.outcome === 'A') normOutcome = canonA === lowId ? 'LOW' : 'HIGH';
    else if (m.outcome === 'B') normOutcome = canonB === lowId ? 'LOW' : 'HIGH';

    let grp = groups.get(key);
    if (!grp) {
      grp = { lowId, highId, viaAlias: false, occurrences: [] };
      groups.set(key, grp);
    }
    if (usedAlias) grp.viaAlias = true;
    grp.occurrences.push({
      timestamp: m.timestamp || null,
      idA: m.idA,
      idB: m.idB,
      outcome: m.outcome,
      normOutcome,
      winnerId: normOutcome === 'LOW' ? lowId : normOutcome === 'HIGH' ? highId : 'TIE',
      usedAlias,
    });
  }

  let totalRepeatedPairs = 0;
  let aliasRepeatedPairs = 0;
  let consistentPairs = 0;
  let totalRepeatComparisons = 0;
  let agreeComparisons = 0;
  let decisiveFlipComparisons = 0;
  const flipFlops = [];

  for (const grp of groups.values()) {
    const k = grp.occurrences.length;
    if (k < 2) continue;
    totalRepeatedPairs++;
    if (grp.viaAlias) aliasRepeatedPairs++;

    let pairAgrees = 0;
    let pairComps = 0;
    let hasDecisiveFlip = false;
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        pairComps++;
        const oi = grp.occurrences[i].normOutcome;
        const oj = grp.occurrences[j].normOutcome;
        if (oi === oj) {
          pairAgrees++;
        } else if ((oi === 'LOW' && oj === 'HIGH') || (oi === 'HIGH' && oj === 'LOW')) {
          hasDecisiveFlip = true;
          decisiveFlipComparisons++;
        }
      }
    }

    totalRepeatComparisons += pairComps;
    agreeComparisons += pairAgrees;
    if (pairAgrees === pairComps) {
      consistentPairs++;
    } else {
      flipFlops.push({
        id1: grp.lowId,
        id2: grp.highId,
        viaAlias: grp.viaAlias,
        hasDecisiveFlip,
        count: k,
        agreementRate: pairAgrees / pairComps,
        occurrences: grp.occurrences,
      });
    }
  }

  flipFlops.sort((a, b) => {
    if (a.hasDecisiveFlip !== b.hasDecisiveFlip) return a.hasDecisiveFlip ? -1 : 1;
    return b.count - a.count || a.id1.localeCompare(b.id1);
  });

  return {
    totalRepeatedPairs,
    aliasRepeatedPairs,
    consistentPairs,
    totalRepeatComparisons,
    agreeComparisons,
    decisiveFlipComparisons,
    agreementRate: totalRepeatComparisons > 0 ? agreeComparisons / totalRepeatComparisons : null,
    flipFlops,
    selfAliasMatches,
  };
}

