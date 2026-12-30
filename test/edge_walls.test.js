import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEdgeWallSet,
  edgeWallKey,
  getPerimeterEdgeWalls,
  hasEdgeWall,
  isPerimeterSealed,
  simulateBlink,
} from '../src/engine.js';
import { auditInternalEdgeWalls, solveLevel, validateEdgeWalls } from '../tools/solver.js';

test('Edge wall helpers & coordinate mapping', () => {
  const perim = getPerimeterEdgeWalls(3, 3);
  assert.equal(perim.length, 12);
  const sealedLevel = { rows: 3, cols: 3, edgeWalls: [...perim, [0, 1, 'V']] };
  assert.equal(isPerimeterSealed(sealedLevel), true);

  const edgeSet = buildEdgeWallSet(sealedLevel);
  assert.equal(hasEdgeWall(edgeSet, 0, 0, 'U'), true);
  assert.equal(hasEdgeWall(edgeSet, 0, 0, 'L'), true);
  assert.equal(hasEdgeWall(edgeSet, 0, 0, 'R'), true); // internal [0, 1, "V"]
  assert.equal(hasEdgeWall(edgeSet, 0, 1, 'L'), true); // internal [0, 1, "V"]
  assert.equal(hasEdgeWall(edgeSet, 0, 0, 'D'), false);
  assert.equal(edgeWallKey(0, 1, 'V'), '0,1,V');

  const unsealed = { rows: 3, cols: 3, edgeWalls: perim.slice(1) };
  assert.equal(isPerimeterSealed(unsealed), false);

  // Validation catches invalid bounds, orient, and duplicates
  assert.equal(validateEdgeWalls(sealedLevel).valid, true);
  assert.equal(validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[0, 3, 'H']] }).valid, false);
  assert.equal(validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[3, 0, 'V']] }).valid, false);
  assert.equal(validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[0, 1, 'X']] }).valid, false);
  assert.equal(
    validateEdgeWalls({ rows: 3, cols: 3, edgeWalls: [[0, 1, 'V'], [0, 1, 'V']] }).valid,
    false
  );
});

test('Back-to-back arrows separated by [0, 1, "V"] emit WALL_BOUNCE + EDGE_WALL_BOUNCE and NOT CLASH_HEAD_ON', () => {
  const level = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: [[0, 1, 'V']],
    targets: [[1, 0], [1, 1]],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
  };
  // A at [0,0] facing R (CW) -> blocked by [0,1,V] -> turns D -> moves to [1,0] (lit, freezes)
  // B at [0,1] facing L (CCW) -> blocked by [0,1,V] -> turns D -> moves to [1,1] (lit, freezes)
  const res = simulateBlink(
    level,
    [
      { id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 0, c: 1, dir: 'L', turn: 'CCW', color: 'black' },
    ],
    [[0, 0]]
  );
  assert.equal(res.status, 'SETTLED');
  assert.equal(res.won, true);
  assert.equal(res.ticks, 2);
  assert.ok(res.events.includes('WALL_BOUNCE'));
  assert.ok(res.events.includes('EDGE_WALL_BOUNCE'));
  assert.ok(!res.events.includes('PERIMETER_WALL_BOUNCE'));
  assert.ok(!res.events.includes('CLASH_HEAD_ON'));
  assert.ok(!res.events.includes('CLASH_PARALLEL'));
  const edgeEvents = res.eventLog.filter((e) => e.event === 'EDGE_WALL_BOUNCE');
  assert.equal(edgeEvents.length, 2);
});

test('Edge-blocked arrow chain-blocks trailing arrow into [0,0] and does NOT CLASH_CONVERGE on [0,1]', () => {
  // Case A: B at [1,0] facing U proposes [0,0], while A at [0,0] facing R is blocked by [0,1,"V"].
  // B must chain-block and turn at [1,0] (not move into [0,0]).
  const chainLevel = {
    rows: 2,
    cols: 3,
    walls: [],
    edgeWalls: [[0, 1, 'V']],
    targets: [[1, 1]],
    scraps: [{ id: 'V2', kind: 'opaque', shape: [[0, 0], [1, 0]] }],
  };
  const chainRes = simulateBlink(
    chainLevel,
    [
      { id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 0, dir: 'U', turn: 'CW', color: 'black' },
    ],
    [[0, 0]],
    { recordFrames: true }
  );
  // T1: A hits [0,1,V] -> TURN D at [0,0]; B proposes [0,0] -> chain-blocked -> TURN R at [1,0]
  assert.equal(chainRes.frames[0].actions[0].action, 'TURN');
  assert.equal(chainRes.frames[0].actions[0].toDir, 'D');
  assert.equal(chainRes.frames[0].actions[1].action, 'TURN');
  assert.equal(chainRes.frames[0].actions[1].toDir, 'R');
  assert.ok(!chainRes.events.includes('CLASH_CONVERGE'));

  // Case B: A at [0,0] facing R is blocked by [0,1,"V"], while B at [1,1] facing U proposes [0,1].
  // A is excluded from proposing [0,1], so B moves cleanly into [0,1] with NO CLASH_CONVERGE!
  const noConvergeLevel = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: [[0, 1, 'V']],
    targets: [[0, 1], [1, 0]],
    scraps: [
      { id: 'S1', kind: 'opaque', shape: [[0, 0]] },
      { id: 'S2', kind: 'opaque', shape: [[0, 0]] },
    ],
  };
  const noConvRes = simulateBlink(
    noConvergeLevel,
    [
      { id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' },
      { id: 'B', r: 1, c: 1, dir: 'U', turn: 'CW', color: 'black' },
    ],
    [[0, 0], [1, 1]],
    { recordFrames: true }
  );
  assert.equal(noConvRes.status, 'SETTLED');
  assert.equal(noConvRes.won, true);
  assert.equal(noConvRes.frames[0].actions[0].action, 'TURN');
  assert.equal(noConvRes.frames[0].actions[1].action, 'MOVE');
  assert.deepEqual(noConvRes.frames[0].actions[1].to, [0, 1]);
  assert.ok(!noConvRes.events.includes('CLASH_CONVERGE'));
});

test('Outer perimeter edge wall prevents OFF_BOARD; removing that single edge triggers OFF_BOARD', () => {
  const withEdge = {
    rows: 2,
    cols: 2,
    walls: [],
    edgeWalls: [[0, 2, 'V']],
    targets: [[1, 1]],
    scraps: [{ id: 'S1', kind: 'opaque', shape: [[0, 0]] }],
  };
  // A at [0,1] facing R (CW) hits outer right edge [0,2,"V"] -> turns D -> steps to [1,1] (lit, freezes on target)
  const resWith = simulateBlink(
    withEdge,
    [{ id: 'A', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'black' }],
    [[0, 1]]
  );
  assert.equal(resWith.status, 'SETTLED');
  assert.equal(resWith.won, true);
  assert.ok(resWith.events.includes('WALL_BOUNCE'));
  assert.ok(resWith.events.includes('EDGE_WALL_BOUNCE'));
  assert.ok(resWith.events.includes('PERIMETER_WALL_BOUNCE'));

  const withoutEdge = { ...withEdge, edgeWalls: [] };
  const resWithout = simulateBlink(
    withoutEdge,
    [{ id: 'A', r: 0, c: 1, dir: 'R', turn: 'CW', color: 'black' }],
    [[0, 1]]
  );
  assert.equal(resWithout.status, 'OFF_BOARD');
  assert.equal(resWithout.won, false);
});

test('Sealed 3x3 box has isPerimeterSealed === true and offBoardCount === 0 across all legal states', () => {
  const level = {
    id: 'test-sealed-3x3',
    title: 'Box',
    role: 'exercise',
    mode: 'standard',
    rows: 3,
    cols: 3,
    blinks: 1,
    walls: [],
    edgeWalls: getPerimeterEdgeWalls(3, 3),
    targets: [[1, 2]],
    arrows: [{ id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] }],
    requiredEvents: ['PERIMETER_WALL_BOUNCE'],
  };
  assert.equal(isPerimeterSealed(level), true);
  const audit = solveLevel(level);
  assert.equal(audit.isPerimeterSealed, true);
  assert.equal(audit.offBoardCount, 0);
  assert.equal(audit.rawSolutions, 1);
  assert.equal(audit.distinctPerimeterSidesHit, 1);

  // Full 3x3 dark scrap inside a sealed 3x3 box must loop cleanly with 0 OFF_BOARD
  const loopLevel = {
    ...level,
    scraps: [{ id: 'S3', kind: 'opaque', shape: [[0,0],[0,1],[0,2],[1,0],[1,1],[1,2],[2,0],[2,1],[2,2]] }],
  };
  const loopAudit = solveLevel(loopLevel);
  assert.equal(loopAudit.offBoardCount, 0);
  assert.equal(loopAudit.loopCount, 1);
});

test('auditInternalEdgeWalls distinguishes load-bearing vs redundant internal edge walls', () => {
  const level = {
    id: 'test-ablation-edge',
    title: 'Ablate',
    role: 'lesson',
    mode: 'standard',
    rows: 2,
    cols: 3,
    blinks: 1,
    walls: [],
    edgeWalls: [
      [0, 2, 'V'], // load-bearing: bounces A down to [1,1]
      [1, 2, 'V'], // redundant: never touched and doesn't block any alternate solution
    ],
    targets: [[1, 1]],
    arrows: [{ id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black' }],
    scraps: [{ id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] }],
    requiredEvents: ['EDGE_WALL_BOUNCE'],
  };
  const edgeAudit = auditInternalEdgeWalls(level);
  assert.equal(edgeAudit.internalCount, 2);
  assert.deepEqual(edgeAudit.loadBearingInternalEdgeWalls, [[0, 2, 'V']]);
  assert.deepEqual(edgeAudit.redundantInternalEdgeWalls, [[1, 2, 'V']]);
});
