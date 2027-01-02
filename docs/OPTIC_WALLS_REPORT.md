# BLINK— Optic Filter Walls Preview Pack Report

**Preview Pack:** https://blink-game.cloud.run/?pack=optic-walls  
**Candidates:** 14 verified levels (`src/levels/optic_wall_candidates.json`), deterministically mined via `tools/mine_optic_walls.js` with mandatory post-mining minimal-board shrink pass and strict colored-wall dual-ablation.

---

## Candidate Roster (14 / 14 PASS · 0 WARN · 100% Dual-Ablation · 0 Hygiene Flags)

*Entity key:* `A` = arrows, `G` = colored gels, `O` = opaque scrap, `CW` = colored thin wall, `EW` = internal solid edge wall, `Box` = solid sealed perimeter (`isPerimeterSealed`), `W` = cell walls.  
*Dual-Ablation:* `R`/`B` = wall color, `rm:0` = removing wall yields 0 wins, `sol:0` = solidifying wall to black yields 0 wins.

| Bucket | ID | Title | Mode | Grid (Shrink Note) | Entities | \|S\| | NM | Prior/Act% | TopK | Ticks | Events | Dual-Ablation | Link |
| :--- | :--- | :--- | :--- | :--- | :--- | ---: | ---: | :--- | ---: | ---: | :--- | :--- | :--- |
| OW-INTRO | `ow-intro-01-baffle` | Baffle | Std 1B | 4×4 (crop row 0 → \|S\|=12<24) | 2A 2G 1CW 1W | 48 | 7 | pr 45% | 100% | 4 | STATUE, EARLY_ST, SH_STATUE, OP_WAKE, C_BOUNCE, C_PASS, OVLP_REQ | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-intro-01-baffle) |
| OW-INTRO | `ow-intro-02-filter` | Filter | Std 1B | 4×4 (crop col 0 drops nm 7→5) | 2A 2G 1CW 1W | 48 | 7 | pr 34% | 75% | 4 | STATUE, EARLY_ST, SH_STATUE, C_BOUNCE, C_PASS, OVLP_REQ | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-intro-02-filter) |
| OW-INTRO | `ow-intro-03-sieve` | Sieve | Std 1B | 4×4 (crop col 0 → \|S\|=16<24) | 2A 1G+1O 1CW 1W | 36 | 8 | pr 35% | 50% | 5 | STATUE, EARLY_ST, SH_STATUE, C_BOUNCE, C_PASS, OVLP_REQ | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-intro-03-sieve) |
| OW-SPLIT | `ow-split-01-prism` | Prism | Std 1B | 4×4 tight | 3A 2G 1CW 2W | 36 | 7 | pr 40% | 65% | 6 | HEAD_ON, PARALLEL, CONVERGE, OP_WAKE, C_BOUNCE, C_PASS, OVLP_REQ | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-split-01-prism) |
| OW-SPLIT | `ow-split-02-weir` | Weir | Std 1B | 4×5 (crop row 0 → \|S\|=16<24) | 2A 2G 1CW 1W | 64 | 7 | pr 55% | 100% | 4 | STATUE, EARLY_ST, SH_STATUE, OP_WAKE, C_BOUNCE, C_PASS, OVLP_REQ | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-split-02-weir) |
| OW-SPLIT | `ow-split-03-louvre` | Louvre | Std 1B | cropped 4×5→4×4 (crop row 0 → \|S\|=12<24) | 2A 2G 1CW 1EW 1W | 36 | 6 | pr 42% | 80% | 6 | STATUE, EARLY_ST, SH_STATUE, OP_WAKE, GEL_BRAKE, C_BOUNCE, C_PASS, OVLP_REQ | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-split-03-louvre) |
| OW-SPLIT | `ow-split-04-dichro` | Dichro | Std 1B | 4×4 (crop row 3 drops nm 8→5) | 2A 2G 1CW 1W | 72 | 8 | pr 15% | 75% | 7 | STATUE, EARLY_ST, SH_STATUE, OP_WAKE, C_BOUNCE, C_PASS, OVLP_REQ | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-split-04-dichro) |
| OW-CHAMBER | `ow-chamber-01-vault` | Vault | Std 1B | 4×4 (crop row 0+col 0 drops nm 31→5) | 2A 2G 1CW Box | 108 | 31 | pr 38% | 100% | 6 | PERIM, STATUE, EARLY_ST, SH_STATUE, C_BOUNCE, C_PASS | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-chamber-01-vault) |
| OW-CHAMBER | `ow-chamber-02-cavity` | Cavity | Std 1B | 4×4 (crop row 0+col 3 → \|S\|=16<24) | 2A 2G 1CW Box | 81 | 22 | pr 31% | 100% | 7 | PERIM, STATUE, EARLY_ST, SH_STATUE, C_BOUNCE, C_PASS | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-chamber-02-cavity) |
| OW-CHAMBER | `ow-chamber-03-bellows` | Bellows | Sw 1B | 3×3 tight | 2A 2G 1CW Box | 42 | 25 | act 42% | 95% | 8 | PERIM, STATUE, EARLY_ST, OP_WAKE, GEL_BRAKE, C_BOUNCE, C_PASS | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-chamber-03-bellows) |
| OW-CHAMBER | `ow-chamber-04-casement` | Casement | Sw 1B | 3×3 tight | 2A 2G 1CW Box | 42 | 16 | act 40% | 95% | 8 | PERIM, STATUE, EARLY_ST, SH_STATUE, C_BOUNCE, C_PASS | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-chamber-04-casement) |
| OW-SW | `ow-sw-01-loom` | Loom | Sw 1B | cropped 4×4→4×3 | 3A 2G 1CW | 504 | 78 | act 46% | 95% | 4 | STATUE, EARLY_ST, OP_WAKE, C_BOUNCE, C_PASS | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-sw-01-loom) |
| OW-SW | `ow-sw-02-lattice` | Lattice | Sw 1B | cropped 4×4→4×3 | 3A 2G 1CW | 504 | 43 | act 45% | 90% | 4 | STATUE, EARLY_ST, SH_STATUE, OP_WAKE, GEL_BRAKE, C_BOUNCE, C_PASS | B rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-sw-02-lattice) |
| OW-SW | `ow-sw-03-pane` | Pane | Sw 1B | cropped 4×4→3×4 | 2A 2G 1CW | 90 | 34 | act 44% | 95% | 4 | STATUE, EARLY_ST, OP_WAKE, C_BOUNCE, C_PASS | R rm:0/sol:0 | [Play](https://blink-game.cloud.run/?candidate=ow-sw-03-pane) |

---

## Verification & Browser QA Summary

### 1. Automated Tests & Solver Audits
- **`npm test`:** **37 / 37 PASS** (`test/colored_edge_walls.test.js` verifies colored pass/bounce, same-tick vacate-follow, head-on chain-block without phantom `CLASH_HEAD_ON` or `COLOR_WALL_PASS`, colored outer perimeter exit vs. solid-black `isPerimeterSealed`, dual-ablation detection, schema/duplicate validation, and Light-Mover firewall).
- **Locked Campaign (`src/levels/campaign.json`):** **80 / 80 PASS**, `0 WARN`, `0 FAIL`, and `git diff main -- src/levels/campaign.json` is empty.
- **Preview Pack (`src/levels/optic_wall_candidates.json`):**
  - `node tools/verify_levels.js --file src/levels/optic_wall_candidates.json`: **14 / 14 PASS**, `0 WARN`, `0 FAIL` (`raw = 1`, `eff = 1`, 100% strict `rm:0 / sol:0` dual-ablation on every colored edge wall, 100% optics ablation `opaqueWins === 0`, zero title collisions with `campaign.json`, all titles `<= 12` chars).
  - `node tools/eval_fun_metric.js --file src/levels/optic_wall_candidates.json`: **14 / 14 PASS**, `0` hygiene flags, `localLoopRate = 0.00` across all 14 levels, `isVisuallyForced = false`, `hasDecoupledArrow = false`.
  - Board compactness: `2×` `3×3`, `3×` `3×4`/`4×3`, `8×` `4×4`, `1×` `4×5` (all `<= 20` cells; zero `5×5`, zero `blinks > 1`, zero `allowUnusedScraps`, zero `polarity: "light"`).

### 2. Browser Visual & Interaction QA (`390×844` Mobile & `1366×768` Desktop)
- **Console / Page Errors:** **0** JS/page errors across `/?pack=optic-walls`, `/?candidate=...`, `/?editor=1`, and `/`.
- **Colored Thin-Wall Contrast (`#svgEdgeWalls` static layer):** Verified 3-layer stack (`#FCF8F0` casing `11.8`, heavy `#D13B2E` / `#1D63A8` barrier stroke `7.2`, `#FCF8F0` segmented optical center slot `2.2`, `dasharray="5 4"`) over bare paper, Red gel alone, Blue gel alone, and dark plum Red+Blue overlap (`Baffle`, `Vault`, `Prism`). Distinct from solid charcoal edge walls and scrap borders on all four backgrounds.
- **Mobile Controls (`390×844`):** `0.00 px` drag pickup offset on both tray and board pickups, zero subtitles, clean `Blink` / `Restart` / post-Blink `Rewind` flow, 14/14 pack loaded.
- **Rules (`?`) Sheet:** Shows compact **Optic Filter Walls** entry on `/?pack=optic-walls` and omits it on `/` (main 80-level campaign remains spoiler-free).
- **Level Editor (`?editor=1` at `1366×768`):** Verified `Edge Wall` 4-click cycle (`none → black → red → blue → none`), omitting the 4th tuple element for `"black"` (`[r, c, orient]`) and preserving `"red"` / `"blue"` 4-tuples in JSON export.
