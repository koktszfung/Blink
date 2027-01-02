#!/usr/bin/env node
/**
 * BLINK— Wave 4B Miner: Open-Grid Optics-Wall Switcheroo & Double Blink Gems (Chapter 9)
 * Strictly enforces:
 *   - 4x4 or 4x5 open grid (ZERO 3x3 wall-maze clutter!)
 *   - <= 1 solid block wall, 1-2 colored thin walls (strict dual-ablation passing!)
 *   - |S| >= 60 (1B Sw) / >= 80 (2B), allAwake >= 24 (Sw), zero EARLY_FREEZE_STATUE, 4-8 ticks
 *   - All arrows dark polarity (never mixes colored walls with light polarity!)
 *   - Greedy Blink-1 target grab === 0 on all 2B boards; real arrow coupling on Sw boards
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeVisibilityGrid, simulateBlink } from '../src/engine.js';
import { enumerateSingleBlinkPlacements, getLegalScrapAnchors, solveLevel } from '../src/solver_core.js';
import { SHAPES, mulberry32 } from './gold_metrics.js';
import { fullCandidateAudit, structuralSignature } from './rework_audit_lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIRS = ['U', 'R', 'D', 'L'];
const TURNS = ['CW', 'CCW'];
const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];
const makeScrap = (id, shapeKey, kind = 'opaque', pinnedAt = undefined) => {
  const s = { id, kind, shape: SHAPES[shapeKey] };
  if (pinnedAt) s.pinnedAt = pinnedAt;
  return s;
};

function hasDeadDump(rows, cols, scraps, anchors) {
  if (scraps.length < 2) return false;
  const counts = new Uint8Array(rows * cols);
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    for (const [dr, dc] of scraps[s].shape) counts[(ar + dr) * cols + (ac + dc)]++;
  }
  for (let s = 0; s < scraps.length; s++) {
    const [ar, ac] = anchors[s];
    let uniq = 0;
    for (const [dr, dc] of scraps[s].shape) if (counts[(ar + dr) * cols + (ac + dc)] === 1) { uniq++; break; }
    if (uniq === 0) return true;
  }
  return false;
}

function randomColoredEdgeWalls(rand, rows, cols, count, preferCenter = false) {
  const edges = [];
  const used = new Set();
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 25; tries++) {
      const orient = rand() < 0.5 ? 'H' : 'V';
      let r, c;
      if (preferCenter) {
        r = orient === 'H' ? 1 + Math.floor(rand() * (rows - 1)) : (rows > 2 ? 1 + Math.floor(rand() * (rows - 2)) : Math.floor(rand() * rows));
        c = orient === 'V' ? 1 + Math.floor(rand() * (cols - 1)) : (cols > 2 ? 1 + Math.floor(rand() * (cols - 2)) : Math.floor(rand() * cols));
      } else {
        r = orient === 'H' ? 1 + Math.floor(rand() * (rows - 1)) : Math.floor(rand() * rows);
        c = orient === 'V' ? 1 + Math.floor(rand() * (cols - 1)) : Math.floor(rand() * cols);
      }
      const k = `${r},${c},${orient}`;
      if (used.has(k)) continue;
      used.add(k);
      edges.push([r, c, orient, rand() < 0.5 ? 'red' : 'blue']);
      break;
    }
  }
  return edges;
}

// Cells on the two sides / aligned lane of a colored edge wall [r, c, orient, color]
function alignedCellsForWall(rows, cols, ew, wallSet) {
  const [er, ec, orient] = ew;
  const cells = [];
  if (orient === 'H') {
    for (let r = 0; r < rows; r++) if (!wallSet.has(`${r},${ec}`)) cells.push([r, ec]);
  } else {
    for (let c = 0; c < cols; c++) if (!wallSet.has(`${er},${c}`)) cells.push([er, c]);
  }
  return cells;
}

// 4B-Sw: Open 4x4/4x5 Optics-Wall Switcheroo with real arrow coupling (clash or statue)
function mineOpticWallSw(rand, targetCount = 6, maxAttempts = 60000) {
  const pinShapes = ['H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'R2x3', 'R3x2'];
  const colorSets = [['red', 'blue', 'black'], ['red', 'red', 'blue'], ['red', 'blue', 'blue']];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 4, cols = rand() < 0.5 ? 4 : 5;
    const scraps = Array.from({ length: 2 }, (_, i) => {
      const k = pick(rand, pinShapes);
      return makeScrap(`${k}_${i + 1}`, k, 'opaque', pick(rand, getLegalScrapAnchors({ rows, cols }, { shape: SHAPES[k] })));
    });
    const { grid } = computeVisibilityGrid(rows, cols, scraps);
    const walls = rand() < 0.35 ? [[Math.floor(rand() * rows), Math.floor(rand() * cols)]] : [];
    const wallSet = new Set(walls.map((w) => w.join(',')));
    const shadow = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`) && grid[r][c].hasOpaque) shadow.push([r, c]);
    if (shadow.length < 5 || shadow.length > 9) continue;

    const edgeWalls = randomColoredEdgeWalls(rand, rows, cols, rand() < 0.65 ? 1 : 2, true);
    let hit = false;
    for (let trial = 0; trial < 14 && !hit; trial++) {
      const colsArr = pick(rand, colorSets);
      const idx = [];
      while (idx.length < colsArr.length) { const v = Math.floor(rand() * shadow.length); if (!idx.includes(v)) idx.push(v); }
      const counts = { red: 0, blue: 0, black: 0 };
      const placed = colsArr.map((col, i) => {
        counts[col]++;
        const prefix = col === 'red' ? 'R' : col === 'blue' ? 'B' : 'K';
        return { id: `${prefix}${counts[col]}`, r: shadow[idx[i]][0], c: shadow[idx[i]][1], dir: pick(rand, DIRS), turn: pick(rand, TURNS), color: col, polarity: 'dark' };
      });
      const trayArrows = placed.map(({ r, c, ...rest }) => rest);
      const draft = {
        id: `rw-ch9-sw-${results.length + 1}`, chapter: 9, title: `OptSw${results.length + 1}`, role: 'exercise',
        mode: 'switcheroo', rows, cols, blinks: 1, walls, edgeWalls, targets: [], trayArrows, scraps, requiredEvents: [],
      };
      const sim = simulateBlink(draft, placed, null, { recordFrames: true });
      if (sim.status !== 'SETTLED' || sim.ticks < 4 || sim.ticks > 8 || sim.events.includes('EARLY_FREEZE_STATUE')) continue;
      if (!sim.events.includes('COLOR_WALL_PASS') || !sim.events.includes('COLOR_WALL_BOUNCE')) continue;
      if (!sim.events.some((e) => e.startsWith('CLASH_') || e === 'STATUE_BOUNCE')) continue;

      const finals = sim.finalArrows;
      const startSet = new Set(placed.map((a) => `${a.r},${a.c}`));
      if (finals.some((f) => grid[f.r][f.c].hasOpaque || wallSet.has(`${f.r},${f.c}`) || startSet.has(`${f.r},${f.c}`))) continue;

      const cand = { ...draft, targets: finals.map((f) => [f.r, f.c]) };
      const qa = solveLevel(cand, { maxStates: 6000 });
      if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1) continue;
      if (qa.nonLoadBearingColoredWalls && qa.nonLoadBearingColoredWalls.length > 0) continue;

      const req = ['COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'];
      for (const e of ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE']) if (qa.eventsHit.includes(e)) { req.push(e); break; }
      cand.requiredEvents = req;

      const res = fullCandidateAudit(cand);
      if (!res.ok || res.audit.totalPlacements < 60) continue;
      const sw = res.waveDetails.switcheroo;
      if (!sw || sw.allAwakePlacements < 24) continue;

      const sig = structuralSignature(cand);
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig); hit = true;
      results.push({ bucket: '4B-ow-sw', level: cand });
      console.log(`  [4B-Sw] #${results.length}: ${rows}x${cols} ${colsArr.join('+')} cw=${edgeWalls.length} |S|=${res.audit.totalPlacements} allAw=${sw.allAwakePlacements} t=${res.audit.minTicks} ev=[${res.audit.eventsHit.join(',')}]`);
    }
  }
  return results;
}

// 4B-2B: Open 4x4/4x5 Optics-Wall Double Blink (wall-aligned seeding for high hit rate!)
function mineOpticWall2B(rand, targetCount = 10, maxAttempts = 50000) {
  const shapes1 = ['H2', 'V2', 'H3', 'V3', 'S2', 'L3_TL', 'L3_TR', 'L3', 'L3_BR', 'T4', 'T4_D', 'T4_L', 'T4_R'];
  const results = [];
  const seenSigs = new Set();

  for (let attempt = 0; attempt < maxAttempts && results.length < targetCount; attempt++) {
    const rows = 4, cols = rand() < 0.4 ? 4 : 5;
    const k = pick(rand, shapes1);
    const scraps = [makeScrap(`${k}_1`, k, 'opaque')];
    const allP = enumerateSingleBlinkPlacements({ rows, cols, scraps });
    if (allP.length < 9 || allP.length > 20) continue;

    const walls = rand() < 0.35 ? [[Math.floor(rand() * rows), Math.floor(rand() * cols)]] : [];
    const wallSet = new Set(walls.map((w) => w.join(',')));
    const edgeWalls = randomColoredEdgeWalls(rand, rows, cols, rand() < 0.7 ? 1 : 2, true);
    const ew0 = edgeWalls[0];
    const wColor = ew0[3];
    const oppColor = wColor === 'red' ? 'blue' : 'red';

    const aligned = alignedCellsForWall(rows, cols, ew0, wallSet);
    if (aligned.length < 2) continue;

    const open = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (!wallSet.has(`${r},${c}`)) open.push([r, c]);

    // 2 or 3 arrows: Arrow 0 matches wall color (aligned), Arrow 1 mismatches wall color (aligned or adjacent), optional Arrow 2
    const numArrows = rand() < 0.5 ? 2 : 3;
    const chosenCells = [];
    const usedCell = new Set();

    // Pick 1-2 aligned cells so arrows actually interact with the colored wall!
    const a0Cell = pick(rand, aligned);
    chosenCells.push(a0Cell); usedCell.add(a0Cell.join(','));
    const a1Pool = rand() < 0.75 ? aligned.filter((x) => !usedCell.has(x.join(','))) : open.filter((x) => !usedCell.has(x.join(',')));
    if (a1Pool.length === 0) continue;
    const a1Cell = pick(rand, a1Pool);
    chosenCells.push(a1Cell); usedCell.add(a1Cell.join(','));

    if (numArrows === 3) {
      const rem = open.filter((x) => !usedCell.has(x.join(',')));
      if (rem.length === 0) continue;
      const a2Cell = pick(rand, rem);
      chosenCells.push(a2Cell); usedCell.add(a2Cell.join(','));
    }

    const colsArr = [wColor, rand() < 0.7 ? oppColor : 'black'];
    if (numArrows === 3) colsArr.push(pick(rand, ['red', 'blue', 'black']));

    // Bias initial direction of aligned arrows toward the wall (or random 35% of the time)
    const dirTowardWall = (cell) => {
      if (rand() < 0.35) return pick(rand, DIRS);
      if (ew0[2] === 'H') return cell[0] < ew0[0] ? 'D' : 'U';
      return cell[1] < ew0[1] ? 'R' : 'L';
    };

    const counts = { red: 0, blue: 0, black: 0 };
    const arrows = colsArr.map((col, i) => {
      counts[col]++;
      const prefix = col === 'red' ? 'R' : col === 'blue' ? 'B' : 'K';
      const dir = i < 2 ? dirTowardWall(chosenCells[i]) : pick(rand, DIRS);
      return { id: `${prefix}${counts[col]}`, r: chosenCells[i][0], c: chosenCells[i][1], dir, turn: pick(rand, TURNS), color: col, polarity: 'dark' };
    });

    const draft = {
      id: `rw-ch9-2b-${results.length + 1}`, chapter: 9, title: `Opt2B${results.length + 1}`, role: 'exercise',
      mode: 'standard', rows, cols, blinks: 2, walls, edgeWalls, targets: [], arrows, scraps, requiredEvents: [],
    };

    const settledB1 = [];
    for (const p1 of allP) {
      const sim1 = simulateBlink(draft, arrows, p1, { recordFrames: true });
      if (sim1.status === 'SETTLED' && sim1.ticks >= 1 && sim1.ticks <= 4 && !sim1.events.includes('EARLY_FREEZE_STATUE')) {
        const b1M = new Set();
        for (const f of sim1.frames) for (const a of f.actions) if (a.action === 'MOVE') b1M.add(a.id);
        if (b1M.size > 0) settledB1.push({ p1, sim1, b1M });
      }
    }
    if (settledB1.length < 3) continue;

    // Prioritize B1 that already hits a colored wall event or has interesting staging
    const cwB1 = settledB1.filter(({ sim1 }) => sim1.events.includes('COLOR_WALL_BOUNCE') || sim1.events.includes('COLOR_WALL_PASS'));
    const b1Pool = cwB1.length > 0 ? cwB1 : settledB1;

    let found = false;
    for (let t1 = 0; t1 < Math.min(5, b1Pool.length) && !found; t1++) {
      const { p1, sim1, b1M } = b1Pool[Math.floor(rand() * b1Pool.length)];
      for (const p2 of allP) {
        if (found) break;
        const sim2 = simulateBlink(draft, sim1.finalArrows, p2, { recordFrames: true });
        if (sim2.status !== 'SETTLED' || sim2.ticks < 2 || sim2.ticks > 6) continue;
        const tot = sim1.ticks + sim2.ticks;
        if (tot < 4 || tot > 8) continue;
        if (sim2.events.includes('EARLY_FREEZE_STATUE')) continue;

        const b2M = new Set();
        for (const f of sim2.frames) for (const a of f.actions) if (a.action === 'MOVE') b2M.add(a.id);
        if (b2M.size === 0 || new Set([...b1M, ...b2M]).size < colsArr.length) continue;

        const evs = new Set([...sim1.events, ...sim2.events]);
        if (!evs.has('COLOR_WALL_PASS') || !evs.has('COLOR_WALL_BOUNCE')) continue;

        const finals = sim2.finalArrows;
        const startSet = new Set(arrows.map((a) => `${a.r},${a.c}`));
        if (finals.some((f) => startSet.has(`${f.r},${f.c}`))) continue;

        const targets = finals.map((f) => [f.r, f.c]);
        const tSet = new Set(targets.map((t) => t.join(',')));
        if (sim1.finalArrows.some((a) => tSet.has(`${a.r},${a.c}`))) continue;

        const cand = { ...draft, targets };
        const qa = solveLevel(cand, { maxStates: 6000 });
        if (qa.rawSolutions !== 1 || qa.uniqueEffectiveSolutions !== 1 || qa.hasDeadDumpOverlap) continue;
        if (!qa.eventsHit.includes('MULTI_BLINK_REQUIRED')) continue;
        if (qa.nonLoadBearingColoredWalls && qa.nonLoadBearingColoredWalls.length > 0) continue;

        const req = ['MULTI_BLINK_REQUIRED', 'COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'];
        for (const e of ['CLASH_HEAD_ON', 'CLASH_CONVERGE', 'CLASH_PARALLEL', 'STATUE_BOUNCE']) if (qa.eventsHit.includes(e)) { req.push(e); break; }
        cand.requiredEvents = req;

        const res = fullCandidateAudit(cand);
        if (!res.ok || res.fun.isFrontLoadedMopUp) continue;
        const c5 = res.waveDetails.ch5DoubleBlink;
        if (!c5 || !c5.passesCh5Gate) continue;

        const sig = structuralSignature(cand);
        if (seenSigs.has(sig)) continue;
        seenSigs.add(sig); found = true;
        results.push({ bucket: '4B-ow-2b', level: cand });
        console.log(`  [4B-2B] #${results.length}: ${rows}x${cols} ${colsArr.join('+')} cw=${edgeWalls.length} ${k} |S|=${res.audit.totalPlacements} t=${sim1.ticks}+${sim2.ticks} sB1=${c5.settledB1} gW=${c5.greedyB1TargetGrabWins} ev=[${res.audit.eventsHit.join(',')}]`);
      }
    }
  }
  return results;
}

const seed = Number(process.argv[2]) || 202701055;
const rand = mulberry32(seed);
console.log(`=== Mining Wave 4B (Open-Grid Optics-Wall 2B & Coupled Sw) seed=${seed} ===`);
const b2 = mineOpticWall2B(rand, 10, 50000);
const sw = mineOpticWallSw(rand, 6, 55000);

const outPath = path.join(ROOT_DIR, 'tools/wave4b_shortlist.json');
const existing = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : [];
const merged = [...existing, ...b2, ...sw];
fs.writeFileSync(outPath, JSON.stringify(merged, null, 2));
console.log(`\nSummary Wave 4B: added 2B=${b2.length}, SwC=${sw.length} | Shortlist total=${merged.length}`);
