// Serve a production build (dist/) with the headers vercel.mjs sends, so
// browser checks run under the deployed Content Security Policy.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.geojson': 'application/geo+json',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.mjs': 'text/javascript; charset=utf-8',
  '.pbf': 'application/x-protobuf',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

// Vercel `source` patterns used here are anchored regular expressions on the path.
export function headersFor(config, pathname) {
  return (config.headers ?? [])
    .filter(({ source }) => new RegExp(`^${source}$`).test(pathname))
    .flatMap(({ headers }) => headers);
}

export function resolveAsset(root, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const base = resolve(root);
  const file = resolve(join(base, decoded.endsWith('/') ? `${decoded}index.html` : decoded));
  return file === base || file.startsWith(base + sep) ? file : null;
}

export function createDistServer({ root, config }) {
  return createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://localhost');
    for (const { key, value } of headersFor(config, pathname)) response.setHeader(key, value);
    const file = resolveAsset(root, pathname);
    const info = file && await stat(file).catch(() => null);
    if (!['GET', 'HEAD'].includes(request.method) || !info?.isFile()) {
      response.writeHead(info?.isFile() ? 405 : 404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(info?.isFile() ? 'Method not allowed' : 'Not found');
      return;
    }
    // A validator, as Vercel sends, so that revalidating an unchanged file costs no download.
    const etag = `W/"${info.size}-${Math.trunc(info.mtimeMs)}"`;
    response.setHeader('ETag', etag);
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304);
      response.end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Content-Length': info.size,
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).pipe(response);
  });
}
