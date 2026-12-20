import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createOtpService, isProd } from './otp.js';

const LOCAL_HOSTS = ['', 'localhost', '127.0.0.1', '::1', '0.0.0.0'];
/** Dev tools are opt-in (DEV_TOOLS=1), never in production, never when HOST is non-local. */
export function resolveDevTools(env = process.env) {
  if (env.NODE_ENV === 'production') return false;
  if (!LOCAL_HOSTS.includes(String(env.HOST || '').toLowerCase())) return false;
  return env.DEV_TOOLS === '1';
}

export function parseAdminPhones(v) {
  return String(v || '').split(/[,\s;]+/).map((x) => x.replace(/\D/g, '').slice(-10)).filter((d) => /^[6-9]\d{9}$/.test(d)).map((d) => '+91' + d);
}

const WINDOW_MS = 10 * 60000, MAX_KEYS = 20000;
/** In-memory OTP abuse counters. All maps are swept and size-bounded. Uses the real clock. */
export function createOtpLimits() {
  const o = {
    sends: new Map(), ipSends: new Map(), fails: new Map(), phoneFails: new Map(), hookFails: new Map(), lastSweep: 0,
    WINDOW_MS,
    bump(map, key, now = Date.now()) { const arr = (map.get(key) || []).filter((t) => now - t < WINDOW_MS); arr.push(now); map.delete(key); map.set(key, arr); if (map.size > MAX_KEYS) o.sweep(now, true); return arr.length; },
    count(map, key, now = Date.now()) { return (map.get(key) || []).filter((t) => now - t < WINDOW_MS).length; },
    last(map, key) { const a = map.get(key); return a && a.length ? a[a.length - 1] : 0; },
    sweep(now = Date.now(), force = false) {
      if (!force && now - o.lastSweep < 60000) return;
      o.lastSweep = now;
      for (const m of [o.sends, o.ipSends, o.fails, o.phoneFails, o.hookFails]) {
        for (const [k, v] of m) if (!v.length || now - v[v.length - 1] >= WINDOW_MS) m.delete(k);
        if (m.size > MAX_KEYS) { let drop = m.size - MAX_KEYS; for (const k of m.keys()) { if (drop-- <= 0) break; m.delete(k); } } // oldest first (insertion order)
      }
    },
    reset() { for (const m of [o.sends, o.ipSends, o.fails, o.phoneFails, o.hookFails]) m.clear(); },
  };
  return o;
}

const __dir = path.dirname(fileURLToPath(import.meta.url));
export function createCtx({ dbPath = ':memory:', devTools, env = process.env, uploadDir } = {}) {
  const db = openDb(dbPath);
  const cache = new Map();
  const stmt = (sql) => { let s = cache.get(sql); if (!s) { s = db.prepare(sql); cache.set(sql, s); } return s; };
  const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
  const ctx = {
    db, dbPath, txDepth: 0,
    devTools: devTools ?? resolveDevTools(env),
    isProd: isProd(env),
    publicUrl: String(env.PUBLIC_URL || '').replace(/\/+$/, ''),
    uploadDir: uploadDir || env.UPLOAD_DIR || path.join(__dir, 'uploads'),
    mockSecret: env.MOCK_WEBHOOK_SECRET || (isProd(env) ? null : crypto.randomBytes(16).toString('hex')),
    get: (sql, ...p) => stmt(sql).get(...norm(p)),
    all: (sql, ...p) => stmt(sql).all(...norm(p)),
    run: (sql, ...p) => stmt(sql).run(...norm(p)),
    nowMs() { return Date.now() + (this.get('SELECT offset_ms FROM sim_clock WHERE id=1')?.offset_ms || 0); },
    nowISO() { return new Date(this.nowMs()).toISOString(); },
    advance(hours) { this.run('UPDATE sim_clock SET offset_ms = offset_ms + ? WHERE id=1', Math.round(hours * 3600000)); },
    clearStmts() { cache.clear(); },
    env,
    otp: createOtpLimits(),
    /** Mock payments are the only provider today; the flag disables both mock-pay and the mock webhook. */
    mockPaymentsOn() { return this.env.MOCK_PAYMENTS !== '0'; },
    /** mock-pay (the in-app "pay" button) is never available in production. */
    mockPayEnabled() { return !this.isProd && this.mockPaymentsOn(); },
    /** Base URL for links we hand out. PUBLIC_URL only: the Host header is never trusted (dev falls back to our own listening port). */
    baseUrl(req) { return this.publicUrl || `http://localhost:${req?.socket?.localPort || process.env.PORT || 3001}`; },
    adminPhones() { return parseAdminPhones(this.env.ADMIN_PHONES); },
    otpService: null,
  };
  ctx.otpService = createOtpService(env);
  ctx.otpCode = ctx.otpService.staticCode;
  return ctx;
}
