/**
 * BLINK— SVG Rendering Helpers
 * - Arbitrary polyomino / peephole outline tracer for crisp cardstock & acetate scraps
 * - Human-facing scrap naming (zero raw JSON dev IDs)
 * - Brass corner tacks for Switcheroo pinned scraps
 * - Unambiguous filled-triangle heading + bold full-opacity CW/CCW turn-hook arrows (no tail dot)
 */

import { isPerimeterEdgeWall, isPerimeterSealed, isValidEdgeWall } from '../engine.js?v=17';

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
  let maxR = 0;
  let maxC = 0;
  for (const [r, c] of shape) {
    if (r > maxR) maxR = r;
    if (c > maxC) maxC = c;
  }
  return { rows: maxR + 1, cols: maxC + 1 };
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

  return parts.join(' ');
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

  // Clipped group guarantees 0.0px outward stroke overhang on outer & inner Keyhole edges
  const g = svgEl('g', { 'clip-path': `url(#${clipId})` }, svg);

  // Desired visible inset outline width in px; doubled because half is clipped outside the boundary.
  // Kept deliberately thinner/softer than fixed edge walls so movable scraps never mimic barriers.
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

      // Cardstock hatched interior
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: `url(#card_${uid})`,
        },
        g
      );

      // Softer warm-umber cut edge: cleanly outranks grid hairlines without competing with dark edge walls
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
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'rgba(36, 33, 30, 0.11)',
        },
        g
      );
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
    // Translucent Red or Blue acetate gel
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

    svgEl(
      'path',
      {
        d,
        'fill-rule': 'evenodd',
        fill,
      },
      g
    );

    // Firm continuous inset perimeter outline outranking grid hairlines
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

  // Brass corner tacks for pinned Switcheroo scraps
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
 * Default heading: RIGHT (0°).
 * - CW: turns DOWN (+Y).
 * - CCW: mirrored vertically via translate(0 100) scale(1 -1), so facing RIGHT turns UP (-Y).
 * Every rendered arrow receives a unique SVG mask ID to prevent cross-arrow mask collisions.
 */
export function arrowGlyphMarkup(color = 'black', turn = 'CW') {
  const ink = INK_HEX[color] || INK_HEX.black;
  const isCCW = turn === 'CCW';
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
 * Drawn once per level load (zero pointermove cost), seated on exact inner-grid coordinates 0..cols, 0..rows.
 * - Uses stroke-linecap: square & vector-effect: non-scaling-stroke so T-junctions miter seamlessly.
 * - When the outer perimeter is fully sealed (Clockwork Box), renders a bolder continuous outer frame.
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
    // Paper separation halo behind the continuous sealed frame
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
    // Bold solid Clockwork Box outer casing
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
    // Crisp inset archival double-rail groove so sealed frames are unmistakable vs internal walls & scrap edges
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

    // High-contrast archival paper halo cuts cleanly through scraps, acetate gels, and plum overlap pockets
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

    // Heavy solid-ink architectural barrier beam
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

    // Subtle machined hairline core gives fixed barriers physical depth distinct from flat scrap strokes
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
