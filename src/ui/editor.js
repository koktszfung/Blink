/**
 * BLINK— In-Game Archival Level Editor
 * Dynamically loaded strictly when `?editor=1` is present in the URL.
 * Imports simulation/validation helpers from ../engine.js and rendering helpers from ./render.js.
 * Solver verification runs via ./solver_worker.js -> ../solver_core.js (single source of truth).
 */

import {
  RUNTIME_EVENTS,
  edgeWallColor,
  edgeWallKey,
  getPerimeterEdgeWalls,
  isPerimeterSealed,
  isValidEdgeWall,
  isValidScrapPlacement,
} from '../engine.js?v=26';
import {
  evaluateAudit as mainEvaluateAudit,
  solveLevel as mainSolveLevel,
  validateEdgeWalls,
} from '../solver_core.js?v=26';
import {
  DIR_DEG,
  INK_HEX,
  arrowGlyphMarkup,
  createScrapSVG,
  humanScrapLabel,
  scrapBounds,
  svgEl,
} from './render.js?v=26';

const ALL_REQUIRED_EVENTS = [...RUNTIME_EVENTS, 'OVERLAP_REQUIRED', 'MULTI_BLINK_REQUIRED'];
const ROLES = ['lesson', 'exercise', 'exam', 'surprise'];
const ARROW_COLORS = ['black', 'red', 'blue'];
const ARROW_POLARITIES = ['dark', 'light'];
const ARROW_DIRS = ['U', 'R', 'D', 'L'];
const DIR_ARROWS = { U: '↑', R: '→', D: '↓', L: '←' };
const ARROW_TURNS = ['CW', 'CCW'];
const SOLVER_BUDGET = { maxStates: 250000, maxMs: 5000 };

const SCRAP_PRESETS = [
  { id: 'H2', label: 'H2', shape: [[0, 0], [0, 1]] },
  { id: 'V2', label: 'V2', shape: [[0, 0], [1, 0]] },
  { id: 'H3', label: 'H3', shape: [[0, 0], [0, 1], [0, 2]] },
  { id: 'V3', label: 'V3', shape: [[0, 0], [1, 0], [2, 0]] },
  { id: 'S2', label: 'S2', shape: [[0, 0], [0, 1], [1, 0], [1, 1]] },
  { id: 'L3', label: 'L3', shape: [[0, 0], [1, 0], [1, 1]] },
  { id: 'T4', label: 'T4', shape: [[0, 1], [1, 0], [1, 1], [1, 2]] },
  { id: 'Plus', label: 'Plus', shape: [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]] },
  {
    id: 'P3',
    label: 'P3',
    shape: [
      [0, 0], [0, 1], [0, 2],
      [1, 0], [1, 2],
      [2, 0], [2, 1], [2, 2],
    ],
  },
];

const CRITIC_FLAG_META = {
  VISUAL_FIT_RISK: { label: 'VISUAL-FIT RISK', cls: 'critic' },
  ZERO_NEAR_MISS: { label: 'ZERO NEAR-MISS', cls: 'amber' },
  REDUNDANT_PIECE: { label: 'REDUNDANT PIECE', cls: 'critic' },
  REDUNDANT_EDGE_WALL: { label: 'REDUNDANT EDGE', cls: 'amber' },
  INVALID_EDGE_WALLS: { label: 'INVALID EDGE WALLS', cls: 'miss' },
  BLINK_CHEESE: { label: 'CHEESE BYPASS (1-BLINK)', cls: 'critic' },
  EVENT_CHEESE: { label: 'CHEESE BYPASS', cls: 'critic' },
  MULTI_SOL: { label: 'MULTI-SOL', cls: 'amber' },
  HIGH_RATIO: { label: 'HIGH RATIO', cls: 'amber' },
  LOW_COUPLING: { label: 'LOW COUPLING', cls: 'amber' },
  MISSING_EVENTS: { label: 'MISSING EVENTS', cls: 'critic' },
  NO_TRAP_DOC: { label: 'NO TRAP DOC', cls: 'amber' },
  UNSOLVABLE: { label: 'UNSOLVABLE', cls: 'miss' },
  SEARCH_ABORTED: { label: 'BUDGET EXCEEDED', cls: 'amber' },
};

const DUP_ICON_SVG = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.2"/><path d="M3 11V3.8A.8.8 0 0 1 3.8 3H11"/></svg>`;

function cloneData(obj) {
  return typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeShape(cells) {
  if (!Array.isArray(cells) || cells.length === 0) return [];
  let minR = Infinity;
  let minC = Infinity;
  for (const [r, c] of cells) {
    if (r < minR) minR = r;
    if (c < minC) minC = c;
  }
  const seen = new Set();
  const out = [];
  for (const [r, c] of cells) {
    const nr = r - minR;
    const nc = c - minC;
    const key = `${nr},${nc}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push([nr, nc]);
    }
  }
  out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return out;
}

function rotateShape90CW(cells) {
  const norm = normalizeShape(cells);
  if (norm.length === 0) return [];
  const { rows } = scrapBounds(norm);
  const rotated = norm.map(([r, c]) => [c, rows - 1 - r]);
  return normalizeShape(rotated);
}

function createBlankLevel() {
  return {
    id: 'custom-level-01',
    chapter: 1,
    title: 'Draft',
    role: 'exercise',
    mode: 'standard',
    rows: 5,
    cols: 5,
    blinks: 1,
    walls: [[1, 3]],
    edgeWalls: [],
    targets: [[3, 2]],
    arrows: [{ id: 'A', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
    intent: '',
    expectedTrap: '',
    requiredEvents: [],
  };
}

function extractCriticMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const sw = raw._swarm && typeof raw._swarm === 'object' ? raw._swarm : {};
  const pr = raw._prototype && typeof raw._prototype === 'object' ? raw._prototype : {};
  const slot = pr.slot ?? sw.slot ?? raw.slot ?? null;
  const verdict = pr.verdict ?? (pr.recommended ? 'PICK #1' : null) ?? sw.verdict ?? raw.verdict ?? null;
  const criticNotes = pr.notes ?? sw.criticNotes ?? raw.criticNotes ?? null;
  const builderPitch = pr.pitch ?? sw.builderPitch ?? raw.builderPitch ?? null;
  if (!slot && !verdict && !criticNotes && !builderPitch) return null;
  return { slot, verdict, criticNotes, builderPitch };
}

function normalizeDraft(raw) {
  const rows = Math.max(1, Math.min(7, Number(raw.rows) || 5));
  const cols = Math.max(1, Math.min(7, Number(raw.cols) || 5));
  const mode = raw.mode === 'switcheroo' ? 'switcheroo' : 'standard';
  const chapter = Math.max(1, Math.min(6, Number(raw.chapter) || 1));
  const blinks = Math.max(1, Math.min(2, Number(raw.blinks) || 1));
  const role = ROLES.includes(raw.role) ? raw.role : 'exercise';

  const walls = Array.isArray(raw.walls)
    ? raw.walls
        .filter((w) => Array.isArray(w) && w.length === 2)
        .map(([r, c]) => [Number(r), Number(c)])
        .filter(([r, c]) => r >= 0 && r < rows && c >= 0 && c < cols)
    : [];

  const edgeWalls = [];
  if (Array.isArray(raw.edgeWalls)) {
    const seenEdges = new Set();
    for (const ew of raw.edgeWalls) {
      if (!Array.isArray(ew) || (ew.length !== 3 && ew.length !== 4)) continue;
      const color = ew.length === 4 ? String(ew[3]) : 'black';
      const item =
        color === 'red' || color === 'blue'
          ? [Number(ew[0]), Number(ew[1]), String(ew[2]), color]
          : [Number(ew[0]), Number(ew[1]), String(ew[2])];
      if (!isValidEdgeWall(rows, cols, item)) continue;
      const k = edgeWallKey(item[0], item[1], item[2]);
      if (!seenEdges.has(k)) {
        seenEdges.add(k);
        edgeWalls.push(item);
      }
    }
  }

  const targets = Array.isArray(raw.targets)
    ? raw.targets
        .filter((t) => Array.isArray(t) && t.length === 2)
        .map(([r, c]) => [Number(r), Number(c)])
        .filter(([r, c]) => r >= 0 && r < rows && c >= 0 && c < cols)
    : [];

  const arrows = Array.isArray(raw.arrows)
    ? raw.arrows
        .filter((a) => a && typeof a === 'object')
        .map((a, i) => ({
          id: String(a.id || nextLetterId(i)),
          r: Number(a.r),
          c: Number(a.c),
          dir: ARROW_DIRS.includes(a.dir) ? a.dir : 'R',
          turn: a.turn === 'CCW' ? 'CCW' : 'CW',
          color: ARROW_COLORS.includes(a.color) ? a.color : 'black',
          polarity: a.polarity === 'light' ? 'light' : 'dark',
        }))
        .filter((a) => a.r >= 0 && a.r < rows && a.c >= 0 && a.c < cols)
    : [];

  const trayArrows = Array.isArray(raw.trayArrows)
    ? raw.trayArrows
        .filter((a) => a && typeof a === 'object')
        .map((a, i) => ({
          id: String(a.id || `A${i + 1}`),
          dir: ARROW_DIRS.includes(a.dir) ? a.dir : 'R',
          turn: a.turn === 'CCW' ? 'CCW' : 'CW',
          color: ARROW_COLORS.includes(a.color) ? a.color : 'black',
          polarity: a.polarity === 'light' ? 'light' : 'dark',
        }))
    : [];

  const scraps = Array.isArray(raw.scraps)
    ? raw.scraps
        .filter((s) => s && Array.isArray(s.shape) && s.shape.length > 0)
        .map((s, i) => {
          const shape = normalizeShape(s.shape.map(([r, c]) => [Number(r), Number(c)]));
          const item = {
            id: String(s.id || `S${i + 1}`),
            kind: ['opaque', 'red', 'blue'].includes(s.kind) ? s.kind : 'opaque',
            shape,
          };
          if (
            Array.isArray(s.pinnedAt) &&
            s.pinnedAt.length === 2 &&
            isValidScrapPlacement(rows, cols, item, [Number(s.pinnedAt[0]), Number(s.pinnedAt[1])])
          ) {
            item.pinnedAt = [Number(s.pinnedAt[0]), Number(s.pinnedAt[1])];
          }
          return item;
        })
    : [];

  const requiredEvents = Array.isArray(raw.requiredEvents)
    ? raw.requiredEvents.filter((ev) => ALL_REQUIRED_EVENTS.includes(ev))
    : [];

  return {
    id: String(raw.id || 'custom-level'),
    chapter,
    title: String(raw.title ?? 'Untitled'),
    role,
    mode,
    rows,
    cols,
    blinks,
    walls,
    edgeWalls,
    targets,
    arrows,
    scraps,
    trayArrows,
    intent: String(raw.intent ?? ''),
    expectedTrap: String(raw.expectedTrap ?? ''),
    requiredEvents,
  };
}

function toCleanLevelJson(draft) {
  const clean = {
    id: draft.id.trim() || 'custom-level',
    chapter: draft.chapter,
    title: draft.title.trim() || 'Untitled',
    role: draft.role,
    mode: draft.mode,
    rows: draft.rows,
    cols: draft.cols,
    blinks: draft.blinks,
    walls: draft.walls.map(([r, c]) => [r, c]),
  };

  if (Array.isArray(draft.edgeWalls) && draft.edgeWalls.length > 0) {
    clean.edgeWalls = draft.edgeWalls.map((ew) =>
      ew[3] === 'red' || ew[3] === 'blue' ? [ew[0], ew[1], ew[2], ew[3]] : [ew[0], ew[1], ew[2]]
    );
  }

  clean.targets = draft.targets.map(([r, c]) => [r, c]);

  if (draft.mode === 'standard') {
    clean.arrows = draft.arrows.map((a) => {
      const out = {
        id: a.id,
        r: a.r,
        c: a.c,
        dir: a.dir,
        turn: a.turn,
        color: a.color,
      };
      if (a.polarity === 'light') out.polarity = 'light';
      return out;
    });
  }

  clean.scraps = draft.scraps.map((s) => {
    const out = {
      id: s.id,
      kind: s.kind,
      shape: s.shape.map(([r, c]) => [r, c]),
    };
    if (draft.mode === 'switcheroo' && Array.isArray(s.pinnedAt) && s.pinnedAt.length === 2) {
      out.pinnedAt = [s.pinnedAt[0], s.pinnedAt[1]];
    }
    return out;
  });

  if (draft.mode === 'switcheroo') {
    clean.trayArrows = draft.trayArrows.map((a) => {
      const out = {
        id: a.id,
        dir: a.dir,
        turn: a.turn,
        color: a.color,
      };
      if (a.polarity === 'light') out.polarity = 'light';
      return out;
    });
  }

  clean.intent = draft.intent;
  clean.expectedTrap = draft.expectedTrap;
  clean.requiredEvents = [...draft.requiredEvents];
  return clean;
}

function validateImportedJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `JSON syntax error: ${err.message}` };
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      return { ok: false, error: 'JSON array is empty. Paste a single level object.' };
    }
    parsed = parsed[0];
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Expected a JSON level object.' };
  }

  const rows = Number(parsed.rows);
  const cols = Number(parsed.cols);
  if (!Number.isInteger(rows) || rows < 1 || rows > 7) {
    return { ok: false, error: 'Field "rows" must be an integer between 1 and 7.' };
  }
  if (!Number.isInteger(cols) || cols < 1 || cols > 7) {
    return { ok: false, error: 'Field "cols" must be an integer between 1 and 7.' };
  }

  if (parsed.mode && parsed.mode !== 'standard' && parsed.mode !== 'switcheroo') {
    return { ok: false, error: 'Field "mode" must be "standard" or "switcheroo".' };
  }

  if (parsed.scraps !== undefined && !Array.isArray(parsed.scraps)) {
    return { ok: false, error: 'Field "scraps" must be an array.' };
  }
  if (Array.isArray(parsed.scraps)) {
    for (let i = 0; i < parsed.scraps.length; i++) {
      const s = parsed.scraps[i];
      if (!s || !Array.isArray(s.shape) || s.shape.length === 0) {
        return { ok: false, error: `Scrap #${i + 1} must have a non-empty "shape" array.` };
      }
      for (const cell of s.shape) {
        if (!Array.isArray(cell) || cell.length !== 2 || !Number.isInteger(cell[0]) || !Number.isInteger(cell[1])) {
          return { ok: false, error: `Scrap #${i + 1} contains an invalid [r, c] coordinate.` };
        }
      }
    }
  }

  if (parsed.walls !== undefined && !Array.isArray(parsed.walls)) {
    return { ok: false, error: 'Field "walls" must be an array of [r, c] pairs.' };
  }
  if (parsed.edgeWalls !== undefined) {
    const ewCheck = validateEdgeWalls({ rows, cols, edgeWalls: parsed.edgeWalls });
    if (!ewCheck.valid) {
      return { ok: false, error: ewCheck.errors[0] };
    }
  }
  if (parsed.targets !== undefined && !Array.isArray(parsed.targets)) {
    return { ok: false, error: 'Field "targets" must be an array of [r, c] pairs.' };
  }

  return { ok: true, level: parsed };
}

function nextLetterId(index) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (index < letters.length) return letters[index];
  return `A${index + 1}`;
}

function uniqueId(base, existingIds) {
  const used = new Set(existingIds);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

function suggestScrapId(shape, kind, existingIds) {
  const norm = normalizeShape(shape);
  const { rows, cols } = scrapBounds(norm);
  const count = norm.length;
  let base = `${rows}x${cols}`;
  if (rows === 1 && count === cols) base = `H${cols}`;
  else if (cols === 1 && count === rows) base = `V${rows}`;
  else if (rows === 2 && cols === 2 && count === 4) base = 'S2';
  else if (rows === 2 && cols === 2 && count === 3) base = 'L3';
  else if (rows === 3 && cols === 3 && count === 8 && !norm.some(([r, c]) => r === 1 && c === 1)) base = 'P3';
  else if (rows === 3 && cols === 3 && count === 5 && [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]].every(([pr, pc]) => norm.some(([r, c]) => r === pr && c === pc))) base = 'Plus';
  else if (count === 4 && ((rows === 2 && cols === 3) || (rows === 3 && cols === 2))) base = 'T4';

  if (kind === 'red') base = `Red${base}`;
  else if (kind === 'blue') base = `Blue${base}`;
  return uniqueId(base, existingIds);
}

// =====================================================================
// SOLVER WORKER RUNNER WITH MAIN-THREAD FALLBACK
// =====================================================================
class SolverRunner {
  constructor() {
    this.worker = null;
    this.workerBroken = false;
    this.jobSeq = 0;
    this.pending = null;
  }

  _ensureWorker() {
    if (this.workerBroken || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;
    try {
      const w = new Worker(new URL('./solver_worker.js?v=26', import.meta.url), { type: 'module' });
      w.addEventListener('message', (e) => {
        const msg = e.data || {};
        if (!this.pending || msg.jobId !== this.pending.jobId) return;
        const { resolve, reject } = this.pending;
        this.pending = null;
        if (msg.ok) resolve(msg);
        else reject(new Error(msg.error || 'Solver worker error'));
      });
      w.addEventListener('error', (err) => {
        this.workerBroken = true;
        this._terminateWorker();
        if (this.pending) {
          const p = this.pending;
          this.pending = null;
          this._runMainThread(p.level, p.budget).then(p.resolve, p.reject);
        }
        void err;
      });
      this.worker = w;
      return w;
    } catch (_) {
      this.workerBroken = true;
      return null;
    }
  }

  _terminateWorker() {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch (_) {}
      this.worker = null;
    }
  }

  async _runMainThread(level, budget) {
    await new Promise((r) => setTimeout(r, 16));
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const audit = mainSolveLevel(level, budget);
    const evaluation = mainEvaluateAudit(level, audit);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      ok: true,
      audit,
      evaluation,
      elapsedMs: Math.round(t1 - t0),
    };
  }

  run(level, budget = SOLVER_BUDGET) {
    // Cancel any in-flight job cleanly so rapid audits never stall
    if (this.pending) {
      this._terminateWorker();
      this.pending = null;
    }
    const jobId = ++this.jobSeq;
    const worker = this._ensureWorker();
    if (!worker) {
      return this._runMainThread(level, budget);
    }
    return new Promise((resolve, reject) => {
      this.pending = { jobId, level, budget, resolve, reject };
      worker.postMessage({
        jobId,
        level,
        maxStates: budget.maxStates,
        maxMs: budget.maxMs,
      });
    });
  }
}

// =====================================================================
// MAIN EDITOR INITIALIZER
// =====================================================================
export async function initEditor(appApi, { initialCampaignIdx = 0 } = {}) {
  document.documentElement.classList.add('editor-active');
  document.body.classList.add('editor-active', 'editor-edit-mode');

  const campaignLevels = appApi.getCampaignLevels();
  const swarmCandidates = [];
  const seenCandIds = new Set();
  for (const src of [
    { url: './src/levels/optic_wall_candidates.json?v=26', group: 'proto' },
    { url: './src/levels/swarm_candidates_light.json?v=22', group: 'swarm' },
    { url: './src/levels/light_prototypes.json?v=22', group: 'proto' },
    { url: './src/levels/expansion_prototypes.json?v=22', group: 'proto' },
    { url: './src/levels/swarm_candidates_ch6.json?v=22', group: 'swarm' },
    { url: './src/levels/swarm_candidates.json?v=22', group: 'swarm' },
  ]) {
    try {
      const resp = await fetch(src.url, { cache: 'no-cache' });
      if (resp.ok) {
        const parsed = await resp.json();
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.id && !seenCandIds.has(item.id)) {
              seenCandIds.add(item.id);
              swarmCandidates.push({ ...item, _sourceGroup: src.group });
            }
          }
        }
      }
    } catch (_) {
      // Ignore missing candidate file
    }
  }

  const solverRunner = new SolverRunner();

  // Editor state
  const state = {
    isEditMode: true,
    activeTab: 'setup', // 'setup' | 'pieces' | 'audit' | 'json'
    sourceType: 'campaign', // 'campaign' | 'candidate' | 'custom'
    sourceId: null,
    campaignIdx: initialCampaignIdx,
    draft: null,
    criticMeta: null,
    notesCollapsed: false,

    // Paint tools
    paintTool: 'wall', // 'wall' | 'edge' | 'target' | 'arrow' | 'pin' | 'erase'
    arrowBrush: { color: 'black', polarity: 'dark', dir: 'R', turn: 'CW' },
    pinScrapIdx: 0,
    hoverCell: null,
    hoverEdge: null,
    dragStroke: null,

    // Scrap designer
    designerSize: 3,
    designerKind: 'opaque',
    designerCells: new Set(['0,0', '0,1']),
    designerIdInput: '',
    editingScrapIdx: null,

    // Tray arrow builder (switcheroo)
    trayArrowBrush: { color: 'black', polarity: 'dark', dir: 'R', turn: 'CW' },

    // Audit & solution preview
    auditRunning: false,
    auditResult: null, // { audit, evaluation, elapsedMs }
    auditStale: false,
    auditError: null,
    preview: {
      active: false,
      solIdx: 0,
      blinkIndex: 0,
    },
  };

  // ===================================================================
  // MOUNT EDITOR CHROME (ONLY IN ?editor=1)
  // ===================================================================
  const ui = mountEditorDOM(appApi);

  let toastTimer = null;
  function showToast(message, tone = 'ok') {
    ui.toast.textContent = message;
    ui.toast.classList.toggle('err', tone === 'err');
    ui.toast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      ui.toast.classList.remove('show');
    }, 2200);
  }

  function getHeaderTag() {
    if (state.sourceType === 'candidate') {
      const slot = state.criticMeta?.slot;
      const prefix = slot ? slot : 'PROTO';
      return state.isEditMode ? `${prefix} · EDIT` : `${prefix} · PLAY`;
    }
    if (state.sourceType === 'custom') return state.isEditMode ? 'DRAFT · EDIT' : 'DRAFT · PLAY';
    const idx = campaignLevels.findIndex((l) => l.id === state.draft?.id);
    if (idx !== -1) {
      return `${idx + 1}/${campaignLevels.length} · ${state.isEditMode ? 'EDIT' : 'PLAY'}`;
    }
    return state.isEditMode ? 'EDIT' : 'PLAY';
  }

  function syncUrlAndPlayerLink() {
    const url = new URL(window.location.href);
    url.searchParams.set('editor', '1');
    url.searchParams.delete('level');
    url.searchParams.delete('candidate');
    if (state.sourceType === 'candidate' && state.sourceId) {
      url.searchParams.set('candidate', state.sourceId);
    } else if (state.sourceType === 'campaign' && state.sourceId) {
      url.searchParams.set('level', state.sourceId);
    }
    window.history.replaceState({}, '', url);

    if (state.sourceType === 'candidate' && state.sourceId) {
      ui.playerLink.href = `./?candidate=${encodeURIComponent(state.sourceId)}`;
      return;
    }
    const matchingCampaign = campaignLevels.find((l) => l.id === state.draft?.id);
    const targetLevelId = matchingCampaign
      ? matchingCampaign.id
      : campaignLevels[state.campaignIdx]?.id || campaignLevels[0]?.id || '';
    ui.playerLink.href = targetLevelId ? `./?level=${encodeURIComponent(targetLevelId)}` : './';
  }

  function refreshBoard({ keepPreview = false } = {}) {
    if (!keepPreview && state.preview.active) {
      state.preview.active = false;
    }

    const cleanLvl = toCleanLevelJson(state.draft);
    const campIdx = campaignLevels.findIndex((l) => l.id === state.draft.id);

    if (state.preview.active && state.auditResult?.audit?.effectiveSolutions?.length) {
      const sols = state.auditResult.audit.effectiveSolutions;
      const idx = Math.max(0, Math.min(state.preview.solIdx, sols.length - 1));
      state.preview.solIdx = idx;
      appApi.applySolutionPreview(cleanLvl, sols[idx], {
        blinkIndex: state.preview.blinkIndex,
        isEditMode: state.isEditMode,
        headerNum: getHeaderTag(),
      });
    } else {
      appApi.loadCustomLevel(cleanLvl, {
        isEditMode: state.isEditMode,
        headerNum: getHeaderTag(),
        campaignIdx: campIdx !== -1 ? campIdx : undefined,
      });
    }

    renderGridOverlay();
    renderPreviewBar();
    renderPaintDock();
  }

  function markDraftChanged({ renderSetup = false, renderPieces = false, renderJson = true } = {}) {
    if (state.auditResult) state.auditStale = true;
    state.preview.active = false;
    refreshBoard();
    if (renderSetup) renderSetupTab();
    if (renderPieces) renderPiecesTab();
    if (renderJson) renderJsonTab();
    renderAuditTab();
    syncUrlAndPlayerLink();
  }

  function setMode(isEdit, { preservePreview = false } = {}) {
    state.isEditMode = Boolean(isEdit);
    document.body.classList.toggle('editor-edit-mode', state.isEditMode);
    document.body.classList.toggle('editor-play-mode', !state.isEditMode);
    ui.modeEditBtn.classList.toggle('active', state.isEditMode);
    ui.modePlayBtn.classList.toggle('active', !state.isEditMode);
    if (!preservePreview && state.isEditMode) {
      state.preview.active = false;
    }
    state.hoverCell = null;
    appApi.clearFootprint();
    refreshBoard({ keepPreview: preservePreview });
  }

  function setActiveTab(tab) {
    state.activeTab = tab;
    for (const btn of ui.tabBtns) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    }
    for (const [key, pane] of Object.entries(ui.panes)) {
      pane.hidden = key !== tab;
    }
    if (tab === 'json') renderJsonTab();
  }

  function ensureValidPaintTool() {
    if (state.draft.mode === 'standard' && state.paintTool === 'pin') {
      state.paintTool = 'arrow';
    } else if (state.draft.mode === 'switcheroo' && state.paintTool === 'arrow') {
      state.paintTool = 'pin';
    }
    if (state.pinScrapIdx >= state.draft.scraps.length) {
      state.pinScrapIdx = Math.max(0, state.draft.scraps.length - 1);
    }
  }

  function loadIntoEditor(rawLevel, { sourceType = 'custom', sourceId = null, campaignIdx = null } = {}) {
    state.draft = normalizeDraft(rawLevel);
    state.criticMeta = extractCriticMeta(rawLevel);
    state.notesCollapsed = false;
    state.sourceType = sourceType;
    state.sourceId = sourceId;
    if (Number.isInteger(campaignIdx) && campaignIdx >= 0) {
      state.campaignIdx = campaignIdx;
    }
    state.editingScrapIdx = null;
    state.auditResult = null;
    state.auditStale = false;
    state.auditError = null;
    state.preview = { active: false, solIdx: 0, blinkIndex: 0 };

    ensureValidPaintTool();
    renderLibrarySelect();
    renderNotesCard();
    renderSetupTab();
    renderPiecesTab();
    renderAuditTab();
    renderJsonTab();
    syncUrlAndPlayerLink();
    refreshBoard();
  }

  // ===================================================================
  // HOOK APP.JS NAVIGATION (PREV / NEXT / PORTFOLIO INDEX / SOLVED)
  // ===================================================================
  appApi.setHooks({
    onPickCampaignLevel: (idx) => {
      const lvl = campaignLevels[idx];
      if (!lvl) return;
      loadIntoEditor(lvl, { sourceType: 'campaign', sourceId: lvl.id, campaignIdx: idx });
    },
    onStepCampaignLevel: (delta) => {
      const curIdx = campaignLevels.findIndex((l) => l.id === state.draft?.id);
      if (curIdx === -1) return;
      const nextIdx = curIdx + delta;
      if (nextIdx >= 0 && nextIdx < campaignLevels.length) {
        const lvl = campaignLevels[nextIdx];
        loadIntoEditor(lvl, { sourceType: 'campaign', sourceId: lvl.id, campaignIdx: nextIdx });
      }
    },
    onSolvedBackToEdit: () => {
      setMode(true);
    },
  });

  // ===================================================================
  // GRID COORDINATE OVERLAY & DIRECT BOARD PAINTING (EDIT MODE)
  // ===================================================================
  function renderGridOverlay() {
    const svg = ui.gridOverlay;
    svg.innerHTML = '';
    if (!state.isEditMode || !state.draft) return;

    const { rows, cols } = state.draft;
    svg.setAttribute('viewBox', `0 0 ${cols} ${rows}`);

    // Subtle archival coordinate indices along top edge (cols) & left edge (rows)
    for (let c = 0; c < cols; c++) {
      const t = svgEl(
        'text',
        {
          x: c + 0.5,
          y: 0.16,
          'text-anchor': 'middle',
          fill: 'rgba(36, 33, 30, 0.34)',
          'font-family': 'ui-monospace, monospace',
          'font-size': '0.15',
          'font-weight': '600',
        },
        svg
      );
      t.textContent = String(c);
    }
    for (let r = 0; r < rows; r++) {
      const t = svgEl(
        'text',
        {
          x: 0.08,
          y: r + 0.56,
          'text-anchor': 'start',
          fill: 'rgba(36, 33, 30, 0.34)',
          'font-family': 'ui-monospace, monospace',
          'font-size': '0.15',
          'font-weight': '600',
        },
        svg
      );
      t.textContent = String(r);
    }

    if (state.paintTool === 'edge' && state.hoverEdge) {
      const [er, ec, orient] = state.hoverEdge;
      if (isValidEdgeWall(rows, cols, state.hoverEdge)) {
        const curColor = getEdgeWallColorAt(state.draft.edgeWalls, er, ec, orient);
        const nextPreviewStroke =
          curColor === null
            ? '#2E6F4E'
            : curColor === 'black'
              ? INK_HEX.red
              : curColor === 'red'
                ? INK_HEX.blue
                : '#B85A3A';
        const x1 = ec;
        const y1 = er;
        const x2 = orient === 'H' ? ec + 1 : ec;
        const y2 = orient === 'H' ? er : er + 1;
        svgEl(
          'line',
          {
            x1,
            y1,
            x2,
            y2,
            stroke: nextPreviewStroke,
            'stroke-width': 6.5,
            'stroke-linecap': 'square',
            'stroke-dasharray': '5 4',
            'vector-effect': 'non-scaling-stroke',
          },
          svg
        );
      }
    } else if (state.hoverCell) {
      const [hr, hc] = state.hoverCell;
      if (hr >= 0 && hr < rows && hc >= 0 && hc < cols && state.paintTool !== 'pin') {
        const stroke = state.paintTool === 'erase' ? '#B85A3A' : '#24211E';
        svgEl(
          'rect',
          {
            x: hc + 0.03,
            y: hr + 0.03,
            width: 0.94,
            height: 0.94,
            rx: 0.06,
            fill: state.paintTool === 'erase' ? 'rgba(184, 90, 58, 0.12)' : 'rgba(36, 33, 30, 0.05)',
            stroke,
            'stroke-width': 0.04,
            'stroke-dasharray': '0.14 0.09',
          },
          svg
        );
      }
    }
  }

  function updateCoordBadge() {
    if (!state.draft) return;
    if (state.paintTool === 'edge' && state.hoverEdge) {
      const [er, ec, eo] = state.hoverEdge;
      const col = getEdgeWallColorAt(state.draft.edgeWalls, er, ec, eo);
      ui.coordBadge.textContent = col && col !== 'black' ? `[${er}, ${ec}, ${eo}, ${col}]` : `[${er}, ${ec}, ${eo}]`;
    } else if (state.hoverCell) {
      ui.coordBadge.textContent = `[${state.hoverCell[0]}, ${state.hoverCell[1]}]`;
    } else {
      ui.coordBadge.textContent = `${state.draft.rows}×${state.draft.cols}`;
    }
  }

  function getCellFromPointer(e) {
    const rect = appApi.dom.boardInner.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * state.draft.cols);
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * state.draft.rows);
    if (r < 0 || r >= state.draft.rows || c < 0 || c >= state.draft.cols) return null;
    return [r, c];
  }

  function getEdgeFromPointer(e) {
    const rect = appApi.dom.boardInner.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const { rows, cols } = state.draft;
    const fx = ((e.clientX - rect.left) / rect.width) * cols;
    const fy = ((e.clientY - rect.top) / rect.height) * rows;
    if (fx < -0.35 || fx > cols + 0.35 || fy < -0.35 || fy > rows + 0.35) return null;

    const hr = Math.max(0, Math.min(rows, Math.round(fy)));
    const hc = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
    const dH = Math.abs(fy - hr);

    const vc = Math.max(0, Math.min(cols, Math.round(fx)));
    const vr = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const dV = Math.abs(fx - vc);

    return dH <= dV ? [hr, hc, 'H'] : [vr, vc, 'V'];
  }

  function hasCoord(arr, r, c) {
    return arr.some(([ar, ac]) => ar === r && ac === c);
  }

  function removeCoord(arr, r, c) {
    return arr.filter(([ar, ac]) => !(ar === r && ac === c));
  }

  function getEdgeWallColorAt(arr, r, c, orient) {
    const found = arr.find(([er, ec, eo]) => er === r && ec === c && eo === orient);
    return found ? edgeWallColor(found) : null;
  }

  function removeEdgeWallCoord(arr, r, c, orient) {
    return arr.filter(([er, ec, eo]) => !(er === r && ec === c && eo === orient));
  }

  function applyPaintAtEdge(edge, strokeMode) {
    const d = state.draft;
    const [r, c, orient] = edge;
    if (!isValidEdgeWall(d.rows, d.cols, edge)) return false;
    const curColor = getEdgeWallColorAt(d.edgeWalls, r, c, orient);
    let changed = false;
    if (strokeMode === 'remove') {
      if (curColor !== null) {
        d.edgeWalls = removeEdgeWallCoord(d.edgeWalls, r, c, orient);
        changed = true;
      }
    } else {
      const targetColor = strokeMode === 'red' || strokeMode === 'blue' ? strokeMode : 'black';
      if (curColor !== targetColor) {
        d.edgeWalls = removeEdgeWallCoord(d.edgeWalls, r, c, orient);
        d.edgeWalls.push(targetColor === 'black' ? [r, c, orient] : [r, c, orient, targetColor]);
        changed = true;
      }
    }
    if (changed) {
      markDraftChanged({ renderSetup: true, renderPieces: false, renderJson: true });
    }
    return changed;
  }

  function sealBoxEdges() {
    const d = state.draft;
    if (!d) return;
    const perim = getPerimeterEdgeWalls(d.rows, d.cols);
    const existing = new Set(d.edgeWalls.map(([r, c, o]) => edgeWallKey(r, c, o)));
    let added = 0;
    for (const ew of perim) {
      const k = edgeWallKey(ew[0], ew[1], ew[2]);
      if (!existing.has(k)) {
        d.edgeWalls.push(ew);
        existing.add(k);
        added++;
      }
    }
    if (added > 0) {
      markDraftChanged({ renderSetup: true, renderPieces: false, renderJson: true });
      showToast(`Sealed ${d.rows}×${d.cols} perimeter (+${added} edges)`);
    } else {
      showToast('Perimeter already sealed');
    }
  }

  function clearAllEdges() {
    const d = state.draft;
    if (!d || d.edgeWalls.length === 0) return;
    const count = d.edgeWalls.length;
    d.edgeWalls = [];
    markDraftChanged({ renderSetup: true, renderPieces: false, renderJson: true });
    showToast(`Cleared ${count} edge wall${count === 1 ? '' : 's'}`);
  }

  function applyPaintAtCell(r, c, tool, strokeMode, isInitialClick) {
    const d = state.draft;
    let changed = false;

    if (tool === 'erase') {
      const wBefore = d.walls.length;
      const tBefore = d.targets.length;
      const aBefore = d.arrows.length;
      d.walls = removeCoord(d.walls, r, c);
      d.targets = removeCoord(d.targets, r, c);
      if (d.mode === 'standard') {
        d.arrows = d.arrows.filter((a) => !(a.r === r && a.c === c));
      }
      changed = wBefore !== d.walls.length || tBefore !== d.targets.length || aBefore !== d.arrows.length;
    } else if (tool === 'wall') {
      const exists = hasCoord(d.walls, r, c);
      if (strokeMode === 'add' && !exists) {
        d.walls.push([r, c]);
        d.targets = removeCoord(d.targets, r, c);
        if (d.mode === 'standard') {
          d.arrows = d.arrows.filter((a) => !(a.r === r && a.c === c));
        }
        changed = true;
      } else if (strokeMode === 'remove' && exists) {
        d.walls = removeCoord(d.walls, r, c);
        changed = true;
      }
    } else if (tool === 'target') {
      const exists = hasCoord(d.targets, r, c);
      if (strokeMode === 'add' && !exists) {
        d.targets.push([r, c]);
        d.walls = removeCoord(d.walls, r, c);
        changed = true;
      } else if (strokeMode === 'remove' && exists) {
        d.targets = removeCoord(d.targets, r, c);
        changed = true;
      }
    } else if (tool === 'arrow' && d.mode === 'standard') {
      const existingIdx = d.arrows.findIndex((a) => a.r === r && a.c === c);
      const { color, polarity, dir, turn } = state.arrowBrush;
      const effColor = polarity === 'light' ? 'black' : color;
      if (existingIdx !== -1) {
        if (!isInitialClick) return false;
        const cur = d.arrows[existingIdx];
        const curPol = cur.polarity === 'light' ? 'light' : 'dark';
        if (cur.color === effColor && curPol === polarity && cur.dir === dir && cur.turn === turn) {
          d.arrows.splice(existingIdx, 1);
          changed = true;
        } else {
          cur.color = effColor;
          cur.polarity = polarity;
          cur.dir = dir;
          cur.turn = turn;
          changed = true;
        }
      } else {
        d.walls = removeCoord(d.walls, r, c);
        const usedIds = d.arrows.map((a) => a.id);
        let nextId = nextLetterId(d.arrows.length);
        for (let i = 0; i < 26; i++) {
          const cand = nextLetterId(i);
          if (!usedIds.includes(cand)) {
            nextId = cand;
            break;
          }
        }
        nextId = uniqueId(nextId, usedIds);
        d.arrows.push({ id: nextId, r, c, dir, turn, color: effColor, polarity });
        changed = true;
      }
    } else if (tool === 'pin' && d.mode === 'switcheroo') {
      const scrap = d.scraps[state.pinScrapIdx];
      if (!scrap) {
        if (isInitialClick) showToast('Add a scrap in the Pieces tab first', 'err');
        return false;
      }
      if (isValidScrapPlacement(d.rows, d.cols, scrap, [r, c])) {
        if (!scrap.pinnedAt || scrap.pinnedAt[0] !== r || scrap.pinnedAt[1] !== c) {
          scrap.pinnedAt = [r, c];
          changed = true;
        }
      } else if (isInitialClick) {
        showToast('Out of bounds for this scrap shape', 'err');
      }
    }

    if (changed) {
      markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
    }
    return changed;
  }

  function updatePinFootprintHover(cell) {
    if (!state.isEditMode || state.draft?.mode !== 'switcheroo' || state.paintTool !== 'pin') {
      appApi.clearFootprint();
      return;
    }
    const scrap = state.draft.scraps[state.pinScrapIdx];
    if (!cell || !scrap) {
      appApi.clearFootprint();
      return;
    }
    const [r, c] = cell;
    const valid = isValidScrapPlacement(state.draft.rows, state.draft.cols, scrap, [r, c]);
    appApi.renderScrapFootprint(scrap, r, c, valid);
  }

  const boardInner = appApi.dom.boardInner;

  boardInner.addEventListener('contextmenu', (e) => {
    if (state.isEditMode) e.preventDefault();
  });

  boardInner.addEventListener('pointerdown', (e) => {
    if (!state.isEditMode || !state.draft) return;
    if (e.button !== 0 && e.button !== 2) return;

    if (state.paintTool === 'edge') {
      const edge = getEdgeFromPointer(e);
      if (!edge) return;
      e.preventDefault();
      const curColor = getEdgeWallColorAt(state.draft.edgeWalls, edge[0], edge[1], edge[2]);
      const strokeMode =
        e.button === 2
          ? 'remove'
          : curColor === null
            ? 'black'
            : curColor === 'black'
              ? 'red'
              : curColor === 'red'
                ? 'blue'
                : 'remove';
      state.dragStroke = {
        pointerId: e.pointerId,
        tool: 'edge',
        strokeMode,
        lastKey: edgeWallKey(edge[0], edge[1], edge[2]),
      };
      try {
        boardInner.setPointerCapture(e.pointerId);
      } catch (_) {}
      state.hoverEdge = edge;
      applyPaintAtEdge(edge, strokeMode);
      updateCoordBadge();
      renderGridOverlay();
      return;
    }

    const cell = getCellFromPointer(e);
    if (!cell) return;
    e.preventDefault();

    const [r, c] = cell;
    const effectiveTool = e.button === 2 ? 'erase' : state.paintTool;
    let strokeMode = 'add';
    if (effectiveTool === 'wall') {
      strokeMode = hasCoord(state.draft.walls, r, c) ? 'remove' : 'add';
    } else if (effectiveTool === 'target') {
      strokeMode = hasCoord(state.draft.targets, r, c) ? 'remove' : 'add';
    } else if (effectiveTool === 'erase') {
      strokeMode = 'erase';
    }

    state.dragStroke = {
      pointerId: e.pointerId,
      tool: effectiveTool,
      strokeMode,
      lastKey: `${r},${c}`,
    };
    try {
      boardInner.setPointerCapture(e.pointerId);
    } catch (_) {}

    state.hoverCell = cell;
    updateCoordBadge();
    applyPaintAtCell(r, c, effectiveTool, strokeMode, true);
    updatePinFootprintHover(cell);
  });

  boardInner.addEventListener('pointermove', (e) => {
    if (!state.isEditMode || !state.draft) return;

    if (state.paintTool === 'edge') {
      const edge = getEdgeFromPointer(e);
      const prevKey = state.hoverEdge ? edgeWallKey(state.hoverEdge[0], state.hoverEdge[1], state.hoverEdge[2]) : '';
      const nextKey = edge ? edgeWallKey(edge[0], edge[1], edge[2]) : '';
      if (prevKey !== nextKey) {
        state.hoverEdge = edge;
        state.hoverCell = null;
        updateCoordBadge();
        renderGridOverlay();
      }
      if (state.dragStroke && state.dragStroke.tool === 'edge' && e.pointerId === state.dragStroke.pointerId && edge) {
        if (nextKey !== state.dragStroke.lastKey) {
          state.dragStroke.lastKey = nextKey;
          applyPaintAtEdge(edge, state.dragStroke.strokeMode);
        }
      }
      return;
    }

    const cell = getCellFromPointer(e);
    const prevKey = state.hoverCell ? `${state.hoverCell[0]},${state.hoverCell[1]}` : '';
    const nextKey = cell ? `${cell[0]},${cell[1]}` : '';
    if (prevKey !== nextKey) {
      state.hoverCell = cell;
      state.hoverEdge = null;
      updateCoordBadge();
      renderGridOverlay();
      updatePinFootprintHover(cell);
    }

    if (state.dragStroke && e.pointerId === state.dragStroke.pointerId && cell) {
      const key = `${cell[0]},${cell[1]}`;
      if (key !== state.dragStroke.lastKey) {
        state.dragStroke.lastKey = key;
        applyPaintAtCell(cell[0], cell[1], state.dragStroke.tool, state.dragStroke.strokeMode, false);
      }
    }
  });

  function endDragStroke(e) {
    if (state.dragStroke && e.pointerId === state.dragStroke.pointerId) {
      try {
        boardInner.releasePointerCapture(e.pointerId);
      } catch (_) {}
      state.dragStroke = null;
    }
  }

  boardInner.addEventListener('pointerup', endDragStroke);
  boardInner.addEventListener('pointercancel', endDragStroke);
  boardInner.addEventListener('pointerleave', () => {
    if (!state.dragStroke) {
      state.hoverCell = null;
      state.hoverEdge = null;
      updateCoordBadge();
      renderGridOverlay();
      appApi.clearFootprint();
    }
  });

  // ===================================================================
  // RENDER: PREVIEW BAR & PAINT DOCK
  // ===================================================================
  function renderPreviewBar() {
    if (!state.preview.active || !state.auditResult?.audit?.effectiveSolutions?.length) {
      ui.previewBar.hidden = true;
      return;
    }
    const sols = state.auditResult.audit.effectiveSolutions;
    const sol = sols[state.preview.solIdx];
    const isMultiBlink = state.draft.mode === 'standard' && state.draft.blinks > 1 && (sol.blinkPlacements?.length || 0) > 1;

    ui.previewBar.hidden = false;
    ui.previewBar.innerHTML = '';

    const lbl = document.createElement('span');
    lbl.className = 'ed-preview-bar-label';
    lbl.textContent = isMultiBlink
      ? `Solution ${state.preview.solIdx + 1}/${sols.length} · Blink ${state.preview.blinkIndex + 1}/${state.draft.blinks}`
      : `Solution ${state.preview.solIdx + 1}/${sols.length} Preview`;
    ui.previewBar.appendChild(lbl);

    const actions = document.createElement('div');
    actions.className = 'ed-preview-bar-actions';

    if (isMultiBlink) {
      for (let b = 0; b < state.draft.blinks; b++) {
        const bBtn = document.createElement('button');
        bBtn.type = 'button';
        bBtn.className = 'ed-btn ed-btn-sm' + (state.preview.blinkIndex === b ? ' ed-btn-sage' : '');
        bBtn.textContent = `B${b + 1}`;
        bBtn.addEventListener('click', () => {
          state.preview.blinkIndex = b;
          refreshBoard({ keepPreview: true });
          renderAuditTab();
        });
        actions.appendChild(bBtn);
      }
    }

    if (state.isEditMode) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'ed-btn ed-btn-sm ed-btn-sage';
      playBtn.textContent = 'Play This';
      playBtn.addEventListener('click', () => {
        setMode(false, { preservePreview: true });
      });
      actions.appendChild(playBtn);
    }

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ed-btn ed-btn-sm';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', () => {
      state.preview.active = false;
      refreshBoard();
      renderAuditTab();
    });
    actions.appendChild(clearBtn);

    ui.previewBar.appendChild(actions);
  }

  function renderPaintDock() {
    if (!state.draft) return;
    ensureValidPaintTool();

    const isSwitch = state.draft.mode === 'switcheroo';
    const tools = [
      { id: 'wall', label: '■ Wall' },
      { id: 'edge', label: '┼ Edge Wall' },
      { id: 'target', label: '◎ Target' },
      isSwitch ? { id: 'pin', label: '📌 Pin Scrap' } : { id: 'arrow', label: '➤ Arrow' },
      { id: 'erase', label: '✕ Erase', extraClass: 'erase-btn' },
    ];

    ui.toolGroup.innerHTML = '';
    for (const t of tools) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className =
        'ed-tool-btn' +
        (t.extraClass ? ` ${t.extraClass}` : '') +
        (state.paintTool === t.id ? ' active' : '');
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        state.paintTool = t.id;
        state.hoverEdge = null;
        appApi.clearFootprint();
        renderPaintDock();
        renderGridOverlay();
      });
      ui.toolGroup.appendChild(btn);
    }

    updateCoordBadge();
    ui.paintSub.innerHTML = '';

    if (state.paintTool === 'edge') {
      const sealBtn = document.createElement('button');
      sealBtn.type = 'button';
      sealBtn.className = 'ed-btn ed-btn-sm' + (isPerimeterSealed(state.draft) ? ' ed-btn-sage' : '');
      sealBtn.id = 'edBtnSealBoxDock';
      sealBtn.textContent = isPerimeterSealed(state.draft) ? '✓ Box Sealed' : 'Seal Box';
      sealBtn.addEventListener('click', sealBoxEdges);
      ui.paintSub.appendChild(sealBtn);

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ed-btn ed-btn-sm';
      clearBtn.id = 'edBtnClearEdgesDock';
      clearBtn.textContent = 'Clear Edges';
      clearBtn.disabled = state.draft.edgeWalls.length === 0;
      clearBtn.addEventListener('click', clearAllEdges);
      ui.paintSub.appendChild(clearBtn);

      const hint = document.createElement('span');
      hint.className = 'ed-paint-hint';
      hint.textContent = `${state.draft.edgeWalls.length} edge${state.draft.edgeWalls.length === 1 ? '' : 's'} — click cycles black → red → blue → clear.`;
      ui.paintSub.appendChild(hint);
    } else if (state.paintTool === 'arrow' && !isSwitch) {
      const prevBox = document.createElement('div');
      prevBox.className = 'ed-arrow-preview-box';
      prevBox.innerHTML = arrowGlyphMarkup(
        state.arrowBrush.color,
        state.arrowBrush.turn,
        state.arrowBrush.polarity
      );
      const glyph = prevBox.querySelector('.arrow-glyph');
      if (glyph) glyph.style.transform = `rotate(${DIR_DEG[state.arrowBrush.dir]}deg)`;
      ui.paintSub.appendChild(prevBox);

      // Polarity selector (Dark / Light)
      const polSeg = document.createElement('div');
      polSeg.className = 'ed-seg-mini';
      polSeg.setAttribute('role', 'group');
      polSeg.setAttribute('aria-label', 'Arrow polarity');
      for (const pol of ARROW_POLARITIES) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ed-seg-btn' + (state.arrowBrush.polarity === pol ? ' active' : '');
        b.dataset.polarity = pol;
        b.textContent = pol === 'light' ? 'Light' : 'Dark';
        b.title = pol === 'light' ? 'Light-mover (awake in open light, monochrome)' : 'Dark-mover (awake in shadow)';
        b.addEventListener('click', () => {
          state.arrowBrush.polarity = pol;
          if (pol === 'light') state.arrowBrush.color = 'black';
          renderPaintDock();
        });
        polSeg.appendChild(b);
      }
      ui.paintSub.appendChild(polSeg);

      // Color selector (monochrome enforced when polarity === 'light')
      const colorSeg = document.createElement('div');
      colorSeg.className = 'ed-seg-mini';
      for (const col of ARROW_COLORS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ed-seg-btn' + (state.arrowBrush.color === col ? ' active' : '');
        b.dataset.color = col;
        b.disabled = state.arrowBrush.polarity === 'light' && col !== 'black';
        b.title =
          b.disabled
            ? 'Light-movers are strictly monochrome (charcoal only)'
            : `Ink color: ${col}`;
        b.innerHTML = `<span class="ed-swatch-dot" style="background:${INK_HEX[col]};"></span>`;
        b.addEventListener('click', () => {
          state.arrowBrush.color = col;
          if (col !== 'black') state.arrowBrush.polarity = 'dark';
          renderPaintDock();
        });
        colorSeg.appendChild(b);
      }
      ui.paintSub.appendChild(colorSeg);

      // Direction selector
      const dirSeg = document.createElement('div');
      dirSeg.className = 'ed-seg-mini';
      for (const dir of ARROW_DIRS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ed-seg-btn' + (state.arrowBrush.dir === dir ? ' active' : '');
        b.textContent = DIR_ARROWS[dir];
        b.title = `Heading: ${dir}`;
        b.addEventListener('click', () => {
          state.arrowBrush.dir = dir;
          renderPaintDock();
        });
        dirSeg.appendChild(b);
      }
      ui.paintSub.appendChild(dirSeg);

      // Turn selector
      const turnSeg = document.createElement('div');
      turnSeg.className = 'ed-seg-mini';
      for (const turn of ARROW_TURNS) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ed-seg-btn' + (state.arrowBrush.turn === turn ? ' active' : '');
        b.textContent = turn === 'CW' ? '↻ CW' : '↺ CCW';
        b.addEventListener('click', () => {
          state.arrowBrush.turn = turn;
          renderPaintDock();
        });
        turnSeg.appendChild(b);
      }
      ui.paintSub.appendChild(turnSeg);
    } else if (state.paintTool === 'pin' && isSwitch) {
      if (state.draft.scraps.length === 0) {
        const hint = document.createElement('span');
        hint.className = 'ed-paint-hint';
        hint.textContent = 'No scraps yet — add a scrap in the Pieces tab, then click the board to pin it.';
        ui.paintSub.appendChild(hint);
      } else {
        state.draft.scraps.forEach((s, idx) => {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className =
            'ed-pin-chip' +
            (idx === state.pinScrapIdx ? ' active' : '') +
            (!s.pinnedAt ? ' unpinned' : '');
          const swatch = s.kind === 'red' ? '#D13B2E' : s.kind === 'blue' ? '#1D63A8' : '#FCF8F0';
          const coordText = s.pinnedAt ? `[${s.pinnedAt[0]},${s.pinnedAt[1]}]` : 'unpinned';
          chip.innerHTML = `<span class="pill-swatch" style="background:${swatch};"></span><span>${escapeHtml(s.id)}</span><span class="ed-pin-coord">${coordText}</span>`;
          chip.addEventListener('click', () => {
            state.pinScrapIdx = idx;
            renderPaintDock();
          });
          ui.paintSub.appendChild(chip);
        });
      }
    } else {
      const hints = {
        wall: 'Click or drag cells to toggle walls (clears targets/arrows on painted cells). Right-click erases.',
        target: 'Click or drag cells to toggle target rings (arrows may start on targets in standard mode).',
        erase: 'Click or drag cells to clear walls, target rings, and standard board arrows.',
      };
      const hint = document.createElement('span');
      hint.className = 'ed-paint-hint';
      hint.textContent = hints[state.paintTool] || '';
      ui.paintSub.appendChild(hint);
    }
  }

  // ===================================================================
  // RENDER: LIBRARY SELECT & CRITIC/BUILDER NOTES CARD
  // ===================================================================
  function renderLibrarySelect() {
    const sel = ui.librarySelect;
    sel.innerHTML = '';

    const protoEntries = [];
    const swarmEntries = [];
    swarmCandidates.forEach((cand, idx) => {
      if (cand._sourceGroup === 'proto') protoEntries.push({ cand, idx });
      else swarmEntries.push({ cand, idx });
    });

    if (protoEntries.length > 0) {
      const protoGroup = document.createElement('optgroup');
      protoGroup.label = `Expansion Prototypes (${protoEntries.length})`;
      for (const { cand, idx } of protoEntries) {
        const opt = document.createElement('option');
        opt.value = `candidate:${idx}`;
        const meta = extractCriticMeta(cand);
        const star = cand._prototype?.recommended ? '★ ' : '';
        const tag = meta?.slot ? `[${meta.slot}] ` : '';
        opt.textContent = `${star}${tag}${cand.title || cand.id} (${cand.id})`;
        protoGroup.appendChild(opt);
      }
      sel.appendChild(protoGroup);
    }

    const swarmGroup = document.createElement('optgroup');
    swarmGroup.label = `Swarm Candidates (${swarmEntries.length})`;
    if (swarmEntries.length === 0) {
      const emptyOpt = document.createElement('option');
      emptyOpt.value = '';
      emptyOpt.disabled = true;
      emptyOpt.textContent = '— No candidates in swarm_candidates.json —';
      swarmGroup.appendChild(emptyOpt);
    } else {
      for (const { cand, idx } of swarmEntries) {
        const opt = document.createElement('option');
        opt.value = `candidate:${idx}`;
        const meta = extractCriticMeta(cand);
        const tag = meta?.slot ? `[${meta.slot}] ` : '';
        opt.textContent = `${tag}${cand.title || cand.id} (${cand.id})`;
        swarmGroup.appendChild(opt);
      }
    }
    sel.appendChild(swarmGroup);

    const byChapter = new Map();
    campaignLevels.forEach((lvl, idx) => {
      const ch = lvl.chapter ?? 1;
      if (!byChapter.has(ch)) byChapter.set(ch, []);
      byChapter.get(ch).push({ lvl, idx });
    });

    for (const [ch, entries] of byChapter.entries()) {
      const grp = document.createElement('optgroup');
      const chName = appApi.CHAPTER_NAMES[ch] || `Chapter ${ch}`;
      grp.label = `Ch.${ch} — ${chName}`;
      for (const { lvl, idx } of entries) {
        const opt = document.createElement('option');
        opt.value = `campaign:${idx}`;
        opt.textContent = `${idx + 1}. ${lvl.title} (${lvl.id})`;
        grp.appendChild(opt);
      }
      sel.appendChild(grp);
    }

    if (state.sourceType === 'custom') {
      const customOpt = document.createElement('option');
      customOpt.value = 'custom:active';
      customOpt.textContent = `★ Custom Draft (${state.draft?.id || 'draft'})`;
      sel.insertBefore(customOpt, sel.firstChild);
      sel.value = 'custom:active';
    } else if (state.sourceType === 'candidate') {
      const idx = swarmCandidates.findIndex((c) => c.id === state.sourceId);
      if (idx !== -1) sel.value = `candidate:${idx}`;
    } else if (state.sourceType === 'campaign') {
      const idx = campaignLevels.findIndex((l) => l.id === state.sourceId);
      if (idx !== -1) sel.value = `campaign:${idx}`;
    }
  }

  function renderNotesCard() {
    const meta = state.criticMeta;
    if (!meta) {
      ui.notesSlot.hidden = true;
      ui.notesSlot.innerHTML = '';
      return;
    }

    ui.notesSlot.hidden = false;
    const verdictCls =
      meta.verdict && /PASS|ACCEPT|SHIP|SELECT|PICK/i.test(meta.verdict)
        ? 'hit'
        : meta.verdict && /FAIL|REJECT/i.test(meta.verdict)
          ? 'miss'
          : 'amber';

    ui.notesSlot.innerHTML = `
      <div class="ed-notes-card">
        <div class="ed-notes-head" id="edNotesToggle">
          <span class="ed-notes-title">
            <span>Critic &amp; Builder Notes</span>
            ${meta.slot ? `<span class="ed-chip">${escapeHtml(meta.slot)}</span>` : ''}
            ${meta.verdict ? `<span class="ed-chip ${verdictCls}">${escapeHtml(meta.verdict)}</span>` : ''}
          </span>
          <span style="font-size:11px;color:var(--ink-muted);">${state.notesCollapsed ? '▸' : '▾'}</span>
        </div>
        <div class="ed-notes-body" ${state.notesCollapsed ? 'hidden' : ''}>
          ${meta.builderPitch ? `<div><strong>Pitch:</strong> ${escapeHtml(meta.builderPitch)}</div>` : ''}
          ${meta.criticNotes ? `<div><strong>Critic:</strong> ${escapeHtml(meta.criticNotes)}</div>` : ''}
          ${state.draft.intent ? `<div><strong>Intent:</strong> ${escapeHtml(state.draft.intent)}</div>` : ''}
          ${state.draft.expectedTrap ? `<div><strong>Trap:</strong> ${escapeHtml(state.draft.expectedTrap)}</div>` : ''}
        </div>
      </div>
    `;

    const toggle = ui.notesSlot.querySelector('#edNotesToggle');
    if (toggle) {
      toggle.addEventListener('click', () => {
        state.notesCollapsed = !state.notesCollapsed;
        renderNotesCard();
      });
    }
  }

  // ===================================================================
  // RENDER: TAB 1 — SETUP
  // ===================================================================
  function applyResize(newRows, newCols) {
    const d = state.draft;
    d.rows = newRows;
    d.cols = newCols;
    state.hoverCell = null;
    state.hoverEdge = null;

    let pruned = 0;
    const wLen = d.walls.length;
    d.walls = d.walls.filter(([r, c]) => r >= 0 && r < newRows && c >= 0 && c < newCols);
    pruned += wLen - d.walls.length;

    const ewLen = d.edgeWalls.length;
    d.edgeWalls = d.edgeWalls.filter((ew) => isValidEdgeWall(newRows, newCols, ew));
    pruned += ewLen - d.edgeWalls.length;

    const tLen = d.targets.length;
    d.targets = d.targets.filter(([r, c]) => r >= 0 && r < newRows && c >= 0 && c < newCols);
    pruned += tLen - d.targets.length;

    const aLen = d.arrows.length;
    d.arrows = d.arrows.filter((a) => a.r >= 0 && a.r < newRows && a.c >= 0 && a.c < newCols);
    pruned += aLen - d.arrows.length;

    for (const s of d.scraps) {
      if (Array.isArray(s.pinnedAt) && !isValidScrapPlacement(newRows, newCols, s, s.pinnedAt)) {
        delete s.pinnedAt;
        pruned++;
      }
    }

    if (pruned > 0) {
      showToast(`Resized to ${newRows}×${newCols} (pruned ${pruned} out-of-bounds item${pruned === 1 ? '' : 's'})`);
    }
    markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
  }

  function switchDraftMode(nextMode) {
    const d = state.draft;
    if (d.mode === nextMode) return;
    d.mode = nextMode;

    if (nextMode === 'switcheroo') {
      if (d.trayArrows.length === 0 && d.arrows.length > 0) {
        d.trayArrows = d.arrows.map((a, idx) => ({
          id: a.id || `A${idx + 1}`,
          dir: a.dir,
          turn: a.turn,
          color: a.color,
          polarity: a.polarity === 'light' ? 'light' : 'dark',
        }));
      }
      // Ensure scraps without pinnedAt can be pinned cleanly (auto-pin valid [0,0] if none pinned)
      for (const s of d.scraps) {
        if (s.pinnedAt && !isValidScrapPlacement(d.rows, d.cols, s, s.pinnedAt)) {
          delete s.pinnedAt;
        }
      }
    } else {
      // Standard mode: if no board arrows exist yet, leave empty so user paints cleanly
      for (const s of d.scraps) {
        delete s.pinnedAt;
      }
    }

    ensureValidPaintTool();
    markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
  }

  function renderSetupTab() {
    const d = state.draft;
    const pane = ui.panes.setup;
    const titleLen = d.title.length;
    const titleOver = titleLen > 12;
    const sealed = isPerimeterSealed(d);

    pane.innerHTML = `
      <section class="ed-card">
        <div class="ed-card-head">
          <h3 class="ed-card-title">Identity</h3>
          <span class="ed-card-sub">${d.walls.length}W · ${d.edgeWalls.length}E · ${d.targets.length}T · ${d.mode === 'switcheroo' ? `${d.trayArrows.length}TA` : `${d.arrows.length}A`} · ${d.scraps.length}S</span>
        </div>

        <div class="ed-grid-2">
          <label class="ed-field">
            <span class="ed-label">ID</span>
            <input type="text" class="ed-input mono" id="edInputId" value="${escapeHtml(d.id)}" spellcheck="false" />
          </label>
          <label class="ed-field">
            <span class="ed-label-row">
              <span class="ed-label">Title</span>
              <span class="ed-counter ${titleOver ? 'over' : ''}" id="edTitleCounter">${titleLen}/12</span>
            </span>
            <input type="text" class="ed-input" id="edInputTitle" value="${escapeHtml(d.title)}" placeholder="<= 12 chars" />
          </label>
        </div>

        <div class="ed-grid-2">
          <label class="ed-field">
            <span class="ed-label">Chapter</span>
            <select class="ed-select" id="edInputChapter">
              ${[1, 2, 3, 4, 5, 6]
                .map(
                  (ch) =>
                    `<option value="${ch}" ${d.chapter === ch ? 'selected' : ''}>Ch.${ch} — ${escapeHtml(appApi.CHAPTER_NAMES[ch] || `Chapter ${ch}`)}</option>`
                )
                .join('')}
            </select>
          </label>
          <label class="ed-field">
            <span class="ed-label">Role</span>
            <select class="ed-select" id="edInputRole">
              ${ROLES.map((r) => `<option value="${r}" ${d.role === r ? 'selected' : ''}>${r}</option>`).join('')}
            </select>
          </label>
        </div>
      </section>

      <section class="ed-card">
        <div class="ed-card-head">
          <h3 class="ed-card-title">Board Rules</h3>
          <span class="ed-card-sub">${d.rows}×${d.cols} · ${d.blinks} blink${d.blinks > 1 ? 's' : ''}${sealed ? ' · SEALED' : ''}</span>
        </div>

        <div class="ed-grid-2">
          <div class="ed-field">
            <span class="ed-label">Mode</span>
            <div class="ed-pill-row" id="edModeGroup">
              <button type="button" class="ed-pill-btn ${d.mode === 'standard' ? 'active' : ''}" data-val="standard">Standard</button>
              <button type="button" class="ed-pill-btn ${d.mode === 'switcheroo' ? 'active' : ''}" data-val="switcheroo">Switcheroo</button>
            </div>
          </div>
          <div class="ed-field">
            <span class="ed-label">Blinks</span>
            <div class="ed-pill-row" id="edBlinksGroup">
              <button type="button" class="ed-pill-btn ${d.blinks === 1 ? 'active' : ''}" data-val="1">1 Blink</button>
              <button type="button" class="ed-pill-btn ${d.blinks === 2 ? 'active' : ''}" data-val="2">2 Blinks</button>
            </div>
          </div>
        </div>

        <div class="ed-field">
          <span class="ed-label">Rows (1–7)</span>
          <div class="ed-pill-row" id="edRowsGroup">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="ed-pill-btn ${d.rows === n ? 'active' : ''}" data-val="${n}">${n}</button>`).join('')}
          </div>
        </div>
        <div class="ed-field">
          <span class="ed-label">Cols (1–7)</span>
          <div class="ed-pill-row" id="edColsGroup">
            ${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" class="ed-pill-btn ${d.cols === n ? 'active' : ''}" data-val="${n}">${n}</button>`).join('')}
          </div>
        </div>

        <div class="ed-field">
          <span class="ed-label-row">
            <span class="ed-label">Edge Walls</span>
            <span class="ed-card-sub">${d.edgeWalls.length} placed${sealed ? ' (Sealed Box)' : ''}</span>
          </span>
          <div class="ed-pill-row">
            <button type="button" class="ed-btn ed-btn-sm ${sealed ? 'ed-btn-sage' : ''}" id="edBtnSealBox" style="flex:1;">${sealed ? '✓ Box Sealed' : 'Seal Box'}</button>
            <button type="button" class="ed-btn ed-btn-sm" id="edBtnClearEdges" style="flex:1;" ${d.edgeWalls.length === 0 ? 'disabled' : ''}>Clear Edges</button>
          </div>
        </div>
      </section>

      <section class="ed-card">
        <div class="ed-card-head">
          <h3 class="ed-card-title">Required Events</h3>
          <span class="ed-card-sub">${d.requiredEvents.length} selected</span>
        </div>
        <div class="ed-events-grid" id="edReqEventsGrid">
          ${ALL_REQUIRED_EVENTS.map((ev) => {
            const checked = d.requiredEvents.includes(ev);
            return `
              <label class="ed-check-item ${checked ? 'checked' : ''}" title="${ev}">
                <input type="checkbox" value="${ev}" ${checked ? 'checked' : ''} />
                <span>${ev}</span>
              </label>
            `;
          }).join('')}
        </div>
      </section>

      <section class="ed-card">
        <div class="ed-card-head">
          <h3 class="ed-card-title">Design Notes</h3>
        </div>
        <label class="ed-field">
          <span class="ed-label">Intent</span>
          <textarea class="ed-textarea" id="edInputIntent" rows="3" placeholder="What insight or causal chain should this level teach?">${escapeHtml(d.intent)}</textarea>
        </label>
        <label class="ed-field">
          <span class="ed-label">Expected Trap</span>
          <textarea class="ed-textarea" id="edInputTrap" rows="2" placeholder="What tempting mistake should players discover first?">${escapeHtml(d.expectedTrap)}</textarea>
        </label>
      </section>
    `;

    // Wire inputs cleanly without losing focus on typing
    const idInput = pane.querySelector('#edInputId');
    idInput.addEventListener('input', () => {
      state.draft.id = idInput.value;
      if (state.auditResult) state.auditStale = true;
      renderJsonTab();
      syncUrlAndPlayerLink();
    });

    const titleInput = pane.querySelector('#edInputTitle');
    const titleCounter = pane.querySelector('#edTitleCounter');
    titleInput.addEventListener('input', () => {
      state.draft.title = titleInput.value;
      const len = state.draft.title.length;
      titleCounter.textContent = `${len}/12`;
      titleCounter.classList.toggle('over', len > 12);
      appApi.dom.levelNameText.textContent = state.draft.title || 'Untitled';
      renderJsonTab();
    });

    pane.querySelector('#edInputChapter').addEventListener('change', (e) => {
      state.draft.chapter = Number(e.target.value);
      markDraftChanged({ renderJson: true });
    });

    pane.querySelector('#edInputRole').addEventListener('change', (e) => {
      state.draft.role = e.target.value;
      markDraftChanged({ renderJson: true });
    });

    pane.querySelectorAll('#edModeGroup button').forEach((btn) => {
      btn.addEventListener('click', () => switchDraftMode(btn.dataset.val));
    });

    pane.querySelectorAll('#edBlinksGroup button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.val);
        if (state.draft.blinks === val) return;
        state.draft.blinks = val;
        markDraftChanged({ renderSetup: true, renderJson: true });
      });
    });

    pane.querySelectorAll('#edRowsGroup button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.val);
        if (state.draft.rows !== val) applyResize(val, state.draft.cols);
      });
    });

    pane.querySelectorAll('#edColsGroup button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.val);
        if (state.draft.cols !== val) applyResize(state.draft.rows, val);
      });
    });

    pane.querySelector('#edBtnSealBox').addEventListener('click', sealBoxEdges);
    pane.querySelector('#edBtnClearEdges').addEventListener('click', clearAllEdges);

    pane.querySelectorAll('#edReqEventsGrid input[type="checkbox"]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const ev = chk.value;
        if (chk.checked) {
          if (!state.draft.requiredEvents.includes(ev)) state.draft.requiredEvents.push(ev);
        } else {
          state.draft.requiredEvents = state.draft.requiredEvents.filter((x) => x !== ev);
        }
        chk.closest('.ed-check-item').classList.toggle('checked', chk.checked);
        markDraftChanged({ renderSetup: false, renderJson: true });
        const sub = pane.querySelector('#edReqEventsGrid').previousElementSibling.querySelector('.ed-card-sub');
        if (sub) sub.textContent = `${state.draft.requiredEvents.length} selected`;
      });
    });

    pane.querySelector('#edInputIntent').addEventListener('input', (e) => {
      state.draft.intent = e.target.value;
      renderNotesCard();
      renderJsonTab();
    });

    pane.querySelector('#edInputTrap').addEventListener('input', (e) => {
      state.draft.expectedTrap = e.target.value;
      renderNotesCard();
      renderJsonTab();
    });
  }

  // ===================================================================
  // RENDER: TAB 2 — PIECES (SCRAP DESIGNER + LEVEL SCRAPS + TRAY ARROWS)
  // ===================================================================
  function getDesignerShape() {
    const raw = [];
    for (const key of state.designerCells) {
      const [r, c] = key.split(',').map(Number);
      if (r < state.designerSize && c < state.designerSize) {
        raw.push([r, c]);
      }
    }
    return normalizeShape(raw);
  }

  function loadShapeIntoDesigner(shape, { kind = state.designerKind, id = '' } = {}) {
    const norm = normalizeShape(shape);
    const { rows, cols } = norm.length ? scrapBounds(norm) : { rows: 1, cols: 1 };
    state.designerSize = Math.max(rows, cols) > 3 ? 4 : state.designerSize;
    if (rows > state.designerSize || cols > state.designerSize) {
      state.designerSize = 4;
    }
    state.designerKind = kind;
    state.designerCells = new Set(norm.map(([r, c]) => `${r},${c}`));
    state.designerIdInput = id;
  }

  function renderPiecesTab() {
    const d = state.draft;
    const pane = ui.panes.pieces;
    pane.innerHTML = '';

    // 1. Switcheroo Tray Arrows Manager
    if (d.mode === 'switcheroo') {
      const taCard = document.createElement('section');
      taCard.className = 'ed-card';

      const b = state.trayArrowBrush;
      taCard.innerHTML = `
        <div class="ed-card-head">
          <h3 class="ed-card-title">Tray Arrows (Switcheroo)</h3>
          <span class="ed-card-sub">${d.trayArrows.length} arrow${d.trayArrows.length === 1 ? '' : 's'}</span>
        </div>
        <div class="ed-paint-sub" style="border-top:none;padding-top:0;">
          <div class="ed-arrow-preview-box" id="edTaPreview"></div>
          <div class="ed-seg-mini" id="edTaPolarity"></div>
          <div class="ed-seg-mini" id="edTaColor"></div>
          <div class="ed-seg-mini" id="edTaDir"></div>
          <div class="ed-seg-mini" id="edTaTurn"></div>
          <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="edBtnAddTrayArrow">+ Add</button>
        </div>
        <div class="ed-piece-list" id="edTrayArrowsList"></div>
      `;

      const prevBox = taCard.querySelector('#edTaPreview');
      prevBox.innerHTML = arrowGlyphMarkup(b.color, b.turn, b.polarity);
      const pg = prevBox.querySelector('.arrow-glyph');
      if (pg) pg.style.transform = `rotate(${DIR_DEG[b.dir]}deg)`;

      const polBox = taCard.querySelector('#edTaPolarity');
      for (const pol of ARROW_POLARITIES) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-seg-btn' + (b.polarity === pol ? ' active' : '');
        btn.dataset.polarity = pol;
        btn.textContent = pol === 'light' ? 'Light' : 'Dark';
        btn.addEventListener('click', () => {
          b.polarity = pol;
          if (pol === 'light') b.color = 'black';
          renderPiecesTab();
        });
        polBox.appendChild(btn);
      }

      const colBox = taCard.querySelector('#edTaColor');
      for (const col of ARROW_COLORS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-seg-btn' + (b.color === col ? ' active' : '');
        btn.dataset.color = col;
        btn.disabled = b.polarity === 'light' && col !== 'black';
        btn.innerHTML = `<span class="ed-swatch-dot" style="background:${INK_HEX[col]};"></span>`;
        btn.addEventListener('click', () => {
          b.color = col;
          if (col !== 'black') b.polarity = 'dark';
          renderPiecesTab();
        });
        colBox.appendChild(btn);
      }

      const dirBox = taCard.querySelector('#edTaDir');
      for (const dir of ARROW_DIRS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-seg-btn' + (b.dir === dir ? ' active' : '');
        btn.textContent = DIR_ARROWS[dir];
        btn.addEventListener('click', () => {
          b.dir = dir;
          renderPiecesTab();
        });
        dirBox.appendChild(btn);
      }

      const turnBox = taCard.querySelector('#edTaTurn');
      for (const turn of ARROW_TURNS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ed-seg-btn' + (b.turn === turn ? ' active' : '');
        btn.textContent = turn;
        btn.addEventListener('click', () => {
          b.turn = turn;
          renderPiecesTab();
        });
        turnBox.appendChild(btn);
      }

      taCard.querySelector('#edBtnAddTrayArrow').addEventListener('click', () => {
        const id = uniqueId(`A${d.trayArrows.length + 1}`, d.trayArrows.map((x) => x.id));
        const effColor = b.polarity === 'light' ? 'black' : b.color;
        d.trayArrows.push({ id, dir: b.dir, turn: b.turn, color: effColor, polarity: b.polarity || 'dark' });
        markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
      });

      const listEl = taCard.querySelector('#edTrayArrowsList');
      if (d.trayArrows.length === 0) {
        listEl.innerHTML = '<div class="ed-empty-note">Add tray arrows for players to place onto the board.</div>';
      } else {
        d.trayArrows.forEach((ta, idx) => {
          const taPol = ta.polarity === 'light' ? 'light' : 'dark';
          const row = document.createElement('div');
          row.className = 'ed-piece-row';

          const thumb = document.createElement('div');
          thumb.className = 'ed-piece-thumb';
          thumb.innerHTML = arrowGlyphMarkup(ta.color, ta.turn, taPol);
          const g = thumb.querySelector('.arrow-glyph');
          if (g) g.style.transform = `rotate(${DIR_DEG[ta.dir]}deg)`;
          row.appendChild(thumb);

          const info = document.createElement('div');
          info.className = 'ed-piece-info';
          info.innerHTML = `
            <div class="ed-piece-title">
              <input type="text" class="ed-piece-id-input" value="${escapeHtml(ta.id)}" aria-label="Tray arrow ID" />
              <span class="ed-card-sub">${taPol === 'light' ? 'light' : ta.color} · ${ta.dir} · ${ta.turn}</span>
            </div>
          `;
          info.querySelector('input').addEventListener('change', (e) => {
            ta.id = e.target.value.trim() || `A${idx + 1}`;
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          row.appendChild(info);

          const acts = document.createElement('div');
          acts.className = 'ed-piece-actions';

          const polBtn = document.createElement('button');
          polBtn.type = 'button';
          polBtn.className = 'ed-btn ed-btn-sm' + (taPol === 'light' ? ' active' : '');
          polBtn.title = 'Toggle Dark / Light polarity';
          polBtn.textContent = taPol === 'light' ? 'Light' : 'Dark';
          polBtn.addEventListener('click', () => {
            ta.polarity = taPol === 'light' ? 'dark' : 'light';
            if (ta.polarity === 'light') ta.color = 'black';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(polBtn);

          const rotBtn = document.createElement('button');
          rotBtn.type = 'button';
          rotBtn.className = 'ed-btn ed-btn-icon';
          rotBtn.title = 'Rotate direction 90° CW';
          rotBtn.textContent = '↻';
          rotBtn.addEventListener('click', () => {
            ta.dir = ARROW_DIRS[(ARROW_DIRS.indexOf(ta.dir) + 1) % 4];
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(rotBtn);

          const turnBtn = document.createElement('button');
          turnBtn.type = 'button';
          turnBtn.className = 'ed-btn ed-btn-sm';
          turnBtn.title = 'Toggle CW / CCW';
          turnBtn.textContent = ta.turn;
          turnBtn.addEventListener('click', () => {
            ta.turn = ta.turn === 'CW' ? 'CCW' : 'CW';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(turnBtn);

          const colBtn = document.createElement('button');
          colBtn.type = 'button';
          colBtn.className = 'ed-btn ed-btn-icon';
          colBtn.disabled = taPol === 'light';
          colBtn.title = taPol === 'light' ? 'Light-movers are strictly monochrome' : 'Cycle ink color';
          colBtn.innerHTML = `<span class="ed-swatch-dot" style="background:${INK_HEX[ta.color]};"></span>`;
          colBtn.addEventListener('click', () => {
            ta.color = ARROW_COLORS[(ARROW_COLORS.indexOf(ta.color) + 1) % ARROW_COLORS.length];
            if (ta.color !== 'black') ta.polarity = 'dark';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(colBtn);

          const dupBtn = document.createElement('button');
          dupBtn.type = 'button';
          dupBtn.className = 'ed-btn ed-btn-icon';
          dupBtn.title = 'Duplicate arrow';
          dupBtn.innerHTML = DUP_ICON_SVG;
          dupBtn.addEventListener('click', () => {
            const newId = uniqueId(ta.id, d.trayArrows.map((x) => x.id));
            d.trayArrows.splice(idx + 1, 0, { ...ta, id: newId });
            markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
          });
          acts.appendChild(dupBtn);

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'ed-btn ed-btn-icon ed-btn-terra';
          delBtn.title = 'Remove arrow';
          delBtn.textContent = '×';
          delBtn.addEventListener('click', () => {
            d.trayArrows.splice(idx, 1);
            markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
          });
          acts.appendChild(delBtn);

          row.appendChild(acts);
          listEl.appendChild(row);
        });
      }
      pane.appendChild(taCard);
    }

    // 2. Polyomino Scrap Designer Card
    const designerCard = document.createElement('section');
    designerCard.className = 'ed-card';

    const curShape = getDesignerShape();
    const previewScrap = curShape.length > 0 ? { id: 'preview', kind: state.designerKind, shape: curShape } : null;
    const isEditingExisting = state.editingScrapIdx !== null && state.editingScrapIdx < d.scraps.length;

    designerCard.innerHTML = `
      <div class="ed-card-head">
        <h3 class="ed-card-title">${isEditingExisting ? `Editing Scrap: ${escapeHtml(d.scraps[state.editingScrapIdx].id)}` : 'Scrap Designer'}</h3>
        <div class="ed-seg-mini" id="edGridSizeToggle">
          <button type="button" class="ed-seg-btn ${state.designerSize === 3 ? 'active' : ''}" data-size="3">3×3</button>
          <button type="button" class="ed-seg-btn ${state.designerSize === 4 ? 'active' : ''}" data-size="4">4×4</button>
        </div>
      </div>

      <div class="ed-field">
        <span class="ed-label">Material / Kind</span>
        <div class="ed-pill-row" id="edScrapKindRow">
          <button type="button" class="ed-pill-btn ${state.designerKind === 'opaque' ? 'active' : ''}" data-kind="opaque">Opaque Card</button>
          <button type="button" class="ed-pill-btn ${state.designerKind === 'red' ? 'active' : ''}" data-kind="red" style="${state.designerKind === 'red' ? 'background:var(--red);border-color:var(--red);' : ''}">Red Gel</button>
          <button type="button" class="ed-pill-btn ${state.designerKind === 'blue' ? 'active' : ''}" data-kind="blue" style="${state.designerKind === 'blue' ? 'background:var(--blue);border-color:var(--blue);' : ''}">Blue Gel</button>
        </div>
      </div>

      <div class="ed-field">
        <span class="ed-label">Presets</span>
        <div class="ed-preset-grid" id="edPresetGrid">
          ${SCRAP_PRESETS.map((p) => `<button type="button" class="ed-preset-btn" data-preset="${p.id}">${p.label}</button>`).join('')}
        </div>
      </div>

      <div class="ed-designer-workspace">
        <div class="ed-mini-grid size-${state.designerSize}" id="edMiniGrid"></div>
        <div class="ed-designer-side">
          <div class="ed-designer-preview" id="edDesignerPreview"></div>
          <div class="ed-pill-row">
            <button type="button" class="ed-btn ed-btn-sm" id="edBtnRotateScrap" style="flex:1;">↻ Rotate 90°</button>
            <button type="button" class="ed-btn ed-btn-sm" id="edBtnClearScrap">Clear</button>
          </div>
          <input type="text" class="ed-input mono" id="edDesignerId" value="${escapeHtml(state.designerIdInput)}" placeholder="Auto ID (e.g. H2)" />
          <div class="ed-pill-row">
            <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="edBtnCommitScrap" style="flex:1;" ${curShape.length === 0 ? 'disabled' : ''}>
              ${isEditingExisting ? 'Update Scrap' : '+ Add Scrap'}
            </button>
            ${isEditingExisting ? '<button type="button" class="ed-btn ed-btn-sm" id="edBtnCancelEditScrap">Cancel</button>' : ''}
          </div>
        </div>
      </div>
    `;

    // Build mini grid cells
    const miniGrid = designerCard.querySelector('#edMiniGrid');
    for (let r = 0; r < state.designerSize; r++) {
      for (let c = 0; c < state.designerSize; c++) {
        const key = `${r},${c}`;
        const on = state.designerCells.has(key);
        const cellBtn = document.createElement('button');
        cellBtn.type = 'button';
        cellBtn.className = `ed-mini-cell${on ? ` on kind-${state.designerKind}` : ''}`;
        cellBtn.setAttribute('aria-label', `Row ${r} Col ${c}`);
        cellBtn.addEventListener('click', () => {
          if (state.designerCells.has(key)) state.designerCells.delete(key);
          else state.designerCells.add(key);
          renderPiecesTab();
        });
        miniGrid.appendChild(cellBtn);
      }
    }

    // Live SVG & humanScrapLabel preview
    const previewBox = designerCard.querySelector('#edDesignerPreview');
    if (previewScrap) {
      const { rows: sr, cols: sc } = scrapBounds(previewScrap.shape);
      const cellPx = Math.min(14, Math.floor(34 / Math.max(sr, sc)));
      previewBox.appendChild(createScrapSVG(previewScrap, cellPx, `designer_prev_${Date.now()}`));
      const metaDiv = document.createElement('div');
      metaDiv.className = 'ed-designer-preview-meta';
      metaDiv.innerHTML = `
        <span class="ed-designer-preview-label">${escapeHtml(humanScrapLabel(previewScrap))}</span>
        <span class="ed-designer-preview-dims">${sr}×${sc} · ${previewScrap.shape.length} cell${previewScrap.shape.length === 1 ? '' : 's'}</span>
      `;
      previewBox.appendChild(metaDiv);
    } else {
      previewBox.innerHTML = '<span class="ed-paint-hint">Click cells to draw shape</span>';
    }

    // Wire Designer controls
    designerCard.querySelectorAll('#edGridSizeToggle button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSize = Number(btn.dataset.size);
        state.designerSize = nextSize;
        if (nextSize === 3) {
          for (const key of [...state.designerCells]) {
            const [r, c] = key.split(',').map(Number);
            if (r >= 3 || c >= 3) state.designerCells.delete(key);
          }
        }
        renderPiecesTab();
      });
    });

    designerCard.querySelectorAll('#edScrapKindRow button').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.designerKind = btn.dataset.kind;
        renderPiecesTab();
      });
    });

    designerCard.querySelectorAll('#edPresetGrid button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = SCRAP_PRESETS.find((p) => p.id === btn.dataset.preset);
        if (!preset) return;
        loadShapeIntoDesigner(preset.shape, {
          kind: state.designerKind,
          id: state.editingScrapIdx !== null ? state.designerIdInput : '',
        });
        renderPiecesTab();
      });
    });

    designerCard.querySelector('#edBtnRotateScrap').addEventListener('click', () => {
      const rotated = rotateShape90CW(getDesignerShape());
      if (rotated.length === 0) return;
      loadShapeIntoDesigner(rotated, { kind: state.designerKind, id: state.designerIdInput });
      renderPiecesTab();
    });

    designerCard.querySelector('#edBtnClearScrap').addEventListener('click', () => {
      state.designerCells.clear();
      renderPiecesTab();
    });

    designerCard.querySelector('#edDesignerId').addEventListener('input', (e) => {
      state.designerIdInput = e.target.value;
    });

    const cancelBtn = designerCard.querySelector('#edBtnCancelEditScrap');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', () => {
        state.editingScrapIdx = null;
        state.designerIdInput = '';
        renderPiecesTab();
      });
    }

    designerCard.querySelector('#edBtnCommitScrap').addEventListener('click', () => {
      const shape = getDesignerShape();
      if (shape.length === 0) return;
      const otherIds = d.scraps
        .filter((_, i) => i !== state.editingScrapIdx)
        .map((s) => s.id);
      const chosenId = state.designerIdInput.trim()
        ? uniqueId(state.designerIdInput.trim(), otherIds)
        : suggestScrapId(shape, state.designerKind, otherIds);

      if (isEditingExisting) {
        const target = d.scraps[state.editingScrapIdx];
        target.id = chosenId;
        target.kind = state.designerKind;
        target.shape = shape;
        if (target.pinnedAt && !isValidScrapPlacement(d.rows, d.cols, target, target.pinnedAt)) {
          delete target.pinnedAt;
          showToast('Updated scrap (unpinned because new shape went out of bounds)');
        } else {
          showToast(`Updated ${target.id}`);
        }
        state.editingScrapIdx = null;
        state.designerIdInput = '';
      } else {
        const newScrap = { id: chosenId, kind: state.designerKind, shape };
        if (d.mode === 'switcheroo' && isValidScrapPlacement(d.rows, d.cols, newScrap, [0, 0])) {
          newScrap.pinnedAt = [0, 0];
          state.pinScrapIdx = d.scraps.length;
          state.paintTool = 'pin';
          showToast(`Added ${chosenId} pinned at [0,0] — click board to move`);
        } else {
          showToast(`Added ${chosenId}`);
        }
        d.scraps.push(newScrap);
        state.designerIdInput = '';
      }

      markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
    });

    pane.appendChild(designerCard);

    // 3. Level Scraps List
    const listCard = document.createElement('section');
    listCard.className = 'ed-card';
    listCard.innerHTML = `
      <div class="ed-card-head">
        <h3 class="ed-card-title">Level Scraps</h3>
        <span class="ed-card-sub">${d.scraps.length} scrap${d.scraps.length === 1 ? '' : 's'}</span>
      </div>
      <div class="ed-piece-list" id="edScrapList"></div>
    `;

    const scrapListEl = listCard.querySelector('#edScrapList');
    if (d.scraps.length === 0) {
      scrapListEl.innerHTML = '<div class="ed-empty-note">No scraps yet — design one above.</div>';
    } else {
      d.scraps.forEach((s, idx) => {
        const row = document.createElement('div');
        row.className = 'ed-piece-row' + (state.editingScrapIdx === idx ? ' editing' : '');

        const thumb = document.createElement('div');
        thumb.className = 'ed-piece-thumb';
        const { rows: sr, cols: sc } = scrapBounds(s.shape);
        const cellPx = Math.min(12, Math.floor(34 / Math.max(sr, sc)));
        thumb.appendChild(createScrapSVG(s, cellPx, `list_s_${idx}_${Date.now()}`, { pinned: Boolean(s.pinnedAt) }));
        row.appendChild(thumb);

        const info = document.createElement('div');
        info.className = 'ed-piece-info';
        const pinBadge =
          d.mode === 'switcheroo'
            ? s.pinnedAt
              ? `<span class="ed-chip hit">[${s.pinnedAt[0]},${s.pinnedAt[1]}]</span>`
              : `<span class="ed-chip critic">Unpinned</span>`
            : '';

        info.innerHTML = `
          <div class="ed-piece-title">
            <span>${escapeHtml(humanScrapLabel(s))}</span>
            ${pinBadge}
          </div>
          <div class="ed-piece-title">
            <input type="text" class="ed-piece-id-input" value="${escapeHtml(s.id)}" aria-label="Scrap ID" />
            <span class="ed-card-sub">${sr}×${sc}</span>
          </div>
        `;
        info.querySelector('input').addEventListener('change', (e) => {
          s.id = e.target.value.trim() || `S${idx + 1}`;
          markDraftChanged({ renderPieces: true, renderJson: true });
        });
        row.appendChild(info);

        const acts = document.createElement('div');
        acts.className = 'ed-piece-actions';

        if (d.mode === 'switcheroo') {
          const pinBtn = document.createElement('button');
          pinBtn.type = 'button';
          pinBtn.className = 'ed-btn ed-btn-sm' + (state.paintTool === 'pin' && state.pinScrapIdx === idx ? ' ed-btn-primary' : '');
          pinBtn.textContent = 'Pin';
          pinBtn.title = 'Click board cell to pin this scrap';
          pinBtn.addEventListener('click', () => {
            state.pinScrapIdx = idx;
            state.paintTool = 'pin';
            if (!state.isEditMode) setMode(true);
            renderPaintDock();
            renderPiecesTab();
            showToast(`Click any board cell to pin ${s.id}`);
          });
          acts.appendChild(pinBtn);
        }

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'ed-btn ed-btn-sm';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => {
          state.editingScrapIdx = idx;
          loadShapeIntoDesigner(s.shape, { kind: s.kind, id: s.id });
          renderPiecesTab();
        });
        acts.appendChild(editBtn);

        const dupBtn = document.createElement('button');
        dupBtn.type = 'button';
        dupBtn.className = 'ed-btn ed-btn-icon';
        dupBtn.title = 'Duplicate scrap';
        dupBtn.innerHTML = DUP_ICON_SVG;
        dupBtn.addEventListener('click', () => {
          const copy = cloneData(s);
          copy.id = uniqueId(s.id, d.scraps.map((x) => x.id));
          d.scraps.splice(idx + 1, 0, copy);
          markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
        });
        acts.appendChild(dupBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ed-btn ed-btn-icon ed-btn-terra';
        delBtn.title = 'Remove scrap';
        delBtn.textContent = '×';
        delBtn.addEventListener('click', () => {
          d.scraps.splice(idx, 1);
          if (state.editingScrapIdx === idx) state.editingScrapIdx = null;
          else if (state.editingScrapIdx !== null && state.editingScrapIdx > idx) state.editingScrapIdx--;
          ensureValidPaintTool();
          markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
        });
        acts.appendChild(delBtn);

        row.appendChild(acts);
        scrapListEl.appendChild(row);
      });
    }
    pane.appendChild(listCard);

    // 4. Standard Mode Board Arrows quick summary list
    if (d.mode === 'standard') {
      const arrowsCard = document.createElement('section');
      arrowsCard.className = 'ed-card';
      arrowsCard.innerHTML = `
        <div class="ed-card-head">
          <h3 class="ed-card-title">Board Arrows</h3>
          <span class="ed-card-sub">${d.arrows.length} on board</span>
        </div>
        <div class="ed-piece-list" id="edBoardArrowsList"></div>
      `;
      const aList = arrowsCard.querySelector('#edBoardArrowsList');
      if (d.arrows.length === 0) {
        aList.innerHTML = '<div class="ed-empty-note">Select the Arrow tool below the board and click cells to place arrows.</div>';
      } else {
        d.arrows.forEach((a, idx) => {
          const aPol = a.polarity === 'light' ? 'light' : 'dark';
          const row = document.createElement('div');
          row.className = 'ed-piece-row';

          const thumb = document.createElement('div');
          thumb.className = 'ed-piece-thumb';
          thumb.innerHTML = arrowGlyphMarkup(a.color, a.turn, aPol);
          const g = thumb.querySelector('.arrow-glyph');
          if (g) g.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
          row.appendChild(thumb);

          const info = document.createElement('div');
          info.className = 'ed-piece-info';
          info.innerHTML = `
            <div class="ed-piece-title">
              <input type="text" class="ed-piece-id-input" style="width:54px;" value="${escapeHtml(a.id)}" aria-label="Arrow ID" />
              <span class="ed-chip">[${a.r},${a.c}]</span>
              <span class="ed-card-sub">${aPol === 'light' ? 'light · ' : ''}${a.dir} ${a.turn}</span>
            </div>
          `;
          info.querySelector('input').addEventListener('change', (e) => {
            a.id = e.target.value.trim() || nextLetterId(idx);
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          row.appendChild(info);

          const acts = document.createElement('div');
          acts.className = 'ed-piece-actions';

          const polBtn = document.createElement('button');
          polBtn.type = 'button';
          polBtn.className = 'ed-btn ed-btn-sm' + (aPol === 'light' ? ' active' : '');
          polBtn.title = 'Toggle Dark / Light polarity';
          polBtn.textContent = aPol === 'light' ? 'Light' : 'Dark';
          polBtn.addEventListener('click', () => {
            a.polarity = aPol === 'light' ? 'dark' : 'light';
            if (a.polarity === 'light') a.color = 'black';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(polBtn);

          const rotBtn = document.createElement('button');
          rotBtn.type = 'button';
          rotBtn.className = 'ed-btn ed-btn-icon';
          rotBtn.title = 'Rotate 90° CW';
          rotBtn.textContent = '↻';
          rotBtn.addEventListener('click', () => {
            a.dir = ARROW_DIRS[(ARROW_DIRS.indexOf(a.dir) + 1) % 4];
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(rotBtn);

          const turnBtn = document.createElement('button');
          turnBtn.type = 'button';
          turnBtn.className = 'ed-btn ed-btn-sm';
          turnBtn.textContent = a.turn;
          turnBtn.addEventListener('click', () => {
            a.turn = a.turn === 'CW' ? 'CCW' : 'CW';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(turnBtn);

          const colBtn = document.createElement('button');
          colBtn.type = 'button';
          colBtn.className = 'ed-btn ed-btn-icon';
          colBtn.disabled = aPol === 'light';
          colBtn.title = aPol === 'light' ? 'Light-movers are strictly monochrome' : 'Cycle ink color';
          colBtn.innerHTML = `<span class="ed-swatch-dot" style="background:${INK_HEX[a.color]};"></span>`;
          colBtn.addEventListener('click', () => {
            a.color = ARROW_COLORS[(ARROW_COLORS.indexOf(a.color) + 1) % ARROW_COLORS.length];
            if (a.color !== 'black') a.polarity = 'dark';
            markDraftChanged({ renderPieces: true, renderJson: true });
          });
          acts.appendChild(colBtn);

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'ed-btn ed-btn-icon ed-btn-terra';
          delBtn.textContent = '×';
          delBtn.addEventListener('click', () => {
            d.arrows.splice(idx, 1);
            markDraftChanged({ renderSetup: true, renderPieces: true, renderJson: true });
          });
          acts.appendChild(delBtn);

          row.appendChild(acts);
          aList.appendChild(row);
        });
      }
      pane.appendChild(arrowsCard);
    }
  }

  // ===================================================================
  // LIVE SOLVER AUDIT EXECUTION & RENDER: TAB 3 — AUDIT
  // ===================================================================
  function deriveStatusBadge(audit, evaluation) {
    if (audit.aborted) {
      return { text: 'BUDGET EXCEEDED', cls: 'warn', dot: 'warn' };
    }
    if (audit.rawSolutions === 0) {
      return { text: 'UNSOLVABLE', cls: 'fail', dot: 'fail' };
    }
    if (evaluation.status === 'WARN') {
      return { text: 'WARN', cls: 'warn', dot: 'warn' };
    }
    if (audit.rawSolutions > 1) {
      return { text: 'MULTI-SOL', cls: 'multi', dot: 'multi' };
    }
    return { text: 'PASS', cls: 'pass', dot: 'pass' };
  }

  function updateAuditTabDot() {
    ui.auditDot.className = 'ed-tab-dot';
    if (!state.auditResult) {
      ui.auditDot.hidden = true;
      return;
    }
    const badge = deriveStatusBadge(state.auditResult.audit, state.auditResult.evaluation);
    ui.auditDot.hidden = false;
    ui.auditDot.classList.add(badge.dot);
  }

  async function runLiveAudit({ focusTab = false } = {}) {
    if (focusTab) setActiveTab('audit');
    state.auditRunning = true;
    state.auditError = null;
    renderAuditTab();

    const cleanLevel = toCleanLevelJson(state.draft);
    try {
      const res = await solverRunner.run(cleanLevel, SOLVER_BUDGET);
      state.auditRunning = false;
      state.auditResult = {
        audit: res.audit,
        evaluation: res.evaluation,
        elapsedMs: res.elapsedMs,
      };
      state.auditStale = false;
      state.preview = { active: false, solIdx: 0, blinkIndex: 0 };
      renderAuditTab();
      renderPreviewBar();
    } catch (err) {
      state.auditRunning = false;
      state.auditError = err instanceof Error ? err.message : String(err);
      renderAuditTab();
    }
  }

  function renderAuditTab() {
    updateAuditTabDot();
    const d = state.draft;
    const pane = ui.panes.audit;
    pane.innerHTML = '';

    // Pre-flight structural hints
    const preHints = [];
    if (d.targets.length === 0) preHints.push('No target rings placed on the board.');
    if (d.mode === 'standard' && d.arrows.length === 0) preHints.push('No arrows placed on the board.');
    if (d.mode === 'switcheroo' && d.trayArrows.length === 0) preHints.push('No tray arrows defined for Switcheroo mode.');
    if (d.mode === 'switcheroo' && d.scraps.some((s) => !s.pinnedAt)) {
      preHints.push('One or more scraps are unpinned in Switcheroo mode.');
    }

    // Action Card
    const topCard = document.createElement('section');
    topCard.className = 'ed-card';
    topCard.innerHTML = `
      <div class="ed-audit-header">
        <button type="button" class="ed-btn ed-btn-primary" id="edBtnRunAudit" ${state.auditRunning ? 'disabled' : ''}>
          ${state.auditRunning ? 'Auditing…' : 'Audit Level'}
        </button>
        <div style="display:flex;align-items:center;gap:6px;">
          ${state.auditStale ? '<span class="ed-stale-pill">Stale — re-audit</span>' : ''}
          ${state.auditResult ? `<span class="ed-card-sub">${state.auditResult.elapsedMs}ms</span>` : '<span class="ed-card-sub">Budget: 250k / 5s</span>'}
        </div>
      </div>
      ${
        preHints.length > 0
          ? `<ul class="ed-warn-list">${preHints.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`
          : ''
      }
      ${state.auditError ? `<div class="ed-import-error">${escapeHtml(state.auditError)}</div>` : ''}
    `;
    topCard.querySelector('#edBtnRunAudit').addEventListener('click', () => runLiveAudit());
    pane.appendChild(topCard);

    if (!state.auditResult) {
      const hintCard = document.createElement('section');
      hintCard.className = 'ed-card';
      hintCard.innerHTML = `
        <div class="ed-empty-note">
          Click <strong>Audit Level</strong> to run the exhaustive solver, ablation checks, and Anti-Visual-Fit critic diagnostics via Web Worker.
        </div>
      `;
      pane.appendChild(hintCard);
      return;
    }

    const { audit, evaluation } = state.auditResult;
    const statusBadge = deriveStatusBadge(audit, evaluation);

    // Collect Critic Verdict Badges
    const criticFlags = [...(evaluation.criticFlags || [])];
    if (audit.rawSolutions > 1 && !criticFlags.includes('MULTI_SOL')) {
      criticFlags.push('MULTI_SOL');
    }

    // 1. Verdict & Metrics Card
    const resCard = document.createElement('section');
    resCard.className = 'ed-card';
    const ratioPct = audit.totalPlacements > 0 ? `${(audit.solutionRatio * 100).toFixed(2)}%` : '0.00%';
    const ticksText =
      audit.rawSolutions === 0
        ? '—'
        : audit.minTicks === audit.maxTicks
          ? `${audit.minTicks}`
          : `${audit.minTicks}–${audit.maxTicks}`;

    resCard.innerHTML = `
      <div class="ed-audit-header">
        <span class="ed-status-stamp ${statusBadge.cls}">${statusBadge.text}</span>
        ${
          statusBadge.text === 'WARN' && audit.rawSolutions > 1
            ? '<span class="ed-status-stamp multi">MULTI-SOL</span>'
            : ''
        }
      </div>

      ${
        criticFlags.length > 0
          ? `<div class="ed-badge-wrap">${criticFlags
              .map((flag) => {
                const info = CRITIC_FLAG_META[flag] || { label: flag, cls: 'critic' };
                return `<span class="ed-chip ${info.cls}">${escapeHtml(info.label)}</span>`;
              })
              .join('')}</div>`
          : ''
      }

      <div class="ed-metrics-grid">
        <div class="ed-metric-box ${audit.rawSolutions === 1 ? 'good' : audit.rawSolutions === 0 ? 'alert' : ''}">
          <span class="ed-metric-label">rawSols</span>
          <span class="ed-metric-val">${audit.rawSolutions}</span>
          <span class="ed-metric-sub">${audit.aborted ? 'aborted' : 'exact'}</span>
        </div>
        <div class="ed-metric-box ${audit.uniqueEffectiveSolutions === 1 ? 'good' : ''}">
          <span class="ed-metric-label">effectiveSols</span>
          <span class="ed-metric-val">${audit.uniqueEffectiveSolutions}</span>
          <span class="ed-metric-sub">${audit.intendedSolutions.length} intended · ${audit.cheeseSolutions.length} cheese</span>
        </div>
        <div class="ed-metric-box">
          <span class="ed-metric-label">solutionRatio</span>
          <span class="ed-metric-val">${ratioPct}</span>
          <span class="ed-metric-sub">|S| = ${audit.totalPlacements.toLocaleString()}</span>
        </div>
        <div class="ed-metric-box">
          <span class="ed-metric-label">ticks</span>
          <span class="ed-metric-val">${ticksText}</span>
          <span class="ed-metric-sub">${audit.evaluatedStates.toLocaleString()} evals</span>
        </div>
      </div>

      <div class="ed-card-head" style="padding-top:4px;">
        <h3 class="ed-card-title" style="font-size:13px;">Anti-Visual-Fit Diagnostics</h3>
      </div>

      <div class="ed-metrics-grid cols-3">
        <div class="ed-metric-box ${audit.visualFitRisk ? 'alert' : ''}">
          <span class="ed-metric-label">naiveCoverCount</span>
          <span class="ed-metric-val">${audit.naiveCoverCount === null ? 'N/A' : audit.naiveCoverCount}</span>
          <span class="ed-metric-sub">${audit.visualFitRisk ? 'risk <= 2' : 'monochrome'}</span>
        </div>
        <div class="ed-metric-box ${criticFlags.includes('ZERO_NEAR_MISS') ? 'alert' : ''}">
          <span class="ed-metric-label">nearMissCount</span>
          <span class="ed-metric-val">${audit.nearMissCount}</span>
          <span class="ed-metric-sub">T−1 settled</span>
        </div>
        <div class="ed-metric-box">
          <span class="ed-metric-label">couplingDepth</span>
          <span class="ed-metric-val">${audit.couplingDepth}</span>
          <span class="ed-metric-sub">events/sol</span>
        </div>
      </div>

      <div class="ed-field">
        <span class="ed-label">eventsHit (${audit.eventsHit.length})</span>
        <div class="ed-badge-wrap" id="edEventsHitWrap"></div>
      </div>
    `;

    const evWrap = resCard.querySelector('#edEventsHitWrap');
    const reqSet = new Set(d.requiredEvents);
    const hitSet = new Set(audit.eventsHit);
    const combined = [...new Set([...d.requiredEvents, ...audit.eventsHit])];
    if (combined.length === 0) {
      evWrap.innerHTML = '<span class="ed-card-sub">None</span>';
    } else {
      for (const ev of combined) {
        const chip = document.createElement('span');
        const isHit = hitSet.has(ev);
        const isReq = reqSet.has(ev);
        chip.className = 'ed-chip' + (isReq ? (isHit ? ' hit' : ' miss') : '');
        chip.textContent = (isReq ? (isHit ? '✓ ' : '✗ ') : '') + ev;
        evWrap.appendChild(chip);
      }
    }

    // Human-readable warnings list
    const warnItems = [...(evaluation.warnings || [])];
    if (criticFlags.includes('ZERO_NEAR_MISS')) {
      warnItems.push('ZERO NEAR-MISS: 0 placements settled with T−1 targets filled (check for false-positive tension).');
    }
    if (warnItems.length > 0) {
      const ul = document.createElement('ul');
      ul.className = 'ed-warn-list';
      for (const w of warnItems) {
        const li = document.createElement('li');
        li.textContent = w;
        ul.appendChild(li);
      }
      resCard.appendChild(ul);
    }

    pane.appendChild(resCard);

    // 2. Solution Preview & Inspector Card
    if (audit.effectiveSolutions && audit.effectiveSolutions.length > 0) {
      const sols = audit.effectiveSolutions;
      const solIdx = Math.max(0, Math.min(state.preview.solIdx, sols.length - 1));
      state.preview.solIdx = solIdx;
      const sol = sols[solIdx];
      const isIntended = d.requiredEvents.every((ev) => sol.events.includes(ev));
      const isMultiBlink = d.mode === 'standard' && d.blinks > 1 && (sol.blinkPlacements?.length || 0) > 1;

      const solCard = document.createElement('section');
      solCard.className = 'ed-card';
      solCard.innerHTML = `
        <div class="ed-card-head">
          <h3 class="ed-card-title">Solutions (${sols.length})</h3>
          <span class="ed-chip ${isIntended ? 'hit' : 'critic'}">${isIntended ? 'Intended' : 'Cheese'} · ${sol.ticks}t</span>
        </div>

        <div class="ed-sol-controls">
          <button type="button" class="ed-btn ed-btn-sage ed-btn-sm" id="edBtnShowSol">Show Solution</button>
          <button type="button" class="ed-btn ed-btn-sm" id="edBtnPlaySol">Play Solution</button>
          <button type="button" class="ed-btn ed-btn-sm" id="edBtnClearSol" ${state.preview.active ? '' : 'disabled'}>Clear Preview</button>
        </div>

        ${
          sols.length > 1
            ? `
          <div class="ed-sol-meta">
            <button type="button" class="ed-btn ed-btn-sm" id="edBtnPrevSol">‹ Prev</button>
            <span>Solution <strong>${solIdx + 1}</strong> / ${sols.length}</span>
            <button type="button" class="ed-btn ed-btn-sm" id="edBtnNextSol">Next ›</button>
          </div>`
            : ''
        }

        ${
          isMultiBlink
            ? `
          <div class="ed-pill-row" id="edBlinkPreviewToggle">
            <button type="button" class="ed-pill-btn ${state.preview.blinkIndex === 0 ? 'active' : ''}" data-blink="0">Preview Blink 1</button>
            <button type="button" class="ed-pill-btn ${state.preview.blinkIndex === 1 ? 'active' : ''}" data-blink="1">Preview Blink 2</button>
          </div>`
            : ''
        }

        <div class="ed-field">
          <span class="ed-label">Placement</span>
          <pre class="ed-code-box ed-selectable">${escapeHtml(sol.placementText || '')}</pre>
        </div>
        <div class="ed-field">
          <span class="ed-label">Tick Trace</span>
          <pre class="ed-code-box ed-selectable">${escapeHtml(sol.traceText || '')}</pre>
        </div>
      `;

      solCard.querySelector('#edBtnShowSol').addEventListener('click', () => {
        state.preview.active = true;
        refreshBoard({ keepPreview: true });
        renderAuditTab();
      });

      solCard.querySelector('#edBtnPlaySol').addEventListener('click', () => {
        state.preview.active = true;
        setMode(false, { preservePreview: true });
        renderAuditTab();
        showToast('Winning placement loaded — press Blink to watch!');
      });

      solCard.querySelector('#edBtnClearSol').addEventListener('click', () => {
        state.preview.active = false;
        refreshBoard();
        renderAuditTab();
      });

      const prevBtn = solCard.querySelector('#edBtnPrevSol');
      const nextBtn = solCard.querySelector('#edBtnNextSol');
      if (prevBtn) {
        prevBtn.addEventListener('click', () => {
          state.preview.solIdx = (state.preview.solIdx - 1 + sols.length) % sols.length;
          if (state.preview.active) refreshBoard({ keepPreview: true });
          renderAuditTab();
        });
      }
      if (nextBtn) {
        nextBtn.addEventListener('click', () => {
          state.preview.solIdx = (state.preview.solIdx + 1) % sols.length;
          if (state.preview.active) refreshBoard({ keepPreview: true });
          renderAuditTab();
        });
      }

      solCard.querySelectorAll('#edBlinkPreviewToggle button').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.preview.blinkIndex = Number(btn.dataset.blink);
          state.preview.active = true;
          refreshBoard({ keepPreview: true });
          renderAuditTab();
        });
      });

      pane.appendChild(solCard);
    }
  }

  // ===================================================================
  // RENDER: TAB 4 — JSON I/O
  // ===================================================================
  async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }

  function renderJsonTab() {
    if (!state.draft) return;
    const pane = ui.panes.json;
    const cleanJson = JSON.stringify(toCleanLevelJson(state.draft), null, 2);

    pane.innerHTML = `
      <section class="ed-card">
        <div class="ed-card-head">
          <h3 class="ed-card-title">Campaign-Ready JSON</h3>
          <span class="ed-card-sub">Clean export</span>
        </div>
        <div class="ed-sol-controls">
          <button type="button" class="ed-btn ed-btn-primary ed-btn-sm" id="edBtnCopyJson">Copy JSON</button>
          <button type="button" class="ed-btn ed-btn-sm" id="edBtnDownloadJson">Download .json</button>
          <button type="button" class="ed-btn ed-btn-sm" id="edBtnOpenImport">Import JSON</button>
        </div>
        <pre class="ed-json-pre ed-selectable" id="edJsonPre"></pre>
      </section>
    `;

    pane.querySelector('#edJsonPre').textContent = cleanJson;

    pane.querySelector('#edBtnCopyJson').addEventListener('click', async () => {
      try {
        await copyTextToClipboard(cleanJson);
        showToast('Copied clean JSON to clipboard');
      } catch (_) {
        showToast('Clipboard blocked — select JSON manually', 'err');
      }
    });

    pane.querySelector('#edBtnDownloadJson').addEventListener('click', () => {
      const slug = (state.draft.id || 'level').replace(/[^a-z0-9_-]+/gi, '-');
      const blob = new Blob([cleanJson + '\n'], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 500);
      showToast(`Downloaded ${slug}.json`);
    });

    pane.querySelector('#edBtnOpenImport').addEventListener('click', () => {
      ui.importTextarea.value = '';
      ui.importError.hidden = true;
      ui.importError.textContent = '';
      ui.importModal.hidden = false;
      setTimeout(() => ui.importTextarea.focus(), 30);
    });
  }

  // ===================================================================
  // WIRE GLOBAL EDITOR CONTROLS
  // ===================================================================
  ui.modeEditBtn.addEventListener('click', () => setMode(true));
  ui.modePlayBtn.addEventListener('click', () => setMode(false));

  for (const btn of ui.tabBtns) {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
  }

  ui.librarySelect.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val || val === 'custom:active') return;
    const [kind, rawIdx] = val.split(':');
    const idx = Number(rawIdx);
    if (kind === 'campaign' && campaignLevels[idx]) {
      const lvl = campaignLevels[idx];
      loadIntoEditor(lvl, { sourceType: 'campaign', sourceId: lvl.id, campaignIdx: idx });
    } else if (kind === 'candidate' && swarmCandidates[idx]) {
      const cand = swarmCandidates[idx];
      loadIntoEditor(cand, { sourceType: 'candidate', sourceId: cand.id });
    }
  });

  ui.btnNewLevel.addEventListener('click', () => {
    const blank = createBlankLevel();
    loadIntoEditor(blank, { sourceType: 'custom', sourceId: blank.id });
    setActiveTab('setup');
    showToast('Created blank 5×5 level');
  });

  ui.btnQuickAudit.addEventListener('click', () => {
    runLiveAudit({ focusTab: true });
  });

  // Import JSON Modal wiring
  function closeImportModal() {
    ui.importModal.hidden = true;
  }
  ui.btnCloseImport.addEventListener('click', closeImportModal);
  ui.btnCancelImport.addEventListener('click', closeImportModal);
  ui.importModal.addEventListener('click', (e) => {
    if (e.target === ui.importModal) closeImportModal();
  });

  ui.btnConfirmImport.addEventListener('click', () => {
    const rawText = ui.importTextarea.value.trim();
    if (!rawText) {
      ui.importError.hidden = false;
      ui.importError.textContent = 'Paste a level JSON object first.';
      return;
    }
    const res = validateImportedJson(rawText);
    if (!res.ok) {
      ui.importError.hidden = false;
      ui.importError.textContent = res.error;
      return;
    }
    closeImportModal();
    loadIntoEditor(res.level, { sourceType: 'custom', sourceId: res.level.id || 'imported' });
    showToast(`Imported "${state.draft.title}"`);
  });

  // ===================================================================
  // INITIAL URL ROUTING (?candidate=<id> | ?level=<id> | default)
  // ===================================================================
  const params = new URLSearchParams(window.location.search);
  const candidateParam = params.get('candidate');

  if (candidateParam) {
    const foundCand = swarmCandidates.find((c) => c.id === candidateParam);
    if (foundCand) {
      loadIntoEditor(foundCand, { sourceType: 'candidate', sourceId: foundCand.id });
    } else {
      const fallback = campaignLevels[initialCampaignIdx] || campaignLevels[0] || createBlankLevel();
      loadIntoEditor(fallback, {
        sourceType: campaignLevels.length ? 'campaign' : 'custom',
        sourceId: fallback.id,
        campaignIdx: initialCampaignIdx,
      });
      showToast(`Candidate "${candidateParam}" not found — loaded ${fallback.title}`, 'err');
    }
  } else {
    const initial = campaignLevels[initialCampaignIdx] || campaignLevels[0] || createBlankLevel();
    loadIntoEditor(initial, {
      sourceType: campaignLevels.length ? 'campaign' : 'custom',
      sourceId: initial.id,
      campaignIdx: initialCampaignIdx,
    });
  }
}

// =====================================================================
// DOM SCAFFOLDING (CREATED DYNAMICALLY ONLY IN ?editor=1)
// =====================================================================
function mountEditorDOM(appApi) {
  const { boardInner, trayBand } = appApi.dom;
  const appMain = document.querySelector('main.app');
  const utilityRail = document.querySelector('.utility-rail');
  const topActions = document.querySelector('.top-actions');
  const traySection = trayBand.closest('.tray-section');

  // 1. Utility Rail Dev Controls: Edit | Play + Player View link
  const railControls = document.createElement('div');
  railControls.className = 'ed-rail-controls';
  railControls.innerHTML = `
    <div class="ed-mode-switch" role="group" aria-label="Editor or playtest mode">
      <button type="button" class="ed-mode-btn active" data-mode="edit" id="edModeEdit">Edit</button>
      <button type="button" class="ed-mode-btn" data-mode="play" id="edModePlay">Play</button>
    </div>
    <a class="ed-player-link" id="edPlayerLink" href="./" target="_blank" rel="noopener" title="Open clean Player View">Player ↗</a>
  `;
  utilityRail.insertBefore(railControls, topActions);

  // 2. Coordinate Grid Overlay inside #boardInner
  const gridOverlay = svgEl('svg', { class: 'board-layer ed-grid-overlay', id: 'edGridOverlay' });
  boardInner.appendChild(gridOverlay);

  // 3. Solution Preview Bar (between boardStage and traySection)
  const previewBar = document.createElement('div');
  previewBar.className = 'ed-preview-bar';
  previewBar.id = 'edPreviewBar';
  previewBar.hidden = true;
  appMain.insertBefore(previewBar, traySection);

  // 4. Paint Toolbar Dock (shown in Edit Mode)
  const paintDock = document.createElement('section');
  paintDock.className = 'ed-paint-dock';
  paintDock.id = 'edPaintDock';
  paintDock.innerHTML = `
    <div class="ed-paint-top">
      <div class="ed-tool-group" id="edToolGroup"></div>
      <span class="ed-coord-badge" id="edCoordBadge">5×5</span>
    </div>
    <div class="ed-paint-sub" id="edPaintSub"></div>
  `;
  appMain.insertBefore(paintDock, traySection);

  // 5. Right / Stacked Inspector Sidebar
  const sidebar = document.createElement('aside');
  sidebar.className = 'ed-sidebar';
  sidebar.id = 'edSidebar';
  sidebar.setAttribute('aria-label', 'Level Editor Inspector');
  sidebar.innerHTML = `
    <div class="ed-sidebar-head">
      <div class="ed-library-row">
        <select class="ed-select" id="edLibrarySelect" aria-label="Load campaign or swarm level"></select>
        <button type="button" class="ed-btn" id="edBtnNew" title="Create blank level">+ New</button>
        <button type="button" class="ed-btn ed-btn-primary" id="edBtnQuickAudit" title="Run live solver audit">Audit</button>
      </div>
      <div id="edNotesSlot" hidden></div>
      <nav class="ed-tabs" role="tablist">
        <button type="button" class="ed-tab active" data-tab="setup" role="tab">Setup</button>
        <button type="button" class="ed-tab" data-tab="pieces" role="tab">Pieces</button>
        <button type="button" class="ed-tab" data-tab="audit" role="tab">
          <span>Audit</span>
          <span class="ed-tab-dot" id="edAuditDot" hidden></span>
        </button>
        <button type="button" class="ed-tab" data-tab="json" role="tab">JSON</button>
      </nav>
    </div>
    <div class="ed-sidebar-body">
      <div class="ed-pane" id="edPaneSetup"></div>
      <div class="ed-pane" id="edPanePieces" hidden></div>
      <div class="ed-pane" id="edPaneAudit" hidden></div>
      <div class="ed-pane" id="edPaneJson" hidden></div>
    </div>
  `;
  appMain.insertAdjacentElement('afterend', sidebar);

  // 6. Import JSON Modal
  const importModal = document.createElement('div');
  importModal.className = 'modal-backdrop';
  importModal.id = 'edImportModal';
  importModal.hidden = true;
  importModal.innerHTML = `
    <div class="modal-sheet">
      <div class="modal-header">
        <h2>Import Level JSON</h2>
        <button type="button" class="modal-close" id="edBtnCloseImport" aria-label="Close import">✕</button>
      </div>
      <textarea class="ed-import-textarea" id="edImportTextarea" placeholder='Paste a BLINK— level JSON object here...' spellcheck="false"></textarea>
      <div class="ed-import-error" id="edImportError" hidden></div>
      <div class="ed-modal-actions">
        <button type="button" class="ed-btn" id="edBtnCancelImport">Cancel</button>
        <button type="button" class="ed-btn ed-btn-primary" id="edBtnConfirmImport">Load Level JSON</button>
      </div>
    </div>
  `;
  document.body.appendChild(importModal);

  // 7. Archival Toast
  const toast = document.createElement('div');
  toast.className = 'ed-toast';
  toast.id = 'edToast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  document.body.appendChild(toast);

  return {
    modeEditBtn: railControls.querySelector('#edModeEdit'),
    modePlayBtn: railControls.querySelector('#edModePlay'),
    playerLink: railControls.querySelector('#edPlayerLink'),
    gridOverlay,
    previewBar,
    paintDock,
    toolGroup: paintDock.querySelector('#edToolGroup'),
    coordBadge: paintDock.querySelector('#edCoordBadge'),
    paintSub: paintDock.querySelector('#edPaintSub'),
    sidebar,
    librarySelect: sidebar.querySelector('#edLibrarySelect'),
    btnNewLevel: sidebar.querySelector('#edBtnNew'),
    btnQuickAudit: sidebar.querySelector('#edBtnQuickAudit'),
    notesSlot: sidebar.querySelector('#edNotesSlot'),
    tabBtns: [...sidebar.querySelectorAll('.ed-tab')],
    auditDot: sidebar.querySelector('#edAuditDot'),
    panes: {
      setup: sidebar.querySelector('#edPaneSetup'),
      pieces: sidebar.querySelector('#edPanePieces'),
      audit: sidebar.querySelector('#edPaneAudit'),
      json: sidebar.querySelector('#edPaneJson'),
    },
    importModal,
    importTextarea: importModal.querySelector('#edImportTextarea'),
    importError: importModal.querySelector('#edImportError'),
    btnCloseImport: importModal.querySelector('#edBtnCloseImport'),
    btnCancelImport: importModal.querySelector('#edBtnCancelImport'),
    btnConfirmImport: importModal.querySelector('#edBtnConfirmImport'),
    toast,
  };
}
