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
    uploadDir: uploadDir || env.UPLOAD_DIR || path.join(__dir, 'uploads'),
    mockSecret: env.MOCK_WEBHOOK_SECRET || (isProd(env) ? null : crypto.randomBytes(16).toString('hex')),
    get: (sql, ...p) => stmt(sql).get(...norm(p)),
    all: (sql, ...p) => stmt(sql).all(...norm(p)),
    run: (sql, ...p) => stmt(sql).run(...norm(p)),
    nowMs() { return Date.now() + (this.get('SELECT offset_ms FROM sim_clock WHERE id=1')?.offset_ms || 0); },
    nowISO() { return new Date(this.nowMs()).toISOString(); },
    advance(hours) { this.run('UPDATE sim_clock SET offset_ms = offset_ms + ? WHERE id=1', Math.round(hours * 3600000)); },
    clearStmts() { cache.clear(); },
    otp: { sends: new Map(), fails: new Map(), reset() { this.sends.clear(); this.fails.clear(); } },
    otpService: null,
  };
  ctx.otpService = createOtpService(env);
  ctx.otpCode = ctx.otpService.staticCode;
  return ctx;
}
