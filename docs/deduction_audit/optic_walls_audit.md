# BLINK— 4-Pass Deduction Audit of `src/levels/optic_wall_candidates.json`

Audited all **11 levels** in `src/levels/optic_wall_candidates.json` under the **Human-Eye 4-Pass Deduction Standard** + Gold-Formula Craft Filter (`|S| >= 40` on 1B / `>= 80` on 2B, `<= 1` solid block wall, `<= 2` colored thin walls, zero `3×3` wall-maze clutter, zero silent chain-blocks, zero greedy Blink-1 autopilot).

## Summary Table

| # | ID | Title | Mode/Blinks | Grid | Arrows | \|S\| (allAw) | Ticks | Walls / EdgeWalls | Silent CB | Audit Verdict | Honest Human-Eye Diagnosis |
|---:|---|---|---|---|---:|---:|---:|---|---:|---|---|
| 1 | `ow2-intro-01-sieve` | Sieve | Std / 1B | 3×4 | 3 | 24 | 5 | 1 solid / 1 colored | 0 | **`SHALLOW` (Lesson OK)** | Clean intro lesson teaching Blue wall passing Blue & bouncing Red, but `|S|=24` and `colorMatchedGrids=3` make it too small for an exercise. |
| 2 | `ow2-clash-01-prism` | Prism | Std / 1B | 4×4 | 3 | 36 | 8 | 3 solid / 5 edge (2 col) | 0 | **`TRIAL_AND_ERROR`** | Suffocated `|S|=36` shoebox with 8 walls/edges and an 8-tick multi-bounce pinball chain lacking a clean still-board entry point. |
| 3 | `ow2-clash-02-sluice` | Sluice | Std / 1B | 4×4 | 4 | 36 | 8 | 1 solid / 5 edge (2 col) | 0 | **`TRIAL_AND_ERROR`** | 4-arrow clutter crammed into a `|S|=36` shoebox with an 8-tick dual-filter bounce choreography. |
| 4 | `ow2-sw-01-loom` | Loom | Sw / 1B | 3×3 | 3 | 60 (24) | 8 | 0 solid / 11 edge (2 col) | 0 | **`TRIAL_AND_ERROR`** | Cramped 3×3 11-edgeWall maze; 8-tick perimeter loop reads as poke-until-it-clicks trial-and-error. |
| 5 | `ow2-sw-02-lattice` | Lattice | Sw / 1B | 3×3 | 3 | 120 (10) | 6 | 0 solid / 12 edge (2 col) | 0 | **`TRIAL_AND_ERROR`** | Only `10` all-awake placements in a 12-edgeWall 3×3 maze—Goodhart-suffocated search space. |
| 6 | `ow2-sw-03-pane` | Pane | Sw / 1B | 3×3 | 3 | 120 (24) | 5 | 0 solid / 13 edge (1 col) | 0 | **`TRIAL_AND_ERROR`** | Sealed 3×3 shoebox (6 legal cells); Tick 1–2 multi-clash inside 3×3 leaves no readable human entry anchor. |
| 7 | `ow2-box-01-vault` | Vault | Sw / 1B | 3×3 | 3 | 120 (10) | 5 | 0 solid / 14 edge (2 col) | **1** | **`TRIAL_AND_ERROR`** | Only `10` all-awake placements in a 14-edgeWall 3×3 box AND relies on a silent chain-block (`sil=1`). |
| 8 | `ow2-box-02-cavity` | Cavity | Sw / 1B | 3×3 | 3 | 120 (12) | 5 | 0 solid / 14 edge (2 col) | **1** | **`TRIAL_AND_ERROR`** | Only `12` all-awake placements in a 14-edgeWall 3×3 box AND relies on a silent chain-block (`sil=1`). |
| 9 | `ow2-2b-01-reticle` | Reticle | Std / 2B | 4×3 | 3 | 144 | 5 | 0 solid / 1 colored | 0 | **`ZERO_THOUGHT`** | Greedy Blink-1 target grab (`A→[0,2], B→[1,2]`) wins directly; Blink 2 trivially bounces `C` off `B` into `[2,0]`. |
| 10 | `ow2-2b-02-vernier` | Vernier | Std / 2B | 3×4 | 3 | 144 | 5 | 0 solid / 1 colored | 0 | **`SHALLOW`** | Greedy Blink-1 target grab (`B→[0,0]` while advancing `A`) wins directly; Blink 2 finishes `A` and `C` on sight. |
| 11 | `ow2-2b-03-diaphragm` | Diaphragm | Std / 2B | 3×4 | 3 | 324 | 6 | 0 solid / 1 colored | 0 | **`SHALLOW`** | Strongest of the 11 (clean `C`-statue → Blue pass through Blue wall), but Blink 1 is still a greedy target grab (`C→[2,2]`). |

## Key Takeaway
**0 / 11** existing `optic_wall_candidates.json` levels pass the full open-grid `EARNED` standard (1 clean lesson, 3 greedy-B1 `SHALLOW`/`ZERO_THOUGHT`, 7 suffocated `3×3` / `|S|=36` `TRIAL_AND_ERROR` mazes, including 2 with silent chain-blocks). Fresh open-grid `4×4`/`4×5` Optics-Wall Switcheroo & Double Blink `EARNED` puzzles (`<= 1` solid wall, `<= 2` colored thin walls, `|S| >= 60`, `greedyB1TargetGrabWins === 0`, `efs=false`, `sil=0`) are mined in **Wave 4B** and added to `src/levels/rework_candidates.json` under **Chapter 9 (`Optic Walls`)**.
