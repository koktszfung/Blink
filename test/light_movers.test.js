import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  computeVisibilityGrid,
  isArrowAwake,
  isArrowHidden,
  simulateBlink,
  simulateLevel,
} from '../src/engine.js';
import {
  computeHasDeadDumpOverlap,
  evaluateAudit,
  solveLevel,
  validatePolarityConstraints,
} from '../src/solver_core.js';
import { computeLevelMetrics } from '../tools/export_level_metrics.js';

test('Pure light movement, LIGHT_CATCH on shadow entry, and early-freeze statue inside shadow', () => {
  const scraps = [{ id: 'O', kind: 'opaque', shape: [[0, 0]] }];
  const { grid } = computeVisibilityGrid(2, 2, scraps, [[0, 1]]);
  // [0,0] is LIT -> light awake, dark frozen
  assert.equal(isArrowAwake(grid[0][0], 'black', 'light'), true);
  assert.equal(isArrowHidden(grid[0][0], 'black', 'light'), true);
  assert.equal(isArrowAwake(grid[0][0], 'black', 'dark'), false);
  // [0,1] is OPAQUE -> light frozen, dark awake
  assert.equal(isArrowAwake(grid[0][1], 'black', 'light'), false);
  assert.equal(isArrowAwake(grid[0][1], 'black', 'dark'), true);

  // Pure light early-freeze statue inside shadow (Glare pattern):
  // A at [0,0] R CW bounces off wall [0,3] -> turns D -> moves down col 2 -> bounces off early-frozen B at [2,2] (inside shadow) -> turns L -> steps onto covered target [1,1]!
  const glare = {
    id: 'test-glare',
    role: 'lesson',
    mode: 'standard',
    rows: 3,
    cols: 4,
    blinks: 1,
    walls: [[0, 3]],
    targets: [[1, 1], [2, 2]],
    arrows: [
      { id: 'A', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' },
      { id: 'B', r: 2, c: 3, dir: 'L', turn: 'CW', color: 'black', polarity: 'light' },
    ],
    scraps: [
      { id: 'H3', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] },
      { id: 'L3_BR', kind: 'opaque', shape: [[0, 1], [1, 0], [1, 1]] },
    ],
    requiredEvents: ['WALL_BOUNCE', 'STATUE_BOUNCE', 'EARLY_FREEZE_STATUE', 'OVERLAP_REQUIRED', 'LIGHT_CATCH'],
  };

  // Place H3 at [2,0] (covers [2,0],[2,1],[2,2]) and L3_BR at [1,0] (covers [1,1],[2,0],[2,1])
  const sim = simulateBlink(glare, glare.arrows, [[2, 0], [1, 0]], { recordFrames: true });
  assert.equal(sim.status, 'SETTLED');
  assert.equal(sim.won, true);
  assert.ok(sim.events.includes('LIGHT_CATCH'));
  assert.ok(sim.events.includes('WALL_BOUNCE'));
  assert.ok(sim.events.includes('STATUE_BOUNCE'));
  assert.ok(sim.events.includes('EARLY_FREEZE_STATUE'));
  // Both arrows are light-polarity so SHARED_SHADOW_STATUE must NOT fire
  assert.ok(!sim.events.includes('SHARED_SHADOW_STATUE'));
  assert.equal(sim.finalArrows[0].polarity, 'light');
  assert.equal(sim.finalArrows[1].polarity, 'light');
});

test('Mixed-polarity SHARED_SHADOW_STATUE (dark bounces off light statue in shadow and vice versa)', () => {
  // Case 1: Dark mover D1 bounces off Light arrow L1 frozen inside opaque shadow (Penumbra pattern)
  const penumbra = {
    rows: 5,
    cols: 5,
    walls: [],
    targets: [[2, 3], [4, 2]],
    arrows: [
      { id: 'D1', r: 2, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'dark' },
      { id: 'L1', r: 0, c: 3, dir: 'D', turn: 'CW', color: 'black', polarity: 'light' },
    ],
    scraps: [
      { id: 'H4', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2], [0, 3]] },
      { id: 'V2', kind: 'opaque', shape: [[0, 0], [1, 0]] },
    ],
  };
  const sim1 = simulateBlink(penumbra, penumbra.arrows, [[2, 0], [2, 2]]);
  assert.equal(sim1.status, 'SETTLED');
  assert.equal(sim1.won, true);
  assert.ok(sim1.events.includes('STATUE_BOUNCE'));
  assert.ok(sim1.events.includes('EARLY_FREEZE_STATUE'));
  assert.ok(sim1.events.includes('SHARED_SHADOW_STATUE'));
  assert.ok(sim1.events.includes('LIGHT_CATCH'));

  // Case 2: Vice versa — Light mover L1 in open light bounces off Dark arrow D1 frozen in open light
  const reverse = {
    rows: 4,
    cols: 4,
    walls: [],
    targets: [[1, 2], [2, 1]],
    arrows: [
      { id: 'L1', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' },
      { id: 'D1', r: 1, c: 2, dir: 'D', turn: 'CW', color: 'black', polarity: 'dark' },
    ],
    scraps: [{ id: 'S1', kind: 'opaque', shape: [[0, 0]] }],
  };
  // Place S1 at [2,1] to catch L1 after L1 bounces off frozen D1 at [1,2] (both in open light!)
  const sim2 = simulateBlink(reverse, reverse.arrows, [[2, 1]]);
  assert.equal(sim2.status, 'SETTLED');
  assert.equal(sim2.won, true);
  assert.ok(sim2.events.includes('STATUE_BOUNCE'));
  assert.ok(sim2.events.includes('SHARED_SHADOW_STATUE'));
  assert.ok(sim2.events.includes('LIGHT_CATCH'));
});

test('Mixed-polarity SEAM_CLASH on parallel head-on swap and convergence across a shadow edge', () => {
  // 1. Head-on parallel swap across seam (Seam pattern)
  const seamHeadOn = {
    rows: 4,
    cols: 4,
    walls: [],
    targets: [[3, 1], [3, 2]],
    arrows: [
      { id: 'D1', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'dark' },
      { id: 'L1', r: 1, c: 3, dir: 'L', turn: 'CCW', color: 'black', polarity: 'light' },
    ],
    scraps: [
      { id: 'L3_TR', kind: 'opaque', shape: [[0, 0], [0, 1], [1, 1]] },
      { id: 'H2', kind: 'opaque', shape: [[0, 0], [0, 1]] },
    ],
  };
  // L3_TR at [1,0] covers [1,0],[1,1],[2,1]; H2 at [3,2] covers [3,2],[3,3]
  const simHO = simulateBlink(seamHeadOn, seamHeadOn.arrows, [[1, 0], [3, 2]]);
  assert.equal(simHO.status, 'SETTLED');
  assert.equal(simHO.won, true);
  assert.ok(simHO.events.includes('CLASH_HEAD_ON'));
  assert.ok(simHO.events.includes('CLASH_PARALLEL'));
  assert.ok(simHO.events.includes('SEAM_CLASH'));
  assert.ok(simHO.events.includes('LIGHT_CATCH'));

  // 2. Convergence clash across a shadow edge
  // D1 (dark) at [1,0] R CW (in shadow), L1 (light) at [1,2] L CCW (in open light)
  // Both propose [1,1] simultaneously -> CLASH_CONVERGE + SEAM_CLASH -> both turn D -> D1 settles on [2,0] (lit), L1 caught at [2,2] (shadow)
  const seamConverge = {
    rows: 3,
    cols: 3,
    walls: [],
    targets: [[2, 0], [2, 2]],
    arrows: [
      { id: 'D1', r: 1, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'dark' },
      { id: 'L1', r: 1, c: 2, dir: 'L', turn: 'CCW', color: 'black', polarity: 'light' },
    ],
    scraps: [
      { id: 'S1', kind: 'opaque', shape: [[0, 0]] },
      { id: 'S2', kind: 'opaque', shape: [[0, 0]] },
    ],
  };
  const simConv = simulateBlink(seamConverge, seamConverge.arrows, [[1, 0], [2, 2]]);
  assert.equal(simConv.status, 'SETTLED');
  assert.equal(simConv.won, true);
  assert.ok(simConv.events.includes('CLASH_CONVERGE'));
  assert.ok(simConv.events.includes('SEAM_CLASH'));
  assert.ok(simConv.events.includes('LIGHT_CATCH'));
});

test('Double Blink pin-then-release (Release pattern) preserves polarity across blinks', () => {
  const release = {
    id: 'test-release',
    chapter: 7,
    title: 'Release',
    role: 'exam',
    mode: 'standard',
    rows: 4,
    cols: 4,
    blinks: 2,
    walls: [[1, 3]],
    targets: [[3, 1], [2, 2]],
    arrows: [
      { id: 'D1', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black', polarity: 'dark' },
      { id: 'L1', r: 1, c: 2, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' },
    ],
    scraps: [{ id: 'L3_TL', kind: 'opaque', shape: [[0, 0], [0, 1], [1, 0]] }],
    requiredEvents: ['STATUE_BOUNCE', 'SHARED_SHADOW_STATUE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED', 'LIGHT_CATCH'],
  };

  // Blink 1: L3_TL at [1,1] covers [1,1],[1,2],[2,1]. D1 wakes, bounces off pinned L1 -> turns D -> moves to [2,1] -> [3,1] (freezes).
  // Blink 2: L3_TL at [2,2] covers [2,2],[2,3],[3,2]. D1 at [3,1] stays frozen; L1 wakes -> hits wall [1,3] -> turns D -> caught on [2,2]!
  const sim = simulateLevel(release, { blinkPlacements: [[[1, 1]], [[2, 2]]] });
  assert.equal(sim.status, 'SETTLED');
  assert.equal(sim.won, true);
  assert.ok(sim.events.includes('STATUE_BOUNCE'));
  assert.ok(sim.events.includes('SHARED_SHADOW_STATUE'));
  assert.ok(sim.events.includes('WALL_BOUNCE'));
  assert.ok(sim.events.includes('LIGHT_CATCH'));

  const audit = solveLevel(release);
  assert.equal(audit.rawSolutions, 1);
  assert.equal(audit.uniqueEffectiveSolutions, 1);
  assert.equal(audit.requiresMultiBlink, true);
  assert.equal(audit.isMixedPolarity, true);
  assert.equal(audit.isPureLight, false);
  const evalRes = evaluateAudit(release, audit);
  assert.equal(evalRes.status, 'PASS');
});

test('Polarity monochrome validator rejects light+gel and light+colored-arrow mixes; dead-dump detector works', () => {
  const badGel = {
    id: 'bad-gel',
    role: 'lesson',
    mode: 'standard',
    rows: 3,
    cols: 3,
    blinks: 1,
    walls: [],
    targets: [[0, 2]],
    arrows: [{ id: 'L1', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' }],
    scraps: [{ id: 'R1', kind: 'red', shape: [[0, 0]] }],
  };
  const vGel = validatePolarityConstraints(badGel);
  assert.equal(vGel.valid, false);
  const auditGel = solveLevel(badGel);
  const evalGel = evaluateAudit(badGel, auditGel);
  assert.equal(evalGel.status, 'FAIL');
  assert.ok(evalGel.criticFlags.includes('INVALID_POLARITY_MIX'));

  const badColorArrow = {
    ...badGel,
    id: 'bad-color',
    arrows: [{ id: 'L1', r: 0, c: 0, dir: 'R', turn: 'CW', color: 'blue', polarity: 'light' }],
    scraps: [{ id: 'O1', kind: 'opaque', shape: [[0, 0]] }],
  };
  assert.equal(validatePolarityConstraints(badColorArrow).valid, false);

  // Dead-dump overlap detection on 3-scrap level
  const threeScrapLevel = {
    mode: 'standard',
    rows: 4,
    cols: 4,
    scraps: [
      { id: 'S1', kind: 'opaque', shape: [[0, 0], [0, 1], [0, 2]] },
      { id: 'S2', kind: 'opaque', shape: [[0, 0], [1, 0]] },
      { id: 'S3', kind: 'opaque', shape: [[0, 0], [0, 1]] },
    ],
  };
  // S3 buried completely inside S1 at [0,0] -> hasDeadDumpOverlap = true
  assert.equal(
    computeHasDeadDumpOverlap(threeScrapLevel, { blinkPlacements: [[[0, 0], [0, 0], [0, 1]]] }),
    true
  );
  // Every scrap has >= 1 unique cell -> hasDeadDumpOverlap = false
  assert.equal(
    computeHasDeadDumpOverlap(threeScrapLevel, { blinkPlacements: [[[0, 0], [0, 0], [1, 1]]] }),
    false
  );

  // Metrics exporter includes light flags and new events
  const releaseMetrics = computeLevelMetrics(
    {
      id: 'test-release-metrics',
      chapter: 7,
      title: 'Release',
      role: 'exam',
      mode: 'standard',
      rows: 4,
      cols: 4,
      blinks: 2,
      walls: [[1, 3]],
      targets: [[3, 1], [2, 2]],
      arrows: [
        { id: 'D1', r: 1, c: 1, dir: 'R', turn: 'CW', color: 'black', polarity: 'dark' },
        { id: 'L1', r: 1, c: 2, dir: 'R', turn: 'CW', color: 'black', polarity: 'light' },
      ],
      scraps: [{ id: 'L3_TL', kind: 'opaque', shape: [[0, 0], [0, 1], [1, 0]] }],
      requiredEvents: ['STATUE_BOUNCE', 'SHARED_SHADOW_STATUE', 'WALL_BOUNCE', 'MULTI_BLINK_REQUIRED', 'LIGHT_CATCH'],
    },
    'light'
  );
  assert.equal(releaseMetrics.hasLightArrows, true);
  assert.equal(releaseMetrics.isPureLight, false);
  assert.equal(releaseMetrics.isMixedPolarity, true);
  assert.equal(releaseMetrics.hasDeadDumpOverlap, false);
  assert.equal(releaseMetrics.SHARED_SHADOW_STATUE, true);
  assert.equal(releaseMetrics.SEAM_CLASH, false);
  assert.equal(releaseMetrics.LIGHT_CATCH, true);
});

test('Zero regressions across all 80 campaign levels (including monochrome Light-Mover firewall)', () => {
  const campaign = JSON.parse(fs.readFileSync(new URL('../src/levels/campaign.json', import.meta.url), 'utf8'));
  assert.equal(campaign.length, 80);
  const ids = new Set();
  const titles = new Set();
  for (const level of campaign) {
    assert.ok(!ids.has(level.id), `Duplicate campaign id: ${level.id}`);
    assert.ok(!titles.has(level.title), `Duplicate campaign title: ${level.title}`);
    ids.add(level.id);
    titles.add(level.title);

    const audit = solveLevel(level);
    const { status, warnings } = evaluateAudit(level, audit);
    assert.equal(status, 'PASS', `Campaign regression on ${level.id}: ${warnings.join('; ')}`);
    assert.equal(audit.rawSolutions, 1, `Expected rawSolutions=1 on ${level.id}`);
    assert.equal(audit.uniqueEffectiveSolutions, 1, `Expected uniqueEffectiveSolutions=1 on ${level.id}`);
    assert.equal(audit.hasDeadDumpOverlap, false);

    if (level.chapter <= 6) {
      assert.equal(audit.hasLightArrows, false, `Unexpected light arrow in Ch.${level.chapter}: ${level.id}`);
    } else {
      assert.equal(audit.hasLightArrows, true, `Expected light arrow in Ch.${level.chapter}: ${level.id}`);
      assert.equal(audit.polarityErrors?.length ?? 0, 0, `Polarity error on ${level.id}`);
      const arrows = level.mode === 'switcheroo' ? level.trayArrows || [] : level.arrows || [];
      for (const a of arrows) {
        assert.equal(a.color || 'black', 'black', `Light-Mover firewall: non-black arrow in ${level.id}`);
      }
      for (const s of level.scraps || []) {
        assert.equal(s.kind, 'opaque', `Light-Mover firewall: non-opaque scrap in ${level.id}`);
      }
      if (level.chapter === 7) {
        assert.equal(audit.isPureLight, true, `Expected Pure Light in Ch.7: ${level.id}`);
      } else {
        assert.equal(audit.isMixedPolarity, true, `Expected Mixed Polarity in Ch.8: ${level.id}`);
      }
    }
  }
});
