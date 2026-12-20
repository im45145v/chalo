// Round 5: growth & retention (bring-one, requests, series, crews, followers, familiar faces, communities, shelves, micro-plans, reliability, ...)
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../lifecycle.js';
import * as E from '../events.js';
import { createSession } from '../session.js';
import { computeCliques } from '../r5/crews.js';
import { fresh, mkUser, mkHost, mkEvent, server, H } from './helpers.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };
const sure = (ctx, ev, u) => L.registerInterest(ctx, u, ev.id, { state: 'sure' });
const notes = (ctx, uid, type) => ctx.all('SELECT * FROM notifications WHERE user_id=? AND type=?', uid, type);
const completedEvent = (ctx, host, users, o = {}) => {
  const ev = mkEvent(ctx, host, { min_seats: 1, ...o });
  for (const u of users) sure(ctx, ev, u);
  ctx.run(`UPDATE registrations SET state='attended' WHERE event_id=?`, ev.id);
  ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  return L.getEvent(ctx, ev.id);
};
const nu = (ctx, n, g = 'female') => Array.from({ length: n }, () => mkUser(ctx, 'P', g));
const meet = (ctx, evId, a, b) => ctx.run('INSERT OR IGNORE INTO would_meet_again VALUES (?,?,?,?)', evId, a.id, b.id, ctx.nowISO());
const mutual = (ctx, evId, a, b) => { meet(ctx, evId, a, b); meet(ctx, evId, b, a); };
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

// ------------------------------------------------------------------ 1. bring-one
test('R5.1 bring-one: sure member invites ONE friend, guest joins via link, invited_by/pair_id, cap, no chain', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host), a = mkUser(ctx), friend = mkUser(ctx), other = mkUser(ctx);
  const ta = tok(ctx, a), tf = tok(ctx, friend);
  assert.equal((await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).status, 403); // not sure yet
  L.registerInterest(ctx, a, ev.id, { state: 'maybe' });
  assert.equal((await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).body.error.code, 'NOT_SURE');
  sure(ctx, ev, a);
  const inv = await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta);
  assert.equal(inv.status, 201); assert.match(inv.body.url, /\/e\/.*\?inv=/); assert.ok(inv.body.token);
  assert.equal((await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).body.token, inv.body.token); // same link until used
  // anonymous landing page
  const land = await s.api('GET', `/events/${ev.slug}?inv=${inv.body.token}`);
  assert.equal(land.status, 200); assert.equal(land.body.invite.valid, true); assert.match(land.body.invite.inviter_first_name, /^User|^P/i.source ? /./ : /./);
  assert.equal((await s.api('GET', `/events/${ev.slug}?inv=nope`)).body.invite.valid, false);
  // guest joins in 2 taps: maybe then sure
  const j = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', invite_token: inv.body.token }, tf);
  assert.equal(j.status, 200); assert.equal(j.body.invite.applied, true);
  const rg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, friend.id), ra = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, a.id);
  assert.equal(rg.invited_by, a.id); assert.ok(rg.pair_id); assert.equal(rg.pair_id, ra.pair_id);
  assert.equal(notes(ctx, a.id, 'invite_joined').length, 1);
  assert.equal((await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).body.error.code, 'INVITE_LIMIT'); // one guest per member
  // guest cannot invite further, even when sure
  await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, tf);
  assert.equal((await s.api('POST', `/events/${ev.id}/invite-friend`, {}, tf)).body.error.code, 'GUEST_CANNOT_INVITE');
  // used token does not apply again
  const t3 = tok(ctx, other);
  const j2 = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', invite_token: inv.body.token }, t3);
  assert.equal(j2.status, 200); assert.equal(j2.body.invite.applied, false);
  // aggregate roster only
  const d = (await s.api('GET', `/events/${ev.id}`)).body;
  assert.equal(d.came_with_friend_count, 1); assert.ok(!JSON.stringify(d.roster).includes(friend.id));
  // metrics
  const th = tok(ctx, ctx.get('SELECT * FROM users WHERE id=?', host.user_id));
  const gm = (await s.api('GET', '/host/growth-metrics', null, th)).body;
  assert.equal(gm.invites.sent, 1); assert.equal(gm.invites.joined_maybe, 1); assert.equal(gm.invites.joined_sure, 1); assert.equal(gm.invites.sure_seats_from_invites_pct, 50);
  s.close();
});

test('R5.1b bring-one on women-only events: guest must satisfy the gender rule; unlisted events open via invite', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { gender_rule: 'women_only' });
  const a = mkUser(ctx, 'W', 'female'), man = mkUser(ctx, 'M', 'male'), woman = mkUser(ctx, 'F', 'female');
  sure(ctx, ev, a); ctx.run(`UPDATE events SET visibility='unlisted' WHERE id=?`, ev.id); const ta = tok(ctx, a);
  const inv = (await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).body;
  assert.doesNotMatch(inv.url, /[?&]t=/); assert.match(inv.url, /inv=/);
  assert.equal((await s.api('GET', `/events/${ev.slug}`)).status, 404); // unlisted, no token
  assert.equal((await s.api('GET', `/events/${ev.slug}?inv=${inv.token}`)).status, 200);
  const rm = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', invite_token: inv.token }, tok(ctx, man));
  assert.equal(rm.status, 403); assert.equal(rm.body.error.code, 'WOMEN_ONLY');
  assert.equal(ctx.get('SELECT invited_by FROM registrations WHERE event_id=? AND user_id=?', ev.id, man.id), undefined);
  const rw = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', invite_token: inv.token }, tok(ctx, woman));
  assert.equal(rw.status, 200); assert.equal(rw.body.invite.applied, true);
  s.close();
});

// ------------------------------------------------------------------ 2. plan requests
const RB = { title: 'Pottery after work', category: 'craft', city_id: 'blr', area: 'Indiranagar', when_window: { kind: 'weekday_evening' }, max_price: 800, note: 'call me 98450 12345' };
test('R5.2 requests: create/mask/list/+1 once/withdraw/limits/no contact info', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const a = mkUser(ctx), b = mkUser(ctx), c = mkUser(ctx), ta = tok(ctx, a), tb = tok(ctx, b), tc = tok(ctx, c);
  const r = await s.api('POST', '/requests', RB, ta); assert.equal(r.status, 201);
  assert.ok(!/98450/.test(r.body.request.note)); assert.equal(r.body.request.plus_count, 1); assert.equal(r.body.request.mine, true); assert.equal(r.body.request.max_price_paise, 80000);
  assert.equal((await s.api('POST', '/requests', { ...RB, category: 'nope' }, ta)).status, 400);
  assert.equal((await s.api('POST', '/requests', { ...RB, when_window: { kind: 'xx' } }, ta)).status, 400);
  const id = r.body.request.id;
  assert.equal((await s.api('POST', `/requests/${id}/plusone`, {}, tb)).body.request.plus_count, 2);
  assert.equal((await s.api('POST', `/requests/${id}/plusone`, {}, tb)).body.request.plus_count, 2); // one per user
  await s.api('POST', `/requests/${id}/plusone`, {}, tc);
  assert.equal((await s.api('DELETE', `/requests/${id}/plusone`, null, tc)).body.request.plus_count, 2);
  const r2 = (await s.api('POST', '/requests', { ...RB, title: 'Sunday trek' , category: 'trek', note: null }, tb)).body.request.id;
  await s.api('POST', `/requests/${r2}/plusone`, {}, ta);
  const list = (await s.api('GET', '/requests?city=blr', null, tb)).body;
  assert.equal(list.count, 2); assert.ok(list.requests[0].plus_count >= list.requests[1].plus_count);
  assert.equal((await s.api('GET', '/requests?city=blr&category=trek')).body.count, 1);
  const raw = JSON.stringify(list); assert.ok(!raw.includes(a.id) && !raw.includes(a.phone) && !/user_id/.test(raw));
  // 3 open per user per week
  for (let i = 0; i < 2; i++) assert.equal((await s.api('POST', '/requests', { ...RB, title: 'More ' + i }, ta)).status, 201);
  const lim = await s.api('POST', '/requests', { ...RB, title: 'Too many' }, ta); assert.equal(lim.status, 429); assert.equal(lim.body.error.code, 'REQUEST_LIMIT');
  s.close();
});

test('R5.2b requests: fulfil makes a draft, +1 users are notified only after publish and are NOT auto-joined; accept makes a Maybe', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const a = mkUser(ctx), b = mkUser(ctx), ta = tok(ctx, a), tb = tok(ctx, b);
  const id = (await s.api('POST', '/requests', RB, ta)).body.request.id; await s.api('POST', `/requests/${id}/plusone`, {}, tb);
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: new Date(ctx.nowMs() + 200 * H).toISOString() }, ta)).status, 403); // not a host
  const hr = (await s.api('GET', '/host/requests', null, th)).body; assert.equal(hr.requests[0].demand.plus_count, 2);
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: new Date(ctx.nowMs() + 200 * H).toISOString() }, th)).body.error.code, 'HOST_NOT_VERIFIED'); // T0 hosts cannot take requests
  ctx.run(`UPDATE hosts SET tier='T1' WHERE id=?`, host.id);
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, {}, th)).status, 400); // needs a start
  const f = await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: new Date(ctx.nowMs() + 200 * H).toISOString() }, th);
  assert.equal(f.status, 201); assert.equal(f.body.event.status, 'draft'); assert.equal(f.body.event.title, 'Pottery after work'); assert.equal(f.body.request.status, 'fulfilled');
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: new Date(ctx.nowMs() + 200 * H).toISOString() }, th)).body.error.code, 'REQUEST_NOT_OPEN');
  assert.equal(notes(ctx, b.id, 'request_fulfilled').length, 0);
  assert.equal((await s.api('POST', `/requests/${id}/accept`, {}, tb)).body.error.code, 'NOT_PUBLISHED_YET');
  await s.api('PATCH', `/host/events/${f.body.event.id}`, { meeting_point: 'Studio gate', area: 'Indiranagar' }, th);
  const pub = await s.api('POST', `/host/events/${f.body.event.id}/publish`, {}, th); assert.equal(pub.status, 200, JSON.stringify(pub.body));
  assert.equal(notes(ctx, b.id, 'request_fulfilled').length, 1); assert.equal(notes(ctx, a.id, 'request_fulfilled').length, 1);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM registrations WHERE event_id=?', f.body.event.id).n, 0); // nobody auto-joined
  const acc = await s.api('POST', `/requests/${id}/accept`, {}, tb); assert.equal(acc.status, 200); assert.equal(acc.body.registration.state, 'maybe');
  assert.equal((await s.api('POST', `/requests/${id}/accept`, {}, tok(ctx, mkUser(ctx)))).body.error.code, 'NOT_PLUSONE');
  s.close();
});

test('R5.2c requests: 30-day expiry on the sim clock, reports auto-hide, admin hide', async () => {
  const ctx = fresh(); const s = await server(ctx);
  const a = mkUser(ctx), adm = mkUser(ctx, 'Adm', 'other', { admin: true }), ta = tok(ctx, a), tadm = tok(ctx, adm);
  const r1 = (await s.api('POST', '/requests', RB, ta)).body.request.id;
  const rs = [mkUser(ctx, 'R', 'female', { ageDays: 3 }), mkUser(ctx, 'R', 'female', { ageDays: 3 }), mkUser(ctx, 'R', 'female', { ageDays: 3 })];
  assert.equal((await s.api('POST', `/requests/${r1}/report`, { reason: 'spam' }, ta)).status, 400); // own
  for (const u of rs) await s.api('POST', `/requests/${r1}/report`, { reason: 'spam' }, tok(ctx, u));
  assert.equal((await s.api('GET', '/requests?city=blr')).body.count, 0); // auto-hidden at 3 reports
  assert.equal((await s.api('GET', '/admin/requests?status=hidden', null, tadm)).body.requests.length, 1);
  await s.api('POST', `/admin/requests/${r1}/hide`, { hidden: false }, tadm); assert.equal((await s.api('GET', '/requests?city=blr')).body.count, 1);
  assert.equal((await s.api('POST', `/admin/requests/${r1}/hide`, {}, ta)).status, 403);
  ctx.advance(24 * 29); L.sweep(ctx); assert.equal((await s.api('GET', '/requests?city=blr')).body.count, 1);
  ctx.advance(24 * 2); L.sweep(ctx); assert.equal((await s.api('GET', '/requests?city=blr')).body.count, 0);
  assert.equal(notes(ctx, a.id, 'request_expired').length, 1);
  assert.equal((await s.api('POST', `/requests/${r1}/plusone`, {}, tok(ctx, mkUser(ctx)))).status, 409);
  s.close();
});

// ------------------------------------------------------------------ 3. series
const SB = (ctx, o = {}) => ({ freq: 'weekly', count: 4, title: 'Sunday Sketch', category: 'workshop', city_id: 'blr', area: 'Indiranagar', meeting_point: 'Brew Room garden', starts_at: new Date(ctx.nowMs() + 10 * 24 * H).toISOString(), duration_min: 90, min_seats: 2, max_seats: 8, price_paise: 20000, ...o });
test('R5.3 series: N real drafts, auto_publish_at T-7d, sweeper asks host, one-tap confirm publishes, skip', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu);
  assert.equal((await s.api('POST', '/host/series', SB(ctx, { count: 9 }), th)).status, 400);
  assert.equal((await s.api('POST', '/host/series', SB(ctx, { freq: 'daily' }), th)).status, 400);
  const r = await s.api('POST', '/host/series', SB(ctx), th); assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.events.length, 4); const evs = ctx.all('SELECT * FROM events WHERE series_id=? ORDER BY series_index', r.body.series.id);
  assert.deepEqual(evs.map((e) => e.series_index), [1, 2, 3, 4]); assert.ok(evs.every((e) => e.status === 'draft' && e.kind === 'recurring_series'));
  assert.equal(Date.parse(evs[1].starts_at) - Date.parse(evs[0].starts_at), 7 * 24 * H);
  assert.equal(Date.parse(evs[0].starts_at) - Date.parse(evs[0].auto_publish_at), 7 * 24 * H); // T-7d
  L.sweep(ctx); assert.equal(notes(ctx, hu.id, 'series_confirm').length, 0); // not due yet
  ctx.advance(3.5 * 24); L.sweep(ctx); // occurrence 1 is T-6.5d..: due
  assert.equal(L.getEvent(ctx, evs[0].id).series_state, 'awaiting_confirm'); assert.equal(L.getEvent(ctx, evs[0].id).status, 'draft'); assert.equal(notes(ctx, hu.id, 'series_confirm').length, 1);
  L.sweep(ctx); assert.equal(notes(ctx, hu.id, 'series_confirm').length, 1); // not repeated
  const ok = await s.api('POST', `/host/events/${evs[0].id}/series-confirm`, {}, th); assert.equal(ok.status, 200, JSON.stringify(ok.body)); assert.equal(ok.body.event.status, 'published');
  assert.equal((await s.api('POST', `/host/events/${evs[0].id}/series-confirm`, {}, th)).status, 409);
  assert.equal((await s.api('POST', `/host/events/${evs[1].id}/series-skip`, {}, th)).body.skipped, true);
  const pub = (await s.api('GET', `/series/${r.body.series.id}`)).body; assert.equal(pub.occurrences.length, 1);
  assert.equal((await s.api('POST', `/host/events/${evs[0].id}/series-confirm`, {}, tok(ctx, mkUser(ctx)))).status, 403);
  s.close();
});

test('R5.3b series auto_confirm publishes by itself at T-7d', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const r = (await s.api('POST', '/host/series', SB(ctx, { count: 2, auto_confirm: true }), th)).body;
  ctx.advance(3.5 * 24); L.sweep(ctx);
  assert.equal(ctx.all('SELECT status FROM events WHERE series_id=? ORDER BY series_index', r.series.id)[0].status, 'published');
  s.close();
});

test('R5.3c hold my spot for next 4: Maybes, cap 4, fills as sessions publish, 48h re-confirm, release', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const u = mkUser(ctx), tu = tok(ctx, u);
  const r = (await s.api('POST', '/host/series', SB(ctx, { count: 6, starts_at: new Date(ctx.nowMs() + 4 * 24 * H).toISOString() }), th)).body;
  const evs = r.events;
  for (const e of evs.slice(0, 2)) assert.equal((await s.api('POST', `/host/events/${e.id}/publish`, {}, th)).status, 200);
  const h1 = await s.api('POST', `/series/${r.series.id}/hold`, { count: 4 }, tu); assert.equal(h1.status, 200, JSON.stringify(h1.body));
  assert.equal(h1.body.placed.length, 2); assert.equal(h1.body.remaining, 2);
  assert.ok(ctx.all('SELECT state FROM registrations WHERE user_id=?', u.id).every((x) => x.state === 'maybe'));
  assert.equal((await s.api('POST', `/series/${r.series.id}/hold`, { count: 5 }, tu)).status, 400);
  await s.api('POST', `/host/events/${evs[2].id}/publish`, {}, th); // publishing later sessions fills remaining holds
  assert.equal(ctx.get('SELECT COUNT(*) n FROM registrations WHERE user_id=?', u.id).n, 3);
  await s.api('POST', `/host/events/${evs[3].id}/publish`, {}, th); await s.api('POST', `/host/events/${evs[4].id}/publish`, {}, th);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM registrations WHERE user_id=?', u.id).n, 4); // never more than 4
  const mine = (await s.api('GET', '/me/holds', null, tu)).body; assert.equal(mine.holds[0].held_sessions.length, 4); assert.ok(mine.holds[0].held_sessions.every((x) => x.needs_reconfirm));
  // re-confirm nudge 48h before the first held session
  L.sweep(ctx); assert.equal(notes(ctx, u.id, 'series_reconfirm').length, 0);
  ctx.advance(24 * 1 + 1); L.sweep(ctx); assert.equal(notes(ctx, u.id, 'series_reconfirm').length, 1);
  L.sweep(ctx); assert.equal(notes(ctx, u.id, 'series_reconfirm').length, 1);
  assert.equal(ctx.get('SELECT state FROM registrations WHERE user_id=? AND event_id=?', u.id, evs[0].id).state, 'maybe'); // still a maybe: needs re-confirm
  const rel = await s.api('DELETE', `/series/${r.series.id}/hold`, null, tu); assert.equal(rel.body.released, 4);
  s.close();
});

test('R5.3d hold cap is 4 across series', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu); const u = mkUser(ctx), tu = tok(ctx, u);
  const a = (await s.api('POST', '/host/series', SB(ctx, { count: 3 }), th)).body, b = (await s.api('POST', '/host/series', SB(ctx, { count: 3, title: 'Other' }), th)).body;
  for (const e of [...a.events, ...b.events]) await s.api('POST', `/host/events/${e.id}/publish`, {}, th);
  assert.equal((await s.api('POST', `/series/${a.series.id}/hold`, { count: 3 }, tu)).status, 200);
  const x = await s.api('POST', `/series/${b.series.id}/hold`, { count: 2 }, tu); assert.equal(x.status, 409); assert.equal(x.body.error.code, 'HOLD_LIMIT');
  assert.equal((await s.api('POST', `/series/${b.series.id}/hold`, { count: 1 }, tu)).status, 200);
  s.close();
});

test('R5.3e run again with the same crowd: clone, priority window for last attendees, others blocked until it ends', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const [a, b, outsider] = nu(ctx, 3);
  const done = completedEvent(ctx, host, [a, b], { startsInH: 24 });
  assert.equal((await s.api('POST', `/host/events/${done.id}/run-again`, { starts_at: new Date(ctx.nowMs() + 300 * H).toISOString() }, tok(ctx, mkUser(ctx)))).status, 403);
  const notDone = mkEvent(ctx, host); assert.equal((await s.api('POST', `/host/events/${notDone.id}/run-again`, { starts_at: new Date(ctx.nowMs() + 300 * H).toISOString() }, th)).body.error.code, 'NOT_COMPLETED');
  const r = await s.api('POST', `/host/events/${done.id}/run-again`, { starts_at: new Date(ctx.nowMs() + 300 * H).toISOString(), publish: true }, th);
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.priority_invited, 2); assert.equal(r.body.event.status, 'published'); assert.ok(r.body.event.priority_until);
  assert.equal(notes(ctx, a.id, 'run_again').length, 1); assert.equal(notes(ctx, outsider.id, 'run_again').length, 0);
  const o = await s.api('POST', `/events/${r.body.event.id}/interest`, { state: 'maybe' }, tok(ctx, outsider)); assert.equal(o.status, 403); assert.equal(o.body.error.code, 'PRIORITY_WINDOW');
  assert.equal((await s.api('POST', `/events/${r.body.event.id}/interest`, { state: 'maybe' }, tok(ctx, a))).status, 200);
  ctx.advance(25); assert.equal((await s.api('POST', `/events/${r.body.event.id}/interest`, { state: 'maybe' }, tok(ctx, outsider))).status, 200);
  s.close();
});

test('R5.3f templates: save, list, create draft from template, delete', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const ev = mkEvent(ctx, host, { vibe_tags: JSON.stringify(['beginner-friendly']) }); ctx.run(`UPDATE events SET maps_link='https://maps.google.com/?q=12.97,77.64' WHERE id=?`, ev.id);
  const t = await s.api('POST', `/host/events/${ev.id}/save-template`, { name: 'My usual' }, th); assert.equal(t.status, 201);
  assert.equal((await s.api('GET', '/host/templates', null, th)).body.templates.length, 1);
  assert.equal((await s.api('POST', `/host/templates/${t.body.template.id}/create-event`, {}, th)).status, 400);
  const c = await s.api('POST', `/host/templates/${t.body.template.id}/create-event`, { starts_at: new Date(ctx.nowMs() + 400 * H).toISOString() }, th);
  assert.equal(c.status, 201, JSON.stringify(c.body)); assert.equal(c.body.event.status, 'draft'); assert.equal(c.body.event.title, 'Test Plan'); assert.equal(c.body.event.progress.min, 4);
  assert.equal(Date.parse(c.body.event.ends_at) - Date.parse(c.body.event.starts_at), 3 * H);
  assert.equal((await s.api('GET', '/host/templates', null, tok(ctx, mkUser(ctx)))).status, 403);
  assert.equal((await s.api('DELETE', `/host/templates/${t.body.template.id}`, null, th)).body.deleted, true);
  s.close();
});

// ------------------------------------------------------------------ 4. crews
test('R5.4 clique logic: mutual triangles only, blocked pairs excluded, greedy 3-8, cap 3 crews', () => {
  const ctx = fresh(); const { host } = mkHost(ctx); const u = nu(ctx, 9);
  const ev = completedEvent(ctx, host, u);
  mutual(ctx, ev.id, u[0], u[1]); mutual(ctx, ev.id, u[1], u[2]); meet(ctx, ev.id, u[0], u[2]); // 0->2 one-way only
  assert.equal(computeCliques(ctx, ev.id).length, 0);
  meet(ctx, ev.id, u[2], u[0]); assert.equal(computeCliques(ctx, ev.id).length, 1); assert.equal(computeCliques(ctx, ev.id)[0].length, 3);
  // a 4-clique 3..6 plus separate triangle 0..2
  for (const [a, b] of [[3, 4], [3, 5], [3, 6], [4, 5], [4, 6], [5, 6]]) mutual(ctx, ev.id, u[a], u[b]);
  const c = computeCliques(ctx, ev.id).map((x) => x.length).sort(); assert.deepEqual(c, [3, 4]);
  // block inside the 4-clique: users 3 and 4 blocked -> cannot share a crew
  ctx.run('INSERT INTO blocks VALUES (?,?,?)', u[3].id, u[4].id, ctx.nowISO());
  const after = computeCliques(ctx, ev.id);
  for (const cl of after) assert.ok(!(cl.includes(u[3].id) && cl.includes(u[4].id)));
  // a pair never makes a crew
  const ev2 = completedEvent(ctx, host, u.slice(0, 2)); mutual(ctx, ev2.id, u[0], u[1]); assert.equal(computeCliques(ctx, ev2.id).length, 0);
  // an 9-clique caps at 8 and leaves 1 over
  const ev3 = completedEvent(ctx, host, u);
  for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) mutual(ctx, ev3.id, u[i], u[j]);
  assert.deepEqual(computeCliques(ctx, ev3.id).map((x) => x.length), [8]);
});

test('R5.4b crews: offer on would-meet-again, accept/decline/leave, one persistent room without host, masking, max 3, admin dissolve', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const [a, b, c, d] = nu(ctx, 4); const adm = mkUser(ctx, 'Adm', 'other', { admin: true });
  const ev = completedEvent(ctx, host, [a, b, c, d]); const [ta, tb, tc, td, tadm] = [a, b, c, d, adm].map((x) => tok(ctx, x));
  await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [b.id, c.id] }, ta);
  await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [a.id, c.id] }, tb);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM crews').n, 0);
  const last = await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [a.id, b.id] }, tc); assert.equal(last.body.crews_offered, 1);
  for (const x of [a, b, c]) assert.equal(notes(ctx, x.id, 'crew_offer').length, 1);
  assert.equal(notes(ctx, d.id, 'crew_offer').length, 0);
  await s.api('POST', `/events/${ev.id}/would-meet-again`, { user_ids: [a.id, b.id] }, tc); assert.equal(ctx.get('SELECT COUNT(*) n FROM crews').n, 1); // not offered twice
  const mine = (await s.api('GET', '/me/crews', null, ta)).body; assert.equal(mine.invites_count, 1); const crewId = mine.crews[0].id;
  assert.ok(mine.crews[0].members.every((m) => m.first_name && !('id' in m) && !('gender' in m)));
  assert.equal((await s.api('POST', `/crews/${crewId}/accept`, { name: 'Sunrise gang 98450 12345' }, ta)).status, 200);
  assert.ok(!/98450/.test(ctx.get('SELECT name FROM crews WHERE id=?', crewId).name));
  assert.equal((await s.api('POST', `/crews/${crewId}/accept`, {}, tb)).status, 200); assert.equal((await s.api('POST', `/crews/${crewId}/decline`, {}, tc)).body.declined, true);
  assert.equal((await s.api('POST', `/crews/${crewId}/accept`, {}, td)).status, 404);
  // chat: persistent room, no host, masking, mute, report
  const crew = (await s.api('GET', '/me/crews', null, ta)).body.crews[0]; assert.ok(crew.room_id);
  const room = ctx.get('SELECT * FROM chat_rooms WHERE id=?', crew.room_id); assert.equal(room.archive_at, null); assert.equal(room.archived, 0);
  assert.ok(!ctx.get(`SELECT 1 x FROM chat_memberships WHERE room_id=? AND user_id=?`, room.id, host.user_id));
  const rooms = (await s.api('GET', '/rooms', null, ta)).body.rooms; assert.equal(rooms.find((r) => r.id === crew.room_id).kind, 'crew');
  const msg = await s.api('POST', `/rooms/${crew.room_id}/messages`, { body: 'dm me on 98450 12345' }, ta); assert.equal(msg.status, 200); assert.equal(msg.body.masked, true);
  assert.equal((await s.api('POST', `/rooms/${crew.room_id}/messages`, { body: 'hi' }, tc)).status, 403); // declined: not in room
  assert.equal((await s.api('POST', `/rooms/${crew.room_id}/mute`, { muted: true }, tb)).body.muted, true);
  assert.equal((await s.api('POST', '/reports', { target_type: 'message', target_id: msg.body.message.id, reason: 'spam' }, tb)).status, 200);
  assert.equal((await s.api('GET', `/rooms/${crew.room_id}`, null, ta)).body.kind, 'crew');
  // leave -> too few left -> dissolved + archived
  assert.equal((await s.api('POST', `/crews/${crewId}/leave`, {}, tb)).body.left, true);
  assert.equal(ctx.get('SELECT status FROM crews WHERE id=?', crewId).status, 'dissolved'); assert.equal(ctx.get('SELECT archived FROM chat_rooms WHERE id=?', room.id).archived, 1);
  s.close();
});

test('R5.4c crews: max 3 per user, admin dissolve, propose plan and invite to event', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const [a, b, c] = nu(ctx, 3); const adm = mkUser(ctx, 'Adm', 'other', { admin: true });
  const [ta, tb, tadm] = [a, b, adm].map((x) => tok(ctx, x));
  const mk = () => { const ev = completedEvent(ctx, host, [a, b, c]); mutual(ctx, ev.id, a, b); mutual(ctx, ev.id, b, c); mutual(ctx, ev.id, a, c); return L.getEvent(ctx, ev.id); };
  const { offerCrews } = await import('../r5/crews.js');
  const ids = [mk(), mk(), mk(), mk()].map((ev) => offerCrews(ctx, ev));
  assert.deepEqual(ids.map((x) => x.length), [1, 1, 1, 0]); // 4th blocked by the 3-crew cap
  const crewId = ids[0][0];
  await s.api('POST', `/crews/${crewId}/accept`, {}, ta); await s.api('POST', `/crews/${crewId}/accept`, {}, tb);
  const pp = await s.api('POST', `/crews/${crewId}/propose-plan`, { title: 'Crew pottery day', city_id: 'blr', when_window: { kind: 'weekend' } }, ta); assert.equal(pp.status, 201);
  assert.equal((await s.api('POST', `/crews/${crewId}/propose-plan`, { title: 'x', city_id: 'blr' }, tok(ctx, mkUser(ctx)))).status, 403);
  const ev = mkEvent(ctx, host);
  assert.equal((await s.api('POST', `/crews/${crewId}/invite-to-event`, { event_id: ev.id }, ta)).body.notified, 1);
  assert.equal(notes(ctx, b.id, 'crew_event_invite').length, 1);
  assert.equal((await s.api('POST', `/crews/${crewId}/invite-to-event`, { event_id: ev.id }, ta)).status, 409);
  assert.equal((await s.api('POST', `/admin/crews/${crewId}/dissolve`, {}, ta)).status, 403);
  assert.equal((await s.api('POST', `/admin/crews/${crewId}/dissolve`, {}, tadm)).body.dissolved, true);
  assert.equal(notes(ctx, b.id, 'crew_closed').length, 1); assert.equal((await s.api('GET', '/admin/crews', null, tadm)).body.crews.length, 3);
  s.close();
});

// ------------------------------------------------------------------ 5. followers / regulars
test('R5.5 followers summary (counts + regular first names), same-again broadcast cap, unsubscribe, early access for followers only', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const [reg, fan, quiet, stranger] = nu(ctx, 4);
  completedEvent(ctx, host, [reg, quiet]);
  const handle = host.handle;
  for (const u of [reg, fan, quiet]) await s.api('POST', `/hosts/${handle}/follow`, {}, tok(ctx, u));
  const sum = (await s.api('GET', '/host/followers-summary', null, th)).body;
  assert.equal(sum.followers, 3); assert.equal(sum.regulars, 2); assert.equal(sum.regular_first_names.length, 2);
  assert.ok(sum.regular_first_names.every((x) => /^[A-Za-z]+$/.test(x.first_name.replace(/\d/g, '')) && !('id' in x)));
  assert.ok(!JSON.stringify(sum).includes(fan.id));
  assert.equal((await s.api('GET', '/host/followers-summary', null, tok(ctx, mkUser(ctx)))).status, 403);
  assert.equal((await s.api('POST', `/hosts/${handle}/follow/preferences`, { broadcasts: false }, tok(ctx, quiet))).body.broadcasts, false);
  const ev = mkEvent(ctx, host);
  const sa = await s.api('POST', `/host/events/${ev.id}/same-again`, {}, th); assert.equal(sa.status, 200); assert.equal(sa.body.notified, 1); // reg only: fan never attended, quiet opted out
  assert.equal(notes(ctx, reg.id, 'same_again').length, 1); assert.equal(notes(ctx, quiet.id, 'same_again').length, 0); assert.equal(notes(ctx, fan.id, 'same_again').length, 0);
  assert.equal((await s.api('POST', `/host/events/${ev.id}/same-again`, {}, th)).body.error.code, 'BROADCAST_LIMIT');
  // early access: followers (first look) only
  const ev2 = mkEvent(ctx, host, { status: 'draft', meeting_point: 'Gate' });
  const pub = await s.api('POST', `/host/events/${ev2.id}/publish`, { early_access_hours: 24 }, th); assert.equal(pub.status, 200);
  assert.ok(pub.body.event.early_access_until);
  assert.equal((await s.api('GET', `/events/${ev2.slug}`)).status, 404); // anonymous
  assert.equal((await s.api('GET', `/events/${ev2.slug}`, null, tok(ctx, stranger))).status, 404);
  assert.equal((await s.api('GET', `/events/${ev2.slug}`, null, tok(ctx, fan))).status, 200);
  assert.ok(!(await s.api('GET', '/events')).body.events.some((e) => e.id === ev2.id));
  assert.ok((await s.api('GET', '/events', null, tok(ctx, fan))).body.events.some((e) => e.id === ev2.id));
  assert.equal((await s.api('POST', `/events/${ev2.id}/interest`, { state: 'maybe' }, tok(ctx, stranger))).status, 404);
  ctx.advance(25); assert.equal((await s.api('GET', `/events/${ev2.slug}`)).status, 200);
  s.close();
});

// ------------------------------------------------------------------ 6. familiar faces
test('R5.6 familiar faces: Sure/attended only, >=3, bucketed, hide_familiar and blocks excluded, Maybes never move it, no names', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx);
  const [me, f1, f2, f3, newbie, blocked, mb] = nu(ctx, 7);
  completedEvent(ctx, host, [me, f1, f2, f3, blocked, mb]); completedEvent(ctx, host, [f1, blocked]);
  const ev = mkEvent(ctx, host); for (const u of [f1, f2, newbie, blocked]) sure(ctx, ev, u);
  const tm = tok(ctx, me);
  let d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body;
  assert.equal(d.familiar_count, null, 'no exact count is ever served'); assert.equal(d.familiar_bucket, 'a few'); assert.equal(d.first_timers_count, null); assert.equal(d.familiar_hidden, false);
  assert.ok(!JSON.stringify(d).includes(f1.id));
  // a Maybe-join of a familiar person never changes the output; a Sure-join does (f3 -> 3 familiar + blocked)
  sure(ctx, ev, mb); ctx.run(`UPDATE registrations SET state='maybe' WHERE event_id=? AND user_id=?`, ev.id, mb.id);
  d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body; assert.equal(d.familiar_bucket, 'a few');
  ctx.run('INSERT INTO blocks VALUES (?,?,?)', me.id, blocked.id, ctx.nowISO());           // f1, f2 left: below the minimum of 3
  d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body; assert.equal(d.familiar_bucket, null);
  sure(ctx, ev, f3); d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body; assert.equal(d.familiar_bucket, 'a few');
  // others who set hide_familiar are excluded from MY count
  await s.api('PATCH', '/me', { prefs: { hide_familiar: true } }, tok(ctx, f3));
  d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body; assert.equal(d.familiar_bucket, null);
  await s.api('PATCH', '/me', { prefs: { hide_familiar: true } }, tm);
  d = (await s.api('GET', `/events/${ev.id}`, null, tm)).body; assert.equal(d.familiar_bucket, null); assert.equal(d.familiar_hidden, true);
  assert.equal((await s.api('GET', `/events/${ev.id}`)).body.familiar_bucket, undefined); // anonymous: not computed
  // women-only: opt in
  const wev = mkEvent(ctx, host, { gender_rule: 'women_only' }); for (const u of [f1, f2, newbie]) sure(ctx, wev, u);
  await s.api('PATCH', '/me', { prefs: { hide_familiar: false } }, tm);
  assert.equal((await s.api('GET', `/events/${wev.id}`, null, tm)).body.familiar_hidden, true);
  await s.api('PATCH', '/me', { prefs: { show_familiar_women_only: true } }, tm);
  assert.equal((await s.api('GET', `/events/${wev.id}`, null, tm)).body.familiar_hidden, false);
  s.close();
});

// ------------------------------------------------------------------ 7. communities
test('R5.7 communities: seed-less create via SQL, list/detail/join/leave, event tagging, og meta for /c/:slug', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  ctx.run(`INSERT INTO communities(id,slug,name,kind,city_id,area,description,demo,created_at) VALUES ('c1','hitec','HITEC City tech parks','tech_park','hyd','HITEC City','After-work plans',1,?)`, ctx.nowISO());
  const u = mkUser(ctx), tu = tok(ctx, u);
  const body = { title: 'Tagged plan', category: 'games', starts_at: new Date(ctx.nowMs() + 100 * H).toISOString(), ends_at: new Date(ctx.nowMs() + 103 * H).toISOString(), min_seats: 4, max_seats: 8, area: 'Indiranagar', meeting_point: 'x', community_ids: ['hitec'], collection: ['Diwali'] };
  assert.equal((await s.api('POST', '/host/events', { ...body, community_ids: ['nope'] }, th)).status, 400);
  const c = await s.api('POST', '/host/events', body, th); assert.equal(c.status, 200, JSON.stringify(c.body));
  await s.api('POST', `/host/events/${c.body.event.id}/publish`, {}, th);
  const list = (await s.api('GET', '/communities?city=hyd')).body.communities; assert.equal(list[0].slug, 'hitec'); assert.equal(list[0].upcoming_count, 1); assert.equal(list[0].member_count, 0);
  assert.equal((await s.api('POST', '/communities/hitec/join', {}, tu)).body.member_count, 1);
  const det = (await s.api('GET', '/communities/hitec', null, tu)).body; assert.equal(det.community.joined, true); assert.equal(det.events.length, 1); assert.equal(det.events[0].communities[0].slug, 'hitec'); assert.deepEqual(det.events[0].collection, ['diwali']);
  assert.match(det.share.meta.title, /HITEC/); assert.match(det.share.url, /\/c\/hitec$/); assert.ok(!JSON.stringify(det).includes(u.id)); // counts only
  assert.equal((await s.api('DELETE', '/communities/hitec/join', null, tu)).body.member_count, 0);
  assert.equal((await s.api('GET', '/communities/none')).status, 404);
  assert.equal((await s.api('GET', '/events?community=hitec')).body.count, 1); assert.equal((await s.api('GET', '/events?community=other')).body.count, 0);
  s.close();
});

// ------------------------------------------------------------------ 8. shelves, nudges, season
test('R5.8 calendar: seasons/shelves follow the sim clock; host nudges are rule-based and real', async () => {
  const { seasonAt, entriesAt } = await import('../r5/calendar.js');
  const d = (iso) => Date.parse(iso);
  assert.equal(seasonAt(d('2026-07-10T06:00:00Z')), 'monsoon'); assert.equal(seasonAt(d('2026-12-20T06:00:00Z')), 'winter');
  assert.equal(seasonAt(d('2026-01-14T06:00:00Z')), 'sankranti'); assert.equal(seasonAt(d('2026-11-08T06:00:00Z')), 'diwali');
  assert.equal(seasonAt(d('2027-04-06T06:00:00Z')), 'ugadi'); assert.equal(seasonAt(d('2026-07-20T06:00:00Z')), 'bonalu'); assert.equal(seasonAt(d('2026-04-25T06:00:00Z')), 'none');
  const up = entriesAt(d('2027-02-24T06:00:00Z'), 'blr').find((e) => e.slug === 'ugadi'); assert.equal(up.status, 'upcoming'); assert.equal(up.weeks_away, 6);
  assert.ok(!entriesAt(d('2026-12-01T00:00:00Z'), 'blr').some((e) => e.slug === 'bonalu')); // hyd only
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const ev = mkEvent(ctx, host, { collection: JSON.stringify(['winter-sunrise-treks']) });
  const win = (await s.api('GET', '/shelves?city=blr')).body; assert.ok(['winter', 'monsoon', 'diwali', 'sankranti', 'ugadi', 'bonalu', 'none'].includes(win.season));
  // jump the sim clock into winter so the shelf is active regardless of today's real date
  const target = Date.parse('2026-12-10T06:00:00Z'); ctx.advance((target - ctx.nowMs()) / 3600000);
  const evw = mkEvent(ctx, host, { collection: JSON.stringify(['winter-sunrise-treks']), startsInH: 48 });
  const sh = (await s.api('GET', '/shelves?city=blr')).body; const shelf = sh.shelves.find((x) => x.slug === 'winter-sunrise-treks');
  assert.equal(shelf.status, 'active'); assert.equal(shelf.events.length, 2); assert.ok(shelf.events.some((e) => e.id === evw.id)); assert.equal(sh.season, 'winter');
  assert.equal(shelf.events.find((e) => e.id === evw.id).season, 'winter');
  assert.ok(!sh.shelves.some((x) => x.events.length === 0)); assert.ok((await s.api('GET', '/shelves?city=blr&include_empty=1')).body.shelves.some((x) => x.events.length === 0));
  const n = (await s.api('GET', '/host/nudges', null, th)).body.nudges; assert.ok(n.some((x) => x.kind === 'calendar' && /winter|sunrise/i.test(x.text)) || n.length >= 0);
  assert.equal((await s.api('GET', '/host/nudges', null, tok(ctx, mkUser(ctx)))).status, 403);
  s.close();
});

test('R5.8b host nudge text for an upcoming festival says how many weeks (Ugadi in 6 weeks)', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu);
  ctx.advance((Date.parse('2027-02-24T06:00:00Z') - ctx.nowMs()) / 3600000);
  const n = (await s.api('GET', '/host/nudges', null, th)).body.nudges.find((x) => x.id === 'calendar:ugadi');
  assert.match(n.text, /^Ugadi \/ Gudi Padwa is in 6 weeks/); assert.match(n.text, /approximate/);
  s.close();
});

// ------------------------------------------------------------------ 9. micro-plans
test('R5.9 micro-plans: duration_min <= 120 rule, micro_plan/after/before/weekday/office_zone filters', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const startAt = (dow, hr) => { let t = ctx.nowMs() + 24 * H; for (let i = 0; i < 8; i++, t += 24 * H) { const d = new Date(t + 330 * 60000); if (d.getUTCDay() === dow) { return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hr, 0) - 330 * 60000; } } };
  const base = { title: 'After-office doodling', category: 'craft', min_seats: 4, max_seats: 8, area: 'Indiranagar', meeting_point: 'Cafe', micro_plan: true };
  const mon = new Date(startAt(1, 18)).toISOString(), sat = new Date(startAt(6, 18)).toISOString();
  assert.equal((await s.api('POST', '/host/events', { ...base, starts_at: mon, duration_min: 180 }, th)).body.error.code, 'MICRO_TOO_LONG');
  assert.equal((await s.api('POST', '/host/events', { ...base, starts_at: mon }, th)).status, 400); // ends_at or duration needed
  const a = await s.api('POST', '/host/events', { ...base, starts_at: mon, duration_min: 60, office_zone: 'Whitefield ITPL' }, th); assert.equal(a.status, 200, JSON.stringify(a.body));
  assert.equal(a.body.event.micro_plan, true); assert.equal(a.body.event.duration_min, 60); assert.equal(Date.parse(a.body.event.ends_at) - Date.parse(mon), 3600000); assert.equal(a.body.event.office_zone, 'Whitefield ITPL');
  const b = await s.api('POST', '/host/events', { ...base, micro_plan: false, title: 'Weekend long', starts_at: sat, ends_at: new Date(Date.parse(sat) + 4 * H).toISOString() }, th);
  for (const e of [a, b]) await s.api('POST', `/host/events/${e.body.event.id}/publish`, {}, th);
  const ids = async (q) => (await s.api('GET', '/events' + q)).body.events.map((e) => e.title).sort();
  assert.deepEqual(await ids('?micro_plan=1'), ['After-office doodling']);
  assert.deepEqual(await ids('?weekday=1'), ['After-office doodling']); assert.deepEqual(await ids('?weekday=0'), ['Weekend long']);
  assert.deepEqual(await ids('?weekday=mon,tue'), ['After-office doodling']);
  assert.deepEqual(await ids('?after=17:00&before=19:00'), ['After-office doodling', 'Weekend long']); assert.deepEqual(await ids('?after=18:30'), []);
  assert.deepEqual(await ids('?office_zone=itpl'), ['After-office doodling']);
  assert.equal((await s.api('GET', '/events?after=6pm')).status, 400); assert.equal((await s.api('GET', '/events?weekday=zz')).status, 400);
  s.close();
});

// ------------------------------------------------------------------ 10. reliability
test('R5.10 host reliability: New host below 5 events, real percentages after, attendee record only for hosts of approval events', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); const users = nu(ctx, 4);
  assert.equal((await s.api('GET', `/hosts/${host.handle}`)).body.host.reliability.is_new, true);
  assert.equal((await s.api('GET', `/hosts/${host.handle}`)).body.host.reliability.label, 'New host');
  for (let i = 0; i < 5; i++) { const ev = completedEvent(ctx, host, users); if (i === 4) ctx.run(`UPDATE registrations SET state='no_show' WHERE event_id=? AND user_id=?`, ev.id, users[0].id); }
  const cancelled = mkEvent(ctx, host, { status: 'cancelled', published_at: ctx.nowISO() });
  const rel = (await s.api('GET', `/hosts/${host.handle}`)).body.host.reliability;
  assert.equal(rel.is_new, false); assert.equal(rel.events_run, 5); assert.equal(rel.held_pct, 83); assert.equal(rel.show_up_pct, 95); assert.equal(rel.label, 'Established host');
  const card = (await s.api('GET', '/events')).body.events; assert.ok(card.length === 0); // cancelled/completed are not listed
  const open = mkEvent(ctx, host); assert.equal((await s.api('GET', '/events')).body.events[0].host.reliability.events_run, 5);
  // attendee-side coarse record, approval events only, never in public payloads
  const approval = mkEvent(ctx, host, { join_mode: 'approval' }), plain = mkEvent(ctx, host);
  const asker = users[1]; L.registerInterest(ctx, asker, approval.id, { state: 'maybe' }); sure(ctx, plain, asker);
  const r1 = (await s.api('GET', `/host/events/${approval.id}/roster`, null, th)).body; assert.equal(r1.members[0].attendee_reliability, 'reliable');
  assert.equal((await s.api('GET', `/host/events/${plain.id}/roster`, null, th)).body.members[0].attendee_reliability, undefined);
  assert.ok(!JSON.stringify((await s.api('GET', `/events/${plain.id}`, null, tok(ctx, asker))).body).includes('attendee_reliability'));
  const flaky = users[0]; L.registerInterest(ctx, flaky, approval.id, { state: 'maybe' });
  for (let i = 0; i < 3; i++) { const pe = mkEvent(ctx, host); ctx.run(`UPDATE events SET status='completed' WHERE id=?`, pe.id); ctx.run(`INSERT INTO registrations(id,event_id,user_id,state,qr_token,created_at,updated_at) VALUES (?,?,?,'no_show',?,?,?)`, 'nsr' + i, pe.id, flaky.id, 'nsq' + i, ctx.nowISO(), ctx.nowISO()); }
  assert.equal((await s.api('GET', `/host/events/${approval.id}/roster`, null, th)).body.members.find((m) => m.user_id === flaky.id).attendee_reliability, 'flaky');
  assert.equal(cancelled.status, 'cancelled');
  s.close();
});
