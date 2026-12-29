# BLINK— Adversarial Swarm Debate Log: Ch. 1–5 Director's Cut & Chapter 6 (*Crucible*)

**Outcome:** Polished Chapters 1–5 from **45 → 48 levels** (3 human-playtest restores + anti-coverage-packing `Pivot` Exam rebuild) and built **Chapter 6: *Crucible*** (**10 pure Gold-tier mastery levels**, zero filler), shipping a **58-level campaign** (`src/levels/campaign.json`) verified at **58/58 `PASS`, `raw=1, eff=1`, 0 warnings** (`~2.9s` full verification). All **37** Round 1 & Round 3 candidates (including rejected and runner-up builds) are preserved with full verdicts and Critic notes in [`src/levels/swarm_candidates_ch6.json`](../src/levels/swarm_candidates_ch6.json) alongside the 86 Ch. 1–5 candidates in [`src/levels/swarm_candidates.json`](../src/levels/swarm_candidates.json), all inspectable live via `?editor=1&candidate=<id>`.

---

## Executive Summary of Swarm Trajectory (Rounds 1–3)

| Round | Role(s) | Scope & Key Outcome |
|---|---|---|
| **Part A Prep** | Director + Shared Evaluator | Restored `ch2-offset-c` → `ch2-06-offset` (*Offset*), `ch3-hairpin-d` → `ch3-07-hairpin` (*Hairpin*), and `ch5-carousel-e` → `ch5-11-turnstile` (*Turnstile*, slotted ahead of `Carousel` for clean `S2 → T4 → Exposure` escalation). Created shared Gold Formula ablation suite [`tools/gold_metrics.js`](../tools/gold_metrics.js). |
| **Round 1** | 4 Parallel Builder Miners | Wrote [`tools/mine_ch3_pivot.js`](../tools/mine_ch3_pivot.js), [`tools/mine_ch6_switcheroo.js`](../tools/mine_ch6_switcheroo.js), [`tools/mine_ch6_optics_keyhole.js`](../tools/mine_ch6_optics_keyhole.js), and [`tools/mine_ch6_double_blink.js`](../tools/mine_ch6_double_blink.js), surfacing **33 Gold-certified candidates** (3 per slot across `ch3-09-pivot` + Slots `6.1–6.10`). |
| **Round 2** | Adversarial Critic ("Coverage-Packing & Slop Assassin") | Audited all 33 candidates at coordinate-level resolution with per-Blink optical overlays, color-blind ablations (`winPlacementMonoWon` & `monoAll`), spin-in-place counts (`maxConsec`), wall/keyhole/CCW ablations, and `scrapSoloFreedom` / `b1ExactWake`. **Rejected Slot 6.2 (`Diopter`) outright** (all 3 R1 builds had 7 walls + 360°–450° wall-box spins), plus killed `ch6-refract-r1a` (`P3→S3` failure), `ch6-refract-r1c` (5-tick corner spin), `ch6-bifocal-r1b` (`monoAll=1`), and `ch6-darkroom-r1b` (1-tick Blink 1). |
| **Round 3** | Constructive Rebuild Miner & Director's Final Cut | Wrote [`tools/mine_r3_rebuilds.js`](../tools/mine_r3_rebuilds.js) to smash Slot 6.2 with 4 open 0–1 wall, zero-spin (`maxConsec=1`) 5×5 breakthroughs (`ch6-diopter-r3a` promoted: 1 wall, `|S|=23,940`, Depth 7, `monoAll=0`, `3×Red CCW + 1×Blue CW`), proved the outward-deflection `CLASH_PARALLEL` theorem for 2-scrap `Pivot` (`ch3-pivot-r1c` promoted), verified all 10 Chapter 6 slots earned pure Gold (zero padding cuts required), and ordered Ch. 6 cleanly into Grand Crucible Exam `Totality`. |

---

## Part A — Rebuilding `ch3-09-pivot` (*Pivot*, Ch. 3 Mastery Exam)

### Root Cause of Old *Pivot* Playtest Failure
Running [`tools/gold_metrics.js`](../tools/gold_metrics.js) on archived `ch3-09-pivot` (`Plus + S2`, `naive=3`) exposed the exact mathematical leak: `scrapSoloFreedom = [1, 4]` (`minScrapFreedom = 1`). Even though `wakeExactWinSet` was 27, the 5-cell `Plus` had **literally 1 legal placement** on the entire 6×6 board that covered `A, B, D` while dodging targets and bystander `C@[2,5]`. Human playtesters spotted the unique `Plus` fit immediately without simulating CW/CCW turns.

### Round 1 Candidates vs. Round 2/3 Analysis
| Candidate | Scraps | A/T | W | `|S|` (ms) | Naive | Wake | Solo / Cond Freedom | NM | Depth | Ticks | Events | Verdict |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|---:|---|---|
| `ch3-pivot-r1c` | **`S2 + T4`** | 3/2 | 2 | 500 (25ms) | **16** | **54** | **`[3,4]` / `[3,4]`** | **79** | **5** | 7 | `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `STATUE_BOUNCE`, `WALL_BOUNCE`, `OVERLAP_REQUIRED` | **SELECTED** |
| `ch3-pivot-r1a` | `T4 × 3` | 4/2 | 0 | 1,540 (254ms) | 24 | 120 | `[4,4,4]` / `[4,4,4]` | 169 | 5 | 6 | `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`, `OVERLAP_REQUIRED` | `RUNNER_UP` |
| `ch3-pivot-r1b` | `L4_1 × 3` | 4/2 | 1 | 1,540 (193ms) | 16 | 54 | `[3,4,3]` / `[3,4,3]` | 199 | 6 | 7 | All 6 Ch. 1–3 events | `RUNNER_UP` |

- **Round 3 Geometric Theorem (2-Scrap `CLASH_PARALLEL` Outward Deflection):** Constructive testing (`minePivot2ScrapR3`) proved why 2 compact scraps (`<= 4` cells each, `minScrapFreedom >= 3`, constraining `wokenCount <= 2`) cannot pair T1 `CLASH_PARALLEL` with `EARLY_FREEZE_STATUE` in `<= 8` ticks: after ANY CW/CCW head-on parallel clash, both arrows turn into parallel lanes with their respective turn-directions pointing **outward away from each other**, preventing either arrow from turning back into the other's lane without a multi-wall 180° loop (`>= 9` ticks).
- **Director's Final Cut:** Promoted **`ch3-pivot-r1c`** (`S2 + T4`, 2 walls both strictly load-bearing: `0` sols if either removed; `strictCCW` with 3 CCW turns; `0` silent chain-blocks; `naive=16, wake=54, solo=[3,4]`). Keeping bystander `C@[4,2]` CCW adds 27 extra tempting near-misses (`nm=79` vs `52` if `C=CW`) while `r1c` preserves Ch. 3's crisp 2-scrap tray rhythm. Both 3-scrap candidates (`r1a`, `r1b`) remain live in `?editor=1` for instant side-by-side playtesting.

---

## Part B — Chapter 6 (*Crucible*) Slot-by-Slot Adversarial Debate

### Slot 6.1 — `ch6-01-refract` (*Refract*, Switcheroo 5×6, 3 Arrows)
- **R2 Rejections:**
  - `ch6-refract-r1a` **REJECTED:** Used `RedP3` keyhole, but **failed `S3` ablation (`s3Sols = 1`)** because `Blue3x2` already covered the center pupil `[3,2]` — violating Gold Formula Rule 3.
  - `ch6-refract-r1c` **REJECTED:** `maxConsec = 5` — `B1` spun in place for **5 consecutive ticks** inside corner `[1,3]` before stepping once onto `[2,3]`.
- **Promoted Winner — `ch6-refract-r1b`:** **0 walls**, `Red3x2 + BluePlus`, `|S|=17,550 (269ms)`, **5 ticks**, **Depth 7**, `nm=50`, `monoAll=0`, `strictCCW (4 turns)`, `0` silent chain-blocks.
  - *Why it's pure Gold:* T1 parallel-clashes `K1` & `K2` inside the opaque pocket while `R1` steps into `[2,3]`; T2 brakes `K1` on Red-only `[2,2]` (`SINGLE_GEL_BRAKE_BLACK`) while `K2` and `R1` execute a **second perpendicular head-on clash**; T3 brakes `K2` on Blue-only `[1,4]` (second `SINGLE_GEL_BRAKE_BLACK`) while `R1` bounces CCW off early-frozen `K1` (`SHARED_GEL_STATUE`) back down to `[4,3]`.

### Slot 6.2 — `ch6-02-diopter` (*Diopter*, Switcheroo, 4 Arrows)
- **R2 Entire-Slot Indictment (`r1a/b/c` REJECTED):**
  - All 3 R1 candidates tried to force 4 mixed arrows (`3+1`) onto 6×6 under `65,000` states (`C(26,3)×23 = 59,800`), which combinatorially forced **7 walls** (`36 - 3 - 26 = 7`) and turned every board into a claustrophobic wall-spin box (`maxConsec = 4–5` — 360°–450° in-place spinning!, oversized 12-cell `4×3` gels, `1.4s` solve time).
- **R3 Constructive Breakthrough & Promoted Winner — `ch6-diopter-r3a`:**
  - Moving to open 5×5 (`Clockwork` meets `Aperture` geometry!) immediately unlocked 4 zero-spin (`maxConsec = 1`) 0–1 wall breakthroughs (`r3a/b/c/d`).
  - **`ch6-diopter-r3a`** (`RedPlus + BlueT4_L`, **1 load-bearing wall `[1,4]`**, `3×Red(<,CCW) + 1×Blue(>,CW)`, `|S|=23,940`, **6 ticks**, **Depth 7**, `nm=170`, `monoAll=0`, `maxConsec=1`): All **three identical Red CCW arrows** play completely distinct roles — `R1@[0,1]` is a pure lit frozen statue, `R3@[1,3]` parallel-clashes `B1@[1,2]` in the opaque pocket so both opposite-gel brake onto `[2,3]` and `[2,2]`, and `R2@[0,2]` weaves through BOTH vacated pocket cells (`[1,2] → [1,3]`) off early-frozen `B1` (`SHARED_GEL_STATUE`) and wall `[1,4]` into Blue-only `[0,3]` (**all 3 targets opposite-gel braked**!).
  - *Runner-up:* `ch6-diopter-r3d` (0-wall 5×5 `2+2`, 5t, Depth 5, `nm=406`, `monoAll=0`).

### Slot 6.3 — `ch6-03-bifocal` (*Bifocal*, Standard 6×6, Colored Keyhole + Compact Gel × CCW)
- **R2 Rejection:** `ch6-bifocal-r1b` **REJECTED** because `monoAll = 1` (color-blind search still found a monochrome win).
- **Promoted Winner — `ch6-bifocal-r1a`:** **0 walls**, `RedP3 + BlueT4_L`, 4A/2T, `|S|=320 (17ms)`, **5 ticks**, **Depth 5**, `nm=72`, `wakeExactWinSet=10`, `scrapSoloFreedom=[3,4]`, `s3Sols=0`, `strictCCW`, `monoAll=0`, **ALL 4 optical rules** (`OPAQUE_POCKET_WAKE`, `SHARED_GEL_STATUE`, `SINGLE_GEL_BRAKE_BLACK`, `OPPOSITE_GEL_BRAKE`).
  - *Signature "Aha!":* `BlueT4_L@[1,3]` pokes straight through `RedP3@[2,3]`'s center pupil `[3,4]`, converting the pupil into a **Blue-only chromatic brake** that stops `R1` on `[3,4]` (`s3Sols=0` because solid `Red3x3` would turn `[3,4]` opaque!).

### Slot 6.4 — `ch6-04-oculus` (*Oculus*, Standard 5×6, Single Colored `P3` × Double Blink)
- **Optical Boundary Note:** With a single movable colored `P3` and no second gel, `SHARED_GEL_STATUE` + selective color wake/freeze is the sole engine-possible optical rule. Critic verified `monoAll = 0` on `r1a` (opaque `P3` wakes Red statue `R1@[2,0]` in Blink 2 and fails!).
- **Promoted Winner — `ch6-oculus-r1a`:** 1 load-bearing wall, `BlueP3`, 4A/3T, `|S|=144 (1.9ms)`, **8 ticks (5+3)**, **Depth 5**, `uniqB1=6`, `b1Wake=2`, `nm=12 (100% fresh)`, **`b1AsS3=0 & b2AsS3=0`**, **`dualBlinkCCW (2,1)`**, `monoAll=0`. Blink 1 catches `B1` inside pupil `[1,4]` while `B3(CCW)` hairpin-bounces off wall `[2,5]` and early-frozen `B1`; Blink 2 catches `B2` inside pupil `[1,1]` while `B3` bounces CCW off Red statue `R1@[2,0]` under the Blue rim (`SHARED_GEL_STATUE`) onto `[3,1]`.

### Slot 6.5 — `ch6-05-revolver` (*Revolver*, Standard 5×6, Opaque `P3` × Double Blink × Vacate)
- **Promoted Winner — `ch6-revolver-r1a`:** **0 walls**, `P3`, 4A/3T (**all 4 arrows move**, pre-filled target `[3,2]`), `|S|=144 (2.5ms)`, **6 ticks (3+3)**, Depth 3, **`uniqB1=9/12`** (9 distinct wake subsets!), `nm=13 (85% fresh, 11 uniq)`, **`b1AsS3=0 & b2AsS3=0`**, `maxConsec=1`.
  - *Dual Keyhole Contrast:* In Blink 1, the center pupil `[2,3]` **catches** `C` while `B` vacates `[3,2] → [4,2]`; in Blink 2, the center pupil `[1,1]` **shields** excess `D@[1,1]` so `P3` can wake `A` to bounce off `C@[2,3]` and reclaim `[3,2]`!

### Slot 6.6 — `ch6-06-ricochet` (*Ricochet*, Standard 6×5, Compact Scrap × Double Blink × Dual-CCW)
- **Critic Check on `b1ExactWake = 1`:** Forensic inspection confirmed `distinctB1WakeSubsets = 6` (`uniqB1 = 8`) out of 15 legal `T4_D` placements — ample strategic ambiguity over which subset of arrows to wake first.
- **Promoted Winner — `ch6-ricochet-r1a`:** 1 load-bearing wall `[2,1]`, `T4_D`, 4A/2T (all 4 CCW), `|S|=225 (3.5ms)`, **8 ticks (3+5)**, **Depth 6**, `uniqB1=8`, `nm=19 (84% fresh, 11 uniq)`, **`dualBlinkCCW (2,5)`**. Blink 1 stages `A` via `CLASH_CONVERGE`; Blink 2 chains a simultaneous `CLASH_HEAD_ON` (`A` vs `B`) + `WALL_BOUNCE` (`D` off `[2,1]`), flipping `A` 180° onto `[3,2]` while `B` slipstreams behind `D` to hook CCW off early-frozen `D@[1,4]` onto `[0,3]`.
  - *Crisp 0-wall runner-up:* `ch6-ricochet-r1c` (`L3_TL`, 5t, `100%` fresh, `uniqNm=12`).

### Slot 6.7 — `ch6-07-chroma` (*Chroma*, Standard 5×5, Double Blink × Optics × Dual-CCW)
- **Optics Authenticity Audit:** Verified `winPlacementMonoWon = false` (`OFF_BOARD`, `0/3` targets) across all three candidates — genuine subtractive optics.
- **Promoted Winner — `ch6-chroma-r1b`:** **0 walls**, `RedT4 + BlueT4_D`, 3A/3T, `|S|=20,736 (40ms)`, **7 ticks (3+4)**, **Depth 7**, `uniqB1=13`, **`b1Wake=9`**, **`scrapB1Free=[3,3]`**, `nm=474 (96% fresh)`, **`dualBlinkCCW (1,2)`**, 3 optical rules (`OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`, `OPPOSITE_GEL_BRAKE`). Blink 2 triggers a `CLASH_CONVERGE` **directly on target `[2,3]`** that scatters `K1` and `B1` to the other two targets, setting up `R1` to bounce CCW off early-frozen `B1` onto Blue-only `[2,3]`.

### Slot 6.8 — `ch6-08-parallax` (*Parallax*, Standard 5×5, Split-Gel Brake ↔ Pocket `CLASH_PARALLEL`)
- **Cross-Slot Deduplication Check:** Critic flagged that `ch6-parallax-r1a` reused `RedT4 + BlueT4_D` (identical to `Chroma`) and had `scrapB1Free = [1,1]`.
- **Promoted Winner — `ch6-parallax-r1b`:** 1 load-bearing wall `[1,3]`, **`RedT4 + Blue1x3`** (fresh strip geometry!), 3A/3T, `|S|=32,400 (34ms)`, **5 ticks (3+2)**, **Depth 7**, `uniqB1=8`, **`b1Wake=6`**, `scrapB1Free=[3,2]`, `nm=275 (83% fresh)`, **`monoAll=0`**, **`dualBlinkCCW (2,1)`**. Blink 1 uses **zero-overlap split gels** so `B1` bounces off `[1,3]` and laser-brakes on Red-only `[2,1]` (`OPPOSITE_GEL_BRAKE`) nose-to-nose against Charcoal `K1@[2,0]`; Blink 2 stacks `Blue1x3` onto `RedT4` to pocket-wake `K1` and `B1` into a side-by-side downward `CLASH_PARALLEL` onto `[3,0]` & `[3,1]`.

### Slot 6.9 — `ch6-09-darkroom` (*Darkroom*, Standard 5×5, Colored Keyhole + Contrasting Strip × Double Blink)
- **R2 Rejection:** `ch6-darkroom-r1b` **REJECTED** (1-tick Blink 1, `scrapB1Free=[2,1]`).
- **Promoted Winner — `ch6-darkroom-r1a`:** **0 walls**, `BlueP3 + RedH3`, **`|S|=18,225 (40ms)`**, 4A/3T, **7 ticks (3+4)**, **Depth 7**, **ALL 4 optical rules**, **`monoAll=0`**, **`b1AsS3=0 & b2AsS3=0`**, `uniqB1=13`, `b1Wake=6`, **`nm=100 (100% fresh)`**, `maxConsec=1`. Blink 1 brakes `K1` on Blue-only `[4,1]` and bounces `B2` (`SHARED_GEL_STATUE`) into lit center pupil `[3,2]`; Blink 2 shifts `BlueP3` up so its pupil sits on `[2,2]`, vacating `B2` from `[3,2] → [2,2]` while `R1` crosses `[3,2]` to opposite-gel brake on Blue-only `[3,3]`.

### Slot 6.10 — `ch6-10-totality` (*Totality*, Grand Crucible Exam, Standard 5×5)
- **Three-Way Titan Finale:** All three R1 candidates (`r1a`, `r1b`, `r1c`) passed every Gold gate (`Depth 8–9`, `100%` fresh, `dualBlinkCCW`, `< 67ms`).
- **Promoted Winner — `ch6-totality-r1b`:** 1 load-bearing wall `[2,1]`, `RedPlus + BlueT4`, 4A/3T, **`|S|=11,664 (52ms)`**, **8 ticks (3+5)**, **Depth 9**, **ALL 4 optical rules**, **`monoAll=0`**, **`uniqB1=23`**, `b1Wake=6`, `scrapB1Free=[3,2]`, **`nm=43 (100% fresh)`**, **`dualBlinkCCW (1,2)`**.
  - *Why it wins the crown:* Blink 1 pocket-wakes `K1(CCW)` to bounce off lit `R1` onto Red-only `[2,4]` (`SINGLE_GEL_BRAKE_BLACK`); Blink 2 wakes `R1` plus twin identical Blue CCW arrows `B1, B2` so `B1` wall-bounces into a `CLASH_CONVERGE` with `R1` (shooting `B1` to `[0,1]`) while excess `B2` opposite-gel brakes on Red-only `[2,3]` to become an `EARLY_FREEZE + SHARED_GEL_STATUE` that sends `R1` down onto `[4,2]`.
  - *Hall-of-Fame runner-ups preserved in `?editor=1`:* `ch6-totality-r1a` (0-wall 3A/3T Depth 9, `nm=179`, `26ms`) and `ch6-totality-r1c` (0-wall 4A/3T `b1Wake=12`, Depth 8, `66ms`).

---

## Final Trimming Decision (Zero Padding Required)
Every one of the 10 Chapter 6 slots passed all 5 automated Gold Formula gates (`raw=1, eff=1`, `0 warnings`, `5–8` ticks, `0` decorative walls, `0` silent chain-blocks, `0` coverage-packing leaks, strict keyhole/CCW/optical ablations) with zero mechanical duplication across slots. All **10** ship in Chapter 6 (*Crucible*), bringing the campaign to **58/58 PASS** in `~2.9s`.
