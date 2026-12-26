/**
 * BLINK— Exhaustive Headless Solver & Ablation Auditor
 * Imports src/engine.js as the single source of truth.
 */

import {
  computeVisibilityGrid,
  hashOpticalGrid,
  isValidArrowPlacement,
  isValidScrapPlacement,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';

/**
 * Canonical signature for a scrap (used for symmetry breaking among identical scraps).
 */
function scrapSignature(scrap) {
  const sorted = [...scrap.shape].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return `${scrap.kind}:${sorted.map(([r, c]) => `${r},${c}`).join(';')}`;
}

/**
 * Canonical signature for a tray arrow (used for symmetry breaking in switcheroo mode).
 */
function arrowSignature(arrow) {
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
function getLegalScrapAnchors(level, scrap) {
  const anchors = [];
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
function getLegalArrowCells(level) {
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
 * Format a single placement concisely for reports.
 */
export function formatPlacement(level, solution) {
  if (level.mode === 'switcheroo') {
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
 * Core single-mode search (no ablations).
 * For blinks > 1:
 * - Prunes OFF_BOARD, LOOP, and no-op (ticks === 0) intermediate blinks.
 * - Groups intermediate blinks by unique arrow state (r, c, dir) before searching the next blink.
 * - Counts uniqueEffectiveSolutions by distinct (effMask1, intermediateArrowState, effMask2, ...) tuples.
 * - Tracks whether any placement wins in fewer than `numBlinks` blinks (`fewerBlinkWins`).
 */
function runSearch(level, { forbidOverlap = false, stopOnFirst = false } = {}) {
  const mode = level.mode || 'standard';
  const numBlinks = level.blinks || 1;

  let totalPlacements = 0;
  let rawSolutions = 0;
  let fewerBlinkWins = 0;
  const effectiveMap = new Map(); // effectiveKey -> representative solution record
  let minTicks = Infinity;
  let maxTicks = 0;

  if (mode === 'switcheroo') {
    const trayArrows = level.trayArrows || [];
    const legalCells = getLegalArrowCells(level);
    const sigs = trayArrows.map(arrowSignature);
    const pinnedPlacements = (level.scraps || []).map((s) => s.pinnedAt ?? null);
    const usedCellIdx = new Uint8Array(legalCells.length);
    const chosenIndices = new Int32Array(trayArrows.length);

    function dfsArrow(idx) {
      if (stopOnFirst && rawSolutions > 0) return;
      if (idx === trayArrows.length) {
        totalPlacements++;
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
        }
        return;
      }

      // Symmetry breaking: if previous trayArrow has identical signature, start after its cell index
      const startCell = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosenIndices[idx - 1] + 1 : 0;
      for (let cIdx = startCell; cIdx < legalCells.length; cIdx++) {
        if (usedCellIdx[cIdx]) continue;
        usedCellIdx[cIdx] = 1;
        chosenIndices[idx] = cIdx;
        dfsArrow(idx + 1);
        usedCellIdx[cIdx] = 0;
        if (stopOnFirst && rawSolutions > 0) return;
      }
    }

    dfsArrow(0);
  } else {
    // mode === 'standard'
    const scraps = level.scraps || [];
    const anchorsPerScrap = scraps.map((s) => getLegalScrapAnchors(level, s));
    const sigs = scraps.map(scrapSignature);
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

    function enumSingleBlink(idx) {
      if (idx === scraps.length) {
        const anchors = scraps.map((_, i) => anchorsPerScrap[i][chosenIdx[i]]);
        singleBlinkPlacements.push(anchors);
        return;
      }
      const list = anchorsPerScrap[idx];
      const start = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosenIdx[idx - 1] : 0;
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
      }
    }

    enumSingleBlink(0);

    // Precompute effective optical hash for each single-blink placement
    const singleBlinkEffHashes = singleBlinkPlacements.map((anchors) => {
      const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
      return hashOpticalGrid(grid);
    });

    if (numBlinks === 1) {
      const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
      for (let pIdx = 0; pIdx < singleBlinkPlacements.length; pIdx++) {
        if (stopOnFirst && rawSolutions > 0) break;
        const anchors = singleBlinkPlacements[pIdx];
        totalPlacements++;
        const res = simulateBlink(level, baseArrows, anchors, { recordFrames: false });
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
        }
      }
    } else {
      // Multi-blink breadth-first stage search with intermediate arrow-state grouping & no-op pruning
      const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
      totalPlacements = Math.pow(singleBlinkPlacements.length, numBlinks);

      // Map: arrowStateKey -> { arrows, prefixes: Array<{ placements, effTuplePrefix, ticks, events, eventLog, hasOverlap }> }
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
        const isLastBlink = blinkIdx === numBlinks - 1;
        const nextFrontier = isLastBlink ? null : new Map();

        for (const stateGroup of frontier.values()) {
          if (stopOnFirst && rawSolutions > 0) break;

          for (let pIdx = 0; pIdx < singleBlinkPlacements.length; pIdx++) {
            if (stopOnFirst && rawSolutions > 0) break;
            const anchors = singleBlinkPlacements[pIdx];
            const effHash = singleBlinkEffHashes[pIdx];
            const res = simulateBlink(level, stateGroup.arrows, anchors, { recordFrames: false });

            // Discard OFF_BOARD, LOOP, and no-op (ticks === 0) runs
            if (res.status !== 'SETTLED' || res.ticks === 0) continue;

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
                    hasScrapOverlap: pref.hasOverlap || res.hasScrapOverlap,
                  });
                }
              }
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
    rawSolutions,
    fewerBlinkWins,
    uniqueEffectiveSolutions: effectiveMap.size,
    effectiveSolutions: Array.from(effectiveMap.values()),
    minTicks: rawSolutions > 0 ? minTicks : 0,
    maxTicks: rawSolutions > 0 ? maxTicks : 0,
  };
}

/**
 * Full exhaustive solver + ablation audit for a single level.
 */
export function solveLevel(level) {
  const mode = level.mode || 'standard';
  const numBlinks = level.blinks || 1;
  const base = runSearch(level, { forbidOverlap: false, stopOnFirst: false });

  // 1. Ablation: OVERLAP_REQUIRED (standard mode only, >= 2 scraps; forbids overlap in EVERY blink)
  let requiresOverlap = false;
  if (mode === 'standard' && base.rawSolutions > 0 && (level.scraps || []).length >= 2) {
    const noOverlap = runSearch(level, { forbidOverlap: true, stopOnFirst: true });
    requiresOverlap = noOverlap.rawSolutions === 0;
  }

  // 2. Ablation: MULTI_BLINK_REQUIRED (blinks > 1, wins >= 1, and 0 wins in fewer blinks)
  let requiresMultiBlink = false;
  let bypassesMultiBlink = false;
  if (numBlinks > 1 && base.rawSolutions > 0) {
    if (base.fewerBlinkWins === 0) {
      requiresMultiBlink = true;
    } else {
      bypassesMultiBlink = true;
    }
  }

  // 3. Ablation: redundantPieces (removing any single scrap/trayArrow still allows a win)
  const redundantPieces = [];
  if (base.rawSolutions > 0) {
    if (mode === 'standard') {
      const scraps = level.scraps || [];
      for (let i = 0; i < scraps.length; i++) {
        const subLevel = {
          ...level,
          scraps: scraps.filter((_, idx) => idx !== i),
        };
        const subRes = runSearch(subLevel, { forbidOverlap: false, stopOnFirst: true });
        if (subRes.rawSolutions > 0) {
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
        const subRes = runSearch(subLevel, { forbidOverlap: false, stopOnFirst: true });
        if (subRes.rawSolutions > 0) {
          redundantPieces.push(trayArrows[i].id);
        }
      }
    }
  }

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

  return {
    id: level.id,
    title: level.title,
    chapter: level.chapter,
    role: level.role,
    mode,
    blinks: numBlinks,
    totalPlacements: base.totalPlacements,
    rawSolutions: base.rawSolutions,
    fewerBlinkWins: base.fewerBlinkWins,
    uniqueEffectiveSolutions: base.uniqueEffectiveSolutions,
    solutionRatio,
    minTicks: base.minTicks,
    maxTicks: base.maxTicks,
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
