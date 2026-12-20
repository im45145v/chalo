import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCtx } from './ctx.js';
import { createApp } from './app.js';
import { seedAll } from './seed.js';
import { seedCities } from './cities.js';
import { sweep } from './lifecycle.js';
import { goLiveChecklist, formatChecklist, logLine } from './hardening.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DB_PATH || path.join(__dir, 'data', 'chalo.sqlite');
const ctx = createCtx({ dbPath });
const seeded = process.env.SEED_DEMO === '0' ? (seedCities(ctx), { seeded: false }) : seedAll(ctx);
const prod = process.env.NODE_ENV === 'production';
for (const w of ctx.otpService.warnings) console.warn('[startup warning] ' + w);
if (prod && !ctx.mockSecret) console.warn('[startup warning] MOCK_WEBHOOK_SECRET is not set: the mock payment webhook is disabled.');
if (prod) console.log(formatChecklist(goLiveChecklist(process.env, ctx)));
const app = createApp(ctx, { log: prod || process.env.REQUEST_LOG === '1' });
const port = Number(process.env.PORT) || 3001;
setInterval(() => { try { sweep(ctx); } catch (e) { logLine(console.error, 'error', { msg: 'sweep failed', error: String(e?.message || e) }); } }, 30000).unref();
const server = app.listen(port, () => {
  console.log(`Chalo API on http://localhost:${port} (dev tools ${ctx.devTools ? 'ON' : 'off'}) ${seeded.seeded ? 'seeded ' + seeded.events + ' events' : ''}`);
  fs.writeFileSync(path.join(__dir, 'READY'), `${port}\ncurl -s http://localhost:${port}/api/events | head -c 400\n`);
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
