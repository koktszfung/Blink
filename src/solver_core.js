/**
 * BLINK— Browser & Node Shared Exhaustive Solver Core + Quantitative Critic Metrics
 * Single source of truth for level verification, ablation audits, and anti-visual-fit metrics.
 * Imports ./engine.js directly so both Node.js CLI tools and the in-game Editor run identical logic.
 */

import {
  COV_ANY,
  buildEdgeWallMap,
  buildEdgeWallSet,
  compileLevel,
  computeOpaquePocketZonesFlat,
  computeVisibilityGrid,
  edgeWallColor,
  edgeWallKey,
  eventMaskToArray,
  hashCoverageMask,
  isColoredEdgeWall,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  isValidEdgeWall,
  simulateBlink,
  simulateLevel,
  stampCoverageMask,
} from './engine.js';

/**
 * Validate level.edgeWalls bounds, orientation ("H" | "V"), optional color ("black" | "red" | "blue"),
 * and absence of duplicate (r, c, orient) coordinates regardless of color.
 */
export function validateEdgeWalls(level) {
  const errors = [];
  if (level?.edgeWalls === undefined) return { valid: true, errors };
  if (!Array.isArray(level.edgeWalls)) {
    return {
      valid: false,
      errors: ['Field "edgeWalls" must be an array of [r, c, "H"|"V", ("black"|"red"|"blue")?] tuples.'],
    };
  }
  const seen = new Set();
  for (let i = 0; i < level.edgeWalls.length; i++) {
    const ew = level.edgeWalls[i];
    if (!isValidEdgeWall(level.rows, level.cols, ew)) {
      errors.push(`Invalid edgeWall at index ${i}: ${JSON.stringify(ew)} for ${level.rows}x${level.cols} grid.`);
      continue;
    }
    const key = edgeWallKey(ew[0], ew[1], ew[2]);
    if (seen.has(key)) {
      errors.push(`Duplicate edgeWall at index ${i}: [${ew[0]}, ${ew[1]}, "${ew[2]}"].`);
    } else {
      seen.add(key);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate polarity constraints:
 * - Arrow polarity must be "dark" or "light" (defaults to "dark").
 * - Any level with polarity: "light" arrows MUST be strictly monochrome (opaque scraps only,
 *   black arrows only, and no colored red/blue edge walls).
 */
export function validatePolarityConstraints(level) {
  const errors = [];
  const mode = level?.mode || 'standard';
  const arrows = mode === 'switcheroo' ? level?.trayArrows || [] : level?.arrows || [];
  const allArrows = [
    ...(Array.isArray(level?.arrows) ? level.arrows : []),
    ...(Array.isArray(level?.trayArrows) ? level.trayArrows : []),
  ];
  let lightCount = 0;
  let darkCount = 0;

  for (let i = 0; i < allArrows.length; i++) {
    const a = allArrows[i];
    if (a?.polarity !== undefined && a.polarity !== 'dark' && a.polarity !== 'light') {
      errors.push(`Arrow ${a.id || i} has invalid polarity "${a.polarity}" (must be "dark" or "light").`);
    }
  }

  for (let i = 0; i < arrows.length; i++) {
    if (arrows[i]?.polarity === 'light') lightCount++;
    else darkCount++;
  }

  const hasLightArrows = lightCount > 0;
  const isPureLight = hasLightArrows && darkCount === 0;
  const isMixedPolarity = hasLightArrows && darkCount > 0;

  if (hasLightArrows) {
    const scraps = level?.scraps || [];
    for (let i = 0; i < scraps.length; i++) {
      const kind = scraps[i]?.kind || 'opaque';
      if (kind !== 'opaque') {
        errors.push(`Light-mover level cannot mix colored gel scrap "${scraps[i].id || i}" (kind: "${kind}").`);
      }
    }
    for (let i = 0; i < allArrows.length; i++) {
      const color = allArrows[i]?.color || 'black';
      if (color !== 'black') {
        errors.push(`Light-mover level cannot mix colored arrow "${allArrows[i].id || i}" (color: "${color}").`);
      }
    }
    const edgeWalls = Array.isArray(level?.edgeWalls) ? level.edgeWalls : [];
    for (let i = 0; i < edgeWalls.length; i++) {
      if (isColoredEdgeWall(edgeWalls[i])) {
        errors.push(
          `Light-mover level cannot mix colored edgeWall [${edgeWalls[i][0]}, ${edgeWalls[i][1]}, "${edgeWalls[i][2]}", "${edgeWalls[i][3]}"].`
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    hasLightArrows,
    isPureLight,
    isMixedPolarity,
  };
}

/**
 * For 3+-scrap levels, returns true if any placed scrap in the winning placement
 * has 0 unique shadow cells (i.e., is 100% buried inside the union of the other scraps).
 */
export function computeHasDeadDumpOverlap(level, solution) {
  const mode = level?.mode || 'standard';
  const scraps = level?.scraps || [];
  if (mode !== 'standard' || scraps.length < 3 || !solution) return false;
  const rows = level.rows;
  const cols = level.cols;
  const size = rows * cols;

  const anchorLists = Array.isArray(solution.blinkPlacements) ? solution.blinkPlacements : [];
  if (anchorLists.length === 0) return false;

  const counts = new Uint8Array(size);
  for (let b = 0; b < anchorLists.length; b++) {
    const anchors = anchorLists[b];
    if (!Array.isArray(anchors)) continue;
    counts.fill(0);
    for (let s = 0; s < scraps.length; s++) {
      const anchor = anchors[s];
      if (!anchor) continue;
      const shape = scraps[s].shape || [];
      for (let k = 0; k < shape.length; k++) {
        const r = anchor[0] + shape[k][0];
        const c = anchor[1] + shape[k][1];
        if (r >= 0 && r < rows && c >= 0 && c < cols) {
          counts[r * cols + c]++;
        }
      }
    }
    for (let s = 0; s < scraps.length; s++) {
      const anchor = anchors[s];
      if (!anchor) continue;
      const shape = scraps[s].shape || [];
      let uniqueCells = 0;
      for (let k = 0; k < shape.length; k++) {
        const r = anchor[0] + shape[k][0];
        const c = anchor[1] + shape[k][1];
        if (r >= 0 && r < rows && c >= 0 && c < cols && counts[r * cols + c] === 1) {
          uniqueCells++;
        }
      }
      if (uniqueCells === 0) return true;
    }
  }
  return false;
}

/**
 * Canonical signature for a scrap (used for symmetry breaking among identical scraps).
 */
export function scrapSignature(scrap) {
  const sorted = [...(scrap.shape || [])].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return `${scrap.kind || 'opaque'}:${sorted.map(([r, c]) => `${r},${c}`).join(';')}`;
}

/**
 * Canonical signature for a tray arrow (used for symmetry breaking in switcheroo mode).
 */
export function arrowSignature(arrow) {
  const pol = arrow.polarity === 'light' ? ':light' : '';
  return `${arrow.dir}:${arrow.turn || 'CW'}:${arrow.color || 'black'}${pol}`;
}

/**
 * Hash arrow positions + headings for intermediate multi-blink state grouping.
 */
export function hashArrowState(arrows) {
  let out = '';
  for (let i = 0; i < arrows.length; i++) {
    if (i > 0) out += '|';
    const a = arrows[i];
    out += `${a.r},${a.c},${a.dir}`;
  }
  return out;
}

/**
 * Enumerate all legal in-bounds anchor positions [r, c] for a scrap using shape bounding box.
 */
export function getLegalScrapAnchors(level, scrap) {
  const anchors = [];
  if (!scrap || !Array.isArray(scrap.shape) || scrap.shape.length === 0) return anchors;
  const rows = level.rows;
  const cols = level.cols;
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (let i = 0; i < scrap.shape.length; i++) {
    const dr = scrap.shape[i][0];
    const dc = scrap.shape[i][1];
    if (dr < minR) minR = dr;
    if (dr > maxR) maxR = dr;
    if (dc < minC) minC = dc;
    if (dc > maxC) maxC = dc;
  }
  const rStart = Math.max(0, -minR);
  const rEnd = Math.min(rows - 1, rows - 1 - maxR);
  const cStart = Math.max(0, -minC);
  const cEnd = Math.min(cols - 1, cols - 1 - maxC);
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = cStart; c <= cEnd; c++) {
      anchors.push([r, c]);
    }
  }
  return anchors;
}

/**
 * Enumerate all legal cells [r, c] for placing arrows in switcheroo mode
 * (in-bounds, non-wall, non-target).
 */
export function getLegalArrowCells(level) {
  const rows = level.rows;
  const cols = level.cols;
  const blocked = new Uint8Array(rows * cols);
  const walls = level.walls || [];
  for (let i = 0; i < walls.length; i++) {
    const r = walls[i][0];
    const c = walls[i][1];
    if (r >= 0 && r < rows && c >= 0 && c < cols) blocked[r * cols + c] = 1;
  }
  const targets = level.targets || [];
  for (let i = 0; i < targets.length; i++) {
    const r = targets[i][0];
    const c = targets[i][1];
    if (r >= 0 && r < rows && c >= 0 && c < cols) blocked[r * cols + c] = 1;
  }
  const cells = [];
  for (let r = 0; r < rows; r++) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c++) {
      if (!blocked[rowOff + c]) cells.push([r, c]);
    }
  }
  return cells;
}

/**
 * Enumerate all legal symmetry-broken single-blink scrap placements for a standard level.
 */
export function enumerateSingleBlinkPlacements(level) {
  const scraps = level.scraps || [];
  if (scraps.length === 0) return [[]];
  const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
  if (anchorsPerScrap.some((list) => list.length === 0)) return [];

  const sigs = scraps.map(scrapSignature);
  const prevSame = sigs.map((sig, i) => {
    for (let j = i - 1; j >= 0; j--) if (sigs[j] === sig) return j;
    return -1;
  });

  const placements = [];
  const chosen = new Int32Array(scraps.length);
  function dfs(idx) {
    if (idx === scraps.length) {
      const tuple = new Array(scraps.length);
      for (let i = 0; i < scraps.length; i++) tuple[i] = anchorsPerScrap[i][chosen[i]];
      placements.push(tuple);
      return;
    }
    const start = prevSame[idx] !== -1 ? chosen[prevSame[idx]] : 0;
    const list = anchorsPerScrap[idx];
    for (let a = start; a < list.length; a++) {
      chosen[idx] = a;
      dfs(idx + 1);
    }
  }
  dfs(0);
  return placements;
}

/**
 * Check if a level is a single-blink Standard monochrome/opaque level
 * where naiveCoverCount applies.
 */
export function isMonochromeOpaqueStandard(level) {
  if ((level.mode || 'standard') !== 'standard') return false;
  if ((level.blinks || 1) !== 1) return false;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  if (scraps.length === 0 || arrows.length === 0) return false;
  return (
    scraps.every((s) => (s.kind || 'opaque') === 'opaque') &&
    arrows.every((a) => (a.color || 'black') === 'black')
  );
}

/**
 * Format a single placement concisely for reports and editor display.
 */
export function formatPlacement(level, solution) {
  if ((level.mode || 'standard') === 'switcheroo') {
    return solution.placedArrows.map((a) => `${a.id}@[${a.r},${a.c}]`).join(', ');
  }
  const scraps = level.scraps || [];
  if (solution.blinkPlacements.length === 1) {
    return solution.blinkPlacements[0]
      .map((anchor, i) => `${scraps[i].id}@${anchor ? `[${anchor[0]},${anchor[1]}]` : 'tray'}`)
      .join(', ');
  }
  return solution.blinkPlacements
    .map(
      (bp, bIdx) =>
        `B${bIdx + 1}(${bp
          .map((anchor, i) => `${scraps[i].id}@${anchor ? `[${anchor[0]},${anchor[1]}]` : 'tray'}`)
          .join(', ')})`
    )
    .join(' -> ');
}

/**
 * Format a compact 1-line tick trace from a simulated solution with recordFrames: true.
 */
export function formatTickTrace(simResult) {
  const parts = [];
  const blinks = simResult.blinkResults || [simResult];
  blinks.forEach((br, bIdx) => {
    const prefix = blinks.length > 1 ? `B${bIdx + 1}:` : '';
    const frames = br.frames || [];
    for (const f of frames) {
      const movedOrTurned = f.actions
        .filter((a) => a.action !== 'FROZEN')
        .map((a) => {
          if (a.action === 'MOVE') return `${a.id}->[${a.to[0]},${a.to[1]}]`;
          if (a.action === 'TURN') return `${a.id}:turn(${a.toDir})`;
          return `${a.id}:OOB`;
        });
      const tickEvs = (br.eventLog || [])
        .filter((e) => e.tick === f.tick)
        .map((e) => e.event);
      const uniqueTickEvs = [...new Set(tickEvs)];
      const evSuffix = uniqueTickEvs.length ? ` [${uniqueTickEvs.join('+')}]` : '';
      parts.push(`${prefix}T${f.tick}:${movedOrTurned.join(' ')}${evSuffix}`);
    }
  });
  return parts.length ? parts.join('; ') : 'T0:settled';
}

/**
 * Render an ASCII board diagram for critic logs / debugging.
 */
export function formatAsciiBoard(level) {
  const rows = level.rows;
  const cols = level.cols;
  const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, () => '.'));
  const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
  const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = `${r},${c}`;
      if (wallSet.has(k)) grid[r][c] = '#';
      else if (targetSet.has(k)) grid[r][c] = 'O';
    }
  }

  if ((level.mode || 'standard') === 'switcheroo') {
    const { grid: opt } = computeVisibilityGrid(rows, cols, level.scraps || [], null);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (grid[r][c] === '#') continue;
        const cell = opt[r][c];
        const tag =
          cell.hasOpaque || (cell.hasRed && cell.hasBlue)
            ? 'X'
            : cell.hasRed
              ? 'r'
              : cell.hasBlue
                ? 'b'
                : null;
        if (tag) {
          grid[r][c] = grid[r][c] === 'O' ? (tag === 'X' ? '@' : tag.toUpperCase()) : tag;
        }
      }
    }
  } else {
    const dirSym = { U: '^', R: '>', D: 'v', L: '<' };
    for (const a of level.arrows || []) {
      const sym = dirSym[a.dir] || '?';
      const prefix =
        a.polarity === 'light' ? 'L' : a.color === 'red' ? 'R' : a.color === 'blue' ? 'B' : '';
      const turnMark = a.turn === 'CCW' ? "'" : '';
      grid[a.r][a.c] = `${prefix}${sym}${turnMark}`;
    }
  }

  const edgeMap = buildEdgeWallMap(level);
  if (edgeMap.size === 0) {
    return grid.map((row, r) => `${r}: ${row.map((c) => c.padEnd(3)).join(' ')}`).join('\n');
  }

  const cornerChar = (r, c) => {
    const up = r > 0 && edgeMap.has(edgeWallKey(r - 1, c, 'V'));
    const dn = r < rows && edgeMap.has(edgeWallKey(r, c, 'V'));
    const lt = c > 0 && edgeMap.has(edgeWallKey(r, c - 1, 'H'));
    const rt = c < cols && edgeMap.has(edgeWallKey(r, c, 'H'));
    const mask = (up ? 1 : 0) | (rt ? 2 : 0) | (dn ? 4 : 0) | (lt ? 8 : 0);
    const map = {
      0: ' ',
      1: '╵',
      2: '╶',
      3: '└',
      4: '╷',
      5: '│',
      6: '┌',
      7: '├',
      8: '╴',
      9: '┘',
      10: '─',
      11: '┴',
      12: '┐',
      13: '┤',
      14: '┬',
      15: '┼',
    };
    return map[mask] || '+';
  };

  const hSeg = (r, c) => {
    const col = edgeMap.get(edgeWallKey(r, c, 'H'));
    if (!col) return '   ';
    if (col === 'red') return '─R─';
    if (col === 'blue') return '─B─';
    return '───';
  };
  const vSeg = (r, c) => {
    const col = edgeMap.get(edgeWallKey(r, c, 'V'));
    if (!col) return ' ';
    if (col === 'red') return 'R';
    if (col === 'blue') return 'B';
    return '│';
  };

  const lines = [];
  for (let r = 0; r <= rows; r++) {
    let hLine = '   ';
    for (let c = 0; c < cols; c++) {
      hLine += cornerChar(r, c);
      hLine += hSeg(r, c);
    }
    hLine += cornerChar(r, cols);
    lines.push(hLine.replace(/\s+$/, ''));

    if (r < rows) {
      let cLine = `${r}: `;
      for (let c = 0; c < cols; c++) {
        cLine += vSeg(r, c);
        const cellTxt = grid[r][c];
        cLine += cellTxt.length === 1 ? ` ${cellTxt} ` : cellTxt.length === 2 ? ` ${cellTxt}` : cellTxt.slice(0, 3);
      }
      cLine += vSeg(r, cols);
      lines.push(cLine.replace(/\s+$/, ''));
    }
  }
  return lines.join('\n');
}

/**
 * Core single-mode search (no ablations), with optional browser-safe budget guards.
 * Uses precompiled level geometry, zero-allocation typed-array mask stacks, and
 * deferred eventLog recording for winning representatives only.
 */
export function runSearch(
  level,
  {
    forbidOverlap = false,
    stopOnFirst = false,
    computeMetrics = false,
    maxStates = Infinity,
    maxMs = Infinity,
    compiled = null,
    includeEventLog = true,
    earlyAbortOutsideKeys = null,
    earlyAbortMaxRaw = Infinity,
  } = {}
) {
  const mode = level.mode || 'standard';
  const numBlinks = level.blinks || 1;
  const comp = compiled || compileLevel(level);
  const rows = comp.rows;
  const cols = comp.cols;
  const size = comp.size;
  const numTargets = comp.numTargets;
  const targetCells = comp.targetCells;
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  let totalPlacements = 0;
  let evaluatedStates = 0;
  let rawSolutions = 0;
  let fewerBlinkWins = 0;
  let nearMissCount = 0;
  let offBoardCount = 0;
  let loopCount = 0;
  let foundNonOverlappingWin = false;
  let aborted = false;
  let abortReason = null;
  let earlyDiverged = false;

  let naiveCoverMode = null;
  if (computeMetrics && isMonochromeOpaqueStandard(level)) {
    const arrows = level.arrows || [];
    const hasLight = arrows.some((a) => a.polarity === 'light');
    const hasDark = arrows.some((a) => (a.polarity || 'dark') !== 'light');
    if (!hasLight) naiveCoverMode = 'dark';
    else if (!hasDark) naiveCoverMode = 'light';
  }
  let naiveCoverCount = naiveCoverMode !== null ? 0 : null;

  const effectiveMap = new Map(); // effectiveKey -> representative solution record
  let minTicks = Infinity;
  let maxTicks = 0;

  const checkBudget = () => {
    if (evaluatedStates >= maxStates) {
      aborted = true;
      abortReason = `state budget (${maxStates}) exceeded`;
      return true;
    }
    if ((evaluatedStates & 255) === 0 && maxMs < Infinity && now() - startTime >= maxMs) {
      aborted = true;
      abortReason = `time budget (${maxMs}ms) exceeded`;
      return true;
    }
    return false;
  };

  if (mode === 'switcheroo') {
    const trayArrows = level.trayArrows || [];
    const legalCells = getLegalArrowCells(level);
    const sigs = trayArrows.map(arrowSignature);
    const prevSameArrowIdx = sigs.map((sig, i) => {
      for (let j = i - 1; j >= 0; j--) {
        if (sigs[j] === sig) return j;
      }
      return -1;
    });

    // Stamp pinned scraps & pocket zones ONCE for all switcheroo placements
    const pinnedCoverMask = new Uint8Array(size);
    const pinnedStamped = stampCoverageMask(rows, cols, comp.scraps, null, pinnedCoverMask);
    const pinnedHasOverlap = pinnedStamped.hasScrapOverlap;
    const pinnedHasPocket = pinnedStamped.hasOpaquePocket;
    let pinnedPocketZones = null;
    if (pinnedHasPocket) {
      pinnedPocketZones = new Int16Array(size);
      computeOpaquePocketZonesFlat(pinnedCoverMask, rows, cols, pinnedPocketZones);
    }

    const usedCellIdx = new Uint8Array(legalCells.length);
    const chosenIndices = new Int32Array(trayArrows.length);
    // Reusable arrow object buffer (zero allocation per leaf)
    const placedArrowsBuf = trayArrows.map((ta) => ({
      id: ta.id,
      r: 0,
      c: 0,
      dir: ta.dir,
      turn: ta.turn || 'CW',
      color: ta.color || 'black',
      polarity: ta.polarity || 'dark',
    }));

    const simOpts = {
      compiled: comp,
      coverMask: pinnedCoverMask,
      hasScrapOverlap: pinnedHasOverlap,
      hasOpaquePocket: pinnedHasPocket,
      pocketZones: pinnedPocketZones,
      recordFrames: false,
      recordEventLog: false,
      skipFinalArrows: true,
      skipEventsArray: true,
    };

    function dfsArrow(idx) {
      if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) return;
      if (idx === trayArrows.length) {
        if (checkBudget()) return;
        totalPlacements++;
        evaluatedStates++;
        const res = simulateBlink(level, placedArrowsBuf, null, simOpts);
        if (res.status === 'OFF_BOARD') offBoardCount++;
        else if (res.status === 'LOOP') loopCount++;

        if (res.won) {
          rawSolutions++;
          if (res.ticks < minTicks) minTicks = res.ticks;
          if (res.ticks > maxTicks) maxTicks = res.ticks;

          const effKey = placedArrowsBuf
            .map((a) => `${a.dir}:${a.turn}:${a.color}${a.polarity === 'light' ? ':light' : ''}@${a.r},${a.c}`)
            .sort()
            .join('|');
          if ((earlyAbortOutsideKeys && !earlyAbortOutsideKeys.has(effKey)) || rawSolutions > earlyAbortMaxRaw) {
            earlyDiverged = true;
            return;
          }
          if (!effectiveMap.has(effKey)) {
            const clonedArrows = placedArrowsBuf.map((a) => ({ ...a }));
            effectiveMap.set(effKey, {
              effectiveKey: effKey,
              placedArrows: clonedArrows,
              ticks: res.ticks,
              eventMask: res.eventMask,
              events: eventMaskToArray(res.eventMask),
              eventLog: null,
              hasScrapOverlap: pinnedHasOverlap,
            });
          }
        } else if (
          computeMetrics &&
          res.status === 'SETTLED' &&
          res.ticks > 0 &&
          numTargets > 0 &&
          res.filledTargets === numTargets - 1
        ) {
          nearMissCount++;
        }
        return;
      }

      const prevSame = prevSameArrowIdx[idx];
      const startCell = prevSame !== -1 ? chosenIndices[prevSame] + 1 : 0;
      const arrowObj = placedArrowsBuf[idx];
      for (let cIdx = startCell; cIdx < legalCells.length; cIdx++) {
        if (usedCellIdx[cIdx]) continue;
        usedCellIdx[cIdx] = 1;
        chosenIndices[idx] = cIdx;
        const cell = legalCells[cIdx];
        arrowObj.r = cell[0];
        arrowObj.c = cell[1];
        dfsArrow(idx + 1);
        usedCellIdx[cIdx] = 0;
        if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) return;
      }
    }

    if (trayArrows.length <= legalCells.length) {
      dfsArrow(0);
    }
  } else {
    // mode === 'standard'
    const scraps = level.scraps || [];
    const numScraps = scraps.length;
    const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
    const sigs = scraps.map(scrapSignature);
    const prevSameScrapIdx = sigs.map((sig, i) => {
      for (let j = i - 1; j >= 0; j--) {
        if (sigs[j] === sig) return j;
      }
      return -1;
    });

    // Precompute flat cell indices for every (scrap, anchor) pair
    const anchorCellsPerScrap = scraps.map((s, sIdx) => {
      const shape = s.shape;
      const slen = shape.length;
      const list = anchorsPerScrap[sIdx];
      const out = new Array(list.length);
      for (let aIdx = 0; aIdx < list.length; aIdx++) {
        const ar = list[aIdx][0];
        const ac = list[aIdx][1];
        const cells = new Int16Array(slen);
        for (let k = 0; k < slen; k++) {
          cells[k] = (ar + shape[k][0]) * cols + (ac + shape[k][1]);
        }
        out[aIdx] = cells;
      }
      return out;
    });

    const scrapKindBits = comp.scraps.map((s) => s.kindBit);
    const canHavePocket = comp.canHaveOpaquePocket;
    const hasLegalSpace = numScraps === 0 || anchorsPerScrap.every((list) => list.length > 0);

    if (hasLegalSpace && numBlinks === 1) {
      // Zero-allocation direct DFS with incremental flat coverage-mask stack
      const baseArrows = level.arrows || [];
      const maskStack = Array.from({ length: numScraps + 1 }, () => new Uint8Array(size));
      const overlapStack = new Uint8Array(numScraps + 1);
      const chosenIdx = new Int32Array(numScraps);

      // Precompute off-target arrow flat cells for naiveCoverCount
      let offTargetArrowCells = null;
      if (naiveCoverMode !== null) {
        const list = [];
        for (let i = 0; i < baseArrows.length; i++) {
          const idx = baseArrows[i].r * cols + baseArrows[i].c;
          if (!comp.targetMask[idx]) list.push(idx);
        }
        offTargetArrowCells = Int16Array.from(list);
      }

      const simOpts = {
        compiled: comp,
        coverMask: null,
        hasScrapOverlap: false,
        hasOpaquePocket: undefined,
        recordFrames: false,
        recordEventLog: false,
        skipFinalArrows: true,
        skipEventsArray: true,
      };

      function dfsSingle(idx) {
        if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) return;
        if (idx === numScraps) {
          if (checkBudget()) return;
          totalPlacements++;
          evaluatedStates++;
          const leafMask = maskStack[numScraps];
          const hasOverlap = overlapStack[numScraps] !== 0;

          if (naiveCoverMode === 'dark') {
            let ok = true;
            for (let i = 0; i < offTargetArrowCells.length; i++) {
              if ((leafMask[offTargetArrowCells[i]] & 1) === 0) {
                ok = false;
                break;
              }
            }
            if (ok) {
              for (let t = 0; t < numTargets; t++) {
                if ((leafMask[targetCells[t]] & COV_ANY) !== 0) {
                  ok = false;
                  break;
                }
              }
              if (ok) naiveCoverCount++;
            }
          } else if (naiveCoverMode === 'light') {
            let ok = true;
            for (let t = 0; t < numTargets; t++) {
              if ((leafMask[targetCells[t]] & 1) === 0) {
                ok = false;
                break;
              }
            }
            if (ok) {
              for (let i = 0; i < offTargetArrowCells.length; i++) {
                if ((leafMask[offTargetArrowCells[i]] & COV_ANY) !== 0) {
                  ok = false;
                  break;
                }
              }
              if (ok) naiveCoverCount++;
            }
          }

          simOpts.coverMask = leafMask;
          simOpts.hasScrapOverlap = hasOverlap;
          if (!canHavePocket) {
            simOpts.hasOpaquePocket = false;
          } else {
            let hasP = false;
            if (hasOverlap) {
              for (let ci = 0; ci < size; ci++) {
                if ((leafMask[ci] & 7) === 6) {
                  hasP = true;
                  break;
                }
              }
            }
            simOpts.hasOpaquePocket = hasP;
          }

          const res = simulateBlink(level, baseArrows, null, simOpts);
          if (res.status === 'OFF_BOARD') offBoardCount++;
          else if (res.status === 'LOOP') loopCount++;

          if (res.won) {
            rawSolutions++;
            if (!hasOverlap) foundNonOverlappingWin = true;
            if (res.ticks < minTicks) minTicks = res.ticks;
            if (res.ticks > maxTicks) maxTicks = res.ticks;

            const effKey = hashCoverageMask(leafMask, size);
            if ((earlyAbortOutsideKeys && !earlyAbortOutsideKeys.has(effKey)) || rawSolutions > earlyAbortMaxRaw) {
              earlyDiverged = true;
              return;
            }
            if (!effectiveMap.has(effKey)) {
              const anchors = new Array(numScraps);
              for (let s = 0; s < numScraps; s++) anchors[s] = anchorsPerScrap[s][chosenIdx[s]];
              effectiveMap.set(effKey, {
                effectiveKey: effKey,
                blinkPlacements: [anchors],
                ticks: res.ticks,
                eventMask: res.eventMask,
                events: eventMaskToArray(res.eventMask),
                eventLog: null,
                hasScrapOverlap: hasOverlap,
              });
            }
          } else if (
            computeMetrics &&
            res.status === 'SETTLED' &&
            res.ticks > 0 &&
            numTargets > 0 &&
            res.filledTargets === numTargets - 1
          ) {
            nearMissCount++;
          }
          return;
        }

        const list = anchorsPerScrap[idx];
        const cellLists = anchorCellsPerScrap[idx];
        const prevSame = prevSameScrapIdx[idx];
        const start = prevSame !== -1 ? chosenIdx[prevSame] : 0;
        const parentMask = maskStack[idx];
        const childMask = maskStack[idx + 1];
        const parentOv = overlapStack[idx];
        const kb = scrapKindBits[idx];

        for (let aIdx = start; aIdx < list.length; aIdx++) {
          const cells = cellLists[aIdx];
          if (forbidOverlap) {
            let conflict = false;
            for (let k = 0; k < cells.length; k++) {
              if (parentMask[cells[k]] & COV_ANY) {
                conflict = true;
                break;
              }
            }
            if (conflict) continue;
          }
          childMask.set(parentMask);
          let ov = parentOv;
          for (let k = 0; k < cells.length; k++) {
            const ci = cells[k];
            const prev = childMask[ci];
            if (prev & COV_ANY) ov = 1;
            childMask[ci] = prev | COV_ANY | kb;
          }
          overlapStack[idx + 1] = ov;
          chosenIdx[idx] = aIdx;
          dfsSingle(idx + 1);
          if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) return;
        }
      }

      dfsSingle(0);
    } else if (hasLegalSpace) {
      // Multi-blink breadth-first stage search with precomputed flat cover masks & integer event masks
      const singleBlinkPlacements = [];
      const singleMasksList = [];
      const singleOverlapList = [];
      const singlePocketList = [];
      const maskStack = Array.from({ length: numScraps + 1 }, () => new Uint8Array(size));
      const overlapStack = new Uint8Array(numScraps + 1);
      const chosenIdx = new Int32Array(numScraps);
      const maxSingleEnum = Number.isFinite(maxStates) ? Math.max(maxStates * 2, 100000) : Infinity;

      function enumSingleBlink(idx) {
        if (aborted) return;
        if (idx === numScraps) {
          if (singleBlinkPlacements.length >= maxSingleEnum) {
            aborted = true;
            abortReason = `placement space exceeds budget (${maxSingleEnum})`;
            return;
          }
          const anchors = new Array(numScraps);
          for (let i = 0; i < numScraps; i++) anchors[i] = anchorsPerScrap[i][chosenIdx[i]];
          const leafMask = new Uint8Array(maskStack[numScraps]);
          const ov = overlapStack[numScraps];
          let hasP = 0;
          if (canHavePocket && ov) {
            for (let ci = 0; ci < size; ci++) {
              if ((leafMask[ci] & 7) === 6) {
                hasP = 1;
                break;
              }
            }
          }
          singleBlinkPlacements.push(anchors);
          singleMasksList.push(leafMask);
          singleOverlapList.push(ov);
          singlePocketList.push(hasP);
          return;
        }
        const list = anchorsPerScrap[idx];
        const cellLists = anchorCellsPerScrap[idx];
        const prevSame = prevSameScrapIdx[idx];
        const start = prevSame !== -1 ? chosenIdx[prevSame] : 0;
        const parentMask = maskStack[idx];
        const childMask = maskStack[idx + 1];
        const parentOv = overlapStack[idx];
        const kb = scrapKindBits[idx];

        for (let aIdx = start; aIdx < list.length; aIdx++) {
          const cells = cellLists[aIdx];
          if (forbidOverlap) {
            let conflict = false;
            for (let k = 0; k < cells.length; k++) {
              if (parentMask[cells[k]] & COV_ANY) {
                conflict = true;
                break;
              }
            }
            if (conflict) continue;
          }
          childMask.set(parentMask);
          let ov = parentOv;
          for (let k = 0; k < cells.length; k++) {
            const ci = cells[k];
            const prev = childMask[ci];
            if (prev & COV_ANY) ov = 1;
            childMask[ci] = prev | COV_ANY | kb;
          }
          overlapStack[idx + 1] = ov;
          chosenIdx[idx] = aIdx;
          enumSingleBlink(idx + 1);
          if (aborted) return;
        }
      }

      enumSingleBlink(0);

      if (!aborted) {
        const P = singleBlinkPlacements.length;
        const effHashes = new Array(P);
        const getEffHash = (pIdx) => {
          let h = effHashes[pIdx];
          if (h === undefined) {
            h = hashCoverageMask(singleMasksList[pIdx], size);
            effHashes[pIdx] = h;
          }
          return h;
        };

        const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
        totalPlacements = Math.pow(P, numBlinks);

        let frontier = new Map();
        frontier.set(hashArrowState(baseArrows), {
          arrows: baseArrows,
          prefixes: [
            {
              placements: [],
              effTuplePrefix: '',
              ticks: 0,
              eventMask: 0,
              hasOverlap: false,
            },
          ],
        });

        const simOpts = {
          compiled: comp,
          coverMask: null,
          hasScrapOverlap: false,
          hasOpaquePocket: false,
          recordFrames: false,
          recordEventLog: false,
          skipFinalArrows: false,
          skipEventsArray: true,
        };

        for (let blinkIdx = 0; blinkIdx < numBlinks; blinkIdx++) {
          if (aborted || earlyDiverged) break;
          const isLastBlink = blinkIdx === numBlinks - 1;
          simOpts.skipFinalArrows = isLastBlink;
          const nextFrontier = isLastBlink ? null : new Map();
          const remainingFactor = Math.pow(P, numBlinks - 1 - blinkIdx);

          for (const stateGroup of frontier.values()) {
            if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) break;

            for (let pIdx = 0; pIdx < P; pIdx++) {
              if (aborted || earlyDiverged || (stopOnFirst && rawSolutions > 0)) break;
              if (checkBudget()) break;
              evaluatedStates++;

              simOpts.coverMask = singleMasksList[pIdx];
              simOpts.hasScrapOverlap = singleOverlapList[pIdx] !== 0;
              simOpts.hasOpaquePocket = singlePocketList[pIdx] !== 0;

              const res = simulateBlink(level, stateGroup.arrows, null, simOpts);

              if (res.status === 'OFF_BOARD') {
                offBoardCount += stateGroup.prefixes.length * remainingFactor;
                continue;
              }
              if (res.status === 'LOOP') {
                loopCount += stateGroup.prefixes.length * remainingFactor;
                continue;
              }

              // Discard no-op (ticks === 0) runs
              if (res.ticks === 0) continue;

              const anchors = singleBlinkPlacements[pIdx];
              const hasOv = singleOverlapList[pIdx] !== 0;

              if (!isLastBlink) {
                if (res.won) {
                  fewerBlinkWins += stateGroup.prefixes.length;
                }
                const effHash = getEffHash(pIdx);
                const nextStateKey = hashArrowState(res.finalArrows);
                let bucket = nextFrontier.get(nextStateKey);
                if (!bucket) {
                  bucket = { arrows: res.finalArrows, prefixes: [] };
                  nextFrontier.set(nextStateKey, bucket);
                }

                for (let pi = 0; pi < stateGroup.prefixes.length; pi++) {
                  const pref = stateGroup.prefixes[pi];
                  const nextTuple = pref.effTuplePrefix
                    ? `${pref.effTuplePrefix}/${effHash}@${nextStateKey}`
                    : `${effHash}@${nextStateKey}`;
                  bucket.prefixes.push({
                    placements: [...pref.placements, anchors],
                    effTuplePrefix: nextTuple,
                    ticks: pref.ticks + res.ticks,
                    eventMask: pref.eventMask | res.eventMask,
                    hasOverlap: pref.hasOverlap || hasOv,
                  });
                }
              } else if (res.won) {
                const effHash = getEffHash(pIdx);
                for (let pi = 0; pi < stateGroup.prefixes.length; pi++) {
                  const pref = stateGroup.prefixes[pi];
                  rawSolutions++;
                  const totalOv = pref.hasOverlap || hasOv;
                  if (!totalOv) foundNonOverlappingWin = true;
                  const totalTicks = pref.ticks + res.ticks;
                  if (totalTicks < minTicks) minTicks = totalTicks;
                  if (totalTicks > maxTicks) maxTicks = totalTicks;

                  const fullEffKey = `${pref.effTuplePrefix}/${effHash}`;
                  if (
                    (earlyAbortOutsideKeys && !earlyAbortOutsideKeys.has(fullEffKey)) ||
                    rawSolutions > earlyAbortMaxRaw
                  ) {
                    earlyDiverged = true;
                    break;
                  }
                  if (!effectiveMap.has(fullEffKey)) {
                    const mergedMask = pref.eventMask | res.eventMask;
                    effectiveMap.set(fullEffKey, {
                      effectiveKey: fullEffKey,
                      blinkPlacements: [...pref.placements, anchors],
                      ticks: totalTicks,
                      eventMask: mergedMask,
                      events: eventMaskToArray(mergedMask),
                      eventLog: null,
                      hasScrapOverlap: totalOv,
                    });
                  }
                }
              } else if (
                computeMetrics &&
                numTargets > 0 &&
                res.filledTargets === numTargets - 1
              ) {
                nearMissCount += stateGroup.prefixes.length;
              }
            }
          }

          if (!isLastBlink) {
            frontier = nextFrontier;
          }
        }
      }
    }
  }

  const effectiveSolutions = Array.from(effectiveMap.values());

  // Populate detailed eventLog on winning representatives only when requested
  if (includeEventLog && effectiveSolutions.length > 0) {
    for (let i = 0; i < effectiveSolutions.length; i++) {
      const sol = effectiveSolutions[i];
      const simRes =
        mode === 'switcheroo'
          ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: false, compiled: comp })
          : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: false, compiled: comp });
      sol.eventLog = simRes.eventLog;
    }
  }

  return {
    totalPlacements,
    evaluatedStates,
    rawSolutions,
    fewerBlinkWins,
    foundNonOverlappingWin,
    earlyDiverged,
    uniqueEffectiveSolutions: effectiveMap.size,
    effectiveSolutions,
    minTicks: rawSolutions > 0 ? minTicks : 0,
    maxTicks: rawSolutions > 0 ? maxTicks : 0,
    naiveCoverCount,
    nearMissCount,
    offBoardCount,
    loopCount,
    aborted,
    abortReason,
  };
}

/**
 * Ablation helper for internal (non-perimeter) edge walls.
 * Flags any internal edge wall whose removal still produces the exact same solution set.
 * Perimeter segments are kept together as a sealed frame and are not ablated individually.
 */
export function auditInternalEdgeWalls(
  level,
  { baseResult = null, maxStates = Infinity, maxMs = Infinity } = {}
) {
  const edgeWalls = Array.isArray(level?.edgeWalls) ? level.edgeWalls : [];
  const internalIndices = [];
  for (let i = 0; i < edgeWalls.length; i++) {
    const ew = edgeWalls[i];
    if (isValidEdgeWall(level.rows, level.cols, ew) && !isPerimeterEdgeWall(level.rows, level.cols, ew[0], ew[1], ew[2])) {
      internalIndices.push(i);
    }
  }

  if (internalIndices.length === 0) {
    return {
      internalCount: 0,
      redundantInternalEdgeWalls: [],
      loadBearingInternalEdgeWalls: [],
    };
  }

  const base =
    baseResult ||
    runSearch(level, {
      forbidOverlap: false,
      stopOnFirst: false,
      computeMetrics: false,
      includeEventLog: false,
      maxStates,
      maxMs,
    });

  const baseKeySet = new Set(base.effectiveSolutions.map((s) => s.effectiveKey));
  const baseKeys = Array.from(baseKeySet).sort().join('||');
  const redundantInternalEdgeWalls = [];
  const loadBearingInternalEdgeWalls = [];

  for (const idx of internalIndices) {
    const ew = edgeWalls[idx];
    const subLevel = {
      ...level,
      edgeWalls: edgeWalls.filter((_, i) => i !== idx),
    };
    const subRes = runSearch(subLevel, {
      forbidOverlap: false,
      stopOnFirst: false,
      computeMetrics: false,
      includeEventLog: false,
      earlyAbortOutsideKeys: baseKeySet,
      earlyAbortMaxRaw: base.rawSolutions,
      maxStates,
      maxMs,
    });
    if (subRes.earlyDiverged) {
      loadBearingInternalEdgeWalls.push(ew);
      continue;
    }
    if (subRes.aborted) continue;
    const subKeys = subRes.effectiveSolutions.map((s) => s.effectiveKey).sort().join('||');
    if (
      subRes.rawSolutions === base.rawSolutions &&
      subRes.uniqueEffectiveSolutions === base.uniqueEffectiveSolutions &&
      subKeys === baseKeys
    ) {
      redundantInternalEdgeWalls.push(ew);
    } else {
      loadBearingInternalEdgeWalls.push(ew);
    }
  }

  return {
    internalCount: internalIndices.length,
    redundantInternalEdgeWalls,
    loadBearingInternalEdgeWalls,
  };
}

/**
 * Colored Edge-Wall Dual-Ablation Audit:
 * For every colored ("red" | "blue") edge wall on a level:
 *   1. Remove-wall ablation: removing the edge wall must yield 0 wins (or break uniqueness / non-pass required events)
 *      -> proves a mismatched/Black arrow genuinely bounces off it.
 *   2. Solidify-wall ablation: turning the edge wall solid "black" must yield 0 wins
 *      -> proves a matching-color arrow genuinely passes through it.
 * Any colored edge wall failing either ablation is flagged as non-load-bearing / decorative.
 */
export function auditColoredEdgeWalls(
  level,
  { baseResult = null, maxStates = Infinity, maxMs = Infinity } = {}
) {
  const edgeWalls = Array.isArray(level?.edgeWalls) ? level.edgeWalls : [];
  const coloredIndices = [];
  for (let i = 0; i < edgeWalls.length; i++) {
    const ew = edgeWalls[i];
    if (isValidEdgeWall(level.rows, level.cols, ew) && isColoredEdgeWall(ew)) {
      coloredIndices.push(i);
    }
  }

  if (coloredIndices.length === 0) {
    return {
      coloredCount: 0,
      results: [],
      failedRemoveWalls: [],
      failedSolidifyWalls: [],
      nonLoadBearingColoredWalls: [],
      allPassed: true,
      allStrictPassed: true,
    };
  }

  const base =
    baseResult ||
    runSearch(level, {
      forbidOverlap: false,
      stopOnFirst: false,
      computeMetrics: false,
      includeEventLog: false,
      maxStates,
      maxMs,
    });

  const baseKeySet = new Set(base.effectiveSolutions.map((s) => s.effectiveKey));
  const baseKeys = Array.from(baseKeySet).sort().join('||');
  const reqNonPass = (level.requiredEvents || []).filter((ev) => ev !== 'COLOR_WALL_PASS');

  const results = [];
  const failedRemoveWalls = [];
  const failedSolidifyWalls = [];
  const nonLoadBearingColoredWalls = [];

  for (const idx of coloredIndices) {
    const ew = edgeWalls[idx];
    const [er, ec, orient] = ew;
    const color = edgeWallColor(ew);

    // 1. Remove-wall ablation
    const subRemoveLevel = {
      ...level,
      edgeWalls: edgeWalls.filter((_, i) => i !== idx),
    };
    const subRemove = runSearch(subRemoveLevel, {
      forbidOverlap: false,
      stopOnFirst: false,
      computeMetrics: false,
      includeEventLog: false,
      maxStates,
      maxMs,
    });

    const removeKeys = subRemove.effectiveSolutions.map((s) => s.effectiveKey).sort().join('||');
    const removeZeroWins = !subRemove.aborted && subRemove.rawSolutions === 0;
    const removeBreaksUniqueness =
      !subRemove.aborted &&
      (subRemove.rawSolutions !== base.rawSolutions ||
        subRemove.uniqueEffectiveSolutions !== base.uniqueEffectiveSolutions ||
        removeKeys !== baseKeys);
    let removeLostNonPassReq = false;
    if (!subRemove.aborted && !removeZeroWins && !removeBreaksUniqueness && reqNonPass.length > 0) {
      const subEvents = new Set();
      for (const s of subRemove.effectiveSolutions) {
        for (const ev of s.events || []) subEvents.add(ev);
      }
      removeLostNonPassReq = reqNonPass.some((ev) => !subEvents.has(ev));
    }
    const removePassed = !subRemove.aborted && (removeZeroWins || removeBreaksUniqueness || removeLostNonPassReq);

    // 2. Solidify-wall ablation (change to solid black)
    const subSolidLevel = {
      ...level,
      edgeWalls: edgeWalls.map((e, i) => (i === idx ? [er, ec, orient] : e)),
    };
    const subSolid = runSearch(subSolidLevel, {
      forbidOverlap: false,
      stopOnFirst: true,
      computeMetrics: false,
      includeEventLog: false,
      maxStates,
      maxMs,
    });
    const solidifyPassed = !subSolid.aborted && subSolid.rawSolutions === 0;

    const passed = removePassed && solidifyPassed;
    const strictPassed = removeZeroWins && solidifyPassed;
    const entry = {
      edge: [er, ec, orient, color],
      removeRawSolutions: subRemove.rawSolutions,
      removeEffectiveSolutions: subRemove.uniqueEffectiveSolutions,
      removeZeroWins,
      removePassed,
      solidifyRawSolutions: subSolid.rawSolutions,
      solidifyPassed,
      passed,
      strictPassed,
    };
    results.push(entry);
    if (!removePassed) failedRemoveWalls.push(entry);
    if (!solidifyPassed) failedSolidifyWalls.push(entry);
    if (!passed) nonLoadBearingColoredWalls.push(entry);
  }

  return {
    coloredCount: coloredIndices.length,
    results,
    failedRemoveWalls,
    failedSolidifyWalls,
    nonLoadBearingColoredWalls,
    allPassed: nonLoadBearingColoredWalls.length === 0,
    allStrictPassed: results.every((r) => r.strictPassed),
  };
}

/**
 * Compute distinct edge walls & perimeter sides hit in a solution's eventLog.
 */
function summarizeEdgeWallHits(level, solution) {
  const edgeKeys = new Set();
  const internalKeys = new Set();
  const perimeterSides = new Set();
  if (!solution || !Array.isArray(solution.eventLog)) {
    return {
      distinctEdgeWallsHit: 0,
      distinctInternalEdgeWallsHit: 0,
      distinctPerimeterSidesHit: 0,
      perimeterSidesHit: [],
    };
  }
  const { rows, cols } = level;
  for (const ev of solution.eventLog) {
    if (ev.event !== 'EDGE_WALL_BOUNCE' || !Array.isArray(ev.edge) || ev.edge.length < 3) continue;
    const [er, ec, orient] = ev.edge;
    const key = edgeWallKey(er, ec, orient);
    edgeKeys.add(key);
    if (isPerimeterEdgeWall(rows, cols, er, ec, orient)) {
      if (orient === 'H' && er === 0) perimeterSides.add('T');
      else if (orient === 'H' && er === rows) perimeterSides.add('B');
      else if (orient === 'V' && ec === 0) perimeterSides.add('L');
      else if (orient === 'V' && ec === cols) perimeterSides.add('R');
    } else {
      internalKeys.add(key);
    }
  }
  const order = ['T', 'R', 'B', 'L'];
  const perimeterSidesHit = order.filter((s) => perimeterSides.has(s));
  return {
    distinctEdgeWallsHit: edgeKeys.size,
    distinctInternalEdgeWallsHit: internalKeys.size,
    distinctPerimeterSidesHit: perimeterSides.size,
    perimeterSidesHit,
  };
}

/**
 * Full exhaustive solver + ablation audit + 4 quantitative "Aha & Anti-Visual-Fit" metrics.
 * Accepts optional browser-safe budget guards (`maxStates`, `maxMs`).
 */
export function solveLevel(level, { maxStates = Infinity, maxMs = Infinity } = {}) {
  const mode = level.mode || 'standard';
  const numBlinks = level.blinks || 1;
  const edgeValidation = validateEdgeWalls(level);
  const polarityValidation = validatePolarityConstraints(level);
  const perimeterSealed = isPerimeterSealed(level);
  const comp = compileLevel(level);

  const base = runSearch(level, {
    forbidOverlap: false,
    stopOnFirst: false,
    computeMetrics: true,
    includeEventLog: false,
    compiled: comp,
    maxStates,
    maxMs,
  });

  // 1. Ablation: OVERLAP_REQUIRED (standard mode only, >= 2 scraps)
  // Exact O(1) derivation from exhaustive base pass: forbidding overlap searches a strict subset
  // of base's placements, so requiresOverlap holds iff base found >= 1 win and zero non-overlapping wins.
  let requiresOverlap = false;
  if (!base.aborted && mode === 'standard' && base.rawSolutions > 0 && (level.scraps || []).length >= 2) {
    requiresOverlap = !base.foundNonOverlappingWin;
  }

  // 2. Ablation: MULTI_BLINK_REQUIRED (blinks > 1, wins >= 1, and 0 wins in fewer blinks)
  let requiresMultiBlink = false;
  let bypassesMultiBlink = false;
  if (!base.aborted && numBlinks > 1 && base.rawSolutions > 0) {
    if (base.fewerBlinkWins === 0) {
      requiresMultiBlink = true;
    } else {
      bypassesMultiBlink = true;
    }
  }

  // 3. Ablation: redundantPieces (removing any single scrap/trayArrow still allows a win)
  const redundantPieces = [];
  if (!base.aborted && base.rawSolutions > 0) {
    if (mode === 'standard') {
      const scraps = level.scraps || [];
      for (let i = 0; i < scraps.length; i++) {
        const subLevel = {
          ...level,
          scraps: scraps.filter((_, idx) => idx !== i),
        };
        const subRes = runSearch(subLevel, {
          forbidOverlap: false,
          stopOnFirst: true,
          includeEventLog: false,
          maxStates,
          maxMs,
        });
        if (!subRes.aborted && subRes.rawSolutions > 0) {
          redundantPieces.push(scraps[i].id);
        }
      }
    } else if (mode === 'switcheroo') {
      const trayArrows = level.trayArrows || [];
      for (let i = 0; i < trayArrows.length; i++) {
        const subLevel = {
          ...level,
          trayArrows: trayArrows.filter((_, idx) => idx !== i),
        };
        const subRes = runSearch(subLevel, {
          forbidOverlap: false,
          stopOnFirst: true,
          includeEventLog: false,
          maxStates,
          maxMs,
        });
        if (!subRes.aborted && subRes.rawSolutions > 0) {
          redundantPieces.push(trayArrows[i].id);
        }
      }
    }
  }

  // 3b. Ablation: internal (non-perimeter) edge walls
  const internalEdgeAudit =
    !base.aborted && base.rawSolutions > 0 && Array.isArray(level.edgeWalls) && level.edgeWalls.length > 0
      ? auditInternalEdgeWalls(level, { baseResult: base, maxStates, maxMs })
      : { internalCount: 0, redundantInternalEdgeWalls: [], loadBearingInternalEdgeWalls: [] };

  // 3c. Dual-ablation: colored ("red" | "blue") edge walls
  const coloredEdgeWallAudit =
    !base.aborted && base.rawSolutions > 0 && comp.hasColoredEdgeWalls
      ? auditColoredEdgeWalls(level, { baseResult: base, maxStates, maxMs })
      : {
          coloredCount: 0,
          results: [],
          failedRemoveWalls: [],
          failedSolidifyWalls: [],
          nonLoadBearingColoredWalls: [],
          allPassed: true,
          allStrictPassed: true,
        };

  // 4. Enrich effective solutions with full tick traces, eventLog & solver ablation events
  const enrichedSolutions = base.effectiveSolutions.map((sol) => {
    const simRes =
      mode === 'switcheroo'
        ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: true, compiled: comp })
        : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true, compiled: comp });
    const events = new Set(sol.events);
    if (requiresOverlap) events.add('OVERLAP_REQUIRED');
    if (requiresMultiBlink) events.add('MULTI_BLINK_REQUIRED');
    return {
      ...sol,
      events: Array.from(events),
      eventLog: simRes.eventLog,
      placementText: formatPlacement(level, sol),
      traceText: formatTickTrace(simRes),
      frames: simRes.blinkResults.flatMap((b) => b.frames || []),
    };
  });

  // 5. Required events audit
  const requiredEvents = level.requiredEvents || [];
  const allEventsHitSet = new Set();
  for (const sol of enrichedSolutions) {
    for (const ev of sol.events) allEventsHitSet.add(ev);
  }

  const missingRequiredEvents = requiredEvents.filter((ev) => !allEventsHitSet.has(ev));
  const bypassedRequiredEvents = requiredEvents.filter(
    (ev) => allEventsHitSet.has(ev) && enrichedSolutions.some((sol) => !sol.events.includes(ev))
  );

  // Separate intended solutions (hit all requiredEvents) vs unintended/cheese solutions
  const intendedSolutions = enrichedSolutions.filter((sol) =>
    requiredEvents.every((ev) => sol.events.includes(ev))
  );
  const cheeseSolutions = enrichedSolutions.filter(
    (sol) => !requiredEvents.every((ev) => sol.events.includes(ev))
  );

  const solutionRatio = base.totalPlacements > 0 ? base.rawSolutions / base.totalPlacements : 0;
  const primarySol = intendedSolutions[0] || enrichedSolutions[0] || null;
  const couplingDepth = primarySol ? primarySol.events.length : 0;
  const edgeHitStats = summarizeEdgeWallHits(level, primarySol);
  const hasDeadDumpOverlap = computeHasDeadDumpOverlap(level, primarySol);

  // Quantitative Anti-Visual-Fit Red Flag:
  // Standard monochrome/opaque exercise or exam with naiveCoverCount <= 2 and arrows.length <= targets.length
  const visualFitRisk =
    base.naiveCoverCount !== null &&
    base.naiveCoverCount <= 2 &&
    (level.role === 'exercise' || level.role === 'exam') &&
    (level.arrows || []).length <= (level.targets || []).length;

  return {
    id: level.id,
    title: level.title,
    chapter: level.chapter,
    role: level.role,
    mode,
    blinks: numBlinks,
    totalPlacements: base.totalPlacements,
    legalSpace: base.totalPlacements,
    evaluatedStates: base.evaluatedStates,
    aborted: base.aborted,
    abortReason: base.abortReason,
    rawSolutions: base.rawSolutions,
    fewerBlinkWins: base.fewerBlinkWins,
    uniqueEffectiveSolutions: base.uniqueEffectiveSolutions,
    solutionRatio,
    branchingRatio: solutionRatio,
    minTicks: base.minTicks,
    maxTicks: base.maxTicks,
    naiveCoverCount: base.naiveCoverCount,
    nearMissCount: base.nearMissCount,
    offBoardCount: base.offBoardCount,
    loopCount: base.loopCount,
    isPerimeterSealed: perimeterSealed,
    hasColoredEdgeWalls: comp.hasColoredEdgeWalls,
    distinctEdgeWallsHit: edgeHitStats.distinctEdgeWallsHit,
    distinctInternalEdgeWallsHit: edgeHitStats.distinctInternalEdgeWallsHit,
    distinctPerimeterSidesHit: edgeHitStats.distinctPerimeterSidesHit,
    perimeterSidesHit: edgeHitStats.perimeterSidesHit,
    edgeWallErrors: edgeValidation.errors,
    polarityErrors: polarityValidation.errors,
    hasLightArrows: polarityValidation.hasLightArrows,
    isPureLight: polarityValidation.isPureLight,
    isMixedPolarity: polarityValidation.isMixedPolarity,
    hasDeadDumpOverlap,
    redundantInternalEdgeWalls: internalEdgeAudit.redundantInternalEdgeWalls,
    coloredEdgeWallAudit,
    nonLoadBearingColoredWalls: coloredEdgeWallAudit.nonLoadBearingColoredWalls,
    couplingDepth,
    visualFitRisk,
    requiresOverlap,
    requiresMultiBlink,
    bypassesMultiBlink,
    redundantPieces,
    eventsHit: Array.from(allEventsHitSet),
    missingRequiredEvents,
    bypassedRequiredEvents,
    effectiveSolutions: enrichedSolutions,
    intendedSolutions,
    cheeseSolutions,
  };
}

/**
 * Evaluate audit status (PASS | WARN | FAIL) and warnings against pedagogical role rules
 * and anti-visual-fit standards.
 */
export function evaluateAudit(level, audit) {
  const warnings = [];
  const criticFlags = [];

  if (audit.polarityErrors && audit.polarityErrors.length > 0) {
    for (const err of audit.polarityErrors) {
      warnings.push(`invalid polarity mix: ${err}`);
    }
    criticFlags.push('INVALID_POLARITY_MIX');
    return { status: 'FAIL', warnings, criticFlags };
  }

  if (audit.edgeWallErrors && audit.edgeWallErrors.length > 0) {
    warnings.push(`invalid edgeWalls: ${audit.edgeWallErrors[0]}`);
    criticFlags.push('INVALID_EDGE_WALLS');
  }

  if (audit.aborted) {
    return {
      status: 'WARN',
      warnings: [...warnings, `BUDGET EXCEEDED (${audit.abortReason})`],
      criticFlags: [...criticFlags, 'SEARCH_ABORTED'],
    };
  }

  if (audit.rawSolutions === 0) {
    return {
      status: 'FAIL',
      warnings: [...warnings, 'UNSOLVABLE (0 solutions)'],
      criticFlags: [...criticFlags, 'UNSOLVABLE'],
    };
  }

  if (audit.hasDeadDumpOverlap) {
    warnings.push('DEAD-DUMP OVERLAP (scrap 100% buried in union of other scraps)');
    criticFlags.push('DEAD_DUMP_OVERLAP');
  }

  if (audit.bypassesMultiBlink) {
    warnings.push(
      `cheese bypasses: MULTI_BLINK_REQUIRED (${audit.fewerBlinkWins} 1-blink win${audit.fewerBlinkWins === 1 ? '' : 's'})`
    );
    criticFlags.push('BLINK_CHEESE');
  }

  if (audit.missingRequiredEvents.length > 0) {
    const filtered = audit.bypassesMultiBlink
      ? audit.missingRequiredEvents.filter((ev) => ev !== 'MULTI_BLINK_REQUIRED')
      : audit.missingRequiredEvents;
    if (filtered.length > 0) {
      warnings.push(`missing requiredEvents: ${filtered.join(', ')}`);
      criticFlags.push('MISSING_EVENTS');
    }
  }

  if (audit.bypassedRequiredEvents.length > 0) {
    warnings.push(`cheese bypasses: ${audit.bypassedRequiredEvents.join(', ')}`);
    criticFlags.push('EVENT_CHEESE');
  }

  if (audit.redundantPieces.length > 0) {
    warnings.push(`redundant pieces: ${audit.redundantPieces.join(', ')}`);
    criticFlags.push('REDUNDANT_PIECE');
  }

  const flaggedColoredKeys = new Set();
  if (audit.nonLoadBearingColoredWalls && audit.nonLoadBearingColoredWalls.length > 0) {
    const parts = audit.nonLoadBearingColoredWalls.map((entry) => {
      const [r, c, o, col] = entry.edge;
      flaggedColoredKeys.add(edgeWallKey(r, c, o));
      const reasons = [];
      if (!entry.removePassed) reasons.push('no-bounce');
      if (!entry.solidifyPassed) reasons.push('no-pass');
      return `[${r},${c},${o},${col}](${reasons.join('+')})`;
    });
    warnings.push(`non-load-bearing colored edge walls: ${parts.join(', ')}`);
    criticFlags.push('NON_LOAD_BEARING_COLOR_WALL');
  }

  if (audit.redundantInternalEdgeWalls && audit.redundantInternalEdgeWalls.length > 0) {
    const remainingRedundant = audit.redundantInternalEdgeWalls.filter(
      (ew) => !flaggedColoredKeys.has(edgeWallKey(ew[0], ew[1], ew[2]))
    );
    if (remainingRedundant.length > 0) {
      warnings.push(
        `redundant internal edge walls: ${remainingRedundant.map(([r, c, o]) => `[${r},${c},${o}]`).join(', ')}`
      );
      criticFlags.push('REDUNDANT_EDGE_WALL');
    }
  }

  if (audit.visualFitRisk) {
    warnings.push(`VISUAL-FIT RISK (naiveCoverCount=${audit.naiveCoverCount}, arrows<=targets)`);
    criticFlags.push('VISUAL_FIT_RISK');
  }

  if (level.role === 'exercise' && audit.solutionRatio > 0.02) {
    warnings.push(`high ratio ${(audit.solutionRatio * 100).toFixed(2)}% (>2%)`);
    criticFlags.push('HIGH_RATIO');
  }

  if (level.role === 'exam') {
    if (audit.uniqueEffectiveSolutions > 1) {
      warnings.push(`${audit.uniqueEffectiveSolutions} effective sols (exam target: 1)`);
      criticFlags.push('MULTI_SOL');
    }
    if (audit.eventsHit.length < 2) {
      warnings.push(`only ${audit.eventsHit.length} causal event (exam target: >=2)`);
      criticFlags.push('LOW_COUPLING');
    }
  }

  if (level.role === 'surprise' && !level.expectedTrap) {
    warnings.push('missing expectedTrap doc');
    criticFlags.push('NO_TRAP_DOC');
  }

  if (audit.nearMissCount === 0 && (level.role === 'exercise' || level.role === 'exam')) {
    criticFlags.push('ZERO_NEAR_MISS');
  }

  const status = warnings.length > 0 ? 'WARN' : 'PASS';
  return { status, warnings, criticFlags };
}
