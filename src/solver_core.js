/**
 * BLINK— Browser & Node Shared Exhaustive Solver Core + Quantitative Critic Metrics
 * Single source of truth for level verification, ablation audits, and anti-visual-fit metrics.
 * Imports ./engine.js directly so both Node.js CLI tools and the in-game Editor run identical logic.
 */

import {
  buildEdgeWallSet,
  computeVisibilityGrid,
  edgeWallKey,
  hashOpticalGrid,
  isArrowHidden,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  isValidArrowPlacement,
  isValidEdgeWall,
  isValidScrapPlacement,
  simulateBlink,
  simulateLevel,
} from './engine.js';

/**
 * Validate level.edgeWalls bounds, orientation ("H" | "V"), and absence of duplicates.
 */
export function validateEdgeWalls(level) {
  const errors = [];
  if (level?.edgeWalls === undefined) return { valid: true, errors };
  if (!Array.isArray(level.edgeWalls)) {
    return { valid: false, errors: ['Field "edgeWalls" must be an array of [r, c, "H"|"V"] tuples.'] };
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
  return `${arrow.dir}:${arrow.turn || 'CW'}:${arrow.color || 'black'}`;
}

/**
 * Hash arrow positions + headings for intermediate multi-blink state grouping.
 */
function hashArrowState(arrows) {
  return arrows.map((a) => `${a.r},${a.c},${a.dir}`).join('|');
}

/**
 * Enumerate all legal in-bounds anchor positions [r, c] for a scrap.
 */
export function getLegalScrapAnchors(level, scrap) {
  const anchors = [];
  if (!scrap || !Array.isArray(scrap.shape) || scrap.shape.length === 0) return anchors;
  for (let r = 0; r < level.rows; r++) {
    for (let c = 0; c < level.cols; c++) {
      if (isValidScrapPlacement(level.rows, level.cols, scrap, [r, c])) {
        anchors.push([r, c]);
      }
    }
  }
  return anchors;
}

/**
 * Enumerate all legal cells [r, c] for placing arrows in switcheroo mode
 * (in-bounds, non-wall, non-target).
 */
export function getLegalArrowCells(level) {
  const cells = [];
  for (let r = 0; r < level.rows; r++) {
    for (let c = 0; c < level.cols; c++) {
      if (isValidArrowPlacement(level, r, c)) {
        cells.push([r, c]);
      }
    }
  }
  return cells;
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
      const tickEvs = br.eventLog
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
      const prefix = a.color === 'red' ? 'R' : a.color === 'blue' ? 'B' : '';
      const turnMark = a.turn === 'CCW' ? "'" : '';
      grid[a.r][a.c] = `${prefix}${sym}${turnMark}`;
    }
  }

  const edgeSet = buildEdgeWallSet(level);
  if (edgeSet.size === 0) {
    return grid.map((row, r) => `${r}: ${row.map((c) => c.padEnd(3)).join(' ')}`).join('\n');
  }

  const cornerChar = (r, c) => {
    const up = r > 0 && edgeSet.has(edgeWallKey(r - 1, c, 'V'));
    const dn = r < rows && edgeSet.has(edgeWallKey(r, c, 'V'));
    const lt = c > 0 && edgeSet.has(edgeWallKey(r, c - 1, 'H'));
    const rt = c < cols && edgeSet.has(edgeWallKey(r, c, 'H'));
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

  const lines = [];
  for (let r = 0; r <= rows; r++) {
    let hLine = '   ';
    for (let c = 0; c < cols; c++) {
      hLine += cornerChar(r, c);
      hLine += edgeSet.has(edgeWallKey(r, c, 'H')) ? '───' : '   ';
    }
    hLine += cornerChar(r, cols);
    lines.push(hLine.replace(/\s+$/, ''));

    if (r < rows) {
      let cLine = `${r}: `;
      for (let c = 0; c < cols; c++) {
        cLine += edgeSet.has(edgeWallKey(r, c, 'V')) ? '│' : ' ';
        const cellTxt = grid[r][c];
        cLine += cellTxt.length === 1 ? ` ${cellTxt} ` : cellTxt.length === 2 ? ` ${cellTxt}` : cellTxt.slice(0, 3);
      }
      cLine += edgeSet.has(edgeWallKey(r, cols, 'V')) ? '│' : ' ';
      lines.push(cLine.replace(/\s+$/, ''));
    }
  }
  return lines.join('\n');
}

/**
 * Core single-mode search (no ablations), with optional browser-safe budget guards.
 * Also computes nearMissCount, offBoardCount, loopCount, and naiveCoverCount on the main exhaustive pass.
 */
export function runSearch(
  level,
  {
    forbidOverlap = false,
    stopOnFirst = false,
    computeMetrics = false,
    maxStates = Infinity,
    maxMs = Infinity,
  } = {}
) {
  const mode = level.mode || 'standard';
  const numBlinks = level.blinks || 1;
  const targets = level.targets || [];
  const startTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  let totalPlacements = 0;
  let evaluatedStates = 0;
  let rawSolutions = 0;
  let fewerBlinkWins = 0;
  let nearMissCount = 0;
  let offBoardCount = 0;
  let loopCount = 0;
  let aborted = false;
  let abortReason = null;

  const trackNaiveCover = computeMetrics && isMonochromeOpaqueStandard(level);
  let naiveCoverCount = trackNaiveCover ? 0 : null;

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
    const pinnedPlacements = (level.scraps || []).map((s) => s.pinnedAt ?? null);
    const usedCellIdx = new Uint8Array(legalCells.length);
    const chosenIndices = new Int32Array(trayArrows.length);

    function dfsArrow(idx) {
      if (aborted || (stopOnFirst && rawSolutions > 0)) return;
      if (idx === trayArrows.length) {
        if (checkBudget()) return;
        totalPlacements++;
        evaluatedStates++;
        const placedArrows = trayArrows.map((ta, i) => {
          const [r, c] = legalCells[chosenIndices[i]];
          return {
            id: ta.id,
            r,
            c,
            dir: ta.dir,
            turn: ta.turn || 'CW',
            color: ta.color || 'black',
          };
        });
        const res = simulateBlink(level, placedArrows, pinnedPlacements, { recordFrames: false });
        if (res.status === 'OFF_BOARD') offBoardCount++;
        else if (res.status === 'LOOP') loopCount++;

        if (res.won) {
          rawSolutions++;
          if (res.ticks < minTicks) minTicks = res.ticks;
          if (res.ticks > maxTicks) maxTicks = res.ticks;

          const effKey = placedArrows
            .map((a) => `${a.dir}:${a.turn}:${a.color}@${a.r},${a.c}`)
            .sort()
            .join('|');
          if (!effectiveMap.has(effKey)) {
            effectiveMap.set(effKey, {
              effectiveKey: effKey,
              placedArrows,
              ticks: res.ticks,
              events: res.events,
              eventLog: res.eventLog,
              hasScrapOverlap: res.hasScrapOverlap,
            });
          }
        } else if (
          computeMetrics &&
          res.status === 'SETTLED' &&
          res.ticks > 0 &&
          targets.length > 0 &&
          res.filledTargets === targets.length - 1
        ) {
          nearMissCount++;
        }
        return;
      }

      // Symmetry breaking: if any earlier trayArrow has identical signature, start after its cell index
      const prevSame = prevSameArrowIdx[idx];
      const startCell = prevSame !== -1 ? chosenIndices[prevSame] + 1 : 0;
      for (let cIdx = startCell; cIdx < legalCells.length; cIdx++) {
        if (usedCellIdx[cIdx]) continue;
        usedCellIdx[cIdx] = 1;
        chosenIndices[idx] = cIdx;
        dfsArrow(idx + 1);
        usedCellIdx[cIdx] = 0;
        if (aborted || (stopOnFirst && rawSolutions > 0)) return;
      }
    }

    if (trayArrows.length <= legalCells.length) {
      dfsArrow(0);
    }
  } else {
    // mode === 'standard'
    const scraps = level.scraps || [];
    const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
    const sigs = scraps.map(scrapSignature);
    const prevSameScrapIdx = sigs.map((sig, i) => {
      for (let j = i - 1; j >= 0; j--) {
        if (sigs[j] === sig) return j;
      }
      return -1;
    });
    const cellMasksPerScrap = scraps.map((s, sIdx) =>
      anchorsPerScrap[sIdx].map(([ar, ac]) => {
        const cells = [];
        for (const [dr, dc] of s.shape) {
          cells.push((ar + dr) * level.cols + (ac + dc));
        }
        return cells;
      })
    );

    // Pre-enumerate all legal single-blink placements (respecting symmetry & optional forbidOverlap)
    const singleBlinkPlacements = [];
    const chosenIdx = new Int32Array(scraps.length);
    const occupied = forbidOverlap ? new Uint8Array(level.rows * level.cols) : null;
    const maxSingleEnum = Number.isFinite(maxStates) ? Math.max(maxStates * 2, 100000) : Infinity;

    function enumSingleBlink(idx) {
      if (aborted) return;
      if (idx === scraps.length) {
        if (singleBlinkPlacements.length >= maxSingleEnum) {
          aborted = true;
          abortReason = `placement space exceeds budget (${maxSingleEnum})`;
          return;
        }
        const anchors = scraps.map((_, i) => anchorsPerScrap[i][chosenIdx[i]]);
        singleBlinkPlacements.push(anchors);
        return;
      }
      const list = anchorsPerScrap[idx];
      const prevSame = prevSameScrapIdx[idx];
      const start = prevSame !== -1 ? chosenIdx[prevSame] : 0;
      for (let aIdx = start; aIdx < list.length; aIdx++) {
        if (forbidOverlap) {
          const cells = cellMasksPerScrap[idx][aIdx];
          let conflict = false;
          for (let k = 0; k < cells.length; k++) {
            if (occupied[cells[k]]) {
              conflict = true;
              break;
            }
          }
          if (conflict) continue;
          for (let k = 0; k < cells.length; k++) occupied[cells[k]] = 1;
          chosenIdx[idx] = aIdx;
          enumSingleBlink(idx + 1);
          for (let k = 0; k < cells.length; k++) occupied[cells[k]] = 0;
        } else {
          chosenIdx[idx] = aIdx;
          enumSingleBlink(idx + 1);
        }
        if (aborted) return;
      }
    }

    if (scraps.length === 0 || anchorsPerScrap.every((list) => list.length > 0)) {
      enumSingleBlink(0);
    }

    // Prepare off-target arrows list if computing naiveCoverCount
    const targetSet = new Set(targets.map(([r, c]) => r * level.cols + c));
    const offTargetArrows = trackNaiveCover
      ? (level.arrows || []).filter((a) => !targetSet.has(a.r * level.cols + a.c))
      : [];

    // Precompute effective optical hash for each single-blink placement (and naiveCoverCount)
    const singleBlinkEffHashes = new Array(singleBlinkPlacements.length);
    for (let pIdx = 0; pIdx < singleBlinkPlacements.length; pIdx++) {
      const anchors = singleBlinkPlacements[pIdx];
      const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
      singleBlinkEffHashes[pIdx] = hashOpticalGrid(grid);

      if (trackNaiveCover) {
        let allOffTargetCovered = true;
        for (let i = 0; i < offTargetArrows.length; i++) {
          const a = offTargetArrows[i];
          if (!isArrowHidden(grid[a.r][a.c], a.color || 'black')) {
            allOffTargetCovered = false;
            break;
          }
        }
        if (allOffTargetCovered) {
          let allTargetsUncovered = true;
          for (let t = 0; t < targets.length; t++) {
            const [tr, tc] = targets[t];
            if (grid[tr][tc].scrapCount > 0) {
              allTargetsUncovered = false;
              break;
            }
          }
          if (allTargetsUncovered) {
            naiveCoverCount++;
          }
        }
      }
    }

    if (!aborted && numBlinks === 1) {
      const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
      for (let pIdx = 0; pIdx < singleBlinkPlacements.length; pIdx++) {
        if (stopOnFirst && rawSolutions > 0) break;
        if (checkBudget()) break;
        const anchors = singleBlinkPlacements[pIdx];
        totalPlacements++;
        evaluatedStates++;
        const res = simulateBlink(level, baseArrows, anchors, { recordFrames: false });
        if (res.status === 'OFF_BOARD') offBoardCount++;
        else if (res.status === 'LOOP') loopCount++;

        if (res.won) {
          rawSolutions++;
          if (res.ticks < minTicks) minTicks = res.ticks;
          if (res.ticks > maxTicks) maxTicks = res.ticks;

          const effKey = singleBlinkEffHashes[pIdx];
          if (!effectiveMap.has(effKey)) {
            effectiveMap.set(effKey, {
              effectiveKey: effKey,
              blinkPlacements: [anchors],
              ticks: res.ticks,
              events: res.events,
              eventLog: res.eventLog,
              hasScrapOverlap: res.hasScrapOverlap,
            });
          }
        } else if (
          computeMetrics &&
          res.status === 'SETTLED' &&
          res.ticks > 0 &&
          targets.length > 0 &&
          res.filledTargets === targets.length - 1
        ) {
          nearMissCount++;
        }
      }
    } else if (!aborted) {
      // Multi-blink breadth-first stage search with intermediate arrow-state grouping & no-op pruning
      const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
      totalPlacements = Math.pow(singleBlinkPlacements.length, numBlinks);

      let frontier = new Map();
      frontier.set(hashArrowState(baseArrows), {
        arrows: baseArrows,
        prefixes: [
          {
            placements: [],
            effTuplePrefix: '',
            ticks: 0,
            events: [],
            eventLog: [],
            hasOverlap: false,
          },
        ],
      });

      for (let blinkIdx = 0; blinkIdx < numBlinks; blinkIdx++) {
        if (aborted) break;
        const isLastBlink = blinkIdx === numBlinks - 1;
        const nextFrontier = isLastBlink ? null : new Map();
        const remainingFactor = Math.pow(singleBlinkPlacements.length, numBlinks - 1 - blinkIdx);

        for (const stateGroup of frontier.values()) {
          if (aborted || (stopOnFirst && rawSolutions > 0)) break;

          for (let pIdx = 0; pIdx < singleBlinkPlacements.length; pIdx++) {
            if (aborted || (stopOnFirst && rawSolutions > 0)) break;
            if (checkBudget()) break;
            evaluatedStates++;

            const anchors = singleBlinkPlacements[pIdx];
            const effHash = singleBlinkEffHashes[pIdx];
            const res = simulateBlink(level, stateGroup.arrows, anchors, { recordFrames: false });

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

            if (!isLastBlink) {
              if (res.won) {
                fewerBlinkWins += stateGroup.prefixes.length;
              }
              const nextStateKey = hashArrowState(res.finalArrows);
              let bucket = nextFrontier.get(nextStateKey);
              if (!bucket) {
                bucket = { arrows: res.finalArrows, prefixes: [] };
                nextFrontier.set(nextStateKey, bucket);
              }

              for (const pref of stateGroup.prefixes) {
                const mergedEvents = new Set(pref.events);
                for (const ev of res.events) mergedEvents.add(ev);
                const nextTuple = pref.effTuplePrefix
                  ? `${pref.effTuplePrefix}/${effHash}@${nextStateKey}`
                  : `${effHash}@${nextStateKey}`;
                bucket.prefixes.push({
                  placements: [...pref.placements, anchors],
                  effTuplePrefix: nextTuple,
                  ticks: pref.ticks + res.ticks,
                  events: Array.from(mergedEvents),
                  eventLog: [...pref.eventLog, ...res.eventLog.map((e) => ({ blink: blinkIdx + 1, ...e }))],
                  hasOverlap: pref.hasOverlap || res.hasScrapOverlap,
                });
              }
            } else if (res.won) {
              // Final blink won!
              for (const pref of stateGroup.prefixes) {
                rawSolutions++;
                const totalTicks = pref.ticks + res.ticks;
                if (totalTicks < minTicks) minTicks = totalTicks;
                if (totalTicks > maxTicks) maxTicks = totalTicks;

                const fullEffKey = `${pref.effTuplePrefix}/${effHash}`;
                if (!effectiveMap.has(fullEffKey)) {
                  const mergedEvents = new Set(pref.events);
                  for (const ev of res.events) mergedEvents.add(ev);
                  effectiveMap.set(fullEffKey, {
                    effectiveKey: fullEffKey,
                    blinkPlacements: [...pref.placements, anchors],
                    ticks: totalTicks,
                    events: Array.from(mergedEvents),
                    eventLog: [...pref.eventLog, ...res.eventLog.map((e) => ({ blink: blinkIdx + 1, ...e }))],
                    hasOverlap: pref.hasOverlap || res.hasScrapOverlap,
                  });
                }
              }
            } else if (
              computeMetrics &&
              targets.length > 0 &&
              res.filledTargets === targets.length - 1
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

  return {
    totalPlacements,
    evaluatedStates,
    rawSolutions,
    fewerBlinkWins,
    uniqueEffectiveSolutions: effectiveMap.size,
    effectiveSolutions: Array.from(effectiveMap.values()),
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
      maxStates,
      maxMs,
    });

  const baseKeys = base.effectiveSolutions.map((s) => s.effectiveKey).sort().join('||');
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
      maxStates,
      maxMs,
    });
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
    if (ev.event !== 'EDGE_WALL_BOUNCE' || !Array.isArray(ev.edge) || ev.edge.length !== 3) continue;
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
  const perimeterSealed = isPerimeterSealed(level);

  const base = runSearch(level, {
    forbidOverlap: false,
    stopOnFirst: false,
    computeMetrics: true,
    maxStates,
    maxMs,
  });

  // 1. Ablation: OVERLAP_REQUIRED (standard mode only, >= 2 scraps; forbids overlap in EVERY blink)
  let requiresOverlap = false;
  if (!base.aborted && mode === 'standard' && base.rawSolutions > 0 && (level.scraps || []).length >= 2) {
    const noOverlap = runSearch(level, {
      forbidOverlap: true,
      stopOnFirst: true,
      maxStates,
      maxMs,
    });
    if (!noOverlap.aborted) {
      requiresOverlap = noOverlap.rawSolutions === 0;
    }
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

  // 4. Enrich effective solutions with full tick traces & solver ablation events
  const enrichedSolutions = base.effectiveSolutions.map((sol) => {
    const simRes =
      mode === 'switcheroo'
        ? simulateLevel(level, { placedArrows: sol.placedArrows, recordFrames: true })
        : simulateLevel(level, { blinkPlacements: sol.blinkPlacements, recordFrames: true });
    const events = new Set(sol.events);
    if (requiresOverlap) events.add('OVERLAP_REQUIRED');
    if (requiresMultiBlink) events.add('MULTI_BLINK_REQUIRED');
    return {
      ...sol,
      events: Array.from(events),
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
    distinctEdgeWallsHit: edgeHitStats.distinctEdgeWallsHit,
    distinctInternalEdgeWallsHit: edgeHitStats.distinctInternalEdgeWallsHit,
    distinctPerimeterSidesHit: edgeHitStats.distinctPerimeterSidesHit,
    perimeterSidesHit: edgeHitStats.perimeterSidesHit,
    edgeWallErrors: edgeValidation.errors,
    redundantInternalEdgeWalls: internalEdgeAudit.redundantInternalEdgeWalls,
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

  if (audit.redundantInternalEdgeWalls && audit.redundantInternalEdgeWalls.length > 0) {
    warnings.push(
      `redundant internal edge walls: ${audit.redundantInternalEdgeWalls.map(([r, c, o]) => `[${r},${c},${o}]`).join(', ')}`
    );
    criticFlags.push('REDUNDANT_EDGE_WALL');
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
