# BLINK— Overnight Curated Rework Pool (`?pack=rework`)

- **Live Preview URL:** https://blink-game.cloud.run/?pack=rework
- **Total Audited `EARNED` Puzzles:** **12** *(Wave 1 complete; Waves 2–4 in progress)*
- **Latest Deployed Commit:** _pending Wave 1 checkpoint commit_
- **Locked Invariants Verified:** `git diff main -- src/levels/campaign.json src/engine.js` is empty; `0 WARN`; `1/1` raw/effective solutions; zero silent chain-blocks; all walls/edgeWalls load-bearing.

---

## Wave 1 — Ch. 7 Pure Light Overhaul (12 `EARNED`)

| Wave | Replaces | ID | Title | Ch | Mode/Blinks | Grid | Arrows | Ticks | \|S\| | Anti-Autopilot Check | Broken First Instinct | Visible Still-Board Anchor |
|---|---|---|---|---:|---|---|---:|---:|---:|---|---|---|
| W1-1A | `light-top-ch7-03-helix` | `rw-ch7-01-sunburst` | Sunburst | 7 | Std / 1B | 4×4 | 3 | 8 | 648 | `midC=1, dOpenW=0, dStartF=26` | Covering only the two targets leaves `C` shooting straight off the top of col 3 after the bottom clash. | Top-right cell must be shadowed to catch runaway `C` without blocking rows 1–3, forcing `H3` across row 0 and overlap with `L3_TL`. |
| W1-1A | `light-l1-02-gnomon` | `rw-ch7-02-skyhook` | Skyhook | 7 | Std / 1B | 4×4 | 3 | 8 | 324 | `midC=1, dOpen=5 (0W), dStartF=14` | Covering only the two targets lets both `C` and `B` fly off the top of col 1 on a wall-free board. | Turning `B` right onto row 1 needs a ceiling bumper at `[0,1]`, so `C` must be caught mid-flight there while col 1 below stays lit. |
| W1-1A | `light-07-aperture` | `rw-ch7-03-sunpin` | Sunpin | 7 | Std / 1B | 4×4 | 3 | 5 | 360 | `pin=[C], dOpen=5 (0W), dStartF=19` | Leaving all three light arrows lit drops bottom-edge arrow `C` off-board on Tick 1 and lets `B` escape right. | `C` faces off the bottom edge and must be pinned in shadow on Tick 0 to turn `B` upward into `A` parked on target `[1,1]`. |
| W1-1A | `light-l1-01-umbra` | `rw-ch7-04-shadowcut` | Shadowcut | 7 | Std / 1B | 4×4 | 3 | 4 | 540 | `midC=1, dOpenW=0, dStartF=6` | Covering only the two targets lets `B` climb past row 2 while `A` walks off the right edge. | Turning `A` down into `[3,1]` needs a statue at `[2,2]`, so overlapping 2×2 scraps must catch `B` there while leaving `[3,2]` lit. |
| W1-1B | `light-top-ch7-03-helix` | `rw-ch7-05-sunlatch` | Sunlatch | 7 | Std / 2B | 4×5 | 2 | 6 | 225 | `1B:0, sB1=6, gB1W=0, efs=0` | Dropping the 1×2 bar onto the targets in Blink 1 sends `A` and `B` down col 0 one tick out of phase. | Both arrows must clash side-by-side at `[1,0]/[2,0]` to turn right into the targets—so Blink 1 catches them there and Blink 2 slides right. |
| W1-1B | `light-07-aperture` | `rw-ch7-06-dawnbreak` | Dawnbreak | 7 | Std / 2B | 4×4 | 3 | 8 | 2025 | `1B:0, sB1=33, pin=[C], gB1W=0` | Letting `A` and `C` launch across the row-3 gap in Blink 1 causes a convergence up col 1 instead of target col 2. | `A` must clash head-on at `[3,2]` against `C` to rise up col 2—so Blink 1 pins `C` and advances `A` one step before Blink 2 lifts both scraps. |
| W1-1B | `light-l1-01-umbra` | `rw-ch7-07-solphase` | Solphase | 7 | Std / 2B | 4×4 | 2 | 8 | 1296 | `1B:0, sB1=24, gB1W=0, efs=0` | Placing the two vertical bars on target cols 1 and 3 in Blink 1 puts `A` and `B` out of phase in col 0. | Both arrows must converge simultaneously on `[1,0]` to split right onto rows 0 and 2—so Blink 1 parks them equidistant before Blink 2 releases. |
| W1-1C | `light-top-ch7-05-luxbox` | `rw-ch7-08-photobox` | Photobox | 7 | Std / 1B | 4×4 | 3 | 6 | 108 | `pin=[C], dOpenW=0, efs=0, locL=0` | Leaving all three col-2 arrows lit lets `C` step aside on Tick 1 so `A` and `B` collide down the center. | Both `A` (rising) and `B` (falling) need a bumper at `[1,2]`, so `L3_TR` must pin `C` there as a double-sided statue while catching `A`. |
| W1-1C | `light-top-ch7-05-luxbox` | `rw-ch7-09-sunvault` | Sunvault | 7 | Std / 1B | 4×4 | 3 | 6 | 288 | `pin=[C], dStartF=22, efs=0` | Leaving all three top-row arrows lit lets `C` step down, emptying `[0,0]` and delaying `A` by one tick. | `A` must turn twice in place on Ticks 1–2 to converge with `B` on Tick 3—requiring `V3` to pin `C` at `[0,0]` on Tick 0. |
| W1-1C | `light-top-ch7-05-luxbox` | `rw-ch7-10-clockbox` | Clockbox | 7 | Sw / 1B | 4×4 | 3 | 7 | 858 | `allAw=990, efs=0, locL=0` | Placing `A2` straight left of `[2,1]` leaves no downward mover to enter the right-walled pocket at `[2,2]`. | `[2,2]` can only be entered straight down from `[1,2]`, forcing `A2@[1,0]` and `A3@[1,2]` to converge on `[1,1]` before `A2` orbits to meet `A1`. |
| W1-1D | `light-top-ch7-01-sundrop` | `rw-ch7-11-heliogram` | Heliogram | 7 | Sw / 1B | 4×5 | 3 | 5 | 3360 | `allAw=1716, efs=0, locL=0` | Dropping downward/leftward arrows directly at the lower targets leaves no arrow able to rise into top target `[0,2]`. | The lone wall turns `A1` up col 3 (missing col 2), so `A2` must turn `D→R→U` via two clashes while `A1` rises and cuts left into `[2,1]`. |
| W1-1D | `light-top-ch7-01-sundrop` | `rw-ch7-12-rayprism` | Rayprism | 7 | Sw / 1B | 4×5 | 3 | 4 | 1680 | `allAw=1716, efs=0, locL=0` | Dropping downward arrows above `[1,1]` and `[2,2]` leaves top-row target `[0,3]` unreachable from the left. | No wall sits on row 0, so `A3` must turn `D→R` via a Tick-1 convergence on `[1,1]` with `A1`, triggering a second convergence with `A2` into wall `[3,1]`. |

---

## Audit Rejection Stats

| Wave | Shortlisted (Hard-Gate Pass) | Audited in Pass 1–3 | Accepted (`EARNED`) | Rejected (`ZERO_THOUGHT` / `SHALLOW` / `TRIAL_AND_ERROR`) | Main Rejection Reasons |
|---|---:|---:|---:|---:|---|
| Wave 1 (Ch. 7) | 22 + 9 bench | 20 | **12** | **8** | Bench Pure Light Std had `midC=0` open-lane autopilot (4); `Carve1` & `BoxSC1` had `dStartF=0` visual-fit snap (2); `LightSw1` & `LightSw3` had decoupled 1-step drops (2). |
