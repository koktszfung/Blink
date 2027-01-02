# BLINK— Replacements & Curated Light-Mover Chapters (Ch. 7 & Ch. 8) Report

**Branch:** `feat/replacements-and-light-chapters` (unmerged, unpushed, undeployed — ready for human playtesting)
**Locked Files Untouched:** `git diff -- src/levels/campaign.json src/engine.js` is **empty** (`campaign.json` locked at 51/51 PASS).
**Preview Packs Wired:**
- Part 1 Replacements (15 candidates): `/?pack=replacements` (individual: `/?candidate=<id>`)
- Proposed Chapter 7 — Pure Light (8 levels): `/?pack=light-ch7`
- Proposed Chapter 8 — Mixed Polarity (10 levels): `/?pack=light-ch8`

---

## 1. Upgraded `tools/eval_fun_metric.js` — Trace Twins & 11-Gem Regression Check

Four fixes implemented while keeping all existing solver metrics intact:
1. **1B Decoupling (All Standard 1B):** `hasDecoupledArrow` enforced across every `blinks === 1` Standard level (`arrows >= 2`), requiring all arrows to form a single connected component of direct clash/statue/seam/chain-block interactions while exempting `blinks === 2` Optics (cross-blink gel reuse such as *Exposure*).
2. **Switcheroo Active-Subset Prior (`solPriorActivePct`):** Ranks the winning placement strictly among Switcheroo placements where arrows occupy active/plausible shadow roles, eliminating near-`0.00` global compression (*Aperture* `0.01 → 0.46`, *Diopter* `0.00 → 0.51`).
3. **Double Blink B1→B2 Climax Asymmetry:** Computes `b1EventCount`, `b2EventCount`, `b2HasCausalPayoff`, `b2PayoffRatio`, `isFrontLoadedMopUp` (B1 fires main clash/statue while B2 is a 0-interaction walk), and `isFrontLoadedClimax` (B2 fails to escalate over B1).
4. **Light-Mover Naive Priors:** Pure Light (`+2` covered target, `-2` covered light start, `-1.5` overlap cell); Mixed Polarity (`+2` Dark start / Light target covered, `-2` Light start / Dark target covered, `-1` overlap cell).

### 4 Trace Twin Pairs

| Pair | Level | Mode | \|S\| | B1 Ev | B2 Ev | B2 Payoff | B2 Ratio | MopUp | B1 Entropy | Prior% | Active% | TopKClean | LocTicks | Hygiene Gate |
|---|---|---|---:|---:|---:|---|---:|---|---:|---:|---:|---:|---:|---|
| 1 | **Windup** (`ch5-08-windup`) | std/B2 | 400 | 1 | 2 | true | 0.67 | false | 0.25 | — | — | — | 0.71 | **PASS** |
| 1 | **Turnstile** (`ch5-11-turnstile`) | std/B2 | 400 | 1 | 1 | true | 0.50 | false | 0.40 | — | — | — | 1.63 | **FLAG** (`FRONT_LOADED_CLIMAX`) |
| 2 | **Shutter** (`ch5-07-shutter`) | std/B2 | 144 | 0 | 2 | true | 1.00 | false | 0.58 | — | — | — | 2.33 | **PASS** |
| 2 | **Carousel** (`ch5-09-carousel`) | std/B2 | 256 | 2 | 1 | true | 0.33 | false | 0.44 | — | — | — | 2.00 | **FLAG** (`FRONT_LOADED_CLIMAX`) |
| 3 | **Exposure** (`ch5-10-exposure`) | std/B2 | 20736 | 0 | 4 | false* | 1.00 | false | 0.08 | — | — | — | 2.33 | **PASS** |
| 3 | **Crosshair** (`ch5-03-color-shift`) | std/B2 | 50625 | 2 | 0 | false | 0.00 | **true** | 0.03 | — | — | — | 2.53 | **FLAG** (`FRONT_LOADED_MOP_UP`) |
| 4 | **Aperture** (`ch4-03-filter-switch`) | sw/B1 | 506 | — | — | — | — | — | — | 0.01 | **0.46** | 0.95 | 2.71 | **PASS** |
| 4 | **Refract** (`ch6-01-refract`) | sw/B1 | 17550 | — | — | — | — | — | — | 0.00 | 0.47 | 0.95 | 3.43 | **PASS** (`35×` larger `\|S\|`) |

*\*Exposure has 0 causal interactions in B1 and cross-blink optical payoff (`OPAQUE_POCKET_WAKE` + `SINGLE_GEL_BRAKE_BLACK`) in B2, so `isFrontLoadedMopUp === false`.*

### 11 Protected Gems False-Positive Check (**0 / 11 False Positives**)

| # | Gem | ID | Mode | Key Metrics | Gate |
|---|---|---|---|---|---|
| 1 | **Windup** | `ch5-08-windup` | std/B2 | `b2Ratio=0.67`, `H1=0.25`, `mopUp=false` | **PASS** |
| 2 | **Exposure** | `ch5-10-exposure` | std/B2 | `b2Ratio=1.00`, `H1=0.08`, 2B Optics exempt | **PASS** |
| 3 | **Parallax** | `ch6-08-parallax` | std/B2 | `b2Ratio=0.67`, `H1=0.04`, B2 parallel clash | **PASS** |
| 4 | **Anchor** | `ch2-02-living-post` | sw/B1 | `prior=0.09`, `actPct=0.57` | **PASS** |
| 5 | **Bank Shot** | `ch3-03-hook-switch` | sw/B1 | `prior=0.02`, `actPct=0.47` | **PASS** |
| 6 | **Aperture** | `ch4-03-filter-switch` | sw/B1 | `prior=0.01`, `actPct=0.46` | **PASS** |
| 7 | **Shutter** | `ch5-07-shutter` | std/B2 | `b2Ratio=1.00`, `H1=0.58`, `mopUp=false` | **PASS** |
| 8 | **Three-Body** | `ch2-04-three-body` | sw/B1 | `prior=0.04`, `actPct=0.54` | **PASS** |
| 9 | **Chiral** | `ch3-04-chiral` | std/B1 | `prior=0.26`, `decoup=false`, `forced=false` | **PASS** |
| 10 | **Second Wind** | `ch5-01-second-wind` | std/B2 | `b2Ratio=1.00`, `H1=0.15`, `mopUp=false` | **PASS** |
| 11 | **Ratchet** | `ch3-07-ratchet` | sw/B1 | `prior=0.03`, `actPct=0.50` | **PASS** |

*(Diagnostic checks on cut levels: `Antipode` flagged `ROT180_SYMMETRY` with `hasCrossColorCoupling=false`; `Watchbox` flagged `2B_ON_3X3, FRONT_LOADED_CLIMAX`; `Diopter` fixed `prior=0.00 → actPct=0.51`.)*

---

## 2. Part 1 — Targeted Ch. 1 / 4 / 5 / Ribbon Replacement Candidates (`src/levels/replacement_candidates.json`)

All **15 candidates** (`raw=1, eff=1, 0 WARN, 0 hygiene flags`, zero title collisions, zero arrows starting on targets) — Playtest pack: `/?pack=replacements`

| Bucket | ID | Title | Target Ch | Mode | Grid | Entities | \|S\| | NearMiss | Prior% | TopKClean | Ticks | Events | Gate | Playtest |
|---|---|---|---:|---|---|---|---:|---:|---:|---:|---:|---|---|---|
| R-CH1-KEY | `rep-ch1-key-01-peephole` | **Peephole** | Ch. 1 | std/B1 | 5×5 | 3A/2T/2S/1W | 180 | 53 | 30% (`w=24`) | 0.70 | 4 | WALL_BOUNCE, STATUE_BOUNCE, CLASH_CONVERGE, OVERLAP_REQUIRED (`P3→S3:0`) | **PASS** | `/?candidate=rep-ch1-key-01-peephole` |
| R-CH1-KEY | `rep-ch1-key-02-borehole` | **Borehole** | Ch. 1 | std/B1 | 5×5 | 3A/2T/2S/0W | 180 | 19 | 23% (`w=21`) | 0.60 | 5 | STATUE_BOUNCE, CLASH_HEAD_ON, OVERLAP_REQUIRED (`P3→S3:0`) | **PASS** | `/?candidate=rep-ch1-key-02-borehole` |
| R-CH1-KEY | `rep-ch1-key-03-eyepiece` | **Eyepiece** | Ch. 1 | std/B1 | 5×5 | 3A/2T/2S/1W | 144 | 18 | 16% (`w=42`) | 0.00 | 6 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED (`P3→S3:0`) | **PASS** | `/?candidate=rep-ch1-key-03-eyepiece` |
| R-CH1-EX | `rep-ch1-ex-01-drafting` | **Drafting** | Ch. 1 | std/B1 | 5×5 | 4A/2T/2S/0W | 256 | 56 | 20% (`w=6`) | 0.75 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch1-ex-01-drafting` |
| R-CH1-EX | `rep-ch1-ex-02-inkwell` | **Inkwell** | Ch. 1 | std/B1 | 5×5 | 3A/2T/2S/0W | 192 | 22 | 39% (`w=14`) | 0.60 | 4 | STATUE_BOUNCE, CLASH_HEAD_ON, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch1-ex-02-inkwell` |
| R-CH1-EX | `rep-ch1-ex-03-plumbline` | **Plumbline** | Ch. 1 | std/B1 | 5×5 | 4A/2T/2S/0W | 144 | 22 | 25% (`w=8`) | 0.80 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch1-ex-03-plumbline` |
| R-CH4-OPT | `rep-ch4-opt-01-redshift` | **Redshift** | Ch. 4 | std/B1 | 5×5 | 3A/3T/2S/1W | 144 | 9 | 72% (`xCol`) | 1.00 | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch4-opt-01-redshift` |
| R-CH4-OPT | `rep-ch4-opt-02-cyanotype` | **Cyanotype** | Ch. 4 | std/B1 | 5×5 | 2A/2T/2S/0W | 144 | 22 | 61% (`xCol`) | 0.95 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch4-opt-02-cyanotype` |
| R-CH4-OPT | `rep-ch4-opt-03-tintype` | **Tintype** | Ch. 4 | std/B1 | 4×5 | 3A/2T/2S/0W | 108 | 11 | 26% (`xCol`) | 1.00 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch4-opt-03-tintype` |
| R-CH4-OPT | `rep-ch4-opt-04-filterbox` | **Filterbox** | Ch. 4 | std/B1 | 4×5 | 2A/2T/2S/0W | 96 | 18 | 37% (`xCol`) | 0.85 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_GEL_STATUE, OVERLAP_REQUIRED | **PASS** | `/?candidate=rep-ch4-opt-04-filterbox` |
| R-CH5-2B | `rep-ch5-2b-01-pendulum` | **Pendulum** | Ch. 5 | std/B2 | 5×6 | 3A/2T/1S/1W | 400 | 20 | `H1=0.25` | `locT=1.14` | 5 | WALL_BOUNCE, STATUE_BOUNCE, MULTI_BLINK_REQUIRED (`b2R=1.00`, `1B:0`) | **PASS** | `/?candidate=rep-ch5-2b-01-pendulum` |
| R-CH5-2B | `rep-ch5-2b-02-detent` | **Detent** | Ch. 5 | std/B2 | 5×5 | 3A/2T/1S/0W | 256 | 14 | `H1=0.31` | `locT=0.50` | 6 | STATUE_BOUNCE, MULTI_BLINK_REQUIRED (`b2R=1.00`, `1B:0`) | **PASS** | `/?candidate=rep-ch5-2b-02-detent` |
| R-CH5-2B | `rep-ch5-2b-03-flywheel` | **Flywheel** | Ch. 5 | std/B2 | 4×5 | 3A/3T/2S/0W | 2916 | 195 | `H1=0.15` | `locT=2.18` | 7 | STATUE_BOUNCE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED (`b2R=1.00`, `1B:0`) | **PASS** | `/?candidate=rep-ch5-2b-03-flywheel` |
| R-RIB | `rep-rib-01-culvert` | **Culvert** | Ch. 3 | sw/B1 | 2×6 | 3A/3T/2S/0W/1E | 252 | 42 | `act=49%` | 0.85 | 5 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | **PASS** | `/?candidate=rep-rib-01-culvert` |
| R-RIB | `rep-rib-02-flume` | **Flume** | Ch. 3 | sw/B1 | 2×6 | 3A/3T/2S/0W/1E | 504 | 52 | `act=39%` | 0.60 | 4 | WALL_BOUNCE, EDGE_WALL_BOUNCE, CLASH_CONVERGE | **PASS** | `/?candidate=rep-rib-02-flume` |

---

## 3. Audit Breakdown of the 38 Existing Light-Mover Levels + Targeted Top-Ups

Audited all **38 existing Light-Mover levels** (`10` in `light_prototypes.json` + `28` in `swarm_candidates_light.json`) via `verify_levels.js` + upgraded `eval_fun_metric.js`:

- **Passed Hygiene Gate: 25 / 38**
  - Ch. 7 Pure Light Std (`6`): `light-01-glare`, `light-02-slit`, `light-07-aperture` (renamed **Louver** in Ch. 7 to avoid Ch. 4 *Aperture* collision), `light-l1-01-umbra`, `light-l1-02-gnomon`, `light-l1-03-sundial`
  - Ch. 7 Pure Light Sw (`1`): `light-03-suntrap` *(failed Ch. 7 slot bar: `topK=0.10`, `nm=1`, `ticks=2`)*
  - Ch. 7 Pure Light Sealed Box (`2`): `light-l2-01-prismbox`, `light-l2-04-orrery`
  - Ch. 8 Mixed Polarity Std (`5`): `light-04-penumbra`, `light-05-seam`, `light-10-eclipse`, `light-l3-01-twilight`, `light-l3-04-halfshade`, `light-l3-05-equinox` *(6 total)*
  - Ch. 8 Mixed Polarity Sym/Edge-Wall (`4`): `light-l6-01-antumbra`, `light-l6-03-splitbeam`, `light-l6-04-caustic`, `light-l6-05-collimator`
  - Ch. 8 Mixed Polarity Sw (`6`): `light-09-threshold`, `light-l4-01-sunbeam`, `light-l4-02-backlight`, `light-l4-03-counterlit`, `light-l4-04-rimlight`, `light-l4-05-crosscut`
- **Hard-Rejected Slop: 13 / 38**
  - **`isFrontLoadedMopUp === true` (6/6 existing 2B levels!):** `light-06-release`, `light-l5-01-afterglow`, `light-l5-02-flashback`, `light-l5-03-overexpose`, `light-l5-04-relight`, `light-l5-05-strobe` — all fired `STATUE_BOUNCE + SHARED_SHADOW_STATUE` in Blink 1 while Blink 2 had `0` causal payoff (`b2PayoffRatio = 0.00`).
  - **`hasDecoupledArrow === true` (5 levels):** `light-08-heliostat` (arrow `C`), `light-l1-04-solstice` (arrow `C`), `light-l2-02-lantern` (arrow `A`), `light-l3-02-duskline` (arrow `D2`), `light-l6-02-polarize` (arrow `D2`).
  - **`isVisuallyForced === true` (1 level):** `light-l3-03-terminator` (`visualFitTrapCount = 0`, `prior = 0.00`).
  - **`localLoopRate >= 0.15` (1 level):** `light-l2-03-alidade` (`localLoopRate = 0.17`).
- **Targeted Top-Ups Mined (`tools/mine_light_topups.js` → `src/levels/light_topups.json`, 11 verified levels):**
  - **CH7-SW-EW (3 mined):** `Sundrop` (Sw), `Daybreak` (Sw), `Helix` (Internal Edge-Wall) — filled Ch. 7 Slots 5–6 (`topK >= 0.65`, `locL = 0.00`).
  - **CH7-BOX (2 mined):** `Luxbox`, `Solarium` — brought Pure Light Sealed `4×4` Boxes from 2 to 4 clean options (`locL = 0.00`).
  - **CH8-2B (3 mined):** `Sundown`, `Duskfall`, `Moonrise` — replaced the 0/6 surviving Mixed Polarity Double Blinks with true B2-climax choreography (`isFrontLoadedMopUp = false`, `b1Entropy <= 0.36`, `1B:0`).
  - **CH8-CAP (3 mined):** `Corona`, `Aphelion`, `Photobox` — Mixed Polarity Sealed `4×4` Clockwork Box capstones (`locL = 0.00`, `SEAM_CLASH + SHARED_SHADOW_STATUE + PERIMETER_WALL_BOUNCE`).

---

## 4. Proposed Chapter 7 & Chapter 8 Slate (`src/levels/light_ch7_ch8_proposed.json`)

All **18 curated levels** (`8` in Ch. 7 + `10` in Ch. 8) pass `verify_levels.js` (`18/18 PASS, 0 WARN, 0 dead-dump overlap`) and `eval_fun_metric.js` (`18/18 PASS, 0 flags`) with strictly monochrome Light-Mover firewall compliance and zero title collisions.

### Proposed Chapter 7 — Pure Light (`8` levels) · Playtest: `/?pack=light-ch7`

| Slot | ID | Title | Role | Mode | Grid | Entities | \|S\| | NM | Prior/Act% | TopK | LocLoop | Ticks | Ablations | Events |
|---|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---|
| CH7-01 | `light-01-glare` | **Glare** | lesson | std/B1 | 3×4 | 2L/2T/2S/1W | 36 | 11 | 28% | 0.75 | 0.00 | 6 | `ovReq` | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH7-02 | `light-02-slit` | **Slit** | exercise | std/B1 | 4×4 | 2L/2T/2S/2W | 144 | 8 | 2% | 0.70 | 0.00 | 7 | `ovReq`, `CCW→CW:0` | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH7-03 | `light-l1-02-gnomon` | **Gnomon** | exercise | std/B1 | 4×4 | 3L/3T/3S/0W | 729 | 20 | 1% | 0.90 | 0.00 | 4 | `ovReq`, `CCW→CW:0` | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH7-04 | `light-07-aperture` | **Louver*** | exercise | std/B1 | 4×4 | 3L/3T/3S/1W | 972 | 26 | 0.5% | 0.50 | 0.00 | 7 | `ovReq`, `CCW→CW:0` | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH7-05 | `light-top-ch7-01-sundrop` | **Sundrop** | exercise | sw/B1 | 4×4 | 3L/3T/2S/0W | 1716 | 136 | `act=19%` | 0.65 | 0.00 | 4 | `CCW→CW:0` | STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH |
| CH7-06 | `light-top-ch7-03-helix` | **Helix** | exercise | std/B1 | 4×4 | 2L/2T/2S/0W/1E | 72 | 16 | 3% | 0.65 | 0.00 | 6 | `CCW→CW:0`, `1LB edge` | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH |
| CH7-07 | `light-l2-04-orrery` | **Orrery** | exam | sw/B1 | 4×4 | 3L/3T/2S/0W | 858 | 140 | `act=50%` | 0.95 | 0.00 | 8 | `CCW→CW:0`, `perim:2S` | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH |
| CH7-08 | `light-top-ch7-05-luxbox` | **Luxbox** | exam | std/B1 | 4×4 | 3L/3T/3S/0W | 1296 | 107 | 1% | 0.95 | 0.00 | 7 | `ovReq`, `perim:2S` | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED |

*\*`light-07-aperture` titled **Louver** to avoid colliding with Ch. 4 `ch4-03-filter-switch` (**Aperture**).*
**Ch. 7 Runner-Up Bench:** `light-l1-03-sundial` (**Sundial**, 4×4 carve, `nm=13, t=4`), `light-l1-01-umbra` (**Umbra**, 4×5 carve, `nm=167, topK=1.00`), `light-top-ch7-02-daybreak` (**Daybreak**, 4×4 Sw, `nm=35, topK=0.65`), `light-l2-01-prismbox` (**Prismbox**, 4×4 box, `perim:4S, locL=0.11`), `light-top-ch7-06-solarium` (**Solarium**, 4×4 box, `perim:3S, topK=0.95, locL=0.00`).

### Proposed Chapter 8 — Mixed Polarity (`10` levels) · Playtest: `/?pack=light-ch8`

| Slot | ID | Title | Role | Mode | Grid | Entities | \|S\| | NM | Prior/Act/H1 | TopK | LocLoop | Ticks | Ablations | Events |
|---|---|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---|
| CH8-01 | `light-04-penumbra` | **Penumbra** | lesson | std/B1 | 5×5 | 1D+1L/2T/2S | 200 | 38 | 8% | 0.95 | 0.00 | 5 | `ovReq` | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH8-02 | `light-l3-01-twilight` | **Twilight** | exercise | std/B1 | 4×4 | 1D+1L/2T/2S | 81 | 27 | 4% | 0.85 | 0.00 | 4 | `ovReq`, `CCW→CW:0` | CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH8-03 | `light-l3-05-equinox` | **Equinox** | exercise | std/B1 | 5×5 | 2D+1L/3T/2S | 240 | 19 | 5% | 0.60 | 0.00 | 5 | `ovReq`, `CCW→CW:0` | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED |
| CH8-04 | `light-l6-01-antumbra` | **Antumbra** | exercise | std/B1 | 4×4 | 1D+1L/2T/2S/2W | 108 | 10 | 1% (`LR`) | 0.45 | 0.00 | 5 | `sym:LR`, `CCW→CW:0` | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH |
| CH8-05 | `light-l4-04-rimlight` | **Rimlight** | exercise | sw/B1 | 4×4 | 1D+1L/2T/1S | 182 | 31 | `act=44%` | 0.60 | 0.00 | 4 | `CCW→CW:0`, dual-role | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH |
| CH8-06 | `light-l4-01-sunbeam` | **Sunbeam** | exercise | sw/B1 | 4×4 | 2D+1L/3T/1S | 1716 | 45 | `act=49%` | 0.40 | 0.00 | 5 | `CCW→CW:0`, dual-role | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH |
| CH8-07 | `light-top-ch8-02-sundown` | **Sundown** | exercise | std/B2 | 4×5 | 2D+1L/2T/1S | 81 | 6 | `H1=0.33` | `b2R=1.00` | 0.00 | 6 | `1B:0` | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED |
| CH8-08 | `light-top-ch8-01-duskfall` | **Duskfall** | exercise | std/B2 | 5×5 | 1D+1L/2T/1S | 256 | 6 | `H1=0.31` | `b2R=1.00` | 0.00 | 6 | `1B:0` | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED |
| CH8-09 | `light-top-ch8-03-moonrise` | **Moonrise** | exercise | std/B2 | 4×4 | 2D+1L/3T/2S | 2025 | 9 | `H1=0.36` | `b2R=0.50` | 0.00 | 6 | `1B:0`, `ovReq`, `CCW→CW:0` | STATUE_BOUNCE, CLASH_HEAD_ON, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED |
| CH8-10 | `light-top-ch8-05-corona` | **Corona** | exam | std/B1 | 4×4 | 1D+2L/3T/2S | 81 | 12 | 1% | 0.90 | 0.00 | 6 | `perim:3S` | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, SHARED_SHADOW_STATUE, SEAM_CLASH, LIGHT_CATCH |

**Ch. 8 Runner-Up Bench:** `light-l6-04-caustic` (**Caustic**, 3×5 edge-wall, `prior=15%, nm=15`), `light-l6-05-collimator` (**Collimator**, 2×6 edge-wall, `topK=0.80, nm=17`), `light-l3-04-halfshade` (**Halfshade**, 5×5, `nm=20, topK=0.80`), `light-09-threshold` (**Threshold**, 4×5 Sw, `nm=49, topK=0.60`), `light-l4-05-crosscut` (**Crosscut**, 5×5 Sw, `nm=100, act=38%`), `light-top-ch8-06-aphelion` (**Aphelion**, 4×4 sealed box, `2D+1L, ovReq, topK=0.80, t=8`), `light-top-ch8-07-photobox` (**Photobox**, 4×4 sealed box, `2D+2L, perim:3S, t=6`).

---

## 5. Verification & Browser QA Summary

- **`npm test`:** **31 / 31 PASS** (0 regressions).
- **Solver Verification (`tools/verify_levels.js`):**
  - `src/levels/campaign.json`: **51 / 51 PASS**
  - `src/levels/replacement_candidates.json`: **15 / 15 PASS** (0 WARN, 0 hygiene flags)
  - `src/levels/light_ch7_ch8_proposed.json`: **18 / 18 PASS** (0 WARN, 0 hygiene flags, `hasDeadDumpOverlap === false`)
- **Locked Files Check:** `git diff -- src/levels/campaign.json src/engine.js` → **0 lines changed**.
- **Browser Smoke QA (`390×844` & `1366×768`):**
  - Tested `/?pack=replacements`, `/?candidate=rep-ch5-2b-03-flywheel`, `/?pack=light-ch7`, `/?pack=light-ch8`, and `/?pack=light-ch8&level=light-top-ch8-02-sundown`.
  - **0** app JS console errors, **0** uncaught page errors, zero layout overflow/clipping on both viewports.
  - Verified immediate **0px drag pickup**, crisp **Dark vs. Light dart contrast** (`#24211E` solid vs. `#FFFFFF` fill + `#181715` outline), and full **`Blink` → `Rewind 1 Blink` → `Reset`** cycle on Double Blink levels in both packs.

---

## 6. Proposed Campaign Hygiene Checklist (For Next `campaign.json` Merge)

1. **Relocate `ch5-06-mainspring` (`Mainspring`) → Chapter 3:** Currently sits at Ch. 5 slot 2/8 despite being a 1-blink monochrome Switcheroo sealed `3×3` box (zero Double Blink mechanics). Move into Ch. 3's Switcheroo/sealed-box arc and fill the freed Ch. 5 slot with a B2-climax Double Blink from `R-CH5-2B` (`Pendulum`, `Detent`, or `Flywheel`).
2. **Fix `ch3-07-ratchet` (`Ratchet`) stale `expectedTrap` copy:** Currently reads `"Avoiding the initial convergence clash misaligns the red/black arrival into the bottom chamber"` despite `Ratchet` being strictly monochrome (no Red arrows/gels). Update copy to reference monochrome/CCW darts instead of `"red/black"`.
3. **Normalize 6 mid-chapter `role: "exam"` tags:** Keep `role: "exam"` strictly on chapter finales and normalize mid-chapter exams to `role: "exercise"` (or `"surprise"` where applicable):
   - Ch. 3: `ch3-06-bilateral` (slot 5/10), `ch3-04-chiral` (slot 6/10)
   - Ch. 4: `ch4-02-dichroic` (slot 4/8)
   - Ch. 5: `ch5-06-mainspring` (slot 2/8 — also relocating to Ch. 3)
   - Ch. 6: `ch6-05-escapement` (slot 5/11), `ch6-11-darkbox` (slot 10/11)
4. **Ch. 1 slot order when merging replacements:** Insert chosen `R-CH1-KEY` (`Peephole` / `Borehole` / `Eyepiece`) mid-Ch. 1 before Ch. 3 `Bilateral`, shift `ch1-04-canal` mid-chapter, and promote chosen `R-CH1-EX` (`Drafting` / `Inkwell` / `Plumbline`) as the Ch. 1 finale exam.
