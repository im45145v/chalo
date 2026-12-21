// Final persona round: host event seats, metrics math, women-only flags, verification requests, grouped reports + notes, pass codes, smart paste, can_broadcast.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as L from '../lifecycle.js';
import { createSession } from '../session.js';
import { fresh, mkUser, mkHost, mkEvent, server, H } from './helpers.js';
import { importText } from '../r5/import_text.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };

test('FR1 host/admin event detail has min_seats, max_seats, decision_deadline; strangers do not; can_broadcast; /me is_host', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user } = mkHost(ctx); const adm = mkUser(ctx, 'A', 'other', { admin: true }), u = mkUser(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 3, max_seats: 9 });
  for (const t of [tok(ctx, user), tok(ctx, adm)]) {
    const d = (await s.api('GET', `/events/${ev.id}`, null, t)).body.event;
    assert.equal(d.min_seats, 3); assert.equal(d.max_seats, 9); assert.equal(d.decision_deadline, ev.decision_deadline); assert.equal(d.can_broadcast, true);
  }
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, tok(ctx, u))).body.event.min_seats, undefined);
  assert.equal((await s.api('GET', '/me', null, tok(ctx, user))).body.is_host, true);
  assert.equal((await s.api('GET', '/me', null, tok(ctx, u))).body.is_host, false);
  const list = (await s.api('GET', '/host/events', null, tok(ctx, user))).body.events.find((e) => e.id === ev.id);
  assert.equal(list.min_seats, 3); assert.equal(list.can_broadcast, true);
  ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, tok(ctx, user))).body.event.can_broadcast, false);
  const r = await s.api('POST', `/host/events/${ev.id}/same-again`, {}, tok(ctx, user));
  assert.equal(r.status, 409); assert.equal(r.body.error.code, 'EVENT_NOT_OPEN'); assert.match(r.body.error.message, /completed/);
  s.close();
});

test('FR2 metrics: fill rate = confirmed/max, show-up = attended/confirmed, same numbers headline and per plan', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { min_seats: 1, max_seats: 8 });
  const us = [mkUser(ctx), mkUser(ctx), mkUser(ctx), mkUser(ctx), mkUser(ctx)];
  for (const u of us) L.registerInterest(ctx, u, ev.id, { state: 'sure' });
  ctx.run(`UPDATE registrations SET state='attended' WHERE event_id=? AND user_id IN (?,?,?)`, ev.id, us[0].id, us[1].id, us[2].id);
  ctx.run(`UPDATE registrations SET state='no_show' WHERE event_id=? AND user_id IN (?,?)`, ev.id, us[3].id, us[4].id);
  ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  const m = (await s.api('GET', '/host/metrics', null, tok(ctx, user))).body, pe = m.per_event.find((x) => x.event_id === ev.id);
  assert.equal(m.confirmed_total, 5); assert.equal(m.attended_total, 3); assert.equal(m.capacity_total, 8);
  assert.equal(m.fill_rate, 0.625); assert.equal(m.fill_rate_pct, 63); assert.equal(m.show_up_rate, 0.6); assert.equal(m.show_up_rate_pct, 60);
  assert.equal(pe.confirmed, 5); assert.equal(pe.attended, 3); assert.equal(pe.no_show, 2); assert.equal(pe.show_up_pct, 60); assert.equal(pe.fill_pct, 63);
  s.close();
});

test('FR3 women-only: host roster flags unverified gender; join response carries gender_verified hint; verified gate unchanged', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user } = mkHost(ctx);
  const ev = mkEvent(ctx, host, { gender_rule: 'women_only' }), strict = mkEvent(ctx, host, { gender_rule: 'women_only', require_verified_gender: 1 }), open = mkEvent(ctx, host);
  const a = mkUser(ctx, 'A', 'female'), b = mkUser(ctx, 'B', 'female'); ctx.run('UPDATE users SET gender_verified=1 WHERE id=?', b.id);
  const ja = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, tok(ctx, a)); assert.equal(ja.status, 200); assert.equal(ja.body.gender_verified, false); assert.ok(ja.body.gender_hint);
  const jb = await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe' }, tok(ctx, b)); assert.equal(jb.body.gender_verified, true); assert.equal(jb.body.gender_hint, undefined);
  assert.equal((await s.api('POST', `/events/${strict.id}/interest`, { state: 'maybe' }, tok(ctx, a))).body.error.code, 'GENDER_NOT_VERIFIED');
  assert.equal((await s.api('POST', `/events/${open.id}/interest`, { state: 'maybe' }, tok(ctx, a))).body.gender_verified, undefined);
  const ro = (await s.api('GET', `/host/events/${ev.id}/roster`, null, tok(ctx, user))).body;
  const flag = (uid) => ro.members.find((m) => m.user_id === uid).unverified_gender;
  assert.equal(flag(a.id), true); assert.equal(flag(b.id), false);
  assert.equal((await s.api('GET', `/host/events/${open.id}/roster`, null, tok(ctx, user))).body.members[0]?.unverified_gender, undefined);
  const d = (await s.api('GET', `/events/${ev.id}`, null, tok(ctx, user))).body.event; assert.equal(d.roster.filter((r) => r.unverified_gender).length, 1);
  assert.equal((await s.api('GET', `/events/${ev.id}`, null, tok(ctx, a))).body.event.roster.some((r) => 'unverified_gender' in r), false, 'attendees never see the flag');
  s.close();
});

test('FR4 host verification requests: one open, note cap, rate limit, admin list + approve/reject with note, audit', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user } = mkHost(ctx); const adm = mkUser(ctx, 'A', 'other', { admin: true }), ta = tok(ctx, adm), th = tok(ctx, user), plain = mkUser(ctx);
  assert.equal((await s.api('POST', '/host/verification-request', {}, tok(ctx, plain))).status, 403);
  assert.equal((await s.api('POST', '/host/verification-request', { note: 'x'.repeat(501) }, th)).status, 400);
  const r1 = await s.api('POST', '/host/verification-request', { note: 'Run pottery for 3 years' }, th); assert.equal(r1.status, 201); assert.equal(r1.body.request.status, 'pending');
  assert.equal((await s.api('POST', '/host/verification-request', {}, th)).body.error.code, 'REQUEST_OPEN');
  assert.equal((await s.api('GET', '/admin/verification-requests', null, th)).status, 403);
  const ev = mkEvent(ctx, host); ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  const rep = mkUser(ctx); await s.api('POST', '/reports', { target_type: 'event', target_id: ev.id, reason: 'meh' }, tok(ctx, rep));
  const list = (await s.api('GET', '/admin/verification-requests', null, ta)).body; const row = list.requests[0];
  assert.equal(row.status, 'pending'); assert.equal(row.events_hosted, 1); assert.equal(row.completion_rate, 1); assert.equal(row.report_count, 1); assert.equal(row.host.handle, host.handle);
  assert.equal((await s.api('POST', `/admin/verification-requests/${row.id}/decide`, { action: 'reject' }, ta)).body.error.code, 'NOTE_REQUIRED');
  const rj = await s.api('POST', `/admin/verification-requests/${row.id}/decide`, { action: 'reject', note: 'Need more history' }, ta); assert.equal(rj.body.request.status, 'rejected');
  assert.equal((await s.api('POST', `/admin/verification-requests/${row.id}/decide`, { action: 'approve', note: 'ok' }, ta)).body.error.code, 'ALREADY_DECIDED');
  const r2 = (await s.api('POST', '/host/verification-request', {}, th)).body.request;
  const ap = await s.api('POST', `/admin/verification-requests/${r2.id}/decide`, { action: 'approve', note: 'Checked ID', tier: 'T2' }, ta); assert.equal(ap.body.host.verified, true); assert.equal(ap.body.host.tier, 'T2');
  assert.equal((await s.api('POST', '/host/verification-request', {}, th)).body.error.code, 'ALREADY_VERIFIED');
  const pend = (await s.api('GET', '/admin/verification-requests', null, ta)).body; assert.equal(pend.pending, 0);
  const log = (await s.api('GET', '/admin/audit-log?target_type=host&target_id=' + host.id, null, ta)).body.entries;
  assert.ok(log.some((e) => e.action === 'host.verify' && e.meta.note === 'Checked ID')); assert.ok(log.some((e) => e.action === 'host.verification_rejected'));
  // 3 per 30 days
  const h2 = mkHost(ctx); const t2 = tok(ctx, h2.user);
  for (let i = 0; i < 3; i++) { const r = (await s.api('POST', '/host/verification-request', {}, t2)); assert.equal(r.status, 201); await s.api('POST', `/admin/verification-requests/${r.body.request.id}/decide`, { action: 'reject', note: 'no' }, ta); }
  assert.equal((await s.api('POST', '/host/verification-request', {}, t2)).status, 429);
  s.close();
});

test('FR5 grouped reports + required notes + audit', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const adm = mkUser(ctx, 'A', 'other', { admin: true }), ta = tok(ctx, adm);
  const ev = mkEvent(ctx, host), ev2 = mkEvent(ctx, host);
  for (const [t, reason] of [['one', 'spam'], ['two', 'spam'], ['three', 'rude host']]) await s.api('POST', '/reports', { target_type: 'event', target_id: ev.id, reason }, tok(ctx, mkUser(ctx, t)));
  await s.api('POST', '/reports', { target_type: 'event', target_id: ev2.id, reason: 'fake' }, tok(ctx, mkUser(ctx)));
  const g = (await s.api('GET', '/admin/reports/grouped', null, ta)).body.groups; assert.equal(g.length, 2);
  assert.equal(g[0].target_id, ev.id); assert.equal(g[0].report_count, 3); assert.equal(g[0].reporter_count, 3); assert.equal(g[0].event_id, ev.id); assert.deepEqual(g[0].reasons[0], { reason: 'spam', count: 2 });
  assert.equal((await s.api('GET', '/admin/reports', null, ta)).body.reports.length, 4, 'flat list still works');
  const rep = (await s.api('GET', '/admin/reports', null, ta)).body.reports.find((r) => r.target_id === ev2.id);
  assert.equal((await s.api('POST', `/admin/reports/${rep.id}/resolve`, { action: 'warn' }, ta)).body.error.code, 'NOTE_REQUIRED');
  assert.equal((await s.api('POST', `/admin/reports/${rep.id}/resolve`, { action: 'warn', note: '   ' }, ta)).status, 400);
  assert.equal((await s.api('POST', `/admin/reports/${rep.id}/resolve`, { action: 'warn', note: 'x'.repeat(301) }, ta)).body.error.code, 'NOTE_TOO_LONG');
  assert.equal((await s.api('POST', `/admin/reports/${rep.id}/resolve`, { action: 'warn', note: 'Warned host' }, ta)).status, 200);
  assert.equal((await s.api('POST', '/admin/reports/group-resolve', { target_type: 'event', target_id: ev.id, action: 'cancel_event' }, ta)).status, 400);
  const gr = await s.api('POST', '/admin/reports/group-resolve', { target_type: 'event', target_id: ev.id, action: 'cancel_event', note: 'Confirmed fake' }, ta); assert.equal(gr.body.resolved, 3);
  assert.equal(L.getEvent(ctx, ev.id).status, 'cancelled');
  assert.equal((await s.api('GET', '/admin/reports/grouped', null, ta)).body.groups.length, 0);
  assert.equal((await s.api('POST', `/admin/hosts/${host.id}/verify`, { verified: true }, ta)).body.error.code, 'NOTE_REQUIRED');
  assert.equal((await s.api('POST', `/admin/hosts/${host.id}/verify`, { verified: true, note: 'ID seen' }, ta)).status, 200);
  const log = (await s.api('GET', '/admin/audit-log?limit=20', null, ta)).body.entries; assert.ok(log.some((e) => e.action === 'report.resolve' && e.meta.note === 'Warned host'));
  assert.ok(log.some((e) => e.action === 'report.resolve_group' && e.meta.resolved === 3));
  s.close();
});

test('FR8 check-in pass_code: short, unambiguous, accepted alongside long token', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user } = mkHost(ctx), th = tok(ctx, user);
  const ev = mkEvent(ctx, host, { min_seats: 1, startsInH: 1, price_paise: 0 }); const a = mkUser(ctx), b = mkUser(ctx), ta = tok(ctx, a);
  await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, ta); await s.api('POST', `/events/${ev.id}/interest`, { state: 'sure' }, tok(ctx, b));
  ctx.run(`UPDATE events SET status='confirmed' WHERE id=?`, ev.id);
  const reg = (await s.api('GET', `/events/${ev.id}`, null, ta)).body.event.myRegistration;
  assert.match(reg.pass_code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/); assert.ok(reg.qr_token);
  const ci = await s.api('POST', `/host/events/${ev.id}/checkin`, { pass_code: reg.pass_code.toLowerCase().slice(0, 3) + ' ' + reg.pass_code.slice(3) }, th); assert.equal(ci.status, 200); assert.equal(ci.body.registration.state, 'attended');
  const regB = ctx.get(`SELECT * FROM registrations WHERE user_id=? AND event_id=?`, b.id, ev.id);
  assert.equal((await s.api('POST', `/host/events/${ev.id}/checkin`, { qr_token: regB.qr_token }, th)).status, 200, 'old token still works');
  assert.equal((await s.api('POST', `/host/events/${ev.id}/checkin`, { pass_code: 'ZZZZZZ' }, th)).status, 404);
  s.close();
});

test('FR7 smart paste: logistics stripped from description, cover hint, needs_area instead of a default', async () => {
  const now = Date.parse('2026-12-20T00:00:00Z');
  const r = await importText('Pottery wheel evening for beginners\nA relaxed evening shaping clay with a friendly instructor, all tools provided.\nDate: 28 Dec\nTime: 6 pm to 8 pm\nPrice Rs 800 per person\nCall 9876543210 to book', { nowMs: now, env: {} });
  assert.equal(r.draft.category, 'craft'); assert.equal(r.cover_hint.category, 'craft'); assert.ok(r.cover_hint.emoji);
  assert.match(r.draft.description, /relaxed evening/); assert.doesNotMatch(r.draft.description, /28 Dec|6 pm|800|9876|Call/i);
  assert.equal(r.needs_area, true); assert.equal(r.draft.area, null); assert.ok(r.missing.includes('area'));
  const r2 = await importText('Sunrise trek to Nandi Hills this Saturday, easy trail with chai. Meet 5 am. Rs 500', { nowMs: now, env: {} });
  assert.equal(r2.needs_area, false); assert.equal(r2.draft.area, 'Nandi Hills'); assert.equal(r2.cover_hint.category, 'trek');
});
