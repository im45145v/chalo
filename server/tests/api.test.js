import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../lifecycle.js';
import { seedAll } from '../seed.js';
import { fresh, mkUser, mkHost, mkEvent, server, login, H, ledgerBalanced } from './helpers.js';

const phoneOf = (i) => String(9100000000 + i);

test('20 parallel joins never exceed max_seats (HTTP, deposit + no-deposit)', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const free = mkEvent(ctx, host, { min_seats: 2, max_seats: 5 });
  const dep = mkEvent(ctx, host, { min_seats: 2, max_seats: 5, deposit_mode: 'fixed', deposit_amount: 10000 });
  const toks = [];
  for (let i = 0; i < 20; i++) toks.push((await login(s.api, phoneOf(i))).token);
  const res = await Promise.all(toks.map((t) => s.api('POST', `/events/${free.id}/interest`, { state: 'sure' }, t)));
  assert.ok(res.every((r) => r.status === 200));
  assert.equal(L.counts(ctx, free.id).sure, 5);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND state='waitlist'`, free.id).n, 15);
  // deposit event: all 20 get an order and pay in parallel; only 5 get seats, the other 15 are auto-refunded
  const orders = await Promise.all(toks.map((t) => s.api('POST', `/events/${dep.id}/interest`, { state: 'sure' }, t)));
  const pays = await Promise.all(orders.map((o, i) => s.api('POST', `/payments/${o.body.paymentOrder.order_id}/mock-pay`, { outcome: 'success' }, toks[i])));
  assert.ok(pays.every((p) => p.status === 200));
  assert.equal(L.counts(ctx, dep.id).sure, 5);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM payments WHERE event_id=? AND status='captured'`, dep.id).n, 5);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM payments WHERE event_id=? AND status='refunded'`, dep.id).n, 15);
  assert.ok(ledgerBalanced(ctx));
  s.close();
});

test('mock-pay and provider webhook are idempotent over HTTP', async () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, deposit_mode: 'fixed', deposit_amount: 10000 });
  const t = (await login(s.api, phoneOf(1))).token;
  const o = (await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, t)).body.paymentOrder;
  const a = await s.api('POST', `/payments/${o.order_id}/mock-pay`, { outcome: 'success' }, t);
  const b = await s.api('POST', `/payments/${o.order_id}/mock-pay`, { outcome: 'success' }, t);
  assert.equal(a.body.registration.state, 'sure'); assert.equal(b.body.duplicate, true);
  const w = await s.api('POST', '/webhooks/mock', { idempotency_key: 'x1', order_id: o.order_id, outcome: 'success' }, null, { 'x-mock-secret': ctx.mockSecret });
  assert.equal(w.status, 200);
  assert.equal(L.counts(ctx, ev.id).sure, 1);
  assert.equal((await s.api('POST', '/webhooks/mock', { order_id: 'nope', outcome: 'success' }, null, { 'x-mock-secret': ctx.mockSecret })).status, 404);
  s.close();
});

test('privacy: no phone numbers, dob or exact meeting point leak to non-confirmed users', async () => {
  const ctx = fresh(); seedAll(ctx); const s = await server(ctx);
  const outsider = await login(s.api, phoneOf(5), { name: 'Out Sider' });
  const demoPhones = ctx.all('SELECT phone FROM users WHERE demo=1').map((u) => u.phone.slice(3));
  const demoDobs = ctx.all('SELECT DISTINCT dob FROM users WHERE demo=1').map((u) => u.dob);
  const list = await s.api('GET', '/events', null, outsider.token);
  const blobs = [JSON.stringify(list.body)];
  for (const e of list.body.events) {
    const d = await s.api('GET', `/events/${e.id}`, null, outsider.token);
    assert.equal(d.status, 200);
    assert.equal(d.body.event.meeting_point, undefined, 'meeting point hidden: ' + e.title);
    assert.equal(d.body.event.maps_link, undefined);
    assert.equal(d.body.event.emergency_contact, undefined);
    assert.equal(d.body.event.share_token, undefined);
    assert.equal(d.body.event.meeting_point_locked, true);
    blobs.push(JSON.stringify(d.body));
    blobs.push(JSON.stringify((await s.api('GET', `/events/${e.id}`)).body)); // anonymous too
  }
  blobs.push(JSON.stringify((await s.api('GET', '/hosts/clay-and-co', null, outsider.token)).body));
  blobs.push(JSON.stringify((await s.api('GET', '/me', null, outsider.token)).body));
  const all = blobs.join('\n');
  for (const p of demoPhones) assert.ok(!all.includes(p), 'phone leaked ' + p);
  assert.ok(!all.includes('+919'), 'no +91 numbers');
  assert.ok(!/"phone"/.test(all), 'no phone field');
  assert.ok(!/"dob"/.test(all.replace(/"dob":null/g, '')) , 'no dob of others');
  assert.ok(!all.includes('Gate 2') && !all.includes('Studio, 2nd floor above'), 'seed meeting text hidden');
  // Confirmed member + chat: sees meeting point, still no phones
  const u = ctx.get(`SELECT * FROM users WHERE phone=?`, '+919000001014'); // e3 member
  const dev = await s.api('POST', '/dev/login-as', { phone: '9000001014' });
  const ev = ctx.get(`SELECT id FROM events WHERE title LIKE 'Pottery Wheel%'`);
  const mine = await s.api('GET', `/events/${ev.id}`, null, dev.body.token);
  assert.match(mine.body.event.meeting_point, /Clay & Co Studio/);
  const room = mine.body.event.room_id; assert.ok(room);
  const msgs = await s.api('GET', `/rooms/${room}/messages`, null, dev.body.token);
  const rd = await s.api('GET', `/rooms/${room}`, null, dev.body.token);
  const chat = JSON.stringify(msgs.body) + JSON.stringify(rd.body);
  for (const p of demoPhones) assert.ok(!chat.includes(p));
  assert.ok(!/98450 ?12345/.test(chat) && !chat.includes('rahul@okaxis'), 'chat masks phone/UPI');
  assert.ok(msgs.body.messages.some((m) => m.masked));
  assert.ok(!/"phone"/.test(chat));
  // pending/maybe members do NOT get meeting point
  const maybeUser = ctx.get(`SELECT u.phone FROM registrations r JOIN users u ON u.id=r.user_id WHERE r.event_id=? AND r.state='maybe' LIMIT 1`, ev.id);
  const mt = await s.api('POST', '/dev/login-as', { phone: maybeUser.phone.slice(3) });
  const md = await s.api('GET', `/events/${ev.id}`, null, mt.body.token);
  assert.equal(md.body.event.meeting_point, undefined); assert.equal(md.body.event.room_id, null);
  assert.equal((await s.api('GET', `/rooms/${room}/messages`, null, mt.body.token)).status, 403);
  // me never returns full phone
  assert.match(mine.body.event.myRegistration.qr_token, /./);
  const me = await s.api('GET', '/me', null, dev.body.token); assert.ok(!JSON.stringify(me.body).includes('9000001014'));
  s.close();
});

test('unlisted events hidden from list and detail without token; share payload', async () => {
  const ctx = fresh(); seedAll(ctx); const s = await server(ctx);
  const ev = ctx.get(`SELECT * FROM events WHERE visibility='unlisted'`);
  const list = await s.api('GET', '/events'); assert.ok(!list.body.events.some((e) => e.id === ev.id));
  assert.equal((await s.api('GET', `/events/${ev.slug}`)).status, 404);
  assert.equal((await s.api('GET', `/events/${ev.slug}?t=${ev.share_token}`)).status, 200);
  const pub = ctx.get(`SELECT * FROM events WHERE slug LIKE 'nandi%'`);
  const sh = await s.api('GET', `/events/${pub.slug}/share`);
  assert.equal(sh.status, 200); assert.match(sh.body.og.title, /Nandi/); assert.ok(sh.body.og.description.length > 20);
  assert.equal(sh.body.price_paise, 79900);
  s.close();
});

test('chat: announcement-only, polls, pins, mute, remove (refund+promote), blocks, reports', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 2, max_seats: 3, chat_mode: 'announcement_only', deposit_mode: 'fixed', deposit_amount: 10000 });
  const hostTok = (await s.api('POST', '/dev/login-as', { phone: hu.phone.slice(3) })).body.token;
  const mem = [];
  for (let i = 0; i < 4; i++) { const u = mkUser(ctx); mem.push({ u, t: (await s.api('POST', '/dev/login-as', { phone: u.phone.slice(3) })).body.token }); }
  for (const m of mem) { const o = await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, m.t); if (o.body.paymentOrder) await s.api('POST', `/payments/${o.body.paymentOrder.order_id}/mock-pay`, { outcome: 'success' }, m.t); }
  const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM chat_memberships WHERE room_id=?', room.id).n, 4); // host + 3 sure; 4th is waitlisted
  const rid = room.id;
  assert.equal((await s.api('POST', `/rooms/${rid}/messages`, { body: 'hi', client_msg_id: 'a' }, mem[0].t)).status, 403);
  const an = await s.api('POST', `/host/events/${ev.id}/announce`, { body: 'Meet at gate 2. Call 9876543210 if lost' }, hostTok);
  assert.equal(an.body.delivered_via, 'chat'); assert.ok(an.body.message.masked || /hidden/.test(an.body.message.body));
  const pinned = await s.api('GET', `/rooms/${rid}`, null, mem[0].t); assert.equal(pinned.body.pinned.id, an.body.message.id);
  assert.equal((await s.api('POST', `/rooms/${rid}/pin/${an.body.message.id}`, {}, mem[0].t)).status, 403);
  await s.api('PATCH', `/rooms/${rid}`, { mode: 'open' }, hostTok);
  const m1 = await s.api('POST', `/rooms/${rid}/messages`, { body: 'pay me at foo@ybl or +91 98765 43210', client_msg_id: 'c1' }, mem[0].t);
  assert.equal(m1.status, 200); assert.ok(m1.body.masked); assert.ok(!/foo@ybl|98765/.test(m1.body.message.body));
  const dupe = await s.api('POST', `/rooms/${rid}/messages`, { body: 'pay me at foo@ybl', client_msg_id: 'c1' }, mem[0].t); assert.equal(dupe.body.duplicate, true);
  assert.equal((await s.api('POST', `/rooms/${rid}/polls`, { question: 'Time?', options: ['6am', '7am'] }, mem[1].t)).body.error.code, 'POLL_HOST_ONLY');
  await s.api('PATCH', `/rooms/${rid}`, { members_can_poll: true }, hostTok);
  const poll = await s.api('POST', `/rooms/${rid}/polls`, { question: 'Time?', options: ['6am', '7am'] }, mem[1].t);
  const pid = poll.body.message.poll.id, oid = poll.body.message.poll.options[1].id;
  const v = await s.api('POST', `/polls/${pid}/vote`, { option_id: oid }, mem[0].t); assert.equal(v.body.poll.total_votes, 1);
  await s.api('POST', `/polls/${pid}/vote`, { option_id: poll.body.message.poll.options[0].id }, mem[0].t);
  assert.equal((await s.api('POST', `/polls/${pid}/vote`, { option_id: 'bad' }, mem[0].t)).status, 400);
  const polled = await s.api('GET', `/rooms/${rid}/messages`, null, mem[2].t);
  assert.equal(polled.body.messages.find((m) => m.type === 'poll').poll.total_votes, 1);
  assert.equal((await s.api('POST', `/rooms/${rid}/mute`, {}, mem[0].t)).body.muted, true);
  // polling cursor
  const after = await s.api('GET', `/rooms/${rid}/messages?after=${polled.body.last_seq}`, null, mem[2].t); assert.equal(after.body.messages.length, 0);
  // block hides messages
  await s.api('POST', '/blocks', { user_id: mem[0].u.id }, mem[2].t);
  const filtered = await s.api('GET', `/rooms/${rid}/messages`, null, mem[2].t);
  assert.ok(!filtered.body.messages.some((m) => m.user?.id === mem[0].u.id));
  // report -> admin
  const adminU = mkUser(ctx, 'Adm', 'other', { admin: true }); const adminTok = (await s.api('POST', '/dev/login-as', { phone: adminU.phone.slice(3) })).body.token;
  assert.equal((await s.api('POST', '/reports', { target_type: 'message', target_id: m1.body.message.id, reason: 'spam' }, mem[2].t)).status, 200);
  assert.equal((await s.api('GET', '/admin/reports', null, mem[2].t)).status, 403);
  const rep = await s.api('GET', '/admin/reports', null, adminTok); assert.equal(rep.body.reports.length, 1);
  assert.equal((await s.api('POST', `/admin/reports/${rep.body.reports[0].id}/resolve`, { action: 'warn', note: 'first warning' }, adminTok)).status, 200);
  // remove member: refund, seat freed, waitlisted 4th gets a claim
  const out = await s.api('POST', `/rooms/${rid}/members/${mem[1].u.id}/remove`, {}, hostTok);
  assert.equal(out.body.refunded_paise, 10000);
  assert.equal((await s.api('GET', `/rooms/${rid}/messages`, null, mem[1].t)).status, 403);
  assert.ok(ctx.get('SELECT claim_expires_at c FROM registrations WHERE user_id=?', mem[3].u.id).c);
  assert.equal((await s.api('POST', `/rooms/${rid}/members/${hu.id}/remove`, {}, hostTok)).status, 400);
  s.close();
});

test('full journey over HTTP: browse, login, maybe, threshold, pay, chat, host announce, complete, rate, would-meet-again', async () => {
  const ctx = fresh(); const { host, user: hu } = mkHost(ctx); const s = await server(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 3, max_seats: 6, deposit_mode: 'fixed', deposit_amount: 20000 });
  const hostTok = (await s.api('POST', '/dev/login-as', { phone: hu.phone.slice(3) })).body.token;
  assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' })).status, 401);
  const toks = []; for (let i = 0; i < 3; i++) toks.push((await login(s.api, phoneOf(50 + i), { gender: i ? 'male' : 'female' })).token);
  for (const t of toks) assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, t)).body.registration.state, 'maybe');
  const p = (await s.api('GET', `/events/${ev.id}`, null, toks[0])).body.event;
  assert.equal(p.progress.maybe, 3); assert.equal(p.progress.confirm_window_open, true); assert.ok(p.myRegistration.payment_due_at);
  for (const t of toks) {
    const c = await s.api('POST', `/events/${ev.id}/confirm`, {}, t);
    assert.equal(c.body.paymentOrder.amount_paise, 20000);
    const f = await s.api('POST', `/payments/${c.body.paymentOrder.order_id}/mock-pay`, { outcome: 'success' }, t);
    assert.equal(f.body.registration.state, 'sure');
  }
  const plans = await s.api('GET', '/me/plans?tab=confirmed', null, toks[0]); assert.equal(plans.body.plans.length, 1);
  const detail = (await s.api('GET', `/events/${ev.id}`, null, toks[0])).body.event;
  assert.equal(detail.status, 'confirmed'); assert.ok(detail.room_id); assert.match(detail.meeting_point, /SECRET GATE/);
  const rooms = await s.api('GET', '/rooms', null, toks[0]); assert.equal(rooms.body.rooms.length, 1);
  const roster = await s.api('GET', `/host/events/${ev.id}/roster`, null, hostTok); assert.equal(roster.body.sure.length, 3);
  assert.ok(!JSON.stringify(roster.body).includes('+91')); assert.equal((await s.api('GET', `/host/events/${ev.id}/roster`, null, toks[0])).status, 403);
  // check in 2 of 3 via QR (opens 2h before start)
  ctx.advance(99);
  for (const t of toks.slice(0, 2)) { const q = (await s.api('GET', `/events/${ev.id}`, null, t)).body.event.myRegistration.qr_token; const ci = await s.api('POST', `/host/events/${ev.id}/checkin`, { qr_token: q }, hostTok); assert.equal(ci.body.refunded_paise, 20000); }
  assert.equal((await s.api('POST', `/events/${ev.id}/rate`, { rating: 5 }, toks[0])).status, 409);
  await s.api('POST', '/dev/clock', { advance_hours: 101 });
  assert.equal((await s.api('POST', `/dev/event/${ev.id}/complete`, {})).body.status, 'completed');
  assert.equal((await s.api('POST', `/events/${ev.id}/rate`, { rating: 5, text: 'great' }, toks[0])).status, 200);
  assert.equal((await s.api('POST', `/events/${ev.id}/rate`, { rating: 4 }, toks[2])).status, 403, 'no-show cannot rate');
  assert.equal((await s.api('POST', `/events/${ev.id}/rate`, { rating: 9 }, toks[0])).status, 400);
  const me0 = (await s.api('GET', '/me', null, toks[0])).body.id, me1 = (await s.api('GET', '/me', null, toks[1])).body.id;
  let w = await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [me1] }, toks[0]); assert.equal(w.body.matches.length, 0);
  w = await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [me0] }, toks[1]); assert.equal(w.body.matches.length, 1);
  assert.equal((await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [me0] }, toks[2])).status, 403);
  const m = await s.api('GET', '/host/metrics', null, hostTok);
  assert.equal(m.body.show_up_rate, 0.667); assert.equal(m.body.attended_total, 2); assert.equal(m.body.fill_rate, 0.5); assert.equal(m.body.confirmed_total, 3); assert.equal(m.body.capacity_total, 6);
  assert.equal(m.body.repeat_attendee_rate, 0);
  assert.ok(ledgerBalanced(ctx));
  s.close();
});

test('host create/publish/clone with validation, warnings, deadline defaults and lock rules', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const t = (await login(s.api, phoneOf(70))).token;
  assert.equal((await s.api('POST', '/host/events', {}, t)).status, 403);
  assert.equal((await s.api('POST', '/host/profile', { handle: 'Bad Handle', display_name: 'X' }, t)).status, 400);
  assert.equal((await s.api('POST', '/host/profile', { handle: 'tester', display_name: 'Tester Hosts' }, t)).status, 200);
  const starts = new Date(ctx.nowMs() + 120 * H).toISOString(), ends = new Date(ctx.nowMs() + 123 * H).toISOString();
  const bad = await s.api('POST', '/host/events', { title: 'x', category: 'nope', starts_at: starts, ends_at: ends, min_seats: 4, max_seats: 8 }, t); assert.equal(bad.status, 400);
  const body = { title: 'My Pottery', category: 'craft', area: 'Indiranagar', meeting_point: 'Exact door', starts_at: starts, ends_at: ends, min_seats: 3, max_seats: 6, price_paise: 90000,
    deposit: { mode: 'percent', amount: 20, cap: 15000 }, join_mode: 'approval', gender_rule: 'women_only', max_pct_men: 30, first_timer_buddy: true, icebreakers: ['Hi?'], lat: 12.97, lng: 77.64 };
  const c = await s.api('POST', '/host/events', body, t); assert.equal(c.status, 200);
  assert.equal(c.body.warnings[0].code, 'MIN_SEATS_LOW');
  const id = c.body.event.id; assert.equal(c.body.event.status, 'draft'); assert.equal(c.body.event.deposit.due_paise, 15000);
  assert.equal((await s.api('GET', `/events/${id}`)).status, 404);
  assert.equal((await s.api('POST', `/host/events/${id}/publish`, {}, t)).body.event.status, 'published');
  const e = ctx.get('SELECT * FROM events WHERE id=?', id);
  assert.equal(Date.parse(e.starts_at) - Date.parse(e.decision_deadline), 48 * H, 'default deadline = starts-48h');
  assert.equal((await s.api('PATCH', `/host/events/${id}`, { price_paise: 1 }, t)).status, 409);
  assert.equal((await s.api('PATCH', `/host/events/${id}`, { description: 'updated' }, t)).status, 200);
  const other = (await login(s.api, phoneOf(71))).token;
  assert.equal((await s.api('PATCH', `/host/events/${id}`, { description: 'hack' }, other)).status, 403);
  const cl = await s.api('POST', `/host/events/${id}/clone`, {}, t); assert.equal(cl.body.event.status, 'draft'); assert.notEqual(cl.body.event.slug, e.slug);
  const post = await s.api('POST', `/host/events/${id}/postpone`, { starts_at: new Date(ctx.nowMs() + 150 * H).toISOString() }, t); assert.equal(post.status, 200);
  // follow
  assert.equal((await s.api('POST', '/hosts/tester/follow', {}, other)).body.followers, 1);
  assert.equal((await s.api('DELETE', '/hosts/tester/follow', null, other)).body.followers, 0);
  s.close();
});

test('radius search: haversine filter, distance_km, sorting, city filter, validation', async () => {
  const ctx = fresh(); seedAll(ctx); const s = await server(ctx);
  const GACHI = { lat: 17.4401, lng: 78.3489 }, INDI = { lat: 12.9784, lng: 77.6408 };
  const q = (o) => '/events?' + new URLSearchParams(o).toString();
  const r5 = await s.api('GET', q({ ...GACHI, radius_km: 5 })); assert.equal(r5.status, 200);
  assert.ok(r5.body.events.length > 0 && r5.body.events.every((e) => e.city_id === 'hyd' && e.distance_km <= 5));
  const r50 = await s.api('GET', q({ ...GACHI, radius_km: 50, sort: 'distance' }));
  const d = r50.body.events.map((e) => e.distance_km); assert.deepEqual(d, [...d].sort((a, b) => a - b));
  assert.ok(r50.body.events.length > r5.body.events.length || r50.body.events.length === r5.body.events.length);
  assert.ok(r50.body.events.every((e) => e.distance_km <= 50));
  // small radius excludes far Hyderabad trek (Ananthagiri ~ 80km away), 100km includes
  const tight = await s.api('GET', q({ ...GACHI, radius_km: 25 })); assert.ok(!tight.body.events.some((e) => /Ananthagiri/.test(e.title)));
  const wide = await s.api('GET', q({ ...GACHI, radius_km: 150 })); assert.ok(wide.body.events.some((e) => /Ananthagiri/.test(e.title)));
  assert.ok(!wide.body.events.some((e) => e.city_id === 'blr'), 'Bangalore is >500km away from Hyderabad... but 150km excludes it');
  const blr2 = await s.api('GET', q({ ...INDI, radius_km: 2 })); assert.ok(blr2.body.events.every((e) => e.distance_km <= 2));
  // distance without radius ("anywhere in city") + city filter
  const any = await s.api('GET', q({ ...INDI, city: 'Bangalore', sort: 'distance' }));
  assert.ok(any.body.events.every((e) => e.city_id === 'blr' && typeof e.distance_km === 'number'));
  assert.equal((await s.api('GET', q({ city: 'hyd' }))).body.events.every((e) => e.city_id === 'hyd' && e.distance_km === undefined), true);
  assert.equal((await s.api('GET', '/events?radius_km=5')).status, 400);
  assert.equal((await s.api('GET', q({ ...INDI, radius_km: -1 }))).status, 400);
  assert.equal((await s.api('GET', '/events?sort=distance')).status, 400);
  assert.equal((await s.api('GET', '/events?city=nowhere')).status, 400);
  assert.ok((await s.api('GET', '/cities')).body.cities.length === 2);
  // when / filters
  assert.equal((await s.api('GET', '/events?when=bogus')).status, 400);
  assert.ok((await s.api('GET', '/events?category=trek&maxPrice=1000')).body.events.every((e) => e.category === 'trek' && e.price_paise <= 100000));
  s.close();
});

test('user home location is rounded to ~1km and never exposed to others', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const a = await login(s.api, phoneOf(80)); const b = await login(s.api, phoneOf(81));
  const r = await s.api('PATCH', '/me', { home_lat: 12.978412, home_lng: 77.640877, notify_radius_km: 10 }, a.token);
  assert.equal(r.status, 200);
  const row = ctx.get('SELECT home_lat, home_lng FROM users WHERE id=?', a.user.id);
  assert.equal(row.home_lat, 12.98); assert.equal(row.home_lng, 77.64);
  assert.equal(r.body.home_set, true); assert.ok(!JSON.stringify(r.body).includes('12.98'));
  assert.equal((await s.api('PATCH', '/me', { notify_radius_km: 0 }, a.token)).status, 400);
  const { host } = mkHost(ctx); const ev = mkEvent(ctx, host, { min_seats: 1 });
  await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, a.token);
  assert.ok(!JSON.stringify((await s.api('GET', `/events/${ev.id}`, null, b.token)).body).includes('12.98'));
  s.close();
});

test('auth: OTP rate limit, wrong OTP lockout, under-18, phone validation', async () => {
  const ctx = fresh(); ctx.otp.reset(); const s = await server(ctx);
  assert.equal((await s.api('POST', '/auth/otp', { phone: '123' })).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await s.api('POST', '/auth/otp', { phone: '9222222222' })).status, 200);
  assert.equal((await s.api('POST', '/auth/otp', { phone: '9222222222' })).status, 429);
  for (let i = 0; i < 5; i++) assert.equal((await s.api('POST', '/auth/verify', { phone: '9333333333', otp: '000000' })).status, 401);
  assert.equal((await s.api('POST', '/auth/verify', { phone: '9333333333', otp: '123456', name: 'A' })).status, 429);
  const needs = await s.api('POST', '/auth/verify', { phone: '9444444444', otp: '123456' }); assert.equal(needs.body.needs_profile, true);
  assert.equal((await s.api('POST', '/auth/verify', { phone: '9444444444', otp: '123456', name: 'Kid', dob: '2015-01-01' })).status, 403);
  assert.equal((await s.api('POST', '/auth/verify', { phone: '9444444444', otp: '123456', name: 'Kid' })).status, 400);
  const ok = await s.api('POST', '/auth/verify', { phone: '9444444444', otp: '123456', name: 'Adult Person', dob: '1990-01-01', gender: 'female' });
  assert.equal(ok.status, 200); assert.ok(ok.body.token);
  assert.equal((await s.api('POST', '/events/x/interest', {}, 'badtoken')).status, 401);
  assert.equal((await fetch(s.base + '/auth/otp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{bad' })).status, 400);
  s.close();
});

test('dev tools: add-confirms, run-deadline, clock, reset; disabled when DEV_TOOLS off', async () => {
  const ctx = fresh(); seedAll(ctx); const s = await server(ctx);
  const e = ctx.get(`SELECT * FROM events WHERE title LIKE 'Nandi%'`);
  const r = await s.api('POST', `/dev/event/${e.id}/add-confirms`, { n: 4 }); assert.equal(r.body.added, 4); assert.equal(r.body.status, 'confirmed');
  assert.ok(ctx.get('SELECT 1 x FROM chat_rooms WHERE event_id=?', e.id));
  const g = ctx.get(`SELECT * FROM events WHERE title LIKE 'Gokarna%'`);
  const rd = await s.api('POST', `/dev/event/${g.id}/run-deadline`, {}); assert.ok(['extended', 'cancelled', 'locked'].includes(rd.body.sweep.deadlines.find((d) => d.id === g.id).result));
  const w = ctx.get(`SELECT * FROM events WHERE title LIKE 'Women''s Sunday Run%'`);
  await s.api('POST', `/dev/event/${w.id}/add-confirms`, { n: 5 });
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM registrations r JOIN users u ON u.id=r.user_id WHERE r.event_id=? AND r.state='sure' AND u.gender<>'female'`, w.id).n, 0);
  const before = (await s.api('GET', '/dev/clock')).body.now; await s.api('POST', '/dev/clock', { advance_hours: 5 });
  assert.ok((await s.api('GET', '/dev/clock')).body.now > before);
  assert.equal((await s.api('POST', '/dev/clock', { advance_hours: -1 })).status, 400);
  assert.equal((await s.api('POST', '/dev/reset')).status, 200);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM events').n, 48); assert.equal(ctx.get('SELECT offset_ms o FROM sim_clock').o, 0);
  ctx.devTools = false; assert.equal((await s.api('POST', '/dev/clock', { advance_hours: 1 })).status, 404);
  s.close();
});

test('seed data shape: cities, hosts, users, varied states', () => {
  const ctx = fresh(); seedAll(ctx);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM cities').n, 2);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE city_id='hyd' AND status<>'completed'`).n >= 8);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE city_id='blr'`).n >= 14);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM hosts').n, 9);
  assert.ok(ctx.get('SELECT COUNT(*) n FROM users WHERE demo=1').n >= 55);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE status='full'`).n === 1);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE gender_rule='women_only'`).n >= 2);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE join_mode='approval'`).n >= 1);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE deposit_mode<>'none'`).n >= 3);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM reviews`).n >= 5);
  assert.ok(ctx.get(`SELECT COUNT(*) n FROM events WHERE demo=0`).n === 0);
  assert.ok(ledgerBalanced(ctx));
  assert.ok(ctx.all('SELECT lat,lng FROM events').every((e) => e.lat != null));
});
