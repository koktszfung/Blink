/**
 * BLINK— Multi-Instance Playable Board Component
 * Shares src/engine.js and src/ui/render.js verbatim so embedded boards (e.g. /?rank=1)
 * play identically to the main game with 0px pickup offset, rAF drag coalescing,
 * multi-blink Rewind 1 Blink, Undo, and zero SVG ID collisions.
 */

import {
  computeVisibilityGrid,
  isArrowHidden,
  isOpaquePocket,
  isValidArrowPlacement,
  isValidScrapPlacement,
  simulateBlink,
} from '../engine.js?v=22';
import {
  DIR_DEG,
  addTrailSVG,
  arrowGlyphMarkup,
  createScrapSVG,
  emitBumpSVG,
  emitClashMarkSVG,
  emitFreezeRingSVG,
  emitInvalidDropCueSVG,
  humanScrapLabel,
  modeIndicatorIconMarkup,
  renderBaseGridSVG,
  renderOverlapLayerSVG,
  scrapBounds,
  updateArrowFootprintSVG,
  updateScrapFootprintSVG,
} from './render.js?v=25';

const TOUCH_DRAG_OFFSET_Y = 48;
const DRAG_MOVE_THRESHOLD_PX = 6;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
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
  return clientX >= trayRect.left && clientX <= trayRect.right && ghostCenterY >= trayRect.top;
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

/**
 * Mount a self-contained playable BLINK board inside `container`.
 */
export function createBoardPlayer({
  container,
  uid,
  sound,
  getTickMs,
  dragGhostEl,
  onSolved = null,
  resetBtnEl = null,
}) {
  container.innerHTML = `
    <div class="board-stage rank-board-stage">
      <div class="board-frame" data-role="boardFrame">
        <div class="board-inner" data-role="boardInner">
          <svg class="board-layer layer-base" data-role="svgBase"></svg>
          <svg class="board-layer layer-trails" data-role="svgTrails"></svg>
          <svg class="board-layer layer-overlap" data-role="svgOverlap"></svg>
          <div class="board-layer layer-scraps" data-role="layerScraps"></div>
          <svg class="board-layer layer-scrap-grid" data-role="svgScrapGrid"></svg>
          <svg class="board-layer layer-ghost-overlay" data-role="svgGhostOverlay"></svg>
          <svg class="board-layer layer-edge-walls" data-role="svgEdgeWalls"></svg>
          <div class="board-layer layer-arrows" data-role="layerArrows"></div>
          <svg class="board-layer layer-footprint" data-role="svgFootprint"></svg>
          <svg class="board-layer layer-fx" data-role="svgFx"></svg>
        </div>
      </div>
    </div>
    <div class="tray-section rank-tray-section">
      <div class="tray-band" data-role="trayBand" data-mode="standard">
        <div class="tray-top-bar">
          <span class="tray-mode-badge" data-role="trayModeIcon" role="img" aria-label="Place scraps" title="Place scraps"></span>
          <div class="placed-tabs" data-role="placedPills"></div>
          <div class="tray-edit-group" role="group" aria-label="Current Blink arrangement">
            <button type="button" class="tray-tool-btn" data-role="btnUndo" aria-label="Undo last placement" disabled>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M9 14 4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />
              </svg>
              <span>Undo</span>
            </button>
            <button type="button" class="tray-tool-btn" data-role="btnClear" aria-label="Clear current Blink placements" disabled>
              <span>Clear</span>
            </button>
          </div>
        </div>
        <div class="scrap-tray" data-role="scrapTray"></div>
        <div class="tray-notice" data-role="trayNotice" role="status" aria-live="polite" hidden></div>
      </div>
      <div class="solved-strip rank-solved-strip" data-role="solvedStrip" role="status" aria-live="polite" hidden>
        <div class="solved-stamp-row">
          <span class="solved-check-mark" aria-hidden="true">✓</span>
          <span class="solved-stamp">Sealed</span>
        </div>
        <div class="solved-actions">
          <button type="button" class="btn-solved-ghost" data-role="btnSolvedRewind">Rewind</button>
          <button type="button" class="btn-solved-ghost" data-role="btnSolvedReset">Restart</button>
        </div>
      </div>
    </div>
    <div class="action-bar rank-action-bar" data-role="actionBar">
      <button type="button" class="btn-rewind-step" data-role="btnRewindStep" hidden aria-label="Rewind to Blink 1">← Blink 1</button>
      <button type="button" class="btn-primary" data-role="btnBlink">Blink</button>
    </div>
  `;

  const q = (role) => container.querySelector(`[data-role="${role}"]`);
  const els = {
    boardFrame: q('boardFrame'),
    boardInner: q('boardInner'),
    svgBase: q('svgBase'),
    svgTrails: q('svgTrails'),
    svgOverlap: q('svgOverlap'),
    layerScraps: q('layerScraps'),
    svgScrapGrid: q('svgScrapGrid'),
    svgGhostOverlay: q('svgGhostOverlay'),
    svgEdgeWalls: q('svgEdgeWalls'),
    layerArrows: q('layerArrows'),
    svgFootprint: q('svgFootprint'),
    svgFx: q('svgFx'),
    trayBand: q('trayBand'),
    trayModeIcon: q('trayModeIcon'),
    placedPills: q('placedPills'),
    btnUndo: q('btnUndo'),
    trayNotice: q('trayNotice'),
    scrapTray: q('scrapTray'),
    solvedStrip: q('solvedStrip'),
    btnSolvedRewind: q('btnSolvedRewind'),
    btnSolvedReset: q('btnSolvedReset'),
    actionBar: q('actionBar'),
    btnReset: resetBtnEl,
    btnRewindStep: q('btnRewindStep'),
    btnBlink: q('btnBlink'),
    btnClear: q('btnClear'),
  };

  let level = null;
  let phase = 'SETUP'; // 'SETUP' | 'RUNNING' | 'AFTER' | 'SOLVED'
  let currentBlink = 1;
  let blinkStartArrows = null;
  let pendingBlinkTransition = false;
  let simTimer = null;
  let activePlayback = null;
  let zCounter = 10;
  let trayFeedback = null;

  let dragRafId = 0;
  let pendingMoveX = 0;
  let pendingMoveY = 0;
  let activeFootprint = null;
  let dragState = null;

  let scraps = [];
  let arrows = [];
  const arrowEls = new Map();
  const scrapEls = new Map();
  let undoStack = [];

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
    if (!trayFeedback) {
      els.trayNotice.hidden = true;
      els.trayNotice.textContent = '';
      return;
    }

    els.trayNotice.hidden = false;
    els.trayNotice.className = 'tray-notice' + (trayFeedback.tone === 'info' ? ' info' : '');
    els.trayNotice.textContent = trayFeedback.text;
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
    const placements = getCurrentScrapPlacements(previewDrag);
    return computeVisibilityGrid(level.rows, level.cols, level.scraps || [], placements).grid;
  }

  function allTrayItemsPlaced() {
    if (!level) return false;
    return level.mode === 'switcheroo' ? arrows.every((a) => a.placed) : scraps.every((s) => s.placed);
  }

  function capturePlacementSnapshot() {
    if (level.mode === 'switcheroo') {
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
      if (
        a.items[i].placed !== b.items[i].placed ||
        a.items[i].r !== b.items[i].r ||
        a.items[i].c !== b.items[i].c
      ) {
        return false;
      }
    }
    return true;
  }

  function pushUndoSnapshot(snap) {
    undoStack.push(snap);
    if (undoStack.length > 40) undoStack.shift();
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

  function performUndo() {
    if (phase === 'RUNNING' || undoStack.length === 0) return;
    clearTrayFeedback();
    if (phase !== 'SETUP') rewindOneBlinkKeepingScraps(true);
    clearPendingBlinkTransition();
    restoreSnapshot(undoStack.pop());
    sound.playReturn();
  }

  function clearFootprint() {
    activeFootprint = null;
    els.svgFootprint.innerHTML = '';
  }

  function renderOverlapLayer(grid) {
    const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';
    renderOverlapLayerSVG(level, grid, els, vellum, uid);
  }

  function renderPlacedScraps() {
    if (!level) return;
    const innerRect = els.boardInner.getBoundingClientRect();
    const cellPx = innerRect.width > 0 ? innerRect.width / level.cols : 56;
    const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

    els.layerScraps.innerHTML = '';
    scrapEls.clear();

    const placed = scraps.filter((s) => s.placed).sort((a, b) => a.z - b.z);
    const coveredCells = new Set();
    for (const s of placed) {
      const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
      const overlapsBelow = s.def.shape.some(([dr, dc]) => coveredCells.has(`${s.r + dr},${s.c + dc}`));
      for (const [dr, dc] of s.def.shape) {
        coveredCells.add(`${s.r + dr},${s.c + dc}`);
      }

      const el = document.createElement('div');
      const isGel = s.def.kind === 'red' || s.def.kind === 'blue';
      const draggableOnBoard = !s.pinned && phase === 'SETUP';
      el.className =
        'placed-scrap ' +
        (isGel ? 'gel-scrap' : 'opaque-scrap') +
        (s.pinned ? ' pinned' : ' is-movable') +
        (!s.pinned && overlapsBelow ? ' is-overlapping-upper' : '') +
        (vellum ? ' vellum' : '') +
        (dragState && dragState.kind === 'scrap' && dragState.idx === s.idx ? ' dragging-source' : '');

      el.style.left = `${(s.c / level.cols) * 100}%`;
      el.style.top = `${(s.r / level.rows) * 100}%`;
      el.style.width = `${(wCells / level.cols) * 100}%`;
      el.style.height = `${(hCells / level.rows) * 100}%`;
      el.style.zIndex = String(s.z);

      const svg = createScrapSVG(s.def, cellPx, `${uid}_${level.id}_${s.idx}_${s.z}`, {
        vellum,
        pinned: s.pinned,
        fillContainer: true,
        patternIndex: s.idx,
      });
      el.appendChild(svg);

      if (draggableOnBoard) {
        el.addEventListener('pointerdown', (e) => handleBoardScrapPointerDown(e, s.idx));
      }

      els.layerScraps.appendChild(el);
      scrapEls.set(s.idx, el);
    }

    renderPlacedPills();
    const grid = getCurrentOpticsGrid(dragState);
    renderOverlapLayer(grid);
    updateArrowsDOM(false, grid);
  }

  function renderPlacedPills() {
    els.placedPills.innerHTML = '';
    if (!level || level.mode === 'switcheroo') return;

    const placed = scraps.filter((s) => s.placed && !s.pinned);
    if (placed.length < 2) return;

    const maxZ = Math.max(...placed.map((s) => s.z));
    for (const s of placed) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isTop = s.z === maxZ;
      const label = humanScrapLabel(s.def);
      btn.className = 'scrap-tab' + (isTop ? ' topmost' : '');
      btn.setAttribute('aria-label', isTop ? `${label} (top layer)` : `Bring ${label} to top`);
      btn.setAttribute('aria-pressed', String(isTop));
      btn.title = isTop ? `${label} (top)` : `Bring ${label} to top`;

      const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
      const chipCellPx = Math.max(4, Math.min(8, Math.floor(20 / hCells), Math.floor(24 / wCells)));
      const iconWrap = document.createElement('span');
      iconWrap.className = 'scrap-tab-mini';
      iconWrap.appendChild(
        createScrapSVG(s.def, chipCellPx, `${uid}_chip_${level.id}_${s.idx}`, { patternIndex: s.idx })
      );
      btn.appendChild(iconWrap);

      btn.addEventListener('click', () => {
        if (phase !== 'SETUP') return;
        clearTrayFeedback();
        clearPendingBlinkTransition();
        s.z = ++zCounter;
        renderPlacedScraps();
        sound.playPickup();
      });
      els.placedPills.appendChild(btn);
    }
  }

  function buildArrowsDOM() {
    els.layerArrows.innerHTML = '';
    arrowEls.clear();

    for (const a of arrows) {
      if (!a.placed) continue;
      const node = document.createElement('div');
      node.className =
        'arrow-node no-anim' +
        (a.draggable ? ' draggable-arrow' : '') +
        (a.polarity === 'light' ? ' polarity-light' : '');
      node.style.width = `${100 / level.cols}%`;
      node.style.height = `${100 / level.rows}%`;
      node.innerHTML = arrowGlyphMarkup(a.color, a.turn, a.polarity);
      const glyph = node.querySelector('.arrow-glyph');

      if (a.draggable) {
        node.addEventListener('pointerdown', (e) => {
          if (phase !== 'SETUP') return;
          startArrowDrag(e, a.idx, true);
        });
      }

      els.layerArrows.appendChild(node);
      arrowEls.set(a.idx, { node, glyph });
    }
    updateArrowsDOM(false);
  }

  function updateArrowsDOM(animate = true, gridOverride = null) {
    if (!level) return;
    const grid = gridOverride || getCurrentOpticsGrid(dragState);
    const vellum = phase === 'RUNNING' || phase === 'AFTER' || phase === 'SOLVED';

    for (const a of arrows) {
      const entry = arrowEls.get(a.idx);
      if (!entry) continue;
      const { node, glyph } = entry;
      node.classList.toggle('no-anim', !animate);
      node.classList.toggle('failed', !!a.failed);
      node.classList.toggle(
        'dragging-source',
        !!(dragState && dragState.kind === 'arrow' && dragState.idx === a.idx)
      );

      const rr = Math.round(a.r);
      const cc = Math.round(a.c);
      const cell = rr >= 0 && rr < level.rows && cc >= 0 && cc < level.cols ? grid[rr][cc] : null;
      const isLight = a.polarity === 'light';
      const awakeNow = !a.failed && cell ? isArrowHidden(cell, a.color, a.polarity) : false;
      const underDoubleGel =
        !a.failed &&
        !isLight &&
        !!cell &&
        !cell.hasOpaque &&
        (isOpaquePocket(cell) || (cell.scrapCount >= 2 && (cell.hasRed || cell.hasBlue)));
      const underSingleGel =
        !a.failed &&
        !isLight &&
        !!cell &&
        !cell.hasOpaque &&
        !underDoubleGel &&
        (cell.hasRed || cell.hasBlue);

      node.classList.toggle('hidden-under', !vellum && !isLight && awakeNow);
      node.classList.toggle('under-double-gel', underDoubleGel);
      node.classList.toggle('under-gel', underSingleGel);
      node.classList.toggle('light-covered', isLight && !a.failed && !awakeNow);

      node.style.transform = `translate(${a.c * 100}%, ${a.r * 100}%)`;
      if (glyph) glyph.style.transform = `rotate(${a.rotDeg}deg)`;
    }
  }

  function renderTray() {
    if (!level) return;
    const mode = level.mode === 'switcheroo' ? 'switcheroo' : 'standard';
    els.trayBand.dataset.mode = mode;
    els.boardFrame.dataset.mode = mode;
    if (els.trayModeIcon) {
      els.trayModeIcon.innerHTML = modeIndicatorIconMarkup(mode);
      const modeLabel = mode === 'switcheroo' ? 'Place arrows' : 'Place scraps';
      els.trayModeIcon.setAttribute('aria-label', modeLabel);
      els.trayModeIcon.title = modeLabel;
    }

    els.scrapTray.innerHTML = '';

    if (mode === 'switcheroo') {
      for (const a of arrows) {
        const well = document.createElement('div');
        well.className = 'tray-arrow-well' + (a.placed ? ' is-empty' : '');
        if (a.placed) {
          const ghost = document.createElement('div');
          ghost.className = 'well-ghost' + (a.polarity === 'light' ? ' polarity-light' : '');
          ghost.setAttribute('aria-hidden', 'true');
          ghost.innerHTML = arrowGlyphMarkup(a.color, a.turn, a.polarity);
          const gGlyph = ghost.querySelector('.arrow-glyph');
          if (gGlyph) gGlyph.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
          well.appendChild(ghost);
        } else {
          const tile = document.createElement('div');
          tile.className = 'tray-arrow-tile' + (a.polarity === 'light' ? ' polarity-light' : '');
          tile.innerHTML = arrowGlyphMarkup(a.color, a.turn, a.polarity);
          const glyph = tile.querySelector('.arrow-glyph');
          if (glyph) glyph.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
          tile.addEventListener('pointerdown', (e) => startArrowDrag(e, a.idx, false));
          well.appendChild(tile);
        }
        els.scrapTray.appendChild(well);
      }
      return;
    }

    const unplaced = scraps.filter((s) => !s.placed);
    if (unplaced.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'tray-empty-hint';
      hint.textContent = 'Drag off board to return';
      els.scrapTray.appendChild(hint);
      return;
    }

    for (const s of unplaced) {
      const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
      const cellPx = Math.min(20, Math.floor(48 / hCells), Math.floor(72 / wCells));
      const item = document.createElement('div');
      const label = humanScrapLabel(s.def);
      item.className = 'tray-item tray-scrap-item';
      item.setAttribute('aria-label', label);
      item.title = label;

      const piece = document.createElement('div');
      piece.className = 'tray-scrap-piece';
      piece.appendChild(
        createScrapSVG(s.def, cellPx, `${uid}_tray_${s.idx}`, { patternIndex: s.idx })
      );
      item.appendChild(piece);
      item.addEventListener('pointerdown', (e) => startScrapDrag(e, s.idx, false));
      els.scrapTray.appendChild(item);
    }
  }

  function updateActionBar() {
    if (!level) return;
    const totalBlinks = level.blinks || 1;
    const anyPlaced =
      level.mode === 'switcheroo'
        ? arrows.some((a) => a.placed)
        : scraps.some((s) => s.placed && !s.pinned);

    els.boardFrame.classList.toggle('running-skippable', phase === 'RUNNING');
    els.boardFrame.classList.toggle('phase-playing', phase !== 'SETUP');

    const isSolved = phase === 'SOLVED';
    els.trayBand.hidden = isSolved;
    els.solvedStrip.hidden = !isSolved;
    els.actionBar.hidden = isSolved;

    els.btnUndo.disabled = phase === 'RUNNING' || undoStack.length === 0;
    const isUntouched = currentBlink === 1 && phase === 'SETUP' && !anyPlaced;
    if (els.btnReset) els.btnReset.disabled = phase === 'RUNNING' || isUntouched;
    els.btnClear.disabled = !anyPlaced || phase === 'RUNNING';

    const clearLabel = totalBlinks > 1 && currentBlink > 1 ? `Clear B${currentBlink}` : 'Clear';
    const clearSpan = els.btnClear.querySelector('span');
    if (clearSpan) clearSpan.textContent = clearLabel;
    else els.btnClear.textContent = clearLabel;
    els.btnClear.setAttribute(
      'aria-label',
      totalBlinks > 1 ? `Clear Blink ${currentBlink} placements` : 'Clear current Blink placements'
    );

    const showRewindStep = totalBlinks > 1 && currentBlink > 1 && phase === 'SETUP';
    els.btnRewindStep.hidden = !showRewindStep;
    if (showRewindStep) {
      els.btnRewindStep.textContent = `← Blink ${currentBlink - 1}`;
      els.btnRewindStep.setAttribute('aria-label', `Rewind to Blink ${currentBlink - 1}`);
    }
    els.actionBar.classList.toggle('has-rewind-step', showRewindStep);

    els.btnBlink.classList.remove('rewind-mode', 'skip-mode');
    if (phase === 'RUNNING') {
      els.btnBlink.textContent = 'Skip';
      els.btnBlink.classList.add('skip-mode');
      els.btnBlink.disabled = false;
    } else if (phase === 'SETUP') {
      els.btnBlink.textContent = totalBlinks > 1 ? `Blink ${currentBlink} / ${totalBlinks}` : 'Blink';
      els.btnBlink.disabled = !allTrayItemsPlaced();
    } else {
      els.btnBlink.textContent =
        totalBlinks > 1 && currentBlink > 1 ? `Rewind Blink ${currentBlink}` : 'Rewind';
      els.btnBlink.classList.add('rewind-mode');
      els.btnBlink.disabled = false;
    }
  }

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
    els.svgTrails.innerHTML = '';
    els.svgFx.innerHTML = '';
  }

  function resetArrowsToStart() {
    if (level.mode === 'switcheroo') {
      arrows = (level.trayArrows || []).map((a, idx) => ({
        idx,
        id: a.id,
        r: 0,
        c: 0,
        dir: a.dir,
        rotDeg: DIR_DEG[a.dir],
        turn: a.turn || 'CW',
        color: a.color || 'black',
        polarity: a.polarity || 'dark',
        placed: false,
        draggable: true,
        failed: false,
      }));
    } else {
      arrows = (level.arrows || []).map((a, idx) => ({
        idx,
        id: a.id,
        r: a.r,
        c: a.c,
        dir: a.dir,
        rotDeg: DIR_DEG[a.dir],
        turn: a.turn || 'CW',
        color: a.color || 'black',
        polarity: a.polarity || 'dark',
        placed: true,
        draggable: false,
        failed: false,
      }));
    }
  }

  function rewindOneBlinkKeepingScraps(silent = false) {
    stopSim();
    clearTrayFeedback();
    const wasSetupAtLaterBlink = phase === 'SETUP' && currentBlink > 1;
    phase = 'SETUP';
    pendingBlinkTransition = false;
    els.svgTrails.innerHTML = '';
    els.svgFx.innerHTML = '';

    if (!wasSetupAtLaterBlink && currentBlink > 1 && blinkStartArrows) {
      arrows = blinkStartArrows.map((a) => ({ ...a, failed: false }));
    } else {
      currentBlink = 1;
      blinkStartArrows = null;
      if (level.mode === 'switcheroo') {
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

  function resetLevelToInitial(silent = false) {
    cancelActiveDragIfAny();
    stopSim();
    clearTrayFeedback();
    phase = 'SETUP';
    currentBlink = 1;
    blinkStartArrows = null;
    pendingBlinkTransition = false;
    undoStack = [];
    els.svgTrails.innerHTML = '';
    els.svgFx.innerHTML = '';
    clearFootprint();

    for (const s of scraps) {
      if (!s.pinned) s.placed = false;
    }
    resetArrowsToStart();
    buildArrowsDOM();
    renderPlacedScraps();
    renderTray();
    updateActionBar();
    if (!silent) sound.playReturn();
  }

  function applyFrameToState(frame, { emitAudioFx = true } = {}) {
    if (frame.status === 'OFF_BOARD') {
      for (const oob of frame.offBoard) {
        const a = arrows.find((x) => x.id === oob.id);
        if (a) {
          const stepR = oob.from[0] + (oob.to[0] - oob.from[0]) * 0.52;
          const stepC = oob.from[1] + (oob.to[1] - oob.from[1]) * 0.52;
          addTrailSVG(els.svgTrails, oob.from[0], oob.from[1], stepR, stepC, a.color);
          a.r = stepR;
          a.c = stepC;
          a.failed = true;
          emitClashMarkSVG(
            els.svgFx,
            Math.max(0.15, Math.min(level.rows - 0.15, stepR)),
            Math.max(0.15, Math.min(level.cols - 0.15, stepC))
          );
        }
      }
      if (emitAudioFx) sound.bumpTap();
      return;
    }

    if (emitAudioFx) {
      for (const [br, bc] of frame.bumps) emitBumpSVG(els.svgFx, br, bc);
      for (const [fr, fc] of frame.freezes) emitFreezeRingSVG(els.svgFx, fr, fc);
    }
    for (const [cr, cc] of frame.clashes) emitClashMarkSVG(els.svgFx, cr, cc);

    let anyMoved = false;
    for (const act of frame.actions) {
      const a = arrows.find((x) => x.id === act.id);
      if (!a) continue;
      if (act.action === 'MOVE') {
        addTrailSVG(els.svgTrails, act.from[0], act.from[1], act.to[0], act.to[1], a.color);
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
    while (pb.fIdx < pb.frames.length) {
      applyFrameToState(pb.frames[pb.fIdx++], { emitAudioFx: false });
    }
    updateArrowsDOM(false);
    pb.finalize();
  }

  function startBlink() {
    if (!level) return;
    clearTrayFeedback();
    if (phase === 'RUNNING') {
      skipActivePlayback();
      return;
    }
    if (phase !== 'SETUP') {
      rewindOneBlinkKeepingScraps(false);
      return;
    }
    if (!allTrayItemsPlaced()) return;

    clearPendingBlinkTransition();
    const totalBlinks = level.blinks || 1;
    if (level.mode === 'switcheroo' && currentBlink === 1) {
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
      polarity: a.polarity || 'dark',
    }));

    const sim = simulateBlink(level, initialArrows, placements, { recordFrames: true });

    phase = 'RUNNING';
    els.svgTrails.innerHTML = '';
    els.svgFx.innerHTML = '';
    renderPlacedScraps();
    updateArrowsDOM(false);
    updateActionBar();
    sound.swish(1450, 0.05, 0.028);

    const frames = sim.frames || [];
    const finalize = () => {
      activePlayback = null;
      if (sim.status === 'OFF_BOARD') {
        phase = 'AFTER';
        renderPlacedScraps();
        setTrayFeedback('Arrow walked off the edge.', 'err');
        updateActionBar();
        return;
      }
      if (sim.status === 'LOOP') {
        phase = 'AFTER';
        renderPlacedScraps();
        setTrayFeedback('The ink loops. Rewind and rearrange.', 'err');
        updateActionBar();
        return;
      }
      if (currentBlink < totalBlinks) {
        blinkStartArrows = arrows.map((a) => ({ ...a, failed: false }));
        currentBlink++;
        undoStack = [];
        phase = 'SETUP';
        pendingBlinkTransition = true;
        renderPlacedScraps();
        setTrayFeedback(`Blink ${currentBlink - 1} settled. Rearrange for Blink ${currentBlink}.`, 'info');
        updateActionBar();
        return;
      }
      if (sim.won) {
        phase = 'SOLVED';
        sound.solveChord();
        if (onSolved) onSolved(level);
      } else {
        phase = 'AFTER';
        renderPlacedScraps();
        setTrayFeedback(`${sim.filledTargets} of ${sim.totalTargets} sealed`, 'err');
      }
      updateActionBar();
    };

    activePlayback = { sim, frames, fIdx: 0, finalize };

    const playNextFrame = () => {
      if (phase !== 'RUNNING' || !activePlayback) return;
      if (activePlayback.fIdx >= frames.length) {
        finalize();
        return;
      }
      const frame = frames[activePlayback.fIdx++];
      applyFrameToState(frame, { emitAudioFx: true });
      updateArrowsDOM(true);
      simTimer = setTimeout(frame.status === 'OFF_BOARD' ? finalize : playNextFrame, getTickMs());
    };

    simTimer = setTimeout(playNextFrame, 90);
  }

  // Pointer drag implementation (identical 0px pickup & rAF coalescing)
  function isPrimaryPointerEvent(e) {
    if (dragState) return false;
    if (e.pointerType === 'mouse' && e.button !== 0) return false;
    return true;
  }

  function setGhostTransform(x, y) {
    dragGhostEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  function handleBoardScrapPointerDown(e, fallbackIdx) {
    if (!isPrimaryPointerEvent(e) || phase !== 'SETUP') return;
    e.preventDefault();
    const hasCapture = tryCapturePointer(els.boardFrame, e.pointerId);
    clearTrayFeedback();
    clearPendingBlinkTransition();
    const rect = els.boardInner.getBoundingClientRect();
    const cellPx = rect.width / level.cols;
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
    if (phase !== 'SETUP') return;
    if (!alreadyCaptured) {
      if (!isPrimaryPointerEvent(e)) return;
      e.preventDefault();
    }
    const hasCapture = alreadyCaptured || tryCapturePointer(els.boardFrame, e.pointerId);
    clearTrayFeedback();
    clearPendingBlinkTransition();

    const beforeSnap = capturePlacementSnapshot();
    const s = scraps[scrapIdx];
    const wasPlaced = s.placed;
    s.z = ++zCounter;

    const rect = cachedRect || els.boardInner.getBoundingClientRect();
    const trayRect = els.trayBand.hidden ? null : els.trayBand.getBoundingClientRect();
    const cellPx = rect.width / level.cols;
    const { rows: hCells, cols: wCells } = scrapBounds(s.def.shape);
    const ghostW = wCells * cellPx;
    const ghostH = hCells * cellPx;
    const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

    let grabOffsetX = ghostW / 2;
    let grabOffsetY = ghostH / 2;
    if (fromBoard && wasPlaced) {
      grabOffsetX = clamp(e.clientX - (rect.left + s.c * cellPx), 0, ghostW);
      grabOffsetY = clamp(e.clientY - (rect.top + s.r * cellPx), 0, ghostH);
    }

    dragState = {
      kind: 'scrap',
      idx: scrapIdx,
      pointerId: e.pointerId,
      captureEl: els.boardFrame,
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

    document.body.classList.add('is-dragging');
    dragGhostEl.innerHTML = '';
    dragGhostEl.appendChild(
      createScrapSVG(s.def, cellPx, `${uid}_ghost_${scrapIdx}`, { patternIndex: s.idx })
    );

    const initOffsetY = dragState.hasMoved ? dragState.offsetY : 0;
    setGhostTransform(e.clientX - grabOffsetX, e.clientY - initOffsetY - grabOffsetY);
    applyDragMove(e.clientX, e.clientY, true);

    dragGhostEl.style.display = 'block';
    sound.playPickup();

    const existingEl = scrapEls.get(scrapIdx);
    if (existingEl) {
      existingEl.style.zIndex = String(s.z);
      existingEl.classList.add('dragging-source');
      renderPlacedPills();
      const grid = getCurrentOpticsGrid(dragState);
      renderOverlapLayer(grid);
      updateArrowsDOM(false, grid);
    } else {
      renderPlacedScraps();
    }

    dragState.lastRenderedR = dragState.snapR;
    dragState.lastRenderedC = dragState.snapC;
    dragState.lastRenderedValid = dragState.valid;
    activeFootprint = updateScrapFootprintSVG(
      els.svgFootprint,
      activeFootprint,
      s.def,
      dragState.snapR,
      dragState.snapC,
      dragState.valid,
      uid
    );

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    els.boardFrame.addEventListener('lostpointercapture', onLostPointerCapture);
  }

  function startArrowDrag(e, arrowIdx, fromBoard = false) {
    if (!isPrimaryPointerEvent(e) || phase !== 'SETUP') return;
    e.preventDefault();
    const hasCapture = tryCapturePointer(els.boardFrame, e.pointerId);
    clearTrayFeedback();

    const beforeSnap = capturePlacementSnapshot();
    const a = arrows[arrowIdx];
    const rect = els.boardInner.getBoundingClientRect();
    const trayRect = els.trayBand.hidden ? null : els.trayBand.getBoundingClientRect();
    const cellPx = rect.width / level.cols;
    const offsetY = e.pointerType === 'touch' ? TOUCH_DRAG_OFFSET_Y : 0;

    let grabOffsetX = cellPx / 2;
    let grabOffsetY = cellPx / 2;
    const anchorFromBoard = fromBoard && a.placed;
    if (anchorFromBoard) {
      grabOffsetX = clamp(e.clientX - (rect.left + a.c * cellPx), 0, cellPx);
      grabOffsetY = clamp(e.clientY - (rect.top + a.r * cellPx), 0, cellPx);
    }

    dragState = {
      kind: 'arrow',
      idx: arrowIdx,
      pointerId: e.pointerId,
      captureEl: els.boardFrame,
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

    document.body.classList.add('is-dragging');
    dragGhostEl.innerHTML = '';
    const box = document.createElement('div');
    box.className = 'drag-arrow-token' + (a.polarity === 'light' ? ' polarity-light' : '');
    box.style.width = `${cellPx}px`;
    box.style.height = `${cellPx}px`;
    box.innerHTML = arrowGlyphMarkup(a.color, a.turn, a.polarity);
    const glyph = box.querySelector('.arrow-glyph');
    if (glyph) glyph.style.transform = `rotate(${DIR_DEG[a.dir]}deg)`;
    dragGhostEl.appendChild(box);

    const initOffsetY = dragState.hasMoved ? dragState.offsetY : 0;
    setGhostTransform(e.clientX - grabOffsetX, e.clientY - initOffsetY - grabOffsetY);
    applyDragMove(e.clientX, e.clientY, false);

    dragGhostEl.style.display = 'block';
    sound.playPickup();
    updateArrowsDOM(false);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    els.boardFrame.addEventListener('lostpointercapture', onLostPointerCapture);
  }

  function applyDragMove(clientX, clientY, commitOnly = false) {
    if (!dragState) return;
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
    const topLeftX = clientX - dragState.grabOffsetX;
    const topLeftY = clientY - effectiveOffsetY - dragState.grabOffsetY;

    if (!commitOnly) setGhostTransform(topLeftX, topLeftY);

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
        const overlapRatio = computeScrapOverlapRatio(level.rows, level.cols, s.def.shape, floatR, floatC);
        const ghostCenterY = topLeftY + (dragState.hCells * cellPx) / 2;
        const inTrayZone = dragState.hasMoved && isPointInCachedTray(dragState.trayRect, clientX, ghostCenterY);
        if (!inTrayZone && overlapRatio >= 0.5) {
          sr = clamp(Math.round(floatR), 0, Math.max(0, level.rows - dragState.hCells));
          sc = clamp(Math.round(floatC), 0, Math.max(0, level.cols - dragState.wCells));
          valid = isValidScrapPlacement(level.rows, level.cols, s.def, [sr, sc]);
        }
      }

      dragState.snapR = sr;
      dragState.snapC = sc;
      dragState.valid = valid;
      if (commitOnly) return;

      const wantDropReturn = dragState.hasMoved && sr === null;
      if (wantDropReturn !== dragState.lastDropReturn) {
        dragState.lastDropReturn = wantDropReturn;
        els.trayBand.classList.toggle('drop-return', wantDropReturn);
      }

      if (sr !== dragState.lastRenderedR || sc !== dragState.lastRenderedC || valid !== dragState.lastRenderedValid) {
        dragState.lastRenderedR = sr;
        dragState.lastRenderedC = sc;
        dragState.lastRenderedValid = valid;
        activeFootprint = updateScrapFootprintSVG(els.svgFootprint, activeFootprint, s.def, sr, sc, valid, uid);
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
          sr = clamp(Math.floor((ghostCenterY - rect.top) / cellPx), 0, level.rows - 1);
          sc = clamp(Math.floor((ghostCenterX - rect.left) / cellPx), 0, level.cols - 1);
          const occupied = new Set(
            arrows
              .filter((other) => other.placed && other.idx !== dragState.idx)
              .map((other) => `${other.r},${other.c}`)
          );
          valid = isValidArrowPlacement(level, sr, sc, occupied);
        }
      }

      dragState.snapR = sr;
      dragState.snapC = sc;
      dragState.valid = valid;
      if (commitOnly) return;

      const wantDropReturn = dragState.hasMoved && sr === null;
      if (wantDropReturn !== dragState.lastDropReturn) {
        dragState.lastDropReturn = wantDropReturn;
        els.trayBand.classList.toggle('drop-return', wantDropReturn);
      }

      if (sr !== dragState.lastRenderedR || sc !== dragState.lastRenderedC || valid !== dragState.lastRenderedValid) {
        dragState.lastRenderedR = sr;
        dragState.lastRenderedC = sc;
        dragState.lastRenderedValid = valid;
        activeFootprint = updateArrowFootprintSVG(els.svgFootprint, activeFootprint, sr, sc, valid);
      }
    }
  }

  function flushDragRaf() {
    dragRafId = 0;
    if (dragState) applyDragMove(pendingMoveX, pendingMoveY, false);
  }

  function cleanupDrag(finished) {
    if (dragRafId) {
      cancelAnimationFrame(dragRafId);
      dragRafId = 0;
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    els.boardFrame.removeEventListener('lostpointercapture', onLostPointerCapture);
    if (finished.hasCapture) tryReleasePointer(finished.captureEl, finished.pointerId);
    document.body.classList.remove('is-dragging');
    els.trayBand.classList.remove('drop-return');
    dragGhostEl.style.display = 'none';
    clearFootprint();
  }

  function onPointerMove(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    pendingMoveX = e.clientX;
    pendingMoveY = e.clientY;
    if (!dragRafId) dragRafId = requestAnimationFrame(flushDragRaf);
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
      if (!snapshotsEqual(finished.beforeSnap, afterSnap)) pushUndoSnapshot(finished.beforeSnap);
      renderPlacedScraps();
      renderTray();
      updateActionBar();
    } else {
      const a = arrows[finished.idx];
      if (finished.valid && finished.snapR !== null && finished.snapC !== null) {
        a.placed = true;
        a.r = finished.snapR;
        a.c = finished.snapC;
        if (finished.hasMoved || !finished.fromBoard) sound.playPlaceArrow();
      } else if (finished.snapR !== null && !finished.valid) {
        emitInvalidDropCueSVG(els.svgFx, finished.snapR, finished.snapC);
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
      if (!snapshotsEqual(finished.beforeSnap, afterSnap)) pushUndoSnapshot(finished.beforeSnap);
      buildArrowsDOM();
      renderTray();
      updateActionBar();
    }
  }

  // Wire buttons
  els.btnUndo.addEventListener('click', performUndo);
  if (els.btnReset) {
    els.btnReset.addEventListener('click', () => {
      if (phase !== 'RUNNING') resetLevelToInitial(false);
    });
  }
  els.btnBlink.addEventListener('click', startBlink);
  els.boardFrame.addEventListener('click', () => {
    if (phase === 'RUNNING') skipActivePlayback();
  });
  els.btnRewindStep.addEventListener('click', () => {
    if (phase !== 'RUNNING') rewindOneBlinkKeepingScraps(false);
  });
  els.btnSolvedRewind.addEventListener('click', () => rewindOneBlinkKeepingScraps(false));
  els.btnSolvedReset.addEventListener('click', () => resetLevelToInitial(false));
  els.btnClear.addEventListener('click', () => {
    if (phase === 'RUNNING') return;
    clearTrayFeedback();
    if (phase !== 'SETUP') rewindOneBlinkKeepingScraps(true);
    clearPendingBlinkTransition();
    const beforeSnap = capturePlacementSnapshot();
    if (level.mode === 'switcheroo') {
      for (const a of arrows) a.placed = false;
      buildArrowsDOM();
    } else {
      for (const s of scraps) {
        if (!s.pinned) s.placed = false;
      }
      renderPlacedScraps();
    }
    const afterSnap = capturePlacementSnapshot();
    if (!snapshotsEqual(beforeSnap, afterSnap)) pushUndoSnapshot(beforeSnap);
    renderTray();
    updateActionBar();
    sound.playReturn();
  });

  function loadLevel(lvl) {
    cancelActiveDragIfAny();
    stopSim();
    level = lvl;
    phase = 'SETUP';
    currentBlink = 1;
    blinkStartArrows = null;
    pendingBlinkTransition = false;
    trayFeedback = null;
    undoStack = [];
    els.trayNotice.hidden = true;
    els.trayNotice.textContent = '';
    els.solvedStrip.hidden = true;
    els.trayBand.hidden = false;
    els.actionBar.hidden = false;
    els.svgTrails.innerHTML = '';
    els.svgFx.innerHTML = '';
    clearFootprint();

    const isSwitch = (lvl.mode || 'standard') === 'switcheroo';
    scraps = (lvl.scraps || []).map((def, i) => {
      const pinnedValid =
        Boolean(def.pinnedAt) &&
        (!isSwitch ||
          (Array.isArray(def.pinnedAt) &&
            def.pinnedAt.length === 2 &&
            isValidScrapPlacement(lvl.rows, lvl.cols, def, def.pinnedAt)));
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
    renderBaseGridSVG(lvl, els, els.boardFrame);
    buildArrowsDOM();
    renderPlacedScraps();
    renderTray();
    updateActionBar();
  }

  function refreshLayout() {
    if (level) renderPlacedScraps();
  }

  function destroy() {
    cancelActiveDragIfAny();
    stopSim();
    container.innerHTML = '';
  }

  return {
    loadLevel,
    refreshLayout,
    stopSim,
    resetLevel: () => resetLevelToInitial(true),
    destroy,
  };
}
