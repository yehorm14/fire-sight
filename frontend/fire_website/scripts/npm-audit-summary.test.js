import { describe, expect, it } from 'vitest';
import { blockingFindings, cell, classify, renderSummary } from './npm-audit-summary.mjs';

const advisory = (title) => ({ title, url: `https://github.com/advisories/${title}`, severity: 'high' });
const report = (vulnerabilities) => ({ auditReportVersion: 2, vulnerabilities, metadata: {} });

const full = report({
  'cross-spawn': { name: 'cross-spawn', severity: 'critical', isDirect: false, via: [advisory('GHSA-a')], fixAvailable: true },
  eslint: { name: 'eslint', severity: 'high', isDirect: true, via: ['cross-spawn'], fixAvailable: false },
  postcss: { name: 'postcss', severity: 'moderate', isDirect: false, via: [advisory('GHSA-b')], fixAvailable: true },
  leaflet: { name: 'leaflet', severity: 'low', isDirect: true, via: [advisory('GHSA-c')], fixAvailable: true },
});
const production = report({
  leaflet: { name: 'leaflet', severity: 'low', isDirect: true, via: [advisory('GHSA-c')], fixAvailable: true },
});

describe('npm audit summary', () => {
  it('separates development-tool findings from production findings', () => {
    const classified = classify(full, production);
    expect(classified.production.map((item) => item.name)).toEqual(['leaflet']);
    expect(classified.development.map((item) => item.name)).toEqual(['cross-spawn', 'eslint', 'postcss']);
  });

  it('blocks on high and critical findings only', () => {
    const blocking = blockingFindings(classify(full, production));
    expect(blocking.map((item) => item.name)).toEqual(['cross-spawn', 'eslint']);
    expect(blockingFindings(classify(production, production))).toEqual([]);
  });

  it('lists high and critical development findings in the summary', () => {
    const summary = renderSummary(classify(full, production));
    expect(summary).toContain('| Development tools | 1 | 1 | 1 | 0 | 0 |');
    expect(summary).toContain('| Production | 0 | 0 | 0 | 1 | 0 |');
    expect(summary).toContain('[GHSA-a](https://github.com/advisories/GHSA-a)');
    expect(summary).toContain('| eslint | high | yes | no | via another vulnerable package |');
    expect(summary).not.toContain('| postcss |');
    expect(summary).toContain('**Blocking:** 2 high or critical');
  });

  it('fails loudly when npm audit could not produce a report', () => {
    const failed = { error: { code: 'ENOAUDIT', summary: 'audit endpoint returned an error' } };
    expect(() => classify(failed, production)).toThrow(/full lockfile report is not usable: audit endpoint/);
    expect(() => classify(full, {})).toThrow(/production report is not usable/);
  });
});

describe('cell', () => {
  it('escapes backslashes before pipes so a title cannot break out of its table cell', () => {
    expect(cell('a|b')).toBe('a\\|b');
    expect(cell('a\\|b')).toBe('a\\\\\\|b');
    expect(cell('line\none')).toBe('line one');
  });
});
