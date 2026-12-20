import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCtx } from './ctx.js';
import { seedAll } from './seed.js';
const ctx = createCtx({ dbPath: process.env.DB_PATH || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data', 'chalo.sqlite') });
console.log(seedAll(ctx, { reset: true }));
