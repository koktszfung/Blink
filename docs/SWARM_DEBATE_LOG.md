# BLINK— Adversarial Curriculum Swarm Debate Log (Rounds 1–4)

**Outcome:** Expanded & refined the 29-level PoC into a **45-level (9 × 5) final campaign** (`src/levels/campaign.json`) verified at **45/45 `PASS`, `raw=1, eff=1`, 0 warnings** (`~2.2s` full verification). All **86** swarm candidates and trimmed/replaced PoC levels are preserved with full verdicts and Critic notes in [`src/levels/swarm_candidates.json`](../src/levels/swarm_candidates.json) for live inspection via `?editor=1&candidate=<id>`.

---

## Executive Summary of Swarm Trajectory

| Round | Role(s) | Scope & Key Outcome |
|---|---|---|
| **Round 1** | Builder Miners (Ch. 2–5) | Mined 66 verified candidates across 22 expansion slots (`raw=1, eff=1`). |
| **Round 2** | Adversarial Critics A (Ch. 1–3) & B (Ch. 4–5) | Ruthless coordinate-level, visual-fit, chain-block, and ablation attacks. Issued **9 mandatory rebuild orders** (`ch1-02`, `ch1-04`, `ch2-clockwork`, `ch3-02-counterturn`, `ch3-hairpin`, `ch4-filter-stop`, `ch4-umbra`, `ch5-carousel`, `ch5-exposure`) and flagged PoC fat (`Stand-In`, `Prism`). |
| **Round 3** | Builder Rebuilds + Counter-Proofs | Delivered clean rebuilds for all 9 slots plus **3 mathematical/pedagogical rebuttals** (`ch1-03` Exam Constitution defense, `ch2-slipstream-a` wall `[3,1]` ablation proof, `ch2-clockwork` 3-arrow 270° topological impossibility proof → 4-arrow breakthrough `ch2-clockwork-d`). |
| **Round 4** | Curriculum Director (Final Cut) | Audited every R3 rebuild against `src/engine.js` & `src/solver_core.js`, trimmed 5 redundant/weak levels as fat (`Stand-In`, `Offset`, `Hairpin`, `Prism`, `Pendulum`), demoted mid-chapter former exams (`Three-Body`, `Bank Shot`, `Aperture`) to `exercise`, enforced the 4-tier curve (`Lesson 1 → Exercises & Further Lessons / Surprise → Sole Mastery Exam`) across all 5 chapters. |

---

## Chapter 1 — Shadows (10 PoC → 9 Final Levels)

### Round 2 Indictments
- **`ch1-02-early-statue` (*Relay*, PoC) — REJECTED / REBUILD ORDERED:** Tripped solver `WARN` (`naive=1`, `arrows <= targets`). `H3@[2,2]` and `L3@[0,1]` formed a directional jigsaw lock solving `EARLY_FREEZE_STATUE` purely by visual snap. Critic rejected hiding the warning via role reclassification.
- **`ch1-04-clash-cross` (*Intersection*, PoC) — REJECTED / REBUILD ORDERED:** Tripped solver `WARN` (`naive=2, nm=1`). `A@[2,0]` clamped `H2@[2,0]` to the left border (0 degrees of freedom), starving near-miss feedback.
- **`ch1-05-keyhole-relay` (*Stand-In*, PoC) — INDICTED AS HIDDEN LEAK:** Escaped solver `WARN` only because `role: "surprise"` bypasses `visualFitRisk`. Snapping `P3@[1,1]` onto center target `[2,2]` + border-clamped `H2@[2,0]` was the unique naive cover (`naive=1`), so `expectedTrap` never fired.
- **`ch1-03-peephole-orbit` (*Keyhole*, PoC) — CRITIC RECOMMENDED CUT:** Critic A argued `|S|=9, nm=0, naive=1` was a 3-second tutorial for an obvious hollow shape.

### Round 3 Builder Rebuttal & Rebuilds
- **Rebuttal on `ch1-03-peephole-orbit` (*Keyhole*) — UPHELD BY DIRECTOR:** `ch1-09-shadow-exam` (*Draft*) uses the `P3` Keyhole scrap! Cutting `ch1-03` (alongside `ch1-05`) would turn `P3` into an untaught element inside the Ch. 1 Mastery Exam, violating the Exam Constitution (*zero untaught twists*). Like `Safelight` (`|S|=8`), `Keyhole` (`|S|=9`) is a legitimate zero-aha Further Lesson. **KEPT.**
- **Rebuilt `ch1-02-early-statue` (*Relay*):** Mined 3 clean interior rebuilds (`-a` overlap `naive=14`, `-b` non-overlap `S2+H2` `naive=12, nm=95, 5t`, `-c` axis-neutral `Plus+S2` `naive=10, nm=27, 4t`).
- **Rebuilt `ch1-04-clash-cross` (*Intersection*):** Mined `-a` (`S2+L3_TL, naive=26, nm=17, 4t`) and `-b` (`naive=19, nm=15, 4t`) cleanly pulled off col 0.

### Round 4 Final Cut
- **PROMOTED:** `ch1-02-early-statue-b` (pure non-overlap `EARLY_FREEZE_STATUE`, `nm=95` beginner feedback, avoids consecutive `Plus+S2` after `Bystander`) and `ch1-04-clash-cross-a` (retaining canonical ID `ch1-04-clash-cross` so `FIELD_GUIDE_ENTRIES` unlocks *Collisions*).
- **KEPT ALL 4 USER-AUDITED POC REBUILDS:** `Bystander`, `Vanguard`, `Crossfire`, `Draft`.
- **TRIMMED AS FAT:** `ch1-05-keyhole-relay` (*Stand-In*) → archived as `poc-ch1-05-keyhole-relay`.

---

## Chapter 2 — Switcheroo (5 PoC + 15 Mined → 9 Final Levels)

### Round 2 Indictments
- **`ch2-clockwork-a/b/c` (*Clockwork* Exam) — ENTIRE SLOT REJECTED:** All 3 candidates had `trayArrows === targets === 3` and started all 3 arrows in shadow — **ZERO pure lit motionless statue!** The R1 miner tripped on `src/engine.js` lines 403–406 logging both `STATUE_BOUNCE` and `EARLY_FREEZE_STATUE` on an early-freezer bounce. `clockwork-a` also left two entire pinned scraps (`H2@[2,1]`, `S2@[3,1]`, 6/9 shadow cells) untouched!
- **`ch2-offset-a/b` — REJECTED:** `a` wasted 7/8 cells of pinned `P3@[2,3]`; `b` repeated `Turnabout` with an immediate T1 nose-to-nose clash on row 3. (`ch2-offset-c` was approved as a perpendicular T1 wall-turn → T2 head-on clash.)
- **`ch2-bumper-c`, `ch2-slipstream-b/c` — REJECTED:** `bumper-c` collapsed to dropping `D` 1 cell above `[4,4]` with decoupled `A2@[3,1]`; `slipstream-b` had zero chain-block and a trivial 2-cell row; `slipstream-c` was `depth=1` with unhit junk wall `[4,1]`.
- **Critic Caveat on `ch2-slipstream-a`:** Questioned whether unhit wall `[3,1]` was decorative.

### Round 3 Builder Rebuttals & Breakthrough
- **Wall Ablation Proof on `ch2-slipstream-a` — UPHELD:** Removing `[3,1]` increases solutions from **`raw=1, eff=1` → `raw=2, eff=2`**, opening an unintended T1 `CLASH_CONVERGE` shortcut (`A1@[2,2], A2@[2,4], A3@[3,1]`). Wall `[3,1]` is mathematically load-bearing!
- **Topological Impossibility Proof & Breakthrough on `ch2-clockwork`:** Builder proved that a 3-arrow, 2-target CW Switcheroo synthesizing `CLASH_HEAD_ON` + `EARLY_FREEZE_STATUE` + pure lit `STATUE_BOUNCE` forces a closed 270° dark CW loop that always admits 200+ direct-drop Switcheroo shortcuts (`raw >> 1`). Expanding to the exact minimal unique form — **4 tray arrows (`3 identical L + 1 R`) for 3 targets on 5×5** — produced **`ch2-clockwork-d`**: 0 walls, 2 pinned scraps (`T4_L` + `V2`, all 4 cells of `T4_L` traversed!), 6 crisp ticks, `nm=252`, `raw=1, eff=1`, zero chain-blocks, hitting `CLASH_HEAD_ON` (`A2` vs `A4`), `EARLY_FREEZE_STATUE` (`A1@[1,2]->[1,1]`), and pure lit motionless `STATUE_BOUNCE` (`A3@[2,3]`, `hiddenAtT0=false`)!

### Round 4 Final Cut
- **PROMOTED:** `ch2-00-tacked-b` (`Tacked`), `ch2-bumper-a` (`Bumper`), `ch2-slipstream-a` (`Slipstream`), `ch2-clockwork-d` (`Clockwork` Exam).
- **REORDERED & DEMOTED:** Demoted `ch2-04-three-body` from `exam` → `exercise` and placed both `Three-Body` and `Hollow` cleanly ahead of `Clockwork`.
- **TRIMMED AS OPTIONAL FAT:** `ch2-offset-c` (*Offset*) — genuine puzzle (`nm=141`), trimmed solely to keep Ch. 2 at 9 crisp levels since `Turnabout` + `Three-Body` + `Clockwork` already teach `CLASH_HEAD_ON` thoroughly. Preserved in `swarm_candidates.json`.

---

## Chapter 3 — Hook & Turn (4 PoC + 21 Mined → 9 Final Levels)

### Round 2 Indictments
- **`ch3-02-mirror-corridor` (PoC) — DELETED:** Existing `WARN: naive=1` visual-fit collapse.
- **`ch3-02-counterturn-a/b/c` — ENTIRE SLOT REJECTED:** `a` smuggled an identical **`naive=1`** corner-clamped collapse (`B@[4,5]` locked `S2@[3,4]`, flanking targets locked `Plus@[2,3]`) past `solver_core.js` via `arrows=3 > targets=2`; `b` spiked to a 10-tick 4-arrow chain immediately after 4-tick *Tandem*; `c` cloned the `depth=6` Exam with `CLASH_PARALLEL`.
- **`ch3-hairpin-a/b/c` — ENTIRE SLOT REJECTED:** `a` bloated a 6-tick concept to 11 ticks with gratuitous T1–T2 fluff; `b` was 10-tick soup where dropping `S2B@[1,3]` solved 80% of the trace while `S2A@[0,2]` acted as a 1-cell exit extender; `c` was unreadable 14-tick pinball soup.
- **`ch3-pivot-a` & `ch3-pivot-c` — HARD REJECTED:** `pivot-a` suffered a blatant `naive=1` lock (0 degrees of freedom across all 4 arrows); `pivot-c` violated the Exam Constitution by sneaking an **untaught `P3` keyhole-plugging ambush** into the Chapter 3 Exam. (`ch3-pivot-b` was unanimously crowned a campaign highlight!)

### Round 3 Rebuilds
- **`ch3-02-counterturn-d/e/f`:** Delivered 3 clash-free `strictCCW` (`cwSols=0`) rebuilds. **`ch3-02-counterturn-d`** is a 0-wall symmetrical twin-`S2` jewel (4 ticks, `naive=5, nm=25`, both scraps load-bearing: lead `D(CW)` and `C(CCW)` exit early so trailing `B(CW)` and `A(CCW)` turn symmetrically rightward onto `[1,5]` and `[3,5]`).
- **`ch3-hairpin-d/e`:** Delivered crisp 7–8 tick 0-wall `strictCCW` rebuilds (`hairpin-d`: `Plus+S2, naive=28, nm=45, 7t`, both scraps load-bearing).

### Round 4 Final Cut
- **PROMOTED:** `ch3-00-left-hook-a` (`Left Hook`), `ch3-02-counterturn-d` (`Counterturn`), `ch3-stagger-b` (`Stagger`, keeping `P3` fresh for `Revolving`), `ch3-revolving-a` (`Revolving`), `ch3-mirrored-a` (`Mirrored`), `ch3-pivot-b` (`Pivot` Exam).
- **REORDERED & DEMOTED:** Placed `ch3-04-double-bounce` (*U-Turn*, `surprise`) as a crisp 4-tick mid-chapter Further Lesson ahead of the Switcheroo mini-arc (`Bank Shot` demoted to `exercise` → `Mirrored`) and `Pivot` Exam.
- **TRIMMED AS FAT:** `ch3-hairpin-d` — strong puzzle, trimmed to hit 9 tight levels because it shares the exact 0-wall CCW multi-statue `STATUE_BOUNCE + EARLY_FREEZE_STATUE + OVERLAP_REQUIRED` DNA with `Revolving`, whereas `Bank Shot` is an essential 2-arrow Switcheroo+CCW bridge warming up 3-arrow `Mirrored`.

---

## Chapter 4 — Optics (5 PoC + 20 Mined → 9 Final Levels)

### Round 2 Indictments
- **`ch4-05-chromatic-lock` (*Prism*, PoC) — INDICTED AS FAT:** Visual-fit coin flip (`BlueL3` `1/16` pinned, `Red2x2` `2/16` → `wakeAll=2/256`, `nm=6` with only `1` in `wakeWinSet`), totally outclassed by `ch4-spectrum-b`.
- **`ch4-filter-stop-a/b/c` — ENTIRE SLOT REJECTED:** `a` & `b` leaked `OPAQUE_POCKET_WAKE` *before* `Crossweave` (plus `b` edge-tip locked `RedT4_L` `1/15` on Row 0); `c` suffered a `wakeAll=1/225` bounding-box + row-4 collapse.
- **`ch4-umbra-a/b/c` — ENTIRE SLOT REJECTED/REVISED:** `a` pinned `Blue3x2` `1/15` with bloated `depth=8`; `c` used decoupled 1-step peg arrow `R1@[3,3]->[4,3]`; `b` pinned both 6-cell slabs to col 0 (`wakeAll=4/240`) with 50% dead board.
- **`ch4-iris-a/b`, `ch4-lens-a`, `ch4-spectrum-a/c` — REJECTED:** `iris-a` `Red2x3` `1/16` pinned (`uniqEnd=2`); `iris-b` `wakeExactWinSet=1/240` (`uniqEnd=1`); `lens-a` hid a silent T1 chain-block (`B1:T1:R1@[1,2]`) on a warmup; `spectrum-a` hid an untaught 3-body T1 chain-block (`B1:T1:K1@[3,3]`) + 8-tick `depth=9` soup; `spectrum-c` collapsed to `wakeAll=1/400` with a decoupled peg arrow.

### Round 3 Rebuilds
- **`ch4-filter-stop-d/e`:** Both delivered 0-wall, 0-overlap pure Red+Blue pre-`Crossweave` puzzles (`wakeWin=12, uniq=8`). **`-e`** uses 100% axis-neutral `RedPlus + Blue2x2` (`pin=4/12, 3/20`, `dodgeAllT=3`, `nm=37, 5t`), directly building on `Safelight`'s `SHARED_GEL_STATUE` via opposite-gel braking on `[1,3]` while avoiding `2×3` slab adjacency right before `Crossweave`.
- **`ch4-umbra-d/e/f`:** Unpinned interior opaque-pocket clashes (`wakeWin=12..15, nm=27..29, 3t`). **`-e`** uses pure Red+Blue (`RedT4 + Blue2x3`, `pin=4/16, 3/16`, `R1` brakes under Blue-only `[1,5]`), allowing clean pre-`Eclipse` placement! *(Director Audit fixed a stale intent string in `-e` that mislabeled lit `[0,2]` vs Blue-only `[1,5]`.)*

### Round 4 Final Cut
- **PURE `M_k → M_{k+1}` PROGRESSION:** `Safelight` → `Filter Stop (-e)` [0-overlap opposite-gel] → `Crossweave` [introduces `OPAQUE_POCKET_WAKE`] → `Umbra (-e)` [pure R+B opaque clash] → `Iris (-c)` [pure R+B colored `BlueP3` pupil] → `Eclipse` [introduces Charcoal `K1`!] → `Lens (-b)` [Switcheroo+`K1` warmup] → `Aperture` [demoted to `exercise`] → `Spectrum (-b)` [sole Ch. 4 6×6 Mastery Exam].
- **TRIMMED AS FAT:** `ch4-05-chromatic-lock` (*Prism*) → archived as `poc-ch4-05-chromatic-lock`.

---

## Chapter 5 — Double Blink (5 PoC + 20 Mined → 9 Final Levels)

### Round 2 Indictments
- **`ch5-shutter-a/b` — REJECTED VIA `S3` KEYHOLE ABLATION:** Replacing `P3` with solid `3×3` `S3` in Blink 2 independently proved **BOTH `a` and `b` still won (`2/2`)** — their Blink 2 keyholes were 100% cosmetic! Only **`ch5-shutter-c`** failed under both `B1_as_S3` and `B2_as_S3` (`OFF_BOARD`).
- **`ch5-windup-c` — REJECTED:** Cloned `Pendulum` (`CLASH_HEAD_ON + CLASH_PARALLEL`) with a kissing-arrow Blink-1 giveaway. Per-blink CCW ablation proved **`ch5-windup-b`** requires CCW in **BOTH** blinks (whereas runner-up `ch5-windup-a` still won if Blink 2 turned CW).
- **`ch5-carousel-a/b/c` — ENTIRE SLOT REJECTED:** `a` hid a silent chain-block (`B2:T1:B@[1,0]`) with `nm=6 (uniqEnd=2)`; `b` had a tiny 4-state kissing-arrow Blink 1; `c` had a static statue `B` and a brain-dead 1-tick Blink-2 drop (`C->[2,2]`).
- **`ch5-exposure-a/b/c` — ENTIRE SLOT REJECTED:** All 3 corner-locked an arrow to a `1/16` anchor (`K1@[4,4]`, `R1@[4,0]`, `B1@[0,4]`); `a` had only 3 non-noop Blink-1 states and `0` fresh near-misses; `b` & `c` had 0-event straight-walk Blink 1s and 94% decoupled junk near-misses (`nm=511/566`).

### Round 3 Rebuilds
- **`ch5-carousel-d/e/f`:** All 3 delivered 0-wall, 0-chain-block, all-3-move musical chairs with active bounces/clashes in both blinks! **`ch5-carousel-f`** (`T4`, `4+3t`, `exactWakeB1=2`) delivers literal 3-arrow slipstream musical chairs (`C` vacates `[1,3]` → `B` drafts *through* `[1,3]` onto `[0,2]` → `A` reclaims `[1,3]`) while introducing fresh `T4` geometry right after `Yield`'s `L3_TL`.
- **`ch5-exposure-d/e`:** Both delivered non-corner-locked `K1+R1+B1` compact-gel rebuilds (`exactWakeB1=6`, 100% fresh near-misses!). **`ch5-exposure-e`** (`RedT4+BlueT4_R`, `pin=[3,2], uniqB1=12, nm=37, uniq=6, fresh=37/37, 4+2t`) teaches **Separate Gels (Blink 1) → Stacked Gels (Blink 2: 3-color simultaneous vacate train + `SINGLE_GEL_BRAKE_BLACK` under Blue-only `[2,1]`)** — the exact mirror warmup to Grand Finale `Crosshair`'s Stack → Separate! *(Director Audit corrected a stale intent string in `-e` from Red-only to Blue-only `[2,1]`.)*

### Round 4 Final Cut
- **PROMOTED:** `ch5-waypoint-a` (`Waypoint`), `ch5-shutter-c` (`Shutter`), `ch5-windup-b` (`Windup`), `ch5-carousel-f` (`Carousel`), `ch5-exposure-e` (`Exposure`).
- **TRIMMED AS FAT:** `ch5-04-twin-hook-relay` (*Pendulum*) — thin feedback (`nm=4, uniqEnd=3`) and double-dipped on Double Blink + CCW after `Windup` already covered dual-essential CCW (`Crosshair` does not require `CLASH_PARALLEL`). Preserved as `poc-ch5-04-twin-hook-relay` for morning playtest!

---

## Borderline Calls Flagged for Morning Playtest

Every borderline alternate is live-playable in `?editor=1&candidate=<id>`:

1. **Ch. 1 `Relay` (`ch1-02-early-statue-b` vs `ch1-02-early-statue-c`):** Shipped `-b` (`S2+H2`, `nm=95`, zero consecutive `Plus+S2` after `Bystander`). Inspect `?editor=1&candidate=ch1-02-early-statue-c` if you prefer 100% axis-neutral `Plus+S2` with a 2-step runway (`naive=10, nm=27, 4t`).
2. **Ch. 2 Optional Trim `Offset` (`ch2-offset-c`):** Trimmed to hold Ch. 2 at 9 levels. Inspect `?editor=1&candidate=ch2-offset-c` — easily restored as Ch. 2 Slot 5 (between `Cadence` and `Bumper`) if you want a 2-arrow mid-chapter `CLASH_HEAD_ON` exercise.
3. **Ch. 3 Trim `Hairpin` (`ch3-hairpin-d`) vs `Bank Shot`:** Shipped `Bank Shot` to warm up Switcheroo+CCW before 3-arrow `Mirrored`. Inspect `?editor=1&candidate=ch3-hairpin-d` (`0 walls, Plus+S2, naive=28, nm=45, 7t`) if you'd like a 10th Ch. 3 level or want to swap.
4. **Ch. 4 `Filter Stop` (`ch4-filter-stop-e` vs `ch4-filter-stop-d`):** Shipped `-e` (`RedPlus+Blue2x2`, 5t, `SHARED_GEL_STATUE` callback). Inspect `?editor=1&candidate=ch4-filter-stop-d` for a snappier 3-tick **double** opposite-gel brake (`R1` on Blue `[1,3]` AND `B1` on Red `[1,4]`, `nm=42`).
5. **Ch. 5 `Pendulum` Trim (`poc-ch5-04-twin-hook-relay`):** Trimmed due to thin `nm=4 (uniqEnd=3)` and CCW overlap with `Windup`. Inspect `?editor=1&candidate=poc-ch5-04-twin-hook-relay` if you miss Blink-2 `CLASH_PARALLEL` in Ch. 5.
6. **Ch. 5 `Carousel` (`-f` vs `-e`) & `Exposure` (`-e` vs `-d`) & `Windup` (`-b` vs `-a`):** Shipped `-f` (`T4`, `exactWakeB1=2`, slipstream chairs), `-e` (Separate→Stack `SINGLE_GEL_BRAKE_BLACK`), and `-b` (dual-essential CCW boomerang). Strong alternates `?editor=1&candidate=ch5-carousel-e` (`S2` `3+3t` `CLASH_CONVERGE`), `?editor=1&candidate=ch5-exposure-d` (0-wall `STATUE_BOUNCE`), and `?editor=1&candidate=ch5-windup-a` (`uniqEnd=11`, all 3 move) are archived ready for 1-click comparison.
