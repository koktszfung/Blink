# BLINK— Light-Moving Arrow Chapter Mining Report

**Branch:** `feat/mine-light-chapter` (unmerged; `campaign.json`, `expansion_prototypes.json`, and `light_prototypes.json` untouched)
**Candidate File:** `src/levels/swarm_candidates_light.json` (28 solver-verified candidates across 6 buckets)
**Playtest Pack URL:** `/?pack=light-candidates` (or individual `/?candidate=<id>` / `/?editor=1&candidate=<id>`)

---

## 1. Verification & Anti-Slop Summary

- **Unit Tests (`npm test`):** 31 / 31 PASS (0 regressions)
- **Campaign Audit (`src/levels/campaign.json`):** 51 / 51 PASS
- **Light Prototypes Audit (`src/levels/light_prototypes.json`):** 10 / 10 PASS
- **Mined Light Candidates (`src/levels/swarm_candidates_light.json`):** 28 / 28 PASS (`raw=1, eff=1, 0 WARN, 0 FAIL, 0 redundantPieces, 0 redundantInternalEdgeWalls, 0 redundantCellWalls, 0 dead-dump overlaps, 0 decoupled arrows')
- **Metrics Export (`docs/level_metrics.json`):** 109 levels (51 campaign + 20 prototypes + 10 light_prototypes + 28 light_candidates)

---

## 2. Full Candidate Summary Table (Grouped by Bucket)

| Bucket | ID | Title | Type | Mode | Grid | Scraps/Arrows | |S| | NearMiss | NaiveCov | Ticks | Events | Ablations |
|---|---|---|---|---|---|---|---:|---:|---:|---:|---|---|
| L1 | `light-l1-01-umbra` | **Umbra** | Pure Light Carve + Parallel Clash | std/B1 | 4×5 | 3sc / 3ar (3L) | 2160 | 167 | 150 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L1 | `light-l1-02-gnomon` | **Gnomon** | Pure Light Carve + Converge | std/B1 | 4×4 | 3sc / 3ar (3L) | 729 | 20 | 9 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L1 | `light-l1-03-sundial` | **Sundial** | Pure Light Carve + Converge | std/B1 | 4×4 | 3sc / 3ar (3L) | 648 | 13 | 4 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L1 | `light-l1-04-solstice` | **Solstice** | Pure Light Carve + Early Statue | std/B1 | 4×5 | 3sc / 3ar (3L) | 1920 | 53 | 6 | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L2 | `light-l2-01-prismbox` | **Prismbox** | Pure Light Sealed Box (Std) | std/B1 | 4×4 | 3sc / 3ar (3L) | 1152 | 119 | 6 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0, perim:4S |
| L2 | `light-l2-02-lantern` | **Lantern** | Pure Light Sealed Box (Std) | std/B1 | 4×4 | 3sc / 3ar (3L) | 1152 | 91 | 5 | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0, perim:3S |
| L2 | `light-l2-03-alidade` | **Alidade** | Pure Light Sealed Box (Sw) | sw/B1 | 4×4 | 2sc / 3ar (3L) | 858 | 169 | - | 6 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, CLASH_CONVERGE, LIGHT_CATCH | CCW→CW:0, perim:2S |
| L2 | `light-l2-04-orrery` | **Orrery** | Pure Light Sealed Box (Sw) | sw/B1 | 4×4 | 2sc / 3ar (3L) | 858 | 140 | - | 8 | WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, LIGHT_CATCH | CCW→CW:0, perim:2S |
| L3 | `light-l3-01-twilight` | **Twilight** | Mixed Seam Parallel (1D+1L) | std/B1 | 4×4 | 2sc / 2ar (1D+1L) | 81 | 27 | 4 | 4 | CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L3 | `light-l3-02-duskline` | **Duskline** | Mixed 3-Arrow Statue (2D+1L) | std/B1 | 4×5 | 2sc / 3ar (2D+1L) | 144 | 13 | 9 | 5 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L3 | `light-l3-03-terminator` | **Terminator** | Mixed Seam Parallel (2D+1L) | std/B1 | 4×5 | 2sc / 3ar (2D+1L) | 96 | 17 | 1 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L3 | `light-l3-04-halfshade` | **Halfshade** | Mixed 3-Arrow Statue (2D+1L) | std/B1 | 5×5 | 2sc / 3ar (2D+1L) | 180 | 20 | 11 | 6 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | clean |
| L3 | `light-l3-05-equinox` | **Equinox** | Mixed Seam Clash (2D+1L) | std/B1 | 5×5 | 2sc / 3ar (2D+1L) | 240 | 19 | 6 | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0 |
| L4 | `light-l4-01-sunbeam` | **Sunbeam** | Mixed Switcheroo (2D+1L, Dual-Role) | sw/B1 | 4×4 | 1sc / 3ar (2D+1L) | 1716 | 45 | - | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH | CCW→CW:0 |
| L4 | `light-l4-02-backlight` | **Backlight** | Mixed Switcheroo (2D+1L, Dual-Role) | sw/B1 | 4×5 | 1sc / 3ar (2D+1L) | 4080 | 29 | - | 5 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH | CCW→CW:0, P3→S3:0 |
| L4 | `light-l4-03-counterlit` | **Counterlit** | Mixed Switcheroo (1D+2L, Dual-Role) | sw/B1 | 4×5 | 2sc / 3ar (1D+2L) | 4080 | 27 | - | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, SHARED_SHADOW_STATUE, LIGHT_CATCH | CCW→CW:0 |
| L4 | `light-l4-04-rimlight` | **Rimlight** | Mixed Switcheroo (1D+1L, Dual-Role) | sw/B1 | 4×4 | 1sc / 2ar (1D+1L) | 182 | 31 | - | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH | CCW→CW:0 |
| L4 | `light-l4-05-crosscut` | **Crosscut** | Mixed Switcheroo (2D+1L, Dual-Role) | sw/B1 | 5×5 | 2sc / 3ar (2D+1L) | 9240 | 100 | - | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, SEAM_CLASH, LIGHT_CATCH | CCW→CW:0 |
| L5 | `light-l5-01-afterglow` | **Afterglow** | Mixed 2B (1sc, 2D+1L) | std/B2 | 4×5 | 1sc / 3ar (2D+1L) | 81 | 6 | - | 5 | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED | CCW→CW:0, 1B:0,uB1:6 |
| L5 | `light-l5-02-flashback` | **Flashback** | Mixed 2B (1sc, 1D+1L) | std/B2 | 4×4 | 1sc / 2ar (1D+1L) | 144 | 8 | - | 6 | WALL_BOUNCE, STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED | 1B:0,uB1:4 |
| L5 | `light-l5-03-overexpose` | **Overexpose** | Mixed 2B (2sc, 1D+2L) | std/B2 | 4×4 | 2sc / 3ar (1D+2L) | 256 | 12 | - | 6 | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | 1B:0,uB1:9 |
| L5 | `light-l5-04-relight` | **Relight** | Mixed 2B (2sc, 2D+1L) | std/B2 | 4×4 | 2sc / 3ar (2D+1L) | 576 | 17 | - | 8 | STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED, MULTI_BLINK_REQUIRED | 1B:0,uB1:6 |
| L5 | `light-l5-05-strobe` | **Strobe** | Mixed 2B (1sc, 1D+1L) | std/B2 | 4×5 | 1sc / 2ar (1D+1L) | 81 | 10 | - | 6 | WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED | CCW→CW:0, 1B:0,uB1:5 |
| L6 | `light-l6-01-antumbra` | **Antumbra** | Polarity Symmetry (LR) | std/B1 | 4×4 | 2sc / 2ar (1D+1L) | 108 | 10 | 3 | 5 | WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH | sym:LR, allD:0,allL:0, CCW→CW:0 |
| L6 | `light-l6-02-polarize` | **Polarize** | Polarity Symmetry (TB) | std/B1 | 5×5 | 2sc / 3ar (2D+1L) | 144 | 20 | 8 | 4 | STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | sym:TB, allD:0,allL:0, CCW→CW:0 |
| L6 | `light-l6-03-splitbeam` | **Splitbeam** | Mixed Edge Ribbon (2x6) | std/B1 | 2×6 | 2sc / 2ar (1D+1L) | 40 | 8 | 2 | 7 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | CCW→CW:0, intEdge:2LB |
| L6 | `light-l6-04-caustic` | **Caustic** | Mixed Edge Ribbon (3x5) | std/B1 | 3×5 | 2sc / 2ar (1D+1L) | 40 | 15 | 3 | 4 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | intEdge:1LB |
| L6 | `light-l6-05-collimator` | **Collimator** | Mixed Edge Ribbon (2x6) | std/B1 | 2×6 | 2sc / 2ar (1D+1L) | 50 | 17 | 7 | 4 | WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED | intEdge:1LB |

---

## 3. Top 2 Picks per Bucket (Boards, Explicit Targets & Tick Traces)

*(Legend: `^`/`>`/`v`/`<` = Dark CW arrow; `L^`/`L>`/`Lv`/`L<` = Light CW arrow; `'` suffix = CCW arrow; `O` = target; `#` = cell wall; `X` = pinned opaque shadow; `@` = target inside pinned shadow; `─`/`│` = edge walls.)*

### Bucket L1 — Pure Light "Carve the Light" & Early-Statue

#### L1 #1 Pick — Umbra (`light-l1-01-umbra`)
- **Type & Specs:** Pure Light Carve + Parallel Clash · `4×5` · `standard/B1` · `raw=1, eff=1` · `|S|=2160` · `nearMiss=167` · `naiveCov=150` · `ticks=5` · `loops=0` · `depth=6`
- **Targets:** [1,2], [1,4], [0,3]
- **Arrows:** A@[3,3](light,R,CCW), B@[3,4](light,L,CW), C@[0,2](light,R,CW)
- **Scraps:** T4_U (4c), H2 (2c), V2 (2c)
- **Winning Placement:** `T4_U@[0,0], H2@[0,3], V2@[0,4]`
- **Ablations:** CCW→CW:0
- **Events:** STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l1-01-umbra` · Editor: `/?editor=1&candidate=light-l1-01-umbra`

```text
0: .   .   L>  O   .  
1: .   .   O   .   O  
2: .   .   .   .   .  
3: .   .   .   L>' L< 
```

**Tick-by-Tick Causal Trace:**
- **T1:** A turns R->U; B turns L->U; C -> [0,3] — `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `LIGHT_CATCH`
- **T2:** A -> [2,3]; B -> [2,4]
- **T3:** A -> [1,3]; B -> [1,4] — `LIGHT_CATCH`
- **T4:** A turns U->L — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T5:** A -> [1,2] — `LIGHT_CATCH`

#### L1 #2 Pick — Gnomon (`light-l1-02-gnomon`)
- **Type & Specs:** Pure Light Carve + Converge · `4×4` · `standard/B1` · `raw=1, eff=1` · `|S|=729` · `nearMiss=20` · `naiveCov=9` · `ticks=4` · `loops=0` · `depth=5`
- **Targets:** [1,1], [3,1], [0,2]
- **Arrows:** A@[2,2](light,R,CCW), B@[3,3](light,U,CCW), C@[0,1](light,R,CW)
- **Scraps:** L3_TL (3c), L3_TR (3c), L3_BL (3c)
- **Winning Placement:** `L3_TL@[1,0], L3_TR@[0,2], L3_BL@[2,0]`
- **Ablations:** CCW→CW:0
- **Events:** STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l1-02-gnomon` · Editor: `/?editor=1&candidate=light-l1-02-gnomon`

```text
0: .   L>  O   .  
1: .   O   .   .  
2: .   .   L>' .  
3: .   O   .   L^'
```

**Tick-by-Tick Causal Trace:**
- **T1:** A turns R->U; B turns U->L; C -> [0,2] — `CLASH_CONVERGE`, `LIGHT_CATCH`
- **T2:** A -> [1,2]; B -> [3,2]
- **T3:** A turns U->L; B -> [3,1] — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`, `LIGHT_CATCH`
- **T4:** A -> [1,1] — `LIGHT_CATCH`

### Bucket L2 — Pure Light Sealed 4×4 Clockwork Boxes

#### L2 #1 Pick — Prismbox (`light-l2-01-prismbox`)
- **Type & Specs:** Pure Light Sealed Box (Std) · `4×4` · `standard/B1` · `raw=1, eff=1` · `|S|=1152` · `nearMiss=119` · `naiveCov=6` · `ticks=8` · `loops=141` · `depth=8`
- **Targets:** [1,0], [2,2], [3,1]
- **Arrows:** A@[1,2](light,D,CCW), B@[2,3](light,L,CW), C@[3,0](light,R,CW)
- **Scraps:** H3 (3c), V2 (2c), H2 (2c)
- **Winning Placement:** `H3@[2,0], V2@[2,1], H2@[1,0]`
- **Ablations:** CCW→CW:0, perim:4S
- **Events:** WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_CONVERGE, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l2-01-prismbox` · Editor: `/?editor=1&candidate=light-l2-01-prismbox`

```text
   ┌───────────────┐
0: │ .   .   .   . │
   │               │
1: │ O   .  Lv'  . │
   │               │
2: │ .   .   O   L<│
   │               │
3: │ L>  O   .   . │
   └───────────────┘
```

**Tick-by-Tick Causal Trace:**
- **T1:** A turns D->R; B turns L->U; C -> [3,1] — `CLASH_CONVERGE`, `LIGHT_CATCH`
- **T2:** A turns R->U; B turns U->R — `CLASH_CONVERGE`
- **T3:** A -> [0,2]; B turns R->D — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T4:** A turns U->L; B -> [3,3] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T5:** A -> [0,1]; B turns D->L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T6:** A -> [0,0]; B -> [3,2]
- **T7:** A turns L->D; B turns L->U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`, `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T8:** A -> [1,0]; B -> [2,2] — `LIGHT_CATCH`

#### L2 #2 Pick — Alidade (`light-l2-03-alidade`)
- **Type & Specs:** Pure Light Sealed Box (Sw) · `4×4` · `switcheroo/B1` · `raw=1, eff=1` · `|S|=858` · `nearMiss=169` · `naiveCov=-` · `ticks=6` · `loops=254` · `depth=5`
- **Targets:** [1,2], [1,1], [3,3]
- **Tray Arrows:** A1(light,D,CW), A2(light,L,CCW), A3(light,D,CW)
- **Pinned Scraps:** T4_R@[0,1], V2@[2,3]
- **Winning Placement:** `A1@[0,2], A2@[0,0], A3@[3,0]`
- **Ablations:** CCW→CW:0, perim:2S
- **Events:** WALL_BOUNCE, EDGE_WALL_BOUNCE, PERIMETER_WALL_BOUNCE, CLASH_CONVERGE, LIGHT_CATCH
- **Preview:** `/?candidate=light-l2-03-alidade` · Editor: `/?editor=1&candidate=light-l2-03-alidade`

```text
   ┌───────────────┐
0: │ .   X   .   . │
   │               │
1: │ .   @   @   . │
   │               │
2: │ .   X   .   X │
   │               │
3: │ .   .   .   @ │
   └───────────────┘
```

**Tick-by-Tick Causal Trace:**
- **T1:** A1 -> [1,2]; A2 turns L->D; A3 turns D->L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`, `LIGHT_CATCH`
- **T2:** A2 -> [1,0]; A3 turns L->U — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `PERIMETER_WALL_BOUNCE`
- **T3:** A2 turns D->R; A3 turns U->R — `CLASH_CONVERGE`
- **T4:** A2 -> [1,1]; A3 -> [3,1] — `LIGHT_CATCH`
- **T5:** A3 -> [3,2]
- **T6:** A3 -> [3,3] — `LIGHT_CATCH`

### Bucket L3 — Mixed Polarity Seam Ballet

#### L3 #1 Pick — Twilight (`light-l3-01-twilight`)
- **Type & Specs:** Mixed Seam Parallel (1D+1L) · `4×4` · `standard/B1` · `raw=1, eff=1` · `|S|=81` · `nearMiss=27` · `naiveCov=4` · `ticks=4` · `loops=0` · `depth=5`
- **Targets:** [1,0], [2,2]
- **Arrows:** D1@[1,3](dark,D,CW), L1@[2,3](light,U,CCW)
- **Scraps:** L3_TR (3c), L3_BL (3c)
- **Winning Placement:** `L3_TR@[1,1], L3_BL@[0,2]`
- **Ablations:** CCW→CW:0
- **Events:** CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l3-01-twilight` · Editor: `/?editor=1&candidate=light-l3-01-twilight`

```text
0: .   .   .   .  
1: O   .   .   v  
2: .   .   O   L^'
3: .   .   .   .  
```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 turns D->L; L1 turns U->L — `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `SEAM_CLASH`
- **T2:** D1 -> [1,2]; L1 -> [2,2] — `LIGHT_CATCH`
- **T3:** D1 -> [1,1]
- **T4:** D1 -> [1,0]

#### L3 #2 Pick — Duskline (`light-l3-02-duskline`)
- **Type & Specs:** Mixed 3-Arrow Statue (2D+1L) · `4×5` · `standard/B1` · `raw=1, eff=1` · `|S|=144` · `nearMiss=13` · `naiveCov=9` · `ticks=5` · `loops=0` · `depth=6`
- **Targets:** [3,3], [1,0], [2,2]
- **Arrows:** D1@[2,3](dark,U,CCW), D2@[1,3](dark,R,CW), L1@[2,1](light,R,CW)
- **Scraps:** H3 (3c), L3_BR (3c)
- **Walls:** [1,4]
- **Winning Placement:** `H3@[1,1], L3_BR@[1,2]`
- **Ablations:** CCW→CW:0
- **Events:** WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l3-02-duskline` · Editor: `/?editor=1&candidate=light-l3-02-duskline`

```text
0: .   .   .   .   .  
1: O   .   .   >   #  
2: .   L>  O   ^'  .  
3: .   .   .   O   .  
```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 turns U->L; D2 turns R->D; L1 -> [2,2] — `WALL_BOUNCE`, `LIGHT_CATCH`
- **T2:** D1 turns L->D; D2 turns D->L — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`, `SHARED_SHADOW_STATUE`
- **T3:** D1 -> [3,3]; D2 -> [1,2]
- **T4:** D2 -> [1,1]
- **T5:** D2 -> [1,0]

### Bucket L4 — Mixed Polarity Switcheroo

#### L4 #1 Pick — Sunbeam (`light-l4-01-sunbeam`)
- **Type & Specs:** Mixed Switcheroo (2D+1L, Dual-Role) · `4×4` · `switcheroo/B1` · `raw=1, eff=1` · `|S|=1716` · `nearMiss=45` · `naiveCov=-` · `ticks=5` · `loops=0` · `depth=6`
- **Targets:** [3,0], [3,3], [2,1]
- **Tray Arrows:** D1(dark,R,CCW), D2(dark,R,CW), L1(light,D,CW)
- **Pinned Scraps:** L4_BL@[1,1]
- **Winning Placement:** `D1@[3,1], D2@[3,2], L1@[0,2]`
- **Ablations:** CCW→CW:0
- **Events:** STATUE_BOUNCE, EARLY_FREEZE_STATUE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH
- **Preview:** `/?candidate=light-l4-01-sunbeam` · Editor: `/?editor=1&candidate=light-l4-01-sunbeam`

```text
0: .   .   .   .  
1: .   X   .   .  
2: .   @   .   .  
3: O   X   X   O  
```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 -> [3,2]; D2 -> [3,3]; L1 -> [1,2]
- **T2:** D1 turns R->U; L1 -> [2,2] — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T3:** D1 turns U->L; L1 turns D->L — `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `SEAM_CLASH`
- **T4:** D1 -> [3,1]; L1 -> [2,1] — `LIGHT_CATCH`
- **T5:** D1 -> [3,0]

#### L4 #2 Pick — Backlight (`light-l4-02-backlight`)
- **Type & Specs:** Mixed Switcheroo (2D+1L, Dual-Role) · `4×5` · `switcheroo/B1` · `raw=1, eff=1` · `|S|=4080` · `nearMiss=29` · `naiveCov=-` · `ticks=5` · `loops=0` · `depth=4`
- **Targets:** [1,3], [2,1], [1,0]
- **Tray Arrows:** D1(dark,L,CCW), D2(dark,L,CW), L1(light,D,CW)
- **Pinned Scraps:** P3@[1,0]
- **Winning Placement:** `D1@[1,2], D2@[2,2], L1@[0,0]`
- **Ablations:** CCW→CW:0, P3→S3:0
- **Events:** STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH
- **Preview:** `/?candidate=light-l4-02-backlight` · Editor: `/?editor=1&candidate=light-l4-02-backlight`

```text
0: .   .   .   .   .  
1: @   X   X   O   .  
2: X   O   X   .   .  
3: X   X   X   .   .  
```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 -> [1,1]; D2 -> [2,1]; L1 -> [1,0] — `LIGHT_CATCH`
- **T2:** D1 turns L->D — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`, `SHARED_SHADOW_STATUE`
- **T3:** D1 turns D->R — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`
- **T4:** D1 -> [1,2]
- **T5:** D1 -> [1,3]

### Bucket L5 — Mixed Polarity Double Blink

#### L5 #1 Pick — Afterglow (`light-l5-01-afterglow`)
- **Type & Specs:** Mixed 2B (1sc, 2D+1L) · `4×5` · `standard/B2` · `raw=1, eff=1` · `|S|=81` · `nearMiss=6` · `naiveCov=-` · `ticks=5` · `loops=0` · `depth=4`
- **Targets:** [1,0], [3,4], [2,2]
- **Arrows:** D1@[1,1](dark,L,CW), D2@[2,4](dark,D,CW), L1@[1,4](light,L,CCW)
- **Scraps:** T4_D (4c)
- **Winning Placement:** `B1(T4_D@[2,2]) -> B2(T4_D@[1,1])`
- **Ablations:** CCW→CW:0, 1B:0,uB1:6
- **Events:** STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED
- **Preview:** `/?candidate=light-l5-01-afterglow` · Editor: `/?editor=1&candidate=light-l5-01-afterglow`

```text
0: .   .   .   .   .  
1: O   <   .   .   L<'
2: .   .   O   .   v  
3: .   .   .   .   O  
```

**Tick-by-Tick Causal Trace:**
- **B1 T1:** D2 -> [3,4]; L1 -> [1,3]
- **B1 T2:** L1 -> [1,2]
- **B1 T3:** L1 turns L->D — `STATUE_BOUNCE`, `SHARED_SHADOW_STATUE`
- **B1 T4:** L1 -> [2,2] — `LIGHT_CATCH`
- **B2 T1:** D1 -> [1,0]

#### L5 #2 Pick — Flashback (`light-l5-02-flashback`)
- **Type & Specs:** Mixed 2B (1sc, 1D+1L) · `4×4` · `standard/B2` · `raw=1, eff=1` · `|S|=144` · `nearMiss=8` · `naiveCov=-` · `ticks=6` · `loops=0` · `depth=5`
- **Targets:** [2,1], [2,2]
- **Arrows:** D1@[2,0](dark,U,CW), L1@[1,0](light,R,CW)
- **Scraps:** V2 (2c)
- **Walls:** [1,3]
- **Winning Placement:** `B1(V2@[1,0]) -> B2(V2@[2,2])`
- **Ablations:** 1B:0,uB1:4
- **Events:** WALL_BOUNCE, STATUE_BOUNCE, SHARED_SHADOW_STATUE, LIGHT_CATCH, MULTI_BLINK_REQUIRED
- **Preview:** `/?candidate=light-l5-02-flashback` · Editor: `/?editor=1&candidate=light-l5-02-flashback`

```text
0: .   .   .   .  
1: L>  .   .   #  
2: ^   O   O   .  
3: .   .   .   .  
```

**Tick-by-Tick Causal Trace:**
- **B1 T1:** D1 turns U->R — `STATUE_BOUNCE`, `SHARED_SHADOW_STATUE`
- **B1 T2:** D1 -> [2,1]
- **B2 T1:** L1 -> [1,1]
- **B2 T2:** L1 -> [1,2]
- **B2 T3:** L1 turns R->D — `WALL_BOUNCE`
- **B2 T4:** L1 -> [2,2] — `LIGHT_CATCH`

### Bucket L6 — Polarity-Broken Symmetry & Edge-Wall Ribbons

#### L6 #1 Pick — Antumbra (`light-l6-01-antumbra`)
- **Type & Specs:** Polarity Symmetry (LR) · `4×4` · `standard/B1` · `raw=1, eff=1` · `|S|=108` · `nearMiss=10` · `naiveCov=3` · `ticks=5` · `loops=0` · `depth=5`
- **Targets:** [0,1], [0,2]
- **Arrows:** D1@[2,0](dark,D,CCW), L1@[2,3](light,D,CW)
- **Scraps:** S2 (4c), H2 (2c)
- **Walls:** [3,0], [3,3]
- **Winning Placement:** `S2@[1,0], H2@[0,2]`
- **Ablations:** sym:LR, allD:0,allL:0, CCW→CW:0
- **Events:** WALL_BOUNCE, CLASH_HEAD_ON, CLASH_PARALLEL, SEAM_CLASH, LIGHT_CATCH
- **Preview:** `/?candidate=light-l6-01-antumbra` · Editor: `/?editor=1&candidate=light-l6-01-antumbra`

```text
0: .   O   O   .  
1: .   .   .   .  
2: v'  .   .   Lv 
3: #   .   .   #  
```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 turns D->R; L1 turns D->L — `WALL_BOUNCE`
- **T2:** D1 -> [2,1]; L1 -> [2,2]
- **T3:** D1 turns R->U; L1 turns L->U — `CLASH_HEAD_ON`, `CLASH_PARALLEL`, `SEAM_CLASH`
- **T4:** D1 -> [1,1]; L1 -> [1,2]
- **T5:** D1 -> [0,1]; L1 -> [0,2] — `LIGHT_CATCH`

#### L6 #2 Pick — Splitbeam (`light-l6-03-splitbeam`)
- **Type & Specs:** Mixed Edge Ribbon (2x6) · `2×6` · `standard/B1` · `raw=1, eff=1` · `|S|=40` · `nearMiss=8` · `naiveCov=2` · `ticks=7` · `loops=0` · `depth=7`
- **Targets:** [0,5], [1,2]
- **Arrows:** D1@[0,4](dark,L,CCW), L1@[1,4](light,U,CCW)
- **Scraps:** H3 (3c), L3_BR (3c)
- **Internal Edge Walls:** [1,4,"H"], [0,2,"V"]
- **Winning Placement:** `H3@[0,2], L3_BR@[0,1]`
- **Ablations:** CCW→CW:0, intEdge:2LB
- **Events:** WALL_BOUNCE, EDGE_WALL_BOUNCE, STATUE_BOUNCE, EARLY_FREEZE_STATUE, SHARED_SHADOW_STATUE, LIGHT_CATCH, OVERLAP_REQUIRED
- **Preview:** `/?candidate=light-l6-03-splitbeam` · Editor: `/?editor=1&candidate=light-l6-03-splitbeam`

```text
           ╷
0:   .   . │ .   .   <'  O
           ╵       ╶───╴
1:   .   .   O   .  L^'  .

```

**Tick-by-Tick Causal Trace:**
- **T1:** D1 -> [0,3]; L1 turns U->L — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`
- **T2:** D1 -> [0,2]; L1 -> [1,3]
- **T3:** D1 turns L->D; L1 -> [1,2] — `WALL_BOUNCE`, `EDGE_WALL_BOUNCE`, `LIGHT_CATCH`
- **T4:** D1 turns D->R — `STATUE_BOUNCE`, `EARLY_FREEZE_STATUE`, `SHARED_SHADOW_STATUE`
- **T5:** D1 -> [0,3]
- **T6:** D1 -> [0,4]
- **T7:** D1 -> [0,5]
