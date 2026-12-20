import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../lifecycle.js';
import { createCtx } from '../ctx.js';
import { createApp } from '../app.js';
import { seedAll } from '../seed.js';
import { redact, safePath, goLiveChecklist, formatChecklist } from '../hardening.js';
import { summaryText, validateTiers } from '../refund.js';
import { availableLocales, renderNotification, coverage, normalizeLocale } from '../../shared/i18n.js';
import { fresh, mkUser, mkHost, mkEvent, server, login, H } from './helpers.js';

const tok = async (s, u) => (await s.api('POST', '/dev/login-as', { phone: u.phone.slice(3) })).body.token;
const tmpUploads = (ctx) => { ctx.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-up-')); return ctx.uploadDir; };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
const upload = (s, token, body, type = 'image/png') => fetch(s.base + '/host/uploads', { method: 'POST', headers: { 'content-type': type, authorization: 'Bearer ' + token }, body });
const evBody = (h = 100, o = {}) => ({ title: 'Clay hands', category: 'craft', area: 'Indiranagar', meeting_point: 'Gate 7', starts_at: new Date(Date.now() + h * H).toISOString(),
  ends_at: new Date(Date.now() + (h + 3) * H).toISOString(), min_seats: 4, max_seats: 8, price_paise: 50000, ...o });
const notes = (ctx, uid, type) => ctx.all('SELECT * FROM notifications WHERE user_id=? AND type=? ORDER BY created_at', uid, type);

// ---------------------------------------------------------------- 1. nudges
test('R3.1 confirm window copy, 12h/3h reminders to maybes only, confirmed/unconfirmed notices', () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const ev = mkEvent(ctx, host, { min_seats: 4, max_seats: 8 }); // deadline = start-48h = +52h
  const sures = [mkUser(ctx), mkUser(ctx)], maybes = [mkUser(ctx), mkUser(ctx), mkUser(ctx)];
  for (const u of sures) L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  L.registerInterest(ctx, maybes[0], ev.id, { state: 'maybe' });
  assert.equal(notes(ctx, maybes[0].id, 'confirm_window').length, 0); // 3 interested < 4
  L.registerInterest(ctx, maybes[1], ev.id, { state: 'maybe' }); // window opens at 4
  const w = notes(ctx, maybes[0].id, 'confirm_window');
  assert.equal(w.length, 1); assert.match(w[0].title, /needs 2 more to go ahead/); assert.match(w[0].body, /^Decide by /); assert.doesNotMatch(w[0].title + w[0].body, /ban sakta/);
  assert.equal(notes(ctx, maybes[1].id, 'confirm_window').length, 1);
  assert.equal(notes(ctx, sures[0].id, 'confirm_window').length, 0);
  L.registerInterest(ctx, maybes[2], ev.id, { state: 'maybe' });
  assert.equal(notes(ctx, maybes[2].id, 'confirm_window').length, 1); // late joiner also told
  // reminders
  L.sweep(ctx); assert.equal(notes(ctx, maybes[0].id, 'confirm_reminder').length, 0);
  ctx.advance(40.5); L.sweep(ctx); // deadline-12h passed
  let r = notes(ctx, maybes[0].id, 'confirm_reminder'); assert.equal(r.length, 1); assert.equal(JSON.parse(r[0].data).hours_left, 12);
  assert.equal(notes(ctx, sures[0].id, 'confirm_reminder').length, 0);
  L.sweep(ctx); L.sweep(ctx); assert.equal(notes(ctx, maybes[0].id, 'confirm_reminder').length, 1); // idempotent
  ctx.advance(9); L.sweep(ctx); // deadline-3h passed
  r = notes(ctx, maybes[0].id, 'confirm_reminder'); assert.equal(r.length, 2); assert.equal(JSON.parse(r[1].data).hours_left, 3);
  // everyone else confirms -> maybes told plan is going ahead
  L.registerInterest(ctx, maybes[0], ev.id, { state: 'sure' }); L.registerInterest(ctx, maybes[1], ev.id, { state: 'sure' });
  assert.equal(L.getEvent(ctx, ev.id).status, 'confirmed');
  const confirmedNote = notes(ctx, maybes[2].id, 'event_confirmed'); assert.equal(confirmedNote.length, 1); assert.match(confirmedNote[0].title, /going ahead/);
  assert.equal(notes(ctx, sures[0].id, 'chat_open').length, 1);
  // drop below min -> reverts + sure and maybe told
  L.cancelRegistration(ctx, maybes[1], ev.id);
  assert.equal(L.getEvent(ctx, ev.id).status, 'published');
  assert.equal(notes(ctx, sures[0].id, 'event_unconfirmed').length, 1); assert.equal(notes(ctx, maybes[2].id, 'event_unconfirmed').length, 1);
  assert.match(notes(ctx, maybes[2].id, 'event_unconfirmed')[0].title, /below its minimum/);
});

test('R3.1b window opened late skips elapsed reminder slots (no spam right after the window notice)', () => {
  const ctx = fresh(); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 8, decision_deadline: new Date(ctx.nowMs() + 2 * H).toISOString() });
  const [a, b] = [mkUser(ctx), mkUser(ctx)];
  L.registerInterest(ctx, a, ev.id, { state: 'maybe' }); L.registerInterest(ctx, b, ev.id, { state: 'maybe' });
  L.sweep(ctx);
  assert.equal(notes(ctx, a.id, 'confirm_window').length, 1); assert.equal(notes(ctx, a.id, 'confirm_reminder').length, 0);
});

test('R3.1c channels field, outbound_messages queue, /dev/outbox, opt-out', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2 }); const [a, b] = [mkUser(ctx), mkUser(ctx)];
  ctx.run(`UPDATE users SET prefs=? WHERE id=?`, JSON.stringify({ channels: { whatsapp: false } }), b.id);
  L.registerInterest(ctx, a, ev.id, { state: 'maybe' }); L.registerInterest(ctx, b, ev.id, { state: 'maybe' });
  const na = (await s.api('GET', '/notifications', null, await tok(s, a))).body.notifications.find((n) => n.type === 'confirm_window');
  assert.deepEqual(na.channels.map((c) => c.channel), ['in_app', 'whatsapp']);
  assert.equal(na.channels[0].status, 'delivered'); assert.equal(na.channels[1].status, 'queued'); assert.equal(na.channels[1].template_id, 'chalo_confirm_window_v1');
  const nb = (await s.api('GET', '/notifications', null, await tok(s, b))).body.notifications.find((n) => n.type === 'confirm_window');
  assert.deepEqual(nb.channels.map((c) => c.channel), ['in_app']);
  const box = (await s.api('GET', '/dev/outbox?template_id=chalo_confirm_window_v1')).body;
  assert.equal(box.count, 1); assert.equal(box.messages[0].status, 'queued'); assert.match(box.messages[0].to_masked, /•/); assert.ok(!JSON.stringify(box).includes(a.phone));
  ctx.devTools = false; assert.equal((await s.api('GET', '/dev/outbox')).status, 404);
  s.close();
});

// ---------------------------------------------------------------- 2. uploads
test('R3.2 host photo upload: validation, serving, ownership, cover index, cleanup', async () => {
  const ctx = fresh(); const dir = tmpUploads(ctx); const s = await server(ctx);
  const h1 = mkHost(ctx), h2 = mkHost(ctx), t1 = await tok(s, h1.user), t2 = await tok(s, h2.user);
  const stranger = mkUser(ctx); const ts = await tok(s, stranger);
  assert.equal((await upload(s, ts, PNG)).status, 403); // no host profile
  assert.equal((await fetch(s.base + '/host/uploads', { method: 'POST', headers: { 'content-type': 'image/png' }, body: PNG })).status, 401);
  assert.equal((await upload(s, t1, Buffer.from('<html>not an image at all, sorry</html>'))).status, 415); // magic bytes
  assert.equal((await upload(s, t1, PNG, 'text/html')).status, 415);
  assert.equal((await upload(s, t1, Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]))).status, 413);
  const ok = await upload(s, t1, PNG); assert.equal(ok.status, 201);
  const up = await ok.json(); assert.match(up.url, /^\/uploads\/[a-f0-9]{32}\.png$/);
  assert.ok(fs.existsSync(path.join(dir, path.basename(up.url))));
  const got = await fetch(s.base.replace('/api', '') + up.url);
  assert.equal(got.status, 200); assert.match(got.headers.get('cache-control'), /max-age=31536000/); assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await fetch(s.base.replace('/api', '') + '/uploads/..%2f..%2fapp.js')).status, 404); assert.equal((await fetch(s.base.replace('/api', '') + '/uploads/missing.png')).status, 404);
  const jpg = await (await upload(s, t1, JPG, 'image/jpeg')).json();
  // attach
  const cr = await s.api('POST', '/host/events', evBody(100, { photos: [up.url, jpg.url], cover_photo_index: 1 }), t1);
  assert.equal(cr.status, 200, JSON.stringify(cr.body)); const ev = cr.body.event;
  assert.deepEqual(ev.photos, [up.url, jpg.url]); assert.equal(ev.cover_photo_index, 1); assert.equal(ev.cover_photo, jpg.url); assert.ok(ev.cover.emoji);
  // another host cannot use my photo
  const bad = await s.api('POST', '/host/events', evBody(100, { photos: [up.url] }), t2); assert.equal(bad.status, 403); assert.equal(bad.body.error.code, 'PHOTO_NOT_OWNED');
  assert.equal((await s.api('POST', '/host/events', evBody(100, { photos: ['/uploads/' + 'a'.repeat(32) + '.png'] }), t1)).body.error.code, 'PHOTO_NOT_OWNED');
  assert.equal((await s.api('POST', '/host/events', evBody(100, { photos: ['javascript:alert(1)'] }), t1)).status, 400);
  assert.equal((await s.api('POST', '/host/events', evBody(100, { photos: Array(9).fill('https://x.example/a.jpg') }), t1)).status, 400);
  assert.equal((await s.api('POST', '/host/events', evBody(100, { photos: [up.url], cover_photo_index: 3 }), t1)).status, 400);
  assert.equal((await s.api('POST', '/host/events', evBody(100, { photos: ['https://x.example/a.jpg'] }), t1)).status, 400) // L7: external https photos are rejected;
  // list/detail expose photos
  await s.api('POST', `/host/events/${ev.id}/publish`, {}, t1);
  const card = (await s.api('GET', '/events')).body.events.find((e) => e.id === ev.id);
  assert.equal(card.cover_photo, jpg.url); assert.equal(card.photos.length, 2);
  // PATCH removes one photo -> its file is deleted, cover idx reset
  const pr = await s.api('PATCH', `/host/events/${ev.id}`, { photos: [up.url] }, t1); assert.equal(pr.status, 200);
  assert.equal(pr.body.event.cover_photo_index, null); assert.equal(pr.body.event.cover_photo, up.url);
  assert.ok(!fs.existsSync(path.join(dir, path.basename(jpg.url)))); assert.ok(fs.existsSync(path.join(dir, path.basename(up.url))));
  // delete: published -> 409; cancel then delete removes file
  assert.equal((await s.api('DELETE', `/host/events/${ev.id}`, null, t1)).body.error.code, 'CANNOT_DELETE');
  assert.equal((await s.api('DELETE', `/host/events/${ev.id}`, null, t2)).status, 403);
  await s.api('POST', `/host/events/${ev.id}/cancel`, {}, t1);
  assert.equal((await s.api('DELETE', `/host/events/${ev.id}`, null, t1)).status, 200);
  assert.ok(!fs.existsSync(path.join(dir, path.basename(up.url))));
  assert.equal(ctx.get('SELECT COUNT(*) n FROM media WHERE url=?', up.url).n, 0);
  // draft delete removes the row and files
  const up2 = await (await upload(s, t1, PNG)).json();
  const d = (await s.api('POST', '/host/events', evBody(100, { photos: [up2.url] }), t1)).body.event;
  const del = await s.api('DELETE', `/host/events/${d.id}`, null, t1); assert.equal(del.body.deleted, true);
  assert.ok(!fs.existsSync(path.join(dir, path.basename(up2.url)))); assert.equal(ctx.get('SELECT 1 x FROM events WHERE id=?', d.id), undefined);
  s.close(); fs.rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- 3. refund tiers
test('R3.3 refund tiers: validation, summary text, snapshot at publish, no 0h bug, attendee preview', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), t = await tok(s, h.user);
  for (const bad of [[{ hours_before: 6, refund_pct: 100 }, { hours_before: 24, refund_pct: 50 }], // later cancel refunds more
    Array(5).fill(0).map((_, i) => ({ hours_before: i * 10, refund_pct: 50 })), [{ hours_before: 24, refund_pct: 101 }], [{ hours_before: -1, refund_pct: 10 }], [{ hours_before: 24, refund_pct: 100 }, { hours_before: 24, refund_pct: 50 }], 'x'])
    assert.equal((await s.api('POST', '/host/events', evBody(100, { refund_tiers: bad }), t)).status, 400, JSON.stringify(bad));
  assert.equal(summaryText(validateTiers([{ hours_before: 6, refund_pct: 50 }, { hours_before: 24, refund_pct: 100 }])), '100% back until 24h before, 50% until 6h, then 0%');
  const cr = await s.api('POST', '/host/events', evBody(100, { deposit: { mode: 'fixed', amount: 20000 }, refund_tiers: [{ hours_before: 6, refund_pct: 50 }, { hours_before: 24, refund_pct: 100 }, { hours_before: 0, refund_pct: 0 }] }), t);
  assert.equal(cr.status, 200, JSON.stringify(cr.body)); const ev = cr.body.event;
  assert.deepEqual(ev.refund_tiers.map((x) => x.hours_before), [24, 6, 0]);
  assert.equal(ev.refund_summary_text, '100% back until 24h before, 50% until 6h, 0% until the plan starts');
  assert.ok(!ev.refund_summary.some((l) => /^0% back if you cancel 0h/.test(l)));
  assert.ok(ev.refund_summary.includes('0% back if you cancel any time before the plan starts'));
  assert.deepEqual(ev.refund_policy.applies_to, ['deposit']);
  // preview works on a draft and equals the anonymous view
  const pv = await s.api('GET', `/host/events/${ev.id}/attendee-preview`, null, t);
  assert.equal(pv.status, 200); assert.equal(pv.body.as, 'attendee'); assert.equal(pv.body.event.is_host, false); assert.equal(pv.body.event.meeting_point_locked, true); assert.equal(pv.body.event.meeting_point, undefined);
  assert.equal(pv.body.publishable, true); assert.equal(pv.body.event.myRegistration, null);
  assert.equal((await s.api('GET', `/host/events/${ev.id}/attendee-preview`, null, await tok(s, mkUser(ctx)))).status, 403);
  // snapshot at publish; locked afterwards
  const pub = await s.api('POST', `/host/events/${ev.id}/publish`, {}, t); assert.equal(pub.status, 200);
  assert.equal((await s.api('PATCH', `/host/events/${ev.id}`, { refund_tiers: [{ hours_before: 1, refund_pct: 10 }] }, t)).body.error.code, 'FIELD_LOCKED');
  // default tiers snapshot for events without any
  const d = (await s.api('POST', '/host/events', evBody(100), t)).body.event; await s.api('POST', `/host/events/${d.id}/publish`, {}, t);
  assert.deepEqual(JSON.parse(ctx.get('SELECT refund_tiers x FROM events WHERE id=?', d.id).x), [{ hours_before: 24, refund_pct: 100 }]);
  // cancellation uses tiers: 10h before start with 24/100,6/50,0/0 -> 50%
  const u = mkUser(ctx), ut = await tok(s, u);
  ctx.run('UPDATE events SET starts_at=?, ends_at=?, decision_deadline=? WHERE id=?', new Date(ctx.nowMs() + 10 * H).toISOString(), new Date(ctx.nowMs() + 13 * H).toISOString(), new Date(ctx.nowMs() + 5 * H).toISOString(), ev.id);
  const j = await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, ut);
  await s.api('POST', `/payments/${j.body.paymentOrder.order_id}/mock-pay`, { outcome: 'success' }, ut);
  const det = (await s.api('GET', `/events/${ev.id}`, null, ut)).body;
  assert.equal(det.myRegistration.cancel_preview.refund_pct, 50); assert.equal(det.is_host, false);
  const c = await s.api('POST', `/events/${ev.id}/cancel`, {}, ut); assert.equal(c.body.refunded_paise, 10000); assert.equal(c.body.forfeited_paise, 10000);
  s.close();
});

// ---------------------------------------------------------------- 4. dashboard
test('R3.4 host dashboard: sorted list with counts, approve-all with skips, roster groups', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), t = await tok(s, h.user);
  const late = mkEvent(ctx, h.host, { title: 'Later', startsInH: 300, join_mode: 'approval', gender_rule: 'women_only', min_seats: 2, max_seats: 6 });
  const soon = mkEvent(ctx, h.host, { title: 'Sooner', startsInH: 90, min_seats: 2 });
  const women = [mkUser(ctx, 'W', 'female'), mkUser(ctx, 'W', 'female')], man = mkUser(ctx, 'M', 'male');
  for (const w of women) L.registerInterest(ctx, w, late.id, { state: 'maybe' });
  ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,seats,qr_token,created_at,updated_at) VALUES ('rm','${late.id}','${man.id}','pending_approval',1,'qq',?,?)`, ctx.nowISO(), ctx.nowISO()); // a man slipped in before women-only
  L.registerInterest(ctx, mkUser(ctx), soon.id, { state: 'sure' }); L.registerInterest(ctx, mkUser(ctx), soon.id, { state: 'maybe' });
  const ls = (await s.api('GET', '/host/events', null, t)).body.events;
  assert.deepEqual(ls.map((e) => e.title), ['Sooner', 'Later']);
  assert.equal(ls[0].sure, 1); assert.equal(ls[0].maybe, 1); assert.equal(ls[0].pending_approvals, 0);
  assert.equal(ls[1].pending_approvals, 3); assert.equal(ls[1].waitlist, 0);
  const aa = await s.api('POST', `/host/events/${late.id}/approve-all`, {}, t);
  assert.equal(aa.status, 200, JSON.stringify(aa.body)); assert.equal(aa.body.approved.length, 2); assert.equal(aa.body.skipped.length, 1);
  assert.equal(aa.body.skipped[0].code, 'WOMEN_ONLY'); assert.ok(aa.body.skipped[0].reason);
  assert.equal(ctx.get(`SELECT state FROM registrations WHERE id='rm'`).state, 'pending_approval');
  assert.equal((await s.api('POST', `/host/events/${late.id}/approve-all`, {}, await tok(s, mkUser(ctx)))).status, 403);
  assert.equal((await s.api('POST', `/host/events/${late.id}/approve-all`, {}, t)).body.approved.length, 0); // idempotent
  // gender ratio + full
  const cap = mkEvent(ctx, h.host, { title: 'Cap', startsInH: 120, join_mode: 'approval', min_seats: 2, max_seats: 4, max_pct_men: 25 });
  const men = [mkUser(ctx, 'A', 'male'), mkUser(ctx, 'B', 'male')];
  for (const m of men) ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,seats,qr_token,created_at,updated_at) VALUES (?,?,?,'pending_approval',1,?,?,?)`, 'r' + m.id, cap.id, m.id, 'q' + m.id, ctx.nowISO(), ctx.nowISO());
  const mkSure = mkUser(ctx, 'S', 'male'); L.registerInterest(ctx, mkUser(ctx, 'F', 'female'), cap.id, { state: 'maybe' }); // pending too
  ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,seats,qr_token,created_at,updated_at) VALUES ('sm',?,?,'sure',1,'qsm',?,?)`, cap.id, mkSure.id, ctx.nowISO(), ctx.nowISO()); // men cap = floor(4*.25)=1 already used
  const aa2 = (await s.api('POST', `/host/events/${cap.id}/approve-all`, {}, t)).body;
  assert.ok(aa2.skipped.every((x) => x.code === 'GENDER_RATIO_FULL') && aa2.skipped.length === 2, JSON.stringify(aa2));
  // roster groups
  const ro = (await s.api('GET', `/host/events/${late.id}/roster`, null, t)).body;
  assert.deepEqual(ro.groups.map((g) => g.key), ['sure', 'maybe', 'waitlist', 'pending_approval']);
  assert.equal(ro.counts.maybe, 2); assert.equal(ro.counts.pending_approval, 1); assert.equal(ro.groups[1].count, 2); assert.equal(ro.members.length, 3);
  assert.ok(Array.isArray(ro.sure) && Array.isArray(ro.maybe)); // legacy keys intact
  assert.equal(JSON.stringify(ro).includes('+91'), false);
  s.close();
});

test('R3.4b payouts-summary (json + csv) and richer metrics', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), t = await tok(s, h.user);
  const ev = mkEvent(ctx, h.host, { min_seats: 2, max_seats: 6, deposit_mode: 'fixed', deposit_amount: 20000 });
  const users = [mkUser(ctx, '=Evil', 'female'), mkUser(ctx), mkUser(ctx)];
  for (const u of users) { const o = L.registerInterest(ctx, u, ev.id, { state: 'sure' }); L.handleWebhook(ctx, { idempotency_key: 'k' + u.id, order_id: o.paymentOrder.order_id, outcome: 'success' }); }
  const mid = (await s.api('GET', `/host/events/${ev.id}/payouts-summary`, null, t)).body;
  assert.equal(mid.collected_paise, 60000); assert.equal(mid.held_paise, 60000); assert.equal(mid.net_paise, 0); assert.equal(mid.lines.length, 3);
  assert.equal((await s.api('GET', `/host/events/${ev.id}/payouts-summary`, null, await tok(s, mkUser(ctx)))).status, 403);
  // check one in, one cancels late (forfeit) via sim: start now-ish
  ctx.advance(99); // inside check-in window; refund tiers default: <24h -> 0%
  L.checkIn(ctx, h.user, ev.id, { registration_id: ctx.get('SELECT id FROM registrations WHERE user_id=?', users[0].id).id });
  L.cancelRegistration(ctx, users[1], ev.id);
  L.completeEvent(ctx, ev.id); ctx.advance(30); L.sweep(ctx); // forfeiture is final only after the 24h dispute window
  const sm = (await s.api('GET', `/host/events/${ev.id}/payouts-summary`, null, t)).body;
  assert.equal(sm.collected_paise, 60000); assert.equal(sm.refunded_paise, 20000); assert.equal(sm.forfeited_paise, 40000); assert.equal(sm.held_paise, 0); assert.equal(sm.net_paise, 40000);
  assert.ok(sm.lines.every((l) => l.first_name && !('phone' in l)));
  const csv = await fetch(s.base + `/host/events/${ev.id}/payouts-summary?format=csv`, { headers: { authorization: 'Bearer ' + t } });
  assert.match(csv.headers.get('content-type'), /text\/csv/); const txt = await csv.text();
  assert.equal(txt.split('\n')[0], 'registration_id,first_name,state,collected_paise,refunded_paise,forfeited_paise,held_paise,status,captured_at');
  assert.ok(txt.includes("'=Evil1") || txt.includes("'=Evil"), 'csv formula injection neutralised'); assert.ok(!/^=/m.test(txt));
  const m = (await s.api('GET', '/host/metrics', null, t)).body;
  assert.equal(m.events_completed, 1); assert.equal(m.revenue.deposits_collected_paise, 60000); assert.equal(m.revenue.forfeited_paise, 40000); assert.equal(m.revenue.net_paise, 40000);
  assert.equal(m.per_event.length, 1); assert.equal(m.per_event[0].attended, 1); assert.equal(m.per_event[0].show_up_pct, 50); assert.ok(m.per_event[0].fill_pct >= 0);
  assert.equal(m.trend_by_week.length, 1); assert.match(m.trend_by_week[0].week_start, /^\d{4}-\d\d-\d\d$/); assert.equal(new Date(m.trend_by_week[0].week_start + 'T00:00:00Z').getUTCDay(), 1);
  assert.ok('fill_rate' in m && 'show_up_rate' in m && 'followers' in m);
  s.close();
});

// ---------------------------------------------------------------- 5. custom location
test('R3.5 custom venue pin must be inside the city; presets fill coords', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), t = await tok(s, h.user);
  const ok = await s.api('POST', '/host/events', evBody(100, { city_id: 'blr', lat: 12.9719, lng: 77.6412, area: 'Behind the old bakery, 6th cross' }), t);
  assert.equal(ok.status, 200); assert.equal(ok.body.event.location_source, 'custom'); assert.equal(ok.body.event.lat, 12.9719); assert.equal(ok.body.event.area, 'Behind the old bakery, 6th cross');
  const out = await s.api('POST', '/host/events', evBody(100, { city_id: 'blr', lat: 17.44, lng: 78.38 }), t); assert.equal(out.status, 400); assert.equal(out.body.error.code, 'LOCATION_OUT_OF_CITY');
  assert.equal((await s.api('POST', '/host/events', evBody(100, { lat: 12.97 }), t)).status, 400); // lat without lng
  const pre = await s.api('POST', '/host/events', evBody(100, { area: 'Koramangala' }), t);
  assert.equal(pre.body.event.location_source, 'preset'); assert.ok(Math.abs(pre.body.event.lat - 12.9352) < 1e-6);
  const none = await s.api('POST', '/host/events', evBody(100, { area: 'Some tiny lane nobody has heard of' }), t);
  assert.equal(none.body.event.lat, null);
  const pubNone = await s.api('POST', `/host/events/${none.body.event.id}/publish`, {}, t); assert.ok(pubNone.body.warnings.some((w) => w.code === 'NO_COORDS'));
  // patch: moving pin out of city rejected; custom survives area text change
  assert.equal((await s.api('PATCH', `/host/events/${ok.body.event.id}`, { lat: 17.4, lng: 78.4 }, t)).status, 400);
  const p = await s.api('PATCH', `/host/events/${ok.body.event.id}`, { area: 'Near the lake gate' }, t); assert.equal(p.body.event.lat, 12.9719);
  // hyderabad host
  const hy = mkHost(ctx); ctx.run(`UPDATE hosts SET city_id='hyd' WHERE id=?`, hy.host.id);
  const hv = await s.api('POST', '/host/events', evBody(100, { lat: 17.4401, lng: 78.3489 }), await tok(s, hy.user)); assert.equal(hv.status, 200); assert.equal(hv.body.event.city_id, 'hyd');
  assert.equal((await s.api('POST', '/host/events', evBody(100, { lat: 12.97, lng: 77.6 }), await tok(s, hy.user))).status, 400);
  // radius search uses the custom pin
  await s.api('POST', `/host/events/${ok.body.event.id}/publish`, {}, t);
  const near = (await s.api('GET', '/events?lat=12.972&lng=77.641&radius_km=1')).body.events; assert.ok(near.some((e) => e.id === ok.body.event.id));
  const bb = (await s.api('GET', '/cities')).body.cities[0].bbox; assert.ok(bb.min_lat < bb.max_lat);
  s.close();
});

// ---------------------------------------------------------------- 6. plans payload
test('R3.6 /me/plans default_tab + next_action; host is_host', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), ht = await tok(s, h.user);
  const u = mkUser(ctx), ut = await tok(s, u);
  let p = (await s.api('GET', '/me/plans', null, ut)).body; assert.equal(p.default_tab, 'confirmed'); assert.deepEqual(p.tab_counts, { interested: 0, confirmed: 0, past: 0 });
  const maybeEv = mkEvent(ctx, h.host, { title: 'Maybe plan', min_seats: 3 });
  L.registerInterest(ctx, u, maybeEv.id, { state: 'maybe' });
  p = (await s.api('GET', '/me/plans', null, ut)).body; assert.equal(p.default_tab, 'interested'); assert.equal(p.tab_counts.interested, 1);
  assert.equal(p.tab, 'interested'); assert.equal(p.plans[0].next_action, 'none'); assert.ok(p.plans[0].next_action_label);
  // window opens -> confirm_by with deadline
  L.registerInterest(ctx, mkUser(ctx), maybeEv.id, { state: 'maybe' }); L.registerInterest(ctx, mkUser(ctx), maybeEv.id, { state: 'maybe' });
  p = (await s.api('GET', '/me/plans', null, ut)).body; assert.equal(p.plans[0].next_action, 'confirm_by'); assert.ok(p.plans[0].next_action_deadline);
  // deposit event: start paying -> pay_deposit
  const depEv = mkEvent(ctx, h.host, { title: 'Dep', min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const o = L.registerInterest(ctx, u, depEv.id, { state: 'sure' }); assert.ok(o.paymentOrder);
  p = (await s.api('GET', '/me/plans?tab=interested', null, ut)).body; assert.equal(p.plans.find((x) => x.event.id === depEv.id).next_action, 'pay_deposit');
  L.handleWebhook(ctx, { idempotency_key: 'kk', order_id: o.paymentOrder.order_id, outcome: 'success' });
  p = (await s.api('GET', '/me/plans', null, ut)).body; assert.equal(p.default_tab, 'confirmed'); assert.equal(p.tab, 'interested'); assert.equal(p.tab_counts.confirmed, 1);
  // waitlist claim_seat
  const full = mkEvent(ctx, h.host, { title: 'Tiny', min_seats: 1, max_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const a = mkUser(ctx), w = mkUser(ctx), wt = await tok(s, w);
  paidSure(ctx, a, full); L.registerInterest(ctx, w, full.id, { state: 'sure' });
  L.cancelRegistration(ctx, a, full.id);
  const wp = (await s.api('GET', '/me/plans', null, wt)).body.plans[0]; assert.equal(wp.next_action, 'claim_seat'); assert.ok(wp.next_action_deadline);
  // host sees is_host true and meeting point; attendee false
  const d = (await s.api('GET', `/events/${maybeEv.id}`, null, ht)).body; assert.equal(d.is_host, true); assert.equal(d.myRegistration, null);
  assert.equal((await s.api('GET', `/events/${maybeEv.id}`, null, ut)).body.is_host, false);
  const admin = mkUser(ctx, 'Adm', 'other', { admin: true }); const ad = (await s.api('GET', `/events/${maybeEv.id}`, null, await tok(s, admin))).body;
  assert.equal(ad.is_host, false); assert.equal(ad.is_admin_view, true);
  s.close();
});
function paidSure(ctx, user, ev) { const o = L.registerInterest(ctx, user, ev.id, { state: 'sure' }); L.handleWebhook(ctx, { idempotency_key: 'p' + user.id, order_id: o.paymentOrder.order_id, outcome: 'success' }); }

// ---------------------------------------------------------------- 7. safety
test('R3.7 trusted contacts (masked, max 3), share-plan text, tokenised share page, arrived-safe', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), u = mkUser(ctx, 'Ananya', 'female'), ut = await tok(s, u), other = await tok(s, mkUser(ctx));
  const ev = mkEvent(ctx, h.host, { min_seats: 1, title: 'Pottery', meeting_point: 'Studio door 4' });
  assert.equal((await s.api('POST', '/me/trusted-contacts', { name: 'Amma', phone: '9812345678' })).status, 401);
  const c1 = await s.api('POST', '/me/trusted-contacts', { name: 'Amma', phone: '98123 45678' }, ut);
  assert.equal(c1.status, 201); assert.match(c1.body.contact.phone_masked, /•/); assert.ok(!JSON.stringify(c1.body).includes('9812345678')); assert.equal(c1.body.contact.name, 'Amma');
  assert.equal((await s.api('POST', '/me/trusted-contacts', { name: 'Dup', phone: '9812345678' }, ut)).body.error.code, 'DUPLICATE_CONTACT');
  assert.equal((await s.api('POST', '/me/trusted-contacts', { name: 'Bad', phone: '12345' }, ut)).status, 400);
  await s.api('POST', '/me/trusted-contacts', { name: 'Bhai', phone: '9812345679' }, ut); await s.api('POST', '/me/trusted-contacts', { name: 'Dost', phone: '9812345670' }, ut);
  assert.equal((await s.api('POST', '/me/trusted-contacts', { name: 'Fourth', phone: '9812345671' }, ut)).body.error.code, 'MAX_CONTACTS');
  const list = (await s.api('GET', '/me/trusted-contacts', null, ut)).body.contacts; assert.equal(list.length, 3); assert.ok(list.every((c) => !('phone' in c)));
  assert.equal(JSON.stringify((await s.api('GET', '/me', null, ut)).body).includes('9812345678'), false);
  // sharing requires a confirmed seat
  assert.equal((await s.api('POST', `/events/${ev.id}/share-plan`, {}, ut)).body.error.code, 'NOT_CONFIRMED');
  L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  assert.equal((await s.api('POST', `/events/${ev.id}/share-plan`, {}, other)).status, 403);
  const sp = (await s.api('POST', `/events/${ev.id}/share-plan`, { contact_id: list[0].id }, ut)).body;
  assert.match(sp.text, /Pottery/); assert.match(sp.text, /Studio door 4/); assert.ok(sp.text.includes(`Host ${h.host.display_name}`) || sp.text.includes(h.host.display_name)); assert.ok(sp.text.includes('/s/' + sp.token));
  assert.match(sp.share_url, /\/s\/[a-f0-9]+$/); assert.ok(sp.wa_url.startsWith('https://wa.me/919812345678?text=')); assert.ok(sp.expires_at > ev.ends_at);
  assert.equal((await s.api('POST', `/events/${ev.id}/share-plan`, {}, ut)).body.token, sp.token); // stable token
  // public tokenised page: essentials, first names only, no phones
  const pg = await s.api('GET', `/share/${sp.token}`); assert.equal(pg.status, 200);
  assert.equal(pg.body.event.title, 'Pottery'); assert.equal(pg.body.sharer_first_name, u.name.split(' ')[0]); assert.ok(pg.body.host_first_name);
  assert.ok(!/\+91|9812345|phone/.test(JSON.stringify(pg.body)));
  assert.equal((await s.api('GET', '/share/nope')).body.error.code, 'SHARE_NOT_FOUND');
  // arrived safe -> queued messages to contacts + share page flags
  const as = await s.api('POST', `/events/${ev.id}/arrived-safe`, { status: 'arrived' }, ut); assert.equal(as.body.notified_contacts, 3); assert.ok(as.body.arrived_at);
  assert.equal((await s.api('GET', `/share/${sp.token}`)).body.arrived.arrived_at, as.body.arrived_at);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM outbound_messages WHERE template_id='chalo_trusted_arrived_v1'`).n, 3);
  assert.equal((await s.api('POST', `/events/${ev.id}/arrived-safe`, { status: 'x' }, ut)).status, 400);
  // expiry: end + 6h
  ctx.advance(100 + 3 + 6.1); const gone = await s.api('GET', `/share/${sp.token}`); assert.equal(gone.status, 410); assert.equal(gone.body.error.code, 'SHARE_EXPIRED');
  assert.equal((await s.api('DELETE', `/me/trusted-contacts/${list[0].id}`, null, ut)).status, 200);
  s.close();
});

test('R3.7b arrived-safe (start+30m) and reached-home (end+1h) nudges, chat role badges', async () => {
  const ctx = fresh(); const s = await server(ctx); const h = mkHost(ctx), a = mkUser(ctx), maybe = mkUser(ctx);
  const ev = mkEvent(ctx, h.host, { min_seats: 1, startsInH: 5 });
  L.registerInterest(ctx, a, ev.id, { state: 'sure' }); L.registerInterest(ctx, maybe, ev.id, { state: 'maybe' });
  ctx.advance(5.2); L.sweep(ctx); assert.equal(notes(ctx, a.id, 'arrived_safe').length, 0); // only 12 min in
  ctx.advance(0.4); L.sweep(ctx); assert.equal(notes(ctx, a.id, 'arrived_safe').length, 1); L.sweep(ctx); assert.equal(notes(ctx, a.id, 'arrived_safe').length, 1);
  assert.equal(notes(ctx, maybe.id, 'arrived_safe').length, 0); assert.equal(notes(ctx, a.id, 'reached_home').length, 0);
  ctx.advance(3); L.sweep(ctx); assert.equal(notes(ctx, a.id, 'reached_home').length, 0); // end is +3h after start, so +1h after end not yet
  ctx.advance(1); L.sweep(ctx); assert.equal(notes(ctx, a.id, 'reached_home').length, 1);
  // role badges
  const ta = await tok(s, a); const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id);
  const rd = (await s.api('GET', `/rooms/${room.id}`, null, ta)).body;
  assert.equal(rd.members[0].role_badge, 'Host'); assert.equal(rd.members.find((m) => m.id === a.id).role_badge, null);
  const co = mkUser(ctx); ctx.run('INSERT INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?,?,?)', room.id, co.id, 'cohost', ctx.nowISO());
  assert.equal((await s.api('GET', `/rooms/${room.id}`, null, ta)).body.members.find((m) => m.id === co.id).role_badge, 'Co-host');
  await s.api('POST', `/rooms/${room.id}/messages`, { body: 'hi', client_msg_id: 'm1' }, ta);
  s.close();
});

// ---------------------------------------------------------------- 8. language
test('R3.8 i18n: coverage, locale PATCH, notifications rendered per locale', async () => {
  const loc = availableLocales(); const by = Object.fromEntries(loc.map((l) => [l.code, l]));
  assert.equal(by.en.coverage, 100); assert.ok(by['hi-Latn'].coverage >= 90); assert.equal(by.te.needs_native_review, true); assert.equal(by.kn.needs_native_review, true);
  assert.ok(by.te.coverage < 100 && by.te.coverage > 0); assert.equal(coverage('xx'), 100); assert.equal(normalizeLocale('hinglish'), 'hi-Latn');
  assert.equal(renderNotification('confirm_window', 'te', { event: 'X', n: 2, time: 't' }).locale, 'te');
  assert.equal(renderNotification('arrived_safe', 'te', { event: 'X' }).fallback, true); // missing key -> English
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx), ev = mkEvent(ctx, host, { min_seats: 2, title: 'Clay' });
  const u = mkUser(ctx), v = mkUser(ctx), ut = await tok(s, u);
  const me = (await s.api('GET', '/me', null, ut)).body; assert.ok(me.available_locales.some((l) => l.code === 'kn' && 'coverage' in l)); assert.equal(me.locale, 'en');
  assert.equal((await s.api('GET', '/locales')).body.hide_below_coverage, 60);
  assert.equal((await s.api('PATCH', '/me', { language: 'klingon' }, ut)).status, 400);
  for (const l of ['en', 'hinglish', 'hi-Latn', 'te', 'kn']) assert.equal((await s.api('PATCH', '/me', { language: l }, ut)).status, 200);
  L.registerInterest(ctx, u, ev.id, { state: 'maybe' }); L.registerInterest(ctx, v, ev.id, { state: 'maybe' });
  const get = async (lang) => { await s.api('PATCH', '/me', { language: lang }, ut); return (await s.api('GET', '/notifications', null, ut)).body.notifications.find((n) => n.type === 'confirm_window'); };
  const en = await get('en'); assert.match(en.title, /Clay needs 2 more to go ahead/); assert.equal(en.locale, 'en');
  const hi = await get('hi-Latn'); assert.match(hi.title, /Plan ban sakta hai/); assert.equal(hi.locale, 'hi-Latn');
  assert.match((await get('hinglish')).title, /Plan ban sakta hai/);
  const te = await get('te'); assert.match(te.title, /[\u0C00-\u0C7F]/); assert.equal(te.locale, 'te');
  const kn = await get('kn'); assert.match(kn.title, /[\u0C80-\u0CFF]/);
  s.close();
});

// ---------------------------------------------------------------- 9. empty-search fallback
test('R3.9 empty search suggestions + women_only_nearby', async () => {
  const ctx = fresh(); const s = await server(ctx); seedAll(ctx);
  const hyd = { lat: 17.4435, lng: 78.3772 };
  const base = `lat=${hyd.lat}&lng=${hyd.lng}`;
  const full = (await s.api('GET', `/events?city=hyd&${base}&radius_km=10&vibe=no-icebreakers`)).body; assert.ok(full.count > 0 && !full.suggestions); // seed has these in Hyderabad
  const r = (await s.api('GET', `/events?city=hyd&${base}&radius_km=10&vibe=women-friendly-xyz`)).body;
  assert.equal(r.count, 0); assert.ok(r.suggestions); assert.equal(r.suggestions.dropped_filter, 'vibe'); assert.ok(r.suggestions.nearest_matches.length > 0); assert.ok(r.suggestions.message);
  // no-icebreakers with nothing left -> introvert-friendly alternative
  ctx.run(`UPDATE events SET vibe_tags=REPLACE(vibe_tags, '"no-icebreakers"', '"x"')`);
  const alt = (await s.api('GET', `/events?city=hyd&${base}&radius_km=10&vibe=no-icebreakers`)).body;
  assert.equal(alt.count, 0); assert.equal(alt.suggestions.dropped_filter, 'vibe'); assert.equal(alt.suggestions.alternative_vibe, 'introvert-friendly');
  for (const id of alt.suggestions.nearest_matches) assert.ok((await s.api('GET', `/events/${id}`)).body.vibe_tags.includes('introvert-friendly'));
  // widen radius
  const tiny = (await s.api('GET', `/events?lat=17.4486&lng=78.3908&radius_km=1&category=music`)).body;
  assert.equal(tiny.count, 0); assert.ok(tiny.suggestions.widen_radius_km > 1); assert.ok(tiny.suggestions.nearest_matches.length > 0);
  // women-only just outside radius: place a women-only plan ~9km from a point with nothing around
  const pt = { lat: 12.9784, lng: 77.6408 }; // Indiranagar
  ctx.run(`UPDATE events SET status='cancelled' WHERE city_id='blr'`);
  const { host } = mkHost(ctx); mkEvent(ctx, host, { gender_rule: 'women_only', lat: 12.9784 + 0.06, lng: 77.6408, vibe_tags: JSON.stringify(['women-only']) });
  const wn = (await s.api('GET', `/events?lat=${pt.lat}&lng=${pt.lng}&radius_km=2`)).body; assert.equal(wn.count, 0); assert.ok(wn.women_only_nearby && wn.women_only_nearby.count === 1); assert.ok(wn.women_only_nearby.nearest_km > 6 && wn.women_only_nearby.nearest_km < 7.5);
  const none = (await s.api('GET', `/events?lat=${pt.lat}&lng=${pt.lng}&radius_km=2&vibe=zzz&category=music`)).body; assert.equal(none.suggestions.nearest_matches.length >= 0, true);
  assert.equal((await s.api('GET', '/events?lat=1&lng=1')).body.suggestions, undefined); // no filter that could be relaxed -> none
  s.close();
});

// ---------------------------------------------------------------- 10. production safety
test('R3.10 production: OTP fails closed, webhook secret required, headers, healthz', async () => {
  const env = { NODE_ENV: 'production' };
  const ctx = createCtx({ dbPath: ':memory:', env, uploadDir: os.tmpdir() });
  assert.equal(ctx.otpService.enabled, false); assert.equal(ctx.otpCode, null); assert.equal(ctx.mockSecret, null); assert.equal(ctx.devTools, false);
  assert.ok(ctx.otpService.warnings.join(' ').includes('123456'));
  const { seedCities } = await import('../cities.js'); seedCities(ctx);
  const s = await server(ctx);
  const r = await s.api('POST', '/auth/otp', { phone: '9876543210' }); assert.equal(r.status, 503); assert.equal(r.body.error.code, 'OTP_NOT_CONFIGURED');
  assert.equal((await s.api('POST', '/auth/verify', { phone: '9876543210', otp: '123456', name: 'X', adult_confirmed: true })).status, 503);
  assert.equal((await s.api('POST', '/webhooks/mock', { order_id: 'x', outcome: 'success' }, null, { 'x-mock-secret': 'undefined' })).status, 503);
  const hz = await fetch(s.base.replace('/api', '') + '/healthz'); assert.equal(hz.status, 200); assert.equal((await hz.json()).ok, true);
  assert.equal((await s.api('GET', '/healthz')).body.db, true);
  const hh = await fetch(s.base + '/health'); assert.equal(hh.headers.get('x-content-type-options'), 'nosniff'); assert.equal(hh.headers.get('referrer-policy'), 'strict-origin-when-cross-origin'); assert.match(hh.headers.get('strict-transport-security'), /max-age/);
  const root = await fetch(s.base.replace('/api', '') + '/healthz'); assert.match(root.headers.get('content-security-policy'), /default-src 'self'/); assert.match(root.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  s.close();
  // with OTP_CODE or provider it works and codes are random for provider mode
  const c2 = createCtx({ dbPath: ':memory:', env: { NODE_ENV: 'production', OTP_CODE: '482913' } }); assert.equal(c2.otpService.enabled, true); assert.equal(c2.otpService.verify('+919999999999', '123456'), false); assert.equal(c2.otpService.verify('+919999999999', '482913'), true);
  const logs = []; const c3 = createCtx({ dbPath: ':memory:', env: { NODE_ENV: 'production', OTP_PROVIDER: 'console', MOCK_WEBHOOK_SECRET: 's3' } });
  assert.equal(c3.otpService.enabled, true); assert.equal(c3.mockSecret, 's3');
  const { createOtpService } = await import('../otp.js'); const o = createOtpService({ NODE_ENV: 'production', OTP_PROVIDER: 'console' }, (l) => logs.push(l));
  o.send('+919999999999'); const code = /is (\d{6})/.exec(logs[0])[1]; assert.equal(o.verify('+919999999999', '123456'), code === '123456'); assert.equal(o.verify('+919999999999', code), code !== '123456' ? true : o.verify('+919999999999', code)); assert.ok(!logs[0].includes('9999999999'));
  // dev (non production) still defaults to 123456
  assert.equal(createCtx({ dbPath: ':memory:', env: {} }).otpCode, '123456');
  // checklist
  const cl = goLiveChecklist({ NODE_ENV: 'production' }, ctx); assert.ok(cl.some((i) => !i.ok && /OTP/.test(i.item))); assert.match(formatChecklist(cl), /go-live checklist/);
  assert.ok(cl.find((i) => /MOCK_WEBHOOK_SECRET/.test(i.item)).ok === false);
});

test('R3.10b PII-safe structured logs + write rate limit', async () => {
  assert.equal(redact('call 9876543210 or +91 98765 43210 mail a.b@x.com Bearer abc123def456'), 'call [phone] or [phone] mail [email] Bearer [token]');
  assert.ok(!safePath('/api/share/0123456789abcdef01234567?phone=9876543210').includes('0123456789'));
  assert.equal(safePath('/api/events?phone=9876543210&q=pottery'), '/api/events?phone,q=*');
  const ctx = fresh(); const lines = [];
  const app = createApp(ctx, { log: true, logSink: (l) => lines.push(l), rateLimit: { max: 5, anonMax: 3, windowMs: 60000 } });
  const srv = await new Promise((r) => { const x = app.listen(0, () => r(x)); }); const base = `http://localhost:${srv.address().port}/api`;
  const post = (p, body, h = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(body) });
  const first = await post('/auth/otp', { phone: '9876543210' }); assert.equal(first.status, 200);
  await fetch(base + '/events?q=9876543210'); await fetch(base + '/me', { headers: { authorization: 'Bearer secrettoken123456789012345678' } });
  const all = lines.join('\n'); assert.ok(!/9876543210|secrettoken/.test(all), all); const j = JSON.parse(lines[0]); assert.equal(j.method, 'POST'); assert.equal(j.status, 200); assert.ok(j.id && j.path === '/api/auth/otp' && /^\d{4}-\d\d-\d\dT\d\d:/.test(j.ts));
  await post('/auth/otp', { phone: '9876543211' }); await post('/auth/otp', { phone: '9876543212' });
  const lim = await post('/auth/otp', { phone: '9876543213' }); assert.equal(lim.status, 429); assert.equal((await lim.json()).error.code, 'RATE_LIMITED'); assert.ok(lim.headers.get('retry-after'));
  assert.equal((await fetch(base + '/events')).status, 200); // reads never limited
  srv.close();
});

// ---------------------------------------------------------------- seed
test('R3.11 seed refresh: women-friendly pottery, introvert Hyderabad, multi-day, 3-part series near Indiranagar / Hyderabad', async () => {
  const ctx = fresh(); seedAll(ctx); const s = await server(ctx);
  const q = async (qs) => (await s.api('GET', '/events?' + qs)).body.events;
  const indi = await q('lat=12.9784&lng=77.6408&radius_km=5');
  assert.ok(indi.some((e) => e.category === 'craft' && e.gender_rule === 'women_only'), 'women-only pottery near Indiranagar');
  assert.ok(indi.filter((e) => e.title === 'Indiranagar Sunday Sketch Club').length === 3, 'series has 3 occurrences');
  const series = ctx.all(`SELECT series_id, kind FROM events WHERE title='Indiranagar Sunday Sketch Club'`); assert.equal(new Set(series.map((x) => x.series_id)).size, 1); assert.ok(series.every((x) => x.kind === 'recurring_series'));
  const hy = await q('lat=17.4401&lng=78.3772&radius_km=10');
  assert.ok(hy.filter((e) => e.vibe_tags.includes('introvert-friendly')).length >= 3);
  assert.ok(hy.some((e) => e.vibe_tags.includes('women-friendly') && e.category === 'craft'));
  assert.ok(hy.filter((e) => e.vibe_tags.includes('no-icebreakers')).length >= 2);
  const md = (await q('city=hyd')).find((e) => e.kind === 'multi_day'); assert.ok(md); assert.equal(ctx.all('SELECT * FROM event_sessions WHERE event_id=?', md.id).length, 2);
  s.close();
});
