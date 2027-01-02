#!/usr/bin/env node
/**
 * Curates the proposed 18-level Light-Mover 2-chapter slate (Ch. 7 Pure Light: 8 levels,
 * Ch. 8 Mixed Polarity: 10 levels) into src/levels/light_ch7_ch8_proposed.json
 * from the audited existing pool (light_prototypes.json + swarm_candidates_light.json)
 * plus targeted top-ups (light_topups.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateAudit, solveLevel } from '../src/solver_core.js';
import { evaluateFunMetric } from './eval_fun_metric.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

function loadJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8'));
}

const campaign = loadJson('src/levels/campaign.json');
const replacements = loadJson('src/levels/replacement_candidates.json');
const lightProto = loadJson('src/levels/light_prototypes.json');
const lightSwarm = loadJson('src/levels/swarm_candidates_light.json');
const lightTopups = loadJson('src/levels/light_topups.json');

const pool = new Map();
for (const l of [...lightProto, ...lightSwarm, ...lightTopups]) {
  pool.set(l.id, l);
}

// Campaign + Replacement titles are forbidden for any level in Ch.7/8
const forbiddenTitles = new Set(
  [...campaign, ...replacements].map((l) => String(l.title || '').trim().toLowerCase())
);

const CURATION_SPEC = [
  // Chapter 7 — Pure Light (8 levels)
  { sourceId: 'light-01-glare', chapter: 7, role: 'lesson', slot: 'CH7-01', titleOverride: null },
  { sourceId: 'light-02-slit', chapter: 7, role: 'exercise', slot: 'CH7-02', titleOverride: null },
  { sourceId: 'light-l1-02-gnomon', chapter: 7, role: 'exercise', slot: 'CH7-03', titleOverride: null },
  { sourceId: 'light-07-aperture', chapter: 7, role: 'exercise', slot: 'CH7-04', titleOverride: 'Louver' },
  { sourceId: 'light-top-ch7-01-sundrop', chapter: 7, role: 'exercise', slot: 'CH7-05', titleOverride: null },
  { sourceId: 'light-top-ch7-03-helix', chapter: 7, role: 'exercise', slot: 'CH7-06', titleOverride: null },
  { sourceId: 'light-l2-04-orrery', chapter: 7, role: 'exam', slot: 'CH7-07', titleOverride: null },
  { sourceId: 'light-top-ch7-05-luxbox', chapter: 7, role: 'exam', slot: 'CH7-08', titleOverride: null },

  // Chapter 8 — Mixed Polarity (10 levels)
  { sourceId: 'light-04-penumbra', chapter: 8, role: 'lesson', slot: 'CH8-01', titleOverride: null },
  { sourceId: 'light-l3-01-twilight', chapter: 8, role: 'exercise', slot: 'CH8-02', titleOverride: null },
  { sourceId: 'light-l3-05-equinox', chapter: 8, role: 'exercise', slot: 'CH8-03', titleOverride: null },
  { sourceId: 'light-l6-01-antumbra', chapter: 8, role: 'exercise', slot: 'CH8-04', titleOverride: null },
  { sourceId: 'light-l4-04-rimlight', chapter: 8, role: 'exercise', slot: 'CH8-05', titleOverride: null },
  { sourceId: 'light-l4-01-sunbeam', chapter: 8, role: 'exercise', slot: 'CH8-06', titleOverride: null },
  { sourceId: 'light-top-ch8-02-sundown', chapter: 8, role: 'exercise', slot: 'CH8-07', titleOverride: null },
  { sourceId: 'light-top-ch8-01-duskfall', chapter: 8, role: 'exercise', slot: 'CH8-08', titleOverride: null },
  { sourceId: 'light-top-ch8-03-moonrise', chapter: 8, role: 'exercise', slot: 'CH8-09', titleOverride: null },
  { sourceId: 'light-top-ch8-05-corona', chapter: 8, role: 'exam', slot: 'CH8-10', titleOverride: null },
];

const usedTitles = new Set();
const curated = [];

for (const spec of CURATION_SPEC) {
  const src = pool.get(spec.sourceId);
  if (!src) throw new Error(`Missing source level: ${spec.sourceId}`);

  const title = (spec.titleOverride || src.title).trim();
  if (title.length > 12) throw new Error(`Title exceeds 12 chars: "${title}"`);
  const lower = title.toLowerCase();
  if (forbiddenTitles.has(lower)) {
    throw new Error(`Title collision with campaign/replacements: "${title}" (${spec.sourceId})`);
  }
  if (usedTitles.has(lower)) {
    throw new Error(`Duplicate title within Ch.7/8 slate: "${title}" (${spec.sourceId})`);
  }
  usedTitles.add(lower);

  const lvl = {
    ...src,
    chapter: spec.chapter,
    title,
    role: spec.role,
    slot: spec.slot,
  };
  delete lvl._swarm;
  delete lvl._prototype;

  // Verify solver + hygiene
  const audit = solveLevel(lvl);
  const { status, warnings } = evaluateAudit(lvl, audit);
  const fun = evaluateFunMetric(lvl, { audit });
  if (status !== 'PASS' || warnings.length > 0 || !fun.hygienePass || audit.hasDeadDumpOverlap) {
    throw new Error(
      `Verification failed for ${lvl.id} (${lvl.title}): status=${status} warns=[${warnings}] flags=[${fun.hygieneFlags}] deadDump=${audit.hasDeadDumpOverlap}`
    );
  }
  curated.push(lvl);
}

const outPath = path.join(ROOT_DIR, 'src/levels/light_ch7_ch8_proposed.json');
fs.writeFileSync(outPath, JSON.stringify(curated, null, 2) + '\n', 'utf8');
console.log(
  `Curated ${curated.length} levels (Ch.7: ${curated.filter((l) => l.chapter === 7).length}, Ch.8: ${curated.filter((l) => l.chapter === 8).length}) -> src/levels/light_ch7_ch8_proposed.json (100% PASS, 0 WARN, 0 flags, 0 title collisions)`
);
