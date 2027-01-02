#!/usr/bin/env node
/**
 * BLINK— Shared Hostile Solver & Anti-Slop Audit Library for Overnight Rework Pool
 * Uses src/engine.js and src/solver_core.js as single sources of truth.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeVisibilityGrid,
  hashOpticalGrid,
  isArrowAwake,
  isColoredEdgeWall,
  isPerimeterEdgeWall,
  isPerimeterSealed,
  opticalState,
  simulateBlink,
} from '../src/engine.js';

function isShadowCell(cell) {
  return opticalState(cell) === 'OPAQUE';
}
import {
  auditColoredEdgeWalls,
  auditInternalEdgeWalls,
  enumerateSingleBlinkPlacements,
  evaluateAudit,
  formatAsciiBoard,
  getLegalArrowCells,
  solveLevel,
} from '../src/solver_core.js';
import { detectOppositeGelBrakes, detectSilentChainBlocks } from './gold_metrics.js';
import { evaluateFunMetric } from './eval_fun_metric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export const DIRECT_INTERACTION_EVENTS = new Set([
  'CLASH_HEAD_ON',
  'CLASH_CONVERGE',
  'CLASH_PARALLEL',
  'STATUE_BOUNCE',
  'EARLY_FREEZE_STATUE',
  'SHARED_GEL_STATUE',
  'SHARED_SHADOW_STATUE',
  'SEAM_CLASH',
]);

export function loadReservedTitles(extraFiles = []) {
  const reserved = new Set();
  const files = [
    'src/levels/campaign.json',
    'src/levels/rework_candidates.json',
    ...extraFiles,
  ];
  for (const rel of files) {
    const full = path.resolve(ROOT_DIR, rel);
    if (!fs.existsSync(full)) continue;
    try {
      const list = JSON.parse(fs.readFileSync(full, 'utf8'));
      if (Array.isArray(list)) {
        for (const l of list) {
          if (l?.title) reserved.add(String(l.title).trim().toLowerCase());
        }
      }
    } catch (_) {}
  }
  return reserved;
}

export function structuralSignature(level) {
  const arrows = level.mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const scraps = level.scraps || level.pinnedScraps || [];
  const scrapSig = scraps
    .map((s) => `${s.kind || 'opaque'}:${(s.shape || []).map(([r, c]) => `${r}.${c}`).sort().join(',')}`)
    .sort()
    .join('|');
  const arrowSig = arrows
    .map((a) => `${a.polarity || 'dark'}:${a.color || 'black'}:${a.turn || 'CW'}`)
    .sort()
    .join('|');
  const sealed = isPerimeterSealed(level) ? 'sealed' : 'open';
  const cw = (level.edgeWalls || []).filter((e) => isColoredEdgeWall(e)).length;
  return `${level.mode}|B${level.blinks}|${level.rows}x${level.cols}|${sealed}|cw${cw}|${scrapSig}||${arrowSig}`;
}

export function checkAllArrowsParticipate(level, sol) {
  const arrows = level.mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const moved = new Set();
  const blinks = sol?.blinkResults || (sol ? [sol] : []);
  for (const br of blinks) {
    for (const f of br.frames || []) {
      for (const a of f.actions || []) {
        if (a.action === 'MOVE') moved.add(a.id);
      }
    }
  }
  const adj = new Map(arrows.map((a) => [a.id, new Set()]));
  const evLogs = [];
  for (const br of blinks) {
    for (const ev of br.eventLog || []) evLogs.push(ev);
  }
  if (evLogs.length === 0 && sol?.eventLog) evLogs.push(...sol.eventLog);

  const interacted = new Set();
  for (const ev of evLogs) {
    if (!DIRECT_INTERACTION_EVENTS.has(ev.event)) continue;
    const ids = ev.arrows || [];
    for (const id of ids) interacted.add(id);
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        adj.get(ids[i])?.add(ids[j]);
        adj.get(ids[j])?.add(ids[i]);
      }
    }
  }
  const unused = arrows.filter((a) => !moved.has(a.id) && !interacted.has(a.id)).map((a) => a.id);
  const visited = new Set();
  if (arrows.length > 0) {
    const q = [arrows[0].id];
    visited.add(arrows[0].id);
    while (q.length) {
      const cur = q.shift();
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          q.push(nxt);
        }
      }
    }
  }
  const isConnected = arrows.length <= 1 || visited.size === arrows.length;
  const decoupled = arrows.filter((a) => !visited.has(a.id)).map((a) => a.id);
  return { unused, allMoved: unused.length === 0, isConnected, decoupled };
}

export function checkWallsLoadBearing(level, audit) {
  const issues = [];
  const solKey = audit.effectiveSolutions?.[0]?.placementText || '';

  const walls = level.walls || [];
  for (let i = 0; i < walls.length; i++) {
    const mutated = { ...level, walls: walls.filter((_, idx) => idx !== i) };
    const mAudit = solveLevel(mutated);
    const mSolKey = mAudit.effectiveSolutions?.[0]?.placementText || '';
    if (mAudit.rawSolutions === 1 && mAudit.uniqueEffectiveSolutions === 1 && mSolKey === solKey) {
      issues.push(`redundant solid wall [${walls[i].join(',')}]`);
    }
  }

  const internalEdges = (level.edgeWalls || []).filter(
    (ew) => !isPerimeterEdgeWall(level.rows, level.cols, ew[0], ew[1], ew[2]) && !isColoredEdgeWall(ew)
  );
  if (internalEdges.length > 0) {
    const ewAudit = auditInternalEdgeWalls(level, audit);
    if (ewAudit && ewAudit.redundant && ewAudit.redundant.length > 0) {
      for (const r of ewAudit.redundant) {
        issues.push(`redundant internal edgeWall [${r.join(',')}]`);
      }
    }
  }

  const coloredEdges = (level.edgeWalls || []).filter((ew) => isColoredEdgeWall(ew));
  if (coloredEdges.length > 0) {
    const cwAudit = auditColoredEdgeWalls(level, audit);
    const failed = (cwAudit?.details || []).filter((d) => !d.loadBearing);
    for (const f of failed) {
      issues.push(`colored edgeWall [${f.edge.join(',')}] failed dual-ablation`);
    }
  }

  return { ok: issues.length === 0, issues };
}

export function checkPermanentBans(level) {
  const bans = [];
  if (level.allowUnusedScraps) bans.push('allowUnusedScraps banned');
  if (level.blinks === 3) bans.push('blinks: 3 banned');
  if (level.blinks === 2 && level.rows === 3 && level.cols === 3) bans.push('blinks: 2 on 3x3 banned');
  const arrows = level.mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const hasLight = arrows.some((a) => (a.polarity || 'dark') === 'light');
  const hasColoredWall = (level.edgeWalls || []).some((e) => isColoredEdgeWall(e));
  if (hasLight && hasColoredWall) bans.push('colored thin walls + polarity: "light" banned');
  if (arrows.length < 2 || arrows.length > 3) bans.push(`arrow count ${arrows.length} outside 2-3`);
  if (level.title && level.title.length > 12) bans.push(`title "${level.title}" > 12 chars`);
  return { ok: bans.length === 0, bans };
}

export function analyzePureLightStd1B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 1) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const startKeys = new Set((level.arrows || []).map((a) => `${a.r},${a.c}`));

  const emptyLevel = { ...level, scraps: [] };
  const openSim = simulateBlink(emptyLevel, level.arrows, [], { recordFrames: true });
  const openPathCells = new Set(startKeys);
  for (const f of openSim.frames || []) {
    for (const a of f.actions || []) {
      openPathCells.add(`${a.from[0]},${a.from[1]}`);
      if (a.action === 'MOVE') openPathCells.add(`${a.to[0]},${a.to[1]}`);
    }
  }
  const openNonTargetPath = new Set([...openPathCells].filter((k) => !targetKeys.has(k)));

  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
  const winLitNonTargetPath = new Set(startKeys);
  const frames = sol.blinkResults ? sol.blinkResults[0].frames : sol.frames || [];
  for (const f of frames) {
    for (const a of f.actions || []) {
      const fk = `${a.from[0]},${a.from[1]}`;
      if (!targetKeys.has(fk) && !isShadowCell(winGrid[a.from[0]][a.from[1]])) {
        winLitNonTargetPath.add(fk);
      }
      if (a.action === 'MOVE') {
        const tk = `${a.to[0]},${a.to[1]}`;
        if (!targetKeys.has(tk) && !isShadowCell(winGrid[a.to[0]][a.to[1]])) {
          winLitNonTargetPath.add(tk);
        }
      }
    }
  }

  let winCoversOpenLaneCell = false;
  for (const k of openNonTargetPath) {
    const [r, c] = k.split(',').map(Number);
    if (isShadowCell(winGrid[r][c])) {
      winCoversOpenLaneCell = true;
      break;
    }
  }

  const midFlightCatches = [];
  const evLog = sol.blinkResults ? sol.blinkResults[0].eventLog : sol.eventLog || [];
  for (const ev of evLog) {
    if (ev.event === 'LIGHT_CATCH' && ev.cell) {
      const k = `${ev.cell[0]},${ev.cell[1]}`;
      if (!targetKeys.has(k)) midFlightCatches.push(ev);
    }
  }

  const pinnedStarts = (level.arrows || []).filter((a) => isShadowCell(winGrid[a.r][a.c])).map((a) => a.id);

  const allP = enumerateSingleBlinkPlacements(level);
  const seenTargets = new Set();
  const seenDodgeStarts = new Set();
  const seenDodgeOpen = new Set();
  const seenDodgeWinLit = new Set();
  let dodgeOpenWins = 0;
  let dodgeWinLitWins = 0;
  let dodgeStartsFailing = 0;
  const winHash = hashOpticalGrid(winGrid);

  for (const p of allP) {
    const { grid: g } = computeVisibilityGrid(level.rows, level.cols, level.scraps, p);
    const h = hashOpticalGrid(g);

    let coversAllTargets = true;
    for (const [r, c] of level.targets || []) {
      if (!isShadowCell(g[r][c])) {
        coversAllTargets = false;
        break;
      }
    }
    if (!coversAllTargets) continue;

    seenTargets.add(h);

    let dodgesStarts = true;
    for (const a of level.arrows || []) {
      if (isShadowCell(g[a.r][a.c])) {
        dodgesStarts = false;
        break;
      }
    }
    if (dodgesStarts && !seenDodgeStarts.has(h)) {
      seenDodgeStarts.add(h);
      if (h !== winHash) dodgeStartsFailing++;
    }

    let dodgesOpen = true;
    for (const k of openNonTargetPath) {
      const [r, c] = k.split(',').map(Number);
      if (isShadowCell(g[r][c])) {
        dodgesOpen = false;
        break;
      }
    }
    if (dodgesOpen && !seenDodgeOpen.has(h)) {
      seenDodgeOpen.add(h);
      if (h === winHash) dodgeOpenWins++;
    }

    let dodgesWinLit = true;
    for (const k of winLitNonTargetPath) {
      const [r, c] = k.split(',').map(Number);
      if (isShadowCell(g[r][c])) {
        dodgesWinLit = false;
        break;
      }
    }
    if (dodgesWinLit && !seenDodgeWinLit.has(h)) {
      seenDodgeWinLit.add(h);
      if (h === winHash) dodgeWinLitWins++;
    }
  }

  const passesAntiAutopilot =
    (dodgeOpenWins === 0 && (winCoversOpenLaneCell || midFlightCatches.length > 0 || pinnedStarts.length > 0)) ||
    (seenDodgeWinLit.size >= 5 && dodgeStartsFailing >= 4);

  return {
    covTargetsGrids: seenTargets.size,
    covTargetsDodgeStartsGrids: seenDodgeStarts.size,
    covTargetsDodgeStartsFailing: dodgeStartsFailing,
    covTargetsDodgeOpenGrids: seenDodgeOpen.size,
    covTargetsDodgeOpenWins: dodgeOpenWins,
    covTargetsDodgeWinLitGrids: seenDodgeWinLit.size,
    covTargetsDodgeWinLitWins: dodgeWinLitWins,
    winCoversOpenLaneCell,
    midFlightCatches: midFlightCatches.length,
    pinnedStarts,
    totalScrapArea: (level.scraps || []).reduce((acc, s) => acc + s.shape.length, 0),
    passesAntiAutopilot,
  };
}

export function analyzePureLight2B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 2) return null;

  const oneBlinkAudit = solveLevel({ ...level, blinks: 1, requiredEvents: [] });
  const allP = enumerateSingleBlinkPlacements(level);
  let settledB1 = 0;
  let greedyTargetB1Wins = 0;
  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));

  for (const p1 of allP) {
    const sim1 = simulateBlink(level, level.arrows, p1);
    if (sim1.status !== 'SETTLED') continue;
    settledB1++;
    const landedOnTarget = sim1.finalArrows.some((a) => targetKeys.has(`${a.r},${a.c}`));
    if (landedOnTarget) {
      for (const p2 of allP) {
        const sim2 = simulateBlink(level, sim1.finalArrows, p2);
        if (sim2.status === 'SETTLED') {
          const finalSet = new Set(sim2.finalArrows.map((a) => `${a.r},${a.c}`));
          if ([...targetKeys].every((k) => finalSet.has(k))) {
            greedyTargetB1Wins++;
          }
        }
      }
    }
  }

  const simB1 = simulateBlink(level, level.arrows, sol.blinkPlacements[0], { recordFrames: true });
  const simB2 = simulateBlink(level, simB1.finalArrows, sol.blinkPlacements[1], { recordFrames: true });
  const { grid: b1Grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
  const b1PinnedArrows = (level.arrows || []).filter((a) => isShadowCell(b1Grid[a.r][a.c])).map((a) => a.id);
  const b1MovedArrows = new Set();
  for (const f of simB1.frames) for (const a of f.actions) if (a.action === 'MOVE') b1MovedArrows.add(a.id);
  const b2MovedArrows = new Set();
  for (const f of simB2.frames) for (const a of f.actions) if (a.action === 'MOVE') b2MovedArrows.add(a.id);

  return {
    oneBlinkWins: oneBlinkAudit.rawSolutions,
    settledB1,
    totalSingleBlink: allP.length,
    greedyTargetB1Wins,
    b1Ticks: simB1.ticks,
    b2Ticks: simB2.ticks,
    b1Events: simB1.events,
    b2Events: simB2.events,
    b1PinnedArrows,
    b1MovedCount: b1MovedArrows.size,
    b2MovedCount: b2MovedArrows.size,
    b1FinalArrows: simB1.finalArrows.map((a) => `${a.id}@(${a.r},${a.c})${a.dir}`),
  };
}

export function analyzeMixedStd1B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 1) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const darkArrows = (level.arrows || []).filter((a) => (a.polarity || 'dark') === 'dark');
  const lightArrows = (level.arrows || []).filter((a) => a.polarity === 'light');

  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
  const winLightTargets = (level.targets || []).filter(([r, c]) => isShadowCell(winGrid[r][c]));
  const winDarkTargets = (level.targets || []).filter(([r, c]) => !isShadowCell(winGrid[r][c]));

  const shadowNeedSet = new Set([
    ...darkArrows.map((a) => `${a.r},${a.c}`),
    ...winLightTargets.map(([r, c]) => `${r},${c}`),
  ]);
  let singleScrapShapeSnap = false;
  for (let i = 0; i < (level.scraps || []).length; i++) {
    const [ar, ac] = sol.blinkPlacements[0][i];
    const cells = new Set(level.scraps[i].shape.map(([dr, dc]) => `${ar + dr},${ac + dc}`));
    if (cells.size === shadowNeedSet.size && [...shadowNeedSet].every((k) => cells.has(k))) {
      singleScrapShapeSnap = true;
    }
  }

  const allP = enumerateSingleBlinkPlacements(level);
  let basicPolarityPlacements = 0;
  let strictPolarityPlacements = 0;
  const strictGrids = new Set();
  const basicGrids = new Set();

  for (const p of allP) {
    const { grid: g } = computeVisibilityGrid(level.rows, level.cols, level.scraps, p);
    const darkOk = darkArrows.every((a) => targetKeys.has(`${a.r},${a.c}`) || isShadowCell(g[a.r][a.c]));
    const lightOk = lightArrows.every((a) => !isShadowCell(g[a.r][a.c]));
    if (!darkOk || !lightOk) continue;

    basicPolarityPlacements++;
    const h = hashOpticalGrid(g);
    basicGrids.add(h);

    const targetsOk =
      winLightTargets.every(([r, c]) => isShadowCell(g[r][c])) &&
      winDarkTargets.every(([r, c]) => !isShadowCell(g[r][c]));
    if (targetsOk) {
      strictPolarityPlacements++;
      strictGrids.add(h);
    }
  }

  return {
    basicPolarityPlacements,
    basicPolarityGrids: basicGrids.size,
    strictPolarityPlacements,
    strictPolarityGrids: strictGrids.size,
    singleScrapShapeSnap,
    winLightTargets,
    winDarkTargets,
    hasSeamOrShared:
      (audit.eventsHit || []).includes('SEAM_CLASH') ||
      (audit.eventsHit || []).includes('SHARED_SHADOW_STATUE'),
  };
}

export function analyzeMixed2B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 2) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const allP = enumerateSingleBlinkPlacements(level);
  let settledB1 = 0;
  let greedyDarkB1Placements = 0;
  let greedyDarkB1Wins = 0;

  for (const p1 of allP) {
    const sim1 = simulateBlink(level, level.arrows, p1);
    if (sim1.status !== 'SETTLED') continue;
    settledB1++;

    const darkSolvedB1 = sim1.finalArrows.some(
      (a) => (a.polarity || 'dark') === 'dark' && targetKeys.has(`${a.r},${a.c}`)
    );
    if (darkSolvedB1) {
      greedyDarkB1Placements++;
      for (const p2 of allP) {
        const sim2 = simulateBlink(level, sim1.finalArrows, p2);
        if (sim2.status !== 'SETTLED') continue;
        const finalSet = new Set(sim2.finalArrows.map((a) => `${a.r},${a.c}`));
        if ([...targetKeys].every((k) => finalSet.has(k))) {
          greedyDarkB1Wins++;
        }
      }
    }
  }

  const oneBlinkAudit = solveLevel({ ...level, blinks: 1, requiredEvents: [] });
  const simB1 = simulateBlink(level, level.arrows, sol.blinkPlacements[0]);
  const simB2 = simulateBlink(level, simB1.finalArrows, sol.blinkPlacements[1]);

  return {
    oneBlinkWins: oneBlinkAudit.rawSolutions,
    settledB1,
    totalSingleBlink: allP.length,
    greedyDarkB1Placements,
    greedyDarkB1Wins,
    b1Ticks: simB1.ticks,
    b2Ticks: simB2.ticks,
    b1Events: simB1.events,
    b2Events: simB2.events,
    b1FinalArrows: simB1.finalArrows.map((a) => `${a.id}(${a.polarity || 'd'})@(${a.r},${a.c})${a.dir}`),
  };
}

export function analyzeCh1Std1B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 1) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const offTargetArrows = (level.arrows || []).filter((a) => !targetKeys.has(`${a.r},${a.c}`));
  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
  const winHash = hashOpticalGrid(winGrid);

  const allP = enumerateSingleBlinkPlacements(level);
  const naiveGrids = new Set();
  let naiveWins = 0;

  for (const p of allP) {
    const { grid: g } = computeVisibilityGrid(level.rows, level.cols, level.scraps, p);
    const covArrows = offTargetArrows.every((a) => isShadowCell(g[a.r][a.c]));
    const dodgeTargets = (level.targets || []).every(([r, c]) => !isShadowCell(g[r][c]));
    if (covArrows && dodgeTargets) {
      const h = hashOpticalGrid(g);
      if (!naiveGrids.has(h)) {
        naiveGrids.add(h);
        if (h === winHash) naiveWins++;
      }
    }
  }

  return {
    naiveCoverDodgeGrids: naiveGrids.size,
    naiveCoverDodgeWins: naiveWins,
    passesCh1Gate: naiveWins === 0 || naiveGrids.size >= 6,
  };
}

export function analyzeCh4OpticsStd1B(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 1) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const arrows = level.arrows || [];
  const { grid: winGrid } = computeVisibilityGrid(level.rows, level.cols, level.scraps, sol.blinkPlacements[0]);
  const winHash = hashOpticalGrid(winGrid);

  const targetWinnerColor = new Map();
  for (const a of sol.finalArrows || []) {
    const k = `${a.r},${a.c}`;
    if (targetKeys.has(k)) targetWinnerColor.set(k, a.color || 'black');
  }

  const allP = enumerateSingleBlinkPlacements(level);
  const colorMatchedGrids = new Set();
  let colorMatchedWins = 0;

  for (const p of allP) {
    const { grid: g } = computeVisibilityGrid(level.rows, level.cols, level.scraps, p);
    const arrowsWake = arrows.every((a) => {
      if (targetKeys.has(`${a.r},${a.c}`)) return true;
      return isArrowAwake(g[a.r][a.c], a.color || 'black', a.polarity || 'dark');
    });
    if (!arrowsWake) continue;

    const targetsBrake = (level.targets || []).every(([r, c]) => {
      const col = targetWinnerColor.get(`${r},${c}`) || 'black';
      return !isArrowAwake(g[r][c], col, 'dark');
    });
    if (!targetsBrake) continue;

    const h = hashOpticalGrid(g);
    if (!colorMatchedGrids.has(h)) {
      colorMatchedGrids.add(h);
      if (h === winHash) colorMatchedWins++;
    }
  }

  const oppositeBrakes = detectOppositeGelBrakes(level, sol, sol.blinkPlacements).length;
  const opticalEvents = new Set();
  for (const ev of audit.eventsHit || []) {
    if (['SHARED_GEL_STATUE', 'OPAQUE_POCKET_WAKE', 'SINGLE_GEL_BRAKE_BLACK'].includes(ev)) {
      opticalEvents.add(ev);
    }
  }
  if (oppositeBrakes > 0) opticalEvents.add('OPPOSITE_GEL_BRAKE');

  const colorById = new Map(arrows.map((a) => [a.id, a.color || 'black']));
  let crossColorInteraction = false;
  const evLogs = sol.blinkResults ? sol.blinkResults[0].eventLog : sol.eventLog || [];
  for (const ev of evLogs) {
    if (DIRECT_INTERACTION_EVENTS.has(ev.event) && (ev.arrows || []).length >= 2) {
      const cols = new Set(ev.arrows.map((id) => colorById.get(id)));
      if (cols.size >= 2) crossColorInteraction = true;
    }
  }

  return {
    colorMatchedGrids: colorMatchedGrids.size,
    colorMatchedWins,
    opticalEvents: [...opticalEvents],
    oppositeBrakes,
    crossColorInteraction,
    passesCh4Gate:
      (colorMatchedWins === 0 || colorMatchedGrids.size >= 5) &&
      opticalEvents.size >= 2 &&
      crossColorInteraction,
  };
}

export function analyzeCh5DoubleBlink(level, audit) {
  const sol = audit.effectiveSolutions?.[0];
  if (!sol || level.mode !== 'standard' || level.blinks !== 2) return null;

  const targetKeys = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
  const allP = enumerateSingleBlinkPlacements(level);
  let settledB1 = 0;
  let greedyB1TargetGrabPlacements = 0;
  let greedyB1TargetGrabWins = 0;

  for (const p1 of allP) {
    const sim1 = simulateBlink(level, level.arrows, p1);
    if (sim1.status !== 'SETTLED') continue;
    settledB1++;
    const startMap = new Map((level.arrows || []).map((a) => [a.id, `${a.r},${a.c}`]));
    const grabbedTarget = sim1.finalArrows.some(
      (a) => targetKeys.has(`${a.r},${a.c}`) && startMap.get(a.id) !== `${a.r},${a.c}`
    );
    if (grabbedTarget) {
      greedyB1TargetGrabPlacements++;
      for (const p2 of allP) {
        const sim2 = simulateBlink(level, sim1.finalArrows, p2);
        if (sim2.status !== 'SETTLED') continue;
        const finalSet = new Set(sim2.finalArrows.map((a) => `${a.r},${a.c}`));
        if ([...targetKeys].every((k) => finalSet.has(k))) {
          greedyB1TargetGrabWins++;
        }
      }
    }
  }

  const oneBlinkAudit = solveLevel({ ...level, blinks: 1, requiredEvents: [] });
  const simB1 = simulateBlink(level, level.arrows, sol.blinkPlacements[0]);
  const simB2 = simulateBlink(level, simB1.finalArrows, sol.blinkPlacements[1]);

  return {
    oneBlinkWins: oneBlinkAudit.rawSolutions,
    settledB1,
    greedyB1TargetGrabPlacements,
    greedyB1TargetGrabWins,
    b1Ticks: simB1.ticks,
    b2Ticks: simB2.ticks,
    b1Events: simB1.events,
    b2Events: simB2.events,
    passesCh5Gate: oneBlinkAudit.rawSolutions === 0 && greedyB1TargetGrabWins === 0,
  };
}

export function analyzeSwitcheroo(level, audit) {
  if (level.mode !== 'switcheroo') return null;
  const { grid } = computeVisibilityGrid(level.rows, level.cols, level.scraps || level.pinnedScraps || []);
  const legalCells = getLegalArrowCells(level);
  const arrows = level.trayArrows || [];

  const awakeCellsPerArrow = arrows.map((a) =>
    legalCells.filter(([r, c]) => isArrowAwake(grid[r][c], a.color || 'black', a.polarity || 'dark'))
  );

  let allAwakePlacements = 0;
  function countPerms(idx, used) {
    if (idx === arrows.length) {
      allAwakePlacements++;
      return;
    }
    for (const [r, c] of awakeCellsPerArrow[idx]) {
      const k = `${r},${c}`;
      if (used.has(k)) continue;
      used.add(k);
      countPerms(idx + 1, used);
      used.delete(k);
    }
  }
  countPerms(0, new Set());

  const soloReach = {};
  for (const [tr, tc] of level.targets || []) {
    soloReach[`${tr},${tc}`] = [];
  }
  for (const a of arrows) {
    const reached = new Set();
    for (const [r, c] of legalCells) {
      const sim = simulateBlink(level, [{ ...a, r, c }], null);
      if (sim.status === 'SETTLED') {
        const fa = sim.finalArrows[0];
        const k = `${fa.r},${fa.c}`;
        if (k in soloReach) reached.add(k);
      }
    }
    for (const k of reached) soloReach[k].push(a.id);
  }

  return {
    legalCellCount: legalCells.length,
    awakeCounts: arrows.map((a, i) => `${a.id}:${awakeCellsPerArrow[i].length}`),
    allAwakePlacements,
    soloReach,
  };
}

export function fullCandidateAudit(level, { reservedTitles = null } = {}) {
  const banCheck = checkPermanentBans(level);
  const audit = solveLevel(level);
  const evalRes = evaluateAudit(level, audit);
  const fun = evaluateFunMetric(level, { audit });
  const sol = audit.effectiveSolutions?.[0] || null;
  const participation = sol
    ? checkAllArrowsParticipate(level, sol)
    : { allMoved: false, isConnected: false, unused: [], decoupled: [] };
  const wallsCheck =
    audit.rawSolutions === 1 ? checkWallsLoadBearing(level, audit) : { ok: false, issues: ['raw != 1'] };
  const silentChainBlocks = sol ? detectSilentChainBlocks(sol).length : 0;
  const hasEarlyFreezeStatue = (audit.eventsHit || []).includes('EARLY_FREEZE_STATUE');

  const arrows = level.mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
  const hasLight = arrows.some((a) => (a.polarity || 'dark') === 'light');
  const hasDark = arrows.some((a) => (a.polarity || 'dark') === 'dark');
  const isPureLight = hasLight && !hasDark;
  const isMixed = hasLight && hasDark;
  const hasGels = (level.scraps || level.pinnedScraps || []).some((s) => s.kind === 'red' || s.kind === 'blue');

  const waveDetails = {};
  if (isPureLight && level.mode === 'standard' && level.blinks === 1) {
    waveDetails.pureLight1B = analyzePureLightStd1B(level, audit);
  }
  if (isPureLight && level.mode === 'standard' && level.blinks === 2) {
    waveDetails.pureLight2B = analyzePureLight2B(level, audit);
  }
  if (isMixed && level.mode === 'standard' && level.blinks === 1) {
    waveDetails.mixed1B = analyzeMixedStd1B(level, audit);
  }
  if (isMixed && level.mode === 'standard' && level.blinks === 2) {
    waveDetails.mixed2B = analyzeMixed2B(level, audit);
  }
  if (!hasLight && !hasGels && level.mode === 'standard' && level.blinks === 1) {
    waveDetails.ch1Std1B = analyzeCh1Std1B(level, audit);
  }
  if (!hasLight && hasGels && level.mode === 'standard' && level.blinks === 1) {
    waveDetails.ch4Optics1B = analyzeCh4OpticsStd1B(level, audit);
  }
  if (!hasLight && level.mode === 'standard' && level.blinks === 2) {
    waveDetails.ch5DoubleBlink = analyzeCh5DoubleBlink(level, audit);
  }
  if (level.mode === 'switcheroo') {
    waveDetails.switcheroo = analyzeSwitcheroo(level, audit);
  }

  const minS = level.blinks === 2 ? 80 : 40;
  const titleConflict =
    reservedTitles && level.title && reservedTitles.has(String(level.title).trim().toLowerCase());

  const hardFailures = [];
  if (!banCheck.ok) hardFailures.push(...banCheck.bans);
  if (audit.rawSolutions !== 1) hardFailures.push(`raw=${audit.rawSolutions}`);
  if (audit.uniqueEffectiveSolutions !== 1) hardFailures.push(`eff=${audit.uniqueEffectiveSolutions}`);
  if (evalRes.status !== 'PASS' || evalRes.warnings.length > 0) {
    hardFailures.push(`verify=${evalRes.status} [${evalRes.warnings.join('; ')}]`);
  }
  if (audit.hasDeadDumpOverlap) hardFailures.push('hasDeadDumpOverlap');
  if (!participation.allMoved) hardFailures.push(`unused arrows: ${participation.unused.join(',')}`);
  if (fun.hasDecoupledArrow) hardFailures.push(`decoupled arrows: ${(fun.zeroInteractionArrows || []).join(',') || 'disconnected'}`);
  if (!wallsCheck.ok) hardFailures.push(...wallsCheck.issues);
  if (audit.totalPlacements < minS) hardFailures.push(`|S|=${audit.totalPlacements} < ${minS}`);
  if ((fun.localLoopRate ?? 0) >= 0.15) hardFailures.push(`localLoopRate=${fun.localLoopRate.toFixed(3)} >= 0.15`);
  if (audit.minTicks < 4 || audit.minTicks > 8) hardFailures.push(`ticks=${audit.minTicks} outside 4-8`);
  if (silentChainBlocks > 0) hardFailures.push(`silentChainBlocks=${silentChainBlocks}`);
  if (titleConflict) hardFailures.push(`title collision: ${level.title}`);

  return {
    ok: hardFailures.length === 0,
    hardFailures,
    audit,
    evalRes,
    fun,
    participation,
    wallsCheck,
    silentChainBlocks,
    hasEarlyFreezeStatue,
    waveDetails,
    signature: structuralSignature(level),
  };
}

export function printAuditBrief(level, res = null) {
  const r = res || fullCandidateAudit(level);
  const { audit, fun, waveDetails } = r;
  const sol = audit.effectiveSolutions?.[0];
  const lines = [];
  lines.push(`=== ${level.id} ("${level.title}") | Ch.${level.chapter} | ${level.mode} B${level.blinks} | ${level.rows}x${level.cols} | sealed=${isPerimeterSealed(level)} ===`);
  lines.push(`Replaces: ${level.replaces || 'n/a'} | Role: ${level.role}`);
  lines.push(`ASCII Board:\n${formatAsciiBoard(level)}`);
  if (level.walls?.length) lines.push(`Walls: ${JSON.stringify(level.walls)}`);
  if (level.edgeWalls?.length) {
    const nonPerim = level.edgeWalls.filter((e) => !isPerimeterEdgeWall(level.rows, level.cols, e[0], e[1], e[2]) || isColoredEdgeWall(e));
    lines.push(`EdgeWalls: total=${level.edgeWalls.length}, sealed=${isPerimeterSealed(level)}, special=${JSON.stringify(nonPerim)}`);
  }
  lines.push(`Targets: ${JSON.stringify(level.targets)}`);
  const arrows = level.mode === 'switcheroo' ? level.trayArrows : level.arrows;
  lines.push(`Arrows: ${arrows.map((a) => `${a.id}(${a.polarity || 'dark'},${a.color || 'black'},${a.dir},${a.turn}${a.r !== undefined ? `@[${a.r},${a.c}]` : ''})`).join(' | ')}`);
  const scraps = level.scraps || level.pinnedScraps || [];
  lines.push(`Scraps: ${scraps.map((s) => `${s.id}(${s.kind || 'opaque'},len=${s.shape.length}${s.pinnedAt ? `,pin=[${s.pinnedAt}]` : ''},${JSON.stringify(s.shape)})`).join(' | ')}`);
  lines.push(`Solver: raw=${audit.rawSolutions} eff=${audit.uniqueEffectiveSolutions} |S|=${audit.totalPlacements} nm=${audit.nearMissCount} ticks=${audit.minTicks} depth=${audit.couplingDepth} locL=${(fun.localLoopRate ?? 0).toFixed(3)} efs=${r.hasEarlyFreezeStatue} sil=${r.silentChainBlocks} events=[${(audit.eventsHit || []).join(',')}]`);
  lines.push(`HardGate: ${r.ok ? 'PASS' : 'FAIL: ' + r.hardFailures.join(' | ')}`);
  if (sol) {
    lines.push(`Solution: ${sol.placementText}`);
    lines.push(`Trace: ${sol.traceText}`);
  }
  lines.push(`WaveMetrics: ${JSON.stringify(waveDetails)}`);
  return lines.join('\n');
}
