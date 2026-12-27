import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAudit, solveLevel } from '../src/solver_core.js';

test('solver_core computes naiveCoverCount, visualFitRisk, nearMissCount, couplingDepth, and branchingRatio', () => {
  // Visual-fit pipe-connect exercise: 2 arrows, 2 targets, naiveCoverCount <= 2
  const pipeConnectExercise = {
    id: 'test-pipe-connect',
    chapter: 3,
    title: 'PipeTest',
    role: 'exercise',
    mode: 'standard',
    rows: 5,
    cols: 5,
    blinks: 1,
    walls: [[2, 2], [2, 3]],
    targets: [[1, 1], [0, 2]],
    arrows: [
      { id: 'A', r: 2, c: 0, dir: 'R', turn: 'CCW', color: 'black' },
      { id: 'B', r: 0, c: 3, dir: 'D', turn: 'CW', color: 'black' },
    ],
    scraps: [
      { id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] },
      { id: 'L3_BR', kind: 'opaque', shape: [[0, 1], [1, 0], [1, 1]] },
    ],
    requiredEvents: ['WALL_BOUNCE', 'EARLY_FREEZE_STATUE', 'STATUE_BOUNCE'],
  };

  const audit = solveLevel(pipeConnectExercise);
  assert.equal(audit.rawSolutions, 1);
  assert.equal(audit.uniqueEffectiveSolutions, 1);
  assert.equal(typeof audit.naiveCoverCount, 'number');
  assert.ok(audit.naiveCoverCount <= 2, `Expected naiveCoverCount <= 2, got ${audit.naiveCoverCount}`);
  assert.equal(audit.visualFitRisk, true);
  assert.equal(audit.couplingDepth, 3);
  assert.equal(audit.branchingRatio, audit.solutionRatio);
  assert.equal(audit.legalSpace, audit.totalPlacements);
  assert.ok(audit.nearMissCount >= 0);

  const evalRes = evaluateAudit(pipeConnectExercise, audit);
  assert.equal(evalRes.status, 'WARN');
  assert.ok(evalRes.criticFlags.includes('VISUAL_FIT_RISK'));
});

test('solver_core respects maxStates budget guard for browser safety', () => {
  const bigLevel = {
    id: 'test-budget',
    chapter: 5,
    title: 'Budget',
    role: 'exercise',
    mode: 'standard',
    rows: 5,
    cols: 5,
    blinks: 2,
    walls: [],
    targets: [[2, 3], [1, 1]],
    arrows: [
      { id: 'A', r: 2, c: 1, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 3, dir: 'D', turn: 'CW', color: 'black' },
    ],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
    requiredEvents: ['STATUE_BOUNCE', 'MULTI_BLINK_REQUIRED'],
  };

  const abortedAudit = solveLevel(bigLevel, { maxStates: 5 });
  assert.equal(abortedAudit.aborted, true);
  const evalAborted = evaluateAudit(bigLevel, abortedAudit);
  assert.equal(evalAborted.status, 'WARN');
  assert.ok(evalAborted.criticFlags.includes('SEARCH_ABORTED'));
});
