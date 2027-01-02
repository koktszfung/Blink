# BLINK— Solver Critique Report

## Summary Table
| ID | Role | Status | Raw | Eff | Ratio (|S|) | Naive | Near-Miss | Depth | Ticks | Events Hit | Warnings |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ch1-00-first-brake | lesson | PASS | 1 | 1 | 6.25% (16) | 3 | 2 | 1 | 4 | WALL_BOUNCE | none |
| ch1-01-overlap-brake | lesson | PASS | 1 | 1 | 0.33% (300) | 34 | 41 | 2 | 5 | STATUE_BOUNCE, OVERLAP_REQUIRED | none |
| ch1-02-early-statue | lesson | PASS | 1 | 1 | 0.31% (320) | 12 | 95 | 2 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| rep-ch1-key-03-eyepiece | exercise | PASS | 1 | 1 | 0.69% (144) | 19 | 18 | 4 | 6 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| rep-ch1-ex-02-inkwell | exercise | PASS | 1 | 1 | 0.52% (192) | 7 | 22 | 3 | 4 | STATUE_BOUNCE, CLASH_HEAD_ON, OVERLAP_REQUIRED | none |
| rep-ch1-key-02-borehole | exercise | PASS | 1 | 1 | 0.56% (180) | 6 | 19 | 3 | 5 | STATUE_BOUNCE, CLASH_HEAD_ON, OVERLAP_REQUIRED | none |
| rep-ch1-key-01-peephole | exercise | PASS | 1 | 1 | 0.56% (180) | 8 | 53 | 4 | 4 | WALL_BOUNCE, STATUE_BOUNCE, CLASH_CONVERGE, OVERLAP_REQUIRED | none |
| ch1-07-vanguard | exercise | PASS | 1 | 1 | 0.25% (400) | 0 | 28 | 3 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| ch1-04-canal | exercise | PASS | 1 | 1 | 2.00% (50) | 1 | 12 | 3 | 5 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE | none |
| ch1-08-clash-relay | exercise | PASS | 1 | 1 | 0.25% (400) | 7 | 20 | 3 | 6 | STATUE_BOUNCE, CLASH_CONVERGE, OVERLAP_REQUIRED | none |
| rep-ch1-ex-03-plumbline | exercise | PASS | 1 | 1 | 0.69% (144) | 3 | 22 | 4 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, OVERLAP_REQUIRED | none |
| rep-ch1-ex-01-drafting | exam | PASS | 1 | 1 | 0.39% (256) | 2 | 56 | 4 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, OVERLAP_REQUIRED | none |
| ch2-00-tacked | lesson | PASS | 1 | 1 | 4.35% (23) | — | 2 | 1 | 3 | WALL_BOUNCE | none |
| ch2-01-pinned-clash | lesson | PASS | 1 | 1 | 0.20% (506) | — | 2 | 1 | 3 | CLASH_HEAD_ON | none |
| ch2-02-living-post | lesson | PASS | 1 | 1 | 0.40% (253) | — | 81 | 2 | 5 | WALL_BOUNCE, STATUE_BOUNCE | none |
| ch2-03-tick-parity | exercise | PASS | 1 | 1 | 0.20% (506) | — | 80 | 2 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch2-06-offset | exercise | PASS | 1 | 1 | 0.14% (702) | — | 141 | 2 | 4 | WALL_BOUNCE, CLASH_HEAD_ON | none |
| ch2-04-three-body | exercise | PASS | 1 | 1 | 0.02% (5313) | — | 488 | 2 | 5 | STATUE_BOUNCE, CLASH_HEAD_ON | none |
| ch2-08-slipstream | exercise | PASS | 1 | 1 | 0.01% (6900) | — | 239 | 3 | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch2-09-clockwork | exam | PASS | 1 | 1 | 0.00% (29260) | — | 252 | 3 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON | none |
| ch3-00-left-hook | lesson | PASS | 1 | 1 | 6.25% (16) | 3 | 2 | 1 | 4 | WALL_BOUNCE | none |
| ch3-01-parallel-hook | lesson | PASS | 1 | 1 | 0.63% (160) | 12 | 4 | 3 | 4 | CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | none |
| ch3-02-counterturn | exercise | PASS | 1 | 1 | 0.48% (210) | 5 | 25 | 3 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | none |
| ch3-05-stagger | exercise | PASS | 1 | 1 | 0.42% (240) | 7 | 68 | 5 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | none |
| ch3-06-bilateral | exercise | PASS | 1 | 1 | 0.56% (180) | 2 | 35 | 4 | 7 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, OVERLAP_REQUIRED | none |
| ch3-04-chiral | surprise | PASS | 1 | 1 | 2.08% (48) | 2 | 7 | 6 | 5 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | none |
| ch3-03-hook-switch | exercise | PASS | 1 | 1 | 0.24% (420) | — | 47 | 3 | 7 | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL | none |
| rep-rib-02-flume | exercise | PASS | 1 | 1 | 0.20% (504) | — | 52 | 3 | 4 | WALL_BOUNCE, EDGE_WALL_BOUNCE, CLASH_CONVERGE | none |
| rep-rib-01-culvert | exercise | PASS | 1 | 1 | 0.40% (252) | — | 42 | 4 | 5 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch3-08-mirrored | exercise | PASS | 1 | 1 | 0.01% (8775) | — | 414 | 3 | 8 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | none |
| ch5-06-mainspring | exercise | PASS | 1 | 1 | 0.83% (120) | — | 49 | 7 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL | none |
| ch3-07-ratchet | exercise | PASS | 1 | 1 | 0.06% (1716) | — | 168 | 4 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, CLASH_CONVERGE | none |
| ch3-09-pivot | exam | PASS | 1 | 1 | 0.20% (500) | 16 | 79 | 5 | 7 | WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | none |
| ch4-01-shared-gel | lesson | PASS | 1 | 1 | 12.50% (8) | — | 1 | 2 | 5 | STATUE_BOUNCE, SHARED_GEL_STATUE | none |
| ch4-04-crossweave | exercise | PASS | 1 | 1 | 1.04% (96) | — | 18 | 3 | 6 | WALL_BOUNCE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | none |
| ch4-08-iris | exercise | PASS | 1 | 1 | 0.52% (192) | — | 26 | 4 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OVERLAP_REQUIRED | none |
| rep-ch4-opt-03-tintype | exercise | PASS | 1 | 1 | 0.93% (108) | — | 11 | 5 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | none |
| rep-ch4-opt-01-redshift | exercise | PASS | 1 | 1 | 0.69% (144) | — | 9 | 6 | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | none |
| ch4-02-dichroic | exercise | PASS | 1 | 1 | 1.23% (81) | — | 4 | 6 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | none |
| ch4-09-lens | exercise | PASS | 1 | 1 | 0.13% (756) | — | 84 | 3 | 3 | CLASH_CONVERGE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK | none |
| ch4-03-filter-switch | exercise | PASS | 1 | 1 | 0.20% (506) | — | 23 | 5 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK | none |
| ch4-07-pinhole | exercise | PASS | 1 | 1 | 0.05% (2184) | — | 256 | 7 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, CLASH_CONVERGE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK | none |
| ch4-10-spectrum | exam | PASS | 1 | 1 | 0.31% (320) | — | 13 | 7 | 5 | STATUE_BOUNCE, SHARED_GEL_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | none |
| ch5-01-second-wind | lesson | PASS | 1 | 1 | 0.25% (400) | — | 8 | 2 | 5 | STATUE_BOUNCE, MULTI_BLINK_REQUIRED | none |
| ch5-02-leapfrog | exercise | PASS | 1 | 1 | 0.39% (256) | — | 14 | 3 | 8 | WALL_BOUNCE, STATUE_BOUNCE, MULTI_BLINK_REQUIRED | none |
| rep-ch5-2b-02-detent | exercise | PASS | 1 | 1 | 0.39% (256) | — | 14 | 2 | 6 | STATUE_BOUNCE, MULTI_BLINK_REQUIRED | none |
| ch5-11-turnstile | exercise | PASS | 1 | 1 | 0.25% (400) | — | 12 | 3 | 6 | STATUE_BOUNCE, CLASH_CONVERGE, MULTI_BLINK_REQUIRED | none |
| ch5-07-shutter | exercise | PASS | 1 | 1 | 0.69% (144) | — | 12 | 4 | 7 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, MULTI_BLINK_REQUIRED | none |
| ch5-08-windup | exercise | PASS | 1 | 1 | 0.25% (400) | — | 20 | 3 | 6 | STATUE_BOUNCE, CLASH_CONVERGE, MULTI_BLINK_REQUIRED | none |
| rep-ch5-2b-03-flywheel | exercise | PASS | 1 | 1 | 0.03% (2916) | — | 195 | 5 | 7 | STATUE_BOUNCE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch5-10-exposure | exam | PASS | 1 | 1 | 0.00% (20736) | — | 37 | 5 | 6 | WALL_BOUNCE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch6-01-refract | exercise | PASS | 1 | 1 | 0.01% (17550) | — | 50 | 7 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK | none |
| ch6-02-diopter | exercise | PASS | 1 | 1 | 0.00% (23940) | — | 170 | 7 | 6 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, OPAQUE_POCKET_WAKE | none |
| ch6-03-bifocal | exercise | PASS | 1 | 1 | 0.31% (320) | — | 72 | 5 | 5 | STATUE_BOUNCE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | none |
| ch6-04-oculus | exercise | PASS | 1 | 1 | 0.69% (144) | — | 12 | 5 | 8 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, MULTI_BLINK_REQUIRED | none |
| ch6-05-escapement | exercise | PASS | 1 | 1 | 0.02% (5184) | — | 484 | 5 | 9 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch6-06-ricochet | exercise | PASS | 1 | 1 | 0.44% (225) | — | 19 | 6 | 8 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_CONVERGE, MULTI_BLINK_REQUIRED | none |
| ch6-07-chroma | exercise | PASS | 1 | 1 | 0.00% (20736) | — | 474 | 7 | 7 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch6-08-parallax | exercise | PASS | 1 | 1 | 0.00% (32400) | — | 275 | 7 | 5 | WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch6-09-darkroom | exercise | PASS | 1 | 1 | 0.01% (18225) | — | 100 | 7 | 7 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| ch6-11-darkbox | exercise | PASS | 1 | 1 | 0.06% (1716) | — | 113 | 9 | 6 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_CONVERGE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK | none |
| ch6-10-totality | exam | PASS | 1 | 1 | 0.01% (11664) | — | 43 | 9 | 8 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, CLASH_CONVERGE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |
| light-01-glare | lesson | PASS | 1 | 1 | 2.78% (36) | 5 | 11 | 5 | 6 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-top-ch7-03-helix | exercise | PASS | 1 | 1 | 1.39% (72) | 5 | 16 | 5 | 6 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH | none |
| light-l1-02-gnomon | exercise | PASS | 1 | 1 | 0.14% (729) | 9 | 20 | 5 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-07-aperture | exercise | PASS | 1 | 1 | 0.10% (972) | 13 | 26 | 5 | 7 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-l1-01-umbra | exercise | PASS | 1 | 1 | 0.05% (2160) | 150 | 167 | 6 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-top-ch7-01-sundrop | exercise | PASS | 1 | 1 | 0.06% (1716) | — | 136 | 3 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH | none |
| light-top-ch7-05-luxbox | exercise | PASS | 1 | 1 | 0.08% (1296) | 29 | 107 | 9 | 7 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-l2-04-orrery | exam | PASS | 1 | 1 | 0.12% (858) | — | 140 | 6 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH | none |
| light-04-penumbra | lesson | PASS | 1 | 1 | 0.50% (200) | — | 38 | 5 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-l3-01-twilight | exercise | PASS | 1 | 1 | 1.23% (81) | — | 27 | 5 | 4 | CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-l6-01-antumbra | exercise | PASS | 1 | 1 | 0.93% (108) | — | 10 | 5 | 5 | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH | none |
| light-l3-05-equinox | exercise | PASS | 1 | 1 | 0.42% (240) | — | 19 | 6 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED | none |
| light-l4-04-rimlight | exercise | PASS | 1 | 1 | 0.55% (182) | — | 31 | 4 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH | none |
| light-l4-01-sunbeam | exercise | PASS | 1 | 1 | 0.06% (1716) | — | 45 | 6 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH | none |
| light-top-ch8-01-duskfall | exercise | PASS | 1 | 1 | 0.39% (256) | — | 6 | 4 | 6 | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED | none |
| light-top-ch8-02-sundown | exercise | PASS | 1 | 1 | 1.23% (81) | — | 6 | 4 | 6 | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED | none |
| light-top-ch8-05-corona | exercise | PASS | 1 | 1 | 1.23% (81) | — | 12 | 9 | 6 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, SHARED_SHADOW_STATUE, SEAM_CLASH, LIGHT_CATCH | none |
| light-top-ch8-03-moonrise | exam | PASS | 1 | 1 | 0.05% (2025) | — | 9 | 6 | 6 | STATUE_BOUNCE, CLASH_HEAD_ON, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | none |

## Detailed Critiques (Only for WARN / FAIL or Multi-Solution Levels)
_All levels passed with a single unique solution and zero warnings._
