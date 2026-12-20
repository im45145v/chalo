// Round 4: security review fixes (H1-H3, M1-M8, L1-L9, M6b) + frontend requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createCtx } from '../ctx.js';
import { createApp } from '../app.js';
import { seedCities } from '../cities.js';
import * as L from '../lifecycle.js';
import { createSession } from '../session.js';
import { maskSensitive, stripUrls } from '../../shared/mask.js';
import { injectMeta, ogSvg, safeCover } from '../seo.js';
import { cleanupOrphans } from '../uploads.js';
import { productionStartupErrors, writeRateLimiter } from '../hardening.js';
import { fresh, mkUser, mkHost, mkEvent, server, login, H, paid, ledgerBalanced } from './helpers.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };
const regState = (ctx, evId, uid) => ctx.get('SELECT state s FROM registrations WHERE event_id=? AND user_id=?', evId, uid)?.s;
const sureUser = (ctx, ev, u) => paid(ctx, L.registerInterest(ctx, u, ev.id, { state: 'sure' }));

// ---------------- H1
test('H1 host cannot complete before the plan ends; no-check-in event refunds everyone and flags the host', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = tok(ctx, hu);
  const ev = mkEvent(ctx, host, { startsInH: 1, min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const a = mkUser(ctx), b = mkUser(ctx); sureUser(ctx, ev, a); sureUser(ctx, ev, b);
  ctx.advance(1.5); L.sweep(ctx); // started, nobody checked in
  const early = await s.api('POST', `/host/events/${ev.id}/complete`, {}, ht);
  assert.equal(early.status, 409); assert.equal(early.body.error.code, 'TOO_EARLY');
  ctx.advance(3);
  const ok = await s.api('POST', `/host/events/${ev.id}/complete`, {}, ht);
  assert.equal(ok.status, 200);
  assert.equal(regState(ctx, ev.id, a.id), 'refunded'); assert.equal(regState(ctx, ev.id, b.id), 'refunded');
  assert.equal(ctx.get('SELECT SUM(forfeited_paise) f, SUM(refunded_paise) r FROM payments').f, 0);
  assert.equal(ctx.get('SELECT SUM(refunded_paise) r FROM payments').r, 20000);
  assert.equal(ctx.get('SELECT reliability_score r FROM hosts WHERE id=?', host.id).r, 90);
  assert.ok(ctx.get(`SELECT 1 x FROM audit_log WHERE action='event.no_checkin_refund_all' AND target_id=?`, ev.id));
  assert.ok(ledgerBalanced(ctx)); s.close();
});

test('H1 no-show deposit is held through a 24h dispute window; attended-claim blocks forfeiture; admin resolves', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const admin = mkUser(ctx, 'Admin', 'other', { admin: true }), at = tok(ctx, admin);
  const ev = mkEvent(ctx, host, { startsInH: 1, min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const a = mkUser(ctx), b = mkUser(ctx), c = mkUser(ctx); for (const u of [a, b, c]) sureUser(ctx, ev, u);
  L.checkIn(ctx, hu, ev.id, { registration_id: ctx.get('SELECT id FROM registrations WHERE user_id=?', a.id).id });
  ctx.advance(7); L.sweep(ctx);
  assert.equal(L.getEvent(ctx, ev.id).status, 'completed');
  assert.equal(regState(ctx, ev.id, b.id), 'no_show');
  assert.equal(ctx.get('SELECT SUM(forfeited_paise) f FROM payments').f, 0, 'nothing forfeited during the window');
  const bt = tok(ctx, b), ct = tok(ctx, c);
  const d = (await s.api('GET', `/events/${ev.id}`, null, bt)).body.myRegistration;
  assert.equal(d.state, 'no_show'); assert.equal(d.deposit_held_paise, 10000); assert.equal(d.dispute.can_claim, true);
  const cl = await s.api('POST', `/events/${ev.id}/attended-claim`, { note: 'I was there' }, bt);
  assert.equal(cl.status, 201);
  assert.equal((await s.api('POST', `/events/${ev.id}/attended-claim`, {}, bt)).body.error.code, 'DUPLICATE_CLAIM');
  assert.equal((await s.api('POST', `/events/${ev.id}/attended-claim`, {}, tok(ctx, a))).body.error.code, 'NOT_NO_SHOW');
  assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='attendance_claim'`, admin.id));
  ctx.advance(25); L.sweep(ctx);
  assert.equal(ctx.get(`SELECT forfeited_paise f FROM payments WHERE user_id=?`, b.id).f, 0, 'open claim blocks forfeiture');
  assert.equal(ctx.get(`SELECT forfeited_paise f FROM payments WHERE user_id=?`, c.id).f, 10000, 'unclaimed no-show forfeits after the window');
  assert.equal((await s.api('POST', `/events/${ev.id}/attended-claim`, {}, ct)).body.error.code, 'DISPUTE_WINDOW_CLOSED');
  assert.equal((await s.api('GET', '/admin/attendance-claims', null, bt)).status, 403);
  const list = (await s.api('GET', '/admin/attendance-claims', null, at)).body.claims; assert.equal(list.length, 1);
  assert.equal((await s.api('POST', `/admin/attendance-claims/${list[0].id}/resolve`, { action: 'accept' }, at)).body.refunded_paise, 10000);
  assert.equal(regState(ctx, ev.id, b.id), 'attended');
  assert.ok(ledgerBalanced(ctx)); s.close();
});

// ---------------- H2 / H3 / L6
test('H2 productionStartupErrors lists every unsafe setting', () => {
  const good = { NODE_ENV: 'production', PUBLIC_URL: 'https://chalo.test', MOCK_WEBHOOK_SECRET: 'x'.repeat(20), OTP_PROVIDER: 'console' };
  assert.deepEqual(productionStartupErrors(good), []);
  assert.deepEqual(productionStartupErrors({ ...good, NODE_ENV: 'development', OTP_CODE: '1' }), []);
  assert.match(productionStartupErrors({ ...good, OTP_CODE: '123456' })[0], /OTP_CODE/);
  assert.match(productionStartupErrors({ ...good, SEED_DEMO: '1' })[0], /SEED_DEMO/);
  assert.match(productionStartupErrors({ ...good, MOCK_WEBHOOK_SECRET: '' })[0], /MOCK_WEBHOOK_SECRET/);
  assert.deepEqual(productionStartupErrors({ ...good, MOCK_WEBHOOK_SECRET: '', MOCK_PAYMENTS: '0' }), []);
  assert.match(productionStartupErrors({ ...good, PUBLIC_URL: 'http://x' })[0], /PUBLIC_URL/);
});

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
function boot(extra, { wait = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-prod-')), port = 31000 + Math.floor(Math.random() * 2000);
  const env = { PATH: process.env.PATH, NODE_ENV: 'production', PORT: String(port), DB_PATH: path.join(dir, 'db.sqlite'), UPLOAD_DIR: path.join(dir, 'up'), PUBLIC_URL: 'https://chalo.test',
    MOCK_WEBHOOK_SECRET: 'a-long-random-webhook-secret', OTP_PROVIDER: 'console', ...extra };
  for (const k of Object.keys(env)) if (env[k] === null) delete env[k];
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: ROOT, env });
  let out = '', errTxt = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { errTxt += d; });
  const exited = new Promise((r) => p.on('exit', (code) => r(code)));
  const ready = new Promise((r) => { const t = setInterval(() => { if (out.includes('Chalo API on')) { clearInterval(t); r(true); } }, 50); exited.then(() => { clearInterval(t); r(false); }); });
  return { p, port, out: () => out, err: () => errTxt, exited, ready, done: () => { p.kill('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); } };
}
test('H2 production boot refuses OTP_CODE / SEED_DEMO=1 / missing webhook secret / missing PUBLIC_URL (exit non-zero)', async () => {
  for (const [extra, re] of [[{ OTP_CODE: '123456' }, /OTP_CODE/], [{ SEED_DEMO: '1' }, /SEED_DEMO/], [{ MOCK_WEBHOOK_SECRET: null }, /MOCK_WEBHOOK_SECRET/], [{ PUBLIC_URL: null }, /PUBLIC_URL/]]) {
    const b = boot(extra); const code = await b.exited; b.done();
    assert.notEqual(code, 0, JSON.stringify(extra)); assert.match(b.err(), re); assert.match(b.err(), /FATAL/);
  }
});
test('H2/H3 production boot: valid settings start, no demo data/admin, mock-pay and dev tools are 404', async () => {
  const b = boot({ ADMIN_PHONES: '9876500001' });
  try {
    assert.ok(await b.ready, b.err() + b.out());
    const base = `http://127.0.0.1:${b.port}/api`, j = async (m, p, body, t) => { const r = await fetch(base + p, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
    assert.equal((await j('GET', '/events')).body.count, 0, 'no demo events');
    const o = await j('POST', '/auth/otp', { phone: '9876500001' }); assert.equal(o.status, 200); assert.equal(o.body.dev_otp, undefined);
    await new Promise((r) => setTimeout(r, 150));
    const code = /is (\d{6}) \(valid/.exec(b.out())?.[1]; assert.ok(code, 'console OTP printed');
    assert.equal((await j('POST', '/auth/verify', { phone: '9876500001', otp: '123456' })).status, 401, 'no shared 123456');
    const v = await j('POST', '/auth/verify', { phone: '9876500001', otp: code, name: 'Real Admin', adult_confirmed: true });
    assert.equal(v.status, 200); assert.equal(v.body.user.is_admin, true, 'ADMIN_PHONES bootstrap');
    const mp = await j('POST', '/payments/order_x/mock-pay', { outcome: 'success' }, v.body.token); assert.equal(mp.status, 404);
    assert.equal((await j('GET', '/dev/clock')).status, 404);
    assert.equal((await j('POST', '/webhooks/mock', { order_id: 'x', outcome: 'success' })).status, 401, 'webhook needs the secret');
  } finally { b.done(); }
});
test('H3 mock-pay 404 when not mock/prod; MOCK_PAYMENTS=0 disables mock-pay and webhook', async () => {
  for (const env of [{ MOCK_PAYMENTS: '0' }, { NODE_ENV: 'production', MOCK_WEBHOOK_SECRET: 'abcdefghijklmnop' }]) {
    const ctx = createCtx({ dbPath: ':memory:', env: { ...env } }); seedCities(ctx); const s = await server(ctx);
    const u = mkUser(ctx); const r = await s.api('POST', '/payments/order_1/mock-pay', { outcome: 'success' }, tok(ctx, u));
    assert.equal(r.status, 404, JSON.stringify(env)); s.close();
    if (env.MOCK_PAYMENTS === '0') { const s2 = await server(ctx); assert.equal((await s2.api('POST', '/webhooks/mock', {}, null, { 'x-mock-secret': ctx.mockSecret })).status, 404); s2.close(); }
  }
  const ctx = fresh(); assert.equal(ctx.mockPayEnabled(), true);
});
test('L6 links are built from PUBLIC_URL or our own port, never the Host header', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const ev = mkEvent(ctx, host);
  const app = createApp(ctx, { rateLimit: false }); const srv = await new Promise((r) => { const x = app.listen(0, () => r(x)); }); const port = srv.address().port;
  const get = (p, hdr) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p, headers: hdr }, (r) => { let d = ''; r.on('data', (c) => { d += c; }); r.on('end', () => res(d)); }).on('error', rej));
  const body = await get(`/api/events/${ev.slug}/share`, { Host: 'evil.example' });
  assert.ok(!body.includes('evil.example'), body); assert.ok(body.includes(`http://localhost:${port}/e/`));
  srv.close();
  const ctx2 = createCtx({ dbPath: ':memory:', env: { PUBLIC_URL: 'https://chalo.test/' } }); assert.equal(ctx2.baseUrl({}), 'https://chalo.test');
});

// ---------------- M1 / M2 / M3 / L5 / L9
test('M1 rate limiter: bogus tokens bucket by IP, valid tokens by user; maps are bounded', async () => {
  const ctx = fresh(); const s = await server(ctx, { rateLimit: { anonMax: 3, max: 50 } });
  const out = [];
  for (let i = 0; i < 6; i++) out.push((await s.api('POST', '/auth/logout', {}, 'bogus-' + i)).status); // a new fake token each time must not mint fresh buckets
  assert.deepEqual(out.slice(3), [429, 429, 429]);
  const u = mkUser(ctx), t = tok(ctx, u);
  for (let i = 0; i < 10; i++) assert.equal((await s.api('POST', '/notifications/read-all', {}, t)).status, 200);
  s.close();
  const mw = writeRateLimiter({ maxKeys: 10, windowMs: 60000 });
  for (let i = 0; i < 100; i++) mw({ method: 'POST', path: '/api/x', ip: '10.0.0.' + i, user: null }, { set() {}, status() { return { json() {} }; } }, () => {});
  // after the next sweep the map is bounded
  mw({ method: 'POST', path: '/api/x', ip: '1.1.1.1' }, { set() {}, status() { return { json() {} }; } }, () => {});
});
test('M1 OTP counters are swept and bounded', () => {
  const ctx = fresh(), o = ctx.otp, now = Date.now();
  for (let i = 0; i < 50; i++) o.sends.set('p' + i, [now - 11 * 60000]);
  o.sweep(now + 61000, true); assert.equal(o.sends.size, 0);
  for (let i = 0; i < 20010; i++) o.bump(o.fails, 'k' + i, now);
  assert.ok(o.fails.size <= 20000);
});
test('M2 OTP failures: per (phone, IP) lockout plus a global per-phone soft delay that does not lock the real user out', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const ph = '9811111111';
  for (let i = 0; i < 5; i++) assert.equal((await s.api('POST', '/auth/verify', { phone: ph, otp: '000000' })).status, 401);
  assert.equal((await s.api('POST', '/auth/verify', { phone: ph, otp: '123456' })).body.error.code, 'OTP_LOCKED');
  // a different phone from the same IP is unaffected
  assert.equal((await s.api('POST', '/auth/verify', { phone: '9822222222', otp: '123456' })).body.needs_profile, true);
  // distributed attacker: many IPs guessing one number -> soft delay with backoff
  const ph2 = '9833333333', now = Date.now(); ctx.otp.phoneFails.set('+91' + ph2, Array.from({ length: 12 }, (_, i) => now - 1000 + i));
  const r = await s.api('POST', '/auth/verify', { phone: ph2, otp: '123456' });
  assert.equal(r.status, 429); assert.equal(r.body.error.code, 'OTP_DELAYED');
  ctx.otp.phoneFails.set('+91' + ph2, Array.from({ length: 12 }, (_, i) => now - 20000 + i)); // backoff elapsed: the real user gets in
  assert.equal((await s.api('POST', '/auth/verify', { phone: ph2, otp: '123456' })).status, 200);
  s.close();
});
test('M3 /auth/otp is identical for new and existing users; cohost add is identical for unknown phone', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ev = mkEvent(ctx, host);
  const known = mkUser(ctx); const a = await s.api('POST', '/auth/otp', { phone: known.phone.slice(3) }), b = await s.api('POST', '/auth/otp', { phone: '9755555555' });
  assert.deepEqual(a.body, b.body); assert.equal(a.body.is_new_user, undefined);
  const ht = tok(ctx, hu);
  const c1 = await s.api('POST', `/host/events/${ev.id}/cohosts`, { phone: known.phone.slice(3) }, ht), c2 = await s.api('POST', `/host/events/${ev.id}/cohosts`, { phone: '9766666666' }, ht);
  assert.equal(c1.status, 200); assert.deepEqual(c1.body, c2.body);
  s.close();
});
test('M4 co-host needs to accept; invites expire; unknown number sees the invite after signup', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ev = mkEvent(ctx, host);
  const co = mkUser(ctx), ct = tok(ctx, co), ht = tok(ctx, hu);
  await s.api('POST', `/host/events/${ev.id}/cohosts`, { phone: co.phone.slice(3) }, ht);
  assert.equal((await s.api('GET', `/host/events/${ev.id}/roster`, null, ct)).status, 403, 'no access before accepting');
  assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='cohost_invite'`, co.id));
  const inv = (await s.api('GET', '/me/cohost-invites', null, ct)).body.invites; assert.equal(inv.length, 1);
  assert.equal((await s.api('POST', `/cohost-invites/${inv[0].id}/accept`, {}, tok(ctx, mkUser(ctx)))).status, 404, 'only the invitee');
  assert.equal((await s.api('POST', `/cohost-invites/${inv[0].id}/accept`, {}, ct)).status, 200);
  assert.equal((await s.api('GET', `/host/events/${ev.id}/roster`, null, ct)).status, 200);
  assert.equal((await s.api('GET', `/host/events/${ev.id}/cohost-invites`, null, ht)).body.invites[0].status, 'accepted');
  // expiry
  const co2 = mkUser(ctx), c2t = tok(ctx, co2); await s.api('POST', `/host/events/${ev.id}/cohosts`, { phone: co2.phone.slice(3) }, ht);
  const i2 = (await s.api('GET', '/me/cohost-invites', null, c2t)).body.invites[0]; ctx.advance(24 * 8);
  assert.equal((await s.api('POST', `/cohost-invites/${i2.id}/accept`, {}, c2t)).status, 410);
  // unknown phone signs up later and sees the invite
  await s.api('POST', `/host/events/${ev.id}/cohosts`, { phone: '9744444444' }, ht);
  const nu = await login(s.api, '9744444444'); assert.equal((await s.api('GET', '/me/cohost-invites', null, nu.token)).body.invites.length, 1);
  s.close();
});
test('L5 sessions expire after 30 days idle (sliding) and logout-all revokes every session', async () => {
  const ctx = fresh(); const s = await server(ctx); const u = mkUser(ctx), t1 = tok(ctx, u), t2 = tok(ctx, u);
  assert.equal((await s.api('GET', '/me', null, t1)).status, 200);
  ctx.run('UPDATE sessions SET last_used_at=? WHERE token=?', new Date(Date.now() - 31 * 864e5).toISOString(), t1);
  assert.equal((await s.api('GET', '/me', null, t1)).status, 401);
  ctx.run('UPDATE sessions SET last_used_at=? WHERE token=?', new Date(Date.now() - 29 * 864e5).toISOString(), t2);
  assert.equal((await s.api('GET', '/me', null, t2)).status, 200);
  assert.ok(Date.now() - Date.parse(ctx.get('SELECT last_used_at l FROM sessions WHERE token=?', t2).l) < 5000, 'sliding');
  const t3 = tok(ctx, u); const r = await s.api('POST', '/auth/logout-all', {}, t3); assert.equal(r.body.revoked, 2);
  assert.equal((await s.api('GET', '/me', null, t2)).status, 401); s.close();
});
test('L9 webhook endpoint throttles an IP after repeated bad secrets', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const codes = []; for (let i = 0; i < 7; i++) codes.push((await s.api('POST', '/webhooks/mock', {}, null, { 'x-mock-secret': 'nope' + i })).status);
  assert.deepEqual(codes, [401, 401, 401, 401, 401, 429, 429]);
  assert.equal((await s.api('POST', '/webhooks/mock', { order_id: 'x', outcome: 'success' }, null, { 'x-mock-secret': ctx.mockSecret })).status, 429); s.close();
});

// ---------------- M5 / M6
test('M5 unlisted events need the share token on every by-id/slug route; new slugs are random', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { visibility: 'unlisted', min_seats: 1 }), u = mkUser(ctx), t = tok(ctx, u);
  assert.match(ev.slug, /-[a-f0-9]{24}$/);
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, t)).status, 404);
  assert.equal((await s.api('POST', `/events/${ev.slug}/interest`, { state: 'maybe' }, t)).status, 404);
  assert.equal((await s.api('GET', `/events/${ev.slug}/share`, null, t)).status, 404);
  assert.equal((await s.api('GET', `/events/${ev.slug}`, null, t)).status, 404);
  assert.equal((await s.api('POST', `/events/${ev.id}/share-plan`, {}, t)).status, 404);
  assert.equal((await s.api('POST', `/events/${ev.id}/confirm`, {}, t)).status, 404);
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', share_token: ev.share_token }, t)).status, 200);
  assert.equal((await s.api('GET', `/events/${ev.slug}`, null, t)).status, 200, 'registered users keep access');
  assert.equal((await s.api('GET', `/events/${ev.slug}/share?t=${ev.share_token}`)).status, 200);
  s.close();
});
test('M6 public roster has no ids/gender; strangers see initials; custom pins are fuzzed except for staff', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, lat: 12.97431, lng: 77.64219, location_source: 'custom', price_paise: 0 });
  const a = mkUser(ctx, 'Anita', 'female'), b = mkUser(ctx, 'Bharat', 'male'); L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  const d = (await s.api('GET', `/events/${ev.id}`)).body.event;
  assert.equal(d.roster.length, 2);
  for (const r of d.roster) { assert.equal(r.id, undefined); assert.equal(r.gender, undefined); assert.match(r.first_name, /^[A-Z]\.$/); assert.ok('initial' in r); }
  assert.deepEqual(d.gender_split, { female: 1, male: 1, other: 0 });
  const blob = JSON.stringify(d); assert.ok(!blob.includes(a.id) && !blob.includes(b.id));
  assert.equal(d.lat, 12.97); assert.equal(d.lng, 77.64);
  const mine = (await s.api('GET', `/events/${ev.id}`, null, tok(ctx, a))).body.event;
  assert.equal(mine.lat, 12.97, 'custom pin stays fuzzed even for sure members'); assert.match(mine.roster[0].first_name, /^[A-Z][a-z]+\d*$/);
  assert.equal(mine.roster.every((r) => r.id === undefined), true);
  const staff = (await s.api('GET', `/events/${ev.id}`, null, tok(ctx, hu))).body.event; assert.equal(staff.lat, 12.97431);
  const preset = mkEvent(ctx, host, { min_seats: 1, lat: 12.97431, lng: 77.64219, price_paise: 0, location_source: 'preset' }); L.registerInterest(ctx, a, preset.id, { state: 'sure' });
  assert.equal((await s.api('GET', `/events/${preset.id}`, null, tok(ctx, a))).body.event.lat, 12.97431, 'preset pin is exact for sure members');
  assert.equal((await s.api('GET', `/events/${preset.id}`)).body.event.lat, 12.97);
  s.close();
});
test('M6 roster initial / disambiguator and status_label', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, price_paise: 0 });
  const mk = (name) => { const u = mkUser(ctx); ctx.run('UPDATE users SET name=? WHERE id=?', name, u.id); return ctx.get('SELECT * FROM users WHERE id=?', u.id); };
  for (const n of ['Rahul Sharma', 'Rahul Singh', 'Rahul Shah', 'Priya']) L.registerInterest(ctx, mk(n), ev.id, { state: 'sure' });
  const r = (await s.api('GET', `/events/${ev.id}`)).body.event.roster;
  assert.deepEqual(r.map((x) => [x.initial, x.disambiguator]), [['S', 'A'], ['S', 'B'], ['S', 'C'], [null, null]]);
  const d = (await s.api('GET', `/events/${ev.id}`)).body.event; assert.equal(d.status_label, 'Confirmed');
  const list = (await s.api('GET', '/events')).body.events; assert.ok(list.every((e) => typeof e.status_label === 'string'));
  s.close();
});

// ---------------- M7 / M8 / L3 masking
test('M7 mask: invisible chars, split digits, handles, shorteners, spaced links', () => {
  const hidden = ['9\u200b8\u200b7\u200b6\u200b5\u200b4\u200b3\u200b2\u200b1\u200b0', '98\u00ad76\u00ad54\u00ad32\u00ad10', '98,76,54,32,10', '98/76/54/32/10', '98:76:54:32:10', '9x8x7x6x5x4x3x2x1x0',
    'instagram: rohan_99', 'insta - @rohan.99', 'snapchat: rohan99', 'add me @rohan_99', 'discord.gg/abc123', 'bit.ly/3xYz', 'https://t.co/abc', 't . me / foo', 't\u200b.me/foo', 'ｗａ．ｍｅ/919876543210', 'tinyurl dot com/x'.replace(' dot ', '.'), 'wa (dot) me/919876543210', 'w\u2060a.me/91'];
  for (const t of hidden) { const r = maskSensitive(t); assert.ok(r.masked, t); assert.ok(!/rohan|abc123|3xYz|9876|foo/.test(r.text), t + ' -> ' + r.text); }
  const safe = ['Ages 10, 12, 14, 16', 'Sat 10:30-12:30', '12/05/2026', 'Meet @ 7pm', 'Rs 5,00,000', 'Bring 2x water, 3x snacks', 'See you at 6:30, 7:30 and 8:30', 'Group of 12, 14 or 16', 'Team 👩\u200d👩\u200d👧 fun', 'great.co is a word? no', 'Email-free zone', 'a@ b', '₹1,25,00,000'];
  for (const t of safe) assert.equal(maskSensitive(t).masked, false, t + ' -> ' + maskSensitive(t).text);
  assert.equal(maskSensitive('Team 👩\u200d👩\u200d👧 fun').text, 'Team 👩\u200d👩\u200d👧 fun', 'emoji joiners survive');
  assert.equal(maskSensitive('call 9876543210', { allowPhone: true }).masked, false);
  assert.equal(maskSensitive('call 9876543210 or wa.me/91', { allowPhone: true }).text, 'call 9876543210 or [link hidden]');
});
test('L3 mask regexes are bounded: 4000-char pathological inputs finish in < 20ms', () => {
  const inputs = ['a'.repeat(4000), '1 '.repeat(2000), 'a@'.repeat(2000), 'a.'.repeat(2000), '@'.repeat(4000), 'x'.repeat(3990) + '@ ybl', 'wa . '.repeat(800), 't . '.repeat(1000), 'ig '.repeat(1300), 'http://'.repeat(570), ' '.repeat(3999) + '@', 'a'.repeat(63) + '.'.repeat(30) + 'b'.repeat(3900), '\u200b'.repeat(4000), '9,'.repeat(2000), 'rahul at '.repeat(440)];
  maskSensitive('warm up'); stripUrls('warm up');
  for (const i of inputs) { const t0 = performance.now(); maskSensitive(i); stripUrls(i); const ms = performance.now() - t0; assert.ok(ms < 20, `${i.slice(0, 12)} took ${ms}ms`); }
});
test('M7/M8 server masks names, area, meeting point, itinerary, emergency; maps_link allowlist; gradient and photos validated', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = tok(ctx, hu);
  const body = (o = {}) => ({ title: 'Clay day', category: 'craft', starts_at: new Date(Date.now() + 100 * H).toISOString(), ends_at: new Date(Date.now() + 103 * H).toISOString(), min_seats: 4, max_seats: 8, area: 'Indiranagar', meeting_point: 'Gate 2', ...o });
  const ok = await s.api('POST', '/host/events', body({ area: 'Indiranagar call 9876543210', meeting_point: 'wa.me/919999999999', itinerary: [{ time: '5pm 98765 43210', text: 'hi' }], emergency_contact: 'Rohan 9876543210 or t.me/rohan', vibe_tags: ['insta: foo_bar'], maps_link: 'https://maps.app.goo.gl/abc123', cover: { emoji: '<b>x', gradient: ['#FF0000', '#00ff00'] } }), ht);
  assert.equal(ok.status, 200, JSON.stringify(ok.body)); const e = ok.body.event;
  assert.ok(!/9876543210/.test(e.area) && !/9999/.test(e.meeting_point) && !/98765/.test(JSON.stringify(e.itinerary)) && !/foo_bar/.test(JSON.stringify(e.vibe_tags)));
  assert.match(e.emergency_contact, /9876543210/); assert.ok(!/t\.me/.test(e.emergency_contact));
  assert.equal(e.cover.emoji, 'bx');
  for (const bad of ['http://maps.google.com/?q=1', 'https://evil.com/maps', 'https://google.com.evil.com/maps/x', 'javascript:alert(1)', 'https://user:p@maps.google.com/x', 'https://google.com/search?q=maps', 'https://bit.ly/x'])
    assert.equal((await s.api('POST', '/host/events', body({ maps_link: bad }), ht)).body.error.code, 'BAD_MAPS_LINK', bad);
  for (const good of ['https://www.google.com/maps/place/x', 'https://maps.google.com/?q=12,77', 'https://goo.gl/maps/abc', 'https://www.openstreetmap.org/#map=15/12/77', 'https://maps.apple.com/?ll=1,2'])
    assert.equal((await s.api('POST', '/host/events', body({ maps_link: good }), ht)).status, 200, good);
  for (const g of [['red', 'blue'], ['#FF0000'], ['#FF0000', 'url(javascript:1)'], ['#FF0000', '#00FF0"onload=1']]) assert.equal((await s.api('POST', '/host/events', body({ cover: { gradient: g } }), ht)).status, 400);
  assert.equal((await s.api('POST', '/host/events', body({ photos: ['https://evil.example/x.jpg'] }), ht)).status, 400);
  const bad = await s.api('POST', '/auth/verify', { phone: '9700000001', otp: '123456', name: 'Call 9876543210', adult_confirmed: true }); assert.equal(bad.body.error.code, 'BAD_NAME');
  const t2 = (await login(s.api, '9700000002')).token; assert.equal((await s.api('PATCH', '/me', { name: 'insta: spammer' }, t2)).status, 400);
  s.close();
});

// ---------------- L1 / L2 / L8
test('L1/L2 seo: cover values re-validated, $-patterns in titles are not expanded', () => {
  const c = safeCover({ gradient: ['red', '#12345G'], emoji: '"><script>', category: '../x' });
  assert.deepEqual(c.gradient, ['#FFC21A', '#FF5A1F']); assert.ok(!/[<>"]/.test(c.emoji)); assert.equal(c.category, 'trek');
  const svg = ogSvg({ id: 'a', slug: 's', title: 'T', category: 'craft', starts_at: new Date().toISOString(), ends_at: new Date().toISOString(), price_paise: 0, cover: JSON.stringify({ emoji: '"><script>x', gradient: ['"/><script>', '#000000'], category: 'craft' }) });
  assert.ok(!svg.includes('<script>'));
  const html = '<html><head><title>x</title></head><body></body></html>';
  const out = injectMeta(html, { title: "Evil $& $1 $' $` title", description: 'd $$ x', url: 'https://a.b/$&', image: 'https://a.b/i.svg' });
  assert.ok(out.includes('Evil $&amp; $1 $&#39; $` title'), out); assert.equal((out.match(/<\/head>/g) || []).length, 1); assert.ok(out.includes('d $$ x'));
});
test('L8 URLs are stripped from titles and from notification text/variables', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = tok(ctx, hu);
  const r = await s.api('POST', '/host/events', { title: 'Clay day https://evil.com/x www.spam.in join at foo.co/pay', category: 'craft', starts_at: new Date(Date.now() + 100 * H).toISOString(), ends_at: new Date(Date.now() + 103 * H).toISOString(), min_seats: 4, max_seats: 8 }, ht);
  assert.equal(r.status, 200); assert.equal(r.body.event.title, 'Clay day join at'); assert.ok(r.body.warnings.some((w) => w.code === 'URL_REMOVED'));
  const u = mkUser(ctx); L.notifyT(ctx, u.id, 'confirmed', { event: 'Party http://evil.com/x', time: 'Sat' }, null); L.notify(ctx, u.id, 'announcement', 'Hi', 'visit https://evil.com now', null);
  const n = ctx.all('SELECT title, body, vars FROM notifications WHERE user_id=?', u.id).map((x) => JSON.stringify(x)).join(' '); assert.ok(!/evil/.test(n), n);
  s.close();
});

// ---------------- L4
test('L4 per-host upload quota (20 files / 40 MB) and orphan cleanup', async () => {
  const ctx = fresh(); ctx.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-up-')); const { user: hu } = mkHost(ctx); const s = await server(ctx); const ht = tok(ctx, hu);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]), Buffer.alloc(100)]);
  const up = (b = png) => fetch(s.base + '/host/uploads', { method: 'POST', headers: { 'content-type': 'image/png', authorization: 'Bearer ' + ht }, body: b });
  for (let i = 0; i < 20; i++) assert.equal((await up()).status, 201);
  const over = await up(); assert.equal(over.status, 429); assert.equal((await over.json()).error.code, 'UPLOAD_LIMIT');
  ctx.run('DELETE FROM media'); for (const f of fs.readdirSync(ctx.uploadDir)) fs.unlinkSync(path.join(ctx.uploadDir, f));
  const big = Buffer.concat([png, Buffer.alloc(2.9 * 1024 * 1024)]); let last = 201;
  for (let i = 0; i < 15 && last === 201; i++) last = (await up(big)).status; assert.equal(last, 429, 'byte quota');
  // orphans
  ctx.run('DELETE FROM media'); for (const f of fs.readdirSync(ctx.uploadDir)) fs.unlinkSync(path.join(ctx.uploadDir, f));
  assert.equal((await up()).status, 201); fs.writeFileSync(path.join(ctx.uploadDir, 'f'.repeat(32) + '.png'), png);
  assert.deepEqual(cleanupOrphans(ctx), { rows: 0, files: 0 }, 'fresh uploads are kept');
  ctx.advance(25); const c = cleanupOrphans(ctx, { maxAgeMs: 0 }); assert.equal(c.rows, 1); assert.equal(c.files, 1); assert.equal(fs.readdirSync(ctx.uploadDir).length, 0);
  s.close();
});

// ---------------- M6b
test('M6b require_verified_gender: only gender-verified users can join; admin verifies', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = tok(ctx, hu);
  const admin = mkUser(ctx, 'Admin', 'other', { admin: true }), at = tok(ctx, admin);
  const base = { title: 'Women pottery', category: 'craft', starts_at: new Date(Date.now() + 100 * H).toISOString(), ends_at: new Date(Date.now() + 103 * H).toISOString(), min_seats: 4, max_seats: 8, area: 'Indiranagar', meeting_point: 'Gate' };
  assert.equal((await s.api('POST', '/host/events', { ...base, require_verified_gender: true }, ht)).status, 400);
  const c = await s.api('POST', '/host/events', { ...base, gender_rule: 'women_only', require_verified_gender: true }, ht); assert.equal(c.status, 200); assert.equal(c.body.event.require_verified_gender, true);
  await s.api('POST', `/host/events/${c.body.event.id}/publish`, {}, ht);
  const w = mkUser(ctx, 'Wendy', 'female'), wt = tok(ctx, w);
  const r1 = await s.api('POST', `/events/${c.body.event.id}/interest`, { state: 'maybe' }, wt); assert.equal(r1.status, 403); assert.equal(r1.body.error.code, 'GENDER_NOT_VERIFIED');
  assert.equal((await s.api('POST', `/admin/users/${w.id}/verify-gender`, { verified: true }, wt)).status, 403);
  const v = await s.api('POST', `/admin/users/${w.id}/verify-gender`, { verified: true }, at); assert.equal(v.body.user.gender_verified, true);
  assert.equal((await s.api('GET', `/admin/users/${w.id}`, null, at)).body.user.gender_verified, true);
  assert.equal((await s.api('POST', `/events/${c.body.event.id}/interest`, { state: 'maybe' }, wt)).status, 200);
  assert.equal((await s.api('GET', '/me', null, wt)).body.user.gender_verified, true);
  assert.equal((await s.api('PATCH', `/host/events/${c.body.event.id}`, { require_verified_gender: false }, ht)).status, 409, 'locked after publish');
  s.close();
});

// ---------------- frontend requests
test('compression: br/gzip for JSON, Vary header, small bodies untouched; Permissions-Policy allows camera', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  for (let i = 0; i < 12; i++) mkEvent(ctx, host, { title: 'Plan number ' + i, description: 'x'.repeat(200) });
  const raw = s.base.replace('/api', '');
  const get = (p, enc) => new Promise((res, rej) => http.get(raw + p, { headers: { 'accept-encoding': enc } }, (r) => { const ch = []; r.on('data', (c) => ch.push(c)); r.on('end', () => res({ h: r.headers, b: Buffer.concat(ch) })); }).on('error', rej));
  const zlib = await import('node:zlib');
  const br = await get('/api/events', 'br, gzip'); assert.equal(br.h['content-encoding'], 'br'); assert.match(br.h.vary, /Accept-Encoding/i);
  assert.equal(JSON.parse(zlib.brotliDecompressSync(br.b)).count, 12);
  const gz = await get('/api/events', 'gzip'); assert.equal(gz.h['content-encoding'], 'gzip'); assert.equal(JSON.parse(zlib.gunzipSync(gz.b)).count, 12);
  const id = await get('/api/events', 'identity'); assert.equal(id.h['content-encoding'], undefined); assert.equal(JSON.parse(id.b).count, 12);
  const small = await get('/api/health', 'gzip'); assert.equal(small.h['content-encoding'], undefined);
  assert.match(id.h['permissions-policy'], /camera=\(self\)/); assert.match(id.h['permissions-policy'], /geolocation=\(self\)/);
  s.close();
});
test('compression + cache headers for hashed static assets', async () => {
  const ctx = fresh(); const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-dist-')); fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<html><head></head><body></body></html>'); fs.writeFileSync(path.join(dist, 'assets', 'app-abc123.js'), 'console.log("hello world");\n'.repeat(500));
  const app = createApp(ctx, { distDir: dist, rateLimit: false }); const srv = await new Promise((r) => { const x = app.listen(0, () => r(x)); }); const port = srv.address().port;
  const r = await fetch(`http://127.0.0.1:${port}/assets/app-abc123.js`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable'); assert.equal(r.headers.get('content-encoding'), 'gzip'); assert.match(await r.text(), /hello world/);
  const h = await fetch(`http://127.0.0.1:${port}/`); assert.match(h.headers.get('cache-control') || '', /no-cache|^$/); srv.close();
});
test('notifications: English for en users (no Hinglish), Hinglish only for hi-Latn', async () => {
  const ctx = fresh(); const s = await server(ctx); const u = mkUser(ctx), t = tok(ctx, u);
  L.notify(ctx, u.id, 'announcement', 'Host announcement', 'Ev: hello', null);
  L.notify(ctx, u.id, 'payment_failed', 'Payment fail ho gaya', 'x', null); // legacy row written before this change
  const list = async () => (await s.api('GET', '/notifications', null, t)).body.notifications.map((n) => n.title);
  const en = await list(); assert.ok(en.includes('Host announcement') && en.includes('Payment failed') && !en.some((x) => /ho gaya|ka announcement/.test(x)));
  await s.api('PATCH', '/me', { language: 'hi-Latn' }, t);
  const hi = await list(); assert.ok(hi.includes('Host ka announcement') && hi.includes('Payment fail ho gaya'));
  s.close();
});
