// Final polish: room reports, smart-paste title, series_id, in_priority, labelled demo translation, admin moderation lists.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import * as L from '../lifecycle.js';
import { createSession } from '../session.js';
import { fresh, mkUser, mkHost, mkEvent, server, H } from './helpers.js';
import { importText } from '../r5/import_text.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };

test('FP1 room reports: members only, deduped, shown to admin', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const adm = mkUser(ctx, 'Adm', 'other', { admin: true });
  const a = mkUser(ctx), out = mkUser(ctx); const ev = mkEvent(ctx, host); L.registerInterest(ctx, a, ev.id, { state: 'sure' });
  const ta = tok(ctx, a), to = tok(ctx, out);
  const room = L.ensureRoom(ctx, L.getEvent(ctx, ev.id)); ctx.run('INSERT OR IGNORE INTO chat_memberships(room_id,user_id,role,joined_at) VALUES (?,?,?,?)', room.id, a.id, 'member', ctx.nowISO());
  assert.equal((await s.api('POST', '/reports', { target_type: 'room', target_id: room.id, reason: 'spam' }, to)).status, 403);
  assert.equal((await s.api('POST', '/reports', { target_type: 'room', target_id: 'nope', reason: 'spam' }, ta)).status, 404);
  assert.equal((await s.api('POST', '/reports', { target_type: 'room', target_id: { x: 1 }, reason: 'spam' }, ta)).status, 400);
  assert.equal((await s.api('POST', '/reports', { target_type: 'room', target_id: room.id, reason: 'spam' }, ta)).status, 200);
  assert.equal((await s.api('POST', '/reports', { target_type: 'room', target_id: room.id, reason: 'spam' }, ta)).body.error.code, 'DUPLICATE_REPORT');
  const list = (await s.api('GET', '/admin/reports', null, tok(ctx, adm))).body.reports.find((r) => r.target_type === 'room');
  assert.equal(list.target.event_id, ev.id); assert.equal(list.target.kind, 'event');
  s.close();
});

test('FP2 smart paste returns a concise title and keeps the rest in the description', async () => {
  const text = '🔥🔥 Sunrise trek to Nandi Hills this Saturday, come join the Bengaluru gang for a lovely morning with chai and views! #trek #weekend Meet at 4:30 AM at the Hebbal gate. Price Rs 500.';
  const r = await importText(text, { nowMs: Date.parse('2026-12-20T00:00:00Z') });
  assert.ok(r.draft.title.length <= 80, r.draft.title); assert.ok(!/[#🔥]/u.test(r.draft.title)); assert.ok(/^Sunrise trek to Nandi Hills/.test(r.draft.title));
  const long = await importText('Weekend board games meetup at Indiranagar with snacks, quizzes, cards and loads of fun for everyone who loves games\nSat 7 pm', { nowMs: Date.parse('2026-12-20T00:00:00Z') });
  assert.ok(long.draft.title.length <= 80); assert.ok((long.draft.description || '').length > 0);
});

test('FP3/4 cards expose series_id and in_priority; translation mock is labelled', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu);
  const [a, b, outsider] = [mkUser(ctx), mkUser(ctx), mkUser(ctx)];
  for (const u of [a, b, outsider]) ctx.run('UPDATE users SET created_at=? WHERE id=?', new Date(ctx.nowMs() - 3 * 86400000).toISOString(), u.id);
  const src = mkEvent(ctx, host, { min_seats: 1, starts_at: new Date(ctx.nowMs() + 24 * H).toISOString(), ends_at: new Date(ctx.nowMs() + 26 * H).toISOString() });
  for (const u of [a, b]) L.registerInterest(ctx, u, src.id, { state: 'sure' });
  ctx.run(`UPDATE registrations SET state='attended' WHERE event_id=?`, src.id); ctx.run(`UPDATE events SET status='completed' WHERE id=?`, src.id);
  const r = await s.api('POST', `/host/events/${src.id}/run-again`, { starts_at: new Date(ctx.nowMs() + 300 * H).toISOString(), publish: true }, th); assert.equal(r.status, 201);
  const id = r.body.event.id; const get = async (t) => (await s.api('GET', `/events/${id}`, null, t)).body.event;
  const ea = await get(tok(ctx, a)), eo = await get(tok(ctx, outsider)), eh = await get(th), anon = await get(undefined);
  assert.equal(ea.in_priority, true); assert.equal(eo.in_priority, false); assert.equal(eh.in_priority, true); assert.equal(anon.in_priority, false);
  assert.ok(eo.priority_until); assert.equal(typeof eo.series_id, 'string');
  const card = (await s.api('GET', '/events', null, tok(ctx, outsider))).body.events.find((e) => e.id === id); assert.equal(card.in_priority, false);
  ctx.advance(25); assert.equal((await get(tok(ctx, outsider))).in_priority, false);
  const tr = (await s.api('GET', `/events/${id}/translate?lang=te`, null, tok(ctx, a))).body;
  assert.equal(tr.demo_translation, true); assert.ok(tr.fields.title.startsWith('[Telugu demo] '));
  s.close();
});

test('FP5 admin moderation lists and hide/restore actions', async () => {
  const ctx = fresh(); const s = await server(ctx); const adm = mkUser(ctx, 'Adm', 'other', { admin: true }), ta = tok(ctx, adm), tu = tok(ctx, mkUser(ctx));
  for (const p of ['/admin/crews', '/admin/album-reports', '/admin/requests']) { assert.equal((await s.api('GET', p, null, ta)).status, 200); assert.equal((await s.api('GET', p, null, tu)).status, 403); }
  const rq = await s.api('POST', '/requests', { title: 'Pottery evening please', category: 'craft', city_id: 'blr', area: 'Indiranagar' }, tu);
  if (rq.status === 201) {
    const id = rq.body.request.id; const lst = async (q) => (await s.api('GET', '/admin/requests' + q, null, ta)).body.requests;
    assert.deepEqual(lst('')[0]?.actions ?? (await lst('')).find((x) => x.id === id).actions, ['hide']);
    assert.equal((await s.api('POST', `/admin/requests/${id}/hide`, {}, ta)).status, 200); assert.ok((await lst('?status=hidden')).some((x) => x.id === id));
    assert.equal((await s.api('POST', `/admin/requests/${id}/restore`, {}, ta)).status, 200); assert.ok(!(await lst('?status=hidden')).some((x) => x.id === id));
  }
  assert.equal((await s.api('POST', '/admin/album-photos/nope/hide', {}, ta)).status, 404);
  s.close();
});
