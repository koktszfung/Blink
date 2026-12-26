# BLINK—

**Live:** [https://blink-game.cloud.run/](https://blink-game.cloud.run/)

A mobile-first, deterministic optical-shadow puzzle game built on warm cotton drafting paper. Zero luck, zero timers, zero move limits, zero score chasing — 5 chapters and 24 solver-verified proof-of-concept boards.

## How It Works
- **Hidden arrows move; visible arrows freeze:** Cover ink with opaque cardstock or matching colored acetate gel to wake it; open light (or mismatched gel) is your brake.
- **Scraps always overlap:** Stack opaque scraps to carve exact shadow edges, or overlap Red + Blue gels to manufacture an opaque dark pocket that wakes Charcoal ink too.
- **Half-barb turning:** When blocked by a wall, frozen arrow, or mid-dark clash, each arrow turns 90° toward its barb (right-side barb = CW, left-side barb = CCW), decoupled from color.
- **5 Chapters (24 Levels):** *Shadows* → *Switcheroo* (pinned brass-tacked scraps, placeable arrows) → *Hook & Turn* (CW/CCW clashes) → *Optics* (subtractive Red/Blue gels) → *Double Blink* (two sequential blinks with carried-over positions & headings).

## Architecture
- **Single Source of Truth (`src/engine.js`):** Pure, DOM-free ES module implementing the subtractive optical visibility matrix, simultaneous fixed-point tick resolution, loop guard, and strict causal event logger — imported identically by the browser UI and Node.js solver.
- **Exhaustive Headless Solver & Auditor (`tools/solver.js`, `tools/verify_levels.js`):** Enumerates all legal placements (including multi-blink state grouping and symmetry breaking), verifies unique effective solutions, runs ablation proofs (`OVERLAP_REQUIRED`, `MULTI_BLINK_REQUIRED`, redundant-piece checks), and generates `docs/CRITIQUE_REPORT.md`.
- **Zero-Dependency Static Frontend (`index.html`, `src/ui/`):** Vanilla ES modules, procedural SVG polyomino/peephole geometry, multiply-blended gels, and cached-buffer procedural Web Audio tactile foley.

## Local Dev & Verification

Requires Node.js 20+:

```bash
# Run engine & solver unit tests
npm test

# Exhaustively verify all 24 levels in src/levels/campaign.json
npm run verify

# Regenerate docs/CRITIQUE_REPORT.md
npm run report

# Run local static server (http://localhost:8080)
npm start
```

Jump directly to any level via `?level=<id>` (e.g. `http://localhost:8080/?level=ch5-03-color-shift`).
