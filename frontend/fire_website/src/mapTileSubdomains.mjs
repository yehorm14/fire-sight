const defaultSubdomains = ['a', 'b', 'c'];
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function tileSubdomains(value) {
  if (!value?.trim()) return defaultSubdomains;
  const labels = value.split(',').map((label) => label.trim());
  if (!labels.every((label) => dnsLabel.test(label))) {
    throw new Error('VITE_MAP_TILE_SUBDOMAINS must be a comma-separated list of subdomains.');
  }
  return [...new Set(labels)];
}
