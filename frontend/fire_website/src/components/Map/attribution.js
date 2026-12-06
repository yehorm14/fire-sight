// Turns a configured attribution string into plain parts that React can render as text and links.
// Only <a href="http(s)://...">text</a> is understood. Any other markup is dropped, so the value
// never reaches the page as HTML.

const MAX_LENGTH = 2000;
const LINK =/<a\s+(?:[^>]*?\s)?href\s*=\s*(?:"(https?:\/\/[^"\s<>]*)"|'(https?:\/\/[^'\s<>]*)')[^>]*>([\s\S]*?)<\/a\s*>/gi;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", copy: '©', '#39': "'", '#169': '©' };

const toText = (markup) => markup
  .replace(/<[^>]*>/g, '')
  .replace(/&(amp|lt|gt|quot|apos|copy|#39|#169);/g, (_match, name) => ENTITIES[name]);

/** Returns [{ text }, { text, href }, ...] with empty parts removed. */
export function parseAttribution(value) {
  // Real credits are short. The cap keeps pathological build-time values from slowing the scan.
  const source = String(value ?? '').slice(0, MAX_LENGTH);
  const parts = [];
  let last = 0;
  for (const match of source.matchAll(LINK)) {
    parts.push({ text: toText(source.slice(last, match.index)) });
    parts.push({ text: toText(match[3]), href: match[1] ?? match[2] });
    last = match.index + match[0].length;
  }
  parts.push({ text: toText(source.slice(last)) });
  return parts.filter((part) => part.text.trim());
}
