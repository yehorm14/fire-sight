// `npm run check:controls`: serve dist/ with the Vercel header policy and run
// the 375 px explorer controls check against it. Build first with the same
// VITE_* values (see docs/explorer-layout/controls.md); the API must already
// be running at FIRE_SIGHT_BACKEND_URL.
import { spawn } from 'node:child_process';
import { env, execPath, exit } from 'node:process';
import { fileURLToPath } from 'node:url';
import { createVercelConfig } from '../csp-config.mjs';
import { createDistServer } from './serve-dist.mjs';

const origin = new URL(env.FIRE_SIGHT_FRONTEND_URL ?? 'http://localhost:15692');
const root = fileURLToPath(new URL('../dist/', import.meta.url));
const config = createVercelConfig(env, { allowLoopbackHttp: true });
const server = createDistServer({ root, config });

await new Promise((done, fail) => server.once('error', fail).listen(Number(origin.port), origin.hostname, done));
const check = spawn(execPath, [fileURLToPath(new URL('./check-explorer-controls.mjs', import.meta.url))], {
  env: { ...env, FIRE_SIGHT_FRONTEND_URL: origin.origin },
  stdio: 'inherit',
});
const code = await new Promise((done) => check.once('exit', (status, signal) => done(signal ? 1 : status)));
server.close();
exit(code ?? 1);
