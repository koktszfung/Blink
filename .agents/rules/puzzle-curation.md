---
trigger: model_decision
description: Pedagogical role criteria and solver audit standards for curating and critiquing BLINK— puzzle levels.
---

# BLINK— Puzzle Curation Rules

Every level in `src/levels/*.json` must declare a `role` from one of four pedagogical roles, an `intent`, and `requiredEvents`. When auditing levels with `tools/solver.js` and `tools/verify_levels.js`, evaluate each level against its role criteria:

## 1. `lesson`
- **Purpose:** Teaches 1 rule or interaction cleanly.
- **Audit Criteria:**
  - Must be solvable (`rawSolutions >= 1`).
  - Must trigger all declared `requiredEvents` (removing the taught rule/event makes the level unsolvable or flags a cheese warning).
  - Must have zero `redundantPieces`.

## 2. `exercise`
- **Purpose:** Builds fluency with 1 ambiguity lever.
- **Audit Criteria:**
  - Must be solvable (`rawSolutions >= 1`).
  - Target `solutionRatio <= 0.02` (2.0%); warn if higher.
  - Must trigger all declared `requiredEvents` without cheese bypasses.
  - Must have zero `redundantPieces`.

## 3. `exam`
- **Purpose:** Combines the chapter mechanic with 1 earlier mechanic.
- **Audit Criteria:**
  - Must be solvable (`rawSolutions >= 1`).
  - Ideally `uniqueEffectiveSolutions === 1` (warn if > 1).
  - Must trigger `>= 2` distinct causal events and all declared `requiredEvents`.
  - Must have zero `redundantPieces`.

## 4. `surprise`
- **Purpose:** Subverts an intuitive shortcut or player assumption.
- **Audit Criteria:**
  - Must be solvable (`rawSolutions >= 1`).
  - Must document `expectedTrap` in the level JSON.
  - Must trigger all declared `requiredEvents`.
  - Flag any unintended alternative solutions or redundant pieces so the designer can tighten the geometry.

## Honesty Rule
Never loosen causal event trigger definitions in `src/engine.js` or solver checks in `tools/solver.js` to turn a `WARN`/`FAIL` into `PASS`. Report exact solver diagnoses and minimal geometric fix suggestions in `docs/CRITIQUE_REPORT.md`.
