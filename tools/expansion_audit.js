/**
 * Shared rigorous ablation & quality-gate verifier for BLINK— Expansion Prototype Pack.
 * Imports simulation and solver strictly from src/engine.js and src/solver_core.js.
 */

import {
  computeVisibilityGrid,
  edgeWallKey,
  isArrowHidden,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  simulateBlink,
  simulateLevel,
  singleGelColor,
} from '../src/engine.js';
import {
  auditInternalEdgeWalls,
  evaluateAudit,
  isMonochromeOpaqueStandard,
  runSearch,
  solveLevel,
} from '../src/solver_core.js';

/**
 * Deterministic fast PRNG (Mulberry32).
 */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

export function shuffle(rng, arr) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Count distinct genuine optical mechanics triggered in a simulated winning run.
 * Includes engine events OPAQUE_POCKET_WAKE, SHARED_GEL_STATUE, SINGLE_GEL_BRAKE_BLACK,
 * plus OPPOSITE_GEL_BRAKE (red arrow moves & freezes on blue-only gel, or blue on red-only).
 */
export function detectOpticalMechanics(level, solution) {
  const mode = level.mode || 'standard';
  const simRes =
    mode === 'switcheroo'
      ? simulateLevel(level, { placedArrows: solution.placedArrows, recordFrames: true })
      : simulateLevel(level, { blinkPlacements: solution.blinkPlacements, recordFrames: true });

  const mechs = new Set();
  for (const ev of simRes.events) {
    if (ev === 'OPAQUE_POCKET_WAKE' || ev === 'SHARED_GEL_STATUE' || ev === 'SINGLE_GEL_BRAKE_BLACK') {
      mechs.add(ev);
    }
  }

  // Check OPPOSITE_GEL_BRAKE: red moves onto blue-only & freezes, or blue moves onto red-only & freezes
  const numBlinks = level.blinks || 1;
  for (let b = 0; b < numBlinks; b++) {
    const br = simRes.blinkResults[b];
    if (!br || !br.frames) continue;
    const placements =
      mode === 'switcheroo'
        ? (level.scraps || []).map((s) => s.pinnedAt ?? null)
        : solution.blinkPlacements[b];
    const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || [], placements);

    for (const f of br.frames) {
      for (const act of f.actions) {
        if (act.action !== 'MOVE') continue;
        const [tr, tc] = act.to;
        const cell = grid[tr]?.[tc];
        if (!cell) continue;
        const sg = singleGelColor(cell);
        if ((act.color === 'red' && sg === 'blue') || (act.color === 'blue' && sg === 'red')) {
          mechs.add('OPPOSITE_GEL_BRAKE');
        }
      }
    }
  }

  return { mechs: Array.from(mechs), simRes };
}

/**
 * Count how many legal 1-blink monochrome placements wake the exact same set of arrows as the winner.
 */
export function countWakeExactWinSet(level, solution) {
  if (!isMonochromeOpaqueStandard(level)) return null;
  const scraps = level.scraps || [];
  const arrows = level.arrows || [];
  const winPlacements = solution.blinkPlacements[0];
  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, scraps, winPlacements);
  const winWakeMask = arrows.map((a) => (isArrowHidden(winGrid[a.r][a.c], a.color || 'black') ? '1' : '0')).join('');

  // Enumerate all single-blink placements via anchors
  const anchorsPerScrap = scraps.map((s) => {
    const list = [];
    for (let r = 0; r < level.rows; r++) {
      for (let c = 0; c < level.cols; c++) {
        if (s.shape.every(([dr, dc]) => r + dr >= 0 && r + dr < level.rows && c + dc >= 0 && c + dc < level.cols)) {
          list.push([r, c]);
        }
      }
    }
    return list;
  });

  const sigs = scraps.map((s) => `${s.kind}:${[...s.shape].sort((a, b) => a[0] - b[0] || a[1] - b[1]).join(';')}`);
  const prevSame = sigs.map((sig, i) => {
    for (let j = i - 1; j >= 0; j--) if (sigs[j] === sig) return j;
    return -1;
  });

  let count = 0;
  const chosen = new Int32Array(scraps.length);
  function dfs(idx) {
    if (idx === scraps.length) {
      const anchors = scraps.map((_, i) => anchorsPerScrap[i][chosen[i]]);
      const { grid } = computeVisibilityGrid(level.rows, level.cols, scraps, anchors);
      let match = true;
      for (let i = 0; i < arrows.length; i++) {
        const a = arrows[i];
        const bit = isArrowHidden(grid[a.r][a.c], a.color || 'black') ? '1' : '0';
        if (bit !== winWakeMask[i]) {
          match = false;
          break;
        }
      }
      if (match) count++;
      return;
    }
    const start = prevSame[idx] !== -1 ? chosen[prevSame[idx]] : 0;
    for (let aIdx = start; aIdx < anchorsPerScrap[idx].length; aIdx++) {
      chosen[idx] = aIdx;
      dfs(idx + 1);
    }
  }
  dfs(0);
  return count;
}

/**
 * For 2-blink standard levels, compute distinct settled non-trivial Blink-1 arrow states (`uniqB1`)
 * and check whether Blink 1 of the winning solution triggers at least one real mechanical event.
 */
export function auditDoubleBlink(level, solution) {
  if ((level.blinks || 1) < 2 || (level.mode || 'standard') !== 'standard') {
    return null;
  }
  const scraps = level.scraps || [];
  const anchorsPerScrap = scraps.map((s) => {
    const list = [];
    for (let r = 0; r < level.rows; r++) {
      for (let c = 0; c < level.cols; c++) {
        if (s.shape.every(([dr, dc]) => r + dr >= 0 && r + dr < level.rows && c + dc >= 0 && c + dc < level.cols)) {
          list.push([r, c]);
        }
      }
    }
    return list;
  });
  const sigs = scraps.map((s) => `${s.kind}:${[...s.shape].sort((a, b) => a[0] - b[0] || a[1] - b[1]).join(';')}`);
  const prevSame = sigs.map((sig, i) => {
    for (let j = i - 1; j >= 0; j--) if (sigs[j] === sig) return j;
    return -1;
  });
  const baseArrows = (level.arrows || []).map((a) => ({ ...a }));
  const b1States = new Set();
  const chosen = new Int32Array(scraps.length);

  function dfs(idx) {
    if (idx === scraps.length) {
      const anchors = scraps.map((_, i) => anchorsPerScrap[i][chosen[i]]);
      const res = simulateBlink(level, baseArrows, anchors, { recordFrames: false });
      if (res.status === 'SETTLED' && res.ticks > 0) {
        b1States.add(res.finalArrows.map((a) => `${a.r},${a.c},${a.dir}`).join('|'));
      }
      return;
    }
    const start = prevSame[idx] !== -1 ? chosen[prevSame[idx]] : 0;
    for (let aIdx = start; aIdx < anchorsPerScrap[idx].length; aIdx++) {
      chosen[idx] = aIdx;
      dfs(idx + 1);
    }
  }
  dfs(0);

  const b1Sim = simulateBlink(level, baseArrows, solution.blinkPlacements[0], { recordFrames: false });
  return {
    uniqB1: b1States.size,
    b1Ticks: b1Sim.ticks,
    b1Events: b1Sim.events,
    b1HasRealEvent: b1Sim.events.length > 0,
  };
}

/**
 * Ablate CCW barbs: flipping all CCW -> CW AND flipping each individual CCW -> CW must yield 0 wins.
 */
export function ablateCCW(level) {
  const mode = level.mode || 'standard';
  const arrKey = mode === 'switcheroo' ? 'trayArrows' : 'arrows';
  const arrs = level[arrKey] || [];
  const ccwIndices = [];
  arrs.forEach((a, idx) => {
    if (a.turn === 'CCW') ccwIndices.push(idx);
  });
  if (ccwIndices.length === 0) return { hasCCW: false, allCWWins: null, allEssential: true };

  const allCWLevel = {
    ...level,
    [arrKey]: arrs.map((a) => ({ ...a, turn: 'CW' })),
  };
  const allCWRes = runSearch(allCWLevel, { stopOnFirst: true });

  let allEssential = allCWRes.rawSolutions === 0;
  const cosmeticIds = [];
  for (const idx of ccwIndices) {
    const sub = {
      ...level,
      [arrKey]: arrs.map((a, i) => (i === idx ? { ...a, turn: 'CW' } : { ...a })),
    };
    const res = runSearch(sub, { stopOnFirst: true });
    if (res.rawSolutions > 0) {
      allEssential = false;
      cosmeticIds.push(arrs[idx].id);
    }
  }

  return {
    hasCCW: true,
    allCWWins: allCWRes.rawSolutions,
    allEssential,
    cosmeticIds,
  };
}

/**
 * Ablate Keyhole (P3): replacing P3 with solid 3x3 S3 must yield 0 wins.
 */
export function ablateKeyhole(level) {
  const scraps = level.scraps || [];
  const isP3 = (s) =>
    s.shape.length === 8 &&
    s.shape.every(([r, c]) => r >= 0 && r <= 2 && c >= 0 && c <= 2) &&
    !s.shape.some(([r, c]) => r === 1 && c === 1);
  const hasP3 = scraps.some(isP3);
  if (!hasP3) return { hasP3: false, solidWins: null, essential: true };

  const solid3x3 = [
    [0, 0], [0, 1], [0, 2],
    [1, 0], [1, 1], [1, 2],
    [2, 0], [2, 1], [2, 2],
  ];
  const sub = {
    ...level,
    scraps: scraps.map((s) => (isP3(s) ? { ...s, shape: solid3x3 } : s)),
  };
  const res = runSearch(sub, { stopOnFirst: true });
  return { hasP3: true, solidWins: res.rawSolutions, essential: res.rawSolutions === 0 };
}

/**
 * Ablate cell walls: removing any cell wall must break the solution or change raw/effective solution set.
 */
export function ablateCellWalls(level, baseAudit) {
  const walls = level.walls || [];
  if (walls.length === 0) return { redundantCellWalls: [] };
  const baseKey = baseAudit.effectiveSolutions.map((s) => s.effectiveKey).sort().join('||');
  const redundant = [];
  for (let i = 0; i < walls.length; i++) {
    const sub = { ...level, walls: walls.filter((_, idx) => idx !== i) };
    const subRes = runSearch(sub);
    const subKey = subRes.effectiveSolutions.map((s) => s.effectiveKey).sort().join('||');
    if (
      subRes.rawSolutions === baseAudit.rawSolutions &&
      subRes.uniqueEffectiveSolutions === baseAudit.uniqueEffectiveSolutions &&
      subKey === baseKey
    ) {
      redundant.push(walls[i]);
    }
  }
  return { redundantCellWalls: redundant };
}

/**
 * Ablate optics: replacing all Red/Blue gels with opaque scraps must yield 0 wins,
 * and swapping Red <-> Blue on arrows (if colored arrows exist) checks color-swap asymmetry.
 */
export function ablateOptics(level) {
  const scraps = level.scraps || [];
  const hasGels = scraps.some((s) => s.kind === 'red' || s.kind === 'blue');
  if (!hasGels) return { hasGels: false, opaqueWins: null, colorSwapWins: null };

  const allOpaque = {
    ...level,
    scraps: scraps.map((s) => ({ ...s, kind: 'opaque' })),
  };
  const opaqueRes = runSearch(allOpaque, { stopOnFirst: true });

  const mode = level.mode || 'standard';
  const arrKey = mode === 'switcheroo' ? 'trayArrows' : 'arrows';
  const arrs = level[arrKey] || [];
  const hasColoredArrows = arrs.some((a) => a.color === 'red' || a.color === 'blue');
  let colorSwapWins = null;
  if (hasColoredArrows) {
    const swapped = {
      ...level,
      [arrKey]: arrs.map((a) => ({
        ...a,
        color: a.color === 'red' ? 'blue' : a.color === 'blue' ? 'red' : a.color,
      })),
    };
    colorSwapWins = runSearch(swapped, { stopOnFirst: true }).rawSolutions;
  }

  return {
    hasGels: true,
    opaqueWins: opaqueRes.rawSolutions,
    colorSwapWins,
  };
}

/**
 * Verify every arrow participates meaningfully (moves, turns, or is hit in an event).
 */
export function checkAllArrowsActive(level, simRes) {
  const mode = level.mode || 'standard';
  const ids =
    mode === 'switcheroo'
      ? (level.trayArrows || []).map((a) => a.id)
      : (level.arrows || []).map((a) => a.id);
  const active = new Set();
  for (const br of simRes.blinkResults || []) {
    for (const f of br.frames || []) {
      for (const act of f.actions) {
        if (act.action === 'MOVE' || act.action === 'TURN') active.add(act.id);
      }
    }
    for (const ev of br.eventLog || []) {
      for (const id of ev.arrows || []) active.add(id);
    }
  }
  const inactive = ids.filter((id) => !active.has(id));
  return { allActive: inactive.length === 0, inactive };
}

/**
 * Programmatically verify exact geometric symmetry of a level skeleton:
 * Checks LR mirror, TB mirror, ROT180, and ROT90 (4-way on square grids).
 * Verifies walls, edgeWalls, targets, arrow start coordinates + transformed headings,
 * and scrap shape symmetry (ignoring chirality CW/CCW and color red/blue, which break symmetry).
 */
export function verifyGeometricSymmetry(level) {
  const { rows, cols } = level;
  const mode = level.mode || 'standard';

  const transforms = [
    {
      name: 'LR',
      cell: (r, c) => [r, cols - 1 - c],
      edge: (r, c, o) => (o === 'H' ? [r, cols - 1 - c, 'H'] : [r, cols - c, 'V']),
      dir: { U: 'U', D: 'D', L: 'R', R: 'L' },
    },
    {
      name: 'TB',
      cell: (r, c) => [rows - 1 - r, c],
      edge: (r, c, o) => (o === 'H' ? [rows - r, c, 'H'] : [rows - 1 - r, c, 'V']),
      dir: { U: 'D', D: 'U', L: 'L', R: 'R' },
    },
    {
      name: 'ROT180',
      cell: (r, c) => [rows - 1 - r, cols - 1 - c],
      edge: (r, c, o) => (o === 'H' ? [rows - r, cols - 1 - c, 'H'] : [rows - 1 - r, cols - c, 'V']),
      dir: { U: 'D', D: 'U', L: 'R', R: 'L' },
    },
  ];

  if (rows === cols) {
    transforms.push({
      name: 'ROT90',
      cell: (r, c) => [c, rows - 1 - r],
      edge: (r, c, o) => (o === 'H' ? [c, rows - r, 'V'] : [c, rows - 1 - r, 'H']),
      dir: { U: 'R', R: 'D', D: 'L', L: 'U' },
    });
  }

  const normShapeKey = (cells) => {
    let minR = Infinity;
    let minC = Infinity;
    for (const [r, c] of cells) {
      if (r < minR) minR = r;
      if (c < minC) minC = c;
    }
    return cells
      .map(([r, c]) => [r - minR, c - minC])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1])
      .map(([r, c]) => `${r},${c}`)
      .join(';');
  };

  const setEq = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

  const matched = [];
  for (const T of transforms) {
    // 1. Walls
    const wA = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
    const wB = new Set((level.walls || []).map(([r, c]) => T.cell(r, c).join(',')));
    if (!setEq(wA, wB)) continue;

    // 2. Edge walls
    const eA = new Set((level.edgeWalls || []).map(([r, c, o]) => edgeWallKey(r, c, o)));
    const eB = new Set((level.edgeWalls || []).map(([r, c, o]) => edgeWallKey(...T.edge(r, c, o))));
    if (!setEq(eA, eB)) continue;

    // 3. Targets
    const tA = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
    const tB = new Set((level.targets || []).map(([r, c]) => T.cell(r, c).join(',')));
    if (!setEq(tA, tB)) continue;

    // 4. Arrows (coords + headings) or Tray arrows (headings multiset)
    if (mode === 'standard') {
      const aA = new Set((level.arrows || []).map((a) => `${a.r},${a.c},${a.dir}`));
      const aB = new Set((level.arrows || []).map((a) => `${T.cell(a.r, a.c).join(',')},${T.dir[a.dir]}`));
      if (!setEq(aA, aB)) continue;

      // Scraps multiset invariant under shape transform (ignoring kind for color-swap symmetry)
      const sA = (level.scraps || []).map((s) => normShapeKey(s.shape)).sort().join('|');
      const sB = (level.scraps || [])
        .map((s) => normShapeKey(s.shape.map(([r, c]) => T.cell(r, c))))
        .sort()
        .join('|');
      if (sA !== sB) continue;
    } else {
      // Switcheroo: pinned scrap union cells invariant & trayArrow headings multiset invariant
      const pA = new Set();
      const pB = new Set();
      for (const s of level.scraps || []) {
        if (!s.pinnedAt) continue;
        const [pr, pc] = s.pinnedAt;
        for (const [dr, dc] of s.shape) {
          pA.add(`${pr + dr},${pc + dc}`);
          pB.add(T.cell(pr + dr, pc + dc).join(','));
        }
      }
      if (!setEq(pA, pB)) continue;

      const taA = (level.trayArrows || []).map((a) => a.dir).sort().join(',');
      const taB = (level.trayArrows || []).map((a) => T.dir[a.dir]).sort().join(',');
      if (taA !== taB) continue;
    }

    matched.push(T.name);
  }

  return { symmetric: matched.length > 0, symmetries: matched };
}

/**
 * Full verification suite returning all metrics and ablations for a candidate level.
 */
export function fullVerifyCandidate(level) {
  const audit = solveLevel(level);
  const evaluation = evaluateAudit(level, audit);
  if (audit.rawSolutions !== 1 || audit.uniqueEffectiveSolutions !== 1 || evaluation.status !== 'PASS') {
    return { pass: false, audit, evaluation };
  }
  const sol = audit.effectiveSolutions[0];
  const { mechs: opticalMechs, simRes } = detectOpticalMechanics(level, sol);
  const ccw = ablateCCW(level);
  const keyhole = ablateKeyhole(level);
  const cellWalls = ablateCellWalls(level, audit);
  const optics = ablateOptics(level);
  const wakeExact = countWakeExactWinSet(level, sol);
  const doubleBlink = auditDoubleBlink(level, sol);
  const arrowAct = checkAllArrowsActive(level, simRes);
  const symmetry = verifyGeometricSymmetry(level);

  // Check if edge bounces hit H and/or V internal/perimeter edges
  const hitOrientations = new Set();
  for (const ev of sol.eventLog || []) {
    if (ev.event === 'EDGE_WALL_BOUNCE' && ev.edge) {
      const [er, ec, o] = ev.edge;
      const isPerim = isPerimeterEdgeWall(level.rows, level.cols, er, ec, o);
      hitOrientations.add(`${isPerim ? 'P' : 'I'}_${o}`);
    }
  }

  return {
    pass: true,
    audit,
    evaluation,
    solution: sol,
    simRes,
    opticalMechs,
    ccw,
    keyhole,
    cellWalls,
    optics,
    wakeExact,
    doubleBlink,
    arrowAct,
    symmetry,
    hitOrientations: Array.from(hitOrientations),
    isSealed: isPerimeterSealed(level),
  };
}
