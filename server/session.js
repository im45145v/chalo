// Session tokens: 30 days of inactivity (sliding) then expired. Uses the real clock (like OTP limits), not the simulated one.
export const SESSION_TTL_MS = 30 * 24 * 3600000;
const TOUCH_EVERY_MS = 3600000;

export const bearerOf = (req) => { const m = /^Bearer (.{1,200})$/.exec(req.headers.authorization || ''); return m ? m[1] : null; };

/** Returns the user for a valid, unexpired bearer token (and slides the expiry), else null. */
export function resolveSession(ctx, req, now = Date.now()) {
  const t = bearerOf(req);
  if (!t) return null;
  const s = ctx.get('SELECT token, user_id, created_at, last_used_at FROM sessions WHERE token=?', t);
  if (!s) return null;
  const last = Date.parse(s.last_used_at || s.created_at);
  if (!(now - last < SESSION_TTL_MS)) { ctx.run('DELETE FROM sessions WHERE token=?', t); return null; }
  if (now - last > TOUCH_EVERY_MS) ctx.run('UPDATE sessions SET last_used_at=? WHERE token=?', new Date(now).toISOString(), t);
  return ctx.get('SELECT * FROM users WHERE id=?', s.user_id) || null;
}

export function createSession(ctx, token, userId) {
  const iso = new Date().toISOString();
  ctx.run('INSERT INTO sessions(token,user_id,created_at,last_used_at) VALUES (?,?,?,?)', token, userId, iso, iso);
}
export function purgeExpiredSessions(ctx, now = Date.now()) {
  return ctx.run(`DELETE FROM sessions WHERE COALESCE(last_used_at, created_at) < ?`, new Date(now - SESSION_TTL_MS).toISOString()).changes;
}
