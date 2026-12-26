# BLINK— Solver Critique Report

## Summary Table
| ID | Role | Status | Raw Sols | Effective Sols | Ratio | Ticks | Events Hit | Warnings |
|---|---|---|---|---|---|---|---|---|
| ch1-00-first-brake | lesson | PASS | 1 | 1 | 6.25% | 4 | WALL_BOUNCE | none |
| ch1-01-overlap-brake | lesson | PASS | 1 | 1 | 0.33% | 5 | STATUE_BOUNCE, OVERLAP_REQUIRED | none |
| ch1-06-splice | exercise | PASS | 1 | 1 | 0.31% | 4 | STATUE_BOUNCE, OVERLAP_REQUIRED | none |
| ch1-02-early-statue | exercise | PASS | 1 | 1 | 0.42% | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch1-07-chain-brake | exercise | PASS | 1 | 1 | 0.25% | 11 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, WALL_BOUNCE, OVERLAP_REQUIRED | none |
| ch1-03-peephole-orbit | lesson | PASS | 1 | 1 | 11.11% | 3 | STATUE_BOUNCE | none |
| ch1-05-keyhole-relay | surprise | PASS | 1 | 1 | 0.56% | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| ch1-04-clash-cross | exercise | PASS | 1 | 1 | 0.31% | 4 | CLASH_CONVERGE | none |
| ch1-08-clash-relay | exercise | PASS | 1 | 1 | 0.17% | 5 | CLASH_CONVERGE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| ch1-09-shadow-exam | exam | PASS | 1 | 1 | 0.01% | 5 | WALL_BOUNCE, CLASH_CONVERGE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| ch2-01-pinned-clash | lesson | PASS | 1 | 1 | 0.20% | 3 | CLASH_HEAD_ON | none |
| ch2-02-living-post | lesson | PASS | 1 | 1 | 0.40% | 5 | STATUE_BOUNCE, WALL_BOUNCE | none |
| ch2-03-tick-parity | exercise | PASS | 1 | 1 | 0.20% | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch2-04-three-body | exam | PASS | 1 | 1 | 0.02% | 5 | CLASH_HEAD_ON, STATUE_BOUNCE | none |
| ch2-05-hollow-clash | surprise | PASS | 1 | 1 | 0.20% | 3 | CLASH_CONVERGE | none |
| ch3-01-parallel-hook | lesson | PASS | 1 | 1 | 0.63% | 4 | CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | none |
| ch3-02-mirror-corridor | exercise | PASS | 1 | 1 | 0.31% | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch3-03-hook-switch | exam | PASS | 1 | 1 | 0.24% | 7 | CLASH_HEAD_ON, CLASH_PARALLEL, WALL_BOUNCE | none |
| ch3-04-double-bounce | surprise | PASS | 1 | 1 | 0.25% | 4 | CLASH_CONVERGE | none |
| ch4-01-shared-gel | lesson | PASS | 1 | 1 | 12.50% | 5 | STATUE_BOUNCE, SHARED_GEL_STATUE | none |
| ch4-04-crossweave | exercise | PASS | 1 | 1 | 1.04% | 6 | OPAQUE_POCKET_WAKE, WALL_BOUNCE, OVERLAP_REQUIRED | none |
| ch4-02-eclipse-brake | surprise | PASS | 1 | 1 | 1.39% | 3 | OPAQUE_POCKET_WAKE, CLASH_CONVERGE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | none |
| ch4-03-filter-switch | exam | PASS | 1 | 1 | 0.20% | 4 | OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE | none |
| ch4-05-chromatic-lock | exam | PASS | 1 | 1 | 0.39% | 4 | OPAQUE_POCKET_WAKE, CLASH_HEAD_ON, CLASH_PARALLEL, WALL_BOUNCE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | none |
| ch5-01-second-wind | lesson | PASS | 1 | 1 | 0.25% | 5 | STATUE_BOUNCE, MULTI_BLINK_REQUIRED | none |
| ch5-02-leapfrog | exercise | PASS | 1 | 1 | 0.39% | 8 | STATUE_BOUNCE, WALL_BOUNCE, MULTI_BLINK_REQUIRED | none |
| ch5-04-twin-hook-relay | exam | PASS | 1 | 1 | 0.39% | 6 | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, MULTI_BLINK_REQUIRED | none |
| ch5-05-grand-unseen | surprise | PASS | 1 | 1 | 0.39% | 8 | STATUE_BOUNCE, WALL_BOUNCE, MULTI_BLINK_REQUIRED | none |
| ch5-03-color-shift | exam | PASS | 1 | 1 | 0.00% | 5 | OPAQUE_POCKET_WAKE, CLASH_CONVERGE, CLASH_HEAD_ON, WALL_BOUNCE, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |

## Detailed Critiques (Only for WARN / FAIL or Multi-Solution Levels)
_All levels passed with a single unique solution and zero warnings._
