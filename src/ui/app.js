/**
 * BLINK— Mobile-First Web UI Controller
 * Imports src/engine.js as the single source of truth for all simulation & visibility rules.
 */

import {
  computeVisibilityGrid,
  isArrowHidden,
  isOpaquePocket,
  isValidArrowPlacement,
  isValidScrapPlacement,
  simulateBlink,
} from '../engine.js?v=12';
import {
  DIR_DEG,
  INK_HEX,
  arrowGlyphMarkup,
  createScrapSVG,
  humanScrapLabel,
  scrapBounds,
  shapeToSvgPath,
  svgEl,
} from './render.js?v=12';
import { SoundEngine } from './sound.js?v=12';

const STORAGE_KEY = 'blink_solved_ids_v1';
const HIGHEST_KEY = 'blink_highest_reached_v1';
const TOUCH_DRAG_OFFSET_Y = 48;
const DRAG_MOVE_THRESHOLD_PX = 6;

const SPEED_MODES = [
  { label: '1×', ms: 230 },
  { label: '2×', ms: 115 },
  { label: '0.5×', ms: 460 },
];

const CHAPTER_NAMES = {
  1: 'Shadows',
  2: 'Switcheroo',
  3: 'Hook & Turn',
  4: 'Optics',
  5: 'Double Blink',
  6: 'Crucible',
};

/**
 * Progressive Field Guide entries (unlocked dynamically by chapter or level ID,
 * verified verbatim against src/engine.js).
 * Locked entries render only their redacted placeholder without naming the mechanic.
 */
const FIELD_GUIDE_ENTRIES = [
  {
    unlockChapter: 1,
    sealedLabel: 'Chapter I — Sealed',
    title: 'Shadows',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="3" y="7" width="18" height="14" rx="1.5" fill="#FCF8F0" stroke="#4E463D" stroke-width="1.6" />
        <rect x="13" y="14" width="18" height="14" rx="1.5" fill="#FCF8F0" stroke="#4E463D" stroke-width="1.6" stroke-dasharray="3 2" />
      </svg>
    `,
    bullets: [
      '<strong>Wake &amp; Freeze:</strong> Covered ink wakes and moves 1 cell per tick; uncovered ink freezes solid.',
      '<strong>Full Tray &amp; Overlap:</strong> All tray pieces must be placed before Blink. Overlap scraps freely to shorten shadow edges or tuck spares.',
      '<strong>Targets &amp; Cutouts:</strong> Target rings accept any arrow heading. Peephole cutouts leave the center cell visible and frozen.',
      '<strong>Walls &amp; Edges:</strong> Solid black squares are impassable walls. Walking off the outer board edge fails immediately (no border bounces).',
    ],
  },
  {
    unlockLevelId: 'ch1-04-clash-cross',
    sealedLabel: 'Chapter I (Entry 2) — Sealed',
    title: 'Collisions',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
        <path d="M 6 18 L 15 18" stroke="#24211E" stroke-width="2.4" stroke-linecap="round" />
        <path d="M 30 18 L 21 18" stroke="#24211E" stroke-width="2.4" stroke-linecap="round" />
        <path d="M 15 15 L 21 21 M 21 15 L 15 21" stroke="#B85A3A" stroke-width="2.4" stroke-linecap="round" />
      </svg>
    `,
    bullets: [
      '<strong>Walls &amp; Frozen Statues:</strong> Moving into a wall or a frozen arrow blocks the step and rotates the arrow 90° toward its carved turn.',
      '<strong>Contested Cell:</strong> If 2+ awake arrows target the exact same open cell on the same tick, all of them clash in place and rotate 90° toward their carved turns (regardless of color).',
      '<strong>Head-On Swap:</strong> If 2 awake arrows try to exchange cells on the same tick, both clash in place and rotate 90° toward their carved turns (regardless of color).',
      '<strong>Following / Vacating:</strong> Moving into a cell that another arrow successfully vacates on the same tick is legal (regardless of color). If the leading arrow turns instead of moving, the trailing arrow is chain-blocked and also turns.',
      '<strong>Infinite Loops:</strong> If arrows enter a repeating cycle, the Blink stops automatically (“The ink loops — rewind and rearrange.”).',
    ],
  },
  {
    unlockChapter: 2,
    sealedLabel: 'Chapter II — Sealed',
    title: 'Switcheroo',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="5" y="7" width="26" height="22" rx="1.5" fill="#FCF8F0" stroke="#4E463D" stroke-width="1.6" />
        <circle cx="9.5" cy="11.5" r="2.6" fill="#C99B44" stroke="#7A5820" stroke-width="1" />
        <circle cx="26.5" cy="24.5" r="2.6" fill="#C99B44" stroke="#7A5820" stroke-width="1" />
      </svg>
    `,
    bullets: [
      '<strong>Pinned Scraps:</strong> Brass-tacked scraps are fixed in place.',
      '<strong>Place Arrows:</strong> Drag every tray arrow onto any non-wall, non-target cell (covered or lit). Headings are fixed.',
    ],
  },
  {
    unlockChapter: 3,
    sealedLabel: 'Chapter III — Sealed',
    title: 'Hook & Turn',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
        <path d="M 6 10 L 30 18 L 6 26 L 10 18 Z" fill="#24211E" />
        <path d="M 12 16 L 17 16 L 17 20" stroke="#FCF8F0" stroke-width="1.8" fill="none" />
      </svg>
    `,
    bullets: [
      '<strong>Carved 90° Turn:</strong> Each dart rotates 90° in the direction of its carved inner arrow (CW or CCW).',
      '<strong>Parallel Clashes:</strong> When a CW dart and a CCW dart clash head-on, both turn into the same heading.',
    ],
  },
  {
    unlockChapter: 4,
    sealedLabel: 'Chapter IV — Sealed',
    title: 'Optics',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="4" y="8" width="17" height="17" rx="1.5" fill="rgba(209,59,46,0.45)" stroke="#9E2F24" stroke-width="1.5" />
        <rect x="15" y="11" width="17" height="17" rx="1.5" fill="rgba(29,99,168,0.45)" stroke="#234E7A" stroke-width="1.5" />
        <rect x="15" y="11" width="6" height="14" fill="rgba(43,30,56,0.68)" />
      </svg>
    `,
    bullets: [
      '<strong>Color Filtering:</strong> Red gel hides Red ink (Blue &amp; Charcoal stay frozen). Blue gel hides Blue ink (Red &amp; Charcoal stay frozen).',
      '<strong>Opaque Pocket:</strong> Overlapping Red + Blue gels creates an opaque dark zone that hides all colors, including Charcoal.',
    ],
  },
  {
    unlockChapter: 5,
    sealedLabel: 'Chapter V — Sealed',
    title: 'Double Blink',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
        <circle cx="12" cy="18" r="7" stroke="#24211E" stroke-width="1.8" />
        <circle cx="24" cy="18" r="7" stroke="#24211E" stroke-width="1.8" stroke-dasharray="3 2" />
        <text x="12" y="21" text-anchor="middle" font-size="9" font-weight="700" fill="#24211E">1</text>
        <text x="24" y="21" text-anchor="middle" font-size="9" font-weight="700" fill="#24211E">2</text>
      </svg>
    `,
    bullets: [
      '<strong>Two Blinks:</strong> After Blink 1 settles, arrows keep their new positions and headings. Rearrange scraps for Blink 2.',
      '<strong>Win Condition:</strong> All target rings must be occupied by frozen arrows after the final Blink settles.',
    ],
  },
];

const sound = new SoundEngine();

const dom = {
  appRoot: document.querySelector('.app'),
  btnPrev: document.getElementById('btnPrev'),
  btnNext: document.getElementById('btnNext'),
  btnLevelDrawer: document.getElementById('btnLevelDrawer'),
  levelNumText: document.getElementById('levelNumText'),
  levelNameText: document.getElementById('levelNameText'),
  btnSpeed: document.getElementById('btnSpeed'),
  btnSound: document.getElementById('btnSound'),
  iconSoundOn: document.getElementById('iconSoundOn'),
  iconSoundOff: document.getElementById('iconSoundOff'),
  btnRules: document.getElementById('btnRules'),
  boardFrame: document.getElementById('boardFrame'),
  boardInner: document.getElementById('boardInner'),
  svgBase: document.getElementById('svgBase'),
  svgTrails: document.getElementById('svgTrails'),
  svgOverlap: document.getElementById('svgOverlap'),
  layerScraps: document.getElementById('layerScraps'),
  svgScrapGrid: document.getElementById('svgScrapGrid'),
  svgGhostOverlay: document.getElementById('svgGhostOverlay'),
  layerArrows: document.getElementById('layerArrows'),
  svgFootprint: document.getElementById('svgFootprint'),
  svgFx: document.getElementById('svgFx'),
  tickScrubber: document.getElementById('tickScrubber'),
  btnScrubPrev: document.getElementById('btnScrubPrev'),
  btnScrubNext: document.getElementById('btnScrubNext'),
  scrubTrack: document.getElementById('scrubTrack'),
  scrubReadout: document.getElementById('scrubReadout'),
  trayBand: document.getElementById('trayBand'),
  trayTopBar: document.getElementById('trayTopBar'),
  blinkTabs: document.getElementById('blinkTabs'),
  btnTabB1: document.getElementById('btnTabB1'),
  btnTabB2: document.getElementById('btnTabB2'),
  placedPills: document.getElementById('placedPills'),
  btnUndo: document.getElementById('btnUndo'),
  trayNotice: document.getElementById('trayNotice'),
  scrapTray: document.getElementById('scrapTray'),
  solvedStrip: document.getElementById('solvedStrip'),
  solvedEyebrow: document.getElementById('solvedEyebrow'),
  solvedTitle: document.getElementById('solvedTitle'),
  btnSolvedRewind: document.getElementById('btnSolvedRewind'),
  btnSolvedChapters: document.getElementById('btnSolvedChapters'),
  btnSolvedNext: document.getElementById('btnSolvedNext'),
  actionBar: document.getElementById('actionBar'),
  dragGhost: document.getElementById('dragGhost'),
  btnReset: document.getElementById('btnReset'),
  btnBlink: document.getElementById('btnBlink'),
  btnClear: document.getElementById('btnClear'),
  levelModal: document.getElementById('levelModal'),
  chapterList: document.getElementById('chapterList'),
  btnCloseLevels: document.getElementById('btnCloseLevels'),
  btnResetProgress: document.getElementById('btnResetProgress'),
  resetConfirmRow: document.getElementById('resetConfirmRow'),
  btnConfirmResetProgress: document.getElementById('btnConfirmResetProgress'),
  btnCancelResetProgress: document.getElementById('btnCancelResetProgress'),
  rulesModal: document.getElementById('rulesModal'),
  rulesGrid: document.getElementById('rulesGrid'),
  btnCloseRules: document.getElementById('btnCloseRules'),
};

let LEVELS = [];
let levelIdx = 0;
let speedIdx = 0; // 0 = 1x, 1 = 2x, 2 = 0.5x
const IS_EDITOR_QUERY = new URLSearchParams(window.location.search).get('editor') === '1';
let overrideLevel = null;
let overrideHeaderNum = null;
let editorMode = false;
let editorHooks = null;
// phase: 'SETUP' | 'RUNNING' | 'AFTER' | 'SOLVED'
let phase = 'SETUP';
let currentBlink = 1;
let blinkStartArrows = null;
let pendingBlinkTransition = false;
let simTimer = null;
let activePlayback = null;
let zCounter = 10;
let trayFeedback = null; // { text, tone: 'err' | 'info' } | null

// Post-Blink lightweight tick scrubber timeline (zero SVG rebuild per scrub dot)
let timeline = null; // { snapshots, trailEls, markerEls, dotEls, maxTick, currentTick }
let scrubDragState = null; // { pointerId, trackRect }

// Double-Blink persistent B1 / B2 layout memory
let savedBlinkLayouts = [null, null]; // Array<Array<[r,c]|null>|null>
let lastRunB1Placements = null;
let blink1EndArrows = null;

// Drag rAF coalescing + reusable footprint group
let dragRafId = 0;
let pendingMoveX = 0;
let pendingMoveY = 0;
let activeFootprint = null; // { kind: 'scrap'|'arrow', idx, g, path, rect, circle, line }

let scraps = [];
let arrows = [];
let arrowEls = new Map();
let dragState = null;
let undoStack = [];

let solvedIds = new Set();
try {
  const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  if (Array.isArray(raw)) raw.forEach((id) => solvedIds.add(id));
} catch (_) {}

let highestReachedIdx = 0;
try {
  const savedHigh = Number(localStorage.getItem(HIGHEST_KEY));
  if (Number.isInteger(savedHigh) && savedHigh >= 0) highestReachedIdx = savedHigh;
} catch (_) {}

function saveSolved() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...solvedIds]));
  } catch (_) {}
}

function saveHighestReached() {
  try {
    localStorage.setItem(HIGHEST_KEY, String(highestReachedIdx));
  } catch (_) {}
}

function getUnlockedLevelNumber() {
  let maxSolvedIdx = -1;
  LEVELS.forEach((lvl, idx) => {
    if (solvedIds.has(lvl.id) && idx > maxSolvedIdx) maxSolvedIdx = idx;
  });
  const unlockedIdx = Math.max(highestReachedIdx, levelIdx, maxSolvedIdx + 1);
  return Math.min(LEVELS.length || 45, unlockedIdx + 1);
}

function getLevel() {
  return overrideLevel || LEVELS[levelIdx];
}

function getTickMs() {
  return SPEED_MODES[speedIdx].ms;
}

/** Route brief feedback strictly into the bottom tray zone (never beneath the title). */
function setTrayFeedback(text, tone = 'err') {
  trayFeedback = text ? { text, tone } : null;
  renderTrayNotice();
}

function clearTrayFeedback() {
  if (!trayFeedback) return;
  trayFeedback = null;
  renderTrayNotice();
}

function renderTrayNotice() {
  const lvl = getLevel();
  const hasUnplaced =
    lvl &&
    (lvl.mode === 'switcheroo'
      ? arrows.some((a) => !a.placed)
      : scraps.some((s) => !s.placed));

  if (!trayFeedback) {
    dom.trayNotice.hidden = true;
    dom.trayNotice.textContent = '';
    if (!hasUnplaced) renderTray();
    return;
  }

  if (!hasUnplaced) {
    // Replace the empty-tray whisper directly inside #scrapTray
    dom.trayNotice.hidden = true;
    dom.scrapTray.innerHTML = '';
    const msg = document.createElement('span');
    msg.className = 'tray-notice' + (trayFeedback.tone === 'info' ? ' info' : '');
    msg.textContent = trayFeedback.text;
    dom.scrapTray.appendChild(msg);
  } else {
    // Unplaced items remain (e.g., Switcheroo invalid drop): show single quiet line in tray band
    dom.trayNotice.hidden = false;
    dom.trayNotice.className = 'tray-notice' + (trayFeedback.tone === 'info' ? ' info' : '');
    dom.trayNotice.textContent = trayFeedback.text;
  }
}

function getCurrentScrapPlacements(previewDrag = null) {
  return scraps.map((s) => {
    if (previewDrag && previewDrag.kind === 'scrap' && previewDrag.idx === s.idx) {
      if (previewDrag.valid && previewDrag.snapR !== null && previewDrag.snapC !== null) {
        return [previewDrag.snapR, previewDrag.snapC];
      }
      return null;
    }
    return s.placed ? [s.r, s.c] : null;
  });
}

function getCurrentOpticsGrid(previewDrag = null) {
  const lvl = getLevel();
  const placements = getCurrentScrapPlacements(previewDrag);
  return computeVisibilityGrid(lvl.rows, lvl.cols, lvl.scraps || [], placements).grid;
}

function allTrayItemsPlaced() {
  const lvl = getLevel();
  if (lvl.mode === 'switcheroo') {
    return arrows.every((a) => a.placed);
  }
  return scraps.every((s) => s.placed);
}

// =====================================================================
// SINGLE-STEP PLACEMENT UNDO
// =====================================================================
function capturePlacementSnapshot() {
  const lvl = getLevel();
  if (lvl.mode === 'switcheroo') {
    return {
      mode: 'switcheroo',
      items: arrows.map((a) => ({ idx: a.idx, placed: a.placed, r: a.r, c: a.c })),
    };
  }
  return {
    mode: 'standard',
    items: scraps.map((s) => ({ idx: s.idx, placed: s.placed, r: s.r, c: s.c, z: s.z })),
  };
}

function snapshotsEqual(a, b) {
  if (!a || !b || a.mode !== b.mode || a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    const x = a.items[i];
    const y = b.items[i];
    if (x.placed !== y.placed || x.r !== y.r || x.c !== y.c) return false;
  }
  return true;
}

function pushUndoSnapshot(snapshot) {
  undoStack.push(snapshot);
  if (undoStack.length > 40) undoStack.shift();
}

function performUndo() {
  if (phase === 'RUNNING' || undoStack.length === 0) return;
  clearTrayFeedback();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();

  const snap = undoStack.pop();
  if (snap.mode === 'switcheroo') {
    for (const item of snap.items) {
      const a = arrows[item.idx];
      if (!a) continue;
      a.placed = item.placed;
      a.r = item.r;
      a.c = item.c;
    }
    buildArrowsDOM();
    renderTray();
    updateActionBar();
  } else {
    for (const item of snap.items) {
      const s = scraps[item.idx];
      if (!s || s.pinned) continue;
      s.placed = item.placed;
      s.r = item.r;
      s.c = item.c;
      s.z = item.z;
    }
    renderPlacedScraps();
    renderTray();
    updateActionBar();
  }
  sound.playReturn();
}

// =====================================================================
// RENDERING
// =====================================================================
function renderHeader() {
  const lvl = getLevel();
  if (overrideLevel) {
    dom.levelNumText.textContent = overrideHeaderNum || (editorMode ? 'EDIT' : 'PLAY');
    dom.levelNameText.textContent = lvl.title || 'Untitled';
    const campIdx = LEVELS.findIndex((l) => l.id === lvl.id);
    dom.btnPrev.disabled = campIdx <= 0;
    dom.btnNext.disabled = campIdx === -1 || campIdx >= LEVELS.length - 1;
    return;
  }
  dom.levelNumText.textContent = `${levelIdx + 1} / ${LEVELS.length}`;
  dom.levelNameText.textContent = lvl.title;
  dom.btnPrev.disabled = levelIdx === 0;
  dom.btnNext.disabled = levelIdx === LEVELS.length - 1;

  const url = new URL(window.location.href);
  url.searchParams.set('level', lvl.id);
  window.history.replaceState({}, '', url);
}

function renderBaseGrid() {
  const lvl = getLevel();
  const { rows, cols } = lvl;
  dom.boardFrame.style.setProperty('--board-cols', String(cols));
  dom.boardFrame.style.setProperty('--board-rows', String(rows));
  dom.boardFrame.style.aspectRatio = `${cols} / ${rows}`;
  dom.svgBase.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgTrails.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgOverlap.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgScrapGrid.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgGhostOverlay.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgFootprint.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgFx.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgBase.innerHTML = '';

  // Clean drafting grid hairlines
  for (let r = 1; r < rows; r++) {
    svgEl('line', { x1: 0, y1: r, x2: cols, y2: r, stroke: '#C4B8A5', 'stroke-width': 0.024 }, dom.svgBase);
  }
  for (let c = 1; c < cols; c++) {
    svgEl('line', { x1: c, y1: 0, x2: c, y2: rows, stroke: '#C4B8A5', 'stroke-width': 0.024 }, dom.svgBase);
  }

  // Uncovered walls: sharp drafting corner radius (~3.5px)
  for (const [wr, wc] of lvl.walls || []) {
    svgEl(
      'rect',
      {
        x: wc + 0.06,
        y: wr + 0.06,
        width: 0.88,
        height: 0.88,
        rx: 0.05,
        fill: '#201D1A',
      },
      dom.svgBase
    );
  }

  // Crisp target rings
  for (const [tr, tc] of lvl.targets || []) {
    svgEl(
      'circle',
      {
        cx: tc + 0.5,
        cy: tr + 0.5,
        r: 0.34,
        fill: 'none',
        stroke: '#24211E',
        'stroke-width': 0.052,
        opacity: 0.62,
      },
      dom.svgBase
    );
    svgEl(
      'circle',
      {
        cx: tc + 0.5,
        cy: tr + 0.5,
        r: 0.24,
        fill: 'none',
        stroke: '#24211E',
        'stroke-width': 0.024,
        'stroke-dasharray': '0.08 0.07',
        opacity: 0.48,
      },
      dom.svgBase
    );
  }
}

/**
 * Render subtle, lighter-weight grid lines ABOVE scrap fills (strictly thinner & lighter
 * than card perimeter outlines so card shape reads first, grid cells second).
 */
function renderScrapGrid(grid) {
  const lvl = getLevel();
  dom.svgScrapGrid.innerHTML = '';
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';
  if (vellum) return;

  const { rows, cols } = lvl;
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r - 1][c].scrapCount > 0 && grid[r][c].scrapCount > 0) {
        const isDark = isOpaquePocket(grid[r - 1][c]) && isOpaquePocket(grid[r][c]);
        svgEl(
          'line',
          {
            x1: c,
            y1: r,
            x2: c + 1,
            y2: r,
            stroke: isDark ? 'rgba(252, 248, 240, 0.2)' : 'rgba(36, 33, 30, 0.12)',
            'stroke-width': 0.016,
          },
          dom.svgScrapGrid
        );
      }
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (grid[r][c - 1].scrapCount > 0 && grid[r][c].scrapCount > 0) {
        const isDark = isOpaquePocket(grid[r][c - 1]) && isOpaquePocket(grid[r][c]);
        svgEl(
          'line',
          {
            x1: c,
            y1: r,
            x2: c,
            y2: r + 1,
            stroke: isDark ? 'rgba(252, 248, 240, 0.2)' : 'rgba(36, 33, 30, 0.12)',
            'stroke-width': 0.016,
          },
          dom.svgScrapGrid
        );
      }
    }
  }

  for (let r = 1; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      const coveredAllAround =
        grid[r - 1][c - 1].scrapCount > 0 &&
        grid[r - 1][c].scrapCount > 0 &&
        grid[r][c - 1].scrapCount > 0 &&
        grid[r][c].scrapCount > 0;
      if (!coveredAllAround) continue;
      svgEl('circle', { cx: c, cy: r, r: 0.022, fill: 'rgba(36, 33, 30, 0.18)' }, dom.svgScrapGrid);
    }
  }
}

/**
 * Render ghosted overlays ABOVE scraps for covered walls ("black blocks") & covered targets (◎).
 */
function renderGhostOverlay(grid) {
  const lvl = getLevel();
  dom.svgGhostOverlay.innerHTML = '';
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';
  if (vellum) return;

  // 1. Covered Walls (sharp 0.05 corners matching uncovered walls)
  const coveredWalls = (lvl.walls || []).filter(([wr, wc]) => grid[wr]?.[wc]?.scrapCount > 0);
  if (coveredWalls.length > 0) {
    const defs = svgEl('defs', {}, dom.svgGhostOverlay);
    const pat = svgEl(
      'pattern',
      {
        id: 'ghostWallHatch',
        width: '0.2',
        height: '0.2',
        patternUnits: 'userSpaceOnUse',
        patternTransform: 'rotate(45)',
      },
      defs
    );
    svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 0.2, stroke: 'rgba(252, 248, 240, 0.26)', 'stroke-width': 0.045 }, pat);

    for (const [wr, wc] of coveredWalls) {
      const cell = grid[wr][wc];
      const isPlum = isOpaquePocket(cell);
      svgEl(
        'rect',
        {
          x: wc + 0.06,
          y: wr + 0.06,
          width: 0.88,
          height: 0.88,
          rx: 0.05,
          fill: isPlum ? 'rgba(24, 20, 18, 0.44)' : 'rgba(36, 33, 30, 0.36)',
          stroke: isPlum ? 'rgba(252, 248, 240, 0.5)' : 'rgba(36, 33, 30, 0.52)',
          'stroke-width': 0.036,
        },
        dom.svgGhostOverlay
      );
      svgEl(
        'rect',
        {
          x: wc + 0.14,
          y: wr + 0.14,
          width: 0.72,
          height: 0.72,
          rx: 0.03,
          fill: 'url(#ghostWallHatch)',
          stroke: isPlum ? 'rgba(252, 248, 240, 0.28)' : 'rgba(36, 33, 30, 0.26)',
          'stroke-width': 0.022,
        },
        dom.svgGhostOverlay
      );
    }
  }

  // 2. Covered Targets
  for (const [tr, tc] of lvl.targets || []) {
    const cell = grid[tr]?.[tc];
    if (!cell) continue;
    const isPlum = isOpaquePocket(cell);
    if (!cell.hasOpaque && !isPlum) continue;

    const stroke = isPlum ? '#FCF8F0' : '#24211E';
    const outerOpacity = isPlum ? 0.5 : 0.36;
    const innerOpacity = isPlum ? 0.38 : 0.28;

    svgEl(
      'circle',
      {
        cx: tc + 0.5,
        cy: tr + 0.5,
        r: 0.34,
        fill: 'none',
        stroke,
        'stroke-width': 0.048,
        'stroke-dasharray': '0.12 0.08',
        opacity: outerOpacity,
      },
      dom.svgGhostOverlay
    );
    svgEl(
      'circle',
      {
        cx: tc + 0.5,
        cy: tr + 0.5,
        r: 0.24,
        fill: 'none',
        stroke,
        'stroke-width': 0.024,
        opacity: innerOpacity,
      },
      dom.svgGhostOverlay
    );
  }
}

function renderOverlapLayer(grid) {
  const lvl = getLevel();
  dom.svgOverlap.innerHTML = '';
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

  for (let r = 0; r < lvl.rows; r++) {
    for (let c = 0; c < lvl.cols; c++) {
      if (isOpaquePocket(grid[r][c])) {
        svgEl(
          'rect',
          {
            x: c,
            y: r,
            width: 1,
            height: 1,
            fill: vellum ? 'rgba(43, 30, 56, 0.14)' : 'rgba(43, 30, 56, 0.34)',
          },
          dom.svgOverlap
        );
      }
    }
  }
  renderScrapGrid(grid);
  renderGhostOverlay(grid);
}

function renderPlacedScraps() {
  const lvl = getLevel();
  const innerRect = dom.boardInner.getBoundingClientRect();
  const cellPx = innerRect.width > 0 ? innerRect.width / lvl.cols : 64;
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

  dom.layerScraps.innerHTML = '';

  const placed = scraps.filter((s) => s.placed).sort((a, b) => a.z - b.z);
  for (const s of placed) {
    const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
    const el = document.createElement('div');
    const isGel = s.def.kind === 'red' || s.def.kind === 'blue';
    const draggableOnBoard = !s.pinned && !editorMode && (phase === 'SETUP' || phase === 'AFTER');
    el.className =
      'placed-scrap ' +
      (isGel ? 'gel-scrap' : 'opaque-scrap') +
      (s.pinned ? ' pinned' : '') +
      (vellum ? ' vellum' : '') +
      (vellum && draggableOnBoard ? ' review-draggable' : '') +
      (dragState && dragState.kind === 'scrap' && dragState.idx === s.idx ? ' dragging-source' : '');

    // Exact percentage box inside zero-border #boardInner — zero overhang drift possible
    el.style.left = `${(s.c / lvl.cols) * 100}%`;
    el.style.top = `${(s.r / lvl.rows) * 100}%`;
    el.style.width = `${(wCells / lvl.cols) * 100}%`;
    el.style.height = `${(hCells / lvl.rows) * 100}%`;
    el.style.zIndex = String(s.z);

    const svg = createScrapSVG(s.def, cellPx, `${lvl.id}_${s.idx}_${s.z}`, {
      vellum,
      pinned: s.pinned,
      fillContainer: true,
    });
    el.appendChild(svg);

    if (draggableOnBoard) {
      el.addEventListener('pointerdown', (e) => handleBoardScrapPointerDown(e, s.idx));
    }

    dom.layerScraps.appendChild(el);
  }

  renderPlacedPills();
  const grid = getCurrentOpticsGrid(dragState);
  renderOverlapLayer(grid);
  updateArrowsDOM(false, grid);
}

function renderPlacedPills() {
  dom.placedPills.innerHTML = '';
  const lvl = getLevel();
  if (lvl.mode === 'switcheroo') return;

  const placed = scraps.filter((s) => s.placed && !s.pinned);
  if (placed.length < 2) return;

  const maxZ = Math.max(...placed.map((s) => s.z));
  for (const s of placed) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'scrap-tab' + (s.z === maxZ ? ' topmost' : '');
    const swatch =
      s.def.kind === 'red' ? '#D13B2E' : s.def.kind === 'blue' ? '#1D63A8' : '#FCF8F0';
    btn.innerHTML = `<span class="pill-swatch" style="background:${swatch};"></span><span>${humanScrapLabel(s.def)}</span>`;
    btn.addEventListener('click', () => {
      clearTrayFeedback();
      if (phase !== 'SETUP') rewindToSetup(true, false);
      clearPendingBlinkTransition();
      s.z = ++zCounter;
      renderPlacedScraps();
      sound.playPickup();
    });
    dom.placedPills.appendChild(btn);
  }
}

function buildArrowsDOM() {
  const lvl = getLevel();
  dom.layerArrows.innerHTML = '';
  arrowEls.clear();

  for (const a of arrows) {
    if (!a.placed) continue;
    const node = document.createElement('div');
    node.className = 'arrow-node no-anim' + (a.draggable ? ' draggable-arrow' : '');
    node.style.width = `${100 / lvl.cols}%`;
    node.style.height = `${100 / lvl.rows}%`;
    node.innerHTML = arrowGlyphMarkup(a.color, a.turn);

    if (a.draggable && !editorMode) {
      node.addEventListener('pointerdown', (e) => {
        if (phase !== 'SETUP' && phase !== 'AFTER') return;
        startArrowDrag(e, a.idx, true);
      });
    }

    dom.layerArrows.appendChild(node);
    arrowEls.set(a.idx, node);
  }
  updateArrowsDOM(false);
}

function updateArrowsDOM(animate = true, gridOverride = null) {
  const lvl = getLevel();
  const grid = gridOverride || getCurrentOpticsGrid(dragState);
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

  for (const a of arrows) {
    const node = arrowEls.get(a.idx);
    if (!node) continue;

    node.classList.toggle('no-anim', !animate);
    node.classList.toggle('failed', !!a.failed);
    node.classList.toggle(
      'dragging-source',
      !!(dragState && dragState.kind === 'arrow' && dragState.idx === a.idx)
    );

    const rr = Math.round(a.r);
    const cc = Math.round(a.c);
    const hidden =
      !a.failed && rr >= 0 && rr < lvl.rows && cc >= 0 && cc < lvl.cols
        ? isArrowHidden(grid[rr][cc], a.color)
        : false;
    node.classList.toggle('hidden-under', !vellum && hidden);

    node.style.transform = `translate(${a.c * 100}%, ${a.r * 100}%)`;
    const glyph = node.querySelector('.arrow-glyph');
    if (glyph) {
      glyph.style.transform = `rotate(${a.rotDeg}deg)`;
    }
  }
}

function renderTray() {
  const lvl = getLevel();
  dom.scrapTray.innerHTML = '';

  if (lvl.mode === 'switcheroo') {
    const unplaced = arrows.filter((a) => !a.placed);
    if (unplaced.length === 0) {
      if (trayFeedback) {
        renderTrayNotice();
        return;
      }
      const hint = document.createElement('span');
      hint.className = 'tray-empty-hint';
      hint.textContent = 'Drag an arrow off to return';
      dom.scrapTray.appendChild(hint);
      return;
    }
    for (const a of unplaced) {
      const item = document.createElement('div');
      item.className = 'tray-item';
      const tile = document.createElement('div');
      tile.className = 'tray-arrow-tile';
      tile.innerHTML = arrowGlyphMarkup(a.color, a.turn);
      const glyph = tile.querySelector('.arrow-glyph');
      if (glyph) glyph.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
      item.appendChild(tile);

      item.addEventListener('pointerdown', (e) => startArrowDrag(e, a.idx, false));
      dom.scrapTray.appendChild(item);
    }
    return;
  }

  const unplaced = scraps.filter((s) => !s.placed);
  if (unplaced.length === 0) {
    if (trayFeedback) {
      renderTrayNotice();
      return;
    }
    const hint = document.createElement('span');
    hint.className = 'tray-empty-hint';
    hint.textContent = 'Drag a scrap off to return';
    dom.scrapTray.appendChild(hint);
    return;
  }

  for (const s of unplaced) {
    const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
    const cellPx = Math.min(20, Math.floor(46 / hCells), Math.floor(84 / wCells));
    const item = document.createElement('div');
    item.className = 'tray-item';
    item.appendChild(createScrapSVG(s.def, cellPx, `tray_${s.idx}`));

    const lbl = document.createElement('span');
    lbl.className = 'tray-item-label';
    lbl.textContent = humanScrapLabel(s.def);
    item.appendChild(lbl);

    item.addEventListener('pointerdown', (e) => startScrapDrag(e, s.idx, false));
    dom.scrapTray.appendChild(item);
  }
}

function updateActionBar() {
  const lvl = getLevel();
  const totalBlinks = lvl.blinks || 1;
  const anyPlaced =
    lvl.mode === 'switcheroo'
      ? arrows.some((a) => a.placed)
      : scraps.some((s) => s.placed && !s.pinned);

  dom.boardFrame.classList.toggle('running-skippable', phase === 'RUNNING');

  const isSolved = phase === 'SOLVED';
  dom.trayBand.hidden = isSolved;
  dom.solvedStrip.hidden = !isSolved;
  dom.actionBar.hidden = isSolved;

  dom.btnUndo.disabled = phase === 'RUNNING' || undoStack.length === 0;

  const isUntouched = currentBlink === 1 && phase === 'SETUP' && !anyPlaced && !savedBlinkLayouts[0];
  dom.btnReset.disabled = phase === 'RUNNING' || isUntouched;
  dom.btnClear.disabled = !anyPlaced || phase === 'RUNNING';

  const sp = SPEED_MODES[speedIdx];
  dom.btnSpeed.textContent = sp.label;
  dom.btnSpeed.classList.toggle('active-speed', speedIdx !== 0);

  updateBlinkTabsUI();

  dom.btnBlink.classList.remove('rewind-mode', 'skip-mode');
  if (phase === 'RUNNING') {
    dom.btnBlink.textContent = 'Skip';
    dom.btnBlink.classList.add('skip-mode');
    dom.btnBlink.disabled = false;
  } else if (phase === 'SETUP') {
    dom.btnBlink.textContent = totalBlinks > 1 ? `Blink ${currentBlink}/${totalBlinks}` : 'Blink';
    dom.btnBlink.disabled = !allTrayItemsPlaced();
  } else {
    dom.btnBlink.textContent = totalBlinks > 1 && currentBlink > 1 ? `Rewind B${currentBlink}` : 'Rewind';
    dom.btnBlink.classList.add('rewind-mode');
    dom.btnBlink.disabled = false;
  }

  if (isSolved) {
    if (overrideLevel) {
      dom.solvedEyebrow.textContent = 'SEALED';
      dom.solvedTitle.textContent = lvl.title || 'Untitled';
      dom.btnSolvedChapters.hidden = true;
      dom.btnSolvedNext.textContent = 'Back to Edit';
    } else {
      const activeSolvedCount = LEVELS.filter((l) => solvedIds.has(l.id)).length;
      const isPortfolioComplete = LEVELS.length > 0 && activeSolvedCount === LEVELS.length;
      const isFinalLevel = levelIdx === LEVELS.length - 1;
      if (isPortfolioComplete) {
        dom.solvedEyebrow.textContent = 'PORTFOLIO SEALED';
        dom.solvedTitle.textContent = `${activeSolvedCount} / ${LEVELS.length}`;
        dom.btnSolvedChapters.hidden = false;
        dom.btnSolvedNext.textContent = 'Replay';
      } else if (isFinalLevel) {
        dom.solvedEyebrow.textContent = 'SEALED';
        dom.solvedTitle.textContent = `${activeSolvedCount} / ${LEVELS.length}`;
        dom.btnSolvedChapters.hidden = false;
        dom.btnSolvedNext.textContent = 'Next Unsealed →';
      } else {
        dom.solvedEyebrow.textContent = 'SEALED';
        dom.solvedTitle.textContent = lvl.title;
        dom.btnSolvedChapters.hidden = true;
        dom.btnSolvedNext.textContent = 'Next Level →';
      }
    }
  }
}

function findNextUnsolvedIdx(fromIdx) {
  if (LEVELS.length === 0) return -1;
  for (let offset = 1; offset < LEVELS.length; offset++) {
    const idx = (fromIdx + offset) % LEVELS.length;
    if (!solvedIds.has(LEVELS[idx].id)) return idx;
  }
  return -1;
}

// =====================================================================
// DOUBLE-BLINK PHASE TABS (B1 / B2) & PERSISTENT LAYOUT MEMORY
// =====================================================================
function clonePlacements(list) {
  if (!list) return null;
  return list.map((p) => (Array.isArray(p) ? [p[0], p[1]] : null));
}

function placementsEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x === null && y === null) continue;
    if (!x || !y || x[0] !== y[0] || x[1] !== y[1]) return false;
  }
  return true;
}

function applyScrapPlacements(placements) {
  const lvl = getLevel();
  if (!placements) return false;
  let allLegal = true;
  for (let i = 0; i < scraps.length; i++) {
    const s = scraps[i];
    if (s.pinned) continue;
    const anchor = placements[i];
    if (Array.isArray(anchor) && isValidScrapPlacement(lvl.rows, lvl.cols, s.def, anchor)) {
      s.placed = true;
      s.r = anchor[0];
      s.c = anchor[1];
    } else {
      s.placed = false;
      if (Array.isArray(anchor)) allLegal = false;
    }
  }
  return allLegal;
}

function updateBlinkTabsUI() {
  const lvl = getLevel();
  const isMulti = lvl && (lvl.blinks || 1) > 1;
  dom.blinkTabs.hidden = !isMulti;
  if (!isMulti) return;

  dom.btnTabB1.classList.toggle('active', currentBlink === 1);
  dom.btnTabB2.classList.toggle('active', currentBlink === 2);

  const canSwitchToB1 = phase !== 'RUNNING' && currentBlink === 2;
  const b1MatchesLastRun =
    blink1EndArrows !== null &&
    lastRunB1Placements !== null &&
    placementsEqual(getCurrentScrapPlacements(), lastRunB1Placements);
  const canSwitchToB2 = phase !== 'RUNNING' && currentBlink === 1 && b1MatchesLastRun;

  dom.btnTabB1.disabled = phase === 'RUNNING' || (currentBlink === 1 && !canSwitchToB1);
  dom.btnTabB2.disabled = phase === 'RUNNING' || (currentBlink === 2 ? false : !canSwitchToB2);
}

function switchToBlinkTab(targetBlink) {
  const lvl = getLevel();
  if (!lvl || (lvl.blinks || 1) < 2 || phase === 'RUNNING') return;
  if (targetBlink === currentBlink) return;

  stopSim();
  clearTimeline();
  clearTrayFeedback();
  pendingBlinkTransition = false;
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  phase = 'SETUP';
  undoStack = [];

  if (targetBlink === 1 && currentBlink === 2) {
    // Remember B2 layout so editing B1 and re-running restores it if still legal
    savedBlinkLayouts[1] = clonePlacements(getCurrentScrapPlacements());
    currentBlink = 1;
    blinkStartArrows = null;
    resetArrowsToStart();
    if (savedBlinkLayouts[0]) {
      applyScrapPlacements(savedBlinkLayouts[0]);
    }
  } else if (targetBlink === 2 && currentBlink === 1) {
    if (!blink1EndArrows || !placementsEqual(getCurrentScrapPlacements(), lastRunB1Placements)) {
      return;
    }
    savedBlinkLayouts[0] = clonePlacements(getCurrentScrapPlacements());
    currentBlink = 2;
    blinkStartArrows = blink1EndArrows.map((a) => ({ ...a, failed: false }));
    arrows = blink1EndArrows.map((a) => ({ ...a, failed: false }));
    if (savedBlinkLayouts[1]) {
      applyScrapPlacements(savedBlinkLayouts[1]);
    }
  }

  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
  sound.swish(1150, 0.04, 0.02);
}

// =====================================================================
// POST-BLINK CONTACT-SHEET TICK SCRUBBER (ZERO SVG REBUILD PER DOT)
// =====================================================================
function clearTimeline() {
  timeline = null;
  scrubDragState = null;
  dom.tickScrubber.hidden = true;
  dom.scrubTrack.innerHTML = '';
}

function buildScrubTimelineUI() {
  if (!timeline || timeline.maxTick <= 0) {
    dom.tickScrubber.hidden = true;
    return;
  }
  dom.scrubTrack.innerHTML = '';
  dom.scrubTrack.setAttribute('aria-valuemin', '0');
  dom.scrubTrack.setAttribute('aria-valuemax', String(timeline.maxTick));

  const dotEls = [];
  for (let t = 0; t <= timeline.maxTick; t++) {
    const snap = timeline.snapshots[t];
    const dot = document.createElement('span');
    dot.className = 'scrub-dot' + (snap.hasEvent ? ' has-event' : '');
    dom.scrubTrack.appendChild(dot);
    dotEls.push(dot);
  }
  timeline.dotEls = dotEls;
  dom.tickScrubber.hidden = false;
  applyScrubTick(timeline.currentTick);
}

function applyScrubTick(tick) {
  if (!timeline) return;
  const clampedTick = clamp(tick, 0, timeline.maxTick);
  timeline.currentTick = clampedTick;
  const snap = timeline.snapshots[clampedTick];

  // Toggle pre-built trails & markers by display — zero DOM creation/destruction
  for (let i = 0; i < timeline.trailEls.length; i++) {
    timeline.trailEls[i].style.display = i < snap.trailsCount ? '' : 'none';
  }
  for (let i = 0; i < timeline.markerEls.length; i++) {
    timeline.markerEls[i].style.display = i < snap.markersCount ? '' : 'none';
  }

  // Update arrows in place with instant freeze-frame transform (no-anim)
  for (let i = 0; i < snap.arrows.length; i++) {
    const sa = snap.arrows[i];
    const a = arrows[i];
    if (a) {
      a.r = sa.r;
      a.c = sa.c;
      a.dir = sa.dir;
      a.rotDeg = sa.rotDeg;
      a.failed = sa.failed;
    }
    const node = arrowEls.get(i);
    if (!node) continue;
    node.classList.add('no-anim');
    node.classList.toggle('failed', sa.failed);
    node.style.transform = `translate(${sa.c * 100}%, ${sa.r * 100}%)`;
    const glyph = node.querySelector('.arrow-glyph');
    if (glyph) glyph.style.transform = `rotate(${sa.rotDeg}deg)`;
  }

  // Update dot classes & compact readout
  for (let t = 0; t < timeline.dotEls.length; t++) {
    const dot = timeline.dotEls[t];
    dot.classList.toggle('active', t === clampedTick);
    dot.classList.toggle('past', t < clampedTick);
  }
  dom.scrubTrack.setAttribute('aria-valuenow', String(clampedTick));
  dom.scrubReadout.textContent = `${clampedTick}/${timeline.maxTick}`;
  dom.btnScrubPrev.disabled = clampedTick <= 0;
  dom.btnScrubNext.disabled = clampedTick >= timeline.maxTick;
}

function scrubToTick(tick) {
  if (!timeline) return;
  const target = clamp(tick, 0, timeline.maxTick);
  if (target === timeline.currentTick) return;
  applyScrubTick(target);
}

// =====================================================================
// LEVEL LIFECYCLE & REWIND
// =====================================================================
function stopSim() {
  if (simTimer) {
    clearTimeout(simTimer);
    simTimer = null;
  }
  activePlayback = null;
}

function cancelActiveDragIfAny() {
  if (dragRafId) {
    cancelAnimationFrame(dragRafId);
    dragRafId = 0;
  }
  if (dragState) {
    const finished = dragState;
    dragState = null;
    cleanupDrag(finished);
  }
}

function clearPendingBlinkTransition() {
  if (!pendingBlinkTransition) return;
  pendingBlinkTransition = false;
  clearTimeline();
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  // Snap arrows strictly to current Blink start (in case user scrubbed Blink 1 before grabbing)
  if (currentBlink > 1 && blinkStartArrows) {
    arrows = blinkStartArrows.map((a) => ({ ...a, failed: false }));
    buildArrowsDOM();
  }
}

function resetArrowsToStart() {
  const lvl = getLevel();
  if (lvl.mode === 'switcheroo') {
    arrows = (lvl.trayArrows || []).map((a, idx) => ({
      idx,
      id: a.id,
      r: 0,
      c: 0,
      dir: a.dir,
      rotDeg: DIR_DEG[a.dir],
      turn: a.turn || 'CW',
      color: a.color || 'black',
      placed: false,
      draggable: true,
      failed: false,
    }));
  } else {
    arrows = (lvl.arrows || []).map((a, idx) => ({
      idx,
      id: a.id,
      r: a.r,
      c: a.c,
      dir: a.dir,
      rotDeg: DIR_DEG[a.dir],
      turn: a.turn || 'CW',
      color: a.color || 'black',
      placed: true,
      draggable: false,
      failed: false,
    }));
  }
}

function rewindToSetup(silent = false, fullReset = false) {
  stopSim();
  clearTimeline();
  clearTrayFeedback();
  const lvl = getLevel();
  phase = 'SETUP';
  pendingBlinkTransition = false;
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';

  if (!fullReset && currentBlink > 1 && blinkStartArrows) {
    arrows = blinkStartArrows.map((a) => ({ ...a, failed: false }));
  } else {
    currentBlink = 1;
    blinkStartArrows = null;
    if (lvl.mode === 'switcheroo') {
      for (const a of arrows) {
        if (a.startR !== undefined) {
          a.r = a.startR;
          a.c = a.startC;
          a.dir = a.startDir;
          a.rotDeg = DIR_DEG[a.dir];
        }
        a.failed = false;
      }
    } else {
      resetArrowsToStart();
    }
  }

  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
  if (!silent) sound.swish(1200, 0.045, 0.025);
}

function resetLevelToInitial() {
  cancelActiveDragIfAny();
  stopSim();
  clearTimeline();
  clearTrayFeedback();
  phase = 'SETUP';
  currentBlink = 1;
  blinkStartArrows = null;
  pendingBlinkTransition = false;
  savedBlinkLayouts = [null, null];
  lastRunB1Placements = null;
  blink1EndArrows = null;
  undoStack = [];
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  dom.svgFootprint.innerHTML = '';
  activeFootprint = null;

  for (const s of scraps) {
    if (!s.pinned) s.placed = false;
  }
  resetArrowsToStart();
  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
  sound.playReturn();
}

function loadLevel(idx) {
  // Synchronously clear all solve/sim/drag state BEFORE rendering next level
  cancelActiveDragIfAny();
  stopSim();
  clearTimeline();
  phase = 'SETUP';
  trayFeedback = null;
  dom.trayNotice.hidden = true;
  dom.trayNotice.textContent = '';
  dom.solvedStrip.hidden = true;
  dom.trayBand.hidden = false;
  dom.actionBar.hidden = false;

  levelIdx = idx;
  if (idx > highestReachedIdx) {
    highestReachedIdx = idx;
    saveHighestReached();
  }

  currentBlink = 1;
  blinkStartArrows = null;
  pendingBlinkTransition = false;
  savedBlinkLayouts = [null, null];
  lastRunB1Placements = null;
  blink1EndArrows = null;
  undoStack = [];
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  dom.svgFootprint.innerHTML = '';
  activeFootprint = null;

  const lvl = getLevel();
  scraps = (lvl.scraps || []).map((def, i) => ({
    idx: i,
    def,
    placed: Boolean(def.pinnedAt),
    pinned: Boolean(def.pinnedAt),
    r: def.pinnedAt ? def.pinnedAt[0] : 0,
    c: def.pinnedAt ? def.pinnedAt[1] : 0,
    z: ++zCounter,
  }));

  resetArrowsToStart();
  renderHeader();
  renderBaseGrid();
  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
}

// =====================================================================
// FX HELPERS
// =====================================================================
function addTrail(r1, c1, r2, c2, color) {
  return svgEl(
    'line',
    {
      x1: c1 + 0.5,
      y1: r1 + 0.5,
      x2: c2 + 0.5,
      y2: r2 + 0.5,
      stroke: INK_HEX[color] || INK_HEX.black,
      class: 'trail-line',
    },
    dom.svgTrails
  );
}

function emitBump(r, c) {
  const ring = svgEl('circle', { cx: c + 0.5, cy: r + 0.5, r: 0.34, class: 'bump-ripple' }, dom.svgFx);
  setTimeout(() => ring.remove(), 460);
}

function emitClashMark(r, c) {
  const g = svgEl('g', {}, dom.svgFx);
  const cx = c + 0.5;
  const cy = r + 0.5;
  const s = 0.16;
  svgEl('line', { x1: cx - s, y1: cy - s, x2: cx + s, y2: cy + s, stroke: '#B85A3A', 'stroke-width': 0.065, 'stroke-linecap': 'round' }, g);
  svgEl('line', { x1: cx + s, y1: cy - s, x2: cx - s, y2: cy + s, stroke: '#B85A3A', 'stroke-width': 0.065, 'stroke-linecap': 'round' }, g);
  return g;
}

function emitFreezeRing(r, c) {
  const ring = svgEl('circle', { cx: c + 0.5, cy: r + 0.5, r: 0.36, class: 'freeze-ring' }, dom.svgFx);
  setTimeout(() => ring.remove(), 440);
}

function emitInvalidDropCue(r, c) {
  const g = svgEl('g', { class: 'invalid-drop-cue' }, dom.svgFx);
  const cx = c + 0.5;
  const cy = r + 0.5;
  svgEl(
    'circle',
    {
      cx,
      cy,
      r: 0.34,
      fill: 'rgba(184, 90, 58, 0.14)',
      stroke: '#B85A3A',
      'stroke-width': 0.06,
    },
    g
  );
  svgEl(
    'line',
    {
      x1: cx - 0.22,
      y1: cy + 0.22,
      x2: cx + 0.22,
      y2: cy - 0.22,
      stroke: '#B85A3A',
      'stroke-width': 0.055,
      'stroke-linecap': 'round',
    },
    g
  );
  setTimeout(() => g.remove(), 380);
}

// =====================================================================
// BLINK PLAYBACK (DRIVEN DIRECTLY BY src/engine.js) + SKIP & SCRUB
// =====================================================================
function snapshotArrowsState() {
  return arrows.map((a) => ({
    r: a.r,
    c: a.c,
    dir: a.dir,
    rotDeg: a.rotDeg,
    failed: !!a.failed,
  }));
}

function applyFrameToState(frame, lvl, { emitAudioFx = true, recorder = null } = {}) {
  let hasEvent = false;
  if (frame.status === 'OFF_BOARD') {
    hasEvent = true;
    for (const oob of frame.offBoard) {
      const a = arrows.find((x) => x.id === oob.id);
      if (a) {
        const stepR = oob.from[0] + (oob.to[0] - oob.from[0]) * 0.52;
        const stepC = oob.from[1] + (oob.to[1] - oob.from[1]) * 0.52;
        const trailEl = addTrail(oob.from[0], oob.from[1], stepR, stepC, a.color);
        if (recorder) recorder.trailEls.push(trailEl);
        a.r = stepR;
        a.c = stepC;
        a.failed = true;
        const markerEl = emitClashMark(
          Math.max(0.15, Math.min(lvl.rows - 0.15, stepR)),
          Math.max(0.15, Math.min(lvl.cols - 0.15, stepC))
        );
        if (recorder) recorder.markerEls.push(markerEl);
      }
    }
    if (emitAudioFx) sound.bumpTap();
    if (recorder) {
      recorder.snapshots.push({
        arrows: snapshotArrowsState(),
        trailsCount: recorder.trailEls.length,
        markersCount: recorder.markerEls.length,
        hasEvent,
      });
    }
    return;
  }

  if (frame.bumps.length > 0 || frame.clashes.length > 0) hasEvent = true;
  if (emitAudioFx) {
    for (const [br, bc] of frame.bumps) emitBump(br, bc);
    for (const [fr, fc] of frame.freezes) emitFreezeRing(fr, fc);
  }
  for (const [cr, cc] of frame.clashes) {
    const markerEl = emitClashMark(cr, cc);
    if (recorder) recorder.markerEls.push(markerEl);
  }

  let anyMoved = false;
  for (const act of frame.actions) {
    const a = arrows.find((x) => x.id === act.id);
    if (!a) continue;
    if (act.action === 'MOVE') {
      const trailEl = addTrail(act.from[0], act.from[1], act.to[0], act.to[1], a.color);
      if (recorder) recorder.trailEls.push(trailEl);
      a.r = act.to[0];
      a.c = act.to[1];
      anyMoved = true;
    } else if (act.action === 'TURN') {
      a.dir = act.toDir;
      a.rotDeg += a.turn === 'CCW' ? -90 : 90;
    }
  }

  if (emitAudioFx) {
    if (frame.clashes.length > 0) sound.clashSpark();
    else if (frame.bumps.length > 0) sound.bumpTap();
    else if (frame.freezes.length > 0) sound.freezeClick();
    else if (anyMoved) sound.stepTick();
  }

  if (recorder) {
    recorder.snapshots.push({
      arrows: snapshotArrowsState(),
      trailsCount: recorder.trailEls.length,
      markersCount: recorder.markerEls.length,
      hasEvent,
    });
  }
}

function skipActivePlayback() {
  if (phase !== 'RUNNING' || !activePlayback) return;
  if (simTimer) {
    clearTimeout(simTimer);
    simTimer = null;
  }
  const pb = activePlayback;
  const lvl = getLevel();
  while (pb.fIdx < pb.frames.length) {
    const frame = pb.frames[pb.fIdx++];
    applyFrameToState(frame, lvl, { emitAudioFx: false, recorder: pb.recorder });
  }
  updateArrowsDOM(false);
  pb.finalize();
}

function startBlink() {
  clearTrayFeedback();
  if (phase === 'RUNNING') {
    skipActivePlayback();
    return;
  }
  if (phase !== 'SETUP') {
    rewindToSetup(false, false);
    return;
  }
  if (!allTrayItemsPlaced()) return;

  // Ensure arrows are at exact current Blink start if user scrubbed Blink 1 before pressing Blink 2/2
  clearPendingBlinkTransition();
  clearTimeline();
  const lvl = getLevel();
  const totalBlinks = lvl.blinks || 1;

  if (lvl.mode === 'switcheroo' && currentBlink === 1) {
    for (const a of arrows) {
      a.startR = a.r;
      a.startC = a.c;
      a.startDir = a.dir;
    }
  }

  const placements = getCurrentScrapPlacements();
  if (totalBlinks > 1) {
    savedBlinkLayouts[currentBlink - 1] = clonePlacements(placements);
    if (currentBlink === 1) {
      lastRunB1Placements = clonePlacements(placements);
    }
  }

  const initialArrows = arrows.map((a) => ({
    id: a.id,
    r: a.r,
    c: a.c,
    dir: a.dir,
    turn: a.turn,
    color: a.color,
  }));

  const sim = simulateBlink(lvl, initialArrows, placements, { recordFrames: true });

  phase = 'RUNNING';
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  renderPlacedScraps();
  updateArrowsDOM(false);
  updateActionBar();
  sound.swish(1450, 0.05, 0.028);

  const frames = sim.frames || [];
  const recorder = {
    snapshots: [
      {
        arrows: snapshotArrowsState(),
        trailsCount: 0,
        markersCount: 0,
        hasEvent: false,
      },
    ],
    trailEls: [],
    markerEls: [],
  };

  const commitTimeline = () => {
    const maxTick = recorder.snapshots.length - 1;
    timeline = {
      snapshots: recorder.snapshots,
      trailEls: recorder.trailEls,
      markerEls: recorder.markerEls,
      dotEls: [],
      maxTick,
      currentTick: maxTick,
    };
    buildScrubTimelineUI();
  };

  const finalize = () => {
    activePlayback = null;
    if (sim.status === 'OFF_BOARD') {
      phase = 'AFTER';
      renderPlacedScraps();
      commitTimeline();
      setTrayFeedback('Arrow walked off the edge.', 'err');
      updateActionBar();
      return;
    }
    if (sim.status === 'LOOP') {
      phase = 'AFTER';
      renderPlacedScraps();
      commitTimeline();
      setTrayFeedback('The ink loops — rewind and rearrange.', 'err');
      updateActionBar();
      return;
    }

    if (currentBlink < totalBlinks) {
      blink1EndArrows = arrows.map((a) => ({ ...a, failed: false }));
      blinkStartArrows = blink1EndArrows.map((a) => ({ ...a }));
      currentBlink++;
      undoStack = [];
      phase = 'SETUP';
      pendingBlinkTransition = true;
      // Restore previously remembered B2 layout if it is still legal
      if (savedBlinkLayouts[1]) {
        applyScrapPlacements(savedBlinkLayouts[1]);
      }
      renderPlacedScraps();
      renderTray();
      commitTimeline();
      setTrayFeedback(`Blink ${currentBlink - 1} settled — rearrange for Blink ${currentBlink}`, 'info');
      updateActionBar();
      return;
    }

    if (sim.won) {
      phase = 'SOLVED';
      if (!overrideLevel) {
        solvedIds.add(lvl.id);
        saveSolved();
        if (levelIdx + 1 > highestReachedIdx && levelIdx + 1 < LEVELS.length) {
          highestReachedIdx = levelIdx + 1;
          saveHighestReached();
        }
      }
      commitTimeline();
      sound.solveChord();
    } else {
      phase = 'AFTER';
      renderPlacedScraps();
      commitTimeline();
      setTrayFeedback(`${sim.filledTargets} of ${sim.totalTargets} sealed`, 'err');
    }
    updateActionBar();
  };

  activePlayback = { sim, frames, fIdx: 0, finalize, totalBlinks, recorder };

  const playNextFrame = () => {
    if (phase !== 'RUNNING' || !activePlayback) return;
    if (activePlayback.fIdx >= frames.length) {
      finalize();
      return;
    }

    const frame = frames[activePlayback.fIdx++];
    applyFrameToState(frame, lvl, { emitAudioFx: true, recorder });
    updateArrowsDOM(true);

    if (frame.status === 'OFF_BOARD') {
      simTimer = setTimeout(finalize, getTickMs());
      return;
    }
    simTimer = setTimeout(playNextFrame, getTickMs());
  };

  simTimer = setTimeout(playNextFrame, 90);
}

// =====================================================================
// POINTER-EVENT DRAGGING (EXACT #boardInner COORDINATES + 48px TOUCH OFFSET)
// =====================================================================
function clearFootprint() {
  activeFootprint = null;
  dom.svgFootprint.innerHTML = '';
}

function renderScrapFootprint(def, sr, sc, valid) {
  if (sr === null || sc === null) {
    if (activeFootprint?.kind === 'scrap' && activeFootprint.g) {
      activeFootprint.g.style.display = 'none';
    } else {
      dom.svgFootprint.innerHTML = '';
      activeFootprint = null;
    }
    return;
  }

  const stroke = valid
    ? def.kind === 'red'
      ? '#9E2F24'
      : def.kind === 'blue'
        ? '#234E7A'
        : '#4E463D'
    : '#B85A3A';
  const fill = valid ? 'rgba(36, 33, 30, 0.04)' : 'rgba(184, 90, 58, 0.16)';

  // Reuse existing SVG clipPath + path while dragging the same scrap across cells
  if (activeFootprint && activeFootprint.kind === 'scrap' && activeFootprint.def === def) {
    const tr = `translate(${sc}, ${sr})`;
    activeFootprint.clipPathEl.setAttribute('transform', tr);
    activeFootprint.strokePathEl.setAttribute('transform', tr);
    activeFootprint.strokePathEl.setAttribute('fill', fill);
    activeFootprint.strokePathEl.setAttribute('stroke', stroke);
    activeFootprint.g.style.display = '';
    return;
  }

  dom.svgFootprint.innerHTML = '';
  const d = shapeToSvgPath(def.shape);
  const tr = `translate(${sc}, ${sr})`;
  const defs = svgEl('defs', {}, dom.svgFootprint);
  const clip = svgEl('clipPath', { id: 'fpClip' }, defs);
  const clipPathEl = svgEl('path', { d, transform: tr, 'clip-rule': 'evenodd' }, clip);
  const g = svgEl('g', { 'clip-path': 'url(#fpClip)' }, dom.svgFootprint);
  const strokePathEl = svgEl(
    'path',
    {
      d,
      transform: tr,
      'fill-rule': 'evenodd',
      fill,
      stroke,
      'stroke-width': 0.09,
      'stroke-dasharray': '0.16 0.1',
      'stroke-linejoin': 'miter',
    },
    g
  );
  activeFootprint = { kind: 'scrap', def, g, clipPathEl, strokePathEl };
}

function renderArrowFootprint(r, c, valid) {
  dom.svgFootprint.innerHTML = '';
  activeFootprint = null;
  if (r === null || c === null) return;
  if (valid) {
    svgEl(
      'rect',
      {
        x: c + 0.08,
        y: r + 0.08,
        width: 0.84,
        height: 0.84,
        rx: 0.08,
        fill: 'rgba(46, 111, 78, 0.12)',
        stroke: '#2E6F4E',
        'stroke-width': 0.055,
        'stroke-dasharray': '0.14 0.1',
      },
      dom.svgFootprint
    );
  } else {
    const cx = c + 0.5;
    const cy = r + 0.5;
    svgEl(
      'circle',
      {
        cx,
        cy,
        r: 0.36,
        fill: 'rgba(184, 90, 58, 0.14)',
        stroke: '#B85A3A',
        'stroke-width': 0.055,
      },
      dom.svgFootprint
    );
    svgEl(
      'line',
      {
        x1: cx - 0.23,
        y1: cy + 0.23,
        x2: cx + 0.23,
        y2: cy - 0.23,
        stroke: '#B85A3A',
        'stroke-width': 0.05,
        'stroke-linecap': 'round',
      },
      dom.svgFootprint
    );
  }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function tryCapturePointer(el, pointerId) {
  if (!el || typeof el.setPointerCapture !== 'function') return false;
  try {
    el.setPointerCapture(pointerId);
    return true;
  } catch (_) {
    return false;
  }
}

function tryReleasePointer(el, pointerId) {
  if (!el || typeof el.releasePointerCapture !== 'function') return;
  try {
    if (!el.hasPointerCapture || el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch (_) {}
}

function computeScrapOverlapRatio(rows, cols, shape, floatR, floatC) {
  if (!shape || shape.length === 0) return 0;
  let overlapArea = 0;
  for (let i = 0; i < shape.length; i++) {
    const cr = floatR + shape[i][0];
    const cc = floatC + shape[i][1];
    const oy = Math.max(0, Math.min(rows, cr + 1) - Math.max(0, cr));
    const ox = Math.max(0, Math.min(cols, cc + 1) - Math.max(0, cc));
    overlapArea += ox * oy;
  }
  return overlapArea / shape.length;
}

function isPointInCachedTray(trayRect, clientX, ghostCenterY) {
  if (!trayRect) return false;
  return (
    clientX >= trayRect.left &&
    clientX <= trayRect.right &&
    ghostCenterY >= trayRect.top
  );
}

function isPrimaryPointerEvent(e) {
  if (dragState) return false;
  if (e.pointerType === 'mouse' && e.button !== 0) return false;
  return true;
}

function refreshDragRects(state) {
  if (!state) return;
  const lvl = getLevel();
  const rect = dom.boardInner.getBoundingClientRect();
  state.boardRect = rect;
  state.cellPx = rect.width / lvl.cols;
  state.trayRect = dom.trayBand.hidden ? null : dom.trayBand.getBoundingClientRect();
}

function setGhostTransform(x, y) {
  dom.dragGhost.style.transform = `translate3d(${x}px, ${y}px, 0)`;
}

function handleBoardScrapPointerDown(e, fallbackIdx) {
  if (!isPrimaryPointerEvent(e)) return;
  e.preventDefault();
  // Capture on persistent #boardFrame BEFORE rewindToSetup destroys child nodes
  const hasCapture = tryCapturePointer(dom.boardFrame, e.pointerId);
  clearTrayFeedback();
  clearTimeline();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();
  const lvl = getLevel();
  const rect = dom.boardInner.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const tapR = Math.floor((e.clientY - rect.top) / cellPx);
  const tapC = Math.floor((e.clientX - rect.left) / cellPx);

  const placedTopDown = scraps.filter((s) => s.placed && !s.pinned).sort((a, b) => b.z - a.z);
  let targetIdx = fallbackIdx;
  for (const s of placedTopDown) {
    if (s.def.shape.some(([dr, dc]) => s.r + dr === tapR && s.c + dc === tapC)) {
      targetIdx = s.idx;
      break;
    }
  }
  startScrapDrag(e, targetIdx, true, hasCapture, rect);
}

function startScrapDrag(e, scrapIdx, fromBoard = false, alreadyCaptured = false, cachedRect = null) {
  if (!alreadyCaptured) {
    if (!isPrimaryPointerEvent(e)) return;
    e.preventDefault();
  }
  const hasCapture = alreadyCaptured || tryCapturePointer(dom.boardFrame, e.pointerId);
  clearTrayFeedback();
  const hadScrub = timeline !== null;
  clearTimeline();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();

  const lvl = getLevel();
  const beforeSnap = capturePlacementSnapshot();
  const s = scraps[scrapIdx];
  const wasPlaced = s.placed;
  s.z = ++zCounter;

  const rect = cachedRect && !hadScrub ? cachedRect : dom.boardInner.getBoundingClientRect();
  const trayRect = dom.trayBand.hidden ? null : dom.trayBand.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
  const ghostW = wCells * cellPx;
  const ghostH = hCells * cellPx;
  const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

  let grabOffsetX = ghostW / 2;
  let grabOffsetY = ghostH / 2;
  if (fromBoard && wasPlaced) {
    const originX = rect.left + s.c * cellPx;
    const originY = rect.top + s.r * cellPx;
    grabOffsetX = clamp(e.clientX - originX, 0, ghostW);
    grabOffsetY = clamp(e.clientY - originY, 0, ghostH);
  }

  dragState = {
    kind: 'scrap',
    idx: scrapIdx,
    pointerId: e.pointerId,
    captureEl: dom.boardFrame,
    hasCapture,
    fromBoard: fromBoard && wasPlaced,
    startX: e.clientX,
    startY: e.clientY,
    hasMoved: !(fromBoard && wasPlaced),
    boardRect: rect,
    trayRect,
    cellPx,
    wCells,
    hCells,
    grabOffsetX,
    grabOffsetY,
    offsetY,
    snapR: wasPlaced && fromBoard ? s.r : null,
    snapC: wasPlaced && fromBoard ? s.c : null,
    valid: wasPlaced && fromBoard,
    lastRenderedR: undefined,
    lastRenderedC: undefined,
    lastRenderedValid: undefined,
    lastDropReturn: false,
    beforeSnap,
  };

  dom.appRoot.classList.add('is-dragging');
  dom.dragGhost.innerHTML = '';
  dom.dragGhost.appendChild(createScrapSVG(s.def, cellPx, `ghost_${scrapIdx}`));
  dom.dragGhost.style.display = 'block';
  sound.playPickup();

  // Compute initial transform + snap without double-rebuilding overlap/arrows
  applyDragMove(e.clientX, e.clientY, true);
  renderPlacedScraps();
  dragState.lastRenderedR = dragState.snapR;
  dragState.lastRenderedC = dragState.snapC;
  dragState.lastRenderedValid = dragState.valid;
  renderScrapFootprint(s.def, dragState.snapR, dragState.snapC, dragState.valid);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  dom.boardFrame.addEventListener('lostpointercapture', onLostPointerCapture);
}

function startArrowDrag(e, arrowIdx, fromBoard = false) {
  if (!isPrimaryPointerEvent(e)) return;
  e.preventDefault();
  // Capture on persistent #boardFrame BEFORE rewindToSetup destroys child nodes
  const hasCapture = tryCapturePointer(dom.boardFrame, e.pointerId);
  clearTrayFeedback();
  clearTimeline();
  const rewoundFromAfter = phase !== 'SETUP';
  if (rewoundFromAfter) rewindToSetup(true, false);

  const lvl = getLevel();
  const beforeSnap = capturePlacementSnapshot();
  const a = arrows[arrowIdx];
  const rect = dom.boardInner.getBoundingClientRect();
  const trayRect = dom.trayBand.hidden ? null : dom.trayBand.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

  let grabOffsetX = cellPx / 2;
  let grabOffsetY = cellPx / 2;
  const anchorFromBoard = fromBoard && a.placed && !rewoundFromAfter;
  if (anchorFromBoard) {
    const originX = rect.left + a.c * cellPx;
    const originY = rect.top + a.r * cellPx;
    grabOffsetX = clamp(e.clientX - originX, 0, cellPx);
    grabOffsetY = clamp(e.clientY - originY, 0, cellPx);
  }

  dragState = {
    kind: 'arrow',
    idx: arrowIdx,
    pointerId: e.pointerId,
    captureEl: dom.boardFrame,
    hasCapture,
    fromBoard: anchorFromBoard,
    startX: e.clientX,
    startY: e.clientY,
    hasMoved: !anchorFromBoard,
    boardRect: rect,
    trayRect,
    cellPx,
    grabOffsetX,
    grabOffsetY,
    offsetY,
    snapR: anchorFromBoard ? a.r : null,
    snapC: anchorFromBoard ? a.c : null,
    valid: anchorFromBoard,
    lastRenderedR: undefined,
    lastRenderedC: undefined,
    lastRenderedValid: undefined,
    lastDropReturn: false,
    beforeSnap,
  };

  dom.appRoot.classList.add('is-dragging');
  dom.dragGhost.innerHTML = '';
  const box = document.createElement('div');
  box.style.width = `${cellPx}px`;
  box.style.height = `${cellPx}px`;
  box.style.display = 'flex';
  box.style.alignItems = 'center';
  box.style.justifyContent = 'center';
  box.innerHTML = arrowGlyphMarkup(a.color, a.turn);
  const glyph = box.querySelector('.arrow-glyph');
  if (glyph) glyph.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
  dom.dragGhost.appendChild(box);
  dom.dragGhost.style.display = 'block';
  sound.playPickup();

  applyDragMove(e.clientX, e.clientY, false);
  updateArrowsDOM(false);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  dom.boardFrame.addEventListener('lostpointercapture', onLostPointerCapture);
}

/**
 * Pure zero-layout-read drag frame update:
 * - Drives #dragGhost strictly via GPU transform: translate3d(x, y, 0).
 * - Uses cached boardRect/trayRect/cellPx (no getBoundingClientRect per move).
 * - Skips footprint, optics grid, overlap SVG, and arrow DOM updates whenever
 *   the snapped cell [r, c, valid] is unchanged.
 */
function applyDragMove(clientX, clientY, commitOnly = false) {
  if (!dragState) return;
  const lvl = getLevel();
  const rect = dragState.boardRect;
  const cellPx = dragState.cellPx;

  if (!dragState.hasMoved) {
    const dx = clientX - dragState.startX;
    const dy = clientY - dragState.startY;
    if (dx * dx + dy * dy >= DRAG_MOVE_THRESHOLD_PX * DRAG_MOVE_THRESHOLD_PX) {
      dragState.hasMoved = true;
    }
  }

  const effectiveOffsetY = dragState.hasMoved ? dragState.offsetY : 0;
  const adjY = clientY - effectiveOffsetY;
  const topLeftX = clientX - dragState.grabOffsetX;
  const topLeftY = adjY - dragState.grabOffsetY;

  if (!commitOnly) {
    setGhostTransform(topLeftX, topLeftY);
  }

  let sr = null;
  let sc = null;
  let valid = false;

  if (dragState.kind === 'scrap') {
    const s = scraps[dragState.idx];
    if (!dragState.hasMoved && dragState.fromBoard && s.placed) {
      sr = s.r;
      sc = s.c;
      valid = true;
    } else {
      const floatR = (topLeftY - rect.top) / cellPx;
      const floatC = (topLeftX - rect.left) / cellPx;
      const overlapRatio = computeScrapOverlapRatio(lvl.rows, lvl.cols, s.def.shape, floatR, floatC);
      const ghostCenterY = topLeftY + (dragState.hCells * cellPx) / 2;
      const inTrayZone = dragState.hasMoved && isPointInCachedTray(dragState.trayRect, clientX, ghostCenterY);

      if (!inTrayZone && overlapRatio >= 0.5) {
        const maxR = Math.max(0, lvl.rows - dragState.hCells);
        const maxC = Math.max(0, lvl.cols - dragState.wCells);
        sr = clamp(Math.round(floatR), 0, maxR);
        sc = clamp(Math.round(floatC), 0, maxC);
        valid = isValidScrapPlacement(lvl.rows, lvl.cols, s.def, [sr, sc]);
      }
    }

    dragState.snapR = sr;
    dragState.snapC = sc;
    dragState.valid = valid;

    if (commitOnly) return;

    const wantDropReturn = dragState.hasMoved && sr === null;
    if (wantDropReturn !== dragState.lastDropReturn) {
      dragState.lastDropReturn = wantDropReturn;
      dom.trayBand.classList.toggle('drop-return', wantDropReturn);
    }

    // Only touch SVG/DOM when snapped anchor actually changed!
    if (
      sr !== dragState.lastRenderedR ||
      sc !== dragState.lastRenderedC ||
      valid !== dragState.lastRenderedValid
    ) {
      dragState.lastRenderedR = sr;
      dragState.lastRenderedC = sc;
      dragState.lastRenderedValid = valid;
      renderScrapFootprint(s.def, sr, sc, valid);
      const previewGrid = getCurrentOpticsGrid(dragState);
      renderOverlapLayer(previewGrid);
      updateArrowsDOM(false, previewGrid);
    }
  } else {
    const a = arrows[dragState.idx];
    const ghostCenterX = topLeftX + cellPx / 2;
    const ghostCenterY = topLeftY + cellPx / 2;

    if (!dragState.hasMoved && dragState.fromBoard && a.placed) {
      sr = a.r;
      sc = a.c;
      valid = true;
    } else {
      const inTrayZone = dragState.hasMoved && isPointInCachedTray(dragState.trayRect, clientX, ghostCenterY);
      const nearBoard =
        ghostCenterX >= rect.left - cellPx * 0.4 &&
        ghostCenterX <= rect.right + cellPx * 0.4 &&
        ghostCenterY >= rect.top - cellPx * 0.4 &&
        ghostCenterY <= rect.bottom + cellPx * 0.4;

      if (!inTrayZone && nearBoard) {
        sr = clamp(Math.floor((ghostCenterY - rect.top) / cellPx), 0, lvl.rows - 1);
        sc = clamp(Math.floor((ghostCenterX - rect.left) / cellPx), 0, lvl.cols - 1);
        const occupied = new Set(
          arrows
            .filter((other) => other.placed && other.idx !== dragState.idx)
            .map((other) => `${other.r},${other.c}`)
        );
        valid = isValidArrowPlacement(lvl, sr, sc, occupied);
      }
    }

    dragState.snapR = sr;
    dragState.snapC = sc;
    dragState.valid = valid;

    if (commitOnly) return;

    const wantDropReturn = dragState.hasMoved && sr === null;
    if (wantDropReturn !== dragState.lastDropReturn) {
      dragState.lastDropReturn = wantDropReturn;
      dom.trayBand.classList.toggle('drop-return', wantDropReturn);
    }

    if (
      sr !== dragState.lastRenderedR ||
      sc !== dragState.lastRenderedC ||
      valid !== dragState.lastRenderedValid
    ) {
      dragState.lastRenderedR = sr;
      dragState.lastRenderedC = sc;
      dragState.lastRenderedValid = valid;
      renderArrowFootprint(sr, sc, valid);
    }
  }
}

function flushDragRaf() {
  dragRafId = 0;
  if (!dragState) return;
  applyDragMove(pendingMoveX, pendingMoveY, false);
}

function cleanupDrag(finished) {
  if (dragRafId) {
    cancelAnimationFrame(dragRafId);
    dragRafId = 0;
  }
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerCancel);
  dom.boardFrame.removeEventListener('lostpointercapture', onLostPointerCapture);

  if (finished.hasCapture) {
    tryReleasePointer(finished.captureEl, finished.pointerId);
  }

  dom.appRoot.classList.remove('is-dragging');
  dom.trayBand.classList.remove('drop-return');
  dom.dragGhost.style.display = 'none';
  clearFootprint();
}

function restoreSnapshot(snap) {
  if (!snap) return;
  if (snap.mode === 'switcheroo') {
    for (const item of snap.items) {
      const a = arrows[item.idx];
      if (!a) continue;
      a.placed = item.placed;
      a.r = item.r;
      a.c = item.c;
    }
    buildArrowsDOM();
  } else {
    for (const item of snap.items) {
      const s = scraps[item.idx];
      if (!s || s.pinned) continue;
      s.placed = item.placed;
      s.r = item.r;
      s.c = item.c;
      s.z = item.z;
    }
    renderPlacedScraps();
  }
  renderTray();
  updateActionBar();
}

function onPointerMove(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  pendingMoveX = e.clientX;
  pendingMoveY = e.clientY;
  if (!dragRafId) {
    dragRafId = requestAnimationFrame(flushDragRaf);
  }
}

function onPointerCancel(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  const finished = dragState;
  dragState = null;
  cleanupDrag(finished);
  restoreSnapshot(finished.beforeSnap);
}

function onLostPointerCapture(e) {
  if (!dragState || !dragState.hasCapture || e.pointerId !== dragState.pointerId) return;
  const finished = dragState;
  dragState = null;
  cleanupDrag(finished);
  restoreSnapshot(finished.beforeSnap);
}

function onPointerUp(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  // Compute final snapped coordinates synchronously (no extra SVG rebuild before cleanup)
  applyDragMove(e.clientX, e.clientY, true);

  const finished = dragState;
  dragState = null;
  cleanupDrag(finished);

  if (finished.kind === 'scrap') {
    const s = scraps[finished.idx];
    if (finished.valid && finished.snapR !== null && finished.snapC !== null) {
      s.placed = true;
      s.r = finished.snapR;
      s.c = finished.snapC;
      const gridAfter = getCurrentOpticsGrid();
      const createdOverlapPocket =
        (s.def.kind === 'red' || s.def.kind === 'blue') &&
        s.def.shape.some(([dr, dc]) => isOpaquePocket(gridAfter[s.r + dr][s.c + dc]));
      if (finished.hasMoved || !finished.fromBoard) {
        sound.playPlaceScrap(s.def.kind, createdOverlapPocket);
      }
    } else if (finished.snapR === null) {
      s.placed = false;
      sound.playReturn();
    }
    const afterSnap = capturePlacementSnapshot();
    if (!snapshotsEqual(finished.beforeSnap, afterSnap)) {
      pushUndoSnapshot(finished.beforeSnap);
    }
    renderPlacedScraps();
    renderTray();
    updateActionBar();
  } else {
    const a = arrows[finished.idx];
    if (finished.valid && finished.snapR !== null && finished.snapC !== null) {
      a.placed = true;
      a.r = finished.snapR;
      a.c = finished.snapC;
      if (finished.hasMoved || !finished.fromBoard) {
        sound.playPlaceArrow();
      }
    } else if (finished.snapR !== null && !finished.valid) {
      emitInvalidDropCue(finished.snapR, finished.snapC);
      sound.playInvalid();
      buildArrowsDOM();
      renderTray();
      setTrayFeedback('Arrows cannot start on walls or targets.', 'err');
      updateActionBar();
      return;
    } else if (finished.snapR === null) {
      a.placed = false;
      sound.playReturn();
    }
    const afterSnap = capturePlacementSnapshot();
    if (!snapshotsEqual(finished.beforeSnap, afterSnap)) {
      pushUndoSnapshot(finished.beforeSnap);
    }
    buildArrowsDOM();
    renderTray();
    updateActionBar();
  }
}

// =====================================================================
// PROGRESSIVE FIELD GUIDE (NO SPOILERS, ZERO SUBTITLES)
// =====================================================================
function getEntryUnlockLevel(entry) {
  if (entry.unlockLevelId) {
    const idx = LEVELS.findIndex((l) => l.id === entry.unlockLevelId);
    if (idx !== -1) return idx + 1;
  }
  if (entry.unlockChapter !== undefined) {
    const idx = LEVELS.findIndex((l) => (l.chapter ?? 1) === entry.unlockChapter);
    if (idx !== -1) return idx + 1;
  }
  return entry.unlockLevel ?? 1;
}

function openFieldGuide() {
  const unlockedLevel = getUnlockedLevelNumber();
  dom.rulesGrid.innerHTML = '';

  for (const entry of FIELD_GUIDE_ENTRIES) {
    const unlocked = unlockedLevel >= getEntryUnlockLevel(entry);
    const row = document.createElement('div');
    if (unlocked) {
      row.className = 'rule-row';
      const bulletsHtml = entry.bullets.map((b) => `<li>${b}</li>`).join('');
      row.innerHTML = `
        <div class="rule-icon" aria-hidden="true">${entry.icon}</div>
        <div class="rule-copy">
          <strong>${entry.title}</strong>
          <ul class="rule-bullets">${bulletsHtml}</ul>
        </div>
      `;
    } else {
      row.className = 'rule-row sealed';
      row.innerHTML = `
        <div class="rule-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#70695F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.7">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </div>
        <span class="sealed-label">${entry.sealedLabel}</span>
      `;
    }
    dom.rulesGrid.appendChild(row);
  }

  dom.rulesModal.hidden = false;
}

// =====================================================================
// ARCHIVAL PORTFOLIO INDEX DRAWER (CLEAN CHAPTER HEADINGS ONLY)
// =====================================================================
function resetProgressConfirmUI() {
  dom.btnResetProgress.hidden = false;
  dom.btnResetProgress.disabled = solvedIds.size === 0 && highestReachedIdx === 0;
  dom.resetConfirmRow.hidden = true;
}

function renderChapterDrawerContent() {
  dom.chapterList.innerHTML = '';
  resetProgressConfirmUI();

  const byChapter = new Map();
  LEVELS.forEach((lvl, idx) => {
    const ch = lvl.chapter ?? 1;
    if (!byChapter.has(ch)) byChapter.set(ch, []);
    byChapter.get(ch).push({ lvl, idx });
  });

  for (const [ch, entries] of byChapter.entries()) {
    const chapterName = CHAPTER_NAMES[ch] || `Chapter ${ch}`;
    const solvedInCh = entries.filter(({ lvl }) => solvedIds.has(lvl.id)).length;
    const isComplete = solvedInCh === entries.length;

    const card = document.createElement('section');
    card.className = 'chapter-card';

    const head = document.createElement('div');
    head.className = 'chapter-card-head';
    head.innerHTML = `
      <span class="chapter-title">${chapterName}</span>
      <span class="chapter-count${isComplete ? ' complete' : ''}">${solvedInCh} / ${entries.length}</span>
    `;
    card.appendChild(head);

    const list = document.createElement('div');
    list.className = 'chapter-levels';

    for (const { lvl, idx } of entries) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSolved = solvedIds.has(lvl.id);
      btn.className =
        'level-row-btn' +
        (idx === levelIdx ? ' current' : '') +
        (isSolved ? ' solved' : '');

      btn.innerHTML = `
        <span class="level-row-left">
          <span class="level-row-num">${idx + 1}.</span>
          <span class="level-row-title">${lvl.title}</span>
        </span>
        <span class="level-row-badges">
          ${isSolved ? '<span class="solved-check" aria-label="Sealed">✓</span>' : ''}
        </span>
      `;
      btn.addEventListener('click', () => {
        dom.levelModal.hidden = true;
        if (editorHooks?.onPickCampaignLevel) {
          editorHooks.onPickCampaignLevel(idx);
        } else {
          loadLevel(idx);
        }
      });
      list.appendChild(btn);
    }

    card.appendChild(list);
    dom.chapterList.appendChild(card);
  }
}

function openChapterDrawer() {
  renderChapterDrawerContent();
  dom.levelModal.hidden = false;
}

// =====================================================================
// WIRE CONTROLS & BOOTSTRAP
// =====================================================================
dom.btnPrev.addEventListener('click', () => {
  if (editorHooks?.onStepCampaignLevel) {
    editorHooks.onStepCampaignLevel(-1);
  } else if (levelIdx > 0) {
    loadLevel(levelIdx - 1);
  }
});

dom.btnNext.addEventListener('click', () => {
  if (editorHooks?.onStepCampaignLevel) {
    editorHooks.onStepCampaignLevel(1);
  } else if (levelIdx < LEVELS.length - 1) {
    loadLevel(levelIdx + 1);
  }
});

dom.btnLevelDrawer.addEventListener('click', openChapterDrawer);
dom.btnCloseLevels.addEventListener('click', () => {
  resetProgressConfirmUI();
  dom.levelModal.hidden = true;
});
dom.levelModal.addEventListener('click', (e) => {
  if (e.target === dom.levelModal) {
    resetProgressConfirmUI();
    dom.levelModal.hidden = true;
  }
});

dom.btnResetProgress.addEventListener('click', () => {
  if (solvedIds.size === 0 && highestReachedIdx === 0) return;
  dom.btnResetProgress.hidden = true;
  dom.resetConfirmRow.hidden = false;
});

dom.btnCancelResetProgress.addEventListener('click', () => {
  resetProgressConfirmUI();
});

dom.btnConfirmResetProgress.addEventListener('click', () => {
  solvedIds.clear();
  saveSolved();
  highestReachedIdx = levelIdx;
  saveHighestReached();
  sound.playReturn();
  renderChapterDrawerContent();
});

dom.btnRules.addEventListener('click', openFieldGuide);
dom.btnCloseRules.addEventListener('click', () => (dom.rulesModal.hidden = true));
dom.rulesModal.addEventListener('click', (e) => {
  if (e.target === dom.rulesModal) dom.rulesModal.hidden = true;
});

dom.btnSound.addEventListener('click', () => {
  sound.enabled = !sound.enabled;
  dom.btnSound.classList.toggle('muted', !sound.enabled);
  dom.iconSoundOn.hidden = !sound.enabled;
  dom.iconSoundOff.hidden = sound.enabled;
});

dom.btnSpeed.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEED_MODES.length;
  document.documentElement.style.setProperty('--tick-ms', `${getTickMs()}ms`);
  updateActionBar();
});

dom.btnUndo.addEventListener('click', performUndo);

dom.btnReset.addEventListener('click', () => {
  if (phase === 'RUNNING') return;
  resetLevelToInitial();
});

dom.btnBlink.addEventListener('click', startBlink);

dom.boardFrame.addEventListener('click', () => {
  if (phase === 'RUNNING') {
    skipActivePlayback();
  }
});

dom.btnClear.addEventListener('click', () => {
  if (phase === 'RUNNING') return;
  clearTrayFeedback();
  const lvl = getLevel();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();
  const beforeSnap = capturePlacementSnapshot();

  if (lvl.mode === 'switcheroo') {
    for (const a of arrows) a.placed = false;
    buildArrowsDOM();
  } else {
    for (const s of scraps) {
      if (!s.pinned) s.placed = false;
    }
    renderPlacedScraps();
  }

  const afterSnap = capturePlacementSnapshot();
  if (!snapshotsEqual(beforeSnap, afterSnap)) {
    pushUndoSnapshot(beforeSnap);
  }
  renderTray();
  updateActionBar();
  sound.playReturn();
});

dom.btnScrubPrev.addEventListener('click', () => {
  if (!timeline) return;
  scrubToTick(timeline.currentTick - 1);
});

dom.btnScrubNext.addEventListener('click', () => {
  if (!timeline) return;
  scrubToTick(timeline.currentTick + 1);
});

function tickFromScrubClientX(clientX, trackRect) {
  if (!timeline || !trackRect || trackRect.width <= 0) return 0;
  const pad = 10;
  const innerW = Math.max(1, trackRect.width - pad * 2);
  const ratio = clamp((clientX - (trackRect.left + pad)) / innerW, 0, 1);
  return Math.round(ratio * timeline.maxTick);
}

function onScrubPointerMove(e) {
  if (!scrubDragState || e.pointerId !== scrubDragState.pointerId || !timeline) return;
  scrubToTick(tickFromScrubClientX(e.clientX, scrubDragState.trackRect));
}

function onScrubPointerUp(e) {
  if (!scrubDragState || e.pointerId !== scrubDragState.pointerId) return;
  window.removeEventListener('pointermove', onScrubPointerMove);
  window.removeEventListener('pointerup', onScrubPointerUp);
  window.removeEventListener('pointercancel', onScrubPointerUp);
  scrubDragState = null;
}

dom.scrubTrack.addEventListener('pointerdown', (e) => {
  if (!timeline || timeline.maxTick <= 0) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  const trackRect = dom.scrubTrack.getBoundingClientRect();
  scrubDragState = { pointerId: e.pointerId, trackRect };
  tryCapturePointer(dom.scrubTrack, e.pointerId);
  scrubToTick(tickFromScrubClientX(e.clientX, trackRect));
  window.addEventListener('pointermove', onScrubPointerMove);
  window.addEventListener('pointerup', onScrubPointerUp);
  window.addEventListener('pointercancel', onScrubPointerUp);
});

dom.scrubTrack.addEventListener('keydown', (e) => {
  if (!timeline) return;
  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    scrubToTick(timeline.currentTick - 1);
  } else if (e.key === 'ArrowRight') {
    e.preventDefault();
    scrubToTick(timeline.currentTick + 1);
  }
});

dom.btnTabB1.addEventListener('click', () => switchToBlinkTab(1));
dom.btnTabB2.addEventListener('click', () => switchToBlinkTab(2));

dom.btnSolvedRewind.addEventListener('click', () => {
  rewindToSetup(false, false);
});

dom.btnSolvedChapters.addEventListener('click', () => {
  openChapterDrawer();
});

dom.btnSolvedNext.addEventListener('click', () => {
  if (overrideLevel && editorHooks?.onSolvedBackToEdit) {
    editorHooks.onSolvedBackToEdit();
    return;
  }
  const activeSolvedCount = LEVELS.filter((l) => solvedIds.has(l.id)).length;
  const isPortfolioComplete = LEVELS.length > 0 && activeSolvedCount === LEVELS.length;
  if (isPortfolioComplete) {
    loadLevel(levelIdx);
    return;
  }
  if (levelIdx < LEVELS.length - 1) {
    loadLevel(levelIdx + 1);
    return;
  }
  const nextUnsolved = findNextUnsolvedIdx(levelIdx);
  if (nextUnsolved !== -1) loadLevel(nextUnsolved);
  else loadLevel(levelIdx);
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    if (editorMode || dragState) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (!dom.levelModal.hidden || !dom.rulesModal.hidden) return;
    e.preventDefault();
    performUndo();
  }
});

window.addEventListener('resize', () => {
  if (LEVELS.length > 0 || overrideLevel) {
    renderPlacedScraps();
    if (dragState) refreshDragRects(dragState);
  }
});

// =====================================================================
// DYNAMIC EDITOR BRIDGE (LOADED STRICTLY WHEN ?editor=1 IS PRESENT)
// =====================================================================
function cloneData(obj) {
  return typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));
}

function loadCustomLevel(levelObj, { isEditMode = false, headerNum = null, campaignIdx = null } = {}) {
  cancelActiveDragIfAny();
  stopSim();
  clearTimeline();
  phase = 'SETUP';
  trayFeedback = null;
  dom.trayNotice.hidden = true;
  dom.trayNotice.textContent = '';
  dom.solvedStrip.hidden = true;
  dom.trayBand.hidden = false;
  dom.actionBar.hidden = false;

  overrideLevel = cloneData(levelObj);
  overrideHeaderNum = headerNum;
  editorMode = Boolean(isEditMode);
  if (Number.isInteger(campaignIdx) && campaignIdx >= 0 && campaignIdx < LEVELS.length) {
    levelIdx = campaignIdx;
  }

  currentBlink = 1;
  blinkStartArrows = null;
  pendingBlinkTransition = false;
  savedBlinkLayouts = [null, null];
  lastRunB1Placements = null;
  blink1EndArrows = null;
  undoStack = [];
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  clearFootprint();

  const lvl = getLevel();
  const isSwitch = (lvl.mode || 'standard') === 'switcheroo';
  scraps = (lvl.scraps || []).map((def, i) => {
    const pinnedValid =
      isSwitch &&
      Array.isArray(def.pinnedAt) &&
      def.pinnedAt.length === 2 &&
      isValidScrapPlacement(lvl.rows, lvl.cols, def, def.pinnedAt);
    return {
      idx: i,
      def,
      placed: pinnedValid,
      pinned: pinnedValid,
      r: pinnedValid ? def.pinnedAt[0] : 0,
      c: pinnedValid ? def.pinnedAt[1] : 0,
      z: ++zCounter,
    };
  });

  resetArrowsToStart();
  renderHeader();
  renderBaseGrid();
  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
}

function applySolutionPreview(levelObj, solution, { blinkIndex = 0, isEditMode = false, headerNum = null } = {}) {
  loadCustomLevel(levelObj, { isEditMode, headerNum });
  if (!solution) return;

  const lvl = getLevel();
  const mode = lvl.mode || 'standard';

  if (mode === 'switcheroo') {
    const solArrows = solution.placedArrows || [];
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      const match = solArrows[i] || solArrows.find((pa) => pa.id === a.id);
      if (match) {
        a.placed = true;
        a.r = match.r;
        a.c = match.c;
        a.dir = match.dir;
        a.rotDeg = DIR_DEG[match.dir];
        a.startR = match.r;
        a.startC = match.c;
        a.startDir = match.dir;
      }
    }
    buildArrowsDOM();
    renderPlacedScraps();
    renderTray();
    updateActionBar();
    return;
  }

  const bpList = solution.blinkPlacements || [];
  if (bpList.length === 0) return;
  const clampedBlink = Math.max(0, Math.min(blinkIndex, bpList.length - 1));

  if (clampedBlink > 0) {
    let curArrows = arrows.map((a) => ({
      id: a.id,
      r: a.r,
      c: a.c,
      dir: a.dir,
      turn: a.turn,
      color: a.color,
    }));
    for (let b = 0; b < clampedBlink; b++) {
      const sim = simulateBlink(lvl, curArrows, bpList[b], { recordFrames: false });
      curArrows = sim.finalArrows;
    }
    arrows = curArrows.map((a, idx) => ({
      idx,
      id: a.id,
      r: a.r,
      c: a.c,
      dir: a.dir,
      rotDeg: DIR_DEG[a.dir],
      turn: a.turn || 'CW',
      color: a.color || 'black',
      placed: true,
      draggable: false,
      failed: false,
    }));
    currentBlink = clampedBlink + 1;
    blinkStartArrows = arrows.map((a) => ({ ...a, failed: false }));
  }

  const anchors = bpList[clampedBlink] || [];
  for (let i = 0; i < scraps.length; i++) {
    const anchor = anchors[i];
    if (Array.isArray(anchor)) {
      scraps[i].placed = true;
      scraps[i].r = anchor[0];
      scraps[i].c = anchor[1];
      scraps[i].z = ++zCounter;
    } else if (!scraps[i].pinned) {
      scraps[i].placed = false;
    }
  }

  buildArrowsDOM();
  renderPlacedScraps();
  renderTray();
  updateActionBar();
}

function buildEditorAppApi() {
  return {
    dom,
    sound,
    CHAPTER_NAMES,
    getCampaignLevels: () => LEVELS.map((l) => cloneData(l)),
    getCampaignIndex: () => levelIdx,
    getActiveLevel: () => cloneData(getLevel()),
    getPhase: () => phase,
    setHooks: (hooks) => {
      editorHooks = hooks;
    },
    loadCustomLevel,
    applySolutionPreview,
    renderPlacedScraps,
    renderScrapFootprint,
    clearFootprint,
    startBlink,
    stopSim,
  };
}

function loadEditorStylesheet() {
  return new Promise((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = './src/ui/editor.css?v=12';
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });
}

async function init() {
  const resp = await fetch('./src/levels/campaign.json?v=12');
  LEVELS = await resp.json();

  const params = new URLSearchParams(window.location.search);
  const param = params.get('level');
  let startIdx = 0;
  if (param) {
    const byId = LEVELS.findIndex((l) => l.id === param);
    if (byId !== -1) {
      startIdx = byId;
    } else {
      const asNum = Number(param);
      if (Number.isInteger(asNum) && asNum >= 1 && asNum <= LEVELS.length) {
        startIdx = asNum - 1;
      }
    }
  }

  if (IS_EDITOR_QUERY) {
    await loadEditorStylesheet();
    const appApi = buildEditorAppApi();
    window.__BLINK_APP__ = appApi;
    const { initEditor } = await import('./editor.js?v=12');
    await initEditor(appApi, { initialCampaignIdx: startIdx });
    return;
  }

  loadLevel(startIdx);
}

init();
