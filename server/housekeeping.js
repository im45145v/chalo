// Periodic janitor (index.js runs it every few minutes): expired sessions, abuse-counter maps, orphan uploads.
import { purgeExpiredSessions } from './session.js';
import { cleanupOrphans } from './uploads.js';

let lastOrphans = 0;
export function housekeeping(ctx, { now = Date.now(), orphanEveryMs = 3600000 } = {}) {
  const out = { sessions: purgeExpiredSessions(ctx, now), orphans: null };
  ctx.otp.sweep(now, true);
  if (now - lastOrphans >= orphanEveryMs) { lastOrphans = now; out.orphans = cleanupOrphans(ctx); }
  return out;
}
