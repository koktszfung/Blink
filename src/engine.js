/**
 * BLINK— Single-Source-of-Truth Deterministic Simulation Engine
 * Pure, DOM-free ES module imported by both the browser UI and Node.js solver.
 *
 * Hot-path implementation uses flat typed arrays, bitmasks, precompiled level
 * geometry, and zero-allocation per-tick buffers while preserving 100% public
 * API and behavioral compatibility.
 */

export const DIRS = ['U', 'R', 'D', 'L'];

export const DIR_VECTORS = Object.freeze({
  U: [-1, 0],
  R: [0, 1],
  D: [1, 0],
  L: [0, -1],
});

export const TURN_CW = Object.freeze({
  U: 'R',
  R: 'D',
  D: 'L',
  L: 'U',
});

export const TURN_CCW = Object.freeze({
  U: 'L',
  L: 'D',
  D: 'R',
  R: 'U',
});

export const MAX_TICKS = 40;

export const RUNTIME_EVENTS = Object.freeze([
  'WALL_BOUNCE',
  'EDGE_WALL_BOUNCE',
  'PERIMETER_WALL_BOUNCE',
  'STATUE_BOUNCE',
  'EARLY_FREEZE_STATUE',
  'SHARED_GEL_STATUE',
  'CLASH_HEAD_ON',
  'CLASH_PARALLEL',
  'CLASH_CONVERGE',
  'OPAQUE_POCKET_WAKE',
  'SINGLE_GEL_BRAKE_BLACK',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
  'LIGHT_CATCH',
  'COLOR_WALL_BOUNCE',
  'COLOR_WALL_PASS',
]);

// Integer encodings for flat typed-array hot paths
export const DIR_TO_IDX = Object.freeze({ U: 0, R: 1, D: 2, L: 3 });
export const IDX_TO_DIR = Object.freeze(['U', 'R', 'D', 'L']);
export const DIR_DR = new Int8Array([-1, 0, 1, 0]);
export const DIR_DC = new Int8Array([0, 1, 0, -1]);
export const TURN_CW_IDX = new Uint8Array([1, 2, 3, 0]);
export const TURN_CCW_IDX = new Uint8Array([3, 0, 1, 2]);
export const DIR_EDGE_BIT = new Uint8Array([1, 2, 4, 8]); // U=1, R=2, D=4, L=8

export const COLOR_BLACK = 0;
export const COLOR_RED = 1;
export const COLOR_BLUE = 2;
export const COLOR_TO_IDX = Object.freeze({ black: 0, red: 1, blue: 2 });
export const IDX_TO_COLOR = Object.freeze(['black', 'red', 'blue']);

export const POLARITY_DARK = 0;
export const POLARITY_LIGHT = 1;
export const POLARITY_TO_IDX = Object.freeze({ dark: 0, light: 1 });
export const IDX_TO_POLARITY = Object.freeze(['dark', 'light']);

export const TURN_CODE_CW = 0;
export const TURN_CODE_CCW = 1;
export const TURN_TO_IDX = Object.freeze({ CW: 0, CCW: 1 });
export const IDX_TO_TURN = Object.freeze(['CW', 'CCW']);

// Coverage cell bitmasks
export const COV_OPAQUE = 1;
export const COV_RED = 2;
export const COV_BLUE = 4;
export const COV_ANY = 8; // Set whenever >= 1 scrap covers cell (detects overlap)

// Edge-wall bitmasks per cell
export const EDGE_U = 1;
export const EDGE_R = 2;
export const EDGE_D = 4;
export const EDGE_L = 8;

// 2-bit edge-wall color codes packed into edgeColorMask (bits [2*dir .. 2*dir+1])
export const EDGE_COLOR_NONE = 0;
export const EDGE_COLOR_BLACK = 1;
export const EDGE_COLOR_RED = 2;
export const EDGE_COLOR_BLUE = 3;

// Runtime event bitmasks (parallel to RUNTIME_EVENTS)
export const EV_WALL_BOUNCE = 1 << 0;
export const EV_EDGE_WALL_BOUNCE = 1 << 1;
export const EV_PERIMETER_WALL_BOUNCE = 1 << 2;
export const EV_STATUE_BOUNCE = 1 << 3;
export const EV_EARLY_FREEZE_STATUE = 1 << 4;
export const EV_SHARED_GEL_STATUE = 1 << 5;
export const EV_CLASH_HEAD_ON = 1 << 6;
export const EV_CLASH_PARALLEL = 1 << 7;
export const EV_CLASH_CONVERGE = 1 << 8;
export const EV_OPAQUE_POCKET_WAKE = 1 << 9;
export const EV_SINGLE_GEL_BRAKE_BLACK = 1 << 10;
export const EV_SHARED_SHADOW_STATUE = 1 << 11;
export const EV_SEAM_CLASH = 1 << 12;
export const EV_LIGHT_CATCH = 1 << 13;
export const EV_COLOR_WALL_BOUNCE = 1 << 14;
export const EV_COLOR_WALL_PASS = 1 << 15;

// Lookup table indexed by (colorIdx << 3) | (coverMask & 7) -> 1 if hidden/awake, 0 if visible/frozen
export const HIDDEN_TABLE = new Uint8Array([
  // black (0): hidden iff opaque (1) or red+blue (6)
  0, 1, 0, 1, 0, 1, 1, 1,
  // red (1): hidden iff opaque (1) or red (2)
  0, 1, 1, 1, 0, 1, 1, 1,
  // blue (2): hidden iff opaque (1) or blue (4)
  0, 1, 0, 1, 1, 1, 1, 1,
]);

// Polarity-aware awake lookup table indexed by visOffset | (coverMask & 7):
// visOffset = 0 (dark black), 8 (dark red), 16 (dark blue), 24 (light: awake iff completely uncovered)
export const AWAKE_TABLE = new Uint8Array([
  ...HIDDEN_TABLE,
  // light (24): awake iff completely uncovered (coverMask & 7 === 0)
  1, 0, 0, 0, 0, 0, 0, 0,
]);

// Action codes inside simulateBlink
const ACT_FROZEN = 0;
const ACT_MOVE = 1;
const ACT_TURN = 2;

const OPT_CHARS = '.OROBOOO';

// Module-level reusable scratch buffers (non-reentrant single-threaded hot path)
let _capCells = 64;
let _capArrows = 16;

let _coverMask = new Uint8Array(_capCells);
let _pocketZones = new Int16Array(_capCells);
let _bfsQueue = new Int16Array(_capCells);
let _frozenAt = new Int16Array(_capCells).fill(-1);
let _destFirst = new Int16Array(_capCells).fill(-1);
let _destCount = new Uint8Array(_capCells);
let _destTouched = new Int16Array(_capCells);
let _zoneFirstRed = new Int16Array(_capCells).fill(-1);
let _zoneFirstBlue = new Int16Array(_capCells).fill(-1);
let _zoneTouched = new Int16Array(_capCells);

let _aR = new Int16Array(_capArrows);
let _aC = new Int16Array(_capArrows);
let _aCell = new Int16Array(_capArrows);
let _aDir = new Uint8Array(_capArrows);
let _aTurn = new Uint8Array(_capArrows);
let _aColor = new Uint8Array(_capArrows);
let _aPolarity = new Uint8Array(_capArrows);
let _aVisOffset = new Uint8Array(_capArrows);
let _aMoved = new Uint8Array(_capArrows);
let _awake = new Uint8Array(_capArrows);
let _action = new Uint8Array(_capArrows);
let _edgeBlocked = new Uint8Array(_capArrows);
let _edgePass = new Uint8Array(_capArrows);
let _nextR = new Int16Array(_capArrows);
let _nextC = new Int16Array(_capArrows);
let _nextCell = new Int16Array(_capArrows);
let _destNext = new Int16Array(_capArrows);
let _offBoardIdx = new Int16Array(_capArrows);

const _seenNum = new Float64Array(MAX_TICKS + 2);
const _seenBig = new Array(MAX_TICKS + 2);

function ensureCellScratch(size) {
  if (size <= _capCells) return;
  let cap = _capCells;
  while (cap < size) cap *= 2;
  _capCells = cap;
  _coverMask = new Uint8Array(cap);
  _pocketZones = new Int16Array(cap);
  _bfsQueue = new Int16Array(cap);
  _frozenAt = new Int16Array(cap).fill(-1);
  _destFirst = new Int16Array(cap).fill(-1);
  _destCount = new Uint8Array(cap);
  _destTouched = new Int16Array(cap);
  _zoneFirstRed = new Int16Array(cap).fill(-1);
  _zoneFirstBlue = new Int16Array(cap).fill(-1);
  _zoneTouched = new Int16Array(cap);
}

function ensureArrowScratch(n) {
  if (n <= _capArrows) return;
  let cap = _capArrows;
  while (cap < n) cap *= 2;
  _capArrows = cap;
  _aR = new Int16Array(cap);
  _aC = new Int16Array(cap);
  _aCell = new Int16Array(cap);
  _aDir = new Uint8Array(cap);
  _aTurn = new Uint8Array(cap);
  _aColor = new Uint8Array(cap);
  _aPolarity = new Uint8Array(cap);
  _aVisOffset = new Uint8Array(cap);
  _aMoved = new Uint8Array(cap);
  _awake = new Uint8Array(cap);
  _action = new Uint8Array(cap);
  _edgeBlocked = new Uint8Array(cap);
  _edgePass = new Uint8Array(cap);
  _nextR = new Int16Array(cap);
  _nextC = new Int16Array(cap);
  _nextCell = new Int16Array(cap);
  _destNext = new Int16Array(cap);
  _offBoardIdx = new Int16Array(cap);
}

/**
 * Canonical string key for a thin edge wall [r, c, "H" | "V"].
 * - [r, c, "H"]: horizontal edge along top boundary of cell [r, c] (0 <= r <= rows, 0 <= c < cols)
 * - [r, c, "V"]: vertical edge along left boundary of cell [r, c] (0 <= r < rows, 0 <= c <= cols)
 */
export function edgeWallKey(r, c, orient) {
  return `${r},${c},${orient}`;
}

/**
 * Return normalized color of an edge wall tuple: "black" | "red" | "blue".
 */
export function edgeWallColor(edge) {
  if (Array.isArray(edge) && edge.length >= 4) {
    if (edge[3] === 'red' || edge[3] === 'blue') return edge[3];
  }
  return 'black';
}

/**
 * Returns true iff the edge wall tuple is a colored permeable thin wall ("red" or "blue").
 */
export function isColoredEdgeWall(edge) {
  return Array.isArray(edge) && (edge[3] === 'red' || edge[3] === 'blue');
}

/**
 * Validate whether an edge wall tuple [r, c, orient] or [r, c, orient, color] is valid for a rows x cols grid.
 */
export function isValidEdgeWall(rows, cols, edge) {
  if (!Array.isArray(edge) || (edge.length !== 3 && edge.length !== 4)) return false;
  const [r, c, orient] = edge;
  if (!Number.isInteger(r) || !Number.isInteger(c)) return false;
  if (edge.length === 4 && edge[3] !== 'black' && edge[3] !== 'red' && edge[3] !== 'blue') {
    return false;
  }
  if (orient === 'H') return r >= 0 && r <= rows && c >= 0 && c < cols;
  if (orient === 'V') return r >= 0 && r < rows && c >= 0 && c <= cols;
  return false;
}

/**
 * Returns true iff the edge lies on the outer perimeter of a rows x cols board.
 */
export function isPerimeterEdgeWall(rows, cols, r, c, orient) {
  if (orient === 'H') return r === 0 || r === rows;
  if (orient === 'V') return c === 0 || c === cols;
  return false;
}

/**
 * Return the [r, c, orient] edge crossed when an arrow at [r, c] attempts to step in direction `dir`.
 */
export function edgeWallForStep(r, c, dir) {
  if (dir === 'U') return [r, c, 'H'];
  if (dir === 'D') return [r + 1, c, 'H'];
  if (dir === 'L') return [r, c, 'V'];
  if (dir === 'R') return [r, c + 1, 'V'];
  return null;
}

/**
 * Build a fast-lookup Map of valid edge wall keys -> "black" | "red" | "blue" from level.edgeWalls.
 */
export function buildEdgeWallMap(level) {
  const map = new Map();
  const edgeWalls = level?.edgeWalls;
  if (!Array.isArray(edgeWalls) || edgeWalls.length === 0) return map;
  const rows = level.rows;
  const cols = level.cols;
  for (let i = 0; i < edgeWalls.length; i++) {
    const ew = edgeWalls[i];
    if (isValidEdgeWall(rows, cols, ew)) {
      map.set(edgeWallKey(ew[0], ew[1], ew[2]), edgeWallColor(ew));
    }
  }
  return map;
}

/**
 * Build a fast-lookup Set of valid edge wall keys from level.edgeWalls.
 */
export function buildEdgeWallSet(level) {
  const set = new Set();
  const edgeWalls = level?.edgeWalls;
  if (!Array.isArray(edgeWalls) || edgeWalls.length === 0) return set;
  const rows = level.rows;
  const cols = level.cols;
  for (let i = 0; i < edgeWalls.length; i++) {
    const ew = edgeWalls[i];
    if (isValidEdgeWall(rows, cols, ew)) {
      set.add(edgeWallKey(ew[0], ew[1], ew[2]));
    }
  }
  return set;
}

/**
 * Check whether an arrow at [r, c] attempting direction `dir` is blocked by an edge wall.
 * Accepts either a Map (from buildEdgeWallMap) or a Set (from buildEdgeWallSet).
 * When `edgeMapOrSet` is a Map and `arrowColor` is given, matching colored walls do NOT block.
 */
export function hasEdgeWall(edgeMapOrSet, r, c, dir, arrowColor = null) {
  if (!edgeMapOrSet || edgeMapOrSet.size === 0) return false;
  let key = null;
  if (dir === 'U') key = edgeWallKey(r, c, 'H');
  else if (dir === 'D') key = edgeWallKey(r + 1, c, 'H');
  else if (dir === 'L') key = edgeWallKey(r, c, 'V');
  else if (dir === 'R') key = edgeWallKey(r, c + 1, 'V');
  else return false;

  if (edgeMapOrSet instanceof Map) {
    const edgeColor = edgeMapOrSet.get(key);
    if (!edgeColor) return false;
    if (!arrowColor) return true;
    return edgeColor === 'black' || edgeColor !== arrowColor;
  }
  return edgeMapOrSet.has(key);
}

/**
 * Return all 2 * rows + 2 * cols outer perimeter edge walls for a rows x cols board.
 */
export function getPerimeterEdgeWalls(rows, cols) {
  const edges = [];
  for (let c = 0; c < cols; c++) edges.push([0, c, 'H']);
  for (let c = 0; c < cols; c++) edges.push([rows, c, 'H']);
  for (let r = 0; r < rows; r++) edges.push([r, 0, 'V']);
  for (let r = 0; r < rows; r++) edges.push([r, cols, 'V']);
  return edges;
}

/**
 * Returns true iff all 2 * rows + 2 * cols outer perimeter edges are present in level.edgeWalls
 * and are solid "black" (opaque to all arrow colors).
 */
export function isPerimeterSealed(level) {
  if (!level || !Number.isInteger(level.rows) || !Number.isInteger(level.cols)) return false;
  if (level.rows <= 0 || level.cols <= 0) return false;
  const edgeMap = buildEdgeWallMap(level);
  if (edgeMap.size < 2 * level.rows + 2 * level.cols) return false;
  for (let c = 0; c < level.cols; c++) {
    if (edgeMap.get(edgeWallKey(0, c, 'H')) !== 'black') return false;
    if (edgeMap.get(edgeWallKey(level.rows, c, 'H')) !== 'black') return false;
  }
  for (let r = 0; r < level.rows; r++) {
    if (edgeMap.get(edgeWallKey(r, 0, 'V')) !== 'black') return false;
    if (edgeMap.get(edgeWallKey(r, level.cols, 'V')) !== 'black') return false;
  }
  return true;
}

/**
 * Darkness manufactured strictly by overlapping Red + Blue gels (no opaque scrap).
 */
export function isOpaquePocket(cell) {
  return !cell.hasOpaque && cell.hasRed && cell.hasBlue;
}

/**
 * Returns "red" or "blue" if cell is covered strictly by a single gel color (no opaque, no dual-gel), else null.
 */
export function singleGelColor(cell) {
  if (!cell.hasOpaque && cell.hasRed && !cell.hasBlue) return 'red';
  if (!cell.hasOpaque && cell.hasBlue && !cell.hasRed) return 'blue';
  return null;
}

/**
 * Returns optical visibility category for a cell: "OPAQUE" | "RED" | "BLUE" | "LIT".
 */
export function opticalState(cell) {
  if (cell.hasOpaque || (cell.hasRed && cell.hasBlue)) return 'OPAQUE';
  if (cell.hasRed) return 'RED';
  if (cell.hasBlue) return 'BLUE';
  return 'LIT';
}

/**
 * Subtractive optical visibility matrix (polarity-aware):
 * - polarity === "dark" (default):
 *   - OPAQUE DARK (opaque OR red+blue): hides black, red, blue (AWAKE)
 *   - RED-ONLY: hides red; blue & black remain visible (FROZEN)
 *   - BLUE-ONLY: hides blue; red & black remain visible (FROZEN)
 *   - LIT: all visible (FROZEN)
 * - polarity === "light":
 *   - LIT (!hasOpaque && !hasRed && !hasBlue): AWAKE
 *   - Covered by any scrap: FROZEN
 */
export function isArrowAwake(cell, color = 'black', polarity = 'dark') {
  if (polarity === 'light') {
    return !cell.hasOpaque && !cell.hasRed && !cell.hasBlue;
  }
  if (color === 'red') return cell.hasOpaque || cell.hasRed;
  if (color === 'blue') return cell.hasOpaque || cell.hasBlue;
  return cell.hasOpaque || (cell.hasRed && cell.hasBlue);
}

export function isArrowHidden(cell, color = 'black', polarity = 'dark') {
  return isArrowAwake(cell, color, polarity);
}

/**
 * Validate whether a scrap can be placed at anchor [ar, ac] within grid bounds.
 * Scraps may always overlap other scraps and walls.
 */
export function isValidScrapPlacement(rows, cols, scrap, anchor) {
  if (!anchor) return false;
  const [ar, ac] = anchor;
  for (let i = 0; i < scrap.shape.length; i++) {
    const r = ar + scrap.shape[i][0];
    const c = ac + scrap.shape[i][1];
    if (r < 0 || r >= rows || c < 0 || c >= cols) return false;
  }
  return true;
}

/**
 * Validate whether an arrow can be placed at [r, c] in switcheroo mode:
 * must be in bounds, non-wall, non-target, and unoccupied by another arrow.
 */
export function isValidArrowPlacement(level, r, c, occupiedKeys = null) {
  if (r < 0 || r >= level.rows || c < 0 || c >= level.cols) return false;
  if (level.walls && level.walls.some(([wr, wc]) => wr === r && wc === c)) return false;
  if (level.targets && level.targets.some(([tr, tc]) => tr === r && tc === c)) return false;
  if (occupiedKeys && occupiedKeys.has(`${r},${c}`)) return false;
  return true;
}

/**
 * Precompile immutable level geometry into flat typed arrays & bitmasks.
 * Can be passed via `options.compiled` to `simulateBlink` / `simulateLevel`
 * to eliminate all per-call setup allocations during solver sweeps.
 */
export function compileLevel(level) {
  const rows = level.rows;
  const cols = level.cols;
  const size = rows * cols;

  const wallGrid = new Uint8Array(size);
  const walls = level.walls || [];
  for (let i = 0; i < walls.length; i++) {
    const wr = walls[i][0];
    const wc = walls[i][1];
    if (wr >= 0 && wr < rows && wc >= 0 && wc < cols) {
      wallGrid[wr * cols + wc] = 1;
    }
  }

  const edgeMask = new Uint8Array(size);
  const edgeColorMask = new Uint8Array(size);
  let hasAnyEdgeWalls = false;
  let hasColoredEdgeWalls = false;
  const edgeWalls = level.edgeWalls;
  if (Array.isArray(edgeWalls) && edgeWalls.length > 0) {
    for (let i = 0; i < edgeWalls.length; i++) {
      const ew = edgeWalls[i];
      if (!isValidEdgeWall(rows, cols, ew)) continue;
      hasAnyEdgeWalls = true;
      const er = ew[0];
      const ec = ew[1];
      const ecCode =
        ew[3] === 'red'
          ? EDGE_COLOR_RED
          : ew[3] === 'blue'
            ? EDGE_COLOR_BLUE
            : EDGE_COLOR_BLACK;
      if (ecCode >= EDGE_COLOR_RED) hasColoredEdgeWalls = true;
      if (ew[2] === 'H') {
        if (er < rows) {
          const idx = er * cols + ec;
          edgeMask[idx] |= EDGE_U;
          edgeColorMask[idx] = (edgeColorMask[idx] & ~3) | ecCode;
        }
        if (er > 0) {
          const idx = (er - 1) * cols + ec;
          edgeMask[idx] |= EDGE_D;
          edgeColorMask[idx] = (edgeColorMask[idx] & ~(3 << 4)) | (ecCode << 4);
        }
      } else {
        if (ec < cols) {
          const idx = er * cols + ec;
          edgeMask[idx] |= EDGE_L;
          edgeColorMask[idx] = (edgeColorMask[idx] & ~(3 << 6)) | (ecCode << 6);
        }
        if (ec > 0) {
          const idx = er * cols + (ec - 1);
          edgeMask[idx] |= EDGE_R;
          edgeColorMask[idx] = (edgeColorMask[idx] & ~(3 << 2)) | (ecCode << 2);
        }
      }
    }
  }

  const targets = level.targets || [];
  const targetCells = new Int16Array(targets.length);
  const targetMask = new Uint8Array(size);
  for (let i = 0; i < targets.length; i++) {
    const idx = targets[i][0] * cols + targets[i][1];
    targetCells[i] = idx;
    if (idx >= 0 && idx < size) targetMask[idx] = 1;
  }

  const rawScraps = level.scraps || [];
  const scraps = new Array(rawScraps.length);
  let hasRedScrap = false;
  let hasBlueScrap = false;
  for (let i = 0; i < rawScraps.length; i++) {
    const s = rawScraps[i];
    const kindBit = s.kind === 'opaque' ? COV_OPAQUE : s.kind === 'red' ? COV_RED : s.kind === 'blue' ? COV_BLUE : 0;
    if (kindBit === COV_RED) hasRedScrap = true;
    if (kindBit === COV_BLUE) hasBlueScrap = true;
    const shape = s.shape || [];
    const dr = new Int8Array(shape.length);
    const dc = new Int8Array(shape.length);
    let minR = 127;
    let maxR = -128;
    let minC = 127;
    let maxC = -128;
    for (let k = 0; k < shape.length; k++) {
      const r0 = shape[k][0];
      const c0 = shape[k][1];
      dr[k] = r0;
      dc[k] = c0;
      if (r0 < minR) minR = r0;
      if (r0 > maxR) maxR = r0;
      if (c0 < minC) minC = c0;
      if (c0 > maxC) maxC = c0;
    }
    scraps[i] = {
      id: s.id,
      kindBit,
      len: shape.length,
      dr,
      dc,
      minR,
      maxR,
      minC,
      maxC,
      pinnedAt: s.pinnedAt ?? null,
    };
  }

  return {
    rows,
    cols,
    size,
    wallGrid,
    edgeMask,
    edgeColorMask,
    hasAnyEdgeWalls,
    hasColoredEdgeWalls,
    targetCells,
    targetMask,
    numTargets: targets.length,
    scraps,
    canHaveOpaquePocket: hasRedScrap && hasBlueScrap,
  };
}

/**
 * Stamp scrap placements into a flat Uint8Array coverage mask (indexed r * cols + c).
 * Bits: COV_OPAQUE=1, COV_RED=2, COV_BLUE=4, COV_ANY=8.
 * Returns { hasScrapOverlap, hasOpaquePocket }.
 */
export function stampCoverageMask(rows, cols, compiledScraps, placements, outMask) {
  const size = rows * cols;
  outMask.fill(0, 0, size);
  let hasScrapOverlap = false;
  let hasPocket = false;

  for (let i = 0; i < compiledScraps.length; i++) {
    const scrap = compiledScraps[i];
    const anchor = placements ? placements[i] : scrap.pinnedAt;
    if (!anchor) continue;
    const ar = anchor[0];
    const ac = anchor[1];
    const kindBit = scrap.kindBit;
    const dr = scrap.dr;
    const dc = scrap.dc;
    const len = scrap.len;
    for (let k = 0; k < len; k++) {
      const r = ar + dr[k];
      const c = ac + dc[k];
      if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
      const idx = r * cols + c;
      const prev = outMask[idx];
      if (prev & COV_ANY) hasScrapOverlap = true;
      const next = prev | COV_ANY | kindBit;
      outMask[idx] = next;
    }
  }

  if (hasScrapOverlap) {
    for (let idx = 0; idx < size; idx++) {
      if ((outMask[idx] & 7) === 6) {
        hasPocket = true;
        break;
      }
    }
  }

  return { hasScrapOverlap, hasOpaquePocket: hasPocket };
}

/**
 * Hash a flat coverage mask into the exact canonical optical visibility string
 * (identical to hashOpticalGrid).
 */
export function hashCoverageMask(mask, size) {
  let out = '';
  for (let idx = 0; idx < size; idx++) {
    out += OPT_CHARS[mask[idx] & 7];
  }
  return out;
}

/**
 * Compute 4-connected component IDs for opaque-pocket cells ((mask[idx] & 7) === 6)
 * into a flat Int16Array (outZones). Returns number of zones.
 */
export function computeOpaquePocketZonesFlat(mask, rows, cols, outZones) {
  const size = rows * cols;
  ensureCellScratch(size);
  outZones.fill(-1, 0, size);
  let nextZone = 0;
  const queue = _bfsQueue;

  for (let idx = 0; idx < size; idx++) {
    if (outZones[idx] !== -1 || (mask[idx] & 7) !== 6) continue;
    const zid = nextZone++;
    outZones[idx] = zid;
    let head = 0;
    let tail = 0;
    queue[tail++] = idx;
    while (head < tail) {
      const cur = queue[head++];
      const cr = (cur / cols) | 0;
      const cc = cur - cr * cols;
      if (cr > 0) {
        const nIdx = cur - cols;
        if (outZones[nIdx] === -1 && (mask[nIdx] & 7) === 6) {
          outZones[nIdx] = zid;
          queue[tail++] = nIdx;
        }
      }
      if (cr + 1 < rows) {
        const nIdx = cur + cols;
        if (outZones[nIdx] === -1 && (mask[nIdx] & 7) === 6) {
          outZones[nIdx] = zid;
          queue[tail++] = nIdx;
        }
      }
      if (cc > 0) {
        const nIdx = cur - 1;
        if (outZones[nIdx] === -1 && (mask[nIdx] & 7) === 6) {
          outZones[nIdx] = zid;
          queue[tail++] = nIdx;
        }
      }
      if (cc + 1 < cols) {
        const nIdx = cur + 1;
        if (outZones[nIdx] === -1 && (mask[nIdx] & 7) === 6) {
          outZones[nIdx] = zid;
          queue[tail++] = nIdx;
        }
      }
    }
  }

  return nextZone;
}

/**
 * Compute per-cell optical coverage grid from scraps and their anchors.
 * `placements` is an array parallel to `scraps` where each entry is `[r, c]` or `null` (unused),
 * or falls back to `scrap.pinnedAt` when omitted.
 */
export function computeVisibilityGrid(rows, cols, scraps, placements = null) {
  const grid = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({
      hasOpaque: false,
      hasRed: false,
      hasBlue: false,
      scrapCount: 0,
    }))
  );

  let hasScrapOverlap = false;

  for (let i = 0; i < scraps.length; i++) {
    const scrap = scraps[i];
    const anchor = placements ? placements[i] : scrap.pinnedAt ?? null;
    if (!anchor) continue;
    const [ar, ac] = anchor;
    for (let k = 0; k < scrap.shape.length; k++) {
      const r = ar + scrap.shape[k][0];
      const c = ac + scrap.shape[k][1];
      if (r < 0 || r >= rows || c < 0 || c >= cols) continue;
      const cell = grid[r][c];
      cell.scrapCount++;
      if (cell.scrapCount >= 2) hasScrapOverlap = true;
      if (scrap.kind === 'opaque') cell.hasOpaque = true;
      else if (scrap.kind === 'red') cell.hasRed = true;
      else if (scrap.kind === 'blue') cell.hasBlue = true;
    }
  }

  return { grid, hasScrapOverlap };
}

/**
 * Hash the effective optical visibility matrix (LIT / RED / BLUE / OPAQUE per cell).
 * Two scrap placements with identical optical hash produce identical simulation behavior.
 */
export function hashOpticalGrid(grid) {
  let out = '';
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r];
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell.hasOpaque || (cell.hasRed && cell.hasBlue)) out += 'O';
      else if (cell.hasRed) out += 'R';
      else if (cell.hasBlue) out += 'B';
      else out += '.';
    }
  }
  return out;
}

/**
 * Convert an event bitmask into an array of RUNTIME_EVENTS names.
 */
export function eventMaskToArray(mask) {
  if (mask === 0) return [];
  const out = [];
  for (let i = 0; i < RUNTIME_EVENTS.length; i++) {
    if (mask & (1 << i)) out.push(RUNTIME_EVENTS[i]);
  }
  return out;
}

/**
 * Run a single deterministic Blink from `initialArrows` under `scrapPlacements`.
 *
 * @param {object} level - Level definition ({ rows, cols, walls, targets, scraps })
 * @param {Array<object>} initialArrows - [{ id, r, c, dir, turn, color }]
 * @param {Array<[number, number] | null> | null} scrapPlacements - Parallel to level.scraps
 * @param {object} [options]
 * @param {boolean} [options.recordFrames=false] - Record per-tick animation/trace frames
 * @param {boolean} [options.recordEventLog=true] - Record detailed per-event log entries
 * @param {object} [options.compiled=null] - Optional precompiled level from compileLevel(level)
 * @param {Uint8Array} [options.coverMask=null] - Optional precomputed flat coverage mask
 * @param {boolean} [options.hasScrapOverlap] - Required when options.coverMask is provided
 * @param {boolean} [options.hasOpaquePocket] - Optional hint when options.coverMask is provided
 * @param {Int16Array} [options.pocketZones=null] - Optional precomputed opaque pocket zone IDs
 * @param {boolean} [options.skipFinalArrows=false] - Skip allocating finalArrows objects
 * @param {boolean} [options.skipEventsArray=false] - Skip allocating events string array (read eventMask)
 * @returns {object}
 */
export function simulateBlink(level, initialArrows, scrapPlacements = null, options = {}) {
  const recordFrames = Boolean(options.recordFrames);
  const recordEventLog = options.recordEventLog !== undefined ? Boolean(options.recordEventLog) : true;
  const skipFinalArrows = Boolean(options.skipFinalArrows);
  const skipEventsArray = Boolean(options.skipEventsArray);

  const comp = options.compiled || compileLevel(level);
  const rows = comp.rows;
  const cols = comp.cols;
  const size = comp.size;
  const wallGrid = comp.wallGrid;
  const edgeColorMask = comp.edgeColorMask;
  const hasAnyEdgeWalls = comp.hasAnyEdgeWalls;
  const targetCells = comp.targetCells;
  const numTargets = comp.numTargets;

  const n = initialArrows.length;
  ensureCellScratch(size);
  ensureArrowScratch(n);

  // Coverage mask & opaque pocket zones
  let coverMask;
  let hasScrapOverlap;
  let hasAnyPocket;
  let pocketZones = null;

  if (options.coverMask) {
    coverMask = options.coverMask;
    hasScrapOverlap = Boolean(options.hasScrapOverlap);
    if (options.hasOpaquePocket !== undefined) {
      hasAnyPocket = Boolean(options.hasOpaquePocket);
    } else if (comp.canHaveOpaquePocket) {
      hasAnyPocket = false;
      for (let idx = 0; idx < size; idx++) {
        if ((coverMask[idx] & 7) === 6) {
          hasAnyPocket = true;
          break;
        }
      }
    } else {
      hasAnyPocket = false;
    }
    if (hasAnyPocket && options.pocketZones) {
      pocketZones = options.pocketZones;
    }
  } else {
    coverMask = _coverMask;
    const stamped = stampCoverageMask(rows, cols, comp.scraps, scrapPlacements, coverMask);
    hasScrapOverlap = stamped.hasScrapOverlap;
    hasAnyPocket = stamped.hasOpaquePocket;
  }

  // Load arrows into flat scratch typed arrays
  const aR = _aR;
  const aC = _aC;
  const aCell = _aCell;
  const aDir = _aDir;
  const aTurn = _aTurn;
  const aColor = _aColor;
  const aPolarity = _aPolarity;
  const aVisOffset = _aVisOffset;
  const aMoved = _aMoved;
  const awake = _awake;
  const action = _action;
  const edgeBlocked = _edgeBlocked;
  const edgePass = _edgePass;
  const nextR = _nextR;
  const nextC = _nextC;
  const nextCell = _nextCell;
  const frozenAt = _frozenAt;
  const destFirst = _destFirst;
  const destCount = _destCount;
  const destNext = _destNext;
  const destTouched = _destTouched;
  const offBoardIdx = _offBoardIdx;

  // Arrow IDs only needed when logging events, recording frames, or building finalArrows
  const needIds = recordEventLog || recordFrames || !skipFinalArrows;
  const arrowIds = needIds ? new Array(n) : null;
  for (let i = 0; i < n; i++) {
    const a = initialArrows[i];
    if (needIds) arrowIds[i] = a.id ?? `A${i + 1}`;
    const r = a.r;
    const c = a.c;
    aR[i] = r;
    aC[i] = c;
    aCell[i] = r * cols + c;
    aDir[i] = DIR_TO_IDX[a.dir];
    aTurn[i] = a.turn === 'CCW' ? TURN_CODE_CCW : TURN_CODE_CW;
    const colCode = a.color === 'red' ? COLOR_RED : a.color === 'blue' ? COLOR_BLUE : COLOR_BLACK;
    aColor[i] = colCode;
    const polCode = a.polarity === 'light' ? POLARITY_LIGHT : POLARITY_DARK;
    aPolarity[i] = polCode;
    aVisOffset[i] = polCode === POLARITY_LIGHT ? 24 : colCode << 3;
    aMoved[i] = 0;
  }

  // Determine exact lossless state-hash mode for loop guard
  const stride = size * 4;
  // Check if stride^n <= Number.MAX_SAFE_INTEGER (9007199254740991)
  const useNumericHash = n === 0 || Math.pow(stride, n) <= 9007199254740991;
  const bigStride = useNumericHash ? 0n : BigInt(stride);
  let seenCount = 0;

  let eventMask = 0;
  const eventLog = recordEventLog ? [] : null;
  const frames = recordFrames ? [] : null;

  let tick = 0;
  let status = 'SETTLED';

  while (true) {
    // Step 1: Check awake set
    let anyAwake = false;
    for (let i = 0; i < n; i++) {
      const isAwake = AWAKE_TABLE[aVisOffset[i] | (coverMask[aCell[i]] & 7)];
      awake[i] = isAwake;
      if (isAwake) anyAwake = true;
    }

    if (!anyAwake) {
      status = 'SETTLED';
      break;
    }

    // Loop guard (before applying next tick)
    if (useNumericHash) {
      let stateKey = 0;
      for (let i = 0; i < n; i++) {
        stateKey = stateKey * stride + ((aCell[i] << 2) | aDir[i]);
      }
      let seen = false;
      for (let s = 0; s < seenCount; s++) {
        if (_seenNum[s] === stateKey) {
          seen = true;
          break;
        }
      }
      if (seen) {
        status = 'LOOP';
        break;
      }
      _seenNum[seenCount++] = stateKey;
    } else {
      let stateKey = 0n;
      for (let i = 0; i < n; i++) {
        stateKey = stateKey * bigStride + BigInt((aCell[i] << 2) | aDir[i]);
      }
      let seen = false;
      for (let s = 0; s < seenCount; s++) {
        if (_seenBig[s] === stateKey) {
          seen = true;
          break;
        }
      }
      if (seen) {
        status = 'LOOP';
        break;
      }
      _seenBig[seenCount++] = stateKey;
    }

    tick++;
    if (tick > MAX_TICKS) {
      status = 'LOOP';
      tick = MAX_TICKS;
      break;
    }

    // Step 1 causal check: OPAQUE_POCKET_WAKE
    if (hasAnyPocket) {
      let touchedZones = 0;
      for (let i = 0; i < n; i++) {
        if (!awake[i]) continue;
        const cellIdx = aCell[i];
        if ((coverMask[cellIdx] & 7) !== 6) continue;
        const colCode = aColor[i];
        if (colCode === COLOR_BLACK) {
          eventMask |= EV_OPAQUE_POCKET_WAKE;
          if (recordEventLog) {
            eventLog.push({
              tick,
              event: 'OPAQUE_POCKET_WAKE',
              arrows: [arrowIds[i]],
              cell: [aR[i], aC[i]],
            });
          }
        } else {
          if (pocketZones === null) {
            pocketZones = _pocketZones;
            computeOpaquePocketZonesFlat(coverMask, rows, cols, pocketZones);
          }
          const zid = pocketZones[cellIdx];
          if (_zoneFirstRed[zid] === -1 && _zoneFirstBlue[zid] === -1) {
            _zoneTouched[touchedZones++] = zid;
          }
          if (colCode === COLOR_RED) {
            if (_zoneFirstRed[zid] === -1) _zoneFirstRed[zid] = i;
          } else if (colCode === COLOR_BLUE) {
            if (_zoneFirstBlue[zid] === -1) _zoneFirstBlue[zid] = i;
          }
        }
      }
      for (let z = 0; z < touchedZones; z++) {
        const zid = _zoneTouched[z];
        const ri = _zoneFirstRed[zid];
        const bi = _zoneFirstBlue[zid];
        if (ri !== -1 && bi !== -1) {
          eventMask |= EV_OPAQUE_POCKET_WAKE;
          if (recordEventLog) {
            eventLog.push({
              tick,
              event: 'OPAQUE_POCKET_WAKE',
              arrows: [arrowIds[ri], arrowIds[bi]],
              cell: [aR[ri], aC[ri]],
            });
          }
        }
        _zoneFirstRed[zid] = -1;
        _zoneFirstBlue[zid] = -1;
      }
    }

    // Step 2: Check edge walls FIRST (before OFF_BOARD), then propose moves & OFF_BOARD check
    let offBoardCountTick = 0;
    for (let i = 0; i < n; i++) {
      if (!awake[i]) {
        edgeBlocked[i] = 0;
        edgePass[i] = 0;
        nextR[i] = aR[i];
        nextC[i] = aC[i];
        nextCell[i] = aCell[i];
        action[i] = ACT_FROZEN;
        continue;
      }
      const d = aDir[i];
      if (hasAnyEdgeWalls) {
        const ec = (edgeColorMask[aCell[i]] >> (d << 1)) & 3;
        if (ec !== 0) {
          // Blocked iff solid black (1) OR colored edge not matching arrow color
          if (ec === EDGE_COLOR_BLACK || ec !== aColor[i] + 1) {
            edgeBlocked[i] = ec;
            edgePass[i] = 0;
            nextR[i] = aR[i];
            nextC[i] = aC[i];
            nextCell[i] = aCell[i];
            action[i] = ACT_TURN;
            continue;
          }
          // Matching colored wall: arrow is permeable to this edge
          edgeBlocked[i] = 0;
          edgePass[i] = ec;
        } else {
          edgeBlocked[i] = 0;
          edgePass[i] = 0;
        }
      } else {
        edgeBlocked[i] = 0;
        edgePass[i] = 0;
      }
      const nr = aR[i] + DIR_DR[d];
      const nc = aC[i] + DIR_DC[d];
      nextR[i] = nr;
      nextC[i] = nc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
        nextCell[i] = -1;
        offBoardIdx[offBoardCountTick++] = i;
      } else {
        nextCell[i] = nr * cols + nc;
        action[i] = ACT_MOVE;
      }
    }

    if (offBoardCountTick > 0) {
      status = 'OFF_BOARD';
      if (recordFrames) {
        const offBoardList = new Array(offBoardCountTick);
        for (let k = 0; k < offBoardCountTick; k++) {
          const idx = offBoardIdx[k];
          offBoardList[k] = {
            id: arrowIds[idx],
            from: [aR[idx], aC[idx]],
            to: [nextR[idx], nextC[idx]],
            dir: IDX_TO_DIR[aDir[idx]],
            color: IDX_TO_COLOR[aColor[idx]],
            polarity: IDX_TO_POLARITY[aPolarity[idx]],
          };
        }
        const frameActions = new Array(n);
        for (let i = 0; i < n; i++) {
          const isOob = nextCell[i] === -1;
          const actStr = isOob
            ? 'OFF_BOARD'
            : edgeBlocked[i]
              ? 'TURN'
              : awake[i]
                ? 'MOVE'
                : 'FROZEN';
          const dStr = IDX_TO_DIR[aDir[i]];
          frameActions[i] = {
            id: arrowIds[i],
            action: actStr,
            from: [aR[i], aC[i]],
            to: [nextR[i], nextC[i]],
            fromDir: dStr,
            toDir: dStr,
            color: IDX_TO_COLOR[aColor[i]],
            polarity: IDX_TO_POLARITY[aPolarity[i]],
            turn: IDX_TO_TURN[aTurn[i]],
          };
        }
        frames.push({
          tick,
          status: 'OFF_BOARD',
          offBoard: offBoardList,
          actions: frameActions,
          bumps: [],
          clashes: [],
          freezes: [],
        });
      }
      break;
    }

    // Step 3: Resolve collisions & turns (iterative fixed point)
    const bumps = recordFrames ? [] : null;
    const clashes = recordFrames ? [] : null;

    // Emit edge-wall bounce events for edge-blocked arrows
    if (hasAnyEdgeWalls) {
      for (let i = 0; i < n; i++) {
        const eb = edgeBlocked[i];
        if (!eb) continue;
        const r = aR[i];
        const c = aC[i];
        const d = aDir[i];
        const isColored = eb >= EDGE_COLOR_RED;
        eventMask |= EV_WALL_BOUNCE | EV_EDGE_WALL_BOUNCE;
        const isPerim =
          (d === 0 && r === 0) ||
          (d === 1 && c === cols - 1) ||
          (d === 2 && r === rows - 1) ||
          (d === 3 && c === 0);
        if (isPerim) eventMask |= EV_PERIMETER_WALL_BOUNCE;
        if (isColored) eventMask |= EV_COLOR_WALL_BOUNCE;
        if (recordEventLog) {
          const edgeColor = eb === EDGE_COLOR_RED ? 'red' : eb === EDGE_COLOR_BLUE ? 'blue' : null;
          const edge = isColored
            ? d === 0
              ? [r, c, 'H', edgeColor]
              : d === 2
                ? [r + 1, c, 'H', edgeColor]
                : d === 3
                  ? [r, c, 'V', edgeColor]
                  : [r, c + 1, 'V', edgeColor]
            : d === 0
              ? [r, c, 'H']
              : d === 2
                ? [r + 1, c, 'H']
                : d === 3
                  ? [r, c, 'V']
                  : [r, c + 1, 'V'];
          const ids = [arrowIds[i]];
          const cellArr = [r, c];
          eventLog.push({ tick, event: 'WALL_BOUNCE', arrows: ids, cell: cellArr, edge });
          eventLog.push({ tick, event: 'EDGE_WALL_BOUNCE', arrows: ids, cell: cellArr, edge });
          if (isPerim) {
            eventLog.push({ tick, event: 'PERIMETER_WALL_BOUNCE', arrows: ids, cell: cellArr, edge });
          }
          if (isColored) {
            eventLog.push({ tick, event: 'COLOR_WALL_BOUNCE', arrows: ids, cell: cellArr, edge, edgeColor });
          }
        }
        if (recordFrames) bumps.push([r, c]);
      }
    }

    // Pre-index FROZEN arrows by cell for O(1) lookup (clear only touched cells after Step 3)
    for (let i = 0; i < n; i++) {
      if (action[i] === ACT_FROZEN) {
        frozenAt[aCell[i]] = i;
      }
    }

    // 3a. Direct wall & FROZEN statue hits
    for (let i = 0; i < n; i++) {
      if (action[i] !== ACT_MOVE) continue;
      const key = nextCell[i];
      if (wallGrid[key]) {
        action[i] = ACT_TURN;
        eventMask |= EV_WALL_BOUNCE;
        if (recordEventLog) {
          eventLog.push({
            tick,
            event: 'WALL_BOUNCE',
            arrows: [arrowIds[i]],
            cell: [nextR[i], nextC[i]],
          });
        }
        if (recordFrames) bumps.push([aR[i], aC[i]]);
      } else {
        const j = frozenAt[key];
        if (j !== -1) {
          action[i] = ACT_TURN;
          eventMask |= EV_STATUE_BOUNCE;
          const bCell = aCell[j];
          const movedB = aMoved[j] !== 0;
          if (movedB) eventMask |= EV_EARLY_FREEZE_STATUE;

          const bCov = coverMask[bCell] & 7;
          const colI = aColor[i];
          const isSharedGel =
            aPolarity[i] === POLARITY_DARK &&
            ((bCov === COV_RED && colI === COLOR_RED && (coverMask[aCell[i]] & COV_RED) !== 0) ||
              (bCov === COV_BLUE && colI === COLOR_BLUE && (coverMask[aCell[i]] & COV_BLUE) !== 0));
          if (isSharedGel) eventMask |= EV_SHARED_GEL_STATUE;

          const isSharedShadowStatue =
            aPolarity[i] !== aPolarity[j] &&
            ((aPolarity[i] === POLARITY_DARK && (bCov & COV_OPAQUE) !== 0) ||
              (aPolarity[i] === POLARITY_LIGHT && bCov === 0));
          if (isSharedShadowStatue) eventMask |= EV_SHARED_SHADOW_STATUE;

          if (recordEventLog) {
            const pairIds = [arrowIds[i], arrowIds[j]];
            const bPos = [aR[j], aC[j]];
            eventLog.push({ tick, event: 'STATUE_BOUNCE', arrows: pairIds, cell: bPos });
            if (movedB) {
              eventLog.push({ tick, event: 'EARLY_FREEZE_STATUE', arrows: pairIds, cell: bPos });
            }
            if (isSharedGel) {
              eventLog.push({ tick, event: 'SHARED_GEL_STATUE', arrows: pairIds, cell: bPos });
            }
            if (isSharedShadowStatue) {
              eventLog.push({ tick, event: 'SHARED_SHADOW_STATUE', arrows: pairIds, cell: bPos });
            }
          }
          if (recordFrames) bumps.push([aR[i], aC[i]]);
        }
      }
    }

    // 3b. Iterative fixed point for Head-on swaps, Convergence clashes, and Chain blocks
    let changed = true;
    while (changed) {
      changed = false;

      // Head-on swap clash
      for (let i = 0; i < n; i++) {
        if (action[i] !== ACT_MOVE) continue;
        const ni = nextCell[i];
        const ci = aCell[i];
        for (let j = i + 1; j < n; j++) {
          if (action[j] !== ACT_MOVE) continue;
          if (ni === aCell[j] && nextCell[j] === ci) {
            action[i] = ACT_TURN;
            action[j] = ACT_TURN;
            changed = true;
            eventMask |= EV_CLASH_HEAD_ON;
            const isParallel = aTurn[i] !== aTurn[j];
            if (isParallel) eventMask |= EV_CLASH_PARALLEL;

            const isSeamClash = aPolarity[i] !== aPolarity[j];
            if (isSeamClash) eventMask |= EV_SEAM_CLASH;

            const isPocketClash =
              hasAnyPocket &&
              ((aColor[i] === COLOR_RED && aColor[j] === COLOR_BLUE) ||
                (aColor[i] === COLOR_BLUE && aColor[j] === COLOR_RED)) &&
              (coverMask[ci] & 7) === 6 &&
              (coverMask[aCell[j]] & 7) === 6;
            if (isPocketClash) eventMask |= EV_OPAQUE_POCKET_WAKE;

            if (recordEventLog || recordFrames) {
              const midCell = [(aR[i] + aR[j]) / 2, (aC[i] + aC[j]) / 2];
              if (recordEventLog) {
                const pairIds = [arrowIds[i], arrowIds[j]];
                eventLog.push({ tick, event: 'CLASH_HEAD_ON', arrows: pairIds, cell: midCell });
                if (isParallel) {
                  eventLog.push({ tick, event: 'CLASH_PARALLEL', arrows: pairIds, cell: midCell });
                }
                if (isSeamClash) {
                  eventLog.push({ tick, event: 'SEAM_CLASH', arrows: pairIds, cell: midCell });
                }
                if (isPocketClash) {
                  eventLog.push({ tick, event: 'OPAQUE_POCKET_WAKE', arrows: pairIds, cell: midCell });
                }
              }
              if (recordFrames) clashes.push(midCell);
            }
          }
        }
      }

      // Convergence clash (2+ MOVE arrows propose the same next cell, neither wall nor FROZEN)
      let touchedDest = 0;
      for (let i = 0; i < n; i++) {
        if (action[i] !== ACT_MOVE) continue;
        const key = nextCell[i];
        if (wallGrid[key] || frozenAt[key] !== -1) continue;
        const prevHead = destFirst[key];
        if (prevHead === -1) {
          destFirst[key] = i;
          destCount[key] = 1;
          destNext[i] = -1;
          destTouched[touchedDest++] = key;
        } else {
          destNext[i] = prevHead;
          destFirst[key] = i;
          destCount[key]++;
        }
      }

      for (let d = 0; d < touchedDest; d++) {
        const key = destTouched[d];
        const cnt = destCount[key];
        if (cnt >= 2) {
          eventMask |= EV_CLASH_CONVERGE;
          let hasRedInPocket = false;
          let hasBlueInPocket = false;
          let hasDarkMover = false;
          let hasLightMover = false;
          let cur = destFirst[key];
          while (cur !== -1) {
            action[cur] = ACT_TURN;
            if (aPolarity[cur] === POLARITY_LIGHT) hasLightMover = true;
            else hasDarkMover = true;
            if (hasAnyPocket && (coverMask[aCell[cur]] & 7) === 6) {
              if (aColor[cur] === COLOR_RED) hasRedInPocket = true;
              else if (aColor[cur] === COLOR_BLUE) hasBlueInPocket = true;
            }
            cur = destNext[cur];
          }
          const isSeamClash = hasDarkMover && hasLightMover;
          if (isSeamClash) eventMask |= EV_SEAM_CLASH;
          if (hasRedInPocket && hasBlueInPocket) {
            eventMask |= EV_OPAQUE_POCKET_WAKE;
          }
          changed = true;

          if (recordEventLog || recordFrames) {
            const cr = (key / cols) | 0;
            const cc = key - cr * cols;
            if (recordEventLog) {
              // Gather arrow IDs in ascending index order (reverse of LIFO chain)
              const ids = new Array(cnt);
              let pos = cnt - 1;
              let c2 = destFirst[key];
              while (c2 !== -1) {
                ids[pos--] = arrowIds[c2];
                c2 = destNext[c2];
              }
              const posArr = [cr, cc];
              eventLog.push({ tick, event: 'CLASH_CONVERGE', arrows: ids, cell: posArr });
              if (isSeamClash) {
                eventLog.push({ tick, event: 'SEAM_CLASH', arrows: ids, cell: posArr });
              }
              if (hasRedInPocket && hasBlueInPocket) {
                eventLog.push({ tick, event: 'OPAQUE_POCKET_WAKE', arrows: ids, cell: posArr });
              }
            }
            if (recordFrames) clashes.push([cr, cc]);
          }
        }
        destFirst[key] = -1;
      }

      // Chain block: MOVE arrow whose next is current cell of a TURN arrow
      for (let i = 0; i < n; i++) {
        if (action[i] !== ACT_MOVE) continue;
        const ni = nextCell[i];
        for (let j = 0; j < n; j++) {
          if (j === i || action[j] !== ACT_TURN) continue;
          if (ni === aCell[j]) {
            action[i] = ACT_TURN;
            changed = true;
            if (recordFrames) bumps.push([aR[i], aC[i]]);
            break;
          }
        }
      }
    }

    // Clear frozenAt entries touched this tick
    for (let i = 0; i < n; i++) {
      if (action[i] === ACT_FROZEN) {
        frozenAt[aCell[i]] = -1;
      }
    }

    // Step 4: Apply step
    const frameActions = recordFrames ? new Array(n) : null;
    const freezes = recordFrames ? [] : null;

    for (let i = 0; i < n; i++) {
      const act = action[i];
      const prevR = aR[i];
      const prevC = aC[i];
      const prevDir = aDir[i];

      if (act === ACT_MOVE) {
        const nr = nextR[i];
        const nc = nextC[i];
        const nCell = nextCell[i];
        aR[i] = nr;
        aC[i] = nc;
        aCell[i] = nCell;
        aMoved[i] = 1;

        const ep = edgePass[i];
        if (ep !== 0) {
          eventMask |= EV_COLOR_WALL_PASS;
          if (recordEventLog) {
            const edgeColor = ep === EDGE_COLOR_RED ? 'red' : 'blue';
            const edge =
              prevDir === 0
                ? [prevR, prevC, 'H', edgeColor]
                : prevDir === 2
                  ? [prevR + 1, prevC, 'H', edgeColor]
                  : prevDir === 3
                    ? [prevR, prevC, 'V', edgeColor]
                    : [prevR, prevC + 1, 'V', edgeColor];
            eventLog.push({
              tick,
              event: 'COLOR_WALL_PASS',
              arrows: [arrowIds[i]],
              cell: [prevR, prevC],
              to: [nr, nc],
              edge,
              edgeColor,
            });
          }
        }

        const cov = coverMask[nCell] & 7;
        const nowAwake = AWAKE_TABLE[aVisOffset[i] | cov];
        if (!nowAwake) {
          if (recordFrames) freezes.push([nr, nc]);
          if (aPolarity[i] === POLARITY_LIGHT) {
            eventMask |= EV_LIGHT_CATCH;
            if (recordEventLog) {
              eventLog.push({
                tick,
                event: 'LIGHT_CATCH',
                arrows: [arrowIds[i]],
                cell: [nr, nc],
              });
            }
          } else if (aColor[i] === COLOR_BLACK && (cov === COV_RED || cov === COV_BLUE)) {
            // SINGLE_GEL_BRAKE_BLACK: black arrow executes MOVE and lands on a single-gel cell
            eventMask |= EV_SINGLE_GEL_BRAKE_BLACK;
            if (recordEventLog) {
              eventLog.push({
                tick,
                event: 'SINGLE_GEL_BRAKE_BLACK',
                arrows: [arrowIds[i]],
                cell: [nr, nc],
              });
            }
          }
        }
      } else if (act === ACT_TURN) {
        aDir[i] = aTurn[i] === TURN_CODE_CCW ? TURN_CCW_IDX[prevDir] : TURN_CW_IDX[prevDir];
      }

      if (recordFrames) {
        frameActions[i] = {
          id: arrowIds[i],
          action: act === ACT_MOVE ? 'MOVE' : act === ACT_TURN ? 'TURN' : 'FROZEN',
          from: [prevR, prevC],
          to: [aR[i], aC[i]],
          fromDir: IDX_TO_DIR[prevDir],
          toDir: IDX_TO_DIR[aDir[i]],
          color: IDX_TO_COLOR[aColor[i]],
          polarity: IDX_TO_POLARITY[aPolarity[i]],
          turn: IDX_TO_TURN[aTurn[i]],
        };
      }
    }

    if (recordFrames) {
      frames.push({
        tick,
        status: 'STEP',
        actions: frameActions,
        bumps,
        clashes,
        freezes,
      });
    }
  }

  // Step 6: Win Condition (on SETTLED, every target occupied by a frozen arrow)
  let filledTargets = 0;
  if (status === 'SETTLED') {
    for (let t = 0; t < numTargets; t++) {
      const tCell = targetCells[t];
      const tCov = coverMask[tCell] & 7;
      for (let i = 0; i < n; i++) {
        if (aCell[i] === tCell && !AWAKE_TABLE[aVisOffset[i] | tCov]) {
          filledTargets++;
          break;
        }
      }
    }
  }

  const won = status === 'SETTLED' && filledTargets === numTargets;

  let finalArrows = null;
  if (!skipFinalArrows) {
    finalArrows = new Array(n);
    for (let i = 0; i < n; i++) {
      finalArrows[i] = {
        id: arrowIds[i],
        r: aR[i],
        c: aC[i],
        dir: IDX_TO_DIR[aDir[i]],
        turn: IDX_TO_TURN[aTurn[i]],
        color: IDX_TO_COLOR[aColor[i]],
        polarity: IDX_TO_POLARITY[aPolarity[i]],
      };
    }
  }

  const result = {
    status,
    won,
    ticks: tick,
    hasScrapOverlap,
    eventMask,
    events: skipEventsArray ? null : eventMaskToArray(eventMask),
    eventLog: recordEventLog ? eventLog : null,
    finalArrows,
    filledTargets,
    totalTargets: numTargets,
  };

  if (recordFrames) {
    result.frames = frames;
  }

  return result;
}

/**
 * Simulate a full level across 1 or more Blinks.
 * - For `mode: "standard"`, `blinkPlacements` is an array of `scrapPlacements` (one per blink).
 * - For `mode: "switcheroo"`, `initialArrows` are passed explicitly (from tray arrow placements)
 *   and scraps use their `pinnedAt` anchors.
 */
export function simulateLevel(
  level,
  { blinkPlacements = null, placedArrows = null, recordFrames = false, compiled = null } = {}
) {
  const numBlinks = level.blinks || 1;
  const comp = compiled || compileLevel(level);
  let currentArrows =
    level.mode === 'switcheroo'
      ? placedArrows || []
      : (level.arrows || []).map((a) => ({ ...a }));

  let allEventMask = 0;
  const allEventLog = [];
  const blinkResults = [];
  let totalTicks = 0;
  let anyOverlap = false;
  let finalStatus = 'SETTLED';

  for (let b = 0; b < numBlinks; b++) {
    const scrapPlacements =
      level.mode === 'switcheroo'
        ? (level.scraps || []).map((s) => s.pinnedAt ?? null)
        : blinkPlacements
          ? blinkPlacements[b]
          : null;

    const res = simulateBlink(level, currentArrows, scrapPlacements, {
      recordFrames,
      compiled: comp,
    });
    blinkResults.push(res);
    totalTicks += res.ticks;
    if (res.hasScrapOverlap) anyOverlap = true;
    allEventMask |= res.eventMask;
    for (let i = 0; i < res.eventLog.length; i++) {
      allEventLog.push({ blink: b + 1, ...res.eventLog[i] });
    }
    finalStatus = res.status;
    currentArrows = res.finalArrows;

    if (res.status !== 'SETTLED') {
      break;
    }
  }

  const lastResult = blinkResults[blinkResults.length - 1];
  const won = blinkResults.length === numBlinks && lastResult.won;

  return {
    status: finalStatus,
    won,
    ticks: totalTicks,
    hasScrapOverlap: anyOverlap,
    eventMask: allEventMask,
    events: eventMaskToArray(allEventMask),
    eventLog: allEventLog,
    finalArrows: currentArrows,
    filledTargets: lastResult ? lastResult.filledTargets : 0,
    totalTargets: comp.numTargets,
    blinkResults,
  };
}
