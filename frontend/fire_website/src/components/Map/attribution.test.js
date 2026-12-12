import { describe, expect, it } from 'vitest';
import { parseAttribution } from './attribution';

describe('parseAttribution', () => {
  it('keeps plain text as one part', () => {
    expect(parseAttribution('Tiles by Example')).toEqual([{ text: 'Tiles by Example' }]);
  });

  it('links HTTPS anchors and keeps HTTP credit as text', () => {
    expect(parseAttribution('© <a href="https://a.example/x">A</a> and <a href=\'http://b.example\'>B</a>')).toEqual([
      { text: '© ' },
      { text: 'A', href: 'https://a.example/x' },
      { text: ' and B' },
    ]);
  });

  it('keeps text from unsupported markup and escaped tags', () => {
    expect(parseAttribution('<b>x</b><a href="javascript:alert(1)">j</a>&lt;i&gt;&amp;')).toEqual([{ text: 'xj<i>&' }]);
  });

  it('stays fast and does not throw on very long unclosed markup', () => {
    const start = performance.now();
    expect(() => parseAttribution('<a href= '.repeat(20000))).not.toThrow();
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('handles missing values', () => {
    expect(parseAttribution(undefined)).toEqual([]);
    expect(parseAttribution('')).toEqual([]);
  });
});
