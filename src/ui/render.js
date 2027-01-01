/**
 * BLINK— Shared SVG Rendering Helpers
 * - Cached polyomino / peephole outline tracer for crisp cardstock & acetate scraps
 * - Human-facing scrap naming (zero raw JSON dev IDs)
 * - Brass corner tacks for Switcheroo pinned scraps
 * - Unambiguous filled-triangle heading + bold full-opacity CW/CCW turn-hook arrows
 * - Multi-instance-safe board layers (grid, walls, targets, edge walls, overlap, ghost, footprint, FX)
 */

import {
  isOpaquePocket,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  isValidEdgeWall,
} from '../engine.js?v=22';

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const INK_HEX = {
  black: '#24211E',
  red: '#D13B2E',
  blue: '#1D63A8',
};

export const DIR_DEG = {
  R: 0,
  D: 90,
  L: 180,
  U: 270,
};

let dartMaskCounter = 0;
const shapePathCache = new WeakMap();
const shapeBoundsCache = new WeakMap();

export function svgEl(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * Compute bounding box { rows, cols } of a scrap shape [[dr, dc], ...].
 */
export function scrapBounds(shape) {
  if (shape && typeof shape === 'object') {
    const cached = shapeBoundsCache.get(shape);
    if (cached) return cached;
  }
  let maxR = 0;
  let maxC = 0;
  for (const [r, c] of shape) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  const res = { rows: maxR + 1, cols: maxC + 1 };
  if (shape && typeof shape === 'object') shapeBoundsCache.set(shape, res);
  return res;
}

/**
 * Derive a clean player-facing label purely from a scrap's kind and shape
 * (never exposing raw internal IDs like L3_BR, Red2x4, Blue3x1, H3, V2, P3, T4_H).
 */
export function humanScrapLabel(scrap) {
  const { rows, cols } = scrapBounds(scrap.shape);
  const count = scrap.shape.length;
  const isRect = count === rows * cols;
  const isKeyhole = rows === 3 && cols === 3 && count === 8 && !scrap.shape.some(([r, c]) => r === 1 && c === 1);
  const isPlus =
    rows === 3 &&
    cols === 3 &&
    count === 5 &&
    [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, 2],
      [2, 1],
    ].every(([pr, pc]) => scrap.shape.some(([r, c]) => r === pr && c === pc));
  const prefix = scrap.kind === 'red' ? 'Red ' : scrap.kind === 'blue' ? 'Blue ' : '';
  const noun = scrap.kind === 'opaque' ? 'Scrap' : 'Gel';

  if (isKeyhole) return `${prefix}Keyhole`;
  if (isPlus) return `${prefix}Plus`;
  if (isRect) {
    if (scrap.kind !== 'opaque') return `${prefix}${rows}×${cols}`;
    if (rows === 1 && cols === 1) return `1×1 ${noun}`;
    if (rows === 1 || cols === 1) return `${rows}×${cols} Strip`;
    return `${rows}×${cols} ${noun}`;
  }
  if (count === 3 && rows === 2 && cols === 2) return `${prefix}L-${noun}`;
  if (count === 4 && ((rows === 2 && cols === 3) || (rows === 3 && cols === 2))) {
    const cellSet = new Set(scrap.shape.map(([r, c]) => `${r},${c}`));
    const hasBranch = scrap.shape.some(([r, c]) => {
      let deg = 0;
      if (cellSet.has(`${r - 1},${c}`)) deg++;
      if (cellSet.has(`${r + 1},${c}`)) deg++;
      if (cellSet.has(`${r},${c - 1}`)) deg++;
      if (cellSet.has(`${r},${c + 1}`)) deg++;
      return deg === 3;
    });
    if (hasBranch) return `${prefix}T-${noun}`;
    const rowCounts = new Map();
    const colCounts = new Map();
    for (const [r, c] of scrap.shape) {
      rowCounts.set(r, (rowCounts.get(r) || 0) + 1);
      colCounts.set(c, (colCounts.get(c) || 0) + 1);
    }
    const hasRun3 =
      [...rowCounts.values()].some((n) => n === 3) ||
      [...colCounts.values()].some((n) => n === 3);
    return hasRun3 ? `${prefix}L-${noun}` : `${prefix}Z-${noun}`;
  }
  return `${prefix}${rows}×${cols} ${noun}`;
}

/**
 * Trace the exact orthogonal boundary loop(s) of a polyomino shape (supports L-shapes,
 * T-shapes, rectangles, and peepholes with inner cutouts) as an evenodd SVG path.
 */
export function shapeToSvgPath(shape) {
  if (shape && typeof shape === 'object') {
    const cached = shapePathCache.get(shape);
    if (cached !== undefined) return cached;
  }
  const cellSet = new Set(shape.map(([r, c]) => `${r},${c}`));
  const edges = new Map(); // "x,y" -> Array<[nx, ny]>

  const addEdge = (x1, y1, x2, y2) => {
    const k = `${x1},${y1}`;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push([x2, y2]);
  };

  for (const [r, c] of shape) {
    if (!cellSet.has(`${r - 1},${c}`)) addEdge(c, r, c + 1, r);
    if (!cellSet.has(`${r},${c + 1}`)) addEdge(c + 1, r, c + 1, r + 1);
    if (!cellSet.has(`${r + 1},${c}`)) addEdge(c + 1, r + 1, c, r + 1);
    if (!cellSet.has(`${r},${c - 1}`)) addEdge(c, r + 1, c, r);
  }

  const parts = [];
  while (edges.size > 0) {
    const [startKey] = edges.keys();
    const [sx, sy] = startKey.split(',').map(Number);
    let cx = sx;
    let cy = sy;
    const pts = [[cx, cy]];

    while (true) {
      const k = `${cx},${cy}`;
      const nexts = edges.get(k);
      if (!nexts || nexts.length === 0) break;
      const [nx, ny] = nexts.pop();
      if (nexts.length === 0) edges.delete(k);
      cx = nx;
      cy = ny;
      if (cx === sx && cy === sy) break;
      pts.push([cx, cy]);
    }

    if (pts.length >= 3) {
      parts.push(`M ${pts[0][0]} ${pts[0][1]} ` + pts.slice(1).map(([x, y]) => `L ${x} ${y}`).join(' ') + ' Z');
    }
  }

  const d = parts.join(' ');
  if (shape && typeof shape === 'object') shapePathCache.set(shape, d);
  return d;
}

/**
 * Render an opaque cardstock or translucent red/blue acetate scrap SVG.
 * Uses exact viewBox="0 0 wCells hCells" and a clipPath on the shape union
 * so continuous perimeter strokes (outer edges AND inner Keyhole cutouts) are
 * strictly inset with ZERO overhang past any cell boundary.
 */
export function createScrapSVG(
  scrap,
  cellPx,
  uid,
  { vellum = false, pinned = false, fillContainer = false } = {}
) {
  const { rows: hCells, cols: wCells } = scrapBounds(scrap.shape);
  const w = wCells * cellPx;
  const h = hCells * cellPx;

  const svg = svgEl('svg', {
    width: fillContainer ? '100%' : w,
    height: fillContainer ? '100%' : h,
    viewBox: `0 0 ${wCells} ${hCells}`,
    preserveAspectRatio: 'none',
    style: 'display:block; overflow:hidden;',
  });

  const d = shapeToSvgPath(scrap.shape);
  const defs = svgEl('defs', {}, svg);
  const clipId = `clip_${uid}`;
  const clip = svgEl('clipPath', { id: clipId }, defs);
  svgEl('path', { d, 'clip-rule': 'evenodd' }, clip);

  const g = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);

  const isMini = cellPx <= 24;
  const insetPx = vellum ? 1.2 : isMini ? 1.1 : 1.35;
  const doubledStroke = String((insetPx * 2) / cellPx);

  if (scrap.kind === 'opaque') {
    if (!vellum) {
      const pat = svgEl(
        'pattern',
        {
          id: `card_${uid}`,
          width: '0.22',
          height: '0.22',
          patternUnits: 'userSpaceOnUse',
          patternTransform: 'rotate(35)',
        },
        defs
      );
      svgEl('rect', { width: '0.22', height: '0.22', fill: '#FCF8F0' }, pat);
      svgEl(
        'line',
        {
          x1: '0',
          y1: '0',
          x2: '0',
          y2: '0.22',
          stroke: 'rgba(155, 140, 120, 0.24)',
          'stroke-width': '0.026',
        },
        pat
      );

      svgEl('path', { d, 'fill-rule': 'evenodd', fill: `url(#card_${uid})` }, g);
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'none',
          stroke: 'rgba(104, 93, 80, 0.72)',
          'stroke-width': doubledStroke,
          'stroke-linejoin': 'miter',
        },
        g
      );
    } else {
      svgEl('path', { d, 'fill-rule': 'evenodd', fill: 'rgba(36, 33, 30, 0.11)' }, g);
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'none',
          stroke: 'rgba(92, 82, 70, 0.48)',
          'stroke-width': doubledStroke,
          'stroke-dasharray': `${4.5 / cellPx} ${3.5 / cellPx}`,
          'stroke-linejoin': 'miter',
        },
        g
      );
    }
  } else {
    const isRed = scrap.kind === 'red';
    const fill = vellum
      ? isRed
        ? 'rgba(209, 59, 46, 0.14)'
        : 'rgba(29, 99, 168, 0.14)'
      : isRed
        ? 'rgba(209, 59, 46, 0.34)'
        : 'rgba(29, 99, 168, 0.34)';
    const stroke = isRed
      ? vellum
        ? 'rgba(158, 47, 36, 0.48)'
        : 'rgba(158, 47, 36, 0.74)'
      : vellum
        ? 'rgba(35, 78, 122, 0.48)'
        : 'rgba(35, 78, 122, 0.74)';

    svgEl('path', { d, 'fill-rule': 'evenodd', fill }, g);
    svgEl(
      'path',
      {
        d,
        'fill-rule': 'evenodd',
        fill: 'none',
        stroke,
        'stroke-width': doubledStroke,
        'stroke-dasharray': vellum ? `${4.5 / cellPx} ${3.5 / cellPx}` : 'none',
        'stroke-linejoin': 'miter',
      },
      g
    );

    if (!vellum) {
      const [firstR, firstC] = scrap.shape[0];
      const reg = svgEl(
        'text',
        {
          x: String(firstC + 0.14),
          y: String(firstR + 0.32),
          fill: stroke,
          'font-family': 'Inter, sans-serif',
          'font-size': '0.24',
          'font-weight': '700',
          opacity: '0.9',
        },
        g
      );
      reg.textContent = isRed ? 'R' : 'B';
    }
  }

  if (pinned) {
    const first = scrap.shape[0];
    const last = scrap.shape[scrap.shape.length - 1];
    const tackCells = first === last ? [first] : [first, last];
    tackCells.forEach(([tr, tc], idx) => {
      const cx = idx === 0 ? tc + 0.18 : tc + 0.82;
      const cy = idx === 0 ? tr + 0.18 : tr + 0.82;
      svgEl('circle', { cx: cx + 0.015, cy: cy + 0.02, r: '0.09', fill: 'rgba(36, 33, 30, 0.28)' }, g);
      svgEl(
        'circle',
        {
          cx,
          cy,
          r: '0.085',
          fill: '#C99B44',
          stroke: '#7A5820',
          'stroke-width': String(1.1 / cellPx),
        },
        g
      );
      svgEl('circle', { cx: cx - 0.024, cy: cy - 0.024, r: '0.024', fill: '#F7E7B7' }, g);
    });
  }

  return svg;
}

/**
 * Stencil Dart (Carved 90°) (`dart-knockout-l`) in viewBox="0 0 100 100".
 * - polarity === "dark" (default): solid-ink dart with carved white CW/CCW 90° turn-hook.
 * - polarity === "light": hollow / light-core dark-outlined dart ("light ink") with the same
 *   CW/CCW 90° turn-hook silhouette and an optional pinned-in-shadow dashed contour driven by CSS.
 * Every rendered dark arrow receives a unique SVG mask ID to prevent cross-arrow mask collisions.
 */
export function arrowGlyphMarkup(color = 'black', turn = 'CW', polarity = 'dark') {
  const isCCW = turn === 'CCW';

  if (polarity === 'light') {
    const cwLightCore = `
      <path class="light-dart-pin-halo" d="M9 12 L94 50 L9 88 L22 50 Z" fill="none" stroke="var(--light-dart-stroke, #4B453D)" stroke-width="2.6" stroke-dasharray="5.5 4" stroke-linejoin="miter" opacity="var(--light-pin-opacity, 0)"/>
      <path class="light-dart-body" d="M15 19 L85 50 L15 81 L26 50 Z" fill="var(--light-dart-fill, #FFFFFF)" stroke="var(--light-dart-stroke, #181715)" stroke-width="6.6" stroke-linejoin="miter" stroke-miterlimit="6"/>
      <path class="light-dart-hook" d="M33 42 L48 42 L48 53" fill="none" stroke="var(--light-dart-hook, #181715)" stroke-width="5.2" stroke-linejoin="miter" stroke-linecap="square"/>
      <path class="light-dart-hook-tip" d="M41 51 L55 51 L48 61 Z" fill="var(--light-dart-hook, #181715)"/>
    `;
    const body = isCCW
      ? `<g transform="translate(0 100) scale(1 -1)">${cwLightCore}</g>`
      : cwLightCore;

    return `
      <svg class="arrow-glyph polarity-light" viewBox="0 0 100 100" aria-label="light ${turn} arrow">
        ${body}
      </svg>
    `;
  }

  const ink = INK_HEX[color] || INK_HEX.black;
  const maskId = `dart_mask_${++dartMaskCounter}`;

  const cwCore = `<defs><mask id="${maskId}"><rect width="100" height="100" fill="white"/><path d="M31 42 L47 42 L47 54" fill="none" stroke="black" stroke-width="5" stroke-linejoin="miter" stroke-linecap="square"/><path d="M39.5 52 L54.5 52 L47 62 Z" fill="black"/></mask></defs><path d="M12 16 L88 50 L12 84 L24 50 Z" fill="currentColor" mask="url(#${maskId})"/>`;

  const body = isCCW
    ? `<g transform="translate(0 100) scale(1 -1)">${cwCore}</g>`
    : cwCore;

  return `
    <svg class="arrow-glyph" viewBox="0 0 100 100" style="color:${ink};" aria-label="${color} ${turn} arrow">
      ${body}
    </svg>
  `;
}

/**
 * Render static thin edge walls into a dedicated SVG layer above scrap fills & grid hairlines.
 * Drawn once per level load (zero pointermove cost).
 */
export function renderEdgeWallsSVG(level, svgNode) {
  svgNode.innerHTML = '';
  const edgeWalls = Array.isArray(level?.edgeWalls) ? level.edgeWalls : [];
  if (edgeWalls.length === 0) return { hasEdgeWalls: false, sealed: false };

  const { rows, cols } = level;
  const sealed = isPerimeterSealed(level);

  const haloGroup = svgEl('g', { class: 'edge-walls-halo' }, svgNode);
  const frameGroup = svgEl('g', { class: 'edge-walls-frame' }, svgNode);
  const inkGroup = svgEl('g', { class: 'edge-walls-ink' }, svgNode);
  const coreGroup = svgEl('g', { class: 'edge-walls-core' }, svgNode);

  if (sealed) {
    svgEl(
      'rect',
      {
        x: 0,
        y: 0,
        width: cols,
        height: rows,
        fill: 'none',
        stroke: '#F5EFE4',
        'stroke-width': 12.6,
        'stroke-linejoin': 'miter',
        'vector-effect': 'non-scaling-stroke',
      },
      haloGroup
    );
    svgEl(
      'rect',
      {
        x: 0,
        y: 0,
        width: cols,
        height: rows,
        fill: 'none',
        stroke: '#141210',
        'stroke-width': 9.2,
        'stroke-linejoin': 'miter',
        'vector-effect': 'non-scaling-stroke',
      },
      frameGroup
    );
    svgEl(
      'rect',
      {
        x: 0,
        y: 0,
        width: cols,
        height: rows,
        fill: 'none',
        stroke: 'rgba(222, 212, 194, 0.78)',
        'stroke-width': 1.5,
        'stroke-linejoin': 'miter',
        'vector-effect': 'non-scaling-stroke',
      },
      frameGroup
    );
  }

  for (const ew of edgeWalls) {
    if (!isValidEdgeWall(rows, cols, ew)) continue;
    const [r, c, orient] = ew;
    const isPerim = isPerimeterEdgeWall(rows, cols, r, c, orient);
    if (sealed && isPerim) continue;

    const x1 = c;
    const y1 = r;
    const x2 = orient === 'H' ? c + 1 : c;
    const y2 = orient === 'H' ? r : r + 1;

    svgEl(
      'line',
      {
        x1,
        y1,
        x2,
        y2,
        stroke: 'rgba(252, 248, 240, 0.94)',
        'stroke-width': isPerim ? 10.8 : 10.4,
        'stroke-linecap': 'square',
        'vector-effect': 'non-scaling-stroke',
      },
      haloGroup
    );
    svgEl(
      'line',
      {
        x1,
        y1,
        x2,
        y2,
        stroke: '#141210',
        'stroke-width': isPerim ? 7 : 6.4,
        'stroke-linecap': 'square',
        'vector-effect': 'non-scaling-stroke',
      },
      inkGroup
    );
    svgEl(
      'line',
      {
        x1,
        y1,
        x2,
        y2,
        stroke: 'rgba(245, 239, 228, 0.28)',
        'stroke-width': 1.15,
        'stroke-linecap': 'butt',
        'vector-effect': 'non-scaling-stroke',
      },
      coreGroup
    );
  }

  return { hasEdgeWalls: true, sealed };
}

/**
 * Render static board layers (grid lines, walls, target rings, edge walls) once per level load.
 */
export function renderBaseGridSVG(lvl, layers, boardFrame) {
  const { rows, cols } = lvl;
  const vb = `0 0 ${cols} ${rows}`;
  boardFrame.style.setProperty('--board-cols', String(cols));
  boardFrame.style.setProperty('--board-rows', String(rows));
  boardFrame.style.aspectRatio = `${cols} / ${rows}`;

  layers.svgBase.setAttribute('viewBox', vb);
  layers.svgTrails.setAttribute('viewBox', vb);
  layers.svgOverlap.setAttribute('viewBox', vb);
  layers.svgScrapGrid.setAttribute('viewBox', vb);
  layers.svgGhostOverlay.setAttribute('viewBox', vb);
  layers.svgEdgeWalls.setAttribute('viewBox', vb);
  layers.svgFootprint.setAttribute('viewBox', vb);
  layers.svgFx.setAttribute('viewBox', vb);
  layers.svgBase.innerHTML = '';

  for (let r = 1; r < rows; r++) {
    svgEl('line', { x1: 0, y1: r, x2: cols, y2: r, stroke: '#C4B8A5', 'stroke-width': 0.024 }, layers.svgBase);
  }
  for (let c = 1; c < cols; c++) {
    svgEl('line', { x1: c, y1: 0, x2: c, y2: rows, stroke: '#C4B8A5', 'stroke-width': 0.024 }, layers.svgBase);
  }

  for (const [wr, wc] of lvl.walls || []) {
    svgEl(
      'rect',
      { x: wc + 0.06, y: wr + 0.06, width: 0.88, height: 0.88, rx: 0.05, fill: '#201D1A' },
      layers.svgBase
    );
  }

  for (const [tr, tc] of lvl.targets || []) {
    svgEl(
      'circle',
      { cx: tc + 0.5, cy: tr + 0.5, r: 0.34, fill: 'none', stroke: '#24211E', 'stroke-width': 0.052, opacity: 0.62 },
      layers.svgBase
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
      layers.svgBase
    );
  }

  const { hasEdgeWalls, sealed } = renderEdgeWallsSVG(lvl, layers.svgEdgeWalls);
  boardFrame.classList.toggle('has-edge-walls', hasEdgeWalls);
  boardFrame.classList.toggle('is-sealed-box', sealed);
}

/**
 * Render subtle grid hairlines above placed scraps.
 */
export function renderScrapGridSVG(lvl, grid, svgNode, vellum) {
  svgNode.innerHTML = '';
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
          svgNode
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
          svgNode
        );
      }
    }
  }
  for (let r = 1; r < rows; r++) {
    for (let c = 1; c < cols; c++) {
      if (
        grid[r - 1][c - 1].scrapCount > 0 &&
        grid[r - 1][c].scrapCount > 0 &&
        grid[r][c - 1].scrapCount > 0 &&
        grid[r][c].scrapCount > 0
      ) {
        svgEl('circle', { cx: c, cy: r, r: 0.022, fill: 'rgba(36, 33, 30, 0.18)' }, svgNode);
      }
    }
  }
}

/**
 * Render ghosted overlays above scraps for covered walls & covered targets.
 * Uses per-instance pattern IDs (`uid`) so multiple mounted boards never collide.
 */
export function renderGhostOverlaySVG(lvl, grid, svgNode, vellum, uid = 'main') {
  svgNode.innerHTML = '';
  if (vellum) return;

  const coveredWalls = (lvl.walls || []).filter(([wr, wc]) => grid[wr]?.[wc]?.scrapCount > 0);
  if (coveredWalls.length > 0) {
    const patId = `ghostWallHatch_${uid}`;
    const defs = svgEl('defs', {}, svgNode);
    const pat = svgEl(
      'pattern',
      {
        id: patId,
        width: '0.2',
        height: '0.2',
        patternUnits: 'userSpaceOnUse',
        patternTransform: 'rotate(45)',
      },
      defs
    );
    svgEl('line', { x1: 0, y1: 0, x2: 0, y2: 0.2, stroke: 'rgba(252, 248, 240, 0.26)', 'stroke-width': 0.045 }, pat);

    for (const [wr, wc] of coveredWalls) {
      const isPlum = isOpaquePocket(grid[wr][wc]);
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
        svgNode
      );
      svgEl(
        'rect',
        {
          x: wc + 0.14,
          y: wr + 0.14,
          width: 0.72,
          height: 0.72,
          rx: 0.03,
          fill: `url(#${patId})`,
          stroke: isPlum ? 'rgba(252, 248, 240, 0.28)' : 'rgba(36, 33, 30, 0.26)',
          'stroke-width': 0.022,
        },
        svgNode
      );
    }
  }

  for (const [tr, tc] of lvl.targets || []) {
    const cell = grid[tr]?.[tc];
    if (!cell) continue;
    const isPlum = isOpaquePocket(cell);
    if (!cell.hasOpaque && !isPlum) continue;

    const stroke = isPlum ? '#FCF8F0' : '#24211E';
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
        opacity: isPlum ? 0.5 : 0.36,
      },
      svgNode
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
        opacity: isPlum ? 0.38 : 0.28,
      },
      svgNode
    );
  }
}

/**
 * Render opaque-pocket overlap tint, scrap grid hairlines, and covered wall/target ghosts.
 */
export function renderOverlapLayerSVG(lvl, grid, layers, vellum, uid = 'main') {
  layers.svgOverlap.innerHTML = '';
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
          layers.svgOverlap
        );
      }
    }
  }
  renderScrapGridSVG(lvl, grid, layers.svgScrapGrid, vellum);
  renderGhostOverlaySVG(lvl, grid, layers.svgGhostOverlay, vellum, uid);
}

/**
 * Update or build reusable scrap drag footprint inside `svgFootprint` (zero rebuild across cells).
 * Returns the updated activeFootprint handle.
 */
export function updateScrapFootprintSVG(svgFootprint, activeFootprint, def, sr, sc, valid, uid = 'main') {
  if (sr === null || sc === null) {
    if (activeFootprint?.kind === 'scrap' && activeFootprint.g) {
      activeFootprint.g.style.display = 'none';
      return activeFootprint;
    }
    svgFootprint.innerHTML = '';
    return null;
  }

  const stroke = valid
    ? def.kind === 'red'
      ? '#9E2F24'
      : def.kind === 'blue'
        ? '#234E7A'
        : '#4E463D'
    : '#B85A3A';
  const fill = valid ? 'rgba(36, 33, 30, 0.04)' : 'rgba(184, 90, 58, 0.16)';

  if (activeFootprint && activeFootprint.kind === 'scrap' && activeFootprint.def === def) {
    const tr = `translate(${sc}, ${sr})`;
    activeFootprint.clipPathEl.setAttribute('transform', tr);
    activeFootprint.strokePathEl.setAttribute('transform', tr);
    activeFootprint.strokePathEl.setAttribute('fill', fill);
    activeFootprint.strokePathEl.setAttribute('stroke', stroke);
    activeFootprint.g.style.display = '';
    return activeFootprint;
  }

  svgFootprint.innerHTML = '';
  const clipId = `fpClip_${uid}`;
  const d = shapeToSvgPath(def.shape);
  const tr = `translate(${sc}, ${sr})`;
  const defs = svgEl('defs', {}, svgFootprint);
  const clip = svgEl('clipPath', { id: clipId }, defs);
  const clipPathEl = svgEl('path', { d, transform: tr, 'clip-rule': 'evenodd' }, clip);
  const g = svgEl('g', { 'clip-path': `url(#${clipId})` }, svgFootprint);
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
  return { kind: 'scrap', def, g, clipPathEl, strokePathEl };
}

/**
 * Update or build reusable arrow drag footprint inside `svgFootprint`.
 */
export function updateArrowFootprintSVG(svgFootprint, activeFootprint, r, c, valid) {
  if (r === null || c === null) {
    if (activeFootprint?.kind === 'arrow') {
      activeFootprint.validEl.style.display = 'none';
      activeFootprint.invalidEl.style.display = 'none';
      return activeFootprint;
    }
    svgFootprint.innerHTML = '';
    return null;
  }

  let fp = activeFootprint;
  if (!fp || fp.kind !== 'arrow') {
    svgFootprint.innerHTML = '';
    const validEl = svgEl(
      'rect',
      {
        x: 0.08,
        y: 0.08,
        width: 0.84,
        height: 0.84,
        rx: 0.08,
        fill: 'rgba(46, 111, 78, 0.12)',
        stroke: '#2E6F4E',
        'stroke-width': 0.055,
        'stroke-dasharray': '0.14 0.1',
      },
      svgFootprint
    );
    const invalidEl = svgEl('g', {}, svgFootprint);
    svgEl(
      'circle',
      { cx: 0.5, cy: 0.5, r: 0.36, fill: 'rgba(184, 90, 58, 0.14)', stroke: '#B85A3A', 'stroke-width': 0.055 },
      invalidEl
    );
    svgEl(
      'line',
      { x1: 0.27, y1: 0.73, x2: 0.73, y2: 0.27, stroke: '#B85A3A', 'stroke-width': 0.05, 'stroke-linecap': 'round' },
      invalidEl
    );
    fp = { kind: 'arrow', validEl, invalidEl };
  }

  const tr = `translate(${c}, ${r})`;
  if (valid) {
    fp.validEl.setAttribute('transform', tr);
    fp.validEl.style.display = '';
    fp.invalidEl.style.display = 'none';
  } else {
    fp.invalidEl.setAttribute('transform', tr);
    fp.invalidEl.style.display = '';
    fp.validEl.style.display = 'none';
  }
  return fp;
}

// =====================================================================
// SHARED FX SVG HELPERS
// =====================================================================
export function addTrailSVG(svgTrails, r1, c1, r2, c2, color) {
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
    svgTrails
  );
}

export function emitBumpSVG(svgFx, r, c) {
  const ring = svgEl('circle', { cx: c + 0.5, cy: r + 0.5, r: 0.34, class: 'bump-ripple' }, svgFx);
  setTimeout(() => ring.remove(), 460);
}

export function emitClashMarkSVG(svgFx, r, c) {
  const g = svgEl('g', {}, svgFx);
  const cx = c + 0.5;
  const cy = r + 0.5;
  const s = 0.16;
  svgEl('line', { x1: cx - s, y1: cy - s, x2: cx + s, y2: cy + s, stroke: '#B85A3A', 'stroke-width': 0.065, 'stroke-linecap': 'round' }, g);
  svgEl('line', { x1: cx + s, y1: cy - s, x2: cx - s, y2: cy + s, stroke: '#B85A3A', 'stroke-width': 0.065, 'stroke-linecap': 'round' }, g);
  return g;
}

export function emitFreezeRingSVG(svgFx, r, c) {
  const ring = svgEl('circle', { cx: c + 0.5, cy: r + 0.5, r: 0.36, class: 'freeze-ring' }, svgFx);
  setTimeout(() => ring.remove(), 440);
}

export function emitInvalidDropCueSVG(svgFx, r, c) {
  const g = svgEl('g', { class: 'invalid-drop-cue' }, svgFx);
  const cx = c + 0.5;
  const cy = r + 0.5;
  svgEl(
    'circle',
    { cx, cy, r: 0.34, fill: 'rgba(184, 90, 58, 0.14)', stroke: '#B85A3A', 'stroke-width': 0.06 },
    g
  );
  svgEl(
    'line',
    { x1: cx - 0.22, y1: cy + 0.22, x2: cx + 0.22, y2: cy - 0.22, stroke: '#B85A3A', 'stroke-width': 0.055, 'stroke-linecap': 'round' },
    g
  );
  setTimeout(() => g.remove(), 380);
}
