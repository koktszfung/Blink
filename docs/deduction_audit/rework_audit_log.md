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

## Wave 2 — Ch. 8 Mixed Polarity Overhaul (14 `EARNED` Accepted · 5 Audited & Rejected)

### Accepted (`EARNED` — 14 / 14; ALL 14 have `efs=false`, `locL=0.000`, 4–6 ticks)

1. **`rw-ch8-01-seamline` ("Seamline", replaces `light-l3-01-twilight`, 2A Mixed Std 1B 5×5):**
   - **Pass 1:** First instinct leaves light arrow `L1@[4,2]` lit (14 polarity-valid grids) while covering `D1` and `D2`. Visibly breaks because `D1` and `D2` converge downward on Tick 1 and `D2` needs a floor bumper at `[4,2]` to turn right onto row 3—which disappears if `L1` wakes and walks up. Visible anchor: pin `L1` in shadow at `[4,2]` using `L3_TL@[3,2]` (simultaneously bridging `[3,3]`) while `H3@[3,0]` overlaps at `[3,2]` to wake `D1` and keep target `[4,0]` lit.
   - **Pass 2:** `raw=1, eff=1, |S|=240, t=4, polB=19, polS=14, !shapeSnap, OVERLAP_REQUIRED, SHARED_SHADOW_STATUE, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

2. **`rw-ch8-02-umbral` ("Umbral", replaces `light-l6-01-antumbra`, 2A Mixed Std 1B 5×5):**
   - **Pass 1:** First instinct leaves both light arrows `L1@[1,4]` and `L2@[0,1]` lit (18 polarity-valid grids). Visibly breaks because after `D1` and `L2` Seam-Converge rightward on col 1, `L1` marches left across row 1 and crashes into `L2` before column 3, leaving no bumper at `[1,4]` to turn `L2` upward into `[0,3]`. Visible anchor: `L3_TR@[0,3]` must pin `L1` in shadow at `[1,4]` while covering `[0,3]`, and `Plus@[2,0]` carries `D1` to `[3,3]` while keeping `[1,1]` lit.
   - **Pass 2:** `raw=1, eff=1, |S|=144, t=6, polB=18, !shapeSnap, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

3. **`rw-ch8-03-backlit` ("Backlit", replaces `light-l3-05-equinox`, 2A Mixed Std 1B 5×5):**
   - **Pass 1:** First instinct leaves both light arrows `L1@[0,4]` and `L2@[2,4]` lit (25 polarity-valid grids). Visibly breaks because `L1` and `L2` converge leftward on Tick 1, sending `L2` off-board and leaving `D1` facing away from target `[0,1]` with zero walls. Visible anchor: both `D1` and `L2` need a 180° reversal off `[0,4]` plus a Seam Convergence on `[1,3]`—so `H3_1@[0,2]` must simultaneously wake `D1` and pin `L1@[0,4]` as a Shared Shadow Statue, while `H3_2@[3,2]` catches `L2` at `[3,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=120, t=5, polB=25, polS=0, !shapeSnap, SHARED_SHADOW_STATUE, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

4. **`rw-ch8-04-ziggurat` ("Ziggurat", replaces `light-l3-01-twilight`, 2A Mixed Std 1B 5×5):**
   - **Pass 1:** First instinct leaves `L1@[1,4]` lit (18 polarity-valid grids). Visibly breaks because `L1` steps up out of `[1,4]` on Tick 1, letting `D1` step right into light away from target `[1,1]` behind it. Visible anchor: with zero walls, `D1` must bounce `R→D` off `L1` pinned at `[1,4]` on Tick 1 and then converge on `[2,3]` with `D2` on Tick 2 (`D1` turns left to `[1,1]`, `D2` turns down to `[3,2]`)—forcing `Z4_H@[0,2]` and `S4_H@[1,1]` to overlap at `[1,3]`.
   - **Pass 2:** `raw=1, eff=1, |S|=144, t=4, polB=18, polS=6, !shapeSnap, OVERLAP_REQUIRED, SHARED_SHADOW_STATUE, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

5. **`rw-ch8-05-duskpin` ("Duskpin", replaces `light-l6-01-antumbra`, 2A Mixed Std 1B 4×5):**
   - **Pass 1:** First instinct leaves both light arrows lit (27 polarity-valid grids, 13 strict). Visibly breaks because `L1@[1,3]` steps down on Tick 1, leaving no bumper on row 1 so `L2` flies off the right edge. Visible anchor: both rising `D1` and rightward `L2` need a corner bumper at `[1,3]`—so `H2@[1,3]` pins `L1` there while `L3_TR@[2,2]` acts as both `D1`'s shadow runway through `[2,2]` to `[2,1]` and `L2`'s catch cell on `[2,2]`.
   - **Pass 2:** `raw=1, eff=1, |S|=192, t=4, polB=27, polS=13, !shapeSnap, SHARED_SHADOW_STATUE, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

6. **`rw-ch8-06-moonlatch` ("Moonlatch", replaces `light-top-ch8-01-duskfall`, 2B Mixed 2B 4×4):**
   - **Pass 1:** First instinct drops `D1@[0,3]` directly onto target `[1,3]` in Blink 1. Visibly breaks because `L2@[3,2]` faces off-board right with zero walls and target `[3,1]` behind it—it can never reverse unless `D1` reaches `[2,3]` to Seam-Clash on `[3,3]`. Visible anchor: Blink 1 must overshoot `[1,3]` to park `D1` at `[2,3]` while pinning `L2` and catching `L1` on `[2,2]`; Blink 2 uncovers `L2` for a Seam Convergence on `[3,3]` followed by a double bounce off `L1@[2,2]` into `[1,3]` and `[3,1]`.
   - **Pass 2:** `raw=1, eff=1, |S|=5184, t=2+3=5, 1B:0, sB1=28, gDarkW=0, SHARED_SHADOW_STATUE, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

7. **`rw-ch8-07-nightfall` ("Nightfall", replaces `light-top-ch8-02-sundown`, 2B Mixed 2B 4×4):**
   - **Pass 1:** First instinct wakes `D1@[2,2]` in Blink 1 so it clashes with `L2@[0,2]`. Visibly breaks because `[1,2]` sits between them, causing a convergence clash that turns `L2` left along row 0 off-board instead of row 1 into `[1,0]`. Visible anchor: `L2` must clash head-on from `[1,2]` against `D1@[2,2]` to ride row 1—so Blink 1 leaves `D1` frozen while catching `L2` at `[1,2]` (and `L1` at `[3,1]`), then Blink 2 uncovers `L2` and wakes `D1`.
   - **Pass 2:** `raw=1, eff=1, |S|=6561, t=2+3=5, 1B:0, sB1=20, greedyDarkB1=2 (0 wins!), OVERLAP_REQUIRED, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

8. **`rw-ch8-08-halfdark` ("Halfdark", replaces `light-top-ch8-01-duskfall`, 2B Mixed 2B 4×4):**
   - **Pass 1:** First instinct wakes `D1@[2,3]` or finishes `D2` up col 0 in Blink 1 (2 greedy Dark B1 placements, 0 wins). Visibly breaks because `D1` hits `#@[1,3]` and turns left across row 2 with no bumper at `[2,2]` to turn downward into `[3,3]` behind it. Visible anchor: Blink 1 must keep `D1` frozen in light while bouncing `L1` off shelf `[2,1,"H"]` into shadow target `[2,2]` (and stepping `D2` to `[2,0]`), then Blink 2 keeps `L1` pinned as `D1`'s Shared Shadow Statue while waking `D1` and finishing `D2`.
   - **Pass 2:** `raw=1, eff=1, |S|=5184, t=2+3=5, 1B:0, sB1=49, gDarkW=0, OVERLAP_REQUIRED, SHARED_SHADOW_STATUE, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

9. **`rw-ch8-09-gloaming` ("Gloaming", replaces `light-top-ch8-02-sundown`, 2B Mixed 2B 4×4):**
   - **Pass 1:** First instinct solves a dark arrow or clashes `D2` and `L1` across `[2,3]` in Blink 1 (6 greedy Dark B1 placements, 0 wins). Visibly breaks because a convergence across `[2,3]` turns `D2` left on row 1 (missing `[2,1]`) and leaves `D1` stranded on row 3 unable to climb col 2 to wall `#@[0,2]`. Visible anchor: Blink 1 pins `L1@[3,3]` so `D1` bounces upward off it to `[2,2]` while `D2` steps down to `[2,3]`; Blink 2 uncovers `L1` for a head-on parallel Seam Clash with `D2` while `D1` bounces off `#@[0,2]` into `[1,1]`.
   - **Pass 2:** `raw=1, eff=1, |S|=5184, t=3+3=6, 1B:0, sB1=50, greedyDarkB1=6 (0 wins!), SHARED_SHADOW_STATUE, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

10. **`rw-ch8-10-crosstide` ("Crosstide", replaces `light-l4-04-rimlight`, 2C Mixed Sw 1B 4×4):**
    - **Pass 1:** First instinct drops `L1` left of `[1,3]` and `L2` above `[2,1]`. Visibly breaks because upward-facing dark arrow `D1` inside the 2×2 shadow has no wall to turn left into lit `[3,0]`. Visible anchor: `D1@[3,2]` must Seam-Converge on `[2,2]` with `L2@[1,2]` to turn left into `[3,0]`, which turns `L2` left into a Tick-2 head-on clash with `L1` (from `[1,0]`) sending `L1` down into `[2,1]` and `L2` up off `#@[0,2]` into `[1,3]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1320, allAw=224, t=4, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

11. **`rw-ch8-11-pinwheel` ("Pinwheel", replaces `light-l4-04-rimlight`, 2C Mixed Sw 1B 4×4):**
    - **Pass 1:** First instinct drops `D2@[1,3]→[1,2]` and `L1@[3,0]→[3,1]`. Visibly breaks because lit target `[0,3]` can only be entered upward from `[1,3]`, yet downward dark arrow `D1` has zero walls to reverse 180°. Visible anchor: `D1@[2,3]` and `L1@[3,2]` execute a zero-wall double Seam Convergence (Tick 1 on `[3,3]`, Tick 2 on `[2,2]`), turning `D1` upward through vacated `[1,3]` into `[0,3]` and `L1` left into `[3,1]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1716, allAw=108, t=4, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

12. **`rw-ch8-12-edgetide` ("Edgetide", replaces `light-l4-04-rimlight`, 2C Mixed Sw 1B 4×4):**
    - **Pass 1:** First instinct drops `D2@[2,2]→[2,3]` and `L1@[3,3]→[3,2]`. Visibly breaks because `D1 (L CCW)` at `[1,1]` hits `#@[1,0]` and turns downward into light `[2,1]`, never turning right to use `[1,3,"V"]` up to `[0,2]`. Visible anchor: `L1 (L CW)` must start at `[3,1]` against thin wall `[3,1,"V"]` so it turns upward on Tick 1 and Seam-Converges with `D1` on `[2,1]` on Tick 2, turning `D1` right into `[1,2]` (bouncing up to `[0,2]`) and `L1` right into `[3,2]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1320, allAw=54, t=5, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

13. **`rw-ch8-13-duskbox` ("Duskbox", replaces `light-top-ch8-05-corona`, 2D Mixed Sealed Box Std 1B 4×4):**
    - **Pass 1:** First instinct covers `D1@[1,2]` by extending `S2` down onto row 2 or across `[1,3]` (44 basic / 10 strict polarity placements). Visibly breaks because after `D1` bounces right off shelf `[2,2,"H"]`, `L1` rises up col 3 to Seam-Converge on `[1,3]` and needs all of row 2 (`[2,3]→[2,1]`) lit to reach `[2,0]`. Visible anchor: `S2` must sit at `[0,2]` to cover `[0,2]` for `D1`'s top-wall bounce to `[0,1]` while keeping row 2 lit, and `L3@[2,0]` catches `L1` at `[2,0]` without blocking `[2,1]`.
    - **Pass 2:** `raw=1, eff=1, |S|=81, t=5, polB=44, polS=10, !shapeSnap, PERIMETER_WALL_BOUNCE, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

14. **`rw-ch8-14-seambox` ("Seambox", replaces `light-top-ch8-05-corona`, 2D Mixed Sealed Box Sw 1B 4×4):**
    - **Pass 1:** First instinct places `D1` and `D2` across separate shadow bars (one in col 0, one in col 2). Visibly breaks because lit top-right target `[0,3]` can only be entered rightward along row 0 from `[0,2]`, yet both dark arrows face downward and no wall sits on `[1,2]`. Visible anchor: stack `D1@[0,2]` and `D2@[1,2]` while placing `L1@[1,1]` on the seam—on Tick 1 `D2` vacates `[1,2]` into `[2,2]` while `D1` and `L1` Seam-Converge on `[1,2]`, turning `D1` right into `[0,3]` and `L1` down off the bottom wall into `[3,0]`.
    - **Pass 2:** `raw=1, eff=1, |S|=858, allAw=108, t=5, PERIMETER_WALL_BOUNCE, SEAM_CLASH, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

### Wave 2 Rejections Logged
- **`rework-ch8-std-3` ("MixStd3"), `std-4` ("MixStd4"), `std-5` ("MixStd5"), `std-6` ("MixStd6"), `std-7` ("MixStd7"):** Rejected as `SHALLOW` (straight-facing 2-arrow clashes or 2–3 strict polarity placements where surface visual intuition solves on Try 1 without a broken first instinct).

---

## Wave 3 — Surgical Campaign Upgrades: Ch. 1, 4, 5, 6 (12 `EARNED` Accepted · 2 Audited & Rejected)

### Accepted (`EARNED` — 12 / 12; ALL 12 have `efs=false`, `locL=0.000`)

1. **`rw-ch1-01-fulcrum` ("Fulcrum", replaces `rep-ch1-ex-01-drafting`, 3A Ch. 1 Exam 5×5 Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (15 failing grids, 0 wins). Visibly breaks because `A` and `B` clash head-on (`A→R`, `B→L`), and waking `C@[3,0]` empties `[3,0]` so `B` has zero obstacles to turn up into `[1,1]`. Visible anchor: leave `C` frozen in light at `[3,0]` as a statue while overlapping `V3@[2,1]` and `S2@[3,1]` to wake `A`/`B` and carry `B` up col 1 to `[1,1]`.
   - **Pass 2:** `raw=1, eff=1, |S|=240, t=4, naiveG=15 (0 wins!), OVERLAP_REQUIRED, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

2. **`rw-ch1-02-deadbolt` ("Deadbolt", replaces `rep-ch1-ex-01-drafting`, 3A Ch. 1 Exam 5×5 Std 1B):**
   - **Pass 1:** First instinct covers all three arrows without bridging `[1,4]` (9 naive grids). Visibly breaks because after `A` bounces off `#@[3,4]` (`D→L`) and clashes head-on on Tick 2 with converged `C` (`R`), `A` turns upward and brakes at `[1,4]` short of `[0,4]`. Visible anchor: `[1,4]` must be shadowed while `[2,2]` and `[3,3]` stay lit—forcing `Z4_H@[1,2]` and `H3@[1,2]` to overlap across `[1,2],[1,3]`.
   - **Pass 2:** `raw=1, eff=1, |S|=180, t=4, naiveG=9, WALL_BOUNCE+CLASH_CONVERGE+CLASH_HEAD_ON+OVERLAP_REQUIRED, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

3. **`rw-ch1-03-keystone` ("Keystone", replaces `rep-ch1-ex-01-drafting`, 3A Ch. 1 Exam 5×5 Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (5 failing grids, 0 wins). Visibly breaks because after `A` and `B` converge on `[3,3]` (`A→L`, `B→U` to `[1,4]`), waking `C@[2,1]` removes the only bumper on row 2 that can turn `A` upward to `[0,2]`. Visible anchor: leave `C@[2,1]` frozen in light while overlapping hollow frame `P3@[2,2]` and `T4_D@[1,1]` to bridge `A` up col 2.
   - **Pass 2:** `raw=1, eff=1, |S|=108, t=5, naiveG=5 (0 wins!), OVERLAP_REQUIRED, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

4. **`rw-ch4-01-chromastop` ("Chromastop", replaces `rep-ch4-opt-01-redshift`, 3B Ch. 4 Optics 5×5 Std 1B):**
   - **Pass 1:** First instinct wakes all three arrows in color-matched gels (`colorMatchedWins=0`). Visibly breaks because `B1@[3,3]` must turn `D→R→U` to hit `#@[2,3]` and enter `[3,2]` left—requiring `K1` to remain frozen at `[3,4]` as a bumper! Visible anchor: freeze black `K1@[3,4]` inside Blue-only gel (`Blue_S4_H@[3,2]`) while `Red_Plus@[2,1]` overlaps `[3,3]` (`OPAQUE_POCKET_WAKE`) and leaves `[3,2]` Red-only so `R1` walks through `[3,2]` to `[1,2]` before `B1` brakes on Red-only `[3,2]`.
   - **Pass 2:** `raw=1, eff=1, |S|=108, t=4, cmG=0, optEv=[SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, OPPOSITE_GEL_BRAKE], crossColor=true, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

5. **`rw-ch4-02-tintlock` ("Tintlock", replaces `rep-ch4-opt-01-redshift`, 3B Ch. 4 Optics 5×5 Std 1B):**
   - **Pass 1:** First instinct wakes `R1@[3,3]` in Red gel (`colorMatchedWins=0`). Visibly breaks because `R1` is the sole obstacle left of `B1@[3,4]` and below `K1@[1,3]` on a zero-wall board. Visible anchor: freeze `R1@[3,3]` inside Blue-only gel (`Blue_R3x2@[1,3]`) as a Shared Gel Statue turning `B1` up to `[0,4]` and turning pocket-woken `K1` left onto Red-only `[2,2]` (`Red_L3_BR@[1,2]`, `SINGLE_GEL_BRAKE_BLACK`).
   - **Pass 2:** `raw=1, eff=1, |S|=192, t=4, cmG=0, optEv=[SHARED_GEL_STATUE, OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK], crossColor=true, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

6. **`rw-ch4-03-birefract` ("Birefract", replaces `rep-ch4-opt-01-redshift`, 3B Ch. 4 Optics 5×5 Std 1B):**
   - **Pass 1:** First instinct wakes `R2@[3,0]` in Red gel (`colorMatchedWins=0`). Visibly breaks because `B1@[2,0]` (`D CCW`) needs `R2` frozen at `[3,0]` to turn right and reverse upward to `[0,0]` on a wall-free board. Visible anchor: freeze `R2@[3,0]` in Blue-only gel (`Blue_R3x2@[1,0]`) so `B1` bounces right into a Tick-2 head-on clash with `R1` (from `[2,2]`), sending `B1` up to `[0,0]` and braking `R1` on Blue-only `[3,1]`.
   - **Pass 2:** `raw=1, eff=1, |S|=192, t=4, cmG=0, optEv=[SHARED_GEL_STATUE, OPPOSITE_GEL_BRAKE], crossColor=true, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

7. **`rw-ch5-01-pendulum` ("Pendulum", replaces `rep-ch5-2b-02-detent`, 3C Ch. 5 2B 5×5):**
   - **Pass 1:** First instinct stops `A@[0,1]` directly on target `[2,1]` or drops `C` onto `[0,2]` in Blink 1 (2 greedy B1 placements, 0 wins). Visibly breaks because downward arrow `B@[1,3]` has zero walls to reverse 180° up into `[0,3]`. Visible anchor: Blink 1 (`R3x2@[0,0]`) overshoots `[2,1]` so `A` bounces off `#@[3,1]` to park at `[2,2]` facing right; Blink 2 (`R3x2@[1,2]`) sends `C` up into `[0,2]` while `A` and `B` run a double-convergence pinwheel through vacated `[1,2]` into `[2,1]` and `[0,3]`.
   - **Pass 2:** `raw=1, eff=1, |S|=144, t=4+3=7, 1B:0, sB1=10, greedyB1=2 (0 wins!), efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

8. **`rw-ch5-02-dogleg` ("Dogleg", replaces `rep-ch5-2b-02-detent`, 3C Ch. 5 2B 5×5):**
   - **Pass 1:** First instinct moves `B@[1,3]` down toward `A@[4,3]` in Blink 1. Visibly breaks because `B` must remain on row 1 to enter the `[1,1]/[0,2]` corner reflector and bounce back across row 1 into `[1,4]`. Visible anchor: Blink 1 (`L3_TR@[3,2]`) stages `A` up to `[2,3]` without touching `B`; Blink 2 (`L3_TR@[1,2]`) clashes them head-on so `A` hits `[2,4]` and `B` reflects off both walls into `[1,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=256, t=2+6=8, 1B:0, sB1=16, greedyB1W=0, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

9. **`rw-ch5-03-mainsnap` ("Mainsnap", replaces `rep-ch5-2b-02-detent`, 3C Ch. 5 2B 5×5):**
   - **Pass 1:** First instinct wakes `B@[0,2]` downward in Blink 1. Visibly breaks because `B` leaves row 0 and can never enter target `[0,3]`. Visible anchor: Blink 1 (`Plus@[1,2]`) bounces `A@[2,3]` off `#@[2,1]` to park at `[1,2]` facing up directly under `B`; Blink 2 (`Plus@[0,1]`) triggers an immediate parallel clash sending both right into `[0,3]` and `[1,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=81, t=3+3=6, 1B:0, sB1=9, greedyB1W=0, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

10. **`rw-ch6-01-prismbox` ("Prismbox", replaces `ch6-11-darkbox`, 3D Ch. 6 Sealed Box Optics Sw 4×4):**
    - **Pass 1:** First instinct sees Blue-only target `[1,3]` (where Blue cannot brake) and drops `K1` at `[1,2]` to hit it. Visibly breaks because `R1 (R CW)` has no way to reverse left into `[1,0]` or bounce up into `[0,3]`. Visible anchor: `R1@[1,2]` vacates into opposite-gel `[1,3]` on Tick 1 while pocket-woken `K1@[1,1]` and `B1@[0,2]` double-converge on `[1,2]` and `[0,1]`—sending `K1` left to `[1,0]` and bouncing `B1` off the top wall into `[0,3]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1716, allAw=39, t=4, OPAQUE_POCKET_WAKE, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

11. **`rw-ch6-02-gelvault` ("Gelvault", replaces `ch6-11-darkbox`, 3D Ch. 6 Sealed Box Optics Sw 4×4):**
    - **Pass 1:** First instinct tries to route a Blue arrow onto `[1,2]` or drop `B2` left into `[3,0]`. Visibly breaks because `[1,2]` is Blue-only (Blue stays awake there!), so `R1` MUST land on `[1,2]`, and `[3,2,"V"]` blocks entry to `[3,3]` from the left. Visible anchor: `R1@[1,1]` (`D CCW`) clashes head-on with `B1@[2,1]` (`U CW`) to turn right into `[1,2]`, while `B2@[3,2]` bounces up off `[3,2,"V"]` to converge with `B1` on `[2,2]`—sending `B2` right into `[3,3]` and `B1` down off the floor into `[3,0]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1716, allAw=44, t=5, OPAQUE_POCKET_WAKE, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

12. **`rw-ch6-03-filterbox` ("Filterbox", replaces `ch6-11-darkbox`, 3D Ch. 6 Sealed Box Optics Sw 4×4):**
    - **Pass 1:** First instinct routes a Red arrow onto Red-only `[1,2]`, which fails because Red stays awake there. Visible anchor: `[1,2]` requires `B1 (R CCW)` braking on Red-only gel, and lit `[0,1]` requires `R2@[0,2]` (`D CW`) converging on `[1,2]` with `R1@[1,3]` (`L CCW`)—sending `R2` left to `[0,1]` and turning `R1` down into a Tick-2 convergence on `[2,3]` with `B1` (from `[2,1]`), shooting `B1` up into `[1,2]` and bouncing `R1` off the right wall into `[0,3]`.
    - **Pass 2:** `raw=1, eff=1, |S|=1716, allAw=26, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
    - **Pass 3 Verdict:** **`EARNED`**.

### Wave 3 Rejections Logged
- **`rework-ch6-darkbox-3` ("OptSw3") & `rework-ch6-darkbox-8` ("OptSw8"):** Rejected (`OptSw3` had a decoupled 1-step `B2` drop + simple head-on clash = `SHALLOW`; `OptSw8` required an 8-tick triple-bounce corner dance without a clean human entry point = `TRIAL_AND_ERROR`).

---

## Wave 4A — Bottom-Third Elo Upgrades (9 `EARNED` Accepted · ALL `efs=false`, `locL=0.000`, 4–7 ticks)

1. **`rw-ch1-04-splitpin` ("Splitpin", replaces `ch1-08-clash-relay`, Ch. 1 4×5 Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (11 failing grids, 0 wins). Visibly breaks because `C@[1,3]` is directly right of `A@[1,2]` and directly below `B@[0,3]`—waking `C` empties `[1,3]` on Tick 1. Visible anchor: leave `C` frozen in light as a double-sided bumper turning `A` down to wall `#@[3,2]` (left to `[2,0]`) and `B` left to `[0,0]`—forcing `T4_D@[0,1]` and `L3_BR@[1,1]` to overlap at `[1,2]`.
   - **Pass 2:** `raw=1, eff=1, |S|=108, t=5, naiveG=11 (0 wins!), OVERLAP_REQUIRED, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

2. **`rw-ch1-05-crossbar` ("Crossbar", replaces `ch1-07-vanguard`, Ch. 1 4×5 Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (4 failing grids, 0 wins). Visibly breaks because after `A` and `B` converge on `[2,1]` (`A→[3,0]`, `B→U`), waking `C@[0,2]` removes the only bumper on a wall-free board to turn `B` right onto row 1. Visible anchor: leave `C` frozen in light at `[0,2]` while overlapping `T4@[1,0]` and `T4_D@[1,1]` to carry `B` across `[1,2],[1,3]` into `[1,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=81, t=5, naiveG=4 (0 wins!), OVERLAP_REQUIRED, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

3. **`rw-ch2-01-switchpin` ("Switchpin", replaces `ch2-08-slipstream`, Ch. 2 5×5 Sw 1B):**
   - **Pass 1:** First instinct drops `A2 (L CW)` straight right of `[0,1]` and `A1`/`A3` on row 2. Visibly breaks because no arrow starts facing downward for `[3,1]`. Visible anchor: `A3@[2,1]` and `A2@[2,2]` must clash head-on (`A3→D` into `[3,1]`, `A2→U`), then `A2` converges on `[1,2]` with wall-bounced `A1` (`@[0,2]` off `#@[0,3]`) sending `A1→[0,1]` and `A2→[2,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=3990, allAw=210, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

4. **`rw-ch2-02-crosslink` ("Crosslink", replaces `ch2-08-slipstream`, Ch. 2 4×5 Sw 1B):**
   - **Pass 1:** First instinct drops `A3 (L CW)` straight right of `[1,1]`. Visibly breaks because zero walls exist to turn any arrow upward to `[0,4]` or downward to `[3,2]`. Visible anchor: Tick-1 head-on clash `A1@[1,3] + A3@[1,4]` sends `A3` up to `[0,4]` and turns `A1` downward into a Tick-2 convergence on `[2,3]` with `A2` (from `[2,1]`), sending `A2` down to `[3,2]` and `A1` left to `[1,1]`.
   - **Pass 2:** `raw=1, eff=1, |S|=2040, allAw=210, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

5. **`rw-ch3-01-twinspin` ("Twinspin", replaces `ch3-02-counterturn`, Ch. 3 5×5 Chiral Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (6 failing grids, 0 wins). Visibly breaks because waking `C@[3,0]` removes the sole bumper left of `B@[3,1]` on a wall-free board. Visible anchor: leave `C@[3,0]` frozen in light so `B (L CW)` bounces upward on Tick 1 to meet descending `A (D CCW @[1,1])` in a Tick-2 chiral parallel clash—opposite handedness sends both right into `[2,2]` and `[3,3]`.
   - **Pass 2:** `raw=1, eff=1, |S|=256, t=4, naiveG=6 (0 wins!), chiralVerified=true, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

6. **`rw-ch3-02-counterarc` ("Counterarc", replaces `ch3-02-counterturn`, Ch. 3 4×5 Chiral Std 1B):**
   - **Pass 1:** First instinct covers all three arrows dodging targets (4 failing grids, 0 wins). Visibly breaks because waking `C@[0,2]` drops the ceiling bumper needed to turn rising `B` right onto row 1. Visible anchor: leave `C@[0,2]` frozen in light while `A (R CCW @[3,1])` and `B (D CW @[2,2])` run a double chiral convergence (Ticks 1–2) sending `A→[3,0]` and `B` up to bounce off `C@[0,2]` across row 1 to `[1,4]`.
   - **Pass 2:** `raw=1, eff=1, |S|=72, t=6, naiveG=4 (0 wins!), OVERLAP_REQUIRED, chiralVerified=true, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

7. **`rw-ch6-04-bankspin` ("Bankspin", replaces `ch6-06-ricochet`, Ch. 6 4×5 CCW 2B):**
   - **Pass 1:** First instinct wakes `B@[2,0]` in Blink 1. Visibly breaks because `B` leaves column 0 and can never turn upward along column 0 into `[0,0]`. Visible anchor: Blink 1 (`S2@[2,2]`) leaves `B` parked at `[2,0]` while `A@[3,3]` bounces off `#@[1,3]` and brakes at `[2,1]` nose-to-nose with `B`; Blink 2 (`S2@[1,0]`) clashes them head-on into `[3,1]` and `[0,0]`.
   - **Pass 2:** `raw=1, eff=1, |S|=144, t=4+3=7, 1B:0, sB1=12, greedyB1W=0, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

8. **`rw-ch6-05-trilens` ("Trilens", replaces `ch6-01-refract`, Ch. 6 4×5 Open Optics Sw 1B):**
   - **Pass 1:** First instinct launches `B1 (R CW)` straight right across row 0. Visibly breaks because lit target `[0,1]` sits directly behind `B1` with no right-side wall. Visible anchor: `B1@[0,2]` and `R1@[1,3]` converge on `[0,3]` on Tick 1 as `R2@[2,2]` bounces upward off `#@[2,1]`, aligning all three for a Tick-2 triple convergence on `[1,2]` that sends `B1→[0,1]`, `R1→[1,4]`, and `R2→[3,2]`.
   - **Pass 2:** `raw=1, eff=1, |S|=3360, allAw=52, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

9. **`rw-ch6-06-gelrelay` ("Gelrelay", replaces `ch6-01-refract`, Ch. 6 4×5 Open Optics Sw 1B):**
   - **Pass 1:** First instinct drops `R1 (R CW)` directly left of `[0,2]`. Visibly breaks because `[1,3]` sits right of Blue `[1,2]` with zero walls and no rightward Blue arrow—it can only be entered upward from `[2,3]`. Visible anchor: `B1@[2,3]` (`L CW`) and `B2@[1,2]` (`D CW`) converge on `[2,2]` (`B1→[1,3]`, `B2→L`), setting up a Tick-2 head-on clash at `[1,1]/[1,2]` with `R1` (from `[1,0]`) sending `R1→[3,1]` and `B2→[0,2]`.
   - **Pass 2:** `raw=1, eff=1, |S|=4080, allAw=72, t=4, efs=false, locL=0.000, sil=0, 0 WARN`.
   - **Pass 3 Verdict:** **`EARNED`**.

---


---

## Wave 4B — Open-Grid Optics-Wall Gems (Chapter 9) & `optic_wall_candidates.json` Audit

> Note: The standalone 4-pass audit of all 11 existing levels in `src/levels/optic_wall_candidates.json` is recorded in `docs/deduction_audit/optic_walls_audit.md` (**0/11 open-grid `EARNED`** — 1 clean lesson `Sieve`, 3 greedy-B1 `SHALLOW`/`ZERO_THOUGHT`, 7 suffocated `3×3` / `|S|=36` `TRIAL_AND_ERROR` including 2 with silent chain-blocks).

### Accepted `EARNED` Wave 4B Open-Grid Chapter 9 Puzzles (8)

#### 4B-1. `rw-ch9-01-crossgate` — **Crossgate** (Ch. 9 Open Optics-Wall Sw 1B, `4×4`, Blue V-wall `[1,1,"V","blue"]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Target `[1,0]` sits immediately left of `[1,1]` across the Blue thin wall, and `R1` starts pointing Left—placing `R1` at `[1,1]` to glide straight into `[1,0]` bounces off the Blue wall instead.
  - *Visible Still-Board Anchor:* There are zero solid walls and an unsealed border; the lone Blue thin wall only turns `R1` (downward to `[3,1]`). Neither `B1(U,CCW)` nor `B2(R,CW)` can bounce off the Blue wall, so both Blue arrows must turn **twice** via a mutual double-converge handshake (`B1@[2,3]`, `B2@[1,2]`): Tick 1 clash at `[1,3]` turns them inward, Tick 2 clash at `[2,2]` sends `B1` down to `[3,3]` and `B2` left through the Blue gate into `[1,0]`, forcing `R1` onto `[1,1]` to keep `[1,2]` free for `B2`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=1716, allAw=336`, `t=4`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS. Solo reachability confirms `SOLO B1: NONE` and `SOLO B2: NONE` (both must clash).
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-2. `rw-ch9-02-twinpane` — **Twinpane** (Ch. 9 Open Optics-Wall Sw 1B, `4×5`, Twin Red+Blue V-walls `[2,3,"V","red"]`, `[2,4,"V","blue"]` + wall `[1,1]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping `B2@[2,3]` passes straight through the Blue gate into `[2,4]`, and trying `R1@[2,1]` solo bounces off `[1,1]` through the Red gate and off the Blue gate into `[3,3]`—leaving `B1(L,CCW)` with no shadow cell able to reach `[1,3]`.
  - *Visible Still-Board Anchor:* `B1(L,CCW)` at `[1,2]` bounces off wall `[1,1]` (`L→D`) and needs a second CCW turn (`D→R`) right at `[1,2]` to enter `[1,3]`. That locks `R1(U,CW)` climbing column 2 from `[3,2]` to clash head-on with `B1` on Tick 2—turning `B1` right into `[1,3]` while turning `R1` right through the Red gate `[2,3,"V","red"]` and bouncing immediately off the Blue gate `[2,4,"V","blue"]` into `[3,3]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=3360, allAw=60`, `t=5`, `efs=false, sil=0, locL=0.000`, both colored walls pass dual-ablation (`COLOR_WALL_PASS` on Red, `COLOR_WALL_PASS` + `COLOR_WALL_BOUNCE` on Blue).
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-3. `rw-ch9-03-redrelay` — **Redrelay** (Ch. 9 Open Optics-Wall Sw 1B, `4×4`, Red H-wall `[1,2,"H","red"]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping `R1@[1,2]` glides straight up through the Red H-wall into `[0,2]`, and dropping `B1@[2,2]` bounces off the Red H-wall into `[1,3]`—leaving leftward Black arrow `K1(L,CW)` on a wall-free board with nowhere to turn.
  - *Visible Still-Board Anchor:* With zero solid walls, `K1(L,CW)` cannot bounce off anything leftward and must converge-clash on Tick 1 with `B1(U,CW)` (`B1@[3,1]` + `K1@[2,2]` converging on `[2,1]`): `B1` turns right along row 3 to `[3,3]` while `K1` turns up, steps into `[1,2]` vacated by `R1`, and bounces off the Red H-wall into `[1,3]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=1716, allAw=120`, `t=4`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS. Solo check confirms `SOLO K1: NONE`.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-4. `rw-ch9-04-mirrorgate` — **Mirrorgate** (Ch. 9 Open Optics-Wall Sw 1B, `4×4`, Blue H-wall `[3,1,"H","blue"]` + wall `[3,3]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping a Blue arrow above `[3,1]` glides through the Blue H-wall, while trying to bounce downward `R1(D,CCW)` off the Blue H-wall sends `R1` right along row 2 instead of upward toward `[0,1]`.
  - *Visible Still-Board Anchor:* Neither `R1(D,CCW)` nor `B2(D,CW)` can reach top targets `[0,1]`/`[0,3]` on a single wall bounce (`R1` turns `R` off the Blue gate; `B2` turns `L` off solid wall `[3,3]`). Stacking `R1@[1,1]` directly behind `B1@[2,1]` with `B2@[1,3]` mirrors them onto row 2 (`B1` slips through the Blue gate into `[3,1]`, `R1` follows into `[2,1]` and bounces `R`, `B2` bounces `L` off `[3,3]`), forcing a Tick-3 mirror-twin convergence at `[2,2]` that turns both straight up into `[0,1]` and `[0,3]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=1320, allAw=210`, `t=5`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS. Solo check confirms `SOLO R1: NONE`.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-5. `rw-ch9-05-spanfold` — **Spanfold** (Ch. 9 Open Optics-Wall Std 2B, `4×5`, `T4_D`, Blue V-wall `[2,3,"V","blue"]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping `T4_D` on the left in Blink 1 immediately lands `K1` on `[3,1]` (or `R1` on `[0,2]`), leaving `B1@[2,4]` stranded 4 cells from `[2,0]` with only one 3-wide scrap left.
  - *Visible Still-Board Anchor:* Because `B1@[2,4]` must cross 4 columns with a 3-wide scrap, Blink 1 must start on the right (`T4_D@[2,2]`): `R1@[2,2]` bounces off the Blue V-wall up to `[1,2]` while `B1` slips through the Blue V-wall into `[2,1]`, folding all three arrows into the exact `T4_D@[1,0]` footprint for a synchronized 3-arrow Blink-2 finish.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=81, 1B:0, sB1=9, gP=2, gW=0`, `t=3+2=5`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-6. `rw-ch9-06-bankgate` — **Bankgate** (Ch. 9 Open Optics-Wall Std 2B, `4×5`, `L3_BR`, Blue V-wall `[2,1,"V","blue"]` + wall `[0,1]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Covering both adjacent arrows (`R1@[2,1]` and `B1@[2,2]`) in Blink 1 causes `B1` to rear-end `R1` while `R1` turns off the Blue V-wall, deflecting `B1` upward off-target.
  - *Visible Still-Board Anchor:* `R1@[2,1]` (facing `L,CW`) needs two turns (`L→U→R`) to head right toward `[1,3]`—first off the Blue V-wall `[2,1,"V","blue"]`, then off solid wall `[0,1]` at `[1,1]`. Covering `[2,1]` and `[1,1]` with `L3_BR@[1,0]` in Blink 1 automatically leaves `B1@[2,2]` asleep (preventing the rear-end) and parks `R1` at `[1,2]` facing right; Blink 2 (`L3_BR@[1,1]`) then wakes both so `B1` passes through the Blue gate to `[2,0]` and `R1` finishes to `[1,3]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=144, 1B:0, sB1=12, gP=0, gW=0`, `t=4+2=6`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS; waking both on B1 confirmed to deflect `B1` to `[0,2]`.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-7. `rw-ch9-07-doorstep` — **Doorstep** (Ch. 9 Open Optics-Wall Std 2B, `4×5`, `T4_D`, Blue H-wall `[1,1,"H","blue"]` + wall `[1,0]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping `T4_D@[1,0]` in Blink 1 wakes both `K1@[1,1]` and `B1@[2,1]` together and immediately lands `K1` on `[1,3]`, but `B1` rear-ends `K1` while `K1` turns in place, deflecting `B1` right to `[2,2]`.
  - *Visible Still-Board Anchor:* Because `K1@[1,1]` spends two consecutive ticks turning in place (first off solid wall `[1,0]` to face `U`, then off Blue H-wall `[1,1,"H","blue"]` to face `R`), `B1@[2,1]` directly below must stay asleep during Blink 1 (`T4_D@[0,0]` wakes only `K1` and parks it at `[1,2]`). Blink 2 (`T4_D@[1,0]`) clears `K1` into `[1,3]` while `B1` glides straight north through the Blue H-wall into `[0,1]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=81, 1B:0, sB1=9, gP=1, gW=0`, `t=3+2=5`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

#### 4B-8. `rw-ch9-08-liftgate` — **Liftgate** (Ch. 9 Open Optics-Wall Std 2B, `4×5`, `T4_D`, Red V-wall `[1,2,"V","red"]`)
- **Pass 1 (Still-Board Chain):**
  - *Broken First Instinct:* Dropping `T4_D@[1,1]` in Blink 1 immediately lands **two** arrows on targets (`R1` passes the Red gate to `[1,0]`, `B1` bounces off it to `[0,2]`), but strands `R2@[3,1]` 3 rows below `[0,1]` with only a 2-tall scrap remaining.
  - *Visible Still-Board Anchor:* `R2@[3,1]` must climb 3 rows using a 2-tall scrap, forcing Blink 1 (`T4_D@[2,0]`) to lift `R2` onto `[1,1]` first. Blink 2 (`T4_D@[1,1]`) then wakes all three simultaneously: `R2` vacates `[1,1]` into `[0,1]` on the exact tick `R1` glides through the Red gate into `[1,1]` en route to `[1,0]`, while `B1` steps into `[1,2]` and bounces off the Red gate into `[0,2]`.
- **Pass 2 (Hostile Solver Verification):** `raw=1, eff=1, 0 WARN`, `|S|=81, 1B:0, sB1=7, gP=2, gW=0`, `t=2+3=5`, `efs=false, sil=0, locL=0.000`, colored wall dual-ablation PASS.
- **Pass 3 Verdict:** **`EARNED`** (Accepted).

### Rejected / Held-Out Wave 4B Candidates (10 mined + 11 `optic_wall_candidates.json`)
- **`OptW_Sw2` (IDX 1), `OptW_Sw3` (IDX 2), `OptW_Sw5` (IDX 4):** Rejected **`SHALLOW`** — zero arrow-arrow coupling; independent lane drops across the colored wall.
- **`OptW_2B2` (IDX 7), `OptW_2B3` (IDX 8), `OptW_2B4` (IDX 9), `OptW_2B7` (IDX 15):** Rejected **`SHALLOW` / template repeats** — simple 1-turn step-aside without `Bankgate`'s 2-wall bank-shot or `Doorstep`'s in-place 2-wall U-turn.
- **`OptW_Sw4` (IDX 3), `OptSw1` (IDX 10), `OptSw1b` (IDX 16):** Held out for **structural deduplication** — clean coupled Sw boards whose Red V-wall bounce + clash pattern overlapped too closely with the 4 chosen maximally distinct Ch. 9 Sw archetypes (`Crossgate`, `Twinpane`, `Redrelay`, `Mirrorgate`).
- **`optic_wall_candidates.json` (11 existing levels):** Audited in `docs/deduction_audit/optic_walls_audit.md` — **0/11 open-grid `EARNED`** (1 clean lesson `Sieve`, 3 greedy-B1 `SHALLOW`/`ZERO_THOUGHT`, 7 suffocated `3×3` / `|S|=36` `TRIAL_AND_ERROR`).
