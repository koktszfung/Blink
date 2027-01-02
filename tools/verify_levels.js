#!/usr/bin/env node
/**
 * BLINK— Level Verification & Critique Report CLI
 * Usage:
 *   node tools/verify_levels.js [--report] [--file src/levels/campaign.json] [--level ID]
 */

import fs from 'node:fs';
import path from 'node:path';
import { evaluateAudit, solveLevel } from './solver.js';

function parseArgs(argv) {
  const args = { report: false, file: 'src/levels/campaign.json', levelId: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--report') args.report = true;
    else if (argv[i] === '--file' && argv[i + 1]) args.file = argv[++i];
    else if (argv[i] === '--level' && argv[i + 1]) args.levelId = argv[++i];
  }
  return args;
}

/**
 * Compute concrete geometric fix suggestions for WARN / FAIL / multi-solution levels.
 */
function buildFixSuggestions(level, audit) {
  const suggestions = [];

  if (audit.polarityErrors && audit.polarityErrors.length > 0) {
    suggestions.push(
      'Strictly monochrome rule: levels with polarity: "light" arrows must use only kind: "opaque" scraps and color: "black" arrows.'
    );
    return suggestions;
  }

  if (audit.rawSolutions === 0) {
    suggestions.push(
      'Verify target coordinates and arrow starting headings—no legal placement settles all targets.'
    );
    suggestions.push(
      'Try expanding a scrap by 1 cell or adding a wall to redirect an arrow that currently walks off-board.'
    );
    return suggestions;
  }

  if (audit.hasDeadDumpOverlap) {
    suggestions.push(
      'DEAD-DUMP OVERLAP: at least one scrap in the winning placement is 100% buried inside the union of the other scraps; adjust scrap shapes or target coordinates so every scrap contributes >= 1 unique shadow cell.'
    );
  }

  if (audit.visualFitRisk) {
    suggestions.push(
      `VISUAL-FIT RISK (naiveCoverCount=${audit.naiveCoverCount}): add excess arrows (arrows > targets), swap directional strips for axis-neutral scraps (S2/Plus/P3), or add off-target statues/false pairings so covering all arrows while dodging targets no longer pins the solution.`
    );
  }

  if (audit.redundantPieces.length > 0) {
    suggestions.push(
      `Remove redundant piece(s) [${audit.redundantPieces.join(', ')}] or shift a target so every tray piece is strictly required.`
    );
  }

  if (audit.nonLoadBearingColoredWalls && audit.nonLoadBearingColoredWalls.length > 0) {
    const desc = audit.nonLoadBearingColoredWalls
      .map((e) => `[${e.edge.join(',')}] (${!e.removePassed ? 'no bounce' : 'no pass'})`)
      .join(', ');
    suggestions.push(
      `Colored edge wall(s) failed dual-ablation: ${desc}. Remove decorative colored wall or adjust arrows so both a matching arrow passes through and a mismatched/black arrow bounces off.`
    );
  }

  if (audit.missingRequiredEvents.length > 0) {
    for (const ev of audit.missingRequiredEvents) {
      if (ev === 'OPAQUE_POCKET_WAKE') {
        suggestions.push(
          'To satisfy strict OPAQUE_POCKET_WAKE, either make a charcoal ("black") arrow wake inside the Red+Blue overlap or have both a Red and Blue arrow simultaneously awake inside the same Red+Blue overlap zone (or remove OPAQUE_POCKET_WAKE from requiredEvents).'
        );
      } else if (ev === 'OVERLAP_REQUIRED') {
        suggestions.push(
          'Tighten board geometry or scrap dimensions so non-overlapping placements overshoot a target, forcing overlap.'
        );
      } else {
        suggestions.push(
          `Adjust arrow start/target geometry so winning paths must trigger ${ev} (or update requiredEvents if intent changed).`
        );
      }
    }
  }

  // Compare unintended/extra solutions against primary intended solution when multiple solutions exist
  const primary = audit.intendedSolutions[0] || audit.effectiveSolutions[0];
  const extras =
    audit.uniqueEffectiveSolutions > 1
      ? audit.cheeseSolutions.length > 0
        ? audit.cheeseSolutions.filter((s) => s !== primary)
        : audit.effectiveSolutions.slice(1)
      : [];

  if (extras.length > 0 && primary) {
    const primaryVisited = new Set();
    for (const f of primary.frames) {
      for (const a of f.actions) {
        if (a.action === 'MOVE') primaryVisited.add(`${a.to[0]},${a.to[1]}`);
        primaryVisited.add(`${a.from[0]},${a.from[1]}`);
      }
    }
    const targetSet = new Set((level.targets || []).map(([r, c]) => `${r},${c}`));
    const wallSet = new Set((level.walls || []).map(([r, c]) => `${r},${c}`));
    const extraOnlyCells = new Set();

    for (const ex of extras) {
      for (const f of ex.frames) {
        for (const a of f.actions) {
          if (a.action === 'MOVE') {
            const k = `${a.to[0]},${a.to[1]}`;
            if (!primaryVisited.has(k) && !targetSet.has(k) && !wallSet.has(k)) {
              extraOnlyCells.add(k);
            }
          }
        }
      }
    }

    if (extraOnlyCells.size > 0) {
      const sample = Array.from(extraOnlyCells)
        .slice(0, 2)
        .map((k) => `[${k}]`)
        .join(' or ');
      suggestions.push(
        `Add a wall at ${sample} (traversed by unintended/alt solution(s) but unused by the primary path) to prune extra solutions.`
      );
    } else if (level.mode === 'standard') {
      suggestions.push(
        `Primary solution is \`${primary.placementText}\`; shrink a scrap or add a decoy arrow/hazard in cells covered only by the unintended placement (\`${extras[0].placementText}\`) to eliminate the slack.`
      );
      suggestions.push(
        'Alternatively, shift a row/column boundary (e.g. reduce rows from 5 to 4) so the unintended scrap anchor goes out of bounds.'
      );
    } else {
      suggestions.push(
        'Multiple starting cells solve in Switcheroo mode; add a wall on the alternate starting cell or shift a pinned scrap by 1 cell.'
      );
    }
  }

  if (suggestions.length === 0) {
    suggestions.push('Add a wall or adjust scrap size by 1 cell to tighten the solution space.');
  }

  return suggestions.slice(0, 2);
}

/**
 * Generate docs/CRITIQUE_REPORT.md with full solver + anti-visual-fit metrics.
 */
function generateReportMarkdown(results) {
  const lines = [];
  lines.push('# BLINK— Solver Critique Report');
  lines.push('');
  lines.push('## Summary Table');
  lines.push(
    '| ID | Role | Status | Raw | Eff | Ratio (|S|) | Naive | Near-Miss | Depth | Ticks | Events Hit | Warnings |'
  );
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|');

  for (const { level, audit, status, warnings } of results) {
    const ratioPct = `${(audit.solutionRatio * 100).toFixed(2)}% (${audit.totalPlacements})`;
    const naiveStr = audit.naiveCoverCount === null ? '—' : String(audit.naiveCoverCount);
    const ticksStr =
      audit.rawSolutions === 0
        ? '—'
        : audit.minTicks === audit.maxTicks
          ? `${audit.minTicks}`
          : `${audit.minTicks}–${audit.maxTicks}`;
    const eventsStr = audit.eventsHit.length ? audit.eventsHit.join(', ') : 'none';
    const warnStr = warnings.length ? warnings.join('; ') : 'none';
    lines.push(
      `| ${level.id} | ${level.role} | ${status} | ${audit.rawSolutions} | ${audit.uniqueEffectiveSolutions} | ${ratioPct} | ${naiveStr} | ${audit.nearMissCount} | ${audit.couplingDepth} | ${ticksStr} | ${eventsStr} | ${warnStr} |`
    );
  }

  const critiqueTargets = results.filter(
    ({ audit, status }) => status !== 'PASS' || audit.uniqueEffectiveSolutions > 1 || audit.rawSolutions > 1
  );

  lines.push('');
  lines.push('## Detailed Critiques (Only for WARN / FAIL or Multi-Solution Levels)');

  if (critiqueTargets.length === 0) {
    lines.push('_All levels passed with a single unique solution and zero warnings._');
  } else {
    for (const { level, audit, status, warnings } of critiqueTargets) {
      lines.push('');
      lines.push(`### ${level.id}`);
      lines.push(`- **Designer Intent:** ${level.intent || 'N/A'}`);

      const diagParts = [];
      if (warnings.length) diagParts.push(warnings.join('; '));
      if (audit.rawSolutions > 1) {
        diagParts.push(
          `${audit.rawSolutions} raw / ${audit.uniqueEffectiveSolutions} unique effective solutions out of ${audit.totalPlacements} legal placements (${(audit.solutionRatio * 100).toFixed(2)}%)`
        );
      }
      if (audit.requiresOverlap) diagParts.push('overlap strictly required');
      diagParts.push(
        `naive=${audit.naiveCoverCount ?? 'n/a'}, nearMiss=${audit.nearMissCount}, depth=${audit.couplingDepth}`
      );
      lines.push(`- **Diagnosis:** ${status} — ${diagParts.join(' | ') || 'Multi-solution level'}`);

      if (audit.rawSolutions > 0) {
        const toShow =
          audit.cheeseSolutions.length > 0
            ? audit.cheeseSolutions.slice(0, 3)
            : audit.effectiveSolutions.slice(0, 3);
        const label = audit.cheeseSolutions.length > 0 ? 'Unintended Solution(s)' : 'Solution(s) Found';
        if (toShow.length === 1) {
          lines.push(`- **${label}:** \`${toShow[0].placementText}\` -> \`${toShow[0].traceText}\``);
        } else {
          lines.push(`- **${label}:**`);
          for (const sol of toShow) {
            lines.push(`  - \`${sol.placementText}\` -> \`${sol.traceText}\``);
          }
          if (audit.effectiveSolutions.length > toShow.length) {
            lines.push(`  - _(+${audit.effectiveSolutions.length - toShow.length} more effective solutions)_`);
          }
        }
      } else {
        lines.push('- **Unintended Solution(s):** None (0 solutions found across all legal placements).');
      }

      const fixes = buildFixSuggestions(level, audit);
      lines.push('- **Minimal Fix Suggestions (for Designer):**');
      fixes.forEach((fix, idx) => {
        lines.push(`  ${idx + 1}. ${fix}`);
      });
    }
  }

  lines.push('');
  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const fullPath = path.resolve(process.cwd(), args.file);
  const raw = fs.readFileSync(fullPath, 'utf8');
  let levels = JSON.parse(raw);

  if (!Array.isArray(levels)) {
    throw new Error(`Expected JSON array of levels in ${args.file}`);
  }

  if (args.levelId) {
    levels = levels.filter((l) => l.id === args.levelId);
    if (levels.length === 0) {
      throw new Error(`Level ID "${args.levelId}" not found in ${args.file}`);
    }
  }

  const results = [];
  for (const level of levels) {
    const t0 = performance.now();
    const audit = solveLevel(level);
    const ms = (performance.now() - t0).toFixed(1);
    const { status, warnings } = evaluateAudit(level, audit);
    results.push({ level, audit, status, warnings, ms });

    const naiveTxt = audit.naiveCoverCount === null ? '-' : String(audit.naiveCoverCount);
    const warnTxt = warnings.length ? ` [${warnings.join('; ')}]` : '';
    console.log(
      `${status.padEnd(4)} | ${level.id.padEnd(22)} | sols=${audit.rawSolutions}/${audit.uniqueEffectiveSolutions} (${(audit.solutionRatio * 100).toFixed(2)}% of ${audit.totalPlacements}) | naive=${naiveTxt} nm=${audit.nearMissCount} depth=${audit.couplingDepth} | ticks=${audit.minTicks}-${audit.maxTicks} | ${ms}ms${warnTxt}`
    );
  }

  if (args.report) {
    const md = generateReportMarkdown(results);
    const outPath = path.resolve(process.cwd(), 'docs/CRITIQUE_REPORT.md');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, md, 'utf8');
    console.log(`\nWrote ${outPath} (${md.split('\n').length} lines)`);
  }
}

main();
