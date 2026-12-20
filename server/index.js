import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCtx } from './ctx.js';
import { createApp } from './app.js';
import { seedAll } from './seed.js';
import { sweep } from './lifecycle.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(__dir, 'data', 'chalo.sqlite');
const ctx = createCtx({ dbPath });
const seeded = seedAll(ctx);
const app = createApp(ctx);
const port = Number(process.env.PORT) || 3001;
setInterval(() => { try { sweep(ctx); } catch (e) { console.error('sweep failed', e); } }, 30000).unref();
const server = app.listen(port, () => {
  console.log(`Chalo API on http://localhost:${port} (dev tools ${ctx.devTools ? 'ON' : 'off'}) ${seeded.seeded ? 'seeded ' + seeded.events + ' events' : ''}`);
  fs.writeFileSync(path.join(__dir, 'READY'), `${port}\ncurl -s http://localhost:${port}/api/events | head -c 400\n`);
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
