/**
 * BLINK— Single-Source-of-Truth Deterministic Simulation Engine
 * Pure, DOM-free ES module imported by both the browser UI and Node.js solver.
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
]);

/**
 * Canonical string key for a thin edge wall [r, c, "H" | "V"].
 * - [r, c, "H"]: horizontal edge along top boundary of cell [r, c] (0 <= r <= rows, 0 <= c < cols)
 * - [r, c, "V"]: vertical edge along left boundary of cell [r, c] (0 <= r < rows, 0 <= c <= cols)
 */
export function edgeWallKey(r, c, orient) {
  return `${r},${c},${orient}`;
}

/**
 * Validate whether an edge wall tuple [r, c, orient] is in bounds for a rows x cols grid.
 */
export function isValidEdgeWall(rows, cols, edge) {
  if (!Array.isArray(edge) || edge.length !== 3) return false;
  const [r, c, orient] = edge;
  if (!Number.isInteger(r) || !Number.isInteger(c)) return false;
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
 */
export function hasEdgeWall(edgeSet, r, c, dir) {
  if (!edgeSet || edgeSet.size === 0) return false;
  if (dir === 'U') return edgeSet.has(edgeWallKey(r, c, 'H'));
  if (dir === 'D') return edgeSet.has(edgeWallKey(r + 1, c, 'H'));
  if (dir === 'L') return edgeSet.has(edgeWallKey(r, c, 'V'));
  if (dir === 'R') return edgeSet.has(edgeWallKey(r, c + 1, 'V'));
  return false;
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
 * Returns true iff all 2 * rows + 2 * cols outer perimeter edges are present in level.edgeWalls.
 */
export function isPerimeterSealed(level) {
  if (!level || !Number.isInteger(level.rows) || !Number.isInteger(level.cols)) return false;
  if (level.rows <= 0 || level.cols <= 0) return false;
  const edgeSet = buildEdgeWallSet(level);
  if (edgeSet.size < 2 * level.rows + 2 * level.cols) return false;
  for (let c = 0; c < level.cols; c++) {
    if (!edgeSet.has(edgeWallKey(0, c, 'H'))) return false;
    if (!edgeSet.has(edgeWallKey(level.rows, c, 'H'))) return false;
  }
  for (let r = 0; r < level.rows; r++) {
    if (!edgeSet.has(edgeWallKey(r, 0, 'V'))) return false;
    if (!edgeSet.has(edgeWallKey(r, level.cols, 'V'))) return false;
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
 * Subtractive optical visibility matrix:
 * - OPAQUE DARK (opaque OR red+blue): hides black, red, blue
 * - RED-ONLY: hides red; blue & black remain visible (frozen)
 * - BLUE-ONLY: hides blue; red & black remain visible (frozen)
 * - LIT: all visible (frozen)
 */
export function isArrowHidden(cell, color = 'black') {
  if (color === 'red') return cell.hasOpaque || cell.hasRed;
  if (color === 'blue') return cell.hasOpaque || cell.hasBlue;
  return cell.hasOpaque || (cell.hasRed && cell.hasBlue);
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
 * Compute 4-connected component IDs for cells satisfying isOpaquePocket(cell).
 * Returns a rows x cols matrix of component IDs (-1 if not an opaque pocket).
 */
function computeOpaquePocketZones(grid) {
  const rows = grid.length;
  const cols = grid[0].length;
  const zones = Array.from({ length: rows }, () => new Int16Array(cols).fill(-1));
  let nextZone = 0;
  const queue = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (zones[r][c] !== -1 || !isOpaquePocket(grid[r][c])) continue;
      const zid = nextZone++;
      zones[r][c] = zid;
      queue.length = 0;
      queue.push([r, c]);
      let head = 0;
      while (head < queue.length) {
        const [cr, cc] = queue[head++];
        const neighbors = [
          [cr - 1, cc],
          [cr + 1, cc],
          [cr, cc - 1],
          [cr, cc + 1],
        ];
        for (let k = 0; k < 4; k++) {
          const [nr, nc] = neighbors[k];
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          if (zones[nr][nc] !== -1 || !isOpaquePocket(grid[nr][nc])) continue;
          zones[nr][nc] = zid;
          queue.push([nr, nc]);
        }
      }
    }
  }

  return zones;
}

/**
 * Run a single deterministic Blink from `initialArrows` under `scrapPlacements`.
 *
 * @param {object} level - Level definition ({ rows, cols, walls, targets, scraps })
 * @param {Array<object>} initialArrows - [{ id, r, c, dir, turn, color }]
 * @param {Array<[number, number] | null> | null} scrapPlacements - Parallel to level.scraps
 * @param {object} [options]
 * @param {boolean} [options.recordFrames=false] - Record per-tick animation/trace frames
 * @returns {{
 *   status: "SETTLED" | "OFF_BOARD" | "LOOP",
 *   won: boolean,
 *   ticks: number,
 *   hasScrapOverlap: boolean,
 *   events: string[],
 *   eventLog: Array<{ tick: number, event: string, arrows: string[], cell: [number, number] }>,
 *   finalArrows: Array<{ id: string, r: number, c: number, dir: string, turn: string, color: string }>,
 *   filledTargets: number,
 *   totalTargets: number,
 *   frames?: Array<object>
 * }}
 */
export function simulateBlink(level, initialArrows, scrapPlacements = null, options = {}) {
  const { recordFrames = false } = options;
  const rows = level.rows;
  const cols = level.cols;
  const walls = level.walls || [];
  const targets = level.targets || [];

  const wallSet = new Set();
  for (let i = 0; i < walls.length; i++) {
    wallSet.add(walls[i][0] * cols + walls[i][1]);
  }
  const edgeSet = buildEdgeWallSet(level);
  const hasAnyEdgeWalls = edgeSet.size > 0;

  const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, level.scraps || [], scrapPlacements);
  const pocketZones = computeOpaquePocketZones(grid);

  const arrows = initialArrows.map((a, idx) => ({
    id: a.id ?? `A${idx + 1}`,
    r: a.r,
    c: a.c,
    dir: a.dir,
    turn: a.turn || 'CW',
    color: a.color || 'black',
    movedThisBlink: false,
  }));

  const eventSet = new Set();
  const eventLog = [];
  const frames = recordFrames ? [] : null;
  const seenStates = new Set();

  const logEvent = (tick, event, arrowIds, cell, edge = null) => {
    eventSet.add(event);
    eventLog.push(edge ? { tick, event, arrows: arrowIds, cell, edge } : { tick, event, arrows: arrowIds, cell });
  };

  let tick = 0;
  let status = 'SETTLED';

  while (true) {
    // Step 1: Check awake set
    const awake = new Array(arrows.length);
    let anyAwake = false;
    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      const isHidden = isArrowHidden(grid[a.r][a.c], a.color);
      awake[i] = isHidden;
      if (isHidden) anyAwake = true;
    }

    if (!anyAwake) {
      status = 'SETTLED';
      break;
    }

    // Loop guard (before applying next tick)
    let stateHash = '';
    for (let i = 0; i < arrows.length; i++) {
      if (i > 0) stateHash += '|';
      stateHash += `${arrows[i].r},${arrows[i].c},${arrows[i].dir}`;
    }
    if (seenStates.has(stateHash)) {
      status = 'LOOP';
      break;
    }
    seenStates.add(stateHash);

    tick++;
    if (tick > MAX_TICKS) {
      status = 'LOOP';
      tick = MAX_TICKS;
      break;
    }

    // Step 1 causal check: OPAQUE_POCKET_WAKE
    // 1. A "black" arrow is AWAKE on an isOpaquePocket cell, OR
    // 2. Two arrows of different colors ("red" and "blue") are simultaneously AWAKE in the same isOpaquePocket zone.
    const zoneColors = new Map();
    for (let i = 0; i < arrows.length; i++) {
      if (!awake[i]) continue;
      const a = arrows[i];
      const cell = grid[a.r][a.c];
      if (!isOpaquePocket(cell)) continue;
      if (a.color === 'black') {
        logEvent(tick, 'OPAQUE_POCKET_WAKE', [a.id], [a.r, a.c]);
      } else if (a.color === 'red' || a.color === 'blue') {
        const zid = pocketZones[a.r][a.c];
        if (!zoneColors.has(zid)) zoneColors.set(zid, { red: [], blue: [] });
        zoneColors.get(zid)[a.color].push(a);
      }
    }
    for (const bucket of zoneColors.values()) {
      if (bucket.red.length > 0 && bucket.blue.length > 0) {
        const pair = [bucket.red[0], bucket.blue[0]];
        logEvent(tick, 'OPAQUE_POCKET_WAKE', [pair[0].id, pair[1].id], [pair[0].r, pair[0].c]);
      }
    }

    // Step 2: Check edge walls FIRST (before OFF_BOARD), then propose moves & OFF_BOARD check
    const nextR = new Int16Array(arrows.length);
    const nextC = new Int16Array(arrows.length);
    const edgeBlocked = hasAnyEdgeWalls ? new Uint8Array(arrows.length) : null;
    const offBoardIds = [];
    for (let i = 0; i < arrows.length; i++) {
      if (!awake[i]) {
        nextR[i] = arrows[i].r;
        nextC[i] = arrows[i].c;
        continue;
      }
      if (hasAnyEdgeWalls && hasEdgeWall(edgeSet, arrows[i].r, arrows[i].c, arrows[i].dir)) {
        edgeBlocked[i] = 1;
        nextR[i] = arrows[i].r;
        nextC[i] = arrows[i].c;
        continue;
      }
      const [dr, dc] = DIR_VECTORS[arrows[i].dir];
      const nr = arrows[i].r + dr;
      const nc = arrows[i].c + dc;
      nextR[i] = nr;
      nextC[i] = nc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) {
        offBoardIds.push(i);
      }
    }

    if (offBoardIds.length > 0) {
      status = 'OFF_BOARD';
      if (recordFrames) {
        frames.push({
          tick,
          status: 'OFF_BOARD',
          offBoard: offBoardIds.map((idx) => ({
            id: arrows[idx].id,
            from: [arrows[idx].r, arrows[idx].c],
            to: [nextR[idx], nextC[idx]],
            dir: arrows[idx].dir,
            color: arrows[idx].color,
          })),
          actions: arrows.map((a, i) => ({
            id: a.id,
            action: offBoardIds.includes(i)
              ? 'OFF_BOARD'
              : edgeBlocked && edgeBlocked[i]
                ? 'TURN'
                : awake[i]
                  ? 'MOVE'
                  : 'FROZEN',
            from: [a.r, a.c],
            to: [nextR[i], nextC[i]],
            fromDir: a.dir,
            toDir: a.dir,
            color: a.color,
            turn: a.turn,
          })),
          bumps: [],
          clashes: [],
          freezes: [],
        });
      }
      break;
    }

    // Step 3: Resolve collisions & turns (iterative fixed point)
    // action: 'FROZEN' | 'MOVE' | 'TURN'
    const action = arrows.map((_, i) => {
      if (!awake[i]) return 'FROZEN';
      if (edgeBlocked && edgeBlocked[i]) return 'TURN';
      return 'MOVE';
    });
    const bumps = recordFrames ? [] : null;
    const clashes = recordFrames ? [] : null;

    // Emit edge-wall bounce events for edge-blocked arrows (excluded from cell-wall, head-on, & convergence checks)
    if (hasAnyEdgeWalls) {
      for (let i = 0; i < arrows.length; i++) {
        if (!edgeBlocked[i]) continue;
        const a = arrows[i];
        const edge = edgeWallForStep(a.r, a.c, a.dir);
        logEvent(tick, 'WALL_BOUNCE', [a.id], [a.r, a.c], edge);
        logEvent(tick, 'EDGE_WALL_BOUNCE', [a.id], [a.r, a.c], edge);
        if (isPerimeterEdgeWall(rows, cols, edge[0], edge[1], edge[2])) {
          logEvent(tick, 'PERIMETER_WALL_BOUNCE', [a.id], [a.r, a.c], edge);
        }
        if (recordFrames) bumps.push([a.r, a.c]);
      }
    }

    // Pre-index FROZEN arrows by cell for O(1) lookup
    const frozenAt = new Map();
    for (let i = 0; i < arrows.length; i++) {
      if (action[i] === 'FROZEN') {
        frozenAt.set(arrows[i].r * cols + arrows[i].c, i);
      }
    }

    // 3a. Direct wall & FROZEN statue hits (only depend on static walls & initially FROZEN arrows)
    for (let i = 0; i < arrows.length; i++) {
      if (action[i] !== 'MOVE') continue;
      const key = nextR[i] * cols + nextC[i];
      if (wallSet.has(key)) {
        action[i] = 'TURN';
        logEvent(tick, 'WALL_BOUNCE', [arrows[i].id], [nextR[i], nextC[i]]);
        if (recordFrames) bumps.push([arrows[i].r, arrows[i].c]);
      } else if (frozenAt.has(key)) {
        const j = frozenAt.get(key);
        const a = arrows[i];
        const b = arrows[j];
        action[i] = 'TURN';
        logEvent(tick, 'STATUE_BOUNCE', [a.id, b.id], [b.r, b.c]);
        if (b.movedThisBlink) {
          logEvent(tick, 'EARLY_FREEZE_STATUE', [a.id, b.id], [b.r, b.c]);
        }
        const bGel = singleGelColor(grid[b.r][b.c]);
        if (bGel !== null && a.color === bGel) {
          const aCell = grid[a.r][a.c];
          const aHasSameGel = (bGel === 'red' && aCell.hasRed) || (bGel === 'blue' && aCell.hasBlue);
          if (aHasSameGel) {
            logEvent(tick, 'SHARED_GEL_STATUE', [a.id, b.id], [b.r, b.c]);
          }
        }
        if (recordFrames) bumps.push([a.r, a.c]);
      }
    }

    // 3b. Iterative fixed point for Head-on swaps, Convergence clashes, and Chain blocks
    let changed = true;
    while (changed) {
      changed = false;

      // Head-on swap clash
      for (let i = 0; i < arrows.length; i++) {
        if (action[i] !== 'MOVE') continue;
        for (let j = i + 1; j < arrows.length; j++) {
          if (action[j] !== 'MOVE') continue;
          if (
            nextR[i] === arrows[j].r &&
            nextC[i] === arrows[j].c &&
            nextR[j] === arrows[i].r &&
            nextC[j] === arrows[i].c
          ) {
            action[i] = 'TURN';
            action[j] = 'TURN';
            changed = true;
            const midCell = [(arrows[i].r + arrows[j].r) / 2, (arrows[i].c + arrows[j].c) / 2];
            logEvent(tick, 'CLASH_HEAD_ON', [arrows[i].id, arrows[j].id], midCell);
            if (arrows[i].turn !== arrows[j].turn) {
              logEvent(tick, 'CLASH_PARALLEL', [arrows[i].id, arrows[j].id], midCell);
            }
            if (
              ((arrows[i].color === 'red' && arrows[j].color === 'blue') ||
                (arrows[i].color === 'blue' && arrows[j].color === 'red')) &&
              isOpaquePocket(grid[arrows[i].r][arrows[i].c]) &&
              isOpaquePocket(grid[arrows[j].r][arrows[j].c])
            ) {
              logEvent(tick, 'OPAQUE_POCKET_WAKE', [arrows[i].id, arrows[j].id], midCell);
            }
            if (recordFrames) clashes.push(midCell);
          }
        }
      }

      // Convergence clash (2+ MOVE arrows propose the same next cell, neither wall nor FROZEN)
      const destMap = new Map();
      for (let i = 0; i < arrows.length; i++) {
        if (action[i] !== 'MOVE') continue;
        const key = nextR[i] * cols + nextC[i];
        if (wallSet.has(key) || frozenAt.has(key)) continue;
        let list = destMap.get(key);
        if (!list) {
          list = [];
          destMap.set(key, list);
        }
        list.push(i);
      }
      for (const [key, ids] of destMap.entries()) {
        if (ids.length >= 2) {
          const cr = Math.floor(key / cols);
          const cc = key % cols;
          const arrowIds = ids.map((id) => arrows[id].id);
          logEvent(tick, 'CLASH_CONVERGE', arrowIds, [cr, cc]);

          // Check red+blue opaque pocket clash
          let hasRedInPocket = false;
          let hasBlueInPocket = false;
          for (const id of ids) {
            const a = arrows[id];
            if (isOpaquePocket(grid[a.r][a.c])) {
              if (a.color === 'red') hasRedInPocket = true;
              if (a.color === 'blue') hasBlueInPocket = true;
            }
          }
          if (hasRedInPocket && hasBlueInPocket) {
            logEvent(tick, 'OPAQUE_POCKET_WAKE', arrowIds, [cr, cc]);
          }

          for (const id of ids) action[id] = 'TURN';
          changed = true;
          if (recordFrames) clashes.push([cr, cc]);
        }
      }

      // Chain block: MOVE arrow whose next is current cell of a TURN arrow
      for (let i = 0; i < arrows.length; i++) {
        if (action[i] !== 'MOVE') continue;
        for (let j = 0; j < arrows.length; j++) {
          if (j === i || action[j] !== 'TURN') continue;
          if (nextR[i] === arrows[j].r && nextC[i] === arrows[j].c) {
            action[i] = 'TURN';
            changed = true;
            if (recordFrames) bumps.push([arrows[i].r, arrows[i].c]);
            break;
          }
        }
      }
    }

    // Step 4: Apply step
    const frameActions = recordFrames ? [] : null;
    const freezes = recordFrames ? [] : null;

    for (let i = 0; i < arrows.length; i++) {
      const a = arrows[i];
      const from = [a.r, a.c];
      const fromDir = a.dir;

      if (action[i] === 'MOVE') {
        a.r = nextR[i];
        a.c = nextC[i];
        a.movedThisBlink = true;

        const nowHidden = isArrowHidden(grid[a.r][a.c], a.color);
        if (!nowHidden) {
          if (recordFrames) freezes.push([a.r, a.c]);
          // SINGLE_GEL_BRAKE_BLACK: black arrow executes MOVE and lands on a single-gel cell (AWAKE -> FROZEN)
          if (a.color === 'black' && singleGelColor(grid[a.r][a.c]) !== null) {
            logEvent(tick, 'SINGLE_GEL_BRAKE_BLACK', [a.id], [a.r, a.c]);
          }
        }
      } else if (action[i] === 'TURN') {
        a.dir = (a.turn === 'CCW' ? TURN_CCW : TURN_CW)[a.dir];
      }

      if (recordFrames) {
        frameActions.push({
          id: a.id,
          action: action[i],
          from,
          to: [a.r, a.c],
          fromDir,
          toDir: a.dir,
          color: a.color,
          turn: a.turn,
        });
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
    for (let t = 0; t < targets.length; t++) {
      const [tr, tc] = targets[t];
      const occupiedByFrozen = arrows.some(
        (a) => a.r === tr && a.c === tc && !isArrowHidden(grid[a.r][a.c], a.color)
      );
      if (occupiedByFrozen) filledTargets++;
    }
  }

  const won = status === 'SETTLED' && filledTargets === targets.length;

  const result = {
    status,
    won,
    ticks: tick,
    hasScrapOverlap,
    events: Array.from(eventSet),
    eventLog,
    finalArrows: arrows.map(({ id, r, c, dir, turn, color }) => ({ id, r, c, dir, turn, color })),
    filledTargets,
    totalTargets: targets.length,
  };

  if (recordFrames) {
    result.frames = frames;
  }

  return result;
}

/**
 * Simulate a full level across 1 or more Blinks.
 * - For `mode: "standard"`, `blinkConfigs` is an array of `scrapPlacements` (one per blink).
 * - For `mode: "switcheroo"`, `initialArrows` are passed explicitly (from tray arrow placements)
 *   and scraps use their `pinnedAt` anchors.
 */
export function simulateLevel(level, { blinkPlacements = null, placedArrows = null, recordFrames = false } = {}) {
  const numBlinks = level.blinks || 1;
  let currentArrows =
    level.mode === 'switcheroo'
      ? placedArrows || []
      : (level.arrows || []).map((a) => ({ ...a }));

  const allEvents = new Set();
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

    const res = simulateBlink(level, currentArrows, scrapPlacements, { recordFrames });
    blinkResults.push(res);
    totalTicks += res.ticks;
    if (res.hasScrapOverlap) anyOverlap = true;
    for (const ev of res.events) allEvents.add(ev);
    for (const entry of res.eventLog) {
      allEventLog.push({ blink: b + 1, ...entry });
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
    events: Array.from(allEvents),
    eventLog: allEventLog,
    finalArrows: currentArrows,
    filledTargets: lastResult ? lastResult.filledTargets : 0,
    totalTargets: (level.targets || []).length,
    blinkResults,
  };
}
