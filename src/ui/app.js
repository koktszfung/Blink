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
} from '../engine.js?v=7';
import {
  DIR_DEG,
  INK_HEX,
  arrowGlyphMarkup,
  createScrapSVG,
  humanScrapLabel,
  scrapBounds,
  shapeToSvgPath,
  svgEl,
} from './render.js?v=7';
import { SoundEngine } from './sound.js?v=7';

const STORAGE_KEY = 'blink_solved_ids_v1';
const HIGHEST_KEY = 'blink_highest_reached_v1';
const TOUCH_DRAG_OFFSET_Y = 48;

const SPEED_MODES = [
  { label: '1×', ms: 230 },
  { label: '2×', ms: 115 },
  { label: '0.5×', ms: 460 },
];

const CHAPTER_META = {
  1: {
    name: 'Ch. 1 — Shadows',
    cue: 'Covered ink wakes. Light is your brake. Scraps may overlap.',
  },
  2: {
    name: 'Ch. 2 — Switcheroo',
    cue: 'Scraps are pinned. Place the arrows.',
  },
  3: {
    name: 'Ch. 3 — Hook & Turn',
    cue: 'Arrows turn 90° toward their barb.',
  },
  4: {
    name: 'Ch. 4 — Optics',
    cue: 'Matching ink vanishes under gel. Red + Blue overlap goes dark.',
  },
  5: {
    name: 'Ch. 5 — Double Blink',
    cue: 'Two blinks. Positions carry over.',
  },
};

/**
 * Progressive Field Guide entries (1-based unlockLevel, verified verbatim against src/engine.js).
 * Locked entries render only their redacted placeholder without naming the mechanic.
 */
const FIELD_GUIDE_ENTRIES = [
  {
    unlockLevel: 1,
    sealedLabel: 'Chapter I — Sealed',
    title: 'Shadows',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="3" y="7" width="18" height="14" rx="2" fill="#FCF8F0" stroke="#ABA08C" stroke-width="1.5" />
        <rect x="13" y="14" width="18" height="14" rx="2" fill="#FCF8F0" stroke="#ABA08C" stroke-width="1.5" stroke-dasharray="3 2" />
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
    unlockLevel: 4,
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
      '<strong>Walls &amp; Frozen Statues:</strong> Moving into a wall or a frozen arrow blocks the step and rotates the arrow 90° toward its barb.',
      '<strong>Contested Cell:</strong> If 2+ awake arrows target the exact same open cell on the same tick, all of them clash in place and rotate 90° toward their barbs (regardless of color).',
      '<strong>Head-On Swap:</strong> If 2 awake arrows try to exchange cells on the same tick, both clash in place and rotate 90° toward their barbs (regardless of color).',
      '<strong>Following / Vacating:</strong> Moving into a cell that another arrow successfully vacates on the same tick is legal (regardless of color). If the leading arrow turns instead of moving, the trailing arrow is chain-blocked and also turns.',
      '<strong>Infinite Loops:</strong> If arrows enter a repeating cycle, the Blink stops automatically (“The ink loops — rewind and rearrange.”).',
    ],
  },
  {
    unlockLevel: 6,
    sealedLabel: 'Chapter II — Sealed',
    title: 'Switcheroo',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="5" y="7" width="26" height="22" rx="2" fill="#FCF8F0" stroke="#ABA08C" stroke-width="1.5" />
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
    unlockLevel: 11,
    sealedLabel: 'Chapter III — Sealed',
    title: 'Hook & Turn',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32" fill="none">
        <path d="M 11 7 L 6.5 14.5 L 11 12.8 L 15.5 14.5 Z" fill="#24211E" />
        <path d="M 9.8 12.5 L 12.2 12.5 L 11.6 27 L 10.4 27 Z" fill="#24211E" />
        <path d="M 12 18 C 16.5 18 17.8 20.5 16.5 24" stroke="#24211E" stroke-width="2.1" stroke-linecap="round" />
        <path d="M 25 7 L 20.5 14.5 L 25 12.8 L 29.5 14.5 Z" fill="#24211E" />
        <path d="M 23.8 12.5 L 26.2 12.5 L 25.6 27 L 24.4 27 Z" fill="#24211E" />
        <path d="M 24 18 C 19.5 18 18.2 20.5 19.5 24" stroke="#24211E" stroke-width="2.1" stroke-linecap="round" />
      </svg>
    `,
    bullets: [
      '<strong>CW vs. CCW Barbs:</strong> Each arrow rotates 90° toward its curved side-hook—right-side hook turns clockwise (CW), left-side hook turns counter-clockwise (CCW).',
      '<strong>Parallel Clashes:</strong> When a CW arrow and a CCW arrow clash head-on, both turn into the same heading.',
    ],
  },
  {
    unlockLevel: 15,
    sealedLabel: 'Chapter IV — Sealed',
    title: 'Optics',
    icon: `
      <svg viewBox="0 0 36 36" width="32" height="32">
        <rect x="4" y="8" width="17" height="17" rx="2" fill="rgba(209,59,46,0.45)" stroke="#B0281D" stroke-width="1.3" />
        <rect x="15" y="11" width="17" height="17" rx="2" fill="rgba(29,99,168,0.45)" stroke="#144A84" stroke-width="1.3" />
        <rect x="15" y="11" width="6" height="14" fill="rgba(43,30,56,0.68)" />
      </svg>
    `,
    bullets: [
      '<strong>Color Filtering:</strong> Red gel hides Red ink (Blue &amp; Charcoal stay frozen). Blue gel hides Blue ink (Red &amp; Charcoal stay frozen).',
      '<strong>Opaque Pocket:</strong> Overlapping Red + Blue gels creates an opaque dark zone that hides all colors, including Charcoal.',
    ],
  },
  {
    unlockLevel: 20,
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
  modePill: document.getElementById('modePill'),
  blinkPill: document.getElementById('blinkPill'),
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
  statusMsg: document.getElementById('statusMsg'),
  tickBadge: document.getElementById('tickBadge'),
  boardFrame: document.getElementById('boardFrame'),
  svgBase: document.getElementById('svgBase'),
  svgTrails: document.getElementById('svgTrails'),
  svgOverlap: document.getElementById('svgOverlap'),
  layerScraps: document.getElementById('layerScraps'),
  svgScrapGrid: document.getElementById('svgScrapGrid'),
  svgGhostOverlay: document.getElementById('svgGhostOverlay'),
  layerArrows: document.getElementById('layerArrows'),
  svgFootprint: document.getElementById('svgFootprint'),
  svgFx: document.getElementById('svgFx'),
  trayMetaRow: document.getElementById('trayMetaRow'),
  placedPills: document.getElementById('placedPills'),
  btnUndo: document.getElementById('btnUndo'),
  scrapTray: document.getElementById('scrapTray'),
  solvedStrip: document.getElementById('solvedStrip'),
  solvedEyebrow: document.getElementById('solvedEyebrow'),
  solvedTitle: document.getElementById('solvedTitle'),
  solvedSubtitle: document.getElementById('solvedSubtitle'),
  btnSolvedRewind: document.getElementById('btnSolvedRewind'),
  btnSolvedChapters: document.getElementById('btnSolvedChapters'),
  btnSolvedNext: document.getElementById('btnSolvedNext'),
  actionBar: document.getElementById('actionBar'),
  dragGhost: document.getElementById('dragGhost'),
  btnReset: document.getElementById('btnReset'),
  btnBlink: document.getElementById('btnBlink'),
  btnClear: document.getElementById('btnClear'),
  levelModal: document.getElementById('levelModal'),
  drawerSubtitle: document.getElementById('drawerSubtitle'),
  chapterList: document.getElementById('chapterList'),
  btnCloseLevels: document.getElementById('btnCloseLevels'),
  btnResetProgress: document.getElementById('btnResetProgress'),
  resetConfirmRow: document.getElementById('resetConfirmRow'),
  btnConfirmResetProgress: document.getElementById('btnConfirmResetProgress'),
  btnCancelResetProgress: document.getElementById('btnCancelResetProgress'),
  rulesModal: document.getElementById('rulesModal'),
  guideSubtitle: document.getElementById('guideSubtitle'),
  rulesGrid: document.getElementById('rulesGrid'),
  btnCloseRules: document.getElementById('btnCloseRules'),
};

let LEVELS = [];
let levelIdx = 0;
let lastChapter = null;
let showingChapterCue = false;
let speedIdx = 0; // 0 = 1x, 1 = 2x, 2 = 0.5x
// phase: 'SETUP' | 'RUNNING' | 'AFTER' | 'SOLVED'
let phase = 'SETUP';
let currentBlink = 1;
let blinkStartArrows = null;
let pendingBlinkTransition = false;
let simTimer = null;
let activePlayback = null; // { sim, frames, fIdx, finalize, totalBlinks } for instant Skip
let zCounter = 10;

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
  return Math.min(LEVELS.length || 24, unlockedIdx + 1);
}

function getLevel() {
  return LEVELS[levelIdx];
}

function getTickMs() {
  return SPEED_MODES[speedIdx].ms;
}

function setStatus(text, tone = '') {
  dom.statusMsg.textContent = text;
  dom.statusMsg.className = 'status-msg' + (tone ? ` ${tone}` : '');
}

function dismissChapterCue() {
  showingChapterCue = false;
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
  dismissChapterCue();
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
    updatePlanningStatus(getCurrentOpticsGrid());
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
  dom.levelNumText.textContent = `${levelIdx + 1}/${LEVELS.length}`;
  dom.levelNameText.textContent = lvl.title;
  dom.btnPrev.disabled = levelIdx === 0;
  dom.btnNext.disabled = levelIdx === LEVELS.length - 1;
  dom.modePill.hidden = lvl.mode !== 'switcheroo';

  const url = new URL(window.location.href);
  url.searchParams.set('level', lvl.id);
  window.history.replaceState({}, '', url);
}

function renderBaseGrid() {
  const lvl = getLevel();
  const { rows, cols } = lvl;
  dom.boardFrame.style.aspectRatio = `${cols} / ${rows}`;
  dom.svgBase.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgTrails.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgOverlap.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgScrapGrid.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgGhostOverlay.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgFootprint.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgFx.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
  dom.svgBase.innerHTML = '';

  // Darkened contrast grid hairlines (#C4B8A5)
  for (let r = 1; r < rows; r++) {
    svgEl('line', { x1: 0, y1: r, x2: cols, y2: r, stroke: '#C4B8A5', 'stroke-width': 0.028 }, dom.svgBase);
  }
  for (let c = 1; c < cols; c++) {
    svgEl('line', { x1: c, y1: 0, x2: c, y2: rows, stroke: '#C4B8A5', 'stroke-width': 0.028 }, dom.svgBase);
  }

  // Uncovered walls: full dark ink contrast
  for (const [wr, wc] of lvl.walls || []) {
    svgEl(
      'rect',
      {
        x: wc + 0.06,
        y: wr + 0.06,
        width: 0.88,
        height: 0.88,
        rx: 0.1,
        fill: '#201D1A',
      },
      dom.svgBase
    );
  }

  // Darkened contrast unlabeled target rings (crisp on cream paper in bright light)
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
 * Render subtle cell grid lines & crisp corner ticks ABOVE scrap fills so exact cell
 * boundaries remain effortless to read under large opaque & pinned Switcheroo scraps.
 */
function renderScrapGrid(grid) {
  const lvl = getLevel();
  dom.svgScrapGrid.innerHTML = '';
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';
  if (vellum) return;

  const { rows, cols } = lvl;
  // Horizontal segments between covered cells
  for (let r = 1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r - 1][c].scrapCount > 0 || grid[r][c].scrapCount > 0) {
        const isDark = isOpaquePocket(grid[r - 1][c]) && isOpaquePocket(grid[r][c]);
        svgEl(
          'line',
          {
            x1: c,
            y1: r,
            x2: c + 1,
            y2: r,
            stroke: isDark ? 'rgba(252, 248, 240, 0.24)' : 'rgba(36, 33, 30, 0.16)',
            'stroke-width': 0.024,
          },
          dom.svgScrapGrid
        );
      }
    }
  }
  // Vertical segments between covered cells
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (grid[r][c - 1].scrapCount > 0 || grid[r][c].scrapCount > 0) {
        const isDark = isOpaquePocket(grid[r][c - 1]) && isOpaquePocket(grid[r][c]);
        svgEl(
          'line',
          {
            x1: c,
            y1: r,
            x2: c,
            y2: r + 1,
            stroke: isDark ? 'rgba(252, 248, 240, 0.24)' : 'rgba(36, 33, 30, 0.16)',
            'stroke-width': 0.024,
          },
          dom.svgScrapGrid
        );
      }
    }
  }

  // Subtle corner ticks at interior intersections covered by scraps
  for (let r = 1; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      const coveredAround =
        grid[r - 1][c - 1].scrapCount > 0 ||
        grid[r - 1][c].scrapCount > 0 ||
        grid[r][c - 1].scrapCount > 0 ||
        grid[r][c].scrapCount > 0;
      if (!coveredAround) continue;
      svgEl('circle', { cx: c, cy: r, r: 0.032, fill: 'rgba(36, 33, 30, 0.22)' }, dom.svgScrapGrid);
    }
  }
}

/**
 * Render ghosted overlays ABOVE scraps for:
 * 1. Covered walls ("black blocks") — whenever covered by ANY scrap (scrapCount > 0)
 * 2. Covered targets (◎) — whenever covered by an opaque scrap or dark plum Red+Blue overlap
 */
function renderGhostOverlay(grid) {
  const lvl = getLevel();
  dom.svgGhostOverlay.innerHTML = '';
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';
  if (vellum) return;

  // 1. Covered Walls (muted charcoal silhouette + crisp inner border & subtle diagonal hatch)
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
          rx: 0.1,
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
          rx: 0.06,
          fill: 'url(#ghostWallHatch)',
          stroke: isPlum ? 'rgba(252, 248, 240, 0.28)' : 'rgba(36, 33, 30, 0.26)',
          'stroke-width': 0.022,
        },
        dom.svgGhostOverlay
      );
    }
  }

  // 2. Covered Targets (ghosted dashed double ring above opaque scraps & plum pockets)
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
            x: c + 0.03,
            y: r + 0.03,
            width: 0.94,
            height: 0.94,
            rx: 0.06,
            fill: vellum ? 'rgba(43, 30, 56, 0.14)' : 'rgba(43, 30, 56, 0.36)',
            stroke: 'rgba(43, 30, 56, 0.55)',
            'stroke-width': 0.03,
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
  const rect = dom.boardFrame.getBoundingClientRect();
  const cellPx = rect.width > 0 ? rect.width / lvl.cols : 64;
  const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

  dom.layerScraps.innerHTML = '';

  const placed = scraps.filter((s) => s.placed).sort((a, b) => a.z - b.z);
  for (const s of placed) {
    const el = document.createElement('div');
    const isGel = s.def.kind === 'red' || s.def.kind === 'blue';
    el.className =
      'placed-scrap ' +
      (isGel ? 'gel-scrap' : 'opaque-scrap') +
      (s.pinned ? ' pinned' : '') +
      (vellum ? ' vellum' : '') +
      (dragState && dragState.kind === 'scrap' && dragState.idx === s.idx ? ' dragging-source' : '');

    el.style.left = `${(s.c / lvl.cols) * 100}%`;
    el.style.top = `${(s.r / lvl.rows) * 100}%`;
    el.style.zIndex = String(s.z);
    el.style.transform = 'translate(-2px, -2px)';

    const svg = createScrapSVG(s.def, cellPx, `${lvl.id}_${s.idx}_${s.z}`, {
      vellum,
      pinned: s.pinned,
    });
    el.appendChild(svg);

    if (!s.pinned && !vellum) {
      el.addEventListener('pointerdown', (e) => handleBoardScrapPointerDown(e, s.idx));
    }

    dom.layerScraps.appendChild(el);
  }

  renderPlacedPills();
  const grid = getCurrentOpticsGrid(dragState);
  renderOverlapLayer(grid);
  updateArrowsDOM(false, grid);
  updatePlanningStatus(grid);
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
    btn.className = 'scrap-pill' + (s.z === maxZ ? ' topmost' : '');
    const swatch =
      s.def.kind === 'red' ? '#D13B2E' : s.def.kind === 'blue' ? '#1D63A8' : '#FCF8F0';
    btn.innerHTML = `<span class="pill-swatch" style="background:${swatch};"></span><span>${humanScrapLabel(s.def)}</span>`;
    btn.addEventListener('click', () => {
      dismissChapterCue();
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

    if (a.draggable) {
      node.addEventListener('pointerdown', (e) => {
        if (phase !== 'SETUP') return;
        startArrowDrag(e, a.idx);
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

    const hidden =
      a.r >= 0 && a.r < lvl.rows && a.c >= 0 && a.c < lvl.cols
        ? isArrowHidden(grid[Math.round(a.r)][Math.round(a.c)], a.color)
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
      const hint = document.createElement('span');
      hint.className = 'tray-empty-hint';
      hint.textContent = 'Drag an arrow off the board to return it';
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

      item.addEventListener('pointerdown', (e) => startArrowDrag(e, a.idx));
      dom.scrapTray.appendChild(item);
    }
    return;
  }

  const unplaced = scraps.filter((s) => !s.placed);
  if (unplaced.length === 0) {
    const hint = document.createElement('span');
    hint.className = 'tray-empty-hint';
    hint.textContent = 'Drag a scrap off the board to return it';
    dom.scrapTray.appendChild(hint);
    return;
  }

  for (const s of unplaced) {
    const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
    const cellPx = Math.min(20, Math.floor(48 / hCells), Math.floor(84 / wCells));
    const item = document.createElement('div');
    item.className = 'tray-item';
    item.appendChild(createScrapSVG(s.def, cellPx, `tray_${s.idx}`));

    const lbl = document.createElement('span');
    lbl.className = 'tray-item-label';
    lbl.textContent = humanScrapLabel(s.def);
    item.appendChild(lbl);

    item.addEventListener('pointerdown', (e) => startScrapDrag(e, s.idx));
    dom.scrapTray.appendChild(item);
  }
}

function updatePlanningStatus(grid) {
  if (phase !== 'SETUP') return;
  if (pendingBlinkTransition) return;

  const lvl = getLevel();
  if (showingChapterCue) {
    const meta = CHAPTER_META[lvl.chapter];
    if (meta) {
      setStatus(meta.cue, 'cue');
      return;
    }
  }

  const ready = allTrayItemsPlaced();
  if (!ready) {
    const remaining =
      lvl.mode === 'switcheroo'
        ? arrows.filter((a) => !a.placed).length
        : scraps.filter((s) => !s.placed).length;
    const noun = lvl.mode === 'switcheroo' ? (remaining === 1 ? 'arrow' : 'arrows') : remaining === 1 ? 'scrap' : 'scraps';
    setStatus(`Place ${remaining} remaining ${noun} to Blink.`);
    return;
  }

  const placedArrows = arrows.filter((a) => a.placed);
  let awakeCount = 0;
  for (const a of placedArrows) {
    if (isArrowHidden(grid[a.r][a.c], a.color)) awakeCount++;
  }
  const frozenCount = placedArrows.length - awakeCount;
  setStatus(`${awakeCount} hidden (awake) · ${frozenCount} visible (frozen)`);
}

function updateActionBar() {
  const lvl = getLevel();
  const totalBlinks = lvl.blinks || 1;
  const anyPlaced =
    lvl.mode === 'switcheroo'
      ? arrows.some((a) => a.placed)
      : scraps.some((s) => s.placed && !s.pinned);

  dom.blinkPill.hidden = totalBlinks <= 1;
  if (totalBlinks > 1) {
    dom.blinkPill.textContent = `BLINK ${currentBlink} / ${totalBlinks}`;
  }

  dom.boardFrame.classList.toggle('running-skippable', phase === 'RUNNING');

  const isSolved = phase === 'SOLVED';
  dom.trayMetaRow.hidden = isSolved;
  dom.scrapTray.hidden = isSolved;
  dom.solvedStrip.hidden = !isSolved;
  dom.actionBar.hidden = isSolved;

  dom.btnUndo.disabled = phase === 'RUNNING' || undoStack.length === 0;

  const isUntouched = currentBlink === 1 && phase === 'SETUP' && !anyPlaced;
  dom.btnReset.disabled = phase === 'RUNNING' || isUntouched;
  dom.btnClear.disabled = !anyPlaced || phase === 'RUNNING';

  const sp = SPEED_MODES[speedIdx];
  dom.btnSpeed.textContent = sp.label;
  dom.btnSpeed.classList.toggle('active-speed', speedIdx !== 0);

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
    const isFinalLevel = levelIdx === LEVELS.length - 1;
    if (isFinalLevel) {
      dom.solvedEyebrow.textContent = 'PORTFOLIO SEALED';
      dom.solvedTitle.textContent = `${solvedIds.size} / ${LEVELS.length}`;
      dom.solvedSubtitle.textContent = 'Every board in the portfolio can be replayed anytime.';
      dom.solvedSubtitle.hidden = false;
      dom.btnSolvedChapters.hidden = false;
      dom.btnSolvedNext.textContent = 'Replay';
    } else {
      dom.solvedEyebrow.textContent = 'SEALED';
      dom.solvedTitle.textContent = lvl.title;
      dom.solvedSubtitle.hidden = true;
      dom.btnSolvedChapters.hidden = true;
      dom.btnSolvedNext.textContent = 'Next Level →';
    }
  }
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

function clearPendingBlinkTransition() {
  if (!pendingBlinkTransition) return;
  pendingBlinkTransition = false;
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  dom.tickBadge.textContent = '';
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
  const lvl = getLevel();
  phase = 'SETUP';
  pendingBlinkTransition = false;
  dom.tickBadge.textContent = '';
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
  updateActionBar();
  if (!silent) sound.swish(1200, 0.045, 0.025);
}

function resetLevelToInitial() {
  stopSim();
  dismissChapterCue();
  phase = 'SETUP';
  currentBlink = 1;
  blinkStartArrows = null;
  pendingBlinkTransition = false;
  undoStack = [];
  dom.tickBadge.textContent = '';
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  dom.svgFootprint.innerHTML = '';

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
  // Synchronously clear all solve/sim state BEFORE rendering next level (zero overlay bleed)
  stopSim();
  phase = 'SETUP';
  dom.solvedStrip.hidden = true;
  dom.trayMetaRow.hidden = false;
  dom.scrapTray.hidden = false;
  dom.actionBar.hidden = false;

  levelIdx = idx;
  if (idx > highestReachedIdx) {
    highestReachedIdx = idx;
    saveHighestReached();
  }

  currentBlink = 1;
  blinkStartArrows = null;
  pendingBlinkTransition = false;
  undoStack = [];
  dom.tickBadge.textContent = '';
  dom.svgTrails.innerHTML = '';
  dom.svgFx.innerHTML = '';
  dom.svgFootprint.innerHTML = '';

  const lvl = getLevel();
  const isFirstInChapter = idx === 0 || LEVELS[idx - 1].chapter !== lvl.chapter;
  showingChapterCue = isFirstInChapter || lastChapter !== lvl.chapter;
  lastChapter = lvl.chapter;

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
  svgEl(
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
// BLINK PLAYBACK (DRIVEN DIRECTLY BY src/engine.js) + SKIP SUPPORT
// =====================================================================
function applyFrameToState(frame, lvl, { emitAudioFx = true } = {}) {
  if (frame.status === 'OFF_BOARD') {
    for (const oob of frame.offBoard) {
      const a = arrows.find((x) => x.id === oob.id);
      if (a) {
        const stepR = oob.from[0] + (oob.to[0] - oob.from[0]) * 0.52;
        const stepC = oob.from[1] + (oob.to[1] - oob.from[1]) * 0.52;
        addTrail(oob.from[0], oob.from[1], stepR, stepC, a.color);
        a.r = stepR;
        a.c = stepC;
        a.failed = true;
        emitClashMark(
          Math.max(0.15, Math.min(lvl.rows - 0.15, stepR)),
          Math.max(0.15, Math.min(lvl.cols - 0.15, stepC))
        );
      }
    }
    if (emitAudioFx) sound.bumpTap();
    return;
  }

  if (emitAudioFx) {
    for (const [br, bc] of frame.bumps) emitBump(br, bc);
    for (const [fr, fc] of frame.freezes) emitFreezeRing(fr, fc);
  }
  for (const [cr, cc] of frame.clashes) emitClashMark(cr, cc);

  let anyMoved = false;
  for (const act of frame.actions) {
    const a = arrows.find((x) => x.id === act.id);
    if (!a) continue;
    if (act.action === 'MOVE') {
      addTrail(act.from[0], act.from[1], act.to[0], act.to[1], a.color);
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
    dom.tickBadge.textContent = pb.totalBlinks > 1 ? `B${currentBlink} · T${frame.tick}` : `Tick ${frame.tick}`;
    applyFrameToState(frame, lvl, { emitAudioFx: false });
  }
  updateArrowsDOM(false);
  pb.finalize();
}

function startBlink() {
  dismissChapterCue();
  if (phase === 'RUNNING') {
    skipActivePlayback();
    return;
  }
  if (phase !== 'SETUP') {
    rewindToSetup(false, false);
    return;
  }
  if (!allTrayItemsPlaced()) return;

  pendingBlinkTransition = false;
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
  dom.tickBadge.textContent = totalBlinks > 1 ? `B${currentBlink} · T0` : 'Tick 0';
  setStatus('Blinking… (tap board to skip)');
  renderPlacedScraps();
  updateArrowsDOM(false);
  updateActionBar();
  sound.swish(1450, 0.05, 0.028);

  const frames = sim.frames || [];

  const finalize = () => {
    activePlayback = null;
    if (sim.status === 'OFF_BOARD') {
      phase = 'AFTER';
      setStatus('Arrow walked off the edge.', 'err');
      updateActionBar();
      return;
    }
    if (sim.status === 'LOOP') {
      phase = 'AFTER';
      setStatus('The ink loops — rewind and rearrange.', 'err');
      updateActionBar();
      return;
    }

    if (currentBlink < totalBlinks) {
      blinkStartArrows = arrows.map((a) => ({ ...a, failed: false }));
      currentBlink++;
      undoStack = [];
      phase = 'SETUP';
      pendingBlinkTransition = true;
      setStatus(`Blink ${currentBlink - 1} settled — rearrange for Blink ${currentBlink}.`);
      renderPlacedScraps();
      updateActionBar();
      return;
    }

    if (sim.won) {
      phase = 'SOLVED';
      solvedIds.add(lvl.id);
      saveSolved();
      if (levelIdx + 1 > highestReachedIdx && levelIdx + 1 < LEVELS.length) {
        highestReachedIdx = levelIdx + 1;
        saveHighestReached();
      }
      setStatus('All targets sealed.', 'ok');
      sound.solveChord();
    } else {
      phase = 'AFTER';
      setStatus(`${sim.filledTargets} of ${sim.totalTargets} targets sealed.`, 'err');
    }
    updateActionBar();
  };

  activePlayback = { sim, frames, fIdx: 0, finalize, totalBlinks };

  const playNextFrame = () => {
    if (phase !== 'RUNNING' || !activePlayback) return;
    if (activePlayback.fIdx >= frames.length) {
      finalize();
      return;
    }

    const frame = frames[activePlayback.fIdx++];
    dom.tickBadge.textContent = totalBlinks > 1 ? `B${currentBlink} · T${frame.tick}` : `Tick ${frame.tick}`;
    applyFrameToState(frame, lvl, { emitAudioFx: true });
    updateArrowsDOM(true);

    if (frame.status === 'OFF_BOARD') {
      simTimer = setTimeout(finalize, getTickMs());
      return;
    }
    simTimer = setTimeout(playNextFrame, getTickMs());
  };

  simTimer = setTimeout(playNextFrame, 100);
}

// =====================================================================
// POINTER-EVENT DRAGGING (48px TOUCH OFFSET + TOPMOST PICKUP)
// =====================================================================
function renderScrapFootprint(def, sr, sc, valid) {
  dom.svgFootprint.innerHTML = '';
  if (sr === null || sc === null) return;
  const stroke = valid
    ? def.kind === 'red'
      ? '#D13B2E'
      : def.kind === 'blue'
        ? '#1D63A8'
        : '#24211E'
    : '#B85A3A';
  svgEl(
    'path',
    {
      d: shapeToSvgPath(def.shape),
      transform: `translate(${sc}, ${sr})`,
      'fill-rule': 'evenodd',
      fill: valid ? 'rgba(36, 33, 30, 0.04)' : 'rgba(184, 90, 58, 0.16)',
      stroke,
      'stroke-width': 0.055,
      'stroke-dasharray': '0.16 0.1',
      'stroke-linejoin': 'round',
    },
    dom.svgFootprint
  );
}

function renderArrowFootprint(r, c, valid) {
  dom.svgFootprint.innerHTML = '';
  if (r === null || c === null) return;
  if (valid) {
    svgEl(
      'rect',
      {
        x: c + 0.08,
        y: r + 0.08,
        width: 0.84,
        height: 0.84,
        rx: 0.12,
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

function handleBoardScrapPointerDown(e, fallbackIdx) {
  dismissChapterCue();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();
  const lvl = getLevel();
  const rect = dom.boardFrame.getBoundingClientRect();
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
  startScrapDrag(e, targetIdx);
}

function startScrapDrag(e, scrapIdx) {
  dismissChapterCue();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  clearPendingBlinkTransition();
  e.preventDefault();
  const lvl = getLevel();
  const beforeSnap = capturePlacementSnapshot();
  const s = scraps[scrapIdx];
  s.z = ++zCounter;

  const rect = dom.boardFrame.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
  const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

  dragState = {
    kind: 'scrap',
    idx: scrapIdx,
    pointerId: e.pointerId,
    cellPx,
    wCells,
    hCells,
    offsetY,
    snapR: null,
    snapC: null,
    valid: false,
    beforeSnap,
  };

  dom.dragGhost.innerHTML = '';
  dom.dragGhost.appendChild(createScrapSVG(s.def, cellPx, `ghost_${scrapIdx}`));
  dom.dragGhost.style.display = 'block';
  sound.playPickup();

  updateDragPosition(e.clientX, e.clientY);
  renderPlacedScraps();

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
}

function startArrowDrag(e, arrowIdx) {
  dismissChapterCue();
  if (phase !== 'SETUP') rewindToSetup(true, false);
  e.preventDefault();
  const lvl = getLevel();
  const beforeSnap = capturePlacementSnapshot();
  const a = arrows[arrowIdx];
  const rect = dom.boardFrame.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

  dragState = {
    kind: 'arrow',
    idx: arrowIdx,
    pointerId: e.pointerId,
    cellPx,
    offsetY,
    snapR: null,
    snapC: null,
    valid: false,
    beforeSnap,
  };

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

  updateDragPosition(e.clientX, e.clientY);
  updateArrowsDOM(false);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
}

function updateDragPosition(clientX, clientY) {
  if (!dragState) return;
  const lvl = getLevel();
  const rect = dom.boardFrame.getBoundingClientRect();
  const cellPx = rect.width / lvl.cols;
  const adjY = clientY - dragState.offsetY;

  if (dragState.kind === 'scrap') {
    const s = scraps[dragState.idx];
    const ghostW = dragState.wCells * cellPx;
    const ghostH = dragState.hCells * cellPx;
    const topLeftX = clientX - ghostW / 2;
    const topLeftY = adjY - ghostH / 2;

    dom.dragGhost.style.left = `${topLeftX}px`;
    dom.dragGhost.style.top = `${topLeftY}px`;

    const overBoard =
      clientX >= rect.left - cellPx * 0.4 &&
      clientX <= rect.right + cellPx * 0.4 &&
      adjY >= rect.top - cellPx * 0.4 &&
      adjY <= rect.bottom + cellPx * 0.4;

    if (overBoard) {
      const sr = Math.round((topLeftY - rect.top) / cellPx);
      const sc = Math.round((topLeftX - rect.left) / cellPx);
      const valid = isValidScrapPlacement(lvl.rows, lvl.cols, s.def, [sr, sc]);
      dragState.snapR = sr;
      dragState.snapC = sc;
      dragState.valid = valid;
      renderScrapFootprint(s.def, sr, sc, valid);
    } else {
      dragState.snapR = null;
      dragState.snapC = null;
      dragState.valid = false;
      dom.svgFootprint.innerHTML = '';
    }

    const previewGrid = getCurrentOpticsGrid(dragState);
    renderOverlapLayer(previewGrid);
    updateArrowsDOM(false, previewGrid);
  } else {
    dom.dragGhost.style.left = `${clientX - cellPx / 2}px`;
    dom.dragGhost.style.top = `${adjY - cellPx / 2}px`;

    const r = Math.floor((adjY - rect.top) / cellPx);
    const c = Math.floor((clientX - rect.left) / cellPx);
    if (r >= 0 && r < lvl.rows && c >= 0 && c < lvl.cols) {
      const occupied = new Set(
        arrows
          .filter((other) => other.placed && other.idx !== dragState.idx)
          .map((other) => `${other.r},${other.c}`)
      );
      const valid = isValidArrowPlacement(lvl, r, c, occupied);
      dragState.snapR = r;
      dragState.snapC = c;
      dragState.valid = valid;
      renderArrowFootprint(r, c, valid);
    } else {
      dragState.snapR = null;
      dragState.snapC = null;
      dragState.valid = false;
      dom.svgFootprint.innerHTML = '';
    }
  }
}

function onPointerMove(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  updateDragPosition(e.clientX, e.clientY);
}

function onPointerUp(e) {
  if (!dragState || e.pointerId !== dragState.pointerId) return;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);

  dom.dragGhost.style.display = 'none';
  dom.svgFootprint.innerHTML = '';

  const finished = dragState;
  dragState = null;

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
      sound.playPlaceScrap(s.def.kind, createdOverlapPocket);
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
      sound.playPlaceArrow();
    } else if (finished.snapR !== null && !finished.valid) {
      emitInvalidDropCue(finished.snapR, finished.snapC);
      sound.playInvalid();
      setStatus('Arrows cannot start on walls or targets.', 'err');
      buildArrowsDOM();
      renderTray();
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
    updatePlanningStatus(getCurrentOpticsGrid());
    updateActionBar();
  }
}

// =====================================================================
// PROGRESSIVE FIELD GUIDE (NO SPOILERS)
// =====================================================================
function openFieldGuide() {
  const unlockedLevel = getUnlockedLevelNumber();
  const unlockedCount = FIELD_GUIDE_ENTRIES.filter((e) => unlockedLevel >= e.unlockLevel).length;
  dom.guideSubtitle.textContent = `${unlockedCount} of ${FIELD_GUIDE_ENTRIES.length} entries unsealed`;
  dom.rulesGrid.innerHTML = '';

  for (const entry of FIELD_GUIDE_ENTRIES) {
    const unlocked = unlockedLevel >= entry.unlockLevel;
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
// ARCHIVAL PORTFOLIO INDEX DRAWER & RESET PROGRESS
// =====================================================================
function resetProgressConfirmUI() {
  dom.btnResetProgress.hidden = false;
  dom.btnResetProgress.disabled = solvedIds.size === 0 && highestReachedIdx === 0;
  dom.resetConfirmRow.hidden = true;
}

function renderChapterDrawerContent() {
  dom.chapterList.innerHTML = '';
  dom.drawerSubtitle.textContent = `${solvedIds.size} / ${LEVELS.length} boards sealed`;
  resetProgressConfirmUI();

  const byChapter = new Map();
  LEVELS.forEach((lvl, idx) => {
    const ch = lvl.chapter ?? 1;
    if (!byChapter.has(ch)) byChapter.set(ch, []);
    byChapter.get(ch).push({ lvl, idx });
  });

  for (const [ch, entries] of byChapter.entries()) {
    const meta = CHAPTER_META[ch] || { name: `Chapter ${ch}`, cue: '' };
    const solvedInCh = entries.filter(({ lvl }) => solvedIds.has(lvl.id)).length;
    const isComplete = solvedInCh === entries.length;

    const card = document.createElement('section');
    card.className = 'chapter-card';

    const head = document.createElement('div');
    head.className = 'chapter-card-head';
    head.innerHTML = `
      <span class="chapter-title">${meta.name}</span>
      <span class="chapter-count${isComplete ? ' complete' : ''}">${solvedInCh} / ${entries.length}</span>
    `;
    card.appendChild(head);

    if (meta.cue) {
      const cue = document.createElement('div');
      cue.className = 'chapter-cue';
      cue.textContent = meta.cue;
      card.appendChild(cue);
    }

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
        loadLevel(idx);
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
  if (levelIdx > 0) loadLevel(levelIdx - 1);
});

dom.btnNext.addEventListener('click', () => {
  if (levelIdx < LEVELS.length - 1) loadLevel(levelIdx + 1);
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
  dismissChapterCue();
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
  updatePlanningStatus(getCurrentOpticsGrid());
  updateActionBar();
  sound.playReturn();
});

dom.btnSolvedRewind.addEventListener('click', () => {
  rewindToSetup(false, false);
});

dom.btnSolvedChapters.addEventListener('click', () => {
  openChapterDrawer();
});

dom.btnSolvedNext.addEventListener('click', () => {
  if (levelIdx < LEVELS.length - 1) loadLevel(levelIdx + 1);
  else loadLevel(levelIdx);
});

window.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
    if (!dom.levelModal.hidden || !dom.rulesModal.hidden) return;
    e.preventDefault();
    performUndo();
  }
});

window.addEventListener('resize', () => {
  if (LEVELS.length > 0) renderPlacedScraps();
});

async function init() {
  const resp = await fetch('./src/levels/campaign.json');
  LEVELS = await resp.json();

  const param = new URLSearchParams(window.location.search).get('level');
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

  loadLevel(startIdx);
}

init();
