import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEdgeWallMap,
  buildEdgeWallSet,
  getPerimeterEdgeWalls,
  hasEdgeWall,
  isPerimeterSealed,
  simulateBlink,
} from '../src/engine.js';
import {
  auditColoredEdgeWalls,
  evaluateAudit,
  solveLevel,
  validateEdgeWalls,
  validatePolarityConstraints,
} from '../src/solver_core.js';

test('Colored edge wall helpers, schema validation, duplicates, and light-mover firewall', () => {
  const level = {
    rows: 3,
    cols: 3,
    edgeWalls: [
      [0, 1, 'V', 'red'],
      [1, 1, 'H', 'blue'],
      [2, 1, 'V', 'black'],
      [2, 2, 'V'],
    ],
  };

  assert.equal(validateEdgeWalls(level).valid, true);

  // Invalid color or tuple length
  assert.equal(validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[0, 1, 'V', 'green']] }).valid, false);
  assert.equal(validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[0, 1, 'V', 'red', 'extra']] }).valid, false);

  // Duplicate coordinates regardless of color must be rejected
  assert.equal(
    validateEdgeWalls({
      rows: 3,
      cols: 3,
      edgeWalls: [
        [0, 1, 'V', 'red'],
        [0, 1, 'V', 'blue'],
      ],
    }).valid,
    false
  );
  assert.equal(
    validateEdgeWalls({
      rows: 3,
      cols: 3,
      edgeWalls: [
        [0, 1, 'V'],
        [0, 1, 'V', 'red'],
      ],
    }).valid,
    false
  );

  // Map & Set backward-compatible hasEdgeWall
  const edgeMap = buildEdgeWallMap(level);
  assert.equal(edgeMap.get('0,1,V'), 'red');
  assert.equal(edgeMap.get('1,1,H'), 'blue');
  assert.equal(edgeMap.get('2,1,V'), 'black');
  assert.equal(edgeMap.get('2,2,V'), 'black');

  assert.equal(hasEdgeWall(edgeMap, 0, 0, 'R', 'red'), false);
  assert.equal(hasEdgeWall(edgeMap, 0, 0, 'R', 'blue'), true);
  assert.equal(hasEdgeWall(edgeMap, 0, 0, 'R', 'black'), true);
  assert.equal(hasEdgeWall(edgeMap, 0, 0, 'R'), true); // omitted arrowColor -> presence check

  assert.equal(hasEdgeWall(edgeMap, 0, 1, 'D', 'blue'), false);
  assert.equal(hasEdgeWall(edgeMap, 0, 1, 'D', 'red'), true);
  assert.equal(hasEdgeWall(edgeMap, 0, 1, 'D', 'black'), true);

  assert.equal(hasEdgeWall(edgeMap, 2, 0, 'R', 'black'), true);
  assert.equal(hasEdgeWall(edgeMap, 2, 0, 'R', 'red'), true);

  const edgeSet = buildEdgeWallSet(level);
  assert.equal(hasEdgeWall(edgeSet, 0, 0, 'R'), true);

  // Light-mover firewall rejects colored edge walls with polarity: "light"
  const lightWithColorWall = {
    rows: 3,
    cols: 3,
    arrows: [{ id: 'L1', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' }],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[0, 2]],
  };
  assert.equal(validatePolarityConstraints(lightWithColorWall).valid, false);
});

test('1. Red arrow passes [r,c,"V","red"] (COLOR_WALL_PASS) while Blue and Black bounce (COLOR_WALL_BOUNCE)', () => {
  const level = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[0, 1]],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
  };

  // Red arrow at [0,0] facing R passes through [0,1,"V","red"] into [0,1] (lit, freezes on target)
  const redRes = simulateBlink(
    level,
    [{ id: 'R', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'red' }],
    [[0, 0]]
  );
  assert.equal(redRes.status, 'SETTLED');
  assert.equal(redRes.won, true);
  assert.equal(redRes.ticks, 1);
  assert.ok(redRes.events.includes('COLOR_WALL_PASS'));
  assert.ok(!redRes.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!redRes.events.includes('EDGE_WALL_BOUNCE'));
  assert.deepEqual([redRes.finalArrows[0].r, redRes.finalArrows[0].c], [0, 1]);

  // Blue arrow at [0,0] facing R bounces CW to D, then steps to [1,0]
  const blueRes = simulateBlink(
    { ...level, targets: [[1, 0]] },
    [{ id: 'B', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'blue' }],
    [[0, 0]]
  );
  assert.equal(blueRes.status, 'SETTLED');
  assert.equal(blueRes.won, true);
  assert.equal(blueRes.ticks, 2);
  assert.ok(blueRes.events.includes('WALL_BOUNCE'));
  assert.ok(blueRes.events.includes('EDGE_WALL_BOUNCE'));
  assert.ok(blueRes.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!blueRes.events.includes('COLOR_WALL_PASS'));
  assert.deepEqual([blueRes.finalArrows[0].r, blueRes.finalArrows[0].c], [1, 0]);

  // Black arrow at [0,0] facing R also bounces off Red wall
  const blackRes = simulateBlink(
    { ...level, targets: [[1, 0]] },
    [{ id: 'K', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    [[0, 0]]
  );
  assert.equal(blackRes.status, 'SETTLED');
  assert.equal(blackRes.won, true);
  assert.ok(blackRes.events.includes('WALL_BOUNCE'));
  assert.ok(blackRes.events.includes('EDGE_WALL_BOUNCE'));
  assert.ok(blackRes.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!blackRes.events.includes('COLOR_WALL_PASS'));
});

test('2. Same-tick vacate-follow across a Red wall: Red follows legally; Black bounces instead of following', () => {
  // Board: 2x3, Red wall at [0,1,"V","red"], opaque scrap covers [0,0] and [0,1]
  // Case A: Red at [0,0] R follows vacating Blue at [0,1] R
  const level = {
    rows: 2,
    cols: 3,
    walls: [],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[0, 2]],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
  };
  const followRes = simulateBlink(
    level,
    [
      { id: 'R', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'red' },
      { id: 'B', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'blue' },
    ],
    [[0, 0]],
    { recordFrames: true }
  );
  // T1: B moves [0,1]->[0,2] (lit, freezes); R crosses [0,1,"V","red"] [0,0]->[0,1] (still awake)
  assert.equal(followRes.frames[0].actions[0].action, 'MOVE');
  assert.deepEqual(followRes.frames[0].actions[0].to, [0, 1]);
  assert.equal(followRes.frames[0].actions[1].action, 'MOVE');
  assert.deepEqual(followRes.frames[0].actions[1].to, [0, 2]);
  assert.ok(followRes.events.includes('COLOR_WALL_PASS'));

  // Case B: Black at [0,0] R behind vacating Red at [0,1] R -> Black bounces off [0,1,"V","red"] instead of following!
  const blockRes = simulateBlink(
    level,
    [
      { id: 'K', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'R', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'red' },
    ],
    [[0, 0]],
    { recordFrames: true }
  );
  // T1: R moves [0,1]->[0,2] (lit, freezes); K bounces off [0,1,"V","red"] -> TURN D at [0,0]
  assert.equal(blockRes.frames[0].actions[0].action, 'TURN');
  assert.equal(blockRes.frames[0].actions[0].toDir, 'D');
  assert.equal(blockRes.frames[0].actions[1].action, 'MOVE');
  assert.deepEqual(blockRes.frames[0].actions[1].to, [0, 2]);
  assert.ok(blockRes.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!blockRes.events.includes('COLOR_WALL_PASS'));
});

test('3. Head-on across Red wall: Blue bounces, Red chain-blocks (NO phantom CLASH_HEAD_ON or COLOR_WALL_PASS)', () => {
  const level = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[1, 0], [1, 1]],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
  };
  // Red at [0,0] R (CW) faces Blue at [0,1] L (CCW) across [0,1,"V","red"]
  // T1: Blue is blocked by Red wall -> TURN D; Red proposed [0,1] across Red wall -> chain-blocked by turning Blue -> TURN D!
  // T2: Both move down to [1,0] and [1,1] (lit, freeze on targets).
  const res = simulateBlink(
    level,
    [
      { id: 'R', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'red' },
      { id: 'B', r: 0, c: 1, dir: 'L', turn: 'CCW', color: 'blue' },
    ],
    [[0, 0]],
    { recordFrames: true }
  );
  assert.equal(res.status, 'SETTLED');
  assert.equal(res.won, true);
  assert.equal(res.ticks, 2);
  assert.equal(res.frames[0].actions[0].action, 'TURN');
  assert.equal(res.frames[0].actions[1].action, 'TURN');
  assert.ok(res.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!res.events.includes('CLASH_HEAD_ON'));
  assert.ok(!res.events.includes('COLOR_WALL_PASS'));
});

test('4. Colored outer perimeter edge lets matching color exit OFF_BOARD while reflecting others; isPerimeterSealed requires solid black', () => {
  const perim = getPerimeterEdgeWalls(2, 2);
  // Replace right top edge [0, 2, 'V'] with colored red edge
  const mixedPerim = perim.map((e) => (e[0] === 0 && e[1] === 2 && e[2] === 'V' ? [0, 2, 'V', 'red'] : e));
  const level = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: mixedPerim,
    targets: [[1, 1]],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
  };

  // Colored outer edge is NOT solid-black sealed
  assert.equal(isPerimeterSealed(level), false);
  // Solid-black perimeter IS sealed
  assert.equal(isPerimeterSealed({ ...level, edgeWalls: perim }), true);

  // Red arrow at [0,1] facing R exits OFF_BOARD through [0,2,"V","red"]
  const redOut = simulateBlink(
    level,
    [{ id: 'R', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'red' }],
    [[0, 1]]
  );
  assert.equal(redOut.status, 'OFF_BOARD');
  assert.equal(redOut.won, false);

  // Blue arrow at [0,1] facing R bounces off [0,2,"V","red"] (PERIMETER_WALL_BOUNCE + COLOR_WALL_BOUNCE) -> turns D -> [1,1]
  const blueBounce = simulateBlink(
    level,
    [{ id: 'B', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'blue' }],
    [[0, 1]]
  );
  assert.equal(blueBounce.status, 'SETTLED');
  assert.equal(blueBounce.won, true);
  assert.ok(blueBounce.events.includes('PERIMETER_WALL_BOUNCE'));
  assert.ok(blueBounce.events.includes('COLOR_WALL_BOUNCE'));
  assert.ok(!blueBounce.events.includes('COLOR_WALL_PASS'));
});

test('5. Dual-ablation auditColoredEdgeWalls catches no-bounce walls, no-pass walls, and passes genuinely load-bearing walls', () => {
  // Case A: Wall nobody bounces off (only Red passes through [0,1,"V","red"])
  const noBounceLevel = {
    id: 'test-no-bounce',
    role: 'lesson',
    mode: 'standard',
    rows: 2,
    cols: 2,
    blinks: 1,
    walls: [],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[0, 1]],
    arrows: [{ id: 'R', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'red' }],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
    requiredEvents: ['COLOR_WALL_PASS'],
  };
  const noBounceAudit = auditColoredEdgeWalls(noBounceLevel);
  assert.equal(noBounceAudit.allPassed, false);
  assert.equal(noBounceAudit.failedRemoveWalls.length, 1);
  assert.equal(noBounceAudit.failedSolidifyWalls.length, 0);
  const evalA = evaluateAudit(noBounceLevel, solveLevel(noBounceLevel));
  assert.equal(evalA.status, 'WARN');
  assert.ok(evalA.criticFlags.includes('NON_LOAD_BEARING_COLOR_WALL'));

  // Case B: Wall nobody passes through (only Blue bounces off [0,1,"V","red"])
  const noPassLevel = {
    id: 'test-no-pass',
    role: 'lesson',
    mode: 'standard',
    rows: 2,
    cols: 2,
    blinks: 1,
    walls: [],
    edgeWalls: [[0, 1, 'V', 'red']],
    targets: [[1, 0]],
    arrows: [{ id: 'B', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'blue' }],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
    requiredEvents: ['COLOR_WALL_BOUNCE'],
  };
  const noPassAudit = auditColoredEdgeWalls(noPassLevel);
  assert.equal(noPassAudit.allPassed, false);
  assert.equal(noPassAudit.failedRemoveWalls.length, 0);
  assert.equal(noPassAudit.failedSolidifyWalls.length, 1);
  const evalB = evaluateAudit(noPassLevel, solveLevel(noPassLevel));
  assert.equal(evalB.status, 'WARN');
  assert.ok(evalB.criticFlags.includes('NON_LOAD_BEARING_COLOR_WALL'));

  // Case C: Genuinely dual-load-bearing wall:
  // 2x4 board, Red wall at [0,2,"V","red"], targets [0,3] and [1,1].
  // Red at [0,1] R, Blue at [0,0] R, opaque H3 at [0,0],[0,1],[0,2]:
  // T1: Red crosses [0,2,"V","red"] -> [0,2] (awake); Blue moves [0,0]->[0,1] (awake).
  // T2: Red moves [0,2]->[0,3] (lit, freezes on target); Blue hits [0,2,"V","red"] -> TURN D.
  // T3: Blue moves [0,1]->[1,1] (lit, freezes on target).
  // Remove wall -> Blue walks into [0,2], misses [1,1] (0 wins); solidify wall -> Red blocked from [0,3] (0 wins).
  const dualPassLevel = {
    id: 'test-dual-pass',
    role: 'lesson',
    mode: 'standard',
    rows: 2,
    cols: 4,
    blinks: 1,
    walls: [],
    edgeWalls: [[0, 2, 'V', 'red']],
    targets: [[0, 3], [1, 1]],
    arrows: [
      { id: 'R', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'red' },
      { id: 'B', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'blue' },
    ],
    scraps: [{ id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] }],
    requiredEvents: ['COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'],
  };
  const dualAudit = solveLevel(dualPassLevel);
  assert.equal(dualAudit.rawSolutions, 1);
  assert.equal(dualAudit.coloredEdgeWallAudit.allPassed, true);
  assert.equal(dualAudit.coloredEdgeWallAudit.allStrictPassed, true);
  assert.equal(evaluateAudit(dualPassLevel, dualAudit).status, 'PASS');
});

test('6. eval_fun_metric reports colored-wall metrics (trapDensity, hasEarlyFreezeStatue, coloredWallCount, hasBothWallColors, crossBlinkWallReuse)', async () => {
  const { evaluateFunMetric } = await import('../tools/eval_fun_metric.js');
  const dualPassLevel = {
    id: 'test-fun-cw',
    role: 'lesson',
    mode: 'standard',
    rows: 2,
    cols: 4,
    blinks: 1,
    walls: [],
    edgeWalls: [[0, 2, 'V', 'red']],
    targets: [[0, 3], [1, 1]],
    arrows: [
      { id: 'R', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'red' },
      { id: 'B', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'blue' },
    ],
    scraps: [{ id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] }],
    requiredEvents: ['COLOR_WALL_PASS', 'COLOR_WALL_BOUNCE'],
  };
  const fm = evaluateFunMetric(dualPassLevel);
  assert.equal(fm.coloredWallCount, 1);
  assert.equal(fm.hasBothWallColors, false);
  assert.equal(fm.hasEarlyFreezeStatue, false);
  assert.equal(fm.crossBlinkWallReuse, null);
  assert.equal(fm.activeTrapDensity, null);
  assert.equal(fm.trapDensity, fm.nearMissCount / fm.totalPlacements);
});

