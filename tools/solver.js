/**
 * BLINK— Exhaustive Headless Solver & Ablation Auditor (Node.js wrapper)
 * Re-exports the shared pure ES module core from src/solver_core.js.
 */

export {
  arrowSignature,
  auditColoredEdgeWalls,
  auditInternalEdgeWalls,
  computeHasDeadDumpOverlap,
  enumerateSingleBlinkPlacements,
  evaluateAudit,
  formatAsciiBoard,
  formatPlacement,
  formatTickTrace,
  getLegalArrowCells,
  getLegalScrapAnchors,
  hashArrowState,
  isMonochromeOpaqueStandard,
  runSearch,
  scrapSignature,
  solveLevel,
  validateEdgeWalls,
  validatePolarityConstraints,
} from '../src/solver_core.js';
