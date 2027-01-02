# BLINK— Optic Walls v2 Remine & 80-Level Shrink Audit Report

## Summary
- **Guardrails:** `src/engine.js` and `src/levels/campaign.json` untouched (`git diff main` empty; campaign locked at **80 / 80 PASS**). Zero `allowUnusedScraps`, zero `blinks: 3`, zero `2B on 3×3`, zero `polarity: "light"` mixed with colored walls, zero title collisions (`<= 12` chars, no `Louvre`).
- **Part 1 (`tools/eval_fun_metric.js`):** Added Colored-Wall Naive Prior (`+1.5` matching thin-wall ray, `+1.5` mismatched thin-wall ray whose 90° bounce aligns with an open target) plus `trapDensity` (`NM/|S|`), `activeTrapDensity`, `hasEarlyFreezeStatue`, `coloredWallCount`, `hasBothWallColors`, and `crossBlinkWallReuse`. Verified `0 / 11` false positives on protected gems and `38 / 38` unit tests passing.
- **Part 2 (`src/levels/optic_wall_candidates.json`, v2):** Mined **11 / 11 strict zero-relaxation candidates** across all 5 targeted buckets (every bucket hit quota; v1 backed up at `src/levels/optic_wall_candidates_v1_backup.json`). All 11 pass `verify_levels.js` with **0 WARN**, **100% strict `rm:0 / sol:0` dual-ablation** on every colored wall, **`hasEarlyFreezeStatue === false`**, and **`localLoopRate === 0.00`**. All 6 non-tutorial 1B `2CW` slots (`Prism`, `Sluice`, `Loom`, `Lattice`, `Vault`, `Cavity`) feature both Red + Blue walls, and all 3 Double-Blink candidates (`Reticle`, `Vernier`, `Diaphragm`) achieve `crossBlinkWallReuse === true`.
- **Part 3 (80-Level Campaign Shrink Audit):** Audited all **80** campaign levels under strict non-destructive red-herring & symmetry preservation: **9 `SAFE-SHRINK`** (exported to `src/levels/campaign_shrunk_preview.json`, wired to `/?pack=shrunk-preview`, **9 / 9 PASS, 0 WARN**), **46 `BORDERLINE`** (held back), and **25 `TIGHT / LOCKED`**.

## Table 1 — Optic Walls v2 Roster (`/?pack=optic-walls`, 11 / 11 PASS, 0 WARN)

| Bucket | ID | Title | Mode | Grid (Shrink Note) | Entities (CW colors) | \|S\| | NM | NM/\|S\| | Prior/Act% | VFTrap | Ticks | Events | Dual-Ablation | Link |
|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---|---|
| OW2-INTRO | `ow2-intro-01-sieve` | Sieve | Std 1B (lesson) | 3×4 (crop col 3 drops prior 0.06) | 3A(RBB), 3T, R4+B3, CW:B, 1W | 24 | 6 | 25% | 19% | 6 | 5 | STATUE_BOUNCE, SH_GEL_ST, CW_BOUNCE, CW_PASS, OVLP_REQ | `B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-intro-01-sieve) |
| OW2-CLASH | `ow2-clash-01-prism` | Prism | Std 1B | 4×4 (tight) | 3A(RBR), 2T, R6+B4, CW:R+B, 3SE, 3W | 36 | 19 | 53% | 15% | 7 | 8 | PERIM_BNC, CLASH_HEAD_ON, CLASH_PARALLEL, CLASH_CONVERGE, CW_BOUNCE, CW_PASS, OVLP_REQ | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-clash-01-prism) |
| OW2-CLASH | `ow2-clash-02-sluice` | Sluice | Std 1B | 4×4 (crop row 0 drops NM/\|S\| 31%→0%) | 4A(RBBR), 4T, R6+B4, CW:R+B, 3SE, 1W | 36 | 11 | 31% | 22% | 9 | 8 | PERIM_BNC, STATUE_BOUNCE, SH_GEL_ST, CLASH_HEAD_ON, CLASH_PARALLEL, CW_BOUNCE, CW_PASS, OVLP_REQ | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-clash-02-sluice) |
| OW2-SW | `ow2-sw-01-loom` | Loom | Sw 1B | 3×3 (tight) | 3A(RBR), 3T, R4+B4, CW:R+B, 9SE | 60 | 18 | 30% | act:35% (topK:75%) | — | 8 | PERIM_BNC, OPQ_WAKE, CW_BOUNCE, CW_PASS | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-sw-01-loom) |
| OW2-SW | `ow2-sw-02-lattice` | Lattice | Sw 1B | 3×3 (tight) | 3A(RBR), 3T, R3+B4, CW:R+B, 10SE | 120 | 34 | 28% | act:60% (topK:85%) | — | 6 | PERIM_BNC, OPQ_WAKE, CW_BOUNCE, CW_PASS | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-sw-02-lattice) |
| OW2-SW | `ow2-sw-03-pane` | Pane | Sw 1B | 3×3 (tight) | 3A(RBR), 3T, R4+O4, CW:B, Sealed | 120 | 62 | 52% | act:48% (topK:80%) | — | 5 | PERIM_BNC, CLASH_HEAD_ON, CLASH_CONVERGE, CW_BOUNCE, CW_PASS | `B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-sw-03-pane) |
| OW2-BOX | `ow2-box-01-vault` | Vault | Sw 1B | 3×3 (tight) | 3A(RBB), 3T, R4+B4, CW:R+B, Sealed | 120 | 37 | 31% | act:50% (topK:95%) | — | 5 | PERIM_BNC, OPQ_WAKE, GEL_BRAKE_K, CW_BOUNCE, CW_PASS | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-box-01-vault) |
| OW2-BOX | `ow2-box-02-cavity` | Cavity | Sw 1B | 3×3 (tight) | 3A(RBB), 3T, R4+B4, CW:R+B, Sealed | 120 | 30 | 25% | act:46% (topK:65%) | — | 5 | PERIM_BNC, OPQ_WAKE, GEL_BRAKE_K, CW_BOUNCE, CW_PASS | `R(rm:0/sol:0) B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-box-02-cavity) |
| OW2-2B | `ow2-2b-01-reticle` | Reticle | Std 2B | 4×3 (cropped 4×4→4×3) | 3A(RBB), 3T, R6+B4, CW:R | 144 | 18 | 13% | b1E:0.33 | — | 5 | STATUE_BOUNCE, OPQ_WAKE, GEL_BRAKE_K, CW_BOUNCE, CW_PASS, OVLP_REQ, 2B_REQ, crossBlinkReuse:true | `R(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-2b-01-reticle) |
| OW2-2B | `ow2-2b-02-vernier` | Vernier | Std 2B | 3×4 (cropped 4×4→3×4) | 3A(RBB), 3T, R4+B6, CW:R | 144 | 6 | 4% | b1E:0.33 | — | 5 | STATUE_BOUNCE, OPQ_WAKE, GEL_BRAKE_K, CW_BOUNCE, CW_PASS, OVLP_REQ, 2B_REQ, crossBlinkReuse:true | `R(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-2b-02-vernier) |
| OW2-2B | `ow2-2b-03-diaphragm` | Diaphragm | Std 2B | 3×4 (tight) | 3A(RBB), 3T, R6+B3, CW:B | 324 | 17 | 5% | b1E:0.39 | — | 6 | STATUE_BOUNCE, OPQ_WAKE, GEL_BRAKE_K, CW_BOUNCE, CW_PASS, OVLP_REQ, 2B_REQ, crossBlinkReuse:true | `B(rm:0/sol:0)` | [Play](https://blink-game.cloud.run/?pack=optic-walls&level=ow2-2b-03-diaphragm) |

> **Notes on Table 1:**
> - **Colored outer perimeter edges & strict `sol:0`:** Crossing an outer perimeter edge is always `OFF_BOARD`, so outer-perimeter colored walls never trigger `COLOR_WALL_PASS` on a winning run and fail strict `sol:0` dual-ablation (`NON_LOAD_BEARING_COLOR_WALL`). Both `OW2-BOX` candidates (`Vault`, `Cavity`) therefore use solid-black sealed perimeters with `2CW (R+B)` internal baffles (`100% rm:0/sol:0`).
> - **Double Blink (`OW2-2B`):** All three candidates (`Reticle`, `Vernier`, `Diaphragm`) pass `1B:0`, `isFrontLoadedMopUp: false`, `b2HasCausalPayoff: true`, `hasEarlyFreezeStatue: false`, `b1Entropy <= 0.40`, and `crossBlinkWallReuse: true` (each colored wall triggers both pass and bounce across the 2-Blink sequence).
> - **Bucket quotas:** Every bucket met target cleanly (`OW2-INTRO`: 1/1, `OW2-CLASH`: 2/2–3, `OW2-SW`: 3/2–3 with 2× U/L-framed `2CW` + 1× `3×3` sealed `1CW+CLASH`, `OW2-BOX`: 2/2 `2CW`, `OW2-2B`: 3/2–3) with zero relaxed gates.

## Table 2 — Campaign Shrink Audit: `SAFE-SHRINK` (9 / 80 Levels, `/?pack=shrunk-preview`, 9 / 9 PASS, 0 WARN)

| Ch | ID | Title | Mode | From → To | Crop | \|S\| | NM (Density) | WakeExact/VFTrap | Prior/Act% | uniqB1 | Playtest Link |
|---:|---|---|---|---|---|---:|---|---|---|---|---|
| 1 | `ch1-00-first-brake` | Shade | Std 1B | 5×5 → 4×4 | `B+R` | 16→9 | 2→2 (13%→22%) | 3→3 / 2→2 | 6%→11% | — | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch1-00-first-brake) |
| 2 | `ch2-00-tacked` | Tacked | Sw 1B | 5×5 → 4×4 | `B+R` | 23→14 | 2→2 (9%→14%) | — | 33%→33% | — | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch2-00-tacked) |
| 3 | `ch3-00-left-hook` | Left Hook | Std 1B | 5×5 → 4×4 | `B+R` | 16→9 | 2→2 (13%→22%) | 3→3 / 2→2 | 6%→11% | — | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch3-00-left-hook) |
| 4 | `ch4-01-shared-gel` | Safelight | Std 1B | 5×5 → 4×4 | `B+R` | 8→3 | 1→1 (13%→33%) | 2→2 / 1→1 | 6%→17% | — | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch4-01-shared-gel) |
| 5 | `ch5-01-second-wind` | Second Wind | Std 2B | 5×5 → 3×5 | `T+B` | 400→144 | 8→8 (2%→6%) | — | — | 3→3 | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch5-01-second-wind) |
| 5 | `ch5-02-leapfrog` | Leapfrog | Std 2B | 5×5 → 4×5 | `B` | 256→144 | 14→14 (5%→10%) | — | — | 4→4 | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch5-02-leapfrog) |
| 5 | `ch5-11-turnstile` | Turnstile | Std 2B | 5×6 → 5×5 | `R` | 400→256 | 12→12 (3%→5%) | — | — | 8→8 | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch5-11-turnstile) |
| 5 | `ch5-08-windup` | Windup | Std 2B | 6×5 → 5×5 | `T` | 400→256 | 20→20 (5%→8%) | — | — | 5→5 | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=ch5-08-windup) |
| 8 | `light-top-ch8-01-duskfall` | Duskfall | Std 2B | 5×5 → 4×4 | `B+R` | 256→81 | 6→6 (2%→7%) | — | — | 5→4 | [Play](https://blink-game.cloud.run/?pack=shrunk-preview&level=light-top-ch8-01-duskfall) |

## Table 3 — Campaign Shrink Audit: `BORDERLINE` Crops (46 Held Back) & `TIGHT / LOCKED` Count

- **`TIGHT / LOCKED` levels:** **25 / 80** (already minimal against winning trajectory, geometric symmetry, or sealed perimeter).
- **`BORDERLINE` levels:** **46 / 80** pass `raw=1, eff=1` with identical events/ablations, but alter decoy/red-herring metrics, Switcheroo lit-statue cells, or ratio caps — **held back** from `campaign_shrunk_preview.json`:

| Ch | ID | Title | Mode | From → To (Crop) | \|S\| | NM (Density) | Held-Back Reason(s) |
|---:|---|---|---|---|---:|---|---|
| 1 | `ch1-01-overlap-brake` | Margin | Std 1B | 5×5 → 3×4 (`T+B+R`) | 300→48 | 41→9 (14%→19%) | NM 41→9; vfTrap 39→9 |
| 1 | `ch1-02-early-statue` | Relay | Std 1B | 5×5 → 4×4 (`B+R`) | 320→108 | 95→41 (30%→38%) | NM 95→41; vfTrap 10→2 |
| 1 | `rep-ch1-key-03-eyepiece` | Eyepiece | Std 1B | 5×5 → 4×5 (`B`) | 144→72 | 18→5 (13%→7%) | NM 18→5; NM/|S| 12.5%→6.9%; vfTrap 25→8; prior 16.3%→10.4% |
| 1 | `rep-ch1-ex-02-inkwell` | Inkwell | Std 1B | 5×5 → 4×5 (`T`) | 192→96 | 22→14 (11%→15%) | NM 22→14; vfTrap 78→48 |
| 1 | `rep-ch1-key-02-borehole` | Borehole | Std 1B | 5×5 → 4×5 (`T`) | 180→96 | 19→13 (11%→14%) | NM 19→13; vfTrap 48→31 |
| 1 | `rep-ch1-key-01-peephole` | Peephole | Std 1B | 5×5 → 5×4 (`L`) | 180→96 | 53→24 (29%→25%) | NM 53→24; NM/|S| 29.4%→25.0%; vfTrap 68→30; prior 30.0%→22.9% |
| 1 | `ch1-07-vanguard` | Vanguard | Std 1B | 5×6 → 5×5 (`L`) | 400→256 | 28→24 (7%→9%) | vfTrap 25→19 |
| 1 | `ch1-08-clash-relay` | Crossfire | Std 1B | 6×6 → 6×5 (`L`) | 400→240 | 20→19 (5%→8%) | vfTrap 45→39 |
| 1 | `rep-ch1-ex-03-plumbline` | Plumbline | Std 1B | 5×5 → 5×4 (`R`) | 144→72 | 22→12 (15%→17%) | NM 22→12; vfTrap 36→20 |
| 1 | `rep-ch1-ex-01-drafting` | Drafting | Std 1B | 5×5 → 4×4 (`T+L`) | 256→81 | 56→23 (22%→28%) | NM 56→23; vfTrap 52→27 |
| 2 | `ch2-01-pinned-clash` | Turnabout | Sw 1B | 5×5 → 4×5 (`B`) | 506→306 | 2→2 (0%→1%) | litStatueCells 10→9 |
| 2 | `ch2-02-living-post` | Anchor | Sw 1B | 5×5 → 4×5 (`B`) | 253→153 | 81→61 (32%→40%) | NM 81→61 |
| 2 | `ch2-03-tick-parity` | Cadence | Sw 1B | 5×5 → 4×5 (`T`) | 506→306 | 80→60 (16%→20%) | NM 80→60 |
| 2 | `ch2-06-offset` | Offset | Sw 1B | 5×6 → 4×6 (`T`) | 702→420 | 141→105 (20%→25%) | NM 141→105; litStatueCells 9→8 |
| 2 | `ch2-04-three-body` | Three-Body | Sw 1B | 5×5 → 5×4 (`L`) | 5313→2448 | 488→203 (9%→8%) | NM 488→203; NM/|S| 9.2%→8.3%; actPrior 54.1%→32.1%; litStatueCells 11→8 |
| 2 | `ch2-08-slipstream` | Slipstream | Sw 1B | 6×5 → 5×4 (`T+L`) | 6900→1365 | 239→129 (3%→9%) | NM 239→129; litStatueCells 11→8 |
| 2 | `ch2-09-clockwork` | Clockwork | Sw 1B | 5×5 → 5×4 (`R`) | 29260→9520 | 252→147 (1%→2%) | NM 252→147 |
| 3 | `ch3-01-parallel-hook` | Tandem | Std 1B | 5×5 → 4×5 (`B`) | 160→96 | 4→4 (3%→4%) | vfTrap 41→25 |
| 3 | `ch3-02-counterturn` | Counterturn | Std 1B | 5×6 → 5×5 (`L`) | 210→136 | 25→17 (12%→13%) | NM 25→17; vfTrap 24→16 |
| 3 | `ch3-05-stagger` | Stagger | Std 1B | 5×6 → 4×5 (`B+R`) | 240→72 | 68→28 (28%→39%) | NM 68→28 |
| 3 | `ch3-06-bilateral` | Bilateral | Std 1B | 5×5 → 5×4 (`R`) | 180→96 | 35→27 (19%→28%) | NM 35→27; wakeExact 5→3; vfTrap 7→1 |
| 3 | `ch3-03-hook-switch` | Bank Shot | Sw 1B | 5×5 → 4×5 (`B`) | 420→240 | 47→37 (11%→15%) | NM 47→37 |
| 3 | `ch3-08-mirrored` | Mirrored | Sw 1B | 5×6 → 5×4 (`L2`) | 8775→2040 | 414→169 (5%→8%) | NM 414→169 |
| 3 | `ch3-09-pivot` | Pivot | Std 1B | 6×6 → 4×6 (`T+B`) | 500→180 | 79→47 (16%→26%) | NM 79→47; vfTrap 80→44 |
| 4 | `ch4-08-iris` | Iris | Std 1B | 5×6 → 4×6 (`T`) | 192→96 | 26→17 (14%→18%) | NM 26→17; vfTrap 37→14 |
| 4 | `rep-ch4-opt-03-tintype` | Tintype | Std 1B | 4×5 → 3×5 (`T`) | 108→54 | 11→8 (10%→15%) | NM 11→8; vfTrap 42→19 |
| 4 | `rep-ch4-opt-01-redshift` | Redshift | Std 1B | 5×5 → 5×4 (`R`) | 144→72 | 9→6 (6%→8%) | NM 9→6; vfTrap 123→63 |
| 4 | `ch4-09-lens` | Lens | Sw 1B | 5×6 → 5×5 (`L`) | 756→506 | 84→69 (11%→14%) | NM 84→69 |
| 4 | `ch4-03-filter-switch` | Aperture | Sw 1B | 5×5 → 4×4 (`B+R`) | 506→182 | 23→14 (5%→8%) | NM 23→14; litStatueCells 10→5 |
| 4 | `ch4-10-spectrum` | Spectrum | Std 1B | 6×6 → 4×6 (`T+B`) | 320→96 | 13→8 (4%→8%) | NM 13→8; vfTrap 239→70 |
| 5 | `rep-ch5-2b-02-detent` | Detent | Std 2B | 5×5 → 5×4 (`R`) | 256→144 | 14→10 (5%→7%) | NM 14→10 |
| 5 | `ch5-07-shutter` | Shutter | Std 2B | 5×6 → 5×5 (`R`) | 144→81 | 12→8 (8%→10%) | NM 12→8 |
| 5 | `rep-ch5-2b-03-flywheel` | Flywheel | Std 2B | 4×5 → 4×4 (`R`) | 2916→576 | 195→33 (7%→6%) | NM 195→33; NM/|S| 6.7%→5.7% |
| 5 | `ch5-10-exposure` | Exposure | Std 2B | 5×5 → 4×4 (`B+R`) | 20736→1296 | 37→16 (0%→1%) | NM 37→16 |
| 6 | `ch6-01-refract` | Refract | Sw 1B | 5×6 → 5×5 (`L`) | 17550→9240 | 50→40 (0%→0%) | NM 50→40 |
| 6 | `ch6-02-diopter` | Diopter | Sw 1B | 5×5 → 4×5 (`B`) | 23940→7280 | 170→90 (1%→1%) | NM 170→90 |
| 6 | `ch6-03-bifocal` | Bifocal | Std 1B | 6×6 → 6×5 (`L`) | 320→192 | 72→56 (23%→29%) | NM 72→56; vfTrap 246→137 |
| 6 | `ch6-04-oculus` | Oculus | Std 2B | 5×6 → 4×6 (`B`) | 144→64 | 12→3 (8%→5%) | NM 12→3; NM/|S| 8.3%→4.7% |
| 6 | `ch6-06-ricochet` | Ricochet | Std 2B | 6×5 → 5×4 (`B+L`) | 225→64 | 19→7 (8%→11%) | NM 19→7 |
| 6 | `ch6-07-chroma` | Chroma | Std 2B | 5×5 → 4×5 (`T`) | 20736→6561 | 474→266 (2%→4%) | NM 474→266 |
| 6 | `ch6-08-parallax` | Parallax | Std 2B | 5×5 → 4×5 (`T`) | 32400→11664 | 275→179 (1%→2%) | NM 275→179 |
| 6 | `ch6-09-darkroom` | Darkroom | Std 2B | 5×5 → 4×5 (`T`) | 18225→5184 | 100→65 (1%→1%) | NM 100→65 |
| 6 | `ch6-10-totality` | Totality | Std 2B | 5×5 → 5×4 (`L`) | 11664→2304 | 43→18 (0%→1%) | NM 43→18 |
| 8 | `light-04-penumbra` | Penumbra | Std 1B | 5×5 → 5×4 (`R`) | 200→80 | 38→14 (19%→18%) | NM 38→14; NM/|S| 19.0%→17.5%; vfTrap 19→13 |
| 8 | `light-l3-05-equinox` | Equinox | Std 1B | 5×5 → 4×4 (`B+L`) | 240→72 | 19→6 (8%→8%) | NM 19→6; vfTrap 21→4 |
| 8 | `light-l4-04-rimlight` | Rimlight | Sw 1B | 4×4 → 4×3 (`L`) | 182→90 | 31→16 (17%→18%) | NM 31→16; litStatueCells 6→5 |

