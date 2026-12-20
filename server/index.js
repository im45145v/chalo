import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCtx } from './ctx.js';
import { createApp } from './app.js';
import { seedAll } from './seed.js';
import { seedCities } from './cities.js';
import { sweep } from './lifecycle.js';
import { goLiveChecklist, formatChecklist, logLine, productionStartupErrors, demoSeedEnabled } from './hardening.js';
import { housekeeping } from './housekeeping.js';

const __dir = path.dirname(fileURLToPath(import.meta.url));
// Refuse to boot in production with demo-grade settings (shared OTP, demo data, unauthenticated mock webhook, no public URL).
const startupErrors = productionStartupErrors(process.env);
if (startupErrors.length) {
  console.error('\n[FATAL] Chalo will not start in production with these settings:\n' + startupErrors.map((e) => '  - ' + e).join('\n') + '\n');
  process.exit(1);
}
const dbPath = process.env.DB_PATH || path.join(__dir, 'data', 'chalo.sqlite');
const ctx = createCtx({ dbPath });
const prod = process.env.NODE_ENV === 'production';
const seeded = demoSeedEnabled(process.env) ? seedAll(ctx) : (seedCities(ctx), { seeded: false });
if (prod) ctx.run('UPDATE users SET is_admin=0 WHERE demo=1 AND is_admin=1'); // no default demo admin in production
// admin bootstrap: only via ADMIN_PHONES (applied here and again at login/signup)
for (const ph of ctx.adminPhones()) ctx.run('UPDATE users SET is_admin=1 WHERE phone=?', ph);
for (const w of ctx.otpService.warnings) console.warn('[startup warning] ' + w);
if (prod) console.log(formatChecklist(goLiveChecklist(process.env, ctx)));
const app = createApp(ctx, { log: prod || process.env.REQUEST_LOG === '1' });
const port = Number(process.env.PORT) || 3001;
setInterval(() => { try { sweep(ctx); } catch (e) { logLine(console.error, 'error', { msg: 'sweep failed', error: String(e?.message || e) }); } }, 30000).unref();
setInterval(() => { try { housekeeping(ctx); } catch (e) { logLine(console.error, 'error', { msg: 'housekeeping failed', error: String(e?.message || e) }); } }, 5 * 60000).unref();
const server = app.listen(port, () => {
  console.log(`Chalo API on http://localhost:${port} (dev tools ${ctx.devTools ? 'ON' : 'off'}) ${seeded.seeded ? 'seeded ' + seeded.events + ' events' : ''}`);
  if (!prod) fs.writeFileSync(path.join(__dir, 'READY'), `${port}\ncurl -s http://localhost:${port}/api/events | head -c 400\n`);
});
process.on('SIGTERM', () => server.close(() => process.exit(0)));
