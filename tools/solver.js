/**
 * BLINK— Exhaustive Headless Solver & Ablation Auditor (Node.js wrapper)
 * Re-exports the shared pure ES module core from src/solver_core.js.
 */

export {
  arrowSignature,
  evaluateAudit,
  formatAsciiBoard,
  formatPlacement,
  formatTickTrace,
  getLegalArrowCells,
  getLegalScrapAnchors,
  isMonochromeOpaqueStandard,
  runSearch,
  scrapSignature,
  solveLevel,
} from '../src/solver_core.js';
