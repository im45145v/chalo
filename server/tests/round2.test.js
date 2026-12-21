import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../lifecycle.js';
import { createCtx, resolveDevTools } from '../ctx.js';
import { createApp } from '../app.js';
import { fresh, mkUser, mkHost, mkEvent, server, login, paid, H, ledgerBalanced } from './helpers.js';

const tok = async (s, u) => (await s.api('POST', '/dev/login-as', { phone: u.phone.slice(3) })).body.token;
const futureEvent = (h = 100, o = {}) => ({ title: 'Clay hands', category: 'craft', area: 'Indiranagar', meeting_point: 'Gate 7', starts_at: new Date(Date.now() + h * H).toISOString(),
  ends_at: new Date(Date.now() + (h + 3) * H).toISOString(), min_seats: 4, max_seats: 8, price_paise: 50000, ...o });

test('S1.1 gender is locked once set; null->value ok; admin can change; confirm re-validates women-only', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const t = (await login(s.api, '9100000001', { gender: 'female' })).token;
  assert.equal((await s.api('PATCH', '/me', { gender: 'male' }, t)).body.error.code, 'GENDER_LOCKED');
  assert.equal((await s.api('PATCH', '/me', { gender: 'female' }, t)).status, 200);
  const n = await s.api('POST', '/auth/verify', { phone: '9100000002', otp: '123456', name: 'No Gender', adult_confirmed: true });
  assert.equal((await s.api('PATCH', '/me', { gender: 'male' }, n.body.token)).status, 200);
  assert.equal((await s.api('PATCH', '/me', { gender: 'female' }, n.body.token)).status, 409);
  // women-only re-check at confirm
  const { host } = mkHost(ctx); const ev = mkEvent(ctx, host, { gender_rule: 'women_only', min_seats: 2 });
  const w = mkUser(ctx, 'W', 'female'); const wt = await tok(s, w);
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, wt)).status, 200);
  const admin = mkUser(ctx, 'Adm', 'male', { admin: true });
  assert.equal((await s.api('PATCH', `/admin/users/${w.id}`, { gender: 'male' }, wt)).status, 403);
  assert.equal((await s.api('PATCH', `/admin/users/${w.id}`, { gender: 'male' }, await tok(s, admin))).status, 200);
  const c = await s.api('POST', `/events/${ev.id}/confirm`, {}, wt);
  assert.equal(c.status, 403); assert.equal(c.body.error.code, 'WOMEN_ONLY');
  s.close();
});

test('S1.2 would-meet-again GET only for attendees, lists only attendees', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2 });
  const [a, b, c] = [1, 2, 3].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' }); L.registerInterest(ctx, c, ev.id, { state: 'maybe' });
  ctx.run(`UPDATE registrations SET state='attended' WHERE user_id IN (?,?)`, a.id, b.id);
  const ta = await tok(s, a), tc = await tok(s, c);
  const ok = await s.api('GET', `/events/${ev.id}/would-meet-again`, null, ta);
  assert.equal(ok.status, 200); assert.deepEqual(ok.body.attendees.map((x) => x.id), [b.id]);
  assert.equal((await s.api('GET', `/events/${ev.id}/would-meet-again`, null, tc)).status, 403);
  assert.equal((await s.api('GET', `/events/${ev.id}/would-meet-again`)).status, 401);
  s.close();
});

test('S1.3 webhook needs shared secret; owner mock-pay still works', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const u = mkUser(ctx), v = mkUser(ctx); const t = await tok(s, u);
  const o = (await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, t)).body.paymentOrder;
  const body = { idempotency_key: 'k1', order_id: o.order_id, outcome: 'success' };
  assert.equal((await s.api('POST', '/webhooks/mock', body)).status, 401);
  assert.equal((await s.api('POST', '/webhooks/mock', body, null, { 'x-mock-secret': 'nope' })).status, 401);
  assert.equal(ctx.get('SELECT state FROM registrations WHERE user_id=?', u.id).state, 'maybe');
  assert.equal((await s.api('POST', `/payments/${o.order_id}/mock-pay`, { outcome: 'success' }, await tok(s, v))).status, 404);
  assert.equal((await s.api('POST', `/payments/${o.order_id}/mock-pay`, { outcome: 'success' }, t)).status, 200);
  assert.equal(ctx.get('SELECT state FROM registrations WHERE user_id=?', u.id).state, 'sure');
  assert.equal((await s.api('POST', '/webhooks/mock', body, null, { 'x-mock-secret': ctx.mockSecret })).status, 200);
  s.close();
});

test('S1.4 dev tools: default off, never in production or non-local HOST', async () => {
  assert.equal(resolveDevTools({}), false);
  assert.equal(resolveDevTools({ DEV_TOOLS: '1' }), true);
  assert.equal(resolveDevTools({ DEV_TOOLS: '1', NODE_ENV: 'production' }), false);
  assert.equal(resolveDevTools({ DEV_TOOLS: '1', HOST: '0.0.0.0' }), true);
  assert.equal(resolveDevTools({ DEV_TOOLS: '1', HOST: 'chalo.example.com' }), false);
  assert.equal(resolveDevTools({ DEV_TOOLS: '1', NODE_ENV: 'development' }), true);
  const ctx = createCtx({ dbPath: ':memory:', devTools: false }); const s = await server(ctx);
  assert.equal((await s.api('POST', '/dev/login-as', { phone: '9000000001' })).status, 404);
  assert.equal((await s.api('GET', '/dev/webhook-secret')).status, 404);
  assert.equal((await s.api('GET', '/health')).body.dev_tools, false);
  assert.equal((await s.api('POST', '/auth/otp', { phone: '9100000001' })).body.dev_otp, undefined);
  s.close();
});

test('S1.5 chat-removed members cannot rejoin unless host re-admits', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 4 });
  const [a, b] = [1, 2].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id); const ht = await tok(s, hu), at = await tok(s, a);
  assert.equal((await s.api('POST', `/rooms/${room.id}/members/${a.id}/remove`, {}, ht)).status, 200);
  const r = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, at);
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'CANNOT_REJOIN');
  assert.equal((await s.api('POST', `/host/events/${ev.id}/readmit`, { user_id: b.id }, ht)).status, 409); // b was not removed
  assert.equal((await s.api('POST', `/host/events/${ev.id}/readmit`, { user_id: a.id }, at)).status, 403);
  assert.equal((await s.api('POST', `/host/events/${ev.id}/readmit`, { user_id: a.id }, ht)).status, 200);
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, at)).status, 200);
  assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='readmitted'`, a.id));
  assert.equal(L.getReg(ctx, ctx.get('SELECT id FROM registrations WHERE user_id=?', a.id).id).state, 'sure');
  s.close();
});

test('S1.7 public strings are masked at write time with warnings', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ht = await tok(s, hu);
  const r = await s.api('POST', '/host/events', futureEvent(100, { title: 'Pottery call 98765 43210', description: 'Pay x@ybl or wa.me/919876543210. Costs ₹1,500, 7:30 am.', itinerary: [{ time: '7:30', text: 'whatsapp 9876543210' }] }), ht);
  assert.equal(r.status, 200);
  const e = r.body.event;
  assert.ok(!/98765|ybl|wa\.me/.test(JSON.stringify([e.title, e.description, e.itinerary])));
  assert.match(e.description, /₹1,500, 7:30 am/);
  assert.deepEqual(r.body.warnings.filter((w) => w.code === 'CONTACT_MASKED').map((w) => w.field).sort(), ['description', 'itinerary', 'title']);
  const p = await s.api('POST', '/host/profile', { handle: 'maskme', display_name: 'Ravi 9876543210', bio: 'DM wa.me/91999999999' }, await tok(s, mkUser(ctx)));
  assert.ok(!/9876543210|wa\.me/.test(JSON.stringify(p.body.host))); assert.equal(p.body.warnings.length, 2);
  const m = await s.api('PATCH', '/me', { bio: 'ring me nine eight seven six five four three two one zero' }, await tok(s, mkUser(ctx)));
  assert.match(m.body.user.bio, /\[number hidden\]/); assert.equal(m.body.warnings[0].field, 'bio');
  s.close();
});

test('S2.8 deposit must not exceed price / caps', async () => {
  const ctx = fresh(); const { user: hu } = mkHost(ctx); const s = await server(ctx); const ht = await tok(s, hu);
  const post = (o) => s.api('POST', '/host/events', futureEvent(100, o), ht);
  let r = await post({ price_paise: 50000, deposit: { mode: 'fixed', amount: 60000 } });
  assert.equal(r.status, 400); assert.equal(r.body.error.code, 'DEPOSIT_TOO_HIGH'); assert.match(r.body.error.message, /cannot be more than the ticket price/);
  assert.equal((await post({ price_paise: 50000, deposit: { mode: 'fixed', amount: 50000 } })).status, 200);
  assert.equal((await post({ price_paise: 0, deposit: { mode: 'fixed', amount: 60000 } })).body.error.code, 'DEPOSIT_TOO_HIGH');
  assert.equal((await post({ price_paise: 0, deposit: { mode: 'fixed', amount: 20000 } })).status, 200);
  assert.equal((await post({ price_paise: 900000, deposit: { mode: 'fixed', amount: 300000 } })).body.error.code, 'DEPOSIT_TOO_HIGH');
  assert.equal((await post({ price_paise: 900000, deposit: { mode: 'percent', amount: 50, cap: 300000 } })).body.error.code, 'DEPOSIT_TOO_HIGH');
  assert.equal((await post({ price_paise: 900000, deposit: { mode: 'percent', amount: 50, cap: 150000 } })).status, 200);
  const d = (await post({ price_paise: 50000 })).body.event;
  assert.equal((await s.api('PATCH', `/host/events/${d.id}`, { deposit: { mode: 'fixed', amount: 99000 } }, ht)).body.error.code, 'DEPOSIT_TOO_HIGH');
  s.close();
});

test('S2.9 full event: interest/confirm waitlists; position shown; promotion (free + deposit claim)', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 2 });
  const [a, b, c, d] = [1, 2, 3, 4].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  assert.equal(L.getEvent(ctx, ev.id).status, 'full');
  const tc = await tok(s, c), td = await tok(s, d);
  const i1 = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, tc);
  assert.equal(i1.status, 200); assert.equal(i1.body.waitlisted, true); assert.equal(i1.body.registration.state, 'waitlist'); assert.equal(i1.body.registration.waitlist_position, 1);
  const i2 = await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, td);
  assert.equal(i2.body.registration.state, 'waitlist'); assert.equal(i2.body.registration.waitlist_position, 2);
  assert.equal((await s.api('POST', `/events/${ev.id}/confirm`, {}, td)).body.waitlisted, true);
  const det = (await s.api('GET', `/events/${ev.id}`, null, td)).body.event.myRegistration;
  assert.equal(det.waitlist_position, 2); assert.equal(det.waitlist_size, 2);
  L.cancelRegistration(ctx, a, ev.id);
  assert.equal(L.getReg(ctx, ctx.get('SELECT id FROM registrations WHERE user_id=?', c.id).id).state, 'sure');
  assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='waitlist_promoted'`, c.id));
  // deposit event -> claim window
  const dv = mkEvent(ctx, host, { min_seats: 1, max_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const [p, q] = [1, 2].map(() => mkUser(ctx));
  paid(ctx, L.registerInterest(ctx, p, dv.id, { state: 'sure' }));
  const w = L.registerInterest(ctx, q, dv.id, { state: 'sure' }); assert.equal(w.waitlisted, true);
  L.cancelRegistration(ctx, p, dv.id);
  const qr = ctx.get('SELECT * FROM registrations WHERE user_id=? AND event_id=?', q.id, dv.id);
  assert.ok(qr.claim_expires_at); assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='waitlist_claim'`, q.id));
  const cf = L.confirmRegistration(ctx, q, dv.id); assert.ok(cf.paymentOrder); paid(ctx, cf);
  assert.equal(L.getReg(ctx, qr.id).state, 'sure');
  assert.ok(ledgerBalanced(ctx)); s.close();
});

test('S2.10 cancelled event: chat archived at once, members notified, join blocked', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2 });
  const [a, b, c] = [1, 2, 3].map(() => mkUser(ctx));
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id);
  assert.equal((await s.api('POST', `/host/events/${ev.id}/cancel`, { reason: 'rain' }, await tok(s, hu))).status, 200);
  const ta = await tok(s, a);
  const rd = (await s.api('GET', `/rooms/${room.id}`, null, ta)).body; assert.equal(rd.archived, true); assert.equal(rd.can_post, false);
  assert.equal((await s.api('POST', `/rooms/${room.id}/messages`, { body: 'hello' }, ta)).body.error.code, 'ROOM_ARCHIVED');
  const n = (await s.api('GET', '/notifications', null, ta)).body.notifications.find((x) => x.type === 'event_cancelled');
  assert.ok(n && /cancelled/.test(n.body));
  const tc = await tok(s, c);
  for (const p of ['interest', 'confirm']) { const r = await s.api('POST', `/events/${ev.id}/${p}`, { state: 'sure' }, tc); assert.equal(r.status, 409); assert.equal(r.body.error.code, 'EVENT_CANCELLED'); }
  s.close();
});

test('S2.11 rating_open flag in plans + event detail', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1 }); const a = mkUser(ctx); L.registerInterest(ctx, a, ev.id, { state: 'sure' });
  const ta = await tok(s, a);
  let p = (await s.api('GET', '/me/plans?tab=confirmed', null, ta)).body.plans[0]; assert.equal(p.rating_open, false); assert.equal(p.can_rate, false);
  ctx.advance(99); L.checkIn(ctx, L.getUser(ctx, host.user_id), ev.id, { registration_id: ctx.get('SELECT id FROM registrations WHERE user_id=?', a.id).id });
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, ta)).body.event.rating_open, false);
  ctx.advance(1); L.sweep(ctx); ctx.advance(5); L.sweep(ctx);
  p = (await s.api('GET', '/me/plans?tab=past', null, ta)).body.plans[0]; assert.equal(p.rating_open, true); assert.equal(p.can_rate, true);
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, ta)).body.event.rating_open, true);
  await s.api('POST', `/events/${ev.id}/rate`, { rating: 5, text: 'call 9876543210' }, ta);
  p = (await s.api('GET', '/me/plans?tab=past', null, ta)).body.plans[0]; assert.equal(p.rated, true); assert.equal(p.can_rate, false); assert.equal(p.rating_open, true);
  assert.ok(!/9876543210/.test(ctx.get('SELECT text FROM reviews').text));
  s.close();
});

test('S2.12 notifications: friendly copy, read_at, read-all, required types, unread in /me', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 2, deposit_mode: 'fixed', deposit_amount: 10000, min_policy: 'extend', join_mode: 'approval' });
  const [a, b, c, d] = [1, 2, 3, 4].map(() => mkUser(ctx));
  const approve = (u) => { const r = L.registerInterest(ctx, u, ev.id, { state: 'sure' }); L.approveRegistration(ctx, hu, r.registration.id, true); };
  approve(a); paid(ctx, L.confirmRegistration(ctx, a, ev.id));
  approve(b); paid(ctx, L.confirmRegistration(ctx, b, ev.id));
  const rej = L.registerInterest(ctx, c, ev.id, { state: 'maybe' }); L.approveRegistration(ctx, hu, rej.registration.id, false);
  const dd = L.registerInterest(ctx, d, ev.id, { state: 'maybe' }); L.approveRegistration(ctx, hu, dd.registration.id, true); L.confirmRegistration(ctx, d, ev.id); // waitlist
  L.cancelRegistration(ctx, a, ev.id); // refund + claim for d
  ctx.advance(3); L.sweep(ctx); // claim expired
  const ev2 = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000, startsInH: 1 }); const e = mkUser(ctx);
  paid(ctx, L.registerInterest(ctx, e, ev2.id, { state: 'sure' })); L.checkIn(ctx, hu, ev2.id, { registration_id: ctx.get('SELECT id FROM registrations WHERE user_id=?', e.id).id });
  const types = new Set(ctx.all('SELECT DISTINCT type FROM notifications').map((x) => x.type));
  for (const t of ['approved', 'rejected', 'refund', 'waitlist_claim', 'claim_expired', 'checkin_refund', 'confirmed', 'event_confirmed']) assert.ok(types.has(t), t);
  const ta = await tok(s, a);
  const me = (await s.api('GET', '/me', null, ta)).body; assert.ok(me.unread_notifications > 0);
  const list = (await s.api('GET', '/notifications', null, ta)).body;
  for (const n of list.notifications) { assert.ok(n.title && n.body && n.type && n.created_at); assert.equal(n.read_at, null); assert.ok('event_id' in n); assert.notEqual(n.body, n.title); }
  assert.equal(list.unread, me.unread_notifications);
  assert.equal((await s.api('GET', '/me/notifications', null, ta)).status, 200);
  const ra = await s.api('POST', '/notifications/read-all', {}, ta); assert.equal(ra.body.unread, 0);
  const after = (await s.api('GET', '/notifications', null, ta)).body; assert.ok(after.notifications.every((n) => n.read && n.read_at)); assert.equal((await s.api('GET', '/me', null, ta)).body.unread_notifications, 0);
  s.close();
});

test('S3 validation: past start, empty lat/lng, seats, check-in window + deposit_refunded_paise', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = await tok(s, hu);
  let r = await s.api('POST', '/host/events', futureEvent(-5), ht);
  assert.equal(r.status, 400); assert.match(r.body.error.message, /Start date must be in the future/);
  for (const bad of ['', '  ', 'abc', 91, null === 1]) assert.equal((await s.api('POST', '/host/events', futureEvent(100, { lat: bad, lng: 77.6 }), ht)).status, 400, String(bad));
  assert.equal((await s.api('POST', '/host/events', futureEvent(100, { lat: 12.9, lng: '' }), ht)).status, 400);
  assert.equal((await s.api('POST', '/host/events', futureEvent(100, { lat: 12.9, lng: 77.6 }), ht)).status, 200);
  const ut = await tok(s, mkUser(ctx));
  assert.equal((await s.api('GET', '/events?lat=&lng=&radius_km=5')).status, 400);
  assert.equal((await s.api('PATCH', '/me', { home_lat: '', home_lng: '' }, ut)).status, 400);
  const ev = mkEvent(ctx, host, { min_seats: 1, max_seats: 10, deposit_mode: 'fixed', deposit_amount: 10000 });
  for (const seats of [0, -1, 1.5, 5, 'x']) { const x = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', seats }, ut); assert.equal(x.status, 400, String(seats)); }
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure', seats: 2 }, ut)).body.registration.seats, 2);
  const u = ctx.get('SELECT user_id FROM registrations WHERE event_id=?', ev.id).user_id;
  paid(ctx, L.confirmRegistration(ctx, L.getUser(ctx, u), ev.id));
  const rid = ctx.get('SELECT id FROM registrations WHERE user_id=?', u).id;
  const early = await s.api('POST', `/host/events/${ev.id}/checkin`, { registration_id: rid }, ht);
  assert.equal(early.status, 409); assert.equal(early.body.error.code, 'CHECKIN_NOT_OPEN'); assert.ok(early.body.error.details.opens_at);
  ctx.advance(98.5);
  const ci = await s.api('POST', `/host/events/${ev.id}/checkin`, { registration_id: rid }, ht);
  assert.equal(ci.status, 200); assert.equal(ci.body.deposit_refunded_paise, 20000);
  const free = mkEvent(ctx, host, { min_seats: 1, startsInH: 1 }); const f = mkUser(ctx); L.registerInterest(ctx, f, free.id, { state: 'sure' });
  const ci2 = await s.api('POST', `/host/events/${free.id}/checkin`, { registration_id: ctx.get('SELECT id FROM registrations WHERE user_id=?', f.id).id }, ht);
  assert.equal(ci2.body.deposit_refunded_paise, 0);
  s.close();
});

test('S3 chat can_post, polls permissions, reports rules, resolved reports', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, chat_mode: 'announcement_only' });
  const [a, b, out] = [1, 2, 3].map(() => mkUser(ctx)); const admin = mkUser(ctx, 'Adm', 'male', { admin: true });
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id); const ta = await tok(s, a), tb = await tok(s, b), ht = await tok(s, hu), to = await tok(s, out), tadmin = await tok(s, admin);
  assert.equal((await s.api('GET', '/rooms', null, ta)).body.rooms[0].can_post, false);
  assert.equal((await s.api('GET', `/rooms/${room.id}`, null, ta)).body.can_post, false);
  assert.equal((await s.api('GET', '/rooms', null, ht)).body.rooms[0].can_post, true);
  assert.equal((await s.api('POST', `/rooms/${room.id}/polls`, { question: 'x?', options: ['a', 'b'] }, ta)).status, 403);
  assert.equal((await s.api('POST', `/rooms/${room.id}/polls`, { question: 'Time?', options: ['6', '7'] }, ht)).status, 200);
  await s.api('PATCH', `/rooms/${room.id}`, { mode: 'open' }, ht);
  assert.equal((await s.api('GET', `/rooms/${room.id}`, null, ta)).body.can_poll, false);
  const m = await s.api('POST', `/rooms/${room.id}/messages`, { body: 'hi all', client_msg_id: 'm1' }, ta);
  // reports
  assert.equal((await s.api('POST', '/reports', { target_type: 'user', target_id: a.id, reason: 'me' }, ta)).body.error.code, 'SELF_REPORT');
  assert.equal((await s.api('POST', '/reports', { target_type: 'message', target_id: m.body.message.id, reason: 'spam' }, to)).body.error.code, 'NOT_IN_ROOM');
  const rep = await s.api('POST', '/reports', { target_type: 'message', target_id: m.body.message.id, reason: 'spam' }, tb); assert.equal(rep.status, 200);
  assert.equal((await s.api('POST', '/reports', { target_type: 'message', target_id: m.body.message.id, reason: 'again' }, tb)).body.error.code, 'DUPLICATE_REPORT');
  ctx.advance(25);
  assert.equal((await s.api('POST', '/reports', { target_type: 'message', target_id: m.body.message.id, reason: 'again' }, tb)).status, 200);
  assert.equal((await s.api('POST', `/admin/reports/${rep.body.id}/resolve`, { action: 'dismiss' }, tadmin)).status, 200);
  assert.equal((await s.api('POST', `/admin/reports/${rep.body.id}/resolve`, { action: 'warn', note: 'n' }, tadmin)).body.error.code, 'ALREADY_RESOLVED');
  s.close();
});

test('S3 qr_token only for sure; extension banner flag', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 3, min_policy: 'extend', startsInH: 120 });
  const a = mkUser(ctx), b = mkUser(ctx); const ta = await tok(s, a);
  L.registerInterest(ctx, a, ev.id, { state: 'maybe' });
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, ta)).body.event.myRegistration.qr_token, undefined);
  L.registerInterest(ctx, b, ev.id, { state: 'sure' });
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, await tok(s, b))).body.event.myRegistration.qr_token.length > 4, true);
  let d = (await s.api('GET', `/events/${ev.id}`, null, ta)).body.event; assert.equal(d.deadline_extended_at, null); assert.equal(d.extensions_left, 2);
  ctx.advance(75); L.sweep(ctx);
  d = (await s.api('GET', `/events/${ev.id}`, null, ta)).body.event; assert.ok(d.deadline_extended_at); assert.equal(d.extensions_used, 1); assert.equal(d.extensions_left, 1);
  s.close();
});

test('(b) PATCH /host/events/:id: editable vs FIELD_LOCKED, ignored fields, venue-change notice', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx); const ht = await tok(s, hu);
  const d = (await s.api('POST', '/host/events', futureEvent(100), ht)).body.event;
  let r = await s.api('PATCH', `/host/events/${d.id}`, { price_paise: 60000, min_seats: 5, bogus: 1, title: 'Better title' }, ht);
  assert.equal(r.status, 200); assert.equal(r.body.event.price_paise, 60000); assert.deepEqual(r.body.ignored_fields, ['bogus']);
  assert.equal((await s.api('PATCH', `/host/events/${d.id}`, { starts_at: new Date(Date.now() - H).toISOString() }, ht)).body.error.message, 'Start date must be in the future');
  await s.api('POST', `/host/events/${d.id}/publish`, {}, ht);
  const u = mkUser(ctx); L.registerInterest(ctx, u, d.id, { state: 'maybe' });
  r = await s.api('PATCH', `/host/events/${d.id}`, { description: 'New text', what_to_bring: 'Water', max_seats: 12, price_paise: 60000 }, ht);
  assert.equal(r.status, 200); assert.equal(r.body.event.progress.max, 12);
  for (const body of [{ price_paise: 1 }, { min_seats: 2 }, { join_mode: 'approval' }, { gender_rule: 'women_only' }, { kind: 'open_dropin' }, { deposit: { mode: 'fixed', amount: 100 } }, { max_seats: 6 }, { refund_tiers: [{ hours_before: 1, refund_pct: 50 }] }]) {
    const x = await s.api('PATCH', `/host/events/${d.id}`, body, ht); assert.equal(x.status, 409, JSON.stringify(body)); assert.equal(x.body.error.code, 'FIELD_LOCKED');
  }
  await s.api('PATCH', `/host/events/${d.id}`, { meeting_point: 'New gate 9' }, ht);
  assert.ok(ctx.get(`SELECT 1 x FROM notifications WHERE user_id=? AND type='event_updated'`, u.id));
  assert.equal((await s.api('PATCH', `/host/events/${d.id}`, { title: 'Nope' }, await tok(s, u))).status, 403);
  s.close();
});

test('(a) SPA meta injection for /e/:slug and /h/:handle + /og svg', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx, 'meta_host');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head><title>Chalo - kuch karte hain</title><meta property="og:title" content="old" /></head><body><div id="root"></div></body></html>');
  const ev = mkEvent(ctx, host, { title: 'Clay <b>"hands"</b>', min_seats: 4 });
  const hid = mkEvent(ctx, host, { title: 'Secret', visibility: 'unlisted' });
  const srv = await new Promise((r) => { const x = createApp(ctx, { distDir: dir }).listen(0, () => r(x)); }); const base = `http://localhost:${srv.address().port}`;
  const html = await (await fetch(`${base}/e/${ev.slug}`)).text();
  assert.match(html, /<title>Clay &lt;b&gt;&quot;hands&quot;&lt;\/b&gt; — Chalo<\/title>/);
  assert.match(html, /property="og:image" content="http:\/\/localhost:\d+\/og\/.+\.svg"/); assert.match(html, /og:description" content="[^"]*more needed to confirm/);
  assert.equal((html.match(/og:title/g) || []).length, 1); assert.ok(!html.includes('content="old"')); assert.ok(html.includes('id="root"'));
  const svg = await fetch(`${base}/og/${ev.slug}.svg`); assert.equal(svg.headers.get('content-type').startsWith('image/svg+xml'), true);
  const body = await svg.text(); assert.match(body, /^<svg[^>]*width="1200"/); assert.ok(body.includes('Clay &lt;b&gt;')); assert.ok(!body.includes('<b>'));
  const hh = await (await fetch(`${base}/h/meta_host`)).text(); assert.match(hh, /<title>Host meta_host on Chalo<\/title>/);
  assert.ok(!(await (await fetch(`${base}/e/${hid.slug}`)).text()).includes('Secret'));
  assert.ok((await (await fetch(`${base}/e/${hid.slug}?t=${hid.share_token}`)).text()).includes('Secret'));
  assert.match(await (await fetch(`${base}/e/nope`)).text(), /Chalo - kuch karte hain/);
  assert.equal((await fetch(`${base}/og/${hid.slug}.svg`)).status, 200); // generic card, no title leak
  assert.ok(!(await (await fetch(`${base}/og/${hid.slug}.svg`)).text()).includes('Secret'));
  srv.close();
});
