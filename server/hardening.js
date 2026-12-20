// Production hardening: security headers, PII-safe structured logs, write rate limiting, go-live checklist.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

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
    res.set('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(), payment=(self)');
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

// ---- rate limit on writes (fixed window). The session is resolved first (req.user, set by the auth middleware):
// a valid token is bucketed per user; a missing/invalid token falls back to the client IP (set TRUST_PROXY behind a proxy).
export function writeRateLimiter({ max = 120, anonMax = 30, windowMs = 60000, now = () => Date.now(), maxKeys = 50000 } = {}) {
  const buckets = new Map();
  let lastSweep = 0;
  return (req, res, next) => {
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) return next();
    const p = req.path;
    if (p.startsWith('/api/dev/') || p.startsWith('/api/webhooks/')) return next();
    const t = now();
    if (t - lastSweep > windowMs || buckets.size > maxKeys) {
      lastSweep = t;
      for (const [k, v] of buckets) if (v.reset <= t) buckets.delete(k);
      if (buckets.size > maxKeys) { let drop = buckets.size - maxKeys; for (const k of buckets.keys()) { if (drop-- <= 0) break; buckets.delete(k); } }
    }
    const authed = !!req.user;
    const key = authed ? 'u:' + req.user.id : 'ip:' + req.ip;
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

// ---- production startup guard: refuse to boot with demo-grade settings
export const demoSeedEnabled = (env) => (env.NODE_ENV === 'production' ? env.SEED_DEMO === '1' : env.SEED_DEMO !== '0');
export function productionStartupErrors(env) {
  if (env.NODE_ENV !== 'production') return [];
  const e = [];
  if (env.OTP_CODE) e.push('OTP_CODE is set: one shared login code lets anyone log in as anyone. Unset OTP_CODE and use OTP_PROVIDER.');
  if (env.SEED_DEMO === '1') e.push('SEED_DEMO=1: demo users, demo admin and fake events must never be created in production. Unset SEED_DEMO (it defaults to off in production).');
  if (env.MOCK_PAYMENTS !== '0' && !env.MOCK_WEBHOOK_SECRET) e.push('Mock payments are on (MOCK_PAYMENTS is not 0) but MOCK_WEBHOOK_SECRET is not set. Set MOCK_WEBHOOK_SECRET to a long random value, or set MOCK_PAYMENTS=0.');
  if (!/^https:\/\/[^\s/]+/i.test(env.PUBLIC_URL || '')) e.push('PUBLIC_URL must be set to your https URL (e.g. https://chalo.example). Links are never built from the Host header.');
  return e;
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

// ---- response compression (brotli > gzip) for text-like responses. No dependency; compressed static assets are cached in memory.
const COMPRESSIBLE = /^(?:text\/|application\/(?:json|javascript|xml|manifest\+json)|image\/svg\+xml)/i;
export function compression({ threshold = 1024, cacheMax = 64 } = {}) {
  const cache = new Map();
  return (req, res, next) => {
    res.append('Vary', 'Accept-Encoding');
    const ae = String(req.headers['accept-encoding'] || '');
    const enc = /\bbr\b/i.test(ae) ? 'br' : /\bgzip\b/i.test(ae) ? 'gzip' : null;
    if (!enc || req.method === 'HEAD') return next();
    const write = res.write.bind(res), end = res.end.bind(res);
    let chunks = null, decided = false;
    const decide = () => {
      decided = true;
      const ct = String(res.getHeader('Content-Type') || '');
      if (res.statusCode !== 200 || res.getHeader('Content-Encoding') || !COMPRESSIBLE.test(ct) || /no-transform/i.test(String(res.getHeader('Cache-Control') || ''))) { res.write = write; res.end = end; return false; }
      chunks = []; return true;
    };
    const toBuf = (c, e) => (c == null ? null : Buffer.isBuffer(c) ? c : Buffer.from(c, typeof e === 'string' ? e : 'utf8'));
    res.write = (c, e, cb) => { if (!decided && !decide()) return write(c, e, cb); const b = toBuf(c, e); if (b) chunks.push(b); if (typeof e === 'function') e(); else if (typeof cb === 'function') cb(); return true; };
    res.end = (c, e, cb) => {
      if (!decided && !decide()) return end(c, e, cb);
      if (typeof c === 'function') { cb = c; c = null; } else if (typeof e === 'function') { cb = e; e = null; }
      const b = toBuf(c, e); if (b) chunks.push(b);
      const body = Buffer.concat(chunks);
      res.write = write; res.end = end;
      if (body.length < threshold) { res.setHeader('Content-Length', body.length); return end(body, cb); }
      const etag = res.getHeader('ETag'), key = etag ? `${enc}|${req.originalUrl}|${etag}` : null;
      let out = key ? cache.get(key) : null;
      if (!out) {
        out = enc === 'br' ? zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: key ? 5 : 3, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length } }) : zlib.gzipSync(body, { level: key ? 9 : 6 });
        if (key) { if (cache.size >= cacheMax) cache.delete(cache.keys().next().value); cache.set(key, out); }
      }
      res.setHeader('Content-Encoding', enc); res.setHeader('Content-Length', out.length);
      return end(out, cb);
    };
    next();
  };
}
