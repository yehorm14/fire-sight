import { env } from 'node:process';
import { createVercelConfig } from './csp-config.mjs';

export const config = createVercelConfig(env);
