#!/usr/bin/env node
/**
 * Round 3 Constructive Rebuild Miners:
 *  1) Slot 6.2 `ch6-02-diopter`: Open 0-2 wall 5x5 / 5x6 Switcheroo Optics x CCW (4 arrows, 3+1 or 2+2,
 *     ZERO wall-box spinning: maxConsec <= 1 preferred, hard cap <= 2, < 900ms, pure frozen statue + optical brake + clash)
 *  2) Part A `ch3-09-pivot`: 2-scrap (<=4c each) Standard 6x6 Exam with CLASH_PARALLEL + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED,
 *     naive >= 12, wake >= 6, minScrapFreedom >= 3, nm >= 20, depth >= 5, 5-8 ticks, strictCCW, 0 decorative walls.
 */

import fs from 'node:fs';
import {
  computeVisibilityGrid,
  DIR_VECTORS,
  isArrowHidden,
  simulateBlink,
  simulateLevel,
  singleGelColor,
  TURN_CCW,
  TURN_CW,
} from '../src/engine.js';
import { getLegalArrowCells, getLegalScrapAnchors } from '../src/solver_core.js';
import { evaluateGoldCandidate, mulberry32, SHAPES } from './gold_metrics.js';

const DIRS = ['U', 'R', 'D', 'L'];
const OPP = { U: 'D', D: 'U', L: 'R', R: 'L' };

function maxConsecTurns(sim) {
  let maxC = 0;
  for (const br of sim.blinkResults || [sim]) {
    const cur = new Map();
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action === 'TURN') {
          const v = (cur.get(act.id) || 0) + 1;
          cur.set(act.id, v);
          if (v > maxC) maxC = v;
        } else {
          cur.set(act.id, 0);
        }
      }
    }
  }
  return maxC;
}

function findPureFrozenStatueHits(sim) {
  const hits = [];
  for (const br of sim.blinkResults || [sim]) {
    const moved = new Set();
    for (const f of br.frames || []) {
      for (const act of f.actions || []) {
        if (act.action === 'MOVE' || act.action === 'TURN') moved.add(act.id);
      }
    }
    for (const ev of br.eventLog || []) {
      if (ev.event === 'STATUE_BOUNCE' && !moved.has(ev.arrows[1])) hits.push(ev.arrows[1]);
    }
  }
  return hits;
}

function fastSwitcherooUnique(level, maxChecks = 65000) {
  const trayArrows = level.trayArrows;
  const legalCells = getLegalArrowCells(level);
  const sigs = trayArrows.map((a) => `${a.dir}:${a.turn}:${a.color}`);
  const pinned = level.scraps.map((s) => s.pinnedAt);
  const used = new Uint8Array(legalCells.length);
  const chosen = new Int32Array(trayArrows.length);
  let wins = 0;
  let checked = 0;
  let aborted = false;

  function dfs(idx) {
    if (wins >= 2 || aborted) return;
    if (idx === trayArrows.length) {
      if (++checked > maxChecks) {
        aborted = true;
        return;
      }
      const placed = trayArrows.map((ta, i) => {
        const [r, c] = legalCells[chosen[i]];
        return { id: ta.id, r, c, dir: ta.dir, turn: ta.turn, color: ta.color };
      });
      const res = simulateBlink(level, placed, pinned, { recordFrames: false });
      if (res.won) wins++;
      return;
    }
    const start = idx > 0 && sigs[idx] === sigs[idx - 1] ? chosen[idx - 1] + 1 : 0;
    for (let i = start; i < legalCells.length; i++) {
      if (used[i]) continue;
      used[i] = 1;
      chosen[idx] = i;
      dfs(idx + 1);
      used[i] = 0;
      if (wins >= 2 || aborted) return;
    }
  }
  dfs(0);
  return aborted ? -1 : wins;
}

function mineDiopterR3() {
  console.log('\n=== ROUND 3 CONSTRUCTIVE REBUILD: Slot 6.2 Diopter (Open 0-2 wall 5x5 / 5x6, maxConsec <= 1) ===');
  const rng = mulberry32(2026122911);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  const GEL_SHAPES = [
    ['2x3', SHAPES.R2x3],
    ['3x2', SHAPES.R3x2],
    ['3x3', SHAPES.S3],
    ['Plus', SHAPES.Plus],
    ['T4', SHAPES.T4],
    ['T4_D', SHAPES.T4_D],
    ['T4_R', SHAPES.T4_R],
    ['T4_L', SHAPES.T4_L],
    ['2x2', SHAPES.R2x2],
    ['P3', SHAPES.P3],
  ];

  // Constructive 5x5 (0-1w, 3t: 29,260 / 43,890) & 5x6 (0-2w, 3-4t: 42k-59.8k)
  const CONFIGS = [
    { rows: 5, cols: 5, minW: 0, maxW: 1, targetsN: 3, pattern: '3+1' },
    { rows: 5, cols: 5, minW: 0, maxW: 1, targetsN: 3, pattern: '2+2' },
    { rows: 5, cols: 6, minW: 0, maxW: 1, targetsN: 4, pattern: '3+1' },
    { rows: 5, cols: 6, minW: 1, maxW: 2, targetsN: 3, pattern: '3+1' },
  ];

  const found = [];
  const seenSigs = new Set();
  const tStart = performance.now();
  let simPassed = 0;
  let uniqChecked = 0;

  for (let trial = 0; trial < 250000 && found.length < 4; trial++) {
    if (performance.now() - tStart > 50000) break;
    const cfg = pick(CONFIGS);
    const { rows, cols, minW, maxW, targetsN, pattern } = cfg;

    const [rName, rShape] = pick(GEL_SHAPES);
    const [bName, bShape] = pick(GEL_SHAPES);
    const rScrapBase = { id: `Red${rName}`, kind: 'red', shape: rShape };
    const bScrapBase = { id: `Blue${bName}`, kind: 'blue', shape: bShape };
    const rAnchors = getLegalScrapAnchors({ rows, cols }, rScrapBase);
    const bAnchors = getLegalScrapAnchors({ rows, cols }, bScrapBase);
    if (!rAnchors.length || !bAnchors.length) continue;

    const rPin = pick(rAnchors);
    const bPin = pick(bAnchors);
    const scraps = [
      { ...rScrapBase, pinnedAt: rPin },
      { ...bScrapBase, pinnedAt: bPin },
    ];
    const { grid } = computeVisibilityGrid(rows, cols, scraps, [rPin, bPin]);

    const pocketCells = [], redCells = [], blueCells = [], litCells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = grid[r][c];
        if (cell.hasRed && cell.hasBlue) pocketCells.push([r, c]);
        else if (cell.hasRed) redCells.push([r, c]);
        else if (cell.hasBlue) blueCells.push([r, c]);
        else litCells.push([r, c]);
      }
    }
    if (pocketCells.length < 2 || redCells.length < 2 || blueCells.length < 2) continue;

    const wallsN = minW + Math.floor(rng() * (maxW - minW + 1));
    const walls = [];
    const wallSet = new Set();
    for (let w = 0; w < wallsN; w++) {
      const wr = Math.floor(rng() * rows);
      const wc = Math.floor(rng() * cols);
      const k = `${wr},${wc}`;
      if (!wallSet.has(k)) {
        wallSet.add(k);
        walls.push([wr, wc]);
      }
    }

    const N = rows * cols - walls.length - targetsN;
    const estSpace =
      pattern === '3+1'
        ? ((N * (N - 1) * (N - 2)) / 6) * (N - 3)
        : ((N * (N - 1)) / 2) * (((N - 2) * (N - 3)) / 2);
    if (estSpace > 65000) continue;

    // Pick constructive color/turn kit
    // Opposite headings for head-on clash, OR perpendicular for converge clash
    const d1 = pick(DIRS);
    const clashMode = rng() < 0.65 ? 'headon' : 'converge';
    const d2 = clashMode === 'headon' ? OPP[d1] : pick(DIRS.filter((d) => d !== d1 && d !== OPP[d1]));

    let trayArrows;
    if (pattern === '3+1') {
      const variant = Math.floor(rng() * 5);
      if (variant === 0) {
        // 3x Black CW + 1x Red/Blue CCW
        const col2 = rng() < 0.5 ? 'red' : 'blue';
        const p2 = col2 === 'red' ? 'R1' : 'B1';
        trayArrows = [
          { id: 'K1', dir: d1, turn: 'CW', color: 'black' },
          { id: 'K2', dir: d1, turn: 'CW', color: 'black' },
          { id: 'K3', dir: d1, turn: 'CW', color: 'black' },
          { id: p2, dir: d2, turn: 'CCW', color: col2 },
        ];
      } else if (variant === 1) {
        // 3x Black CCW + 1x Red/Blue CW
        const col2 = rng() < 0.5 ? 'red' : 'blue';
        const p2 = col2 === 'red' ? 'R1' : 'B1';
        trayArrows = [
          { id: 'K1', dir: d1, turn: 'CCW', color: 'black' },
          { id: 'K2', dir: d1, turn: 'CCW', color: 'black' },
          { id: 'K3', dir: d1, turn: 'CCW', color: 'black' },
          { id: p2, dir: d2, turn: 'CW', color: col2 },
        ];
      } else if (variant === 2) {
        // 3x Red CCW + 1x Black CW
        trayArrows = [
          { id: 'R1', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'R2', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'R3', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'K1', dir: d2, turn: 'CW', color: 'black' },
        ];
      } else if (variant === 3) {
        // 3x Blue CCW + 1x Black CW
        trayArrows = [
          { id: 'B1', dir: d1, turn: 'CCW', color: 'blue' },
          { id: 'B2', dir: d1, turn: 'CCW', color: 'blue' },
          { id: 'B3', dir: d1, turn: 'CCW', color: 'blue' },
          { id: 'K1', dir: d2, turn: 'CW', color: 'black' },
        ];
      } else {
        // 3x Red CCW + 1x Blue CW
        trayArrows = [
          { id: 'R1', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'R2', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'R3', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'B1', dir: d2, turn: 'CW', color: 'blue' },
        ];
      }
    } else {
      const variant = Math.floor(rng() * 3);
      if (variant === 0) {
        trayArrows = [
          { id: 'K1', dir: d1, turn: 'CW', color: 'black' },
          { id: 'K2', dir: d1, turn: 'CW', color: 'black' },
          { id: 'R1', dir: d2, turn: 'CCW', color: 'red' },
          { id: 'R2', dir: d2, turn: 'CCW', color: 'red' },
        ];
      } else if (variant === 1) {
        trayArrows = [
          { id: 'K1', dir: d1, turn: 'CCW', color: 'black' },
          { id: 'K2', dir: d1, turn: 'CCW', color: 'black' },
          { id: 'B1', dir: d2, turn: 'CW', color: 'blue' },
          { id: 'B2', dir: d2, turn: 'CW', color: 'blue' },
        ];
      } else {
        trayArrows = [
          { id: 'R1', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'R2', dir: d1, turn: 'CCW', color: 'red' },
          { id: 'B1', dir: d2, turn: 'CW', color: 'blue' },
          { id: 'B2', dir: d2, turn: 'CW', color: 'blue' },
        ];
      }
    }

    // Group waking/frozen cells per arrow
    const cellsForColor = (color, wantAwake) => {
      const out = [];
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (wallSet.has(`${r},${c}`)) continue;
          if (isArrowHidden(grid[r][c], color) === wantAwake) out.push([r, c]);
        }
      }
      return out;
    };

    const awakeLists = trayArrows.map((a) => cellsForColor(a.color, true));
    const frozenLists = trayArrows.map((a) => cellsForColor(a.color, false));
    if (awakeLists.some((l) => l.length === 0) || frozenLists.some((l) => l.length === 0)) continue;

    // Constructively seed arrow[0] (awake) + arrow[3] (awake, clashing with arrow[0] on T1 or T2!)
    // plus 1 pure frozen statue (arrow[2] frozen!) + arrow[1] (awake!)
    const [dr1, dc1] = DIR_VECTORS[d1];
    const [dr2, dc2] = DIR_VECTORS[d2];
    const awake3Set = new Set(awakeLists[3].map(([r, c]) => `${r},${c}`));
    const clashPairs = [];
    for (const [r0, c0] of awakeLists[0]) {
      if (clashMode === 'headon') {
        // Adjacent head-on (T1) or 2-apart (T2)
        for (const step of [1, 2]) {
          const r3 = r0 + dr1 * step, c3 = c0 + dc1 * step;
          if (awake3Set.has(`${r3},${c3}`)) clashPairs.push([[r0, c0], [r3, c3]]);
        }
      } else {
        // Converge on (r0+dr1, c0+dc1)
        const mr = r0 + dr1, mc = c0 + dc1;
        if (mr >= 0 && mr < rows && mc >= 0 && mc < cols && !wallSet.has(`${mr},${mc}`)) {
          const r3 = mr - dr2, c3 = mc - dc2;
          if (awake3Set.has(`${r3},${c3}`)) clashPairs.push([[r0, c0], [r3, c3]]);
        }
      }
    }
    if (!clashPairs.length) continue;

    for (let s = 0; s < 16; s++) {
      const [[r0, c0], [r3, c3]] = pick(clashPairs);
      // Place arrow 1 awake and arrow 2 FROZEN (pure statue!)
      const [r1, c1] = pick(awakeLists[1]);
      const [r2, c2] = pick(frozenLists[2]);
      const keys = new Set([`${r0},${c0}`, `${r1},${c1}`, `${r2},${c2}`, `${r3},${c3}`]);
      if (keys.size !== 4) continue;

      const placed = [
        { ...trayArrows[0], r: r0, c: c0 },
        { ...trayArrows[1], r: r1, c: c1 },
        { ...trayArrows[2], r: r2, c: c2 },
        { ...trayArrows[3], r: r3, c: c3 },
      ];

      const tmpLvl = { rows, cols, walls, targets: [], scraps };
      const sim = simulateBlink(tmpLvl, placed, [rPin, bPin], { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
      if (maxConsecTurns(sim) > 1) continue; // STRICT ZERO SPIN!

      const hasClash =
        sim.events.includes('CLASH_HEAD_ON') ||
        sim.events.includes('CLASH_PARALLEL') ||
        sim.events.includes('CLASH_CONVERGE');
      if (!hasClash) continue;

      const pureStatues = findPureFrozenStatueHits(sim);
      if (pureStatues.length === 0) continue;

      let oppBrake = false;
      for (const f of sim.frames) {
        for (const act of f.actions) {
          if (act.action !== 'MOVE') continue;
          const gel = singleGelColor(grid[act.to[0]][act.to[1]]);
          if ((act.color === 'red' && gel === 'blue') || (act.color === 'blue' && gel === 'red')) oppBrake = true;
        }
      }
      const hasOptBrake = sim.events.includes('SINGLE_GEL_BRAKE_BLACK') || oppBrake;
      if (!hasOptBrake) continue;

      let optCnt = 0;
      if (sim.events.includes('OPAQUE_POCKET_WAKE')) optCnt++;
      if (sim.events.includes('SHARED_GEL_STATUE')) optCnt++;
      if (sim.events.includes('SINGLE_GEL_BRAKE_BLACK')) optCnt++;
      if (oppBrake) optCnt++;
      if (optCnt < 2) continue;

      // Targets: moved arrows' final cells (must not overlap ANY starting cell)
      const validFinal = sim.finalArrows.filter((a) => !keys.has(`${a.r},${a.c}`));
      if (validFinal.length < targetsN) continue;
      const targets = validFinal.slice(0, targetsN).map((a) => [a.r, a.c]);
      const tgtSet = new Set(targets.map(([r, c]) => `${r},${c}`));
      if (placed.some((a) => tgtSet.has(`${a.r},${a.c}`))) continue;

      simPassed++;
      const reqEvents = sim.events.filter((e) =>
        [
          'OPAQUE_POCKET_WAKE',
          'SINGLE_GEL_BRAKE_BLACK',
          'SHARED_GEL_STATUE',
          'CLASH_HEAD_ON',
          'CLASH_PARALLEL',
          'CLASH_CONVERGE',
          'STATUE_BOUNCE',
          'EARLY_FREEZE_STATUE',
          'WALL_BOUNCE',
        ].includes(e)
      );

      const cand = {
        id: `ch6-diopter-r3${String.fromCharCode(97 + found.length)}`,
        chapter: 6,
        title: 'Diopter',
        role: 'exercise',
        mode: 'switcheroo',
        rows,
        cols,
        blinks: 1,
        walls,
        targets,
        scraps,
        trayArrows,
        intent: '',
        expectedTrap: '',
        requiredEvents: reqEvents,
      };

      uniqChecked++;
      const uniq = fastSwitcherooUnique(cand, 65000);
      if (uniq !== 1) continue;

      const g = evaluateGoldCandidate(cand);
      if (g.status !== 'PASS' || g.warnings.length > 0) continue;
      if (g.rawSolutions !== 1 || g.uniqueEffectiveSolutions !== 1) continue;
      if (g.redundantPieces.length > 0 || g.decorativeWalls.length > 0 || g.unusedPinnedScraps.length > 0) continue;
      if (g.silentChainBlocks.length > 0) continue;
      if (!g.ccwAblation?.strictCCW) continue;
      if (g.opticalRulesFired.length < 2) continue;
      if (g.keyholeAblation && !g.keyholeAblation.pass) continue;
      if (g.couplingDepth < 4 || g.nearMissCount < 50) continue;
      if (g.solveMs > 1200) continue;

      // Color-blind check on winning placement
      const mono = {
        ...cand,
        scraps: cand.scraps.map((sc) => ({ ...sc, kind: 'opaque' })),
        trayArrows: cand.trayArrows.map((a) => ({ ...a, color: 'black' })),
      };
      const sol = g.audit.effectiveSolutions[0];
      const simMono = simulateLevel(mono, { placedArrows: sol.placedArrows.map((a) => ({ ...a, color: 'black' })) });
      if (simMono.won) continue;

      const sig = `${rows}x${cols}:${rName}+${bName}:${pattern}:${reqEvents.sort().join(',')}`;
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);

      cand.intent = `Open ${rows}x${cols} ${walls.length}-wall Switcheroo Optics × CCW (${pattern} identical-arrow ambiguity, maxConsec=1): ${g.placementText} -> pure frozen statue ${pureStatues.join(',')} + ${g.opticalRulesFired.join(' + ')}.`;
      cand.expectedTrap = `${g.nearMissCount} near-miss placements trap misassigned identical arrows or miss the pure frozen statue / optical brake.`;
      cand._swarm = {
        slot: 'ch6-02-diopter',
        round: 3,
        builderPitch: `R3 open zero-spin rebuild: ${rows}x${cols}, ${walls.length}w, ${pattern}, maxConsec=1, |S|=${g.legalSpace} (${g.solveMs}ms), depth=${g.couplingDepth}, nm=${g.nearMissCount}, opt=${g.opticalRulesFired.join('+')}, pureStatue=${pureStatues.join(',')}.`,
        metrics: {
          rawSolutions: 1,
          uniqueEffectiveSolutions: 1,
          totalPlacements: g.legalSpace,
          solutionRatio: g.solutionRatio,
          nearMissCount: g.nearMissCount,
          couplingDepth: g.couplingDepth,
          ticks: g.ticks,
          eventsHit: g.eventsHit,
          opticalRulesFired: g.opticalRulesFired,
          strictCCW: true,
          pureFrozenStatues: pureStatues,
          maxConsecTurns: 1,
          solveMs: g.solveMs,
        },
        placementText: g.placementText,
        traceText: g.traceText,
        asciiBoard: g.asciiBoard,
      };

      console.log(
        `[DIOPTER R3 #${found.length + 1}] ${cand.id} ${rows}x${cols} w=${walls.length} ${pattern} ${rScrapBase.id}+${bScrapBase.id} | |S|=${g.legalSpace} (${g.solveMs}ms) ticks=${g.ticks} depth=${g.couplingDepth} nm=${g.nearMissCount} opt=${g.opticalRulesFired.join('+')} pureStatue=${pureStatues.join(',')}`
      );
      console.log(`   place: ${g.placementText}`);
      console.log(`   trace: ${g.traceText}`);
      found.push(cand);
      break;
    }
  }
  console.log(`Diopter R3: simPassed=${simPassed} uniqChecked=${uniqChecked} found=${found.length} in ${((performance.now() - tStart) / 1000).toFixed(1)}s`);
  return found;
}

function minePivot2ScrapR3() {
  console.log('\n=== ROUND 3 CONSTRUCTIVE UPGRADE: ch3-09-pivot (2 compact scraps <=4c, 6x6, CLASH_PARALLEL + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED) ===');
  const rng = mulberry32(2026122922);
  const pick = (arr) => arr[Math.floor(rng() * arr.length)];

  const SCRAP_PAIRS = [
    [
      { id: 'S2', kind: 'opaque', shape: SHAPES.S2 },
      { id: 'T4', kind: 'opaque', shape: SHAPES.T4 },
    ],
    [
      { id: 'S2', kind: 'opaque', shape: SHAPES.S2 },
      { id: 'T4_R', kind: 'opaque', shape: SHAPES.T4_R },
    ],
    [
      { id: 'S2', kind: 'opaque', shape: SHAPES.S2 },
      { id: 'L3_BR', kind: 'opaque', shape: SHAPES.L3_BR },
    ],
    [
      { id: 'S2', kind: 'opaque', shape: SHAPES.S2 },
      { id: 'L4_1', kind: 'opaque', shape: SHAPES.L4_1 },
    ],
    [
      { id: 'T4', kind: 'opaque', shape: SHAPES.T4 },
      { id: 'L3_TL', kind: 'opaque', shape: SHAPES.L3_TL },
    ],
    [
      { id: 'S2A', kind: 'opaque', shape: SHAPES.S2 },
      { id: 'S2B', kind: 'opaque', shape: SHAPES.S2 },
    ],
    [
      { id: 'T4A', kind: 'opaque', shape: SHAPES.T4 },
      { id: 'T4B', kind: 'opaque', shape: SHAPES.T4 },
    ],
  ];

  const rows = 6, cols = 6;
  const precomp = SCRAP_PAIRS.map((scraps) => {
    const a0 = getLegalScrapAnchors({ rows, cols }, scraps[0]);
    const a1 = getLegalScrapAnchors({ rows, cols }, scraps[1]);
    const same = JSON.stringify(scraps[0].shape) === JSON.stringify(scraps[1].shape);
    const placements = [];
    for (let i = 0; i < a0.length; i++) {
      for (let j = same ? i : 0; j < a1.length; j++) {
        const anchors = [a0[i], a1[j]];
        const { grid, hasScrapOverlap } = computeVisibilityGrid(rows, cols, scraps, anchors);
        placements.push({ anchors, hasScrapOverlap, grid });
      }
    }
    return { scraps, placements };
  });

  const found = [];
  const tStart = performance.now();
  let simPassed = 0;

  for (let trial = 0; trial < 180000 && found.length < 3; trial++) {
    if (performance.now() - tStart > 35000) break;
    const { scraps, placements } = pick(precomp);
    const winP = pick(placements);
    if (!winP.hasScrapOverlap) continue;
    const winGrid = winP.grid;

    // Collect adjacent dark pairs for CLASH_PARALLEL
    const adjPairs = [];
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        if (!winGrid[r][c].hasOpaque) continue;
        if (c + 1 < 6 && winGrid[r][c + 1].hasOpaque) adjPairs.push([[r, c, 'R'], [r, c + 1, 'L']]);
        if (r + 1 < 6 && winGrid[r + 1][c].hasOpaque) adjPairs.push([[r, c, 'D'], [r + 1, c, 'U']]);
      }
    }
    if (!adjPairs.length) continue;

    const [[r1, c1, d1], [r2, c2, d2]] = pick(adjPairs);
    const ccwFirst = rng() < 0.5;
    const tA = ccwFirst ? 'CCW' : 'CW';
    const tB = ccwFirst ? 'CW' : 'CCW';
    const postDir = (tA === 'CCW' ? TURN_CCW : TURN_CW)[d1]; // Both A and B turn into postDir!
    const [pdr, pdc] = DIR_VECTORS[postDir];

    // Constructive placement of bumper (wall or lit statue) along A's or B's post-clash ray so one turns 90 deg into the other's frozen cell!
    // Check where A and B would freeze along postDir if unimpeded
    const ray = (sr, sc) => {
      const cells = [];
      let cr = sr + pdr, cc = sc + pdc;
      while (cr >= 0 && cr < 6 && cc >= 0 && cc < 6) {
        cells.push([cr, cc, winGrid[cr][cc].hasOpaque]);
        if (!winGrid[cr][cc].hasOpaque) break;
        cr += pdr;
        cc += pdc;
      }
      return cells;
    };
    const rayA = ray(r1, c1);
    const rayB = ray(r2, c2);
    if (rayA.length === 0 || rayB.length === 0) continue;

    const used = new Set([`${r1},${c1}`, `${r2},${c2}`]);
    const arrows = [
      { id: 'A', r: r1, c: c1, dir: d1, turn: tA, color: 'black' },
      { id: 'B', r: r2, c: c2, dir: d2, turn: tB, color: 'black' },
    ];
    const walls = [];

    // Try putting a lit statue OR wall just past a dark cell on one ray so that arrow turns toward the other ray!
    const chosenRay = rng() < 0.5 ? rayA : rayB;
    const bumpIdx = Math.floor(rng() * chosenRay.length);
    const [br, bc, bDark] = chosenRay[bumpIdx];
    if (!used.has(`${br},${bc}`)) {
      if (!bDark && rng() < 0.65) {
        arrows.push({ id: 'C', r: br, c: bc, dir: pick(DIRS), turn: 'CW', color: 'black' });
      } else {
        walls.push([br, bc]);
      }
      used.add(`${br},${bc}`);
    }

    // Optionally add 1 more lit bystander or wall
    if (arrows.length < 3 || rng() < 0.5) {
      const lr = Math.floor(rng() * 6), lc = Math.floor(rng() * 6);
      if (!used.has(`${lr},${lc}`) && !winGrid[lr][lc].hasOpaque) {
        arrows.push({ id: String.fromCharCode(65 + arrows.length), r: lr, c: lc, dir: pick(DIRS), turn: 'CW', color: 'black' });
        used.add(`${lr},${lc}`);
      }
    }
    if (walls.length < 2 && rng() < 0.5) {
      const wr = Math.floor(rng() * 6), wc = Math.floor(rng() * 6);
      if (!used.has(`${wr},${wc}`)) {
        walls.push([wr, wc]);
        used.add(`${wr},${wc}`);
      }
    }
    if (arrows.length < 3) continue;

    const tmpLvl = { rows: 6, cols: 6, walls, targets: [], scraps };
    const sim = simulateBlink(tmpLvl, arrows, winP.anchors, { recordFrames: true });
    if (sim.status !== 'SETTLED' || sim.ticks < 5 || sim.ticks > 8) continue;
    if (maxConsecTurns(sim) > 1) continue;
    if (!sim.events.includes('CLASH_PARALLEL')) continue;
    if (!sim.events.includes('EARLY_FREEZE_STATUE')) continue;

    const movedFinals = sim.finalArrows.filter((a, idx) => a.r !== arrows[idx].r || a.c !== arrows[idx].c);
    if (movedFinals.length < 2) continue;
    const targets = movedFinals.slice(0, 2).map((a) => [a.r, a.c]);
    if (targets.length >= arrows.length) continue;

    simPassed++;
    const fullLvl = {
      id: `ch3-pivot-r3${String.fromCharCode(97 + found.length)}`,
      chapter: 3,
      title: 'Pivot',
      role: 'exam',
      mode: 'standard',
      rows: 6,
      cols: 6,
      blinks: 1,
      walls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: [...new Set([...sim.events, 'OVERLAP_REQUIRED'])],
    };

    let wins = 0;
    for (const p of placements) {
      const r = simulateBlink(fullLvl, arrows, p.anchors, { recordFrames: false });
      if (r.won) {
        wins++;
        if (wins >= 2) break;
      }
    }
    if (wins !== 1) continue;

    const g = evaluateGoldCandidate(fullLvl);
    if (g.status !== 'PASS' || g.warnings.length > 0) continue;
    if (g.rawSolutions !== 1 || g.uniqueEffectiveSolutions !== 1) continue;
    if (g.redundantPieces.length > 0 || g.decorativeWalls.length > 0 || g.silentChainBlocks.length > 0) continue;
    if (!g.ccwAblation?.strictCCW) continue;
    if ((g.naiveCoverCount ?? 0) < 12) continue;
    if (g.nearMissCount < 20 || g.couplingDepth < 5) continue;
    if (!g.coverageMetrics || g.coverageMetrics.wakeExactWinSet < 6 || g.coverageMetrics.minScrapFreedom < 3) continue;
    if (!g.eventsHit.includes('OVERLAP_REQUIRED')) continue;

    fullLvl.intent = `Compact 2-scrap (${scraps.map((s) => s.id).join('+')}) 6x6 Ch. 3 Exam (${walls.length} walls, naive=${g.naiveCoverCount}, wake=${g.coverageMetrics.wakeExactWinSet}, freedom=[${g.coverageMetrics.scrapSoloFreedom}]): ${g.placementText} -> CLASH_PARALLEL + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED.`;
    fullLvl.expectedTrap = `${g.naiveCoverCount} naive covers and ${g.nearMissCount} near-misses defeat coverage-area packing.`;
    fullLvl._swarm = {
      slot: 'ch3-09-pivot',
      round: 3,
      builderPitch: `R3 2-scrap Gold breakthrough (${scraps.map((s) => s.id).join('+')}, ${walls.length}w, ${arrows.length}A/${targets.length}T): hits CLASH_PARALLEL + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED with naive=${g.naiveCoverCount}, wake=${g.coverageMetrics.wakeExactWinSet}, solo=[${g.coverageMetrics.scrapSoloFreedom}], nm=${g.nearMissCount}, cd=${g.couplingDepth}, ${g.ticks}t!`,
      metrics: {
        rawSolutions: 1,
        uniqueEffectiveSolutions: 1,
        totalPlacements: g.legalSpace,
        solutionRatio: g.solutionRatio,
        naiveCoverCount: g.naiveCoverCount,
        wakeExactWinSet: g.coverageMetrics.wakeExactWinSet,
        scrapSoloFreedom: g.coverageMetrics.scrapSoloFreedom,
        scrapCondFreedom: g.coverageMetrics.scrapCondFreedom,
        nearMissCount: g.nearMissCount,
        couplingDepth: g.couplingDepth,
        ticks: g.ticks,
        eventsHit: g.eventsHit,
        strictCCW: true,
        decorativeWalls: 0,
        silentChainBlocks: 0,
      },
      placementText: g.placementText,
      traceText: g.traceText,
      asciiBoard: g.asciiBoard,
    };

    console.log(
      `[PIVOT R3 #${found.length + 1}] ${fullLvl.id} ${scraps.map((s) => s.id).join('+')} w=${walls.length} ${arrows.length}A/${targets.length}T | naive=${g.naiveCoverCount} wake=${g.coverageMetrics.wakeExactWinSet} solo=[${g.coverageMetrics.scrapSoloFreedom}] nm=${g.nearMissCount} cd=${g.couplingDepth} ticks=${g.ticks}`
    );
    console.log(`   place: ${g.placementText}`);
    console.log(`   trace: ${g.traceText}`);
    found.push(fullLvl);
  }
  console.log(`Pivot R3 2-scrap: simPassed=${simPassed} found=${found.length} in ${((performance.now() - tStart) / 1000).toFixed(1)}s`);
  return found;
}

const diopterR3 = mineDiopterR3();
const pivotR3 = minePivot2ScrapR3();
fs.writeFileSync(
  'src/levels/_r3_rebuilds.json',
  JSON.stringify([...pivotR3, ...diopterR3], null, 2) + '\n',
  'utf8'
);
console.log(`\nWrote ${pivotR3.length + diopterR3.length} R3 rebuilds to src/levels/_r3_rebuilds.json`);
