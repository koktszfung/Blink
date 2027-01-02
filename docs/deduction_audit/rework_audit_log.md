# BLINK— Overnight Rework Pool Deduction Audit Log

Every shortlisted candidate from Waves 1–4 is audited under the **Human-Eye 4-Pass Deduction Standard**:
- **Pass 1 (Still-Board Chain):** First Instinct (and why it visibly breaks) → Visible Still-Board Anchor ("Must Be True", zero solver crutches) → Knock-On Deductions → Dial-In.
- **Pass 2 (Hostile Solver Check):** Verify every human claim, target reachability, and anti-autopilot/anti-snap/anti-auto-catch metric in Node against `src/engine.js` & `src/solver_core.js`.
- **Pass 3 (Honest Verdict):** `EARNED` | `SHALLOW` | `ZERO_THOUGHT` | `TRIAL_AND_ERROR`. Only `EARNED` puzzles with crisp real-time readability are accepted into `src/levels/rework_candidates.json`.

---

## Wave 1 — Ch. 7 Pure Light Overhaul (12 `EARNED` Accepted · 8 Audited & Rejected)

### Accepted (`EARNED` — 12 / 12)

1. **`rw-ch7-01-sunburst` ("Sunburst", replaces `light-top-ch7-03-helix`, 1A Cramped Overlap 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to cover targets `[1,0]` and `[3,1]` while keeping all lanes open (`B` and `C` clash head-on at `[3,2]/[3,3]` and both rise up cols 2–3, `A` glides left to `[1,0]`). Visibly breaks because column 3 has no top wall, so `C` flies straight off the top of `[0,3]`. Visible anchor: `[0,3]` must be shadowed to catch runaway `C` without blocking rows 1–3, forcing `H3` across the top row (`[0,1]`) over wall `[0,2]`. Knock-on: `L3_TL@[0,0]` must overlap `H3` at `[0,1]` to cover `[1,0]` without blocking `B`'s drop through `[1,1]/[2,1]`, and `L3@[2,0]` covers `[3,1]`.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=648, t=8, midC=1, covTargetsDodgeOpenWins=0, dStartF=26, OVERLAP_REQUIRED, 0 WARN, sil=0`. `A` freezes visibly on target `[1,0]` on Tick 3 before `B` bounces off it on Tick 6.
   - **Pass 3 Verdict:** **`EARNED`**.

2. **`rw-ch7-02-skyhook` ("Skyhook", replaces `light-l1-02-gnomon`, 1A Cramped Overlap 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to cover `[3,0]` and `[1,3]` while keeping col 1 open (`A` freezes on `[3,0]`, `B` bounces up col 1 behind `C`). Visibly breaks because the board has zero walls—both `C` and `B` fly straight off the top of column 1 without ever turning right onto row 1. Visible anchor: to turn `CW` arrow `B` right onto row 1 from `[1,1]`, a statue must sit directly above at `[0,1]`—meaning `C` must be caught mid-flight in shadow at `[0,1]` while `[1,1],[2,1]` stay lit. Knock-on: `L3_TL@[0,0]` catches `[0,1]` cleanly, `V3@[1,0]` overlaps it at `[1,0]` to cover `[3,0]`, and `V3@[0,3]` covers `[1,3]` while dodging `B@[3,3]`.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=324, t=8, midC=1, covTargetsDodgeOpenGrids=5 (0 wins!), dStartF=14, OVERLAP_REQUIRED, 0 WARN, sil=0`.
   - **Pass 3 Verdict:** **`EARNED`**.

3. **`rw-ch7-03-sunpin` ("Sunpin", replaces `light-07-aperture`, 1A Cramped Overlap 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to leave all three light arrows lit and cover `[1,1]` and `[2,0]`. Visibly breaks on Tick 1: `C` sits on the bottom edge facing downward with no floor, so leaving `C` lit drops it off-board immediately and lets `B` walk off the right edge. Visible anchor: `C` must be pinned in shadow at `[3,2]` on Tick 0, turning `B (R CCW)` upward into col 1 so `B` bounces left off `A` parked on target `[1,1]` into `[2,0]`. Knock-on: `L3_BR@[2,2]` pins `C`, while `L3_BR@[0,0]` and `V3@[0,0]` overlap at `[1,0]` to wrap around lit `[2,1]` and cover both targets.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=360, t=5, pin=[C], covTargetsDodgeOpenGrids=5 (0 wins!), dStartF=19, OVERLAP_REQUIRED, 0 WARN, sil=0`.
   - **Pass 3 Verdict:** **`EARNED`**.

4. **`rw-ch7-04-shadowcut` ("Shadowcut", replaces `light-l1-01-umbra`, 1A Cramped Overlap 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to cover targets `[0,2]` and `[3,1]` leaving the center lit (`C` and `A` converge on `[1,0]` and run right; `B` bounces off thin wall `[3,2,"V"]` and climbs col 2). Visibly breaks because `B` climbs past `[2,2]` on Tick 3 just as `A` reaches `[2,1]`, leaving row 2 empty so `A` walks off the right edge. Visible anchor: `A (R CW)` must hit a statue at `[2,2]` to turn down into `[3,1]`, so shadow must catch `B` mid-flight at `[2,2]` while keeping `[3,2]` lit. Knock-on: the two 2×2 squares must stack and overlap at `[0,2]` and `[1,2]` to cover both `[0,2]` and `[2,2]` without touching `[3,2]`, leaving `H2@[3,0]` for `[3,1]`.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=540, t=4, midC=1, covTargetsDodgeOpenWins=0, dStartF=6, OVERLAP_REQUIRED, 0 WARN, sil=0`.
   - **Pass 3 Verdict:** **`EARNED`**.

5. **`rw-ch7-05-sunlatch` ("Sunlatch", replaces `light-top-ch7-03-helix`, 1B Pure Light 2B 4×5 Sealed):**
   - **Pass 1 (Still-Board Chain):** First instinct is to drop the vertical 1×2 bar onto targets `[1,1],[2,1]` in Blink 1 and let both arrows perimeter-bounce into them. Visibly breaks because `B` must bounce off the top wall first, putting `B` one tick behind `A` down column 0—they converge across `[1,0]` instead of clashing side-by-side and deflect into the wrong rows. Visible anchor: to fire both arrows straight right into `[1,1]` and `[2,1]`, they must clash head-on while adjacent at `[1,0]` and `[2,0]`. Knock-on: Blink 1 places `V2` on `[1,0],[2,0]` to catch and synchronize both arrows face-to-face; Blink 2 slides `V2` one column right onto the targets.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=225, t=4+2=6, 1B:0, sB1=6, greedyTargetB1Wins=0, efs=false, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

6. **`rw-ch7-06-dawnbreak` ("Dawnbreak", replaces `light-07-aperture`, 1B Pure Light 2B 4×4 Sealed):**
   - **Pass 1 (Still-Board Chain):** First instinct is to cover row-1 targets on Blink 1 and let `A` and `C` clash along row 3. Visibly breaks because `A@[3,1]` and `C@[3,3]` have an empty gap at `[3,2]`, so they converge instead of clashing head-on—turning `A` up column 1 instead of target column 2. Visible anchor: `A (R CCW)` needs a head-on clash directly at `[3,2]` against `C@[3,3]` to rise straight up column 2 into `[1,2]`. Knock-on: Blink 1 pins `C` in shadow at `[3,3]` while catching `A` one step forward at `[3,2]` (and staging `B` at `[2,1]`); Blink 2 lifts both scraps onto row 1 for a simultaneous triple rise up cols 0, 2, 3.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=2025, t=2+6=8, 1B:0, sB1=33, pinB1=[C], greedyTargetB1Wins=0, efs=false, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

7. **`rw-ch7-07-solphase` ("Solphase", replaces `light-l1-01-umbra`, 1B Pure Light 2B 4×4 Sealed):**
   - **Pass 1 (Still-Board Chain):** First instinct is to drop the two vertical 1×3 bars directly onto target columns 1 and 3 in Blink 1. Visibly breaks because `A` (`@[0,2]`) takes 4 ticks to turn downward at `[0,0]` while `B` (`@[3,1]`) takes 3 ticks to climb to `[2,0]`—they meet in column 0 one tick out of phase and miss `[0,3]` and `[2,1]`. Visible anchor: to send `A` right along row 0 and `B` right along row 2, both must converge simultaneously on `[1,0]` from `[0,0]` and `[2,0]`. Knock-on: Blink 1 catches `A` at `[0,1]` (after its top bounce) and `B` at `[3,0]` so both start Blink 2 exactly 2 ticks from `[1,0]`; Blink 2 moves the bars onto columns 1 and 3.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=1296, t=2+6=8, 1B:0, sB1=24, greedyTargetB1Wins=0, efs=false, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

8. **`rw-ch7-08-photobox` ("Photobox", replaces `light-top-ch7-05-luxbox`, 1C Sealed Box 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to leave all three stacked arrows in column 2 lit and cover targets `[0,1]` and `[2,3]`. Visibly breaks because middle arrow `C` immediately steps left out of `[1,2]` on Tick 1, leaving column 2 open so `B` and `A` collide down the middle instead of turning right. Visible anchor: `A (U CW)` rising up column 2 needs a bumper at `[1,2]` to turn right into `[2,3]`, and `B (D CCW)` directly above `[1,2]` needs that exact same bumper to bounce right around the top-right corner into `[0,1]`. Knock-on: `L3_TR@[1,2]` simultaneously pins `C` as a double-sided bumper AND catches `A` at `[2,3]`, while `H2@[0,0]` catches `B` at `[0,1]`.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=108, t=6, pin=[C], covTargetsDodgeOpenWins=0, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

9. **`rw-ch7-09-sunvault` ("Sunvault", replaces `light-top-ch7-05-luxbox`, 1C Sealed Box 4×4 Std 1B):**
   - **Pass 1 (Still-Board Chain):** First instinct is to leave all three top-row arrows lit and cover `[1,1]` and `[3,3]` (22 failing grids). Visibly breaks because `C` steps down out of `[0,0]` on Tick 1, letting `A` slide into `[0,0]` instead of turning on Tick 1—putting `A` one tick late to meet `B` on row 0. Visible anchor: `B` bounces twice in the top-right corner to face left on Tick 3, so `A` (`@[0,1]`) must face right by Tick 3 to converge on `[0,2]` and drop both arrows onto cols 1 and 3—requiring `[0,0]` to be blocked on Tick 1 by pinning `C` in shadow. Knock-on: `V3@[0,0]` pins `C`, overlapping `H3@[1,0]` to cover `[1,1]`, while `H3@[3,1]` covers `[3,3]`.
   - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=288, t=6, pin=[C], dStartF=22, covTargetsDodgeOpenWins=0, OVERLAP_REQUIRED, efs=false, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

10. **`rw-ch7-10-clockbox` ("Clockbox", replaces `light-top-ch7-05-luxbox`, 1C Sealed Box 4×4 Sw 1B):**
    - **Pass 1 (Still-Board Chain):** First instinct is to drop `A2 (R CW)` straight left of `[2,1]` and bounce the two `L CCW` arrows around the perimeter. Visibly breaks because `[2,2]` has shadow left and below and a thin wall on its right, so it can ONLY be entered straight downward from `[1,2]`, yet no tray arrow starts facing downward. Visible anchor: turning an `L CCW` arrow downward at `[1,2]` without it freezing in shadow `[1,1]` requires a Tick-1 convergence on `[1,1]` between `A2@[1,0]` and `A3@[1,2]`. Knock-on: `A2` then orbits the bottom-left corner to face upward at `[3,0]` on Tick 6, locking `A1 (L CCW)` at `[0,2]` so it descends column 0 to meet `A2` in a Tick-6 parallel clash into `[2,1]` and `[3,1]`.
    - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=858, allAw=990, t=7, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

11. **`rw-ch7-11-heliogram` ("Heliogram", replaces `light-top-ch7-01-sundrop`, 1D Pure Light Sw 1B 4×5):**
    - **Pass 1 (Still-Board Chain):** First instinct is to place `A2 (D CCW)` above `[3,2]` and `A3 (L CCW)` right of `[2,1]`, then bounce `A1 (R CCW)` off the bottom-right wall `#@[3,4]`. Visibly breaks because `#@[3,4]` turns `A1` upward in column 3 (freezing in shadow `[0,3]`, missing `[0,2]`), and no arrow starts facing upward. Visible anchor: `[0,2]` must be entered upward from `[1,2]`, which requires turning a `CCW` arrow from `R -> U` in column 2 via a clash—achieved by turning `A2 (D CCW)` rightward on Tick 1 (`A2@[1,1]` converging with `A3@[2,2]` on `[2,1]`, which also sends `A3` down into `[3,2]`) and then converging `A2` with wall-bounced `A1` (from `[3,3]`) on `[1,3]` to send `A2` up into `[0,2]` and `A1` left into `[2,1]`.
    - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=3360, allAw=1716, t=5, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

12. **`rw-ch7-12-rayprism` ("Rayprism", replaces `light-top-ch7-01-sundrop`, 1D Pure Light Sw 1B 4×5):**
    - **Pass 1 (Still-Board Chain):** First instinct is to drop the two downward `CCW` arrows above `[1,1]` and `[2,2]`. Visibly breaks because top-row target `[0,3]` has no cell above it and shadow below it—it can only be entered rightward along row 0, yet no arrow starts facing right and no wall sits on row 0. Visible anchor: turning `A3 (D CCW)` rightward on row 0 requires a Tick-1 convergence on `[1,1]` with `A1 (U CCW)` rising from `[2,1]`. Knock-on: `A1` turns left at `[2,1]`, so `A2 (D CCW)` must start at `[0,0]` to step to `[1,0]` and converge with `A1` on `[2,0]` on Tick 2—turning `A2` right into `[1,1]` and deflecting `A1` down into wall `#@[3,1]` and right into `[2,2]`.
    - **Pass 2 (Hostile Solver Check):** `raw=1, eff=1, |S|=1680, allAw=1716, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

### Wave 1 Rejections Logged
- **`light-02-slit`, `light-l1-03-sundial`, `light-l2-01-prismbox`, `light-top-ch7-06-solarium` (existing bench):** Rejected as `ZERO_THOUGHT` (`midC=0, covTargetsDodgeWinLitGrids=1`, same open-lane autopilot as the 5 flagged Ch. 7 campaign levels).
- **`rework-ch7-carve-1` ("Carve1"):** Rejected as `ZERO_THOUGHT` (`covTargetsDodgeStartsGrids=1` — 10 cells of scraps on a 12-cell board visually forced the lone fit).
- **`rework-ch7-sw-1` ("LightSw1") & `rework-ch7-sw-3` ("LightSw3"):** Rejected as `SHALLOW` (one decoupled 1-step arrow drop + one obvious Tick-1 convergence clash).
- **`rework-ch7-boxS-1` ("BoxSC1"):** Rejected as `ZERO_THOUGHT` (`covTargetsDodgeStartsGrids=1`).

---
