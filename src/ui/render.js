/**
 * BLINK— SVG Rendering Helpers
 * - Arbitrary polyomino / peephole outline tracer for crisp cardstock & acetate scraps
 * - Human-facing scrap naming (zero raw JSON dev IDs)
 * - Brass corner tacks for Switcheroo pinned scraps
 * - Unambiguous filled-triangle heading + bold full-opacity CW/CCW turn-hook arrows (no tail dot)
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';

export const INK_HEX = {
  black: '#24211E',
  red: '#D13B2E',
  blue: '#1D63A8',
};

export const DIR_DEG = {
  U: 0,
  R: 90,
  D: 180,
  L: 270,
};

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
 * (never exposing raw internal IDs like L3_BR, Red2x4, Blue3x1, H3, V2, P3).
 */
export function humanScrapLabel(scrap) {
  const { rows, cols } = scrapBounds(scrap.shape);
  const count = scrap.shape.length;
  const isRect = count === rows * cols;
  const isKeyhole = rows === 3 && cols === 3 && count === 8 && !scrap.shape.some(([r, c]) => r === 1 && c === 1);
  const prefix = scrap.kind === 'red' ? 'Red ' : scrap.kind === 'blue' ? 'Blue ' : '';
  const noun = scrap.kind === 'opaque' ? 'Scrap' : 'Gel';

  if (isKeyhole) return `${prefix}Keyhole`;
  if (isRect) {
    if (scrap.kind !== 'opaque') return `${prefix}${rows}×${cols}`;
    if (rows === 1 || cols === 1) return `${rows}×${cols} Strip`;
    return `${rows}×${cols} ${noun}`;
  }
  if (count === 3 && rows === 2 && cols === 2) return `${prefix}L-${noun}`;
  if (count === 4 && ((rows === 2 && cols === 3) || (rows === 3 && cols === 2))) return `${prefix}T-${noun}`;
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
 */
export function createScrapSVG(scrap, cellPx, uid, { vellum = false, pinned = false } = {}) {
  const { rows: hCells, cols: wCells } = scrapBounds(scrap.shape);
  const w = wCells * cellPx;
  const h = hCells * cellPx;
  const pad = 2;
  const svg = svgEl('svg', {
    width: w + pad * 2,
    height: h + pad * 2,
    viewBox: `${-pad / cellPx} ${-pad / cellPx} ${wCells + (pad * 2) / cellPx} ${hCells + (pad * 2) / cellPx}`,
    style: 'display:block; overflow:visible;',
  });

  const d = shapeToSvgPath(scrap.shape);

  if (scrap.kind === 'opaque') {
    if (!vellum) {
      const defs = svgEl('defs', {}, svg);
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
          stroke: 'rgba(165, 150, 128, 0.25)',
          'stroke-width': '0.028',
        },
        pat
      );

      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: `url(#card_${uid})`,
          stroke: '#ABA08C',
          'stroke-width': String(1.6 / cellPx),
          'stroke-linejoin': 'round',
        },
        svg
      );

      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'none',
          stroke: 'rgba(36, 33, 30, 0.16)',
          'stroke-width': String(0.9 / cellPx),
          'stroke-dasharray': `${3.2 / cellPx} ${3 / cellPx}`,
          'stroke-linejoin': 'round',
        },
        svg
      );
    } else {
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'rgba(36, 33, 30, 0.11)',
          stroke: 'rgba(36, 33, 30, 0.5)',
          'stroke-width': String(1.5 / cellPx),
          'stroke-dasharray': `${4.5 / cellPx} ${3.5 / cellPx}`,
          'stroke-linejoin': 'round',
        },
        svg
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
        ? 'rgba(209, 59, 46, 0.5)'
        : 'rgba(176, 40, 29, 0.85)'
      : vellum
        ? 'rgba(29, 99, 168, 0.5)'
        : 'rgba(20, 74, 132, 0.85)';

    svgEl(
      'path',
      {
        d,
        'fill-rule': 'evenodd',
        fill,
        stroke,
        'stroke-width': String(1.6 / cellPx),
        'stroke-dasharray': vellum ? `${4.5 / cellPx} ${3.5 / cellPx}` : 'none',
        'stroke-linejoin': 'round',
      },
      svg
    );

    if (!vellum) {
      svgEl(
        'path',
        {
          d,
          'fill-rule': 'evenodd',
          fill: 'none',
          stroke: 'rgba(255, 255, 255, 0.55)',
          'stroke-width': String(0.9 / cellPx),
          transform: `translate(${0.8 / cellPx}, ${0.8 / cellPx})`,
          opacity: '0.6',
        },
        svg
      );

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
          opacity: '0.88',
        },
        svg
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
      const cx = idx === 0 ? tc + 0.17 : tc + 0.83;
      const cy = idx === 0 ? tr + 0.17 : tr + 0.83;
      svgEl('circle', { cx: cx + 0.015, cy: cy + 0.02, r: '0.095', fill: 'rgba(36, 33, 30, 0.28)' }, svg);
      svgEl(
        'circle',
        {
          cx,
          cy,
          r: '0.09',
          fill: '#C99B44',
          stroke: '#7A5820',
          'stroke-width': String(1.1 / cellPx),
        },
        svg
      );
      svgEl('circle', { cx: cx - 0.026, cy: cy - 0.026, r: '0.026', fill: '#F7E7B7' }, svg);
    });
  }

  return svg;
}

/**
 * Arrow glyph markup pointing UP (dir = 'U').
 * Design:
 * - Bold filled triangular arrowhead + cleanly tapered shaft (NO tail dot).
 * - Unmistakable full-opacity curved turn-hook on the side the arrow rotates toward:
 *   right side for CW, left side for CCW — rendered in the arrow's own full ink color.
 */
export function arrowGlyphMarkup(color = 'black', turn = 'CW') {
  const ink = INK_HEX[color] || INK_HEX.black;
  const isCCW = turn === 'CCW';

  // Full-opacity bold curved side-hook on the rotation side (right for CW, left for CCW)
  const hookArc = isCCW
    ? 'M 18.6 22.0 C 10.2 21.8 7.0 25.4 9.0 31.6'
    : 'M 21.4 22.0 C 29.8 21.8 33.0 25.4 31.0 31.6';
  const hookTip = isCCW
    ? 'M 9.0 32.4 L 5.8 26.8 L 12.6 28.4 Z'
    : 'M 31.0 32.4 L 34.2 26.8 L 27.4 28.4 Z';

  return `
    <svg class="arrow-glyph" viewBox="0 0 40 40" fill="none" aria-label="${color} ${turn} arrow">
      <!-- Bold filled triangular arrowhead pointing UP -->
      <path d="M 20 4.5 L 11.4 17.6 L 20 14.4 L 28.6 17.6 Z" fill="${ink}" />
      <!-- Cleanly tapered shaft (no tail dot) -->
      <path d="M 17.8 13.6 L 22.2 13.6 L 21.1 34.2 L 18.9 34.2 Z" fill="${ink}" />
      <!-- Full-opacity curved turn-hook on rotation side -->
      <path d="${hookArc}" stroke="${ink}" stroke-width="3.2" stroke-linecap="round" fill="none" />
      <path d="${hookTip}" fill="${ink}" />
    </svg>
  `;
}
