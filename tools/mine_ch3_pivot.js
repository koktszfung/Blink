#!/usr/bin/env node
/**
 * BLINK— Chapter 3 Mastery Exam ("Pivot", ch3-09-pivot) Gold-Tier Procedural Miner
 *
 * Mines, audits, ablates, polishes, and exports 3 diverse Gold-tier Standard 6x6 candidates
 * for rebuilding `ch3-09-pivot` to `src/levels/_r1_pivot.json`:
 *   - ch3-pivot-r1a: 0-Wall, T4x3 (4 arrows / 2 targets, cd=5, EARLY_FREEZE_STATUE relay sacrifice, solo=[4,4,4])
 *   - ch3-pivot-r1b: 1-Wall, L4_1x3 (4 arrows / 2 targets, cd=6 ALL SIX EVENTS, double-CCW hook into early-frozen statue)
 *   - ch3-pivot-r1c: 2-Wall, S2+T4 (pure 2-scrap tray, 3 arrows / 2 targets, cd=5, simultaneous outward counter-pivot)
 *
 * All simulation, solver, and ablation checks import `../src/engine.js`, `../src/solver_core.js`,
 * and `./gold_metrics.js` directly — zero duplicated simulation logic.
 *
 * Usage:
 *   node tools/mine_ch3_pivot.js [--out src/levels/_r1_pivot.json]
 */

import fs from 'node:fs';
import path from 'node:path';
import { DIRS, computeVisibilityGrid, simulateBlink } from '../src/engine.js';
import { getLegalScrapAnchors } from '../src/solver_core.js';
import { SHAPES, evaluateGoldCandidate, mulberry32 } from './gold_metrics.js';

const ROWS = 6;
const COLS = 6;

const CORE_EVENT_ORDER = [
  'CLASH_HEAD_ON',
  'CLASH_PARALLEL',
  'CLASH_CONVERGE',
  'WALL_BOUNCE',
  'STATUE_BOUNCE',
  'EARLY_FREEZE_STATUE',
  'OVERLAP_REQUIRED',
];

function sortEvents(events) {
  const unique = [...new Set(events)];
  return unique.sort((a, b) => {
    const ia = CORE_EVENT_ORDER.indexOf(a);
    const ib = CORE_EVENT_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });
}

function shapeMask(shape, ar, ac) {
  let m = 0n;
  for (let i = 0; i < shape.length; i++) {
    m |= 1n << BigInt((ar + shape[i][0]) * COLS + (ac + shape[i][1]));
  }
  return m;
}

function bitsToCells(mask) {
  const out = [];
  for (let i = 0; i < ROWS * COLS; i++) {
    if ((mask >> BigInt(i)) & 1n) out.push(i);
  }
  return out;
}

function soloFreedomCount(masks, reqMask, forbidMask) {
  let c = 0;
  for (let i = 0; i < masks.length; i++) {
    const m = masks[i];
    if ((m & reqMask) === reqMask && (m & forbidMask) === 0n) c++;
  }
  return c;
}

function boundaryCells(uMask) {
  const set = new Set();
  for (let i = 0; i < ROWS * COLS; i++) {
    if (((uMask >> BigInt(i)) & 1n) === 0n) continue;
    const r = Math.floor(i / COLS);
    const c = i % COLS;
    if (r > 0) {
      const idx = (r - 1) * COLS + c;
      if (((uMask >> BigInt(idx)) & 1n) === 0n) set.add(idx);
    }
    if (r + 1 < ROWS) {
      const idx = (r + 1) * COLS + c;
      if (((uMask >> BigInt(idx)) & 1n) === 0n) set.add(idx);
    }
    if (c > 0) {
      const idx = r * COLS + (c - 1);
      if (((uMask >> BigInt(idx)) & 1n) === 0n) set.add(idx);
    }
    if (c + 1 < COLS) {
      const idx = r * COLS + (c + 1);
      if (((uMask >> BigInt(idx)) & 1n) === 0n) set.add(idx);
    }
  }
  return Array.from(set);
}

/**
 * Verify that all arrows and required runtime events belong to the target-serving causal graph.
 */
function computeCausalRelevance(targets, finalArrows, eventLog) {
  const targetSet = new Set(targets.map(([r, c]) => `${r},${c}`));
  const rel = new Set();
  for (const fa of finalArrows) {
    if (targetSet.has(`${fa.r},${fa.c}`)) rel.add(fa.id);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const ev of eventLog || []) {
      const aids = ev.arrows || [];
      if (ev.event === 'STATUE_BOUNCE' || ev.event === 'EARLY_FREEZE_STATUE') {
        if (rel.has(aids[0]) && !rel.has(aids[1])) {
          rel.add(aids[1]);
          changed = true;
        }
      } else if (
        ev.event === 'CLASH_HEAD_ON' ||
        ev.event === 'CLASH_PARALLEL' ||
        ev.event === 'CLASH_CONVERGE'
      ) {
        if (aids.some((id) => rel.has(id))) {
          for (const id of aids) {
            if (!rel.has(id)) {
              rel.add(id);
              changed = true;
            }
          }
        }
      }
    }
  }
  const relEvs = new Set();
  for (const ev of eventLog || []) {
    const aids = ev.arrows || [];
    if (
      ev.event === 'WALL_BOUNCE' ||
      ev.event === 'STATUE_BOUNCE' ||
      ev.event === 'EARLY_FREEZE_STATUE'
    ) {
      if (rel.has(aids[0])) relEvs.add(ev.event);
    } else if (
      ev.event === 'CLASH_HEAD_ON' ||
      ev.event === 'CLASH_PARALLEL' ||
      ev.event === 'CLASH_CONVERGE'
    ) {
      if (aids.some((id) => rel.has(id))) relEvs.add(ev.event);
    }
  }
  return { rel, relEvs };
}

function passesGoldPivotGates(level, ev) {
  if (ev.rawSolutions !== 1 || ev.uniqueEffectiveSolutions !== 1) return false;
  if (ev.status !== 'PASS' || ev.warnings.length > 0) return false;
  if (ev.redundantPieces.length > 0) return false;
  if (level.arrows.length <= level.targets.length) return false;
  if (level.scraps.some((s) => s.shape.length > 4)) return false;
  if ((ev.naiveCoverCount ?? 0) < 12) return false;
  if (!ev.coverageMetrics || ev.coverageMetrics.wakeExactWinSet < 6) return false;
  if (ev.coverageMetrics.minScrapFreedom < 3) return false;
  if (!ev.ccwAblation?.strictCCW) return false;
  if ((ev.ccwAblation.ccwTurnsPerBlink?.[0] ?? 0) < 1) return false;
  if (ev.nearMissCount < 20) return false;
  if (ev.couplingDepth < 4) return false;
  if (ev.minTicks < 5 || ev.maxTicks > 8) return false;
  if (!ev.eventsHit.includes('CLASH_PARALLEL')) return false;
  if (!ev.eventsHit.includes('OVERLAP_REQUIRED')) return false;
  if (!ev.eventsHit.includes('STATUE_BOUNCE') && !ev.eventsHit.includes('EARLY_FREEZE_STATUE')) {
    return false;
  }
  if (level.walls.length > 0 && !ev.eventsHit.includes('WALL_BOUNCE')) return false;
  if (ev.decorativeWalls.length > 0) return false;
  if (ev.silentChainBlocks.length > 0) return false;
  return true;
}

/**
 * Deterministically optimize the frozen bystander arrow C's (dir, turn) decoy orientation
 * to maximize nearMissCount while keeping the winning solution and all Gold gates identical.
 */
function polishBystanderDecoy(level) {
  const cIdx = level.arrows.findIndex((a) => a.id === 'C');
  if (cIdx < 0) {
    return { level, eval: evaluateGoldCandidate(level) };
  }
  let best = null;
  for (const dir of DIRS) {
    for (const turn of ['CW', 'CCW']) {
      const test = {
        ...level,
        arrows: level.arrows.map((a, i) => (i === cIdx ? { ...a, dir, turn } : { ...a })),
      };
      const ev = evaluateGoldCandidate(test);
      if (!passesGoldPivotGates(test, ev)) continue;
      if (!best || ev.nearMissCount > best.eval.nearMissCount) {
        best = { level: test, eval: ev };
      }
    }
  }
  return best || { level, eval: evaluateGoldCandidate(level) };
}

/**
 * Canonicalize arrow labels so the parallel-clashing CW arrow is A, CCW arrow is B,
 * lit bystander statue is C, and optional 3rd runner is D (sorted A, B, C[, D]).
 */
function canonicalizeArrows(level) {
  const byId = new Map(level.arrows.map((a) => [a.id, { ...a }]));
  let a = byId.get('A');
  let b = byId.get('B');
  if (a && b && a.turn === 'CCW' && b.turn === 'CW') {
    const tmpA = { ...b, id: 'A' };
    const tmpB = { ...a, id: 'B' };
    a = tmpA;
    b = tmpB;
  }
  const ordered = [a, b, byId.get('C'), byId.get('D')].filter(Boolean);
  return { ...level, arrows: ordered };
}

// ---------------------------------------------------------------------------
// Pool 1: Compact 2-Scrap Pairs (legalSpace <= 500)
// ---------------------------------------------------------------------------
function mineTwoScrapPool(k1, k2, { wallCount, iterations, seed, allowMidBlink = true }) {
  const scraps =
    k1 === k2
      ? [
          { id: `${k1}A`, kind: 'opaque', shape: SHAPES[k1].map((x) => [...x]) },
          { id: `${k2}B`, kind: 'opaque', shape: SHAPES[k2].map((x) => [...x]) },
        ]
      : [
          { id: k1, kind: 'opaque', shape: SHAPES[k1].map((x) => [...x]) },
          { id: k2, kind: 'opaque', shape: SHAPES[k2].map((x) => [...x]) },
        ];

  const a0 = getLegalScrapAnchors({ rows: ROWS, cols: COLS }, scraps[0]);
  const a1 = getLegalScrapAnchors({ rows: ROWS, cols: COLS }, scraps[1]);
  const same = k1 === k2;
  const m0 = a0.map(([r, c]) => shapeMask(scraps[0].shape, r, c));
  const m1 = a1.map(([r, c]) => shapeMask(scraps[1].shape, r, c));
  const cc0 = new Int32Array(36);
  const cc1 = new Int32Array(36);
  for (const m of m0) for (let i = 0; i < 36; i++) if ((m >> BigInt(i)) & 1n) cc0[i]++;
  for (const m of m1) for (let i = 0; i < 36; i++) if ((m >> BigInt(i)) & 1n) cc1[i]++;

  const placements = [];
  const goodOvs = [];
  for (let i = 0; i < a0.length; i++) {
    for (let j = same ? i : 0; j < a1.length; j++) {
      const u = m0[i] | m1[j];
      const ov = (m0[i] & m1[j]) !== 0n;
      const rec = { a0: a0[i], a1: a1[j], m0: m0[i], m1: m1[j], u, ov };
      placements.push(rec);
      if (!ov) continue;
      const o0 = bitsToCells(m0[i] & ~m1[j]).filter((x) => cc0[x] >= 3);
      const o1 = bitsToCells(m1[j] & ~m0[i]).filter((x) => cc1[x] >= 3);
      if (!o0.length || !o1.length) continue;
      const adj = [];
      const near = [];
      for (const a of o0) {
        const ar = Math.floor(a / 6), ac = a % 6;
        for (const b of o1) {
          const br = Math.floor(b / 6), bc = b % 6;
          const d = Math.abs(ar - br) + Math.abs(ac - bc);
          if (d === 1) adj.push([a, b]);
          else if (d <= 3) near.push([a, b]);
        }
      }
      if (!adj.length && (!allowMidBlink || !near.length)) continue;
      goodOvs.push({ pl: rec, adj, near, bnd: boundaryCells(u), dark: bitsToCells(u) });
    }
  }
  if (!goodOvs.length) return [];

  const rng = mulberry32(seed);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const hits = [];
  const seen = new Set();

  for (let it = 0; it < iterations; it++) {
    const g = pick(goodOvs);
    const { pl, adj, near, bnd, dark } = g;
    if (!bnd.length) continue;

    let cA, cB, dirA, dirB;
    if (adj.length && (!allowMidBlink || !near.length || rng() < 0.72)) {
      [cA, cB] = pick(adj);
      const ar = Math.floor(cA / 6), ac = cA % 6;
      const br = Math.floor(cB / 6), bc = cB % 6;
      if (br === ar && bc === ac + 1) { dirA = 'R'; dirB = 'L'; }
      else if (br === ar && bc === ac - 1) { dirA = 'L'; dirB = 'R'; }
      else if (br === ar + 1 && bc === ac) { dirA = 'D'; dirB = 'U'; }
      else { dirA = 'U'; dirB = 'D'; }
    } else {
      [cA, cB] = pick(near);
      dirA = pick(DIRS);
      dirB = pick(DIRS);
    }

    const req0 = 1n << BigInt(cA);
    const req1 = 1n << BigInt(cB);
    const woken = req0 | req1;

    const validC = bnd.filter((idx) => {
      const bit = 1n << BigInt(idx);
      return soloFreedomCount(m0, req0, bit) >= 3 && soloFreedomCount(m1, req1, bit) >= 3;
    });
    if (!validC.length) continue;
    const cC = pick(validC);
    const frz = 1n << BigInt(cC);
    const occ = woken | frz;

    let naivePre = 0;
    for (let p = 0; p < placements.length; p++) {
      if ((placements[p].u & occ) === occ) naivePre++;
    }
    if (naivePre < 12) continue;

    const wallPool = [...bnd, ...dark].filter((x) => !((1n << BigInt(x)) & occ));
    if (wallPool.length < wallCount) continue;
    const walls = [];
    for (let w = 0; w < wallCount; w++) {
      for (let t = 0; t < 8; t++) {
        const wc = pick(wallPool);
        if (walls.some(([r, c]) => r * 6 + c === wc)) continue;
        walls.push([Math.floor(wc / 6), wc % 6]);
        break;
      }
    }
    if (walls.length !== wallCount) continue;
    walls.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const sw = rng() < 0.5;
    const arrows = [
      { id: 'A', r: Math.floor(cA / 6), c: cA % 6, dir: dirA, turn: sw ? 'CCW' : 'CW', color: 'black' },
      { id: 'B', r: Math.floor(cB / 6), c: cB % 6, dir: dirB, turn: sw ? 'CW' : 'CCW', color: 'black' },
      { id: 'C', r: Math.floor(cC / 6), c: cC % 6, dir: pick(DIRS), turn: rng() < 0.5 ? 'CW' : 'CCW', color: 'black' },
    ];

    const res = simulateBlink({ rows: ROWS, cols: COLS, walls, targets: [], scraps, arrows }, arrows, [pl.a0, pl.a1], { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks < 5 || res.ticks > 8) continue;
    if (!res.events.includes('CLASH_PARALLEL')) continue;
    if (!res.events.includes('STATUE_BOUNCE') && !res.events.includes('EARLY_FREEZE_STATUE')) continue;
    if (wallCount > 0 && !res.events.includes('WALL_BOUNCE')) continue;

    const fa0 = res.finalArrows[0];
    const fa1 = res.finalArrows[1];
    const t0 = fa0.r * 6 + fa0.c;
    const t1 = fa1.r * 6 + fa1.c;
    if (t0 === t1) continue;
    const tM = (1n << BigInt(t0)) | (1n << BigInt(t1));
    if (tM & occ) continue;
    if (soloFreedomCount(m0, req0, frz | tM) < 3 || soloFreedomCount(m1, req1, frz | tM) < 3) continue;

    let naive = 0;
    let wake = 0;
    for (let p = 0; p < placements.length; p++) {
      const u = placements[p].u;
      if (u & tM) continue;
      if ((u & occ) === occ) naive++;
      if ((u & woken) === woken && !(u & frz)) wake++;
    }
    if (naive < 12 || wake < 6) continue;

    const targets = [[fa0.r, fa0.c], [fa1.r, fa1.c]].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const { rel, relEvs } = computeCausalRelevance(targets, res.finalArrows, res.eventLog);
    if (!relEvs.has('CLASH_PARALLEL')) continue;
    if (!relEvs.has('STATUE_BOUNCE') && !relEvs.has('EARLY_FREEZE_STATUE')) continue;
    if (wallCount > 0 && !relEvs.has('WALL_BOUNCE')) continue;
    if (rel.size < arrows.length) continue;

    const dedupKey = JSON.stringify({ walls, targets, arrows: arrows.map((a) => [a.r, a.c, a.dir, a.turn]) });
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);

    const cand = {
      id: `p2-${k1}-${k2}-w${wallCount}-${it}`,
      chapter: 3,
      title: 'Pivot',
      role: 'exam',
      mode: 'standard',
      rows: ROWS,
      cols: COLS,
      blinks: 1,
      walls,
      targets,
      arrows,
      scraps,
      intent: '',
      expectedTrap: '',
      requiredEvents: sortEvents([...Array.from(relEvs), 'OVERLAP_REQUIRED']),
    };

    let wins = 0;
    let noOv = 0;
    let nm = 0;
    for (let p = 0; p < placements.length; p++) {
      const pr = placements[p];
      const sr = simulateBlink(cand, arrows, [pr.a0, pr.a1], { recordFrames: false });
      if (sr.won) {
        wins++;
        if (!pr.ov) noOv++;
        if (wins > 1) break;
      } else if (sr.status === 'SETTLED' && sr.ticks > 0 && sr.filledTargets === targets.length - 1) {
        nm++;
      }
    }
    if (wins !== 1 || noOv > 0 || nm < 20) continue;

    const ev = evaluateGoldCandidate(cand);
    if (passesGoldPivotGates(cand, ev)) {
      hits.push({ level: cand, eval: ev });
    }
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Pool 2: Compact 3-Scrap Identical Triples (legalSpace = 1,540)
// ---------------------------------------------------------------------------
function mineThreeScrapPool(shapeKey, { wallCount, numFrozen, targetCount, iterations, seed }) {
  const scraps = [
    { id: `${shapeKey}A`, kind: 'opaque', shape: SHAPES[shapeKey].map((x) => [...x]) },
    { id: `${shapeKey}B`, kind: 'opaque', shape: SHAPES[shapeKey].map((x) => [...x]) },
    { id: `${shapeKey}C`, kind: 'opaque', shape: SHAPES[shapeKey].map((x) => [...x]) },
  ];
  const anchors = getLegalScrapAnchors({ rows: ROWS, cols: COLS }, scraps[0]);
  const masks = anchors.map(([r, c]) => shapeMask(scraps[0].shape, r, c));
  const cc = new Int32Array(36);
  for (const m of masks) for (let i = 0; i < 36; i++) if ((m >> BigInt(i)) & 1n) cc[i]++;

  const placements = [];
  const overlapping = [];
  for (let i = 0; i < anchors.length; i++) {
    for (let j = i; j < anchors.length; j++) {
      for (let k = j; k < anchors.length; k++) {
        const u = masks[i] | masks[j] | masks[k];
        const ov =
          (masks[i] & masks[j]) !== 0n ||
          (masks[i] & masks[k]) !== 0n ||
          (masks[j] & masks[k]) !== 0n;
        const rec = { a: [anchors[i], anchors[j], anchors[k]], m: [masks[i], masks[j], masks[k]], u, ov };
        placements.push(rec);
        if (ov) overlapping.push(rec);
      }
    }
  }

  const rng = mulberry32(seed);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const hits = [];
  const seen = new Set();

  for (let it = 0; it < iterations; it++) {
    const pl = pick(overlapping);
    const [m0, m1, m2] = pl.m;
    const only0 = bitsToCells(m0 & ~(m1 | m2)).filter((i) => cc[i] >= 3);
    const only1 = bitsToCells(m1 & ~(m0 | m2)).filter((i) => cc[i] >= 3);
    const only2 = bitsToCells(m2 & ~(m0 | m1)).filter((i) => cc[i] >= 3);
    if (!only0.length || !only1.length || !only2.length) continue;

    const adjPairs = [];
    for (const a of only0) {
      for (const b of only1) {
        if (Math.abs(Math.floor(a / 6) - Math.floor(b / 6)) + Math.abs((a % 6) - (b % 6)) === 1) {
          adjPairs.push([a, b, only2]);
        }
      }
    }
    for (const a of only0) {
      for (const b of only2) {
        if (Math.abs(Math.floor(a / 6) - Math.floor(b / 6)) + Math.abs((a % 6) - (b % 6)) === 1) {
          adjPairs.push([a, b, only1]);
        }
      }
    }
    for (const a of only1) {
      for (const b of only2) {
        if (Math.abs(Math.floor(a / 6) - Math.floor(b / 6)) + Math.abs((a % 6) - (b % 6)) === 1) {
          adjPairs.push([a, b, only0]);
        }
      }
    }
    if (!adjPairs.length) continue;

    const [cA, cB, thirdPool] = pick(adjPairs);
    const cD = pick(thirdPool);
    const ar = Math.floor(cA / 6), ac = cA % 6;
    const br = Math.floor(cB / 6), bc = cB % 6;
    let dirA, dirB;
    if (br === ar && bc === ac + 1) { dirA = 'R'; dirB = 'L'; }
    else if (br === ar && bc === ac - 1) { dirA = 'L'; dirB = 'R'; }
    else if (br === ar + 1 && bc === ac) { dirA = 'D'; dirB = 'U'; }
    else { dirA = 'U'; dirB = 'D'; }

    const bA = 1n << BigInt(cA);
    const bB = 1n << BigInt(cB);
    const bD = 1n << BigInt(cD);
    const woken = bA | bB | bD;
    const bnd = boundaryCells(pl.u);
    const dark = bitsToCells(pl.u);

    let frz = 0n;
    const fIdxs = [];
    let okF = true;
    for (let k = 0; k < numFrozen; k++) {
      let chosen = -1;
      for (let t = 0; t < 8; t++) {
        const c = pick(bnd);
        if (fIdxs.includes(c)) continue;
        const nf = frz | (1n << BigInt(c));
        if (
          soloFreedomCount(masks, bA, nf) >= 3 &&
          soloFreedomCount(masks, bB, nf) >= 3 &&
          soloFreedomCount(masks, bD, nf) >= 3
        ) {
          chosen = c;
          break;
        }
      }
      if (chosen < 0) { okF = false; break; }
      fIdxs.push(chosen);
      frz |= 1n << BigInt(chosen);
    }
    if (!okF) continue;

    const occ = woken | frz;
    const wallPool = [...bnd, ...dark].filter((x) => !((1n << BigInt(x)) & occ));
    if (wallPool.length < wallCount) continue;
    const walls = [];
    for (let w = 0; w < wallCount; w++) {
      for (let t = 0; t < 8; t++) {
        const wc = pick(wallPool);
        if (walls.some(([r, c]) => r * 6 + c === wc)) continue;
        walls.push([Math.floor(wc / 6), wc % 6]);
        break;
      }
    }
    if (walls.length !== wallCount) continue;
    walls.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    const sw = rng() < 0.5;
    const arrows = [
      { id: 'A', r: ar, c: ac, dir: dirA, turn: sw ? 'CCW' : 'CW', color: 'black' },
      { id: 'B', r: br, c: bc, dir: dirB, turn: sw ? 'CW' : 'CCW', color: 'black' },
      { id: 'D', r: Math.floor(cD / 6), c: cD % 6, dir: pick(DIRS), turn: rng() < 0.5 ? 'CW' : 'CCW', color: 'black' },
    ];
    for (let k = 0; k < numFrozen; k++) {
      arrows.push({
        id: k === 0 ? 'C' : 'E',
        r: Math.floor(fIdxs[k] / 6),
        c: fIdxs[k] % 6,
        dir: pick(DIRS),
        turn: rng() < 0.5 ? 'CW' : 'CCW',
        color: 'black',
      });
    }

    const res = simulateBlink({ rows: ROWS, cols: COLS, walls, targets: [], scraps, arrows }, arrows, pl.a, { recordFrames: false });
    if (res.status !== 'SETTLED' || res.ticks < 5 || res.ticks > 8) continue;
    if (!res.events.includes('CLASH_PARALLEL') || !res.events.includes('EARLY_FREEZE_STATUE')) continue;
    if (wallCount > 0 && !res.events.includes('WALL_BOUNCE')) continue;

    const finals = [res.finalArrows[0], res.finalArrows[1], res.finalArrows[2]];
    const subs =
      targetCount === 3
        ? [finals]
        : [
            [finals[0], finals[1]],
            [finals[0], finals[2]],
            [finals[1], finals[2]],
          ];

    for (const ta of subs) {
      if (arrows.length <= ta.length) continue;
      let tM = 0n;
      let bad = false;
      for (const fa of ta) {
        const b = 1n << BigInt(fa.r * 6 + fa.c);
        if ((tM & b) || (occ & b)) { bad = true; break; }
        tM |= b;
      }
      if (bad) continue;
      const forb = frz | tM;
      if (
        soloFreedomCount(masks, bA, forb) < 3 ||
        soloFreedomCount(masks, bB, forb) < 3 ||
        soloFreedomCount(masks, bD, forb) < 3
      ) {
        continue;
      }

      const targets = ta.map((fa) => [fa.r, fa.c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const { rel, relEvs } = computeCausalRelevance(targets, res.finalArrows, res.eventLog);
      if (!relEvs.has('CLASH_PARALLEL') || !relEvs.has('EARLY_FREEZE_STATUE')) continue;
      if (wallCount > 0 && !relEvs.has('WALL_BOUNCE')) continue;
      if (rel.size < arrows.length) continue;

      const dedupKey = JSON.stringify({ walls, targets, arrows: arrows.map((a) => [a.r, a.c, a.dir, a.turn]) });
      if (seen.has(dedupKey)) continue;
      seen.add(dedupKey);

      const cand = {
        id: `p3-${shapeKey}-w${wallCount}-f${numFrozen}-t${targetCount}-${it}`,
        chapter: 3,
        title: 'Pivot',
        role: 'exam',
        mode: 'standard',
        rows: ROWS,
        cols: COLS,
        blinks: 1,
        walls,
        targets,
        arrows,
        scraps,
        intent: '',
        expectedTrap: '',
        requiredEvents: sortEvents([...Array.from(relEvs), 'OVERLAP_REQUIRED']),
      };

      let wins = 0;
      let noOv = 0;
      let nm = 0;
      for (let p = 0; p < placements.length; p++) {
        const pr = placements[p];
        const sr = simulateBlink(cand, arrows, pr.a, { recordFrames: false });
        if (sr.won) {
          wins++;
          if (!pr.ov) noOv++;
          if (wins > 1) break;
        } else if (sr.status === 'SETTLED' && sr.ticks > 0 && sr.filledTargets === targets.length - 1) {
          nm++;
        }
      }
      if (wins !== 1 || noOv > 0 || nm < 20) continue;

      const ev = evaluateGoldCandidate(cand);
      if (passesGoldPivotGates(cand, ev)) {
        hits.push({ level: cand, eval: ev });
      }
    }
  }
  return hits;
}

function buildSwarmRecord(level, ev, { id, intent, expectedTrap, builderPitch }) {
  const finalLevel = {
    id,
    chapter: 3,
    title: 'Pivot',
    role: 'exam',
    mode: 'standard',
    rows: level.rows,
    cols: level.cols,
    blinks: 1,
    walls: level.walls,
    targets: level.targets,
    arrows: level.arrows,
    scraps: level.scraps,
    intent,
    expectedTrap,
    requiredEvents: sortEvents(ev.eventsHit),
  };

  // Re-run full Gold audit on the finalized object to guarantee exact match
  const verified = evaluateGoldCandidate(finalLevel);
  if (!passesGoldPivotGates(finalLevel, verified)) {
    throw new Error(`Finalized candidate ${id} failed Gold Pivot verification!`);
  }

  return {
    ...finalLevel,
    _swarm: {
      slot: 'ch3-09-pivot',
      round: 1,
      builderPitch,
      metrics: {
        rawSolutions: verified.rawSolutions,
        uniqueEffectiveSolutions: verified.uniqueEffectiveSolutions,
        totalPlacements: verified.legalSpace,
        solutionRatio: Number(verified.solutionRatio.toFixed(6)),
        naiveCoverCount: verified.naiveCoverCount,
        wakeExactWinSet: verified.coverageMetrics.wakeExactWinSet,
        scrapSoloFreedom: verified.coverageMetrics.scrapSoloFreedom,
        scrapCondFreedom: verified.coverageMetrics.scrapCondFreedom,
        minScrapFreedom: verified.coverageMetrics.minScrapFreedom,
        minScrapCondFreedom: verified.coverageMetrics.minScrapCondFreedom,
        nearMissCount: verified.nearMissCount,
        couplingDepth: verified.couplingDepth,
        ticks: verified.ticks,
        eventsHit: sortEvents(verified.eventsHit),
        strictCCW: Boolean(verified.ccwAblation?.strictCCW),
        ccwTurns: verified.ccwAblation?.ccwTurnsPerBlink?.[0] ?? 0,
        decorativeWalls: verified.decorativeWalls,
        silentChainBlocks: verified.silentChainBlocks,
        redundantPieces: verified.redundantPieces,
        status: verified.status,
        warnings: verified.warnings,
      },
      placementText: verified.placementText,
      traceText: verified.traceText,
      asciiBoard: verified.asciiBoard,
    },
  };
}

function main() {
  const args = process.argv.slice(2);
  let outPath = 'src/levels/_r1_pivot.json';
  const outIdx = args.indexOf('--out');
  if (outIdx >= 0 && args[outIdx + 1]) outPath = args[outIdx + 1];

  const t0 = performance.now();

  // 1. Candidate A: 0-Wall, T4x3 (4 arrows / 2 targets, max solo=[4,4,4], wake=120, EARLY_FREEZE_STATUE relay)
  const poolA = mineThreeScrapPool('T4', {
    wallCount: 0,
    numFrozen: 1,
    targetCount: 2,
    iterations: 120000,
    seed: 3302,
  });
  poolA.sort(
    (x, y) =>
      y.eval.coverageMetrics.minScrapFreedom - x.eval.coverageMetrics.minScrapFreedom ||
      y.eval.coverageMetrics.wakeExactWinSet - x.eval.coverageMetrics.wakeExactWinSet ||
      y.eval.nearMissCount - x.eval.nearMissCount
  );
  if (!poolA.length) throw new Error('Pool A (0-wall T4x3) yielded 0 Gold hits!');
  const candA = polishBystanderDecoy(canonicalizeArrows(poolA[0].level));

  // 2. Candidate B: 1-Wall, L4_1x3 (4 arrows / 2 targets, ALL 6 CORE EVENTS cd=6, nm=199)
  const poolB = mineThreeScrapPool('L4_1', {
    wallCount: 1,
    numFrozen: 1,
    targetCount: 2,
    iterations: 160000,
    seed: 3403,
  });
  poolB.sort(
    (x, y) =>
      y.eval.couplingDepth - x.eval.couplingDepth ||
      y.eval.nearMissCount - x.eval.nearMissCount
  );
  if (!poolB.length) throw new Error('Pool B (1-wall L4_1x3 cd=6) yielded 0 Gold hits!');
  const candB = polishBystanderDecoy(canonicalizeArrows(poolB[0].level));

  // 3. Candidate C: 2-Wall, S2+T4 (pure 2-scrap pair, 3 arrows / 2 targets, legalSpace=500, simultaneous T3 counter-pivot)
  const poolC = mineTwoScrapPool('S2', 'T4', {
    wallCount: 2,
    iterations: 120000,
    seed: 3101,
  });
  poolC.sort(
    (x, y) =>
      y.eval.coverageMetrics.scrapSoloFreedom[1] - x.eval.coverageMetrics.scrapSoloFreedom[1] ||
      y.eval.naiveCoverCount - x.eval.naiveCoverCount ||
      y.eval.nearMissCount - x.eval.nearMissCount
  );
  if (!poolC.length) throw new Error('Pool C (2-wall S2+T4) yielded 0 Gold hits!');
  const candC = polishBystanderDecoy(canonicalizeArrows(poolC[0].level));

  // Verify overlap cells programmatically for exact prose
  const describeOverlaps = (lvl, ev) => {
    const anchors = ev.audit.effectiveSolutions[0].blinkPlacements[0];
    const { grid } = computeVisibilityGrid(lvl.rows, lvl.cols, lvl.scraps, anchors);
    const ov = [];
    for (let r = 0; r < lvl.rows; r++) {
      for (let c = 0; c < lvl.cols; c++) {
        if (grid[r][c].scrapCount >= 2) ov.push(`[${r},${c}]`);
      }
    }
    return ov.join(' & ');
  };

  const ovA = describeOverlaps(candA.level, candA.eval);
  const ovB = describeOverlaps(candB.level, candB.eval);
  const ovC = describeOverlaps(candC.level, candC.eval);

  const recA = buildSwarmRecord(candA.level, candA.eval, {
    id: 'ch3-pivot-r1a',
    intent:
      `Zero-wall 6x6 CCW relay-sacrifice exam (T4A@[1,2], T4B@[3,1], T4C@[3,2], overlapping on ${ovA} with bystander C@[5,2] left lit): ` +
      'CW A@[3,2] and CCW B@[3,3] parallel-clash downward on T1 while CCW D@[1,3] descends from above; ' +
      'A pivots CW left off lit bystander C@[5,2] onto [4,0], while B exits shadow at [5,3] to become a sacrificial early-freeze statue—' +
      'letting D ride straight down B’s vacated column [3,3]->[4,3], bounce CCW right off early-frozen B@[5,3], and settle on [4,5].',
    expectedTrap:
      'Naively covering all 4 arrows (24 legal placements) wakes C@[5,2] upward into row 4 and destroys A’s statue (0 wins; 16 off-board), ' +
      'while non-overlapping T4 layouts or shifting off the [4,2]/[4,3] bridge solve one wing while stranding the relay (169 near-misses).',
    builderPitch:
      'Zero-wall, maximum-freedom (solo=[4,4,4], wake=120, naive=24) symmetric wing-target Pivot exam where parallel-clasher B sacrifices itself as D’s early-freeze statue in B’s own vacated lane.',
  });

  const recB = buildSwarmRecord(candB.level, candB.eval, {
    id: 'ch3-pivot-r1b',
    intent:
      `1-wall 6x6 full-6-event CCW Pivot exam (L4_1A@[1,1], L4_1B@[1,4], L4_1C@[2,2], overlapping on ${ovB} with bystander C@[4,1] left lit): ` +
      'CW A@[2,1] and CCW B@[2,2] parallel-clash downward on T1 while CW D@[2,4] steps down col 4 and early-freezes at [4,4] as a sacrificial statue; ' +
      'A bounces CW left off lit bystander C@[4,1] onto [3,0], while B chains two CCW pivots—rightward off wall [5,2] on T4, then upward off early-frozen D@[4,4] on T6—into [3,3].',
    expectedTrap:
      'Covering all 4 arrows (16 naive covers) wakes C@[4,1] and breaks A’s leftward bank, while non-overlapping L4_1 placements drop B into [3,3] without delivering A to [3,0] (199 near-misses).',
    builderPitch:
      'All 6 Ch.1–Ch.3 causal events in one crisp 7-tick 1-wall exam (couplingDepth=6, 3 CCW turns, 199 near-misses, 4 arrows / 2 targets, 0 decorative walls).',
  });

  const recC = buildSwarmRecord(candC.level, candC.eval, {
    id: 'ch3-pivot-r1c',
    intent:
      `Compact 2-scrap, 2-wall 6x6 symmetric outward counter-pivot exam (S2@[2,3] overlapped with T4@[2,1] at ${ovC}, leaving bystander C@[4,2] lit): ` +
      'CW A@[2,2] and CCW B@[2,3] parallel-clash downward on T1, then simultaneously counter-pivot outward on T3—' +
      'A bounces CW left off lit bystander C@[4,2] onto [3,0] while B bounces CCW right off wall [4,3] and CCW up off wall [3,5] onto [1,4].',
    expectedTrap:
      'Naively covering all 3 arrows (16 legal covers) wakes bystander C@[4,2] into [3,0] while stranding A and B off-target, ' +
      'and non-overlapping S2/T4 layouts claim only one of the two targets (79 near-misses).',
    builderPitch:
      'Ultra-clean 2-piece tray (S2+T4, legalSpace=500) replacing Plus with compact tetrominoes, delivering a simultaneous T3 outward counter-pivot across 2 strictly load-bearing walls with solo=[3,4], naive=16, wake=54.',
  });

  const results = [recA, recB, recC];
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');

  console.log(`\nWrote ${results.length} Gold-tier ch3-09-pivot candidates to ${outPath} in ${((performance.now() - t0) / 1000).toFixed(2)}s\n`);
  console.log('| ID | Scraps | A/T | W | Legal | Naive | Wake | Solo | NM | CD | Ticks | CCW | Events |');
  console.log('|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---|');
  for (const r of results) {
    const m = r._swarm.metrics;
    console.log(
      `| ${r.id} | ${r.scraps.map((s) => s.id).join('+')} | ${r.arrows.length}/${r.targets.length} | ${r.walls.length} | ${m.totalPlacements} | ${m.naiveCoverCount} | ${m.wakeExactWinSet} | ${JSON.stringify(m.scrapSoloFreedom)} | ${m.nearMissCount} | ${m.couplingDepth} | ${m.ticks} | ${m.strictCCW ? `yes(${m.ccwTurns})` : 'NO'} | ${m.eventsHit.join(', ')} |`
    );
  }
  console.log('');
  for (const r of results) {
    console.log(`=== ${r.id} (${r._swarm.placementText}) ===`);
    console.log(r._swarm.asciiBoard);
    console.log(`Trace: ${r._swarm.traceText}\n`);
  }
}

main();
