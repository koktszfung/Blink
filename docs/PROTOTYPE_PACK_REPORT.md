# BLINK— Edge Walls & First Expansion Prototype Pack Report

**Branch:** `feat/edge-walls-prototypes` (unmerged; `main` untouched; Cloud Run untouched)
**Prototype File:** `src/levels/expansion_prototypes.json` (20 solver-verified candidates across 7 slots; 7 `★` #1 picks)

---

## 1. Engineering, Campaign & Browser QA Confirmation

- **Existing 58-Level Campaign Invariant:** `node tools/verify_levels.js --report` → **58 / 58 PASS** (`raw = 1`, `effective = 1`, `0 warnings`). `git diff -- src/levels/campaign.json` is **empty**, and `docs/CRITIQUE_REPORT.md` is unchanged.
- **Expansion Prototype Verification:** `node tools/verify_levels.js --file src/levels/expansion_prototypes.json` → **20 / 20 PASS** (`raw = 1`, `effective = 1`, `0 warnings`).
- **Automated Unit Tests:** `npm test` → **18 / 18 PASS** (12 existing engine/solver tests + 6 new `test/edge_walls.test.js` tests covering back-to-back edge bounce without `CLASH_HEAD_ON`, chain-block vs. non-convergence across an edge wall, outer perimeter bounce vs. `OFF_BOARD`, sealed `3×3` box `offBoardCount === 0`, and `auditInternalEdgeWalls`).
- **Browser QA (`390×844` Mobile & `1366×768` Desktop):** **0 console errors, 0 page errors.**
  - **Ribbon (`proto-r2-01-tintgate`, `2×7`):** Zero horizontal overflow (`390×844` exact), mobile cell size **`50.57px`** (`>= 46px`), desktop **`66.57px`**, crisp H+V dividers, clean labels (`Red 2×2`, `Blue 1×3`), `0px` scrap flush delta, **`0px` `pointerdown` pickup jump**, and `#svgEdgeWalls` untouched during `pointermove`.
  - **Extreme Symmetry (`proto-s1-01-chiral`, `4×4`):** Clean LR symmetry (`88px` mobile / `92px` desktop cells); vertical edge walls remain crisp and legible above placed `Plus` scrap.
  - **Clockwork Box (`proto-b1-01-watchbox`, `3×3` Sealed Double-Blink):** Bold unclipped sealed frame (`.is-sealed-box`), tasteful `92px` desktop cells, **`0px` `pointerdown` jump**, zero timeline/scrubber UI. Verified exact action-bar flow: `Blink 1/2` + `Reset` → after Blink 1: `Blink 2/2` + `Rewind` + `Reset` → dragging a scrap never triggers rewind → after Blink 2: `Rewind` + `Reset` → `Rewind` steps back 1 Blink while keeping placed scraps → `Reset` clears board cleanly.
  - **Editor (`?editor=1&candidate=proto-b3-01-escapement`):** `Expansion Prototypes (20)` picker loaded, `Edge Wall` toggle (`17 → 18`), `Clear Edges` (`0`), `Seal Box` (`16` perimeter edges), and `1–7` grid resize (`4×4 → 2×7`, auto-pruning out-of-bounds items) all passed cleanly.

---

## 2. Prototype Pack Summary Table (All 20 Candidates)

*(★ = #1 Recommended Pick for the 7-level playable pack. Mode labels distinguish monochrome `standard`, `optics` standard, and `switcheroo`. `S2` note: for standard boards with identical-shape Red & Blue gels, global Red+Blue swap is isomorphic; `gelSwap:fail` confirms swapping the two gels in-place breaks the winning placement and `opaq:0` confirms optical rules are strictly required.)*

| ID | Slot | Title | Grid | Mode/Blinks | Raw/Eff | \|S\| | Ticks | NearMiss | Loops | OffBoard | PerimSides | Depth | Ablations | Events | Link |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---|---:|---|---|---|
| `proto-r1-01-sluice` | ★ **R1** | **Sluice** | 2×6 | standard/B1 | 1/1 | 40 | 5 | 13 | 0 | 15 | - | 5 | CCW→CW:0, intEdge:2LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-r1-01-sluice) / [edit](http://localhost:8080/?editor=1&candidate=proto-r1-01-sluice) |
| `proto-r1-02-canal` | **R1** | **Canal** | 2×6 | standard/B1 | 1/1 | 50 | 5 | 12 | 0 | 26 | - | 3 | intEdge:2LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE | [play](http://localhost:8080/?candidate=proto-r1-02-canal) / [edit](http://localhost:8080/?editor=1&candidate=proto-r1-02-canal) |
| `proto-r1-03-spillway` | **R1** | **Spillway** | 2×6 | standard/B1 | 1/1 | 40 | 9 | 4 | 0 | 35 | - | 5 | CCW→CW:0, intEdge:2LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-r1-03-spillway) / [edit](http://localhost:8080/?editor=1&candidate=proto-r1-03-spillway) |
| `proto-r2-01-tintgate` | ★ **R2** | **Tintgate** | 2×7 | optics/B1 | 1/1 | 60 | 5 | 17 | 0 | 2 | - | 5 | opaq:0, intEdge:2LB | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-r2-01-tintgate) / [edit](http://localhost:8080/?editor=1&candidate=proto-r2-01-tintgate) |
| `proto-r2-02-prismway` | **R2** | **Prismway** | 2×7 | optics/B1 | 1/1 | 80 | 5 | 16 | 0 | 13 | - | 5 | opaq:0, intEdge:3LB | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-r2-02-prismway) / [edit](http://localhost:8080/?editor=1&candidate=proto-r2-02-prismway) |
| `proto-r2-03-velvet` | **R2** | **Velvet** | 2×6 | optics/B1 | 1/1 | 40 | 7 | 2 | 0 | 8 | - | 7 | opaq:0, intEdge:2LB | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, SINGLE_GEL_BRAKE_BLACK, STATUE_BOUNCE, EARLY_FREEZE_STATUE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-r2-03-velvet) / [edit](http://localhost:8080/?editor=1&candidate=proto-r2-03-velvet) |
| `proto-s1-01-chiral` | ★ **S1** | **Chiral** | 4×4 | standard/B1 | 1/1 | 48 | 5 | 7 | 0 | 40 | - | 6 | sym:LR, CCW→CW:0, intEdge:2LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-s1-01-chiral) / [edit](http://localhost:8080/?editor=1&candidate=proto-s1-01-chiral) |
| `proto-s1-02-bilateral` | **S1** | **Bilateral** | 5×5 | standard/B1 | 1/1 | 180 | 7 | 35 | 0 | 59 | - | 4 | sym:TB, CCW→CW:0, P3→S3:0, intEdge:2LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-s1-02-bilateral) / [edit](http://localhost:8080/?editor=1&candidate=proto-s1-02-bilateral) |
| `proto-s2-01-antipode` | ★ **S2** | **Antipode** | 4×5 | optics/B1 | 1/1 | 64 | 6 | 12 | 0 | 19 | - | 5 | sym:ROT180, opaq:0, gelSwap:fail | OPAQUE_POCKET_WAKE, STATUE_BOUNCE, SHARED_GEL_STATUE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-s2-01-antipode) / [edit](http://localhost:8080/?editor=1&candidate=proto-s2-01-antipode) |
| `proto-s2-02-dichroic` | **S2** | **Dichroic** | 4×5 | optics/B1 | 1/1 | 81 | 5 | 4 | 0 | 27 | - | 6 | sym:TB, opaq:0, gelSwap:fail | OPAQUE_POCKET_WAKE, STATUE_BOUNCE, SHARED_GEL_STATUE, EARLY_FREEZE_STATUE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-s2-02-dichroic) / [edit](http://localhost:8080/?editor=1&candidate=proto-s2-02-dichroic) |
| `proto-s2-03-inversion` | **S2** | **Inversion** | 4×5 | optics/B1 | 1/1 | 81 | 5 | 16 | 0 | 2 | - | 3 | sym:ROT180, opaq:0, gelSwap:fail | STATUE_BOUNCE, OPAQUE_POCKET_WAKE, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-s2-03-inversion) / [edit](http://localhost:8080/?editor=1&candidate=proto-s2-03-inversion) |
| `proto-b1-01-watchbox` | ★ **B1** | **Watchbox** | 3×3 | standard/B2 | 1/1 | 324 | 8 | 47 | 35 | 0 | 3(TRL) | 7 | CCW→CW:0, 1B:0,uB1:8 | EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | [play](http://localhost:8080/?candidate=proto-b1-01-watchbox) / [edit](http://localhost:8080/?editor=1&candidate=proto-b1-01-watchbox) |
| `proto-b1-02-mainspring` | **B1** | **Mainspring** | 3×3 | switcheroo/B1 | 1/1 | 120 | 8 | 49 | 4 | 0 | 2(RL) | 7 | CCW→CW:0 | CLASH_HEAD_ON, CLASH_PARALLEL, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE | [play](http://localhost:8080/?candidate=proto-b1-02-mainspring) / [edit](http://localhost:8080/?editor=1&candidate=proto-b1-02-mainspring) |
| `proto-b1-03-fourwall` | **B1** | **Fourwall** | 3×3 | standard/B2 | 1/1 | 576 | 7 | 122 | 3 | 0 | 4(TRBL) | 5 | CCW→CW:0, 1B:0,uB1:8 | EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | [play](http://localhost:8080/?candidate=proto-b1-03-fourwall) / [edit](http://localhost:8080/?editor=1&candidate=proto-b1-03-fourwall) |
| `proto-b2-01-darkbox` | ★ **B2** | **Darkbox** | 4×4 | sw-optics/B1 | 1/1 | 1716 | 6 | 113 | 5 | 0 | 2(RB) | 9 | opaq:0 | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, CLASH_CONVERGE, CLASH_HEAD_ON, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SINGLE_GEL_BRAKE_BLACK | [play](http://localhost:8080/?candidate=proto-b2-01-darkbox) / [edit](http://localhost:8080/?editor=1&candidate=proto-b2-01-darkbox) |
| `proto-b2-02-camera` | **B2** | **Camera** | 4×4 | optics/B1 | 1/1 | 64 | 5 | 14 | 1 | 0 | 2(TR) | 7 | opaq:0 | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, SINGLE_GEL_BRAKE_BLACK, OVERLAP_REQUIRED | [play](http://localhost:8080/?candidate=proto-b2-02-camera) / [edit](http://localhost:8080/?editor=1&candidate=proto-b2-02-camera) |
| `proto-b2-03-pinhole` | **B2** | **Pinhole** | 4×4 | sw-optics/B1 | 1/1 | 2184 | 8 | 256 | 6 | 0 | 2(BL) | 7 | opaq:0 | OPAQUE_POCKET_WAKE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, CLASH_CONVERGE, SINGLE_GEL_BRAKE_BLACK | [play](http://localhost:8080/?candidate=proto-b2-03-pinhole) / [edit](http://localhost:8080/?editor=1&candidate=proto-b2-03-pinhole) |
| `proto-b3-01-escapement` | ★ **B3** | **Escapement** | 4×4 | standard/B2 | 1/1 | 5184 | 9 | 484 | 135 | 0 | 2(RB) | 5 | CCW→CW:0, 1B:0,uB1:9, intEdge:1LB | EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | [play](http://localhost:8080/?candidate=proto-b3-01-escapement) / [edit](http://localhost:8080/?editor=1&candidate=proto-b3-01-escapement) |
| `proto-b3-02-baffle` | **B3** | **Baffle** | 4×4 | switcheroo/B1 | 1/1 | 1716 | 8 | 291 | 90 | 0 | 2(TR) | 5 | CCW→CW:0, intEdge:1LB | EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, PERIMETER_WALL_BOUNCE | [play](http://localhost:8080/?candidate=proto-b3-02-baffle) / [edit](http://localhost:8080/?editor=1&candidate=proto-b3-02-baffle) |
| `proto-b3-03-ratchet` | **B3** | **Ratchet** | 4×4 | switcheroo/B1 | 1/1 | 1716 | 8 | 168 | 15 | 0 | 2(BL) | 4 | CCW→CW:0, intEdge:1LB | CLASH_CONVERGE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE | [play](http://localhost:8080/?candidate=proto-b3-03-ratchet) / [edit](http://localhost:8080/?editor=1&candidate=proto-b3-03-ratchet) |

---

## 3. Slot Deep-Dives (#1 Recommended Picks & Close Runner-Ups)

*(Legend: `^`/`>`/`v`/`<` = CW arrow; `'` suffix = CCW arrow; `R`/`B` prefix = Red/Blue arrow; `O` = target; `#` = cell wall; `X`/`r`/`b` = pinned opaque/red/blue shadow in Switcheroo; `─`/`│` = thin edge walls.)*

### R1 — Sluice (`proto-r1-01-sluice`, #1 Recommended)
- **Specs:** `2×6` · `standard/B1` · `raw=1, eff=1` · `|S|=40` · `5 ticks` · `nearMiss=13` · `loops=0` · `offBoard=15` · `depth=5`
- **Ablations:** CCW→CW:0, intEdge:2LB
- **Scraps:** Z-Scrap, 1×2 Strip
- **Winning Placement:** Z-Scrap @[0,1], 1×2 Strip @[1,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-r1-01-sluice` · Editor: `http://localhost:8080/?editor=1&candidate=proto-r1-01-sluice`

```text

0:   .   .   .   <'  O   .
           ╶───────╴
1:   .   ^   .   ^   O   .

```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [0,1]; B turns U→R; C → [0,2] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T2:** B → [1,4]; C turns L→D — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T3:** C turns D→R — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T4:** C → [0,3]
- **T5:** C → [0,4]

---

### R1 — Canal (`proto-r1-02-canal`, Close Runner-Up (#2))
- **Specs:** `2×6` · `standard/B1` · `raw=1, eff=1` · `|S|=50` · `5 ticks` · `nearMiss=12` · `loops=0` · `offBoard=26` · `depth=3`
- **Ablations:** intEdge:2LB
- **Scraps:** 1×2 Strip, L-Scrap
- **Winning Placement:** 1×2 Strip @[1,0], L-Scrap @[0,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-r1-02-canal` · Editor: `http://localhost:8080/?editor=1&candidate=proto-r1-02-canal`

```text

0:   .   O   .   >   v   .
   ╶───╴       ╶───╴
1:   ^   ^   .   .   O   .

```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [0,1]; B turns U→R; C turns R→D — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `STATUE_BOUNCE`
- **T2:** B → [1,1]; C turns D→L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T3:** B → [1,2]; C → [0,2]
- **T4:** B → [1,3]
- **T5:** B → [1,4]

---

### R2 — Tintgate (`proto-r2-01-tintgate`, #1 Recommended)
- **Specs:** `2×7` · `optics/B1` · `raw=1, eff=1` · `|S|=60` · `5 ticks` · `nearMiss=17` · `loops=0` · `offBoard=2` · `depth=5` · **Optical Mechs (3):** OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK, OPPOSITE_GEL_BRAKE
- **Ablations:** opaq:0, intEdge:2LB
- **Scraps:** Red 2×2 Gel, Blue 1×3 Gel
- **Winning Placement:** Red 2×2 Gel @[0,2], Blue 1×3 Gel @[1,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-r2-01-tintgate` · Editor: `http://localhost:8080/?editor=1&candidate=proto-r2-01-tintgate`

```text

0:   .   .   R>  O   O   .   .
           ┌───╴
1:   .   . │ .   <   B<  .   .
           ╵
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [1,2]; B → [0,3]; C → [1,3] — `OPAQUE_POCKET_WAKE`
- **T2:** A turns L→U; B → [0,4]; C turns L→U — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T3:** A turns U→R; C → [0,3] — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T4:** A → [1,3] — `OPAQUE_POCKET_WAKE`
- **T5:** A → [1,4] — `OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`

---

### R2 — Prismway (`proto-r2-02-prismway`, Close Runner-Up (#2))
- **Specs:** `2×7` · `optics/B1` · `raw=1, eff=1` · `|S|=80` · `5 ticks` · `nearMiss=16` · `loops=0` · `offBoard=13` · `depth=5` · **Optical Mechs (2):** OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK
- **Ablations:** opaq:0, intEdge:3LB
- **Scraps:** Red 1×4 Gel, Blue 1×3 Gel
- **Winning Placement:** Red 1×4 Gel @[0,2], Blue 1×3 Gel @[0,1]
- **Playtest:** `http://localhost:8080/?candidate=proto-r2-02-prismway` · Editor: `http://localhost:8080/?editor=1&candidate=proto-r2-02-prismway`

```text
                   ╷
0:   O   Bv  >   . │ .   Rv  .
       ╶───╴   ╶───┘
1:   .   .   .   .   .   O   .

```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [0,3]; B → [1,5]; C turns D→L — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T2:** A turns R→D; C → [0,0] — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T3:** A turns D→L — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T4:** A → [0,2] — `OPAQUE_POCKET_WAKE`
- **T5:** A → [0,1] — `OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`

---

### S1 — Chiral (`proto-s1-01-chiral`, #1 Recommended)
- **Specs:** `4×4` · `standard/B1` · `raw=1, eff=1` · `|S|=48` · `5 ticks` · `nearMiss=7` · `loops=0` · `offBoard=40` · `depth=6` · **Symmetry:** LR
- **Ablations:** sym:LR, CCW→CW:0, intEdge:2LB
- **Scraps:** Plus, 2×1 Strip
- **Winning Placement:** Plus @[1,1], 2×1 Strip @[1,1]
- **Playtest:** `http://localhost:8080/?candidate=proto-s1-01-chiral` · Editor: `http://localhost:8080/?editor=1&candidate=proto-s1-01-chiral`

```text

0:   .   O   O   .

1:   .   .   .   .
       ╷       ╷
2:   . │ <'  > │ .
       ╵       ╵
3:   .   >   <   .

```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A turns R→D; B turns L→D; C turns L→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `STATUE_BOUNCE`
- **T2:** A turns D→L; B turns D→R; C turns U→R — `STATUE_BOUNCE`, `CLASH_HEAD_ON`
- **T3:** A turns L→U; B turns R→U; C → [3,3] — `CLASH_HEAD_ON`, `CLASH_PARALLEL`
- **T4:** A → [1,2]; B → [1,1]
- **T5:** A → [0,2]; B → [0,1]

---

### S1 — Bilateral (`proto-s1-02-bilateral`, Close Runner-Up (#2))
- **Specs:** `5×5` · `standard/B1` · `raw=1, eff=1` · `|S|=180` · `7 ticks` · `nearMiss=35` · `loops=0` · `offBoard=59` · `depth=4` · **Symmetry:** TB
- **Ablations:** sym:TB, CCW→CW:0, P3→S3:0, intEdge:2LB
- **Scraps:** Keyhole (P3), 2×1 Strip
- **Winning Placement:** Keyhole (P3) @[1,0], 2×1 Strip @[0,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-s1-02-bilateral` · Editor: `http://localhost:8080/?editor=1&candidate=proto-s1-02-bilateral`

```text

0:   .   O   v   .   .
       ╷
1:   . │ .   <   .   .
       ╵
2:   .   O   .   .   .
       ╷
3:   . │ .   <'  .   .
       ╵
4:   .   O   ^   .   .

```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [1,1]; B → [3,1]; C → [1,2]
- **T2:** A turns L→U; B turns L→D; C → [2,2] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T3:** A → [0,1]; B → [4,1]; C → [3,2]
- **T4:** C turns D→L — `STATUE_BOUNCE`
- **T5:** C → [3,1]
- **T6:** C turns L→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T7:** C → [2,1]

---

### S2 — Antipode (`proto-s2-01-antipode`, #1 Recommended)
- **Specs:** `4×5` · `optics/B1` · `raw=1, eff=1` · `|S|=64` · `6 ticks` · `nearMiss=12` · `loops=0` · `offBoard=19` · `depth=5` · **Symmetry:** ROT180 · **Optical Mechs (3):** OPAQUE_POCKET_WAKE, SHARED_GEL_STATUE, OPPOSITE_GEL_BRAKE
- **Ablations:** sym:ROT180, opaq:0, gelSwap:fail
- **Scraps:** Red 3×2 Gel, Blue 3×2 Gel
- **Winning Placement:** Red 3×2 Gel @[1,2], Blue 3×2 Gel @[0,1]
- **Playtest:** `http://localhost:8080/?candidate=proto-s2-01-antipode` · Editor: `http://localhost:8080/?editor=1&candidate=proto-s2-01-antipode`

```text
0: .   .   O   .   .  
1: .   v   R>  .   #  
2: #   .   B<  ^   .  
3: .   .   O   .   .  
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** R1 → [1,3]; B1 → [2,1] — `OPAQUE_POCKET_WAKE`
- **T2:** R1 turns R→D; B1 turns L→U — `WALL_BOUNCE`
- **T3:** R1 turns D→L; B1 turns U→R — `STATUE_BOUNCE`, `SHARED_GEL_STATUE`
- **T4:** R1 → [1,2]; B1 → [2,2]
- **T5:** R1 turns L→U; B1 turns R→D — `OPAQUE_POCKET_WAKE`, `STATUE_BOUNCE`
- **T6:** R1 → [0,2]; B1 → [3,2] — `OPAQUE_POCKET_WAKE`

---

### S2 — Dichroic (`proto-s2-02-dichroic`, Close Runner-Up (#2))
- **Specs:** `4×5` · `optics/B1` · `raw=1, eff=1` · `|S|=81` · `5 ticks` · `nearMiss=4` · `loops=0` · `offBoard=27` · `depth=6` · **Symmetry:** TB · **Optical Mechs (4):** OPAQUE_POCKET_WAKE, SHARED_GEL_STATUE, SINGLE_GEL_BRAKE_BLACK, OPPOSITE_GEL_BRAKE
- **Ablations:** sym:TB, opaq:0, gelSwap:fail
- **Scraps:** Red 2×3 Gel, Blue 2×3 Gel
- **Winning Placement:** Red 2×3 Gel @[1,2], Blue 2×3 Gel @[1,1]
- **Playtest:** `http://localhost:8080/?candidate=proto-s2-02-dichroic` · Editor: `http://localhost:8080/?editor=1&candidate=proto-s2-02-dichroic`

```text
0: .   .   .   .   .  
1: .   O   .   >   Rv 
2: .   O   .   >   B^ 
3: .   .   .   .   .  
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** R1 turns D→L; K3 turns R→D; K4 turns R→D — `OPAQUE_POCKET_WAKE`, `STATUE_BOUNCE`, `SHARED_GEL_STATUE`
- **T2:** R1 → [1,3]; K3 → [3,3]; K4 → [2,3] — `OPAQUE_POCKET_WAKE`
- **T3:** R1 → [1,2]; K4 turns D→L — `OPAQUE_POCKET_WAKE`, `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T4:** R1 → [1,1]; K4 → [2,2] — `OPAQUE_POCKET_WAKE`
- **T5:** K4 → [2,1] — `OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`

---

### B1 — Watchbox (`proto-b1-01-watchbox`, #1 Recommended)
- **Specs:** `3×3` · `standard/B2` · `raw=1, eff=1` · `|S|=324` · `8 ticks` · `nearMiss=47` · `loops=35` · `offBoard=0` · `depth=7`
- **Ablations:** CCW→CW:0, 1B:0,uB1:8
- **Scraps:** 1×3 Strip, 2×1 Strip
- **Winning Placement:** Blink 1: 1×3 Strip @[0,0], 2×1 Strip @[1,0]  →  Blink 2: 1×3 Strip @[1,0], 2×1 Strip @[0,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-b1-01-watchbox` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b1-01-watchbox`

```text
   ┌───────────┐
0: │ v'  O   . │
   │           │
1: │ .   .   . │
   │           │
2: │ <   O   . │
   └───────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **B1·T1:** A turns L→U; B → [1,0] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **B1·T2:** A turns U→R; B turns D→R — `CLASH_HEAD_ON`, `CLASH_PARALLEL`
- **B1·T3:** A → [2,1]; B → [1,1]
- **B2·T1:** B → [1,2]
- **B2·T2:** B turns R→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **B2·T3:** B → [0,2]
- **B2·T4:** B turns U→L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **B2·T5:** B → [0,1]

---

### B1 — Mainspring (`proto-b1-02-mainspring`, Close Runner-Up (#2))
- **Specs:** `3×3` · `switcheroo/B1` · `raw=1, eff=1` · `|S|=120` · `8 ticks` · `nearMiss=49` · `loops=4` · `offBoard=0` · `depth=7`
- **Ablations:** CCW→CW:0
- **Scraps:** T-Scrap (pinned @[0,0])
- **Tray Arrows:** A1(D, CW), A2(D, CCW), A3(U, CW)
- **Winning Placement:** A1(D/CW)@[1,2], A2(D/CCW)@[0,1], A3(U/CW)@[1,1]
- **Playtest:** `http://localhost:8080/?candidate=proto-b1-02-mainspring` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b1-02-mainspring`

```text
   ┌───────────┐
0: │ O   X   O │
   │           │
1: │ X   X   X │
   │           │
2: │ .   .   O │
   └───────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A1 → [2,2]; A2 turns D→R; A3 turns U→R — `CLASH_HEAD_ON`, `CLASH_PARALLEL`
- **T2:** A2 → [0,2]; A3 → [1,2]
- **T3:** A3 turns R→D — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T4:** A3 turns D→L — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T5:** A3 → [1,1]
- **T6:** A3 → [1,0]
- **T7:** A3 turns L→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T8:** A3 → [0,0]

---

### B2 — Darkbox (`proto-b2-01-darkbox`, #1 Recommended)
- **Specs:** `4×4` · `sw-optics/B1` · `raw=1, eff=1` · `|S|=1716` · `6 ticks` · `nearMiss=113` · `loops=5` · `offBoard=0` · `depth=9` · **Optical Mechs (2):** OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK
- **Ablations:** opaq:0
- **Scraps:** Red T-Gel (pinned @[2,1]), Blue 2×2 Gel (pinned @[2,2])
- **Tray Arrows:** A1(L, CW), A2(red D, CW), A3(blue R, CW)
- **Winning Placement:** A1(L/CW)@[3,3], A2(red D/CW)@[2,2], A3(blue R/CW)@[2,3]
- **Playtest:** `http://localhost:8080/?candidate=proto-b2-01-darkbox` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b2-01-darkbox`

```text
   ┌───────────────┐
0: │ .   .   .   . │
   │               │
1: │ .   .   O   . │
   │               │
2: │ .   O   X   b │
   │               │
3: │ .   R   X   X │
   └───────────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A1 turns L→U; A2 turns D→L; A3 turns R→D — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`, `CLASH_CONVERGE`
- **T2:** A1 turns U→R; A2 → [2,1]; A3 turns D→L — `OPAQUE_POCKET_WAKE`, `CLASH_HEAD_ON`
- **T3:** A1 turns R→D; A3 → [2,2] — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T4:** A1 turns D→L; A3 turns L→U — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`, `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T5:** A1 → [3,2]; A3 → [1,2] — `OPAQUE_POCKET_WAKE`
- **T6:** A1 → [3,1] — `OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`

---

### B2 — Camera (`proto-b2-02-camera`, Close Runner-Up (#2))
- **Specs:** `4×4` · `optics/B1` · `raw=1, eff=1` · `|S|=64` · `5 ticks` · `nearMiss=14` · `loops=1` · `offBoard=0` · `depth=7` · **Optical Mechs (2):** OPAQUE_POCKET_WAKE, SINGLE_GEL_BRAKE_BLACK
- **Ablations:** opaq:0
- **Scraps:** Red 1×3 Gel, Blue 1×3 Gel
- **Winning Placement:** Red 1×3 Gel @[0,1], Blue 1×3 Gel @[0,0]
- **Playtest:** `http://localhost:8080/?candidate=proto-b2-02-camera` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b2-02-camera`

```text
   ┌───────────────┐
0: │ Rv  .   <   R^│
   │               │
1: │ .   .   .   O │
   │               │
2: │ .   .   .   . │
   │               │
3: │ .   .   .   . │
   └───────────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A → [0,1]; C turns U→R — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T2:** A turns L→U; C turns R→D — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`, `STATUE_BOUNCE`
- **T3:** A turns U→R; C → [1,3] — `OPAQUE_POCKET_WAKE`, `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T4:** A → [0,2] — `OPAQUE_POCKET_WAKE`
- **T5:** A → [0,3] — `OPAQUE_POCKET_WAKE`, `SINGLE_GEL_BRAKE_BLACK`

---

### B3 — Escapement (`proto-b3-01-escapement`, #1 Recommended)
- **Specs:** `4×4` · `standard/B2` · `raw=1, eff=1` · `|S|=5184` · `9 ticks` · `nearMiss=484` · `loops=135` · `offBoard=0` · `depth=5`
- **Ablations:** CCW→CW:0, 1B:0,uB1:9, intEdge:1LB
- **Scraps:** 1×3 Strip, 2×2 Scrap
- **Winning Placement:** Blink 1: 1×3 Strip @[1,1], 2×2 Scrap @[2,0]  →  Blink 2: 1×3 Strip @[2,1], 2×2 Scrap @[2,2]
- **Playtest:** `http://localhost:8080/?candidate=proto-b3-01-escapement` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b3-01-escapement`

```text
   ┌───────────────┐
0: │ .   .   .   . │
   │               │
1: │ .   .   .   v │
   │               │
2: │ v'  .   .   . │
   │           ╶───┤
3: │ .   O   .   . │
   └───────────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **B1·T1:** A → [2,3]; B → [3,0]
- **B1·T2:** B turns D→R — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **B1·T3:** B → [3,1]
- **B1·T4:** B → [3,2]
- **B2·T1:** A turns D→L; B → [3,3] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **B2·T2:** A → [2,2]; B turns R→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **B2·T3:** A → [2,1]; B turns U→L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **B2·T4:** A → [2,0]; B → [3,2]
- **B2·T5:** B → [3,1]

---

### B3 — Baffle (`proto-b3-02-baffle`, Close Runner-Up (#2))
- **Specs:** `4×4` · `switcheroo/B1` · `raw=1, eff=1` · `|S|=1716` · `8 ticks` · `nearMiss=291` · `loops=90` · `offBoard=0` · `depth=5`
- **Ablations:** CCW→CW:0, intEdge:1LB
- **Scraps:** 2×2 Scrap (pinned @[2,0]), 2×2 Scrap (pinned @[0,2])
- **Tray Arrows:** A1(D, CW), A2(D, CCW), A3(U, CW)
- **Winning Placement:** A1(D/CW)@[1,2], A2(D/CCW)@[0,2], A3(U/CW)@[3,0]
- **Playtest:** `http://localhost:8080/?candidate=proto-b3-02-baffle` · Editor: `http://localhost:8080/?editor=1&candidate=proto-b3-02-baffle`

```text
   ┌───────────────┐
0: │ .   O   X   X │
   │               │
1: │ .   .   X   X │
   │               │
2: │ X   X   O   . │
   ├───╴           │
3: │ X   X   O   . │
   └───────────────┘
```

**Tick-by-Tick Causal Trace (Design Review):**
- **T1:** A1 → [2,2]; A2 → [1,2]; A3 turns U→R — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T2:** A2 turns D→R; A3 → [3,1] — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T3:** A2 → [1,3]; A3 → [3,2]
- **T4:** A2 turns R→U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T5:** A2 → [0,3]
- **T6:** A2 turns U→L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T7:** A2 → [0,2]
- **T8:** A2 → [0,1]

