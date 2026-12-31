/**
 * BLINK— Browser Web Worker for Live Exhaustive Solver & Critic Audit
 * Imports solver logic strictly from ../solver_core.js (single source of truth).
 */

import { evaluateAudit, solveLevel } from '../solver_core.js?v=18';

const DEFAULT_MAX_STATES = 250000;
const DEFAULT_MAX_MS = 5000;

self.addEventListener('message', (event) => {
  const { jobId, level, maxStates = DEFAULT_MAX_STATES, maxMs = DEFAULT_MAX_MS } = event.data || {};
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const audit = solveLevel(level, { maxStates, maxMs });
    const evaluation = evaluateAudit(level, audit);
    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    self.postMessage({
      jobId,
      ok: true,
      audit,
      evaluation,
      elapsedMs: Math.round(t1 - t0),
    });
  } catch (err) {
    self.postMessage({
      jobId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    });
  }
});
