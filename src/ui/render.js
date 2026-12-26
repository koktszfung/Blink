/**
 * BLINK— SVG Rendering Helpers
 * - Arbitrary polyomino / peephole outline tracer for crisp cardstock & acetate scraps
 * - Brass corner tacks for Switcheroo pinned scraps
 * - Decoupled CW (right-side half-barb) & CCW (left-side half-barb) arrow glyphs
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
    // Top edge: (c, r) -> (c+1, r)
    if (!cellSet.has(`${r - 1},${c}`)) addEdge(c, r, c + 1, r);
    // Right edge: (c+1, r) -> (c+1, r+1)
    if (!cellSet.has(`${r},${c + 1}`)) addEdge(c + 1, r, c + 1, r + 1);
    // Bottom edge: (c+1, r+1) -> (c, r+1)
    if (!cellSet.has(`${r + 1},${c}`)) addEdge(c + 1, r + 1, c, r + 1);
    // Left edge: (c, r+1) -> (c, r)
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
          stroke: 'rgba(175, 162, 142, 0.24)',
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
          stroke: '#B5A894',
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
          stroke: 'rgba(36, 33, 30, 0.14)',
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
          stroke: 'rgba(36, 33, 30, 0.48)',
          'stroke-width': String(1.5 / cellPx),
          'stroke-dasharray': `${4.5 / cellPx} ${3.5 / cellPx}`,
          'stroke-linejoin': 'round',
        },
        svg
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

      // Corner registration mark ('R' or 'B') in first cell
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
 * Visual rule:
 * - CW arrows have a RIGHT-SIDE half-barb (decoupled from color).
 * - CCW arrows have a LEFT-SIDE half-barb (decoupled from color).
 */
export function arrowGlyphMarkup(color = 'black', turn = 'CW') {
  const strokeColor = INK_HEX[color] || INK_HEX.black;
  const isCCW = turn === 'CCW';
  // Half-barb: shaft from (20,32) to (20,8), single harpoon barb on right (CW) or left (CCW)
  const barbPath = isCCW
    ? 'M 20 8 L 9.5 19.5'
    : 'M 20 8 L 30.5 19.5';
  // Small curved turn-cue notch near base on the same side as the barb for extra clarity
  const tailTick = isCCW
    ? 'M 20 28 C 14.5 28 13.5 24.5 13.5 23'
    : 'M 20 28 C 25.5 28 26.5 24.5 26.5 23';

  return `
    <svg class="arrow-glyph" viewBox="0 0 40 40" fill="none" aria-label="${color} ${turn} arrow">
      <line x1="20" y1="32" x2="20" y2="8.5" stroke="${strokeColor}" stroke-width="3.4" stroke-linecap="round" />
      <path d="${barbPath}" stroke="${strokeColor}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" />
      <path d="${tailTick}" stroke="${strokeColor}" stroke-width="2.1" stroke-linecap="round" opacity="0.55" />
      <circle cx="20" cy="31.5" r="2.4" fill="${strokeColor}" />
    </svg>
  `;
}
