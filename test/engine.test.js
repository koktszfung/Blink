import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeVisibilityGrid,
  isArrowHidden,
  isOpaquePocket,
  singleGelColor,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import { solveLevel } from '../tools/solver.js';

test('Subtractive optical visibility matrix', () => {
  const scraps = [
    { id: 'O', kind: 'opaque', shape: [[0, 0]] },
    { id: 'R', kind: 'red', shape: [[0, 0], [0, 1]] },
    { id: 'B', kind: 'blue', shape: [[0, 0], [0, 1]] },
  ];
  const { grid, hasScrapOverlap } = computeVisibilityGrid(2, 3, scraps, [
    [0, 0], // opaque at [0,0]
    [1, 0], // red at [1,0], [1,1]
    [1, 1], // blue at [1,1], [1,2]
  ]);

  assert.equal(hasScrapOverlap, true);

  // [0,0]: OPAQUE
  assert.equal(isArrowHidden(grid[0][0], 'black'), true);
  assert.equal(isArrowHidden(grid[0][0], 'red'), true);
  assert.equal(isArrowHidden(grid[0][0], 'blue'), true);
  assert.equal(isOpaquePocket(grid[0][0]), false);

  // [0,1]: LIT
  assert.equal(isArrowHidden(grid[0][1], 'black'), false);
  assert.equal(isArrowHidden(grid[0][1], 'red'), false);
  assert.equal(isArrowHidden(grid[0][1], 'blue'), false);
  assert.equal(singleGelColor(grid[0][1]), null);

  // [1,0]: RED-ONLY
  assert.equal(isArrowHidden(grid[1][0], 'red'), true);
  assert.equal(isArrowHidden(grid[1][0], 'blue'), false);
  assert.equal(isArrowHidden(grid[1][0], 'black'), false);
  assert.equal(singleGelColor(grid[1][0]), 'red');

  // [1,1]: RED + BLUE => OPAQUE POCKET
  assert.equal(isArrowHidden(grid[1][1], 'black'), true);
  assert.equal(isArrowHidden(grid[1][1], 'red'), true);
  assert.equal(isArrowHidden(grid[1][1], 'blue'), true);
  assert.equal(isOpaquePocket(grid[1][1]), true);
  assert.equal(singleGelColor(grid[1][1]), null);

  // [1,2]: BLUE-ONLY
  assert.equal(isArrowHidden(grid[1][2], 'blue'), true);
  assert.equal(isArrowHidden(grid[1][2], 'red'), false);
  assert.equal(isArrowHidden(grid[1][2], 'black'), false);
  assert.equal(singleGelColor(grid[1][2]), 'blue');
});

test('WALL_BOUNCE, CW/CCW turning, and OFF_BOARD immediate termination', () => {
  const level = {
    rows: 4,
    cols: 4,
    walls: [[1, 2]],
    targets: [[2, 1]],
    scraps: [{ id: 'S', kind: 'opaque', shape: [[0, 0], [0, 1], [1, 0], [1, 1]] }],
  };
  // Arrow at [1,0] facing R with CW turn, covered by 2x2 at [0,0] -> covers [0,0],[0,1],[1,0],[1,1]
  // T1: [1,0]->[1,1]; T2: next=[1,2] wall -> TURN CW to D; T3: [1,1]->[2,1] lit -> SETTLED on target!
  const resCW = simulateBlink(
    level,
    [{ id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    [[0, 0]]
  );
  assert.equal(resCW.status, 'SETTLED');
  assert.equal(resCW.won, true);
  assert.equal(resCW.ticks, 3);
  assert.ok(resCW.events.includes('WALL_BOUNCE'));

  // Same setup with CCW turns UP to [0,1] (still dark), then next=[-1,1] => OFF_BOARD
  const resCCW = simulateBlink(
    level,
    [{ id: 'A', r: 1, c: 0, dir: 'R', turn: 'CCW', color: 'black' }],
    [[0, 0]]
  );
  assert.equal(resCCW.status, 'OFF_BOARD');
  assert.equal(resCCW.won, false);
});

test('CLASH_HEAD_ON and CLASH_PARALLEL (CW vs CCW)', () => {
  const level = {
    rows: 4,
    cols: 4,
    walls: [],
    targets: [[2, 1], [2, 2]],
    scraps: [{ id: 'H4', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2], [0, 3]] }],
  };
  const res = simulateBlink(
    level,
    [
      { id: 'A', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 2, dir: 'L', turn: 'CCW', color: 'black' },
    ],
    [[1, 0]]
  );
  assert.equal(res.status, 'SETTLED');
  assert.equal(res.won, true);
  assert.ok(res.events.includes('CLASH_HEAD_ON'));
  assert.ok(res.events.includes('CLASH_PARALLEL'));
  assert.equal(res.finalArrows[0].dir, 'D');
  assert.equal(res.finalArrows[1].dir, 'D');
});

test('CLASH_CONVERGE excludes wall and frozen targets', () => {
  // Two arrows both bump the same wall at [1,1]: should log WALL_BOUNCE, NOT CLASH_CONVERGE
  const levelWall = {
    rows: 3,
    cols: 3,
    walls: [[1, 1]],
    targets: [],
    scraps: [{ id: 'S', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2], [1, 0], [1, 2]] }],
  };
  const resWall = simulateBlink(
    levelWall,
    [
      { id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 2, dir: 'L', turn: 'CW', color: 'black' },
    ],
    [[0, 0]]
  );
  assert.ok(resWall.events.includes('WALL_BOUNCE'));
  assert.ok(!resWall.events.includes('CLASH_CONVERGE'));
});

test('Chain block & legal following behind a moving arrow', () => {
  // Following behind a moving arrow is legal
  const levelFollow = {
    rows: 3,
    cols: 5,
    walls: [],
    targets: [[1, 3], [1, 4]],
    scraps: [{ id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] }],
  };
  const resFollow = simulateBlink(
    levelFollow,
    [
      { id: 'A', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 2, dir: 'R', turn: 'CW', color: 'black' },
    ],
    [[1, 1]]
  );
  // T1: B->[1,3] (still dark), A->[1,2] (dark)
  // T2: B->[1,4] (lit, freezes!), A->[1,3] (dark)
  // T3: A next=[1,4] (frozen B) -> STATUE_BOUNCE!
  assert.equal(resFollow.status, 'SETTLED');
  assert.ok(resFollow.events.includes('EARLY_FREEZE_STATUE'));
});

test('Loop guard terminates LOOP on repeating state', () => {
  const level = {
    rows: 3,
    cols: 3,
    walls: [[0, 1], [1, 0], [1, 2], [2, 1]],
    targets: [],
    scraps: [{ id: 'S', kind: 'opaque', shape: [[0, 0]] }],
  };
  const res = simulateBlink(
    level,
    [{ id: 'A', r: 1, c: 1, dir: 'U', turn: 'CW', color: 'black' }],
    [[1, 1]]
  );
  assert.equal(res.status, 'LOOP');
  assert.equal(res.won, false);
});

test('Strict OPAQUE_POCKET_WAKE and SINGLE_GEL_BRAKE_BLACK', () => {
  const level = {
    rows: 4,
    cols: 4,
    walls: [],
    targets: [[1, 2]],
    scraps: [
      { id: 'R', kind: 'red', shape: [[0, 0], [0, 1]] },
      { id: 'B', kind: 'blue', shape: [[0, 0]] },
    ],
  };
  // Black arrow at [1,1] under Red+Blue pocket moves R to [1,2] (Red-only) and freezes!
  const resBlack = simulateBlink(
    level,
    [{ id: 'K', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black' }],
    [[1, 1], [1, 1]]
  );
  assert.equal(resBlack.won, true);
  assert.ok(resBlack.events.includes('OPAQUE_POCKET_WAKE'));
  assert.ok(resBlack.events.includes('SINGLE_GEL_BRAKE_BLACK'));

  // Single blue arrow on Red+Blue pocket does NOT trigger strict OPAQUE_POCKET_WAKE
  const resBlue = simulateBlink(
    level,
    [{ id: 'B1', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'blue' }],
    [[1, 1], [1, 1]]
  );
  assert.equal(resBlue.won, true);
  assert.ok(!resBlue.events.includes('OPAQUE_POCKET_WAKE'));
});

test('Multi-blink (blinks: 2) preserves arrow state between blinks', () => {
  const level = {
    rows: 4,
    cols: 4,
    blinks: 2,
    walls: [],
    targets: [[1, 3]],
    arrows: [{ id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'S1', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
  };
  // Blink 1: scrap at [1,0] -> A moves to [1,2] and freezes.
  // Blink 2: scrap at [1,1] -> covers [1,1],[1,2] -> A moves to [1,3] and freezes on target!
  const res = simulateLevel(level, {
    blinkPlacements: [[[1, 0]], [[1, 1]]],
  });
  assert.equal(res.status, 'SETTLED');
  assert.equal(res.won, true);
  assert.equal(res.ticks, 3);
});

test('Solver overlap ablation detects OVERLAP_REQUIRED', () => {
  const level = {
    id: 'test-overlap',
    role: 'lesson',
    mode: 'standard',
    rows: 5,
    cols: 5,
    blinks: 1,
    walls: [],
    targets: [[1, 3], [3, 2]],
    arrows: [
      { id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 3, dir: 'D', turn: 'CW', color: 'black' },
    ],
    scraps: [
      { id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] },
      { id: 'V2', kind: 'opaque', shape: [[0, 0], [1, 0]] },
    ],
    requiredEvents: ['STATUE_BOUNCE', 'OVERLAP_REQUIRED'],
  };
  const audit = solveLevel(level);
  assert.equal(audit.requiresOverlap, true);
  assert.ok(audit.eventsHit.includes('OVERLAP_REQUIRED'));
  assert.equal(audit.redundantPieces.length, 0);
});

test('Solver MULTI_BLINK_REQUIRED ablation fires when 2 blinks are strictly needed and flags 1-blink cheese', () => {
  const strictTwoBlink = {
    id: 'test-strict-2b',
    role: 'lesson',
    mode: 'standard',
    rows: 4,
    cols: 4,
    blinks: 2,
    walls: [],
    targets: [[1, 3]],
    arrows: [{ id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'S1', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
    requiredEvents: ['MULTI_BLINK_REQUIRED'],
  };
  const auditStrict = solveLevel(strictTwoBlink);
  assert.ok(auditStrict.rawSolutions >= 1);
  assert.equal(auditStrict.requiresMultiBlink, true);
  assert.equal(auditStrict.bypassesMultiBlink, false);
  assert.ok(auditStrict.eventsHit.includes('MULTI_BLINK_REQUIRED'));

  // Cheese level: target at [1,2] is reachable in 1 Blink with 1x2 scrap at [1,0]
  const cheeseTwoBlink = {
    id: 'test-cheese-2b',
    role: 'lesson',
    mode: 'standard',
    rows: 4,
    cols: 4,
    blinks: 2,
    walls: [],
    targets: [[1, 2]],
    arrows: [{ id: 'A', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'S1', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
    requiredEvents: ['MULTI_BLINK_REQUIRED'],
  };
  const auditCheese = solveLevel(cheeseTwoBlink);
  assert.ok(auditCheese.fewerBlinkWins >= 1);
  assert.equal(auditCheese.requiresMultiBlink, false);
  assert.ok(!auditCheese.eventsHit.includes('MULTI_BLINK_REQUIRED'));
});
