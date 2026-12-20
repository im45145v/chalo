// Production hardening: security headers, PII-safe structured logs, write rate limiting, go-live checklist.
import crypto from 'node:crypto';

export const CSP = [
  "default-src 'self'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", "object-src 'none'",
  "script-src 'self'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:", "connect-src 'self'", "manifest-src 'self'", "worker-src 'self'",
].join('; ');

export function securityHeaders({ prod = false } = {}) {
  return (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    res.set('Permissions-Policy', 'geolocation=(self), camera=(), microphone=(), payment=(self)');
    res.set('Cross-Origin-Opener-Policy', 'same-origin');
    if (!req.path.startsWith('/api/') || req.path.startsWith('/api/uploads')) res.set('Content-Security-Policy', CSP);
    if (prod) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  };
}

// ---- PII redaction
const RULES = [
  [/(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/g, '[phone]'],
  [/\d[\d\s-]{8,}\d/g, '[digits]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]'],
  [/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [token]'],
  [/\b[a-f0-9]{24,}\b/gi, '[token]'],
];
export function redact(input) {
  let t = String(input ?? '');
  for (const [re, to] of RULES) t = t.replace(re, to);
  return t;
}
/** Path with share tokens / phone-like segments hidden. Query VALUES are never logged, only keys. */
export function safePath(url) {
  const [path, qs] = String(url).split('?');
  const p = redact(path.replace(/\/(share|s)\/[^/]+/, '/$1/[token]'));
  const keys = qs ? [...new Set(qs.split('&').map((x) => x.split('=')[0]))].join(',') : '';
  return keys ? `${p}?${redact(keys)}=*` : p;
}

export function logLine(sink, level, obj) {
  const line = {};
  for (const [k, v] of Object.entries({ ts: new Date().toISOString(), level, ...obj })) line[k] = typeof v === 'string' && !['ts', 'level', 'id', 'method'].includes(k) ? redact(v) : v;
  sink(JSON.stringify(line));
}
export function requestLogger({ sink = console.log, enabled = true } = {}) {
  return (req, res, next) => {
    if (!enabled) return next();
    const t0 = process.hrtime.bigint(), id = crypto.randomBytes(4).toString('hex');
    res.set('X-Request-Id', id);
    res.on('finish', () => logLine(sink, res.statusCode >= 500 ? 'error' : 'info', { msg: 'req', id, method: req.method, path: safePath(req.originalUrl || req.url), status: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10 }));
    next();
  };
}

// ---- rate limit on writes (fixed window, per user token or IP)
export function writeRateLimiter({ max = 120, anonMax = 30, windowMs = 60000, now = () => Date.now() } = {}) {
  const buckets = new Map();
  let lastSweep = 0;
  return (req, res, next) => {
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return next();
    const p = req.path;
    if (p.startsWith('/api/dev/') || p.startsWith('/api/webhooks/')) return next();
    const t = now();
    if (t - lastSweep > windowMs) { lastSweep = t; for (const [k, v] of buckets) if (v.reset <= t) buckets.delete(k); }
    const auth = req.headers.authorization, authed = !!auth;
    const key = authed ? 'u:' + crypto.createHash('sha256').update(auth).digest('hex').slice(0, 16) : 'ip:' + req.ip;
    let b = buckets.get(key);
    if (!b || b.reset <= t) { b = { n: 0, reset: t + windowMs }; buckets.set(key, b); }
    b.n++;
    if (b.n > (authed ? max : anonMax)) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((b.reset - t) / 1000))));
      return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again in a minute.' } });
    }
    next();
  };
}

// ---- go-live checklist
export function goLiveChecklist(env, ctx) {
  const items = [];
  const add = (ok, item, hint) => items.push({ ok, item, hint: ok ? '' : hint });
  add(ctx.otpService.mode === 'provider' && ctx.otpService.provider !== 'console', 'OTP login uses a real provider (random per-send codes)', 'Set OTP_PROVIDER to a real SMS/WhatsApp adapter. Today: ' + (ctx.otpService.mode === 'static' ? 'one shared OTP_CODE' : ctx.otpService.mode === 'provider' ? 'console provider (codes are printed to stdout)' : 'DISABLED'));
  add(ctx.otpService.enabled, 'OTP login is enabled at all', 'Set OTP_PROVIDER=console (pilot) or OTP_CODE');
  add(!!env.MOCK_WEBHOOK_SECRET, 'MOCK_WEBHOOK_SECRET is set', 'Set MOCK_WEBHOOK_SECRET, or webhooks stay disabled');
  add(false, 'Real payment provider (Razorpay/Cashfree) integrated', 'Payments are MOCK. Deposits are not real money. Do not take real bookings yet');
  add(false, 'WhatsApp/SMS provider connected to outbound_messages', 'Messages are only queued (mock). Implement a worker that drains outbound_messages');
  add(/^https:\/\//.test(env.PUBLIC_URL || ''), 'PUBLIC_URL is an https URL', 'Set PUBLIC_URL=https://your.domain for share links and link previews');
  add(!ctx.devTools, 'Dev tools are off', 'Unset DEV_TOOLS');
  add(!!env.DB_PATH && !/^:memory:$/.test(env.DB_PATH), 'DB_PATH points at a persistent disk', 'Set DB_PATH to a mounted volume; SQLite on ephemeral disk loses data on every deploy');
  add(!!env.UPLOAD_DIR, 'UPLOAD_DIR points at a persistent disk', 'Set UPLOAD_DIR to a mounted volume (host photos live there)');
  add(!!env.TRUST_PROXY, 'TRUST_PROXY set when behind a proxy/CDN', 'Set TRUST_PROXY=1 so rate limits use the real client IP');
  add(false, 'Automated DB backups configured', 'Back up DB_PATH and UPLOAD_DIR (e.g. nightly snapshot); not automated by Chalo');
  add(!ctx.get('SELECT 1 x FROM users WHERE demo=1'), 'Demo seed data removed', 'Start with SEED_DEMO=0 (and use a fresh DB_PATH). Demo events/users are fake');
  return items;
}
export function formatChecklist(items) {
  const lines = ['', '=== Chalo go-live checklist (NODE_ENV=production) ==='];
  for (const i of items) lines.push(`${i.ok ? '[ok]  ' : '[TODO]'} ${i.item}${i.ok ? '' : '\n         -> ' + i.hint}`);
  const todo = items.filter((i) => !i.ok).length;
  lines.push(`${todo} item${todo === 1 ? '' : 's'} need attention before real users.`, '');
  return lines.join('\n');
}
