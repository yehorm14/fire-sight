const openFreeMap = 'https://tiles.openfreemap.org';
// The map's optional live traffic feed. Only the two paths under this one, and only for connections.
const councilTraffic = 'https://api.glasgow.gov.uk/traffic/v1/movement/';
/** The planning flood zones of England, Wales and Scotland, asked for only while they are switched on. */
const floodZones = [
  'https://environment.data.gov.uk/spatialdata/flood-map-for-planning-flood-zones/wms', 'https://datamap.gov.wales/geoserver/ows',
  'https://map.sepa.org.uk/server/rest/services/Open/Flood_Maps/MapServer/export',
];
/** The Environment Agency's live flood warnings and their areas, asked for only while they are switched on. */
const floodWarnings = 'https://environment.data.gov.uk/flood-monitoring/id/';
const loopbackHosts = new Set(['localhost', '127.0.0.1']);
const dnsLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function serviceOrigin(value, option, allowLoopbackHttp) {
  if (!value) return null;
  if (!value.includes('\\') && /^(?:\/(?!\/)|\.{1,2}\/)/.test(value)) return null;

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${option} must be a site-relative path or an HTTPS URL.`);
  }
  const hostname = url.hostname.replace(/\.$/, '');
  const loopback = loopbackHosts.has(hostname);
  const localHttp = allowLoopbackHttp && loopback && url.protocol === 'http:';
  const labels = hostname.split('.');
  const dnsHost = !loopback && hostname.length <= 253 && labels.every((label) => dnsLabel.test(label))
    && /[a-z]/i.test(labels.at(-1));
  const safeHost = dnsHost || (allowLoopbackHttp && loopback);
  const safePort = !url.port || (/^\d+$/.test(url.port) && Number(url.port) > 0);
  if ((url.protocol !== 'https:' && !localHttp) || url.username || url.password || !safeHost || !safePort) {
    throw new Error(`${option} must use an HTTPS URL with a valid hostname and no credentials.`);
  }
  return url.origin;
}

export function createVercelConfig(values, { allowLoopbackHttp = false } = {}) {
  const connections = new Set(["'self'"]);
  const images = new Set(["'self'", 'data:', 'blob:']);

  const backend = serviceOrigin(values.VITE_BACKEND_URL?.trim(), 'VITE_BACKEND_URL', allowLoopbackHttp);
  if (backend) connections.add(backend);
  if (values.VITE_MAP_BASEMAP !== 'boundaries') {
    connections.add(openFreeMap);
    images.add(openFreeMap);
  }
  connections.add(councilTraffic);
  for (const service of floodZones) connections.add(service);
  connections.add(floodWarnings);

  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src ${[...images].join(' ')}`,
    `connect-src ${[...connections].join(' ')}`,
    "font-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ');

  return {
    framework: 'vite',
    installCommand: 'npm ci --ignore-scripts',
    buildCommand: 'npm run build',
    outputDirectory: 'dist',
    headers: [{
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: policy },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'geolocation=(), camera=(), microphone=()' },
      ],
    }, {
      // The map's data files have no content hash in their names and refer to each other, so a
      // cached copy is checked with the server before each use: never old files beside new ones.
      source: '/data/(city3d|water)/(.*)',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }],
    }],
  };
}
