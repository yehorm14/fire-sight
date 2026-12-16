// Summarise two `npm audit --json` reports for the CI job summary: one for the
// full lockfile and one with `--omit=dev`. Packages only in the full report are
// development tools (lint, test, build). High and critical findings in either
// scope fail the step; lower severities are listed but do not block.
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SEVERITIES = ['critical', 'high', 'moderate', 'low', 'info'];
export const BLOCKING_SEVERITIES = new Set(['critical', 'high']);

function vulnerabilities(report, label) {
  if (!report || typeof report !== 'object' || report.error || typeof report.vulnerabilities !== 'object') {
    const detail = report?.error?.summary ?? report?.error?.code ?? 'no vulnerabilities field';
    throw new Error(`npm audit ${label} report is not usable: ${detail}`);
  }
  return report.vulnerabilities;
}

function advisories(entry) {
  return (entry.via ?? [])
    .filter((via) => via && typeof via === 'object')
    .map((via) => ({ title: via.title ?? '', url: via.url ?? '' }));
}

export function classify(fullReport, productionReport) {
  const full = vulnerabilities(fullReport, 'full lockfile');
  const production = vulnerabilities(productionReport, 'production');
  const result = { production: [], development: [] };
  for (const [name, entry] of Object.entries(full)) {
    const scope = Object.hasOwn(production, name) ? 'production' : 'development';
    result[scope].push({
      name,
      severity: entry.severity,
      isDirect: Boolean(entry.isDirect),
      range: entry.range ?? '',
      fixAvailable: Boolean(entry.fixAvailable),
      advisories: advisories(entry),
    });
  }
  const rank = (item) => SEVERITIES.indexOf(item.severity);
  for (const items of Object.values(result)) {
    items.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }
  return result;
}

export function blockingFindings(classified) {
  return [...classified.production, ...classified.development]
    .filter((item) => BLOCKING_SEVERITIES.has(item.severity));
}

// Escape backslashes first so an advisory title cannot undo the pipe escape in the Markdown table.
export const cell = (text) => String(text).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');

function counts(items) {
  return SEVERITIES.map((severity) => items.filter((item) => item.severity === severity).length);
}

function table(items) {
  const rows = items
    .filter((item) => BLOCKING_SEVERITIES.has(item.severity))
    .map((item) => {
      const links = item.advisories.length
        ? item.advisories.map(({ title, url }) => (url ? `[${cell(title || url)}](${url})` : cell(title))).join('<br>')
        : 'via another vulnerable package';
      return `| ${cell(item.name)} | ${item.severity} | ${item.isDirect ? 'yes' : 'no'} | ${item.fixAvailable ? 'yes' : 'no'} | ${links} |`;
    });
  if (!rows.length) return 'No high or critical findings.\n';
  return ['| Package | Severity | Direct | Fix available | Advisories |', '| --- | --- | --- | --- | --- |', ...rows].join('\n') + '\n';
}

export function renderSummary(classified) {
  const header = `| Scope | ${SEVERITIES.join(' | ')} |\n| --- |${' --- |'.repeat(SEVERITIES.length)}`;
  const line = (label, items) => `| ${label} | ${counts(items).join(' | ')} |`;
  const blocking = blockingFindings(classified);
  return [
    '## npm audit (full lockfile)',
    '',
    header,
    line('Production', classified.production),
    line('Development tools', classified.development),
    '',
    '### High and critical: development tools',
    '',
    table(classified.development),
    '### High and critical: production',
    '',
    table(classified.production),
    blocking.length
      ? `**Blocking:** ${blocking.length} high or critical finding(s). Update the dependency (check open Dependabot PRs first).`
      : 'Nothing blocking: high and critical findings fail CI; moderate and lower are listed only.',
    '',
  ].join('\n');
}

function main([fullPath, productionPath]) {
  if (!fullPath || !productionPath) {
    console.error('usage: node scripts/npm-audit-summary.mjs <full-audit.json> <production-audit.json>');
    return 2;
  }
  const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
  const classified = classify(read(fullPath), read(productionPath));
  const summary = renderSummary(classified);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  console.log(summary);
  return blockingFindings(classified).length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
