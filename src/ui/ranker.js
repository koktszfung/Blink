/**
 * BLINK— Pairwise Elo Ranker UI (/?rank=1)
 * Zero-dependency blind A/B comparison arena sharing the exact drafting-paper board
 * renderer, simulation engine, and controls from the main game.
 */

import {
  INITIAL_ELO,
  buildExportCsv,
  buildExportPayload,
  buildLeaderboard,
  computeMatchDeltas,
  detectDuplicatePrototypes,
  extractMatchesFromPayload,
  mergeMatches,
  pairKey,
  pickNextPair,
  recomputeRatings,
} from '../elo_core.js?v=21';
import { createBoardPlayer } from './board_player.js?v=20';

const RANKER_STORAGE_KEY = 'blink_elo_ranker_v1';

const SPEED_MODES = [
  { label: '1×', ms: 230 },
  { label: '2×', ms: 115 },
  { label: '0.5×', ms: 460 },
];

const ROLES = ['lesson', 'exercise', 'exam', 'surprise'];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function downloadBlob(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function formatChapterLabel(ch, CHAPTER_NAMES) {
  if (ch === 'proto') return 'Prototypes';
  const num = Number(ch);
  const name = CHAPTER_NAMES[num];
  return name ? `Ch ${num} · ${name}` : `Ch ${ch}`;
}

export async function initRanker({ sound, CHAPTER_NAMES }) {
  document.body.classList.add('rank-mode');
  document.title = 'BLINK— Pairwise Ranker';

  // Fetch default pool: campaign.json + expansion_prototypes.json
  const [campResp, protoResp] = await Promise.all([
    fetch('./src/levels/campaign.json?v=23', { cache: 'no-cache' }),
    fetch('./src/levels/expansion_prototypes.json?v=18', { cache: 'no-cache' }),
  ]);
  const campRaw = campResp.ok ? await campResp.json() : [];
  const protoRaw = protoResp.ok ? await protoResp.json() : [];

  const allLevels = [];
  const levelById = new Map();
  for (const lvl of campRaw) {
    if (!lvl?.id || levelById.has(lvl.id)) continue;
    const item = { ...lvl, _source: 'campaign', _chapterKey: String(lvl.chapter ?? 1) };
    allLevels.push(item);
    levelById.set(item.id, item);
  }
  for (const lvl of protoRaw) {
    if (!lvl?.id || levelById.has(lvl.id)) continue;
    const item = { ...lvl, _source: 'prototypes', _chapterKey: 'proto' };
    allLevels.push(item);
    levelById.set(item.id, item);
  }

  // Auto-detect prototype entries that duplicate a campaign level (by normalized title or geometry)
  const { duplicateProtoIds, protoToCampaign } = detectDuplicatePrototypes(campRaw, protoRaw);

  const allIds = allLevels.map((l) => l.id);
  const chapterKeys = [...new Set(allLevels.map((l) => l._chapterKey))];

  // State
  let speedIdx = 0;
  let matches = [];
  let ratings = recomputeRatings(allIds, []);
  let seenPairs = new Set();
  let revealTitles = false;
  let mobileActiveSide = 'A'; // 'A' | 'B'
  let currentPair = null; // { idA, idB }
  let lastPairKey = null;
  let solvedInMatch = { A: false, B: false };
  let toastTimer = null;

  let filters = {
    sources: { campaign: true, prototypes: true },
    chapters: Object.fromEntries(chapterKeys.map((k) => [k, true])),
    roles: Object.fromEntries(ROLES.map((r) => [r, true])),
    hideDuplicatePrototypes: true,
  };

  // Restore persisted state from localStorage
  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(RANKER_STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return;
      if (Array.isArray(raw.matches)) matches = raw.matches;
      if (Array.isArray(raw.seenPairs)) seenPairs = new Set(raw.seenPairs);
      if (typeof raw.revealTitles === 'boolean') revealTitles = raw.revealTitles;
      if (raw.filters && typeof raw.filters === 'object') {
        if (raw.filters.sources) {
          filters.sources.campaign = Boolean(raw.filters.sources.campaign);
          filters.sources.prototypes = Boolean(raw.filters.sources.prototypes);
        }
        if (raw.filters.chapters) {
          for (const k of chapterKeys) {
            if (k in raw.filters.chapters) filters.chapters[k] = Boolean(raw.filters.chapters[k]);
          }
        }
        if (raw.filters.roles) {
          for (const r of ROLES) {
            if (r in raw.filters.roles) filters.roles[r] = Boolean(raw.filters.roles[r]);
          }
        }
        if (typeof raw.filters.hideDuplicatePrototypes === 'boolean') {
          filters.hideDuplicatePrototypes = raw.filters.hideDuplicatePrototypes;
        }
      }
      ratings = recomputeRatings(allIds, matches);
    } catch (_) {
      ratings = recomputeRatings(allIds, []);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        RANKER_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          matches,
          ratings,
          seenPairs: Array.from(seenPairs),
          revealTitles,
          filters,
        })
      );
    } catch (_) {}
  }

  loadState();

  // Build Ranker DOM shell
  const root = document.createElement('div');
  root.className = 'ranker-app';
  root.id = 'rankerApp';
  root.innerHTML = `
    <header class="ranker-header">
      <div class="ranker-brand">
        <a class="wordmark ranker-wordmark" href="./" title="Back to main game">BLINK—</a>
        <span class="ranker-progress" id="rankProgress">0 matches · min 0/level</span>
      </div>
      <div class="ranker-tools" role="toolbar" aria-label="Ranker controls">
        <button type="button" class="rank-tool-btn" id="btnRankPool" aria-expanded="false">Pool (<span id="rankPoolCount">0</span>)</button>
        <button type="button" class="rank-tool-btn" id="btnRankReveal" aria-pressed="false">Reveal</button>
        <button type="button" class="rank-tool-btn" id="btnRankDrawer">Rankings</button>
        <span class="util-sep" role="separator" aria-orientation="vertical"></span>
        <button type="button" class="util-btn speed-btn" id="btnRankSpeed" aria-label="Cycle playback speed" title="Playback speed">1×</button>
        <button type="button" class="util-btn" id="btnRankSound" aria-label="Mute sound" aria-pressed="false" title="Toggle sound">
          <svg id="rankIconSoundOn" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
          <svg id="rankIconSoundOff" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" hidden>
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        </button>
      </div>
    </header>

    <div class="rank-pool-panel" id="rankPoolPanel" hidden>
      <div class="rank-filter-group">
        <span class="rank-filter-label">Source</span>
        <div class="rank-filter-checks" id="filterSources"></div>
      </div>
      <div class="rank-filter-group">
        <span class="rank-filter-label">Dedupe</span>
        <div class="rank-filter-checks" id="filterDedupe"></div>
      </div>
      <div class="rank-filter-group">
        <span class="rank-filter-label">Chapter</span>
        <div class="rank-filter-checks" id="filterChapters"></div>
      </div>
      <div class="rank-filter-group">
        <span class="rank-filter-label">Role</span>
        <div class="rank-filter-checks" id="filterRoles"></div>
      </div>
    </div>

    <div class="rank-mobile-tabs" id="rankMobileTabs" role="tablist">
      <button type="button" class="rank-tab-btn active" id="tabBtnA" role="tab" aria-selected="true">
        <span class="rank-tab-letter">Puzzle A</span>
        <span class="rank-tab-meta" id="tabMetaA"></span>
      </button>
      <button type="button" class="rank-tab-btn" id="tabBtnB" role="tab" aria-selected="false">
        <span class="rank-tab-letter">Puzzle B</span>
        <span class="rank-tab-meta" id="tabMetaB"></span>
      </button>
    </div>

    <section class="rank-arena" id="rankArena">
      <article class="rank-pane active-mobile" id="paneA">
        <div class="rank-pane-head">
          <div class="rank-pane-ident">
            <span class="rank-side-badge">A</span>
            <span class="rank-pane-title" id="paneTitleA">Puzzle A</span>
            <span class="rank-pane-solved" id="paneSolvedA" hidden>✓ Sealed</span>
          </div>
          <button type="button" class="util-btn restart-btn rank-pane-restart" id="btnResetA" aria-label="Restart Puzzle A from Blink 1" title="Restart Puzzle A" disabled>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
            <span>Restart</span>
          </button>
        </div>
        <div class="rank-board-host" id="boardHostA"></div>
      </article>

      <article class="rank-pane" id="paneB">
        <div class="rank-pane-head">
          <div class="rank-pane-ident">
            <span class="rank-side-badge">B</span>
            <span class="rank-pane-title" id="paneTitleB">Puzzle B</span>
            <span class="rank-pane-solved" id="paneSolvedB" hidden>✓ Sealed</span>
          </div>
          <button type="button" class="util-btn restart-btn rank-pane-restart" id="btnResetB" aria-label="Restart Puzzle B from Blink 1" title="Restart Puzzle B" disabled>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
            <span>Restart</span>
          </button>
        </div>
        <div class="rank-board-host" id="boardHostB"></div>
      </article>
    </section>

    <div class="rank-empty-pool" id="rankEmptyPool" hidden>
      Select at least 2 levels in Pool filters to start comparing.
    </div>

    <footer class="rank-vote-bar" id="rankVoteBar">
      <button type="button" class="rank-vote-btn vote-primary" id="btnVoteA">
        <span>A is better</span>
        <kbd>← / 1</kbd>
      </button>
      <button type="button" class="rank-vote-btn vote-tie" id="btnVoteTie">
        <span>Tie</span>
        <kbd>↓ / 2</kbd>
      </button>
      <button type="button" class="rank-vote-btn vote-primary" id="btnVoteB">
        <span>B is better</span>
        <kbd>→ / 3</kbd>
      </button>
      <div class="rank-vote-aux">
        <button type="button" class="rank-aux-btn" id="btnVoteSkip">
          <span>Skip</span>
          <kbd>S</kbd>
        </button>
        <button type="button" class="rank-aux-btn" id="btnVoteUndo" disabled>
          <span>Undo</span>
          <kbd>Z</kbd>
        </button>
      </div>
    </footer>

    <div class="rank-toast" id="rankToast" role="status" aria-live="polite" hidden></div>

    <!-- Native <dialog> Elo Rankings Drawer -->
    <dialog class="modal-dialog rank-drawer-dialog" id="rankingsModal" closedby="any" aria-labelledby="rankingsModalTitle">
      <div class="modal-sheet rank-drawer-sheet">
        <div class="modal-header">
          <div class="rank-drawer-title-wrap">
            <h2 id="rankingsModalTitle">Elo Rankings</h2>
            <span class="ranker-progress" id="drawerProgress">0 matches · min 0/level</span>
          </div>
          <button type="button" class="modal-close" id="btnCloseRankings" aria-label="Close rankings">✕</button>
        </div>

        <div class="rank-drawer-actions">
          <button type="button" class="rank-tool-btn" id="btnExportJson">Export JSON</button>
          <button type="button" class="rank-tool-btn" id="btnExportCsv">Export CSV</button>
          <button type="button" class="rank-tool-btn" id="btnImportJson">Import / Merge JSON</button>
          <input type="file" id="inputImportJson" accept=".json,application/json" multiple hidden />
        </div>
        <div class="rank-import-status" id="rankImportStatus" role="status" aria-live="polite" hidden></div>

        <div class="rank-table-wrap">
          <table class="rank-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>ID</th>
                <th>Title</th>
                <th class="num">Elo</th>
                <th class="num">W–L–T</th>
                <th class="num">Games</th>
              </tr>
            </thead>
            <tbody id="rankingsBody"></tbody>
          </table>
        </div>

        <div class="drawer-footer">
          <button type="button" class="btn-reset-progress" id="btnResetRatings">Reset Ratings</button>
          <div class="reset-confirm-row" id="resetRatingsConfirmRow" hidden>
            <button type="button" class="btn-reset-confirm" id="btnConfirmResetRatings">Confirm Reset</button>
            <button type="button" class="btn-reset-cancel" id="btnCancelResetRatings">Cancel</button>
          </div>
        </div>
      </div>
    </dialog>
  `;

  document.body.appendChild(root);

  const dragGhostEl = document.getElementById('dragGhost');
  const rdom = {
    progress: root.querySelector('#rankProgress'),
    drawerProgress: root.querySelector('#drawerProgress'),
    poolCount: root.querySelector('#rankPoolCount'),
    btnPool: root.querySelector('#btnRankPool'),
    poolPanel: root.querySelector('#rankPoolPanel'),
    filterSources: root.querySelector('#filterSources'),
    filterDedupe: root.querySelector('#filterDedupe'),
    filterChapters: root.querySelector('#filterChapters'),
    filterRoles: root.querySelector('#filterRoles'),
    btnReveal: root.querySelector('#btnRankReveal'),
    btnDrawer: root.querySelector('#btnRankDrawer'),
    btnSpeed: root.querySelector('#btnRankSpeed'),
    btnSound: root.querySelector('#btnRankSound'),
    iconSoundOn: root.querySelector('#rankIconSoundOn'),
    iconSoundOff: root.querySelector('#rankIconSoundOff'),
    tabBtnA: root.querySelector('#tabBtnA'),
    tabBtnB: root.querySelector('#tabBtnB'),
    tabMetaA: root.querySelector('#tabMetaA'),
    tabMetaB: root.querySelector('#tabMetaB'),
    arena: root.querySelector('#rankArena'),
    emptyPool: root.querySelector('#rankEmptyPool'),
    paneA: root.querySelector('#paneA'),
    paneB: root.querySelector('#paneB'),
    paneTitleA: root.querySelector('#paneTitleA'),
    paneTitleB: root.querySelector('#paneTitleB'),
    paneSolvedA: root.querySelector('#paneSolvedA'),
    paneSolvedB: root.querySelector('#paneSolvedB'),
    btnResetA: root.querySelector('#btnResetA'),
    btnResetB: root.querySelector('#btnResetB'),
    boardHostA: root.querySelector('#boardHostA'),
    boardHostB: root.querySelector('#boardHostB'),
    voteBar: root.querySelector('#rankVoteBar'),
    btnVoteA: root.querySelector('#btnVoteA'),
    btnVoteTie: root.querySelector('#btnVoteTie'),
    btnVoteB: root.querySelector('#btnVoteB'),
    btnVoteSkip: root.querySelector('#btnVoteSkip'),
    btnVoteUndo: root.querySelector('#btnVoteUndo'),
    toast: root.querySelector('#rankToast'),
    rankingsModal: root.querySelector('#rankingsModal'),
    btnCloseRankings: root.querySelector('#btnCloseRankings'),
    btnExportJson: root.querySelector('#btnExportJson'),
    btnExportCsv: root.querySelector('#btnExportCsv'),
    btnImportJson: root.querySelector('#btnImportJson'),
    inputImportJson: root.querySelector('#inputImportJson'),
    importStatus: root.querySelector('#rankImportStatus'),
    rankingsBody: root.querySelector('#rankingsBody'),
    btnResetRatings: root.querySelector('#btnResetRatings'),
    resetConfirmRow: root.querySelector('#resetRatingsConfirmRow'),
    btnConfirmReset: root.querySelector('#btnConfirmResetRatings'),
    btnCancelReset: root.querySelector('#btnCancelResetRatings'),
  };

  const getTickMs = () => SPEED_MODES[speedIdx].ms;

  const playerA = createBoardPlayer({
    container: rdom.boardHostA,
    uid: 'rankA',
    sound,
    getTickMs,
    dragGhostEl,
    resetBtnEl: rdom.btnResetA,
    onSolved: () => {
      solvedInMatch.A = true;
      updatePaneHeaders();
    },
  });

  const playerB = createBoardPlayer({
    container: rdom.boardHostB,
    uid: 'rankB',
    sound,
    getTickMs,
    dragGhostEl,
    resetBtnEl: rdom.btnResetB,
    onSolved: () => {
      solvedInMatch.B = true;
      updatePaneHeaders();
    },
  });

  function getActivePoolLevels() {
    return allLevels.filter(
      (l) =>
        filters.sources[l._source] &&
        filters.chapters[l._chapterKey] &&
        filters.roles[l.role || 'exercise'] &&
        !(filters.hideDuplicatePrototypes && duplicateProtoIds.has(l.id))
    );
  }

  function showToast(text) {
    if (toastTimer) clearTimeout(toastTimer);
    rdom.toast.textContent = text;
    rdom.toast.hidden = false;
    toastTimer = setTimeout(() => {
      rdom.toast.hidden = true;
    }, 1800);
  }

  function updateProgressCounters() {
    const pool = getActivePoolLevels();
    rdom.poolCount.textContent = String(pool.length);
    let minGames = 0;
    if (pool.length > 0) {
      minGames = Infinity;
      for (const l of pool) {
        const g = ratings[l.id]?.games || 0;
        if (g < minGames) minGames = g;
      }
      if (!Number.isFinite(minGames)) minGames = 0;
    }
    const text = `${matches.length} ${matches.length === 1 ? 'match' : 'matches'} · min ${minGames}/level`;
    rdom.progress.textContent = text;
    rdom.drawerProgress.textContent = text;
    rdom.btnVoteUndo.disabled = matches.length === 0;
  }

  function updatePaneHeaders() {
    const lvlA = currentPair ? levelById.get(currentPair.idA) : null;
    const lvlB = currentPair ? levelById.get(currentPair.idB) : null;

    rdom.btnReveal.classList.toggle('active', revealTitles);
    rdom.btnReveal.setAttribute('aria-pressed', String(revealTitles));
    rdom.btnReveal.textContent = revealTitles ? 'Hide Titles' : 'Reveal';

    if (lvlA) {
      rdom.paneTitleA.textContent = revealTitles ? `${lvlA.title} (${lvlA.id})` : 'Puzzle A';
      rdom.tabMetaA.textContent = solvedInMatch.A ? '✓' : revealTitles ? lvlA.title : '';
    } else {
      rdom.paneTitleA.textContent = 'Puzzle A';
      rdom.tabMetaA.textContent = '';
    }
    if (lvlB) {
      rdom.paneTitleB.textContent = revealTitles ? `${lvlB.title} (${lvlB.id})` : 'Puzzle B';
      rdom.tabMetaB.textContent = solvedInMatch.B ? '✓' : revealTitles ? lvlB.title : '';
    } else {
      rdom.paneTitleB.textContent = 'Puzzle B';
      rdom.tabMetaB.textContent = '';
    }

    rdom.paneSolvedA.hidden = !solvedInMatch.A;
    rdom.paneSolvedB.hidden = !solvedInMatch.B;
  }

  function setMobileSide(side) {
    mobileActiveSide = side;
    rdom.tabBtnA.classList.toggle('active', side === 'A');
    rdom.tabBtnB.classList.toggle('active', side === 'B');
    rdom.tabBtnA.setAttribute('aria-selected', String(side === 'A'));
    rdom.tabBtnB.setAttribute('aria-selected', String(side === 'B'));
    rdom.paneA.classList.toggle('active-mobile', side === 'A');
    rdom.paneB.classList.toggle('active-mobile', side === 'B');
    requestAnimationFrame(() => {
      if (side === 'A') playerA.refreshLayout();
      else playerB.refreshLayout();
    });
  }

  function loadPair(idA, idB) {
    const lvlA = levelById.get(idA);
    const lvlB = levelById.get(idB);
    if (!lvlA || !lvlB) return;

    currentPair = { idA, idB };
    lastPairKey = pairKey(idA, idB);
    solvedInMatch = { A: false, B: false };

    rdom.arena.hidden = false;
    rdom.emptyPool.hidden = true;
    rdom.btnVoteA.disabled = false;
    rdom.btnVoteTie.disabled = false;
    rdom.btnVoteB.disabled = false;
    rdom.btnVoteSkip.disabled = false;

    playerA.loadLevel(lvlA);
    playerB.loadLevel(lvlB);
    updatePaneHeaders();
    updateProgressCounters();
    setMobileSide('A');
  }

  function advanceToNextPair() {
    const pool = getActivePoolLevels();
    const poolIds = pool.map((l) => l.id);
    if (poolIds.length < 2) {
      currentPair = null;
      playerA.stopSim();
      playerB.stopSim();
      rdom.arena.hidden = true;
      rdom.emptyPool.hidden = false;
      rdom.btnVoteA.disabled = true;
      rdom.btnVoteTie.disabled = true;
      rdom.btnVoteB.disabled = true;
      rdom.btnVoteSkip.disabled = true;
      updateProgressCounters();
      return;
    }

    const picked = pickNextPair(poolIds, ratings, seenPairs, lastPairKey);
    if (!picked) return;
    if (picked.cycleReset) {
      // Clear only pairs belonging to the active pool when cycling
      const activeSet = new Set(poolIds);
      for (const k of Array.from(seenPairs)) {
        const [p1, p2] = k.split('::');
        if (activeSet.has(p1) && activeSet.has(p2)) seenPairs.delete(k);
      }
    }
    loadPair(picked.idA, picked.idB);
  }

  function recordOutcome(outcome) {
    if (!currentPair) return;
    const { idA, idB } = currentPair;
    const ra = ratings[idA] || { elo: INITIAL_ELO, games: 0 };
    const rb = ratings[idB] || { elo: INITIAL_ELO, games: 0 };
    const { deltaA, deltaB } = computeMatchDeltas(ra.elo, ra.games, rb.elo, rb.games, outcome);

    const match = {
      timestamp: new Date().toISOString(),
      idA,
      idB,
      outcome,
      deltaA: Math.round(deltaA * 100) / 100,
      deltaB: Math.round(deltaB * 100) / 100,
    };
    matches.push(match);
    seenPairs.add(pairKey(idA, idB));
    ratings = recomputeRatings(allIds, matches);
    saveState();

    const label = outcome === 'A' ? 'Voted A' : outcome === 'B' ? 'Voted B' : 'Voted Tie';
    const dA = match.deltaA >= 0 ? `+${match.deltaA.toFixed(1)}` : match.deltaA.toFixed(1);
    const dB = match.deltaB >= 0 ? `+${match.deltaB.toFixed(1)}` : match.deltaB.toFixed(1);
    showToast(`${label} · A ${dA} / B ${dB}`);
    sound.playPlaceArrow();

    if (!rdom.rankingsModal.hidden) renderRankingsTable();
    advanceToNextPair();
  }

  function undoLastVote() {
    if (matches.length === 0) return;
    const undone = matches.pop();
    seenPairs.delete(pairKey(undone.idA, undone.idB));
    ratings = recomputeRatings(allIds, matches);
    saveState();
    showToast('Undid last vote');
    sound.playReturn();
    if (!rdom.rankingsModal.hidden) renderRankingsTable();
    loadPair(undone.idA, undone.idB);
  }

  function skipCurrentPair() {
    if (!currentPair) return;
    showToast('Skipped pair');
    advanceToNextPair();
  }

  // Render Pool filter checkboxes
  function renderFilterControls() {
    const makeCheck = (label, checked, onChange, { id = null, title = null } = {}) => {
      const wrap = document.createElement('label');
      wrap.className = 'rank-check-chip' + (checked ? ' checked' : '');
      if (title) wrap.title = title;
      const input = document.createElement('input');
      input.type = 'checkbox';
      if (id) input.id = id;
      input.checked = checked;
      input.addEventListener('change', () => {
        wrap.classList.toggle('checked', input.checked);
        onChange(input.checked);
        saveState();
        // If current pair is no longer in pool, draw a fresh valid pair
        const poolSet = new Set(getActivePoolLevels().map((l) => l.id));
        if (!currentPair || !poolSet.has(currentPair.idA) || !poolSet.has(currentPair.idB)) {
          advanceToNextPair();
        } else {
          updateProgressCounters();
        }
        if (rdom.rankingsModal.open) renderRankingsTable();
      });
      const span = document.createElement('span');
      span.textContent = label;
      wrap.append(input, span);
      return wrap;
    };

    rdom.filterSources.innerHTML = '';
    rdom.filterSources.appendChild(
      makeCheck(`Campaign (${campRaw.length})`, filters.sources.campaign, (v) => {
        filters.sources.campaign = v;
      })
    );
    rdom.filterSources.appendChild(
      makeCheck(`Prototypes (${protoRaw.length})`, filters.sources.prototypes, (v) => {
        filters.sources.prototypes = v;
      })
    );

    rdom.filterDedupe.innerHTML = '';
    rdom.filterDedupe.appendChild(
      makeCheck(
        'Hide prototypes already in campaign',
        filters.hideDuplicatePrototypes,
        (v) => {
          filters.hideDuplicatePrototypes = v;
        },
        {
          id: 'chkHideDuplicateProtos',
          title: `${duplicateProtoIds.size} prototype entries match a campaign level by title or board geometry`,
        }
      )
    );

    rdom.filterChapters.innerHTML = '';
    for (const k of chapterKeys) {
      rdom.filterChapters.appendChild(
        makeCheck(formatChapterLabel(k, CHAPTER_NAMES), filters.chapters[k], (v) => {
          filters.chapters[k] = v;
        })
      );
    }

    rdom.filterRoles.innerHTML = '';
    for (const r of ROLES) {
      rdom.filterRoles.appendChild(
        makeCheck(r.charAt(0).toUpperCase() + r.slice(1), filters.roles[r], (v) => {
          filters.roles[r] = v;
        })
      );
    }
  }

  // Rankings Drawer
  function setImportStatus(text, isError = false) {
    if (!text) {
      rdom.importStatus.textContent = '';
      rdom.importStatus.classList.remove('is-error');
      rdom.importStatus.hidden = true;
      return;
    }
    rdom.importStatus.textContent = text;
    rdom.importStatus.classList.toggle('is-error', isError);
    rdom.importStatus.hidden = false;
  }

  function resetRatingsConfirmUI() {
    rdom.btnResetRatings.hidden = false;
    rdom.btnResetRatings.disabled = matches.length === 0;
    rdom.resetConfirmRow.hidden = true;
  }

  function renderRankingsTable() {
    resetRatingsConfirmUI();
    updateProgressCounters();
    // Show active non-duplicate levels, plus any hidden duplicate prototype that already has matches
    const displayLevels = allLevels.filter(
      (l) =>
        !filters.hideDuplicatePrototypes ||
        !duplicateProtoIds.has(l.id) ||
        (ratings[l.id]?.games || 0) > 0
    );
    const board = buildLeaderboard(displayLevels, ratings);
    rdom.rankingsBody.innerHTML = board
      .map((row) => {
        const dupTarget = protoToCampaign.get(row.id);
        const dupTag = dupTarget
          ? ` <span class="rank-dup-badge" title="Duplicate of ${escapeHtml(dupTarget)}">dup</span>`
          : '';
        return `
      <tr class="${row.games === 0 ? 'unplayed-row' : ''}">
        <td class="num">${row.rank}</td>
        <td class="mono">${escapeHtml(row.id)}${dupTag}</td>
        <td class="serif-cell">${escapeHtml(row.title)}</td>
        <td class="num elo-cell">${row.elo.toFixed(1)}</td>
        <td class="num mono">${row.wins}–${row.losses}–${row.ties}</td>
        <td class="num">${row.games}</td>
      </tr>`;
      })
      .join('');
  }

  async function handleImportFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const incoming = [];
    let parsedFiles = 0;
    let failedFiles = 0;

    for (const file of files) {
      try {
        const text = await file.text();
        const raw = JSON.parse(text);
        const extracted = extractMatchesFromPayload(raw);
        incoming.push(...extracted);
        parsedFiles++;
      } catch (_) {
        failedFiles++;
      }
    }

    if (parsedFiles === 0) {
      setImportStatus('Could not parse selected JSON file(s).', true);
      return;
    }

    const merged = mergeMatches(matches, incoming);
    matches = merged.matches;
    for (const m of matches) {
      seenPairs.add(pairKey(m.idA, m.idB));
    }
    ratings = recomputeRatings(allIds, matches);
    saveState();
    renderRankingsTable();

    const addedLabel = `+${merged.addedCount} new ${merged.addedCount === 1 ? 'match' : 'matches'}`;
    const dupLabel = `${merged.duplicateCount} ${merged.duplicateCount === 1 ? 'duplicate' : 'duplicates'} skipped`;
    const errSuffix = failedFiles > 0 ? ` · ${failedFiles} invalid ${failedFiles === 1 ? 'file' : 'files'}` : '';
    const summary = `${addedLabel} · ${dupLabel}${errSuffix}`;
    setImportStatus(summary, false);
    showToast(summary);
    if (merged.addedCount > 0) sound.playPlaceArrow();
  }

  // Wire UI Events
  rdom.btnPool.addEventListener('click', () => {
    const nextOpen = rdom.poolPanel.hidden;
    rdom.poolPanel.hidden = !nextOpen;
    rdom.btnPool.classList.toggle('active', nextOpen);
    rdom.btnPool.setAttribute('aria-expanded', String(nextOpen));
  });

  rdom.btnReveal.addEventListener('click', () => {
    revealTitles = !revealTitles;
    saveState();
    updatePaneHeaders();
  });

  function openRankingsDialog() {
    renderRankingsTable();
    if (typeof rdom.rankingsModal.showModal === 'function') {
      if (!rdom.rankingsModal.open) rdom.rankingsModal.showModal();
    } else {
      rdom.rankingsModal.hidden = false;
    }
  }

  function closeRankingsDialog() {
    if (typeof rdom.rankingsModal.close === 'function') {
      if (rdom.rankingsModal.open) rdom.rankingsModal.close();
    } else {
      rdom.rankingsModal.hidden = true;
      resetRatingsConfirmUI();
    }
  }

  if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e) => {
      const r = rdom.rankingsModal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    rdom.rankingsModal.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e);
    });
    rdom.rankingsModal.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e)) closeRankingsDialog();
      pressedOutside = false;
    });
  }

  rdom.btnDrawer.addEventListener('click', openRankingsDialog);
  rdom.btnCloseRankings.addEventListener('click', closeRankingsDialog);
  rdom.rankingsModal.addEventListener('close', () => {
    resetRatingsConfirmUI();
    setImportStatus('');
  });

  rdom.btnExportJson.addEventListener('click', () => {
    const payload = buildExportPayload(allLevels, matches, ratings);
    downloadBlob('blink-elo-rankings.json', JSON.stringify(payload, null, 2), 'application/json');
    showToast('Exported JSON');
  });

  rdom.btnExportCsv.addEventListener('click', () => {
    const csv = buildExportCsv(allLevels, ratings);
    downloadBlob('blink-elo-rankings.csv', csv, 'text/csv;charset=utf-8');
    showToast('Exported CSV');
  });

  rdom.btnImportJson.addEventListener('click', () => {
    rdom.inputImportJson.click();
  });

  rdom.inputImportJson.addEventListener('change', async () => {
    await handleImportFiles(rdom.inputImportJson.files);
    rdom.inputImportJson.value = '';
  });

  rdom.btnResetRatings.addEventListener('click', () => {
    if (matches.length === 0) return;
    rdom.btnResetRatings.hidden = true;
    rdom.resetConfirmRow.hidden = false;
  });

  rdom.btnCancelReset.addEventListener('click', resetRatingsConfirmUI);

  rdom.btnConfirmReset.addEventListener('click', () => {
    matches = [];
    seenPairs.clear();
    lastPairKey = null;
    ratings = recomputeRatings(allIds, []);
    saveState();
    setImportStatus('');
    renderRankingsTable();
    sound.playReturn();
    showToast('Ratings reset');
    advanceToNextPair();
  });

  rdom.btnSpeed.addEventListener('click', () => {
    speedIdx = (speedIdx + 1) % SPEED_MODES.length;
    document.documentElement.style.setProperty('--tick-ms', `${getTickMs()}ms`);
    rdom.btnSpeed.textContent = SPEED_MODES[speedIdx].label;
    rdom.btnSpeed.classList.toggle('active-speed', speedIdx !== 0);
  });

  rdom.btnSound.addEventListener('click', () => {
    sound.enabled = !sound.enabled;
    rdom.btnSound.classList.toggle('muted', !sound.enabled);
    rdom.btnSound.setAttribute('aria-pressed', String(!sound.enabled));
    rdom.btnSound.setAttribute('aria-label', sound.enabled ? 'Mute sound' : 'Unmute sound');
    rdom.iconSoundOn.hidden = !sound.enabled;
    rdom.iconSoundOff.hidden = sound.enabled;
  });

  rdom.tabBtnA.addEventListener('click', () => setMobileSide('A'));
  rdom.tabBtnB.addEventListener('click', () => setMobileSide('B'));

  rdom.btnVoteA.addEventListener('click', () => recordOutcome('A'));
  rdom.btnVoteTie.addEventListener('click', () => recordOutcome('TIE'));
  rdom.btnVoteB.addEventListener('click', () => recordOutcome('B'));
  rdom.btnVoteSkip.addEventListener('click', skipCurrentPair);
  rdom.btnVoteUndo.addEventListener('click', undoLastVote);

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (rdom.rankingsModal.open) return;

    const key = e.key;
    const low = key.toLowerCase();
    if (key === 'ArrowLeft' || key === '1') {
      e.preventDefault();
      recordOutcome('A');
    } else if (key === 'ArrowDown' || key === '2') {
      e.preventDefault();
      recordOutcome('TIE');
    } else if (key === 'ArrowRight' || key === '3') {
      e.preventDefault();
      recordOutcome('B');
    } else if (low === 's') {
      e.preventDefault();
      skipCurrentPair();
    } else if (low === 'z') {
      e.preventDefault();
      undoLastVote();
    }
  });

  window.addEventListener('resize', () => {
    playerA.refreshLayout();
    playerB.refreshLayout();
  });

  renderFilterControls();
  advanceToNextPair();
}
