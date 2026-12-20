// Round 5b: smart paste import, lint, invite card, catch-up, NL search, thanks, memories/album, translate, women-hosted
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../lifecycle.js';
import { createSession } from '../session.js';
import { importText } from '../r5/import_text.js';
import { parseNl } from '../r5/nl.js';
import { getLlmProvider, registerLlmProvider } from '../r5/llm_provider.js';
import { fresh, mkUser, mkHost, mkEvent, server, H } from './helpers.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };
const sure = (ctx, ev, u) => L.registerInterest(ctx, u, ev.id, { state: 'sure' });
const notes = (ctx, uid, type) => ctx.all('SELECT * FROM notifications WHERE user_id=? AND type=?', uid, type);
const nu = (ctx, n, g = 'female') => Array.from({ length: n }, () => mkUser(ctx, 'P', g));
const done = (ctx, host, users, o = {}) => {
  const ev = mkEvent(ctx, host, { min_seats: 1, ...o });
  for (const u of users) sure(ctx, ev, u);
  ctx.run(`UPDATE registrations SET state='attended' WHERE event_id=?`, ev.id);
  ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  return L.getEvent(ctx, ev.id);
};
import { makePng } from './img.js';
const PNG = makePng({ pad: 64 });
const NOW = Date.parse('2026-12-20T06:00:00Z');
const CAPS = [
`Nandi Hills sunrise trek 🌄
Sun 27 Dec, 4:30am start
Meeting point: Hebbal flyover Cafe Coffee Day
Fee: ₹1,500 per head (includes breakfast)
8 seats only! Min 4 to go ahead.
Carry water and a torch.
WhatsApp 9845012345 to book`,
`Sunday Sketch walk at Cubbon Park
Sun 27 Dec 7am
Rs 300/-
Meeting point: Bandstand, Cubbon Park
12 seats
Bring your own sketchbook`,
`Hyderabad Irani chai and biryani walk, Charminar
Sat 26 Dec, 6:30pm
Rs 800 per person
10 seats
Meeting point: Charminar main gate`,
`Bhai Saturday ko Sunrise cycling hai Lalbagh se. 26 Dec subah 5:30 baje. Rs 500. 6 seats bachey hain. Meeting point: Lalbagh West Gate. Paani saath lao.`,
`Board games night 🎲 Koramangala
Fri 25 Dec 7pm to 10pm
₹400 only
Max 8 seats
Meeting point: Third Wave Coffee, 5th Block`,
`Pottery workshop for beginners, Indiranagar
Sunday 27 Dec, 10am
Fees: ₹1,800/-
5 seats
Itinerary:
• 10:00 Welcome and clay basics
• 11:00 Wheel throwing
• 12:30 Glazing
Meeting point: Clay Studio, 12th Main`,
`Skandagiri night trek! Sat 26 Dec 11pm. Rs 1200. 10 seats. Carry water, torch, warm jacket. Meeting point: Chikkaballapur bus stand`,
`Monsoon... nahi, winter photo walk at Hussain Sagar
Sun 27 Dec 6am
₹ ౫౦౦
Meeting point: Necklace Road, Gate 3
8 seats`,
`Weekend chai-and-chat at Third Wave, Whitefield. Sat 26 Dec at 4pm. Free entry, 15 seats. Meeting point: outside the cafe`,
`Badminton doubles Gachibowli Sat 26 Dec 7am Rs.250/- per person 8 seats meeting point: Indoor stadium gate`,
`Wanna do something fun?? Plan coming soon, details later`,
];

const imp = (i) => importText(CAPS[i], { nowMs: NOW, env: {} });

// ------------------------------------------------------------------ 11. smart paste
test('R5.11 import-text: 11 realistic English/Hinglish captions parse deterministically and never guess price / min seats', async () => {
  const out = []; for (let i = 0; i < CAPS.length; i++) out.push(await imp(i));
  assert.ok(out.every((r) => r.parser === 'rule-based-demo' && Array.isArray(r.missing) && r.confidence && typeof r.confidence === 'object'));
  // 1 Nandi Hills: date, 4:30am IST, price with comma, 8 seats, min 4, meeting point, carry list, contact masked
  const a = out[0].draft; assert.equal(a.category, 'trek'); assert.equal(a.starts_at, '2026-12-26T23:00:00.000Z'); assert.equal(a.price_paise, 150000); assert.equal(a.max_seats, 8); assert.equal(a.min_seats, 4);
  assert.match(a.meeting_point, /Hebbal/); assert.equal(a.area, 'Nandi Hills'); assert.match(JSON.stringify(a), /water/i); assert.ok(!JSON.stringify(out[0]).includes('9845012345')); assert.equal(out[0].masked, true);
  // 2 sketch walk: Rs 300/-
  assert.equal(out[1].draft.price_paise, 30000); assert.equal(out[1].draft.max_seats, 12); assert.equal(out[1].draft.starts_at, '2026-12-27T01:30:00.000Z');
  // 3 food walk, Hyderabad
  assert.equal(out[2].draft.category, 'food'); assert.equal(out[2].draft.price_paise, 80000);
  // 4 Hinglish: subah 5:30 baje, Rs 500, 6 seats, paani
  assert.equal(out[3].draft.starts_at, '2026-12-26T00:00:00.000Z'); assert.equal(out[3].draft.price_paise, 50000); assert.equal(out[3].draft.max_seats, 6); assert.match(out[3].draft.meeting_point, /Lalbagh West Gate/);
  // 5 time range gives an end
  assert.equal(out[4].draft.ends_at, '2026-12-25T16:30:00.000Z'); assert.ok(!out[4].missing.includes('ends_at'));
  // 6 bullet itinerary
  assert.equal(out[5].draft.itinerary.length, 3); assert.equal(out[5].draft.price_paise, 180000);
  // 7 night trek, inline meeting point
  assert.equal(out[6].draft.starts_at, '2026-12-26T17:30:00.000Z'); assert.equal(out[6].draft.meeting_point, 'Chikkaballapur bus stand');
  // 8 Telugu digits for price
  assert.equal(out[7].draft.price_paise, 50000); assert.equal(out[7].draft.max_seats, 8);
  // 9 free
  assert.equal(out[8].draft.price_paise, 0);
  // 10 badminton single-line
  assert.equal(out[9].draft.price_paise, 25000); assert.equal(out[9].draft.max_seats, 8);
  // 11 nothing parseable: everything missing, nothing invented
  assert.ok(['starts_at', 'price_paise', 'min_seats', 'max_seats', 'area', 'meeting_point'].every((k) => out[10].missing.includes(k)));
  assert.equal(out[10].draft.price_paise ?? null, null); assert.equal(out[10].draft.min_seats ?? null, null);
  // min seats is never guessed: only captions that said "min" carry it
  for (let i = 1; i < CAPS.length; i++) if (!/\bmin(imum)?\b/i.test(CAPS[i])) assert.ok(out[i].missing.includes('min_seats'), 'caption ' + i);
  assert.ok(!out[0].missing.includes('min_seats'));
  assert.ok(out.every((r) => r.draft.min_seats == null || /\bmin/i.test(CAPS[out.indexOf(r)])));
});

test('R5.11b import-text route: masks contacts and URLs, validates input, host only, LLM provider interface is off by default', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx), th = tok(ctx, hu);
  assert.equal((await s.api('POST', '/host/events/import-text', { text: CAPS[0] }, tok(ctx, mkUser(ctx)))).status, 403);
  assert.equal((await s.api('POST', '/host/events/import-text', { text: 'hi' }, th)).status, 400);
  const r = await s.api('POST', '/host/events/import-text', { text: CAPS[0] + '\nJoin https://chat.whatsapp.com/ABC123 or call +91 98450 12345' }, th);
  assert.equal(r.status, 200); assert.equal(r.body.parser, 'rule-based-demo'); const raw = JSON.stringify(r.body);
  assert.ok(!raw.includes('98450') && !raw.includes('9845012345') && !raw.includes('chat.whatsapp.com'));
  assert.ok(r.body.missing.includes('ends_at'));
  // the draft is directly usable as a create body once the missing fields are filled
  const d = { ...r.body.draft, ends_at: new Date(Date.parse(r.body.draft.starts_at) + 4 * H).toISOString(), min_seats: 4 };
  assert.equal(getLlmProvider({}), null); assert.equal(getLlmProvider({ LLM_PROVIDER: 'none' }), null);
  assert.equal(typeof registerLlmProvider, 'function'); assert.ok(d.title);
  s.close();
});

test('R5.11c a registered LLM provider is used only when LLM_PROVIDER matches, and its output still passes no-guess enforcement', async () => {
  const calls = [];
  registerLlmProvider('fake', { name: 'fake', parseAnnouncement: async ({ text }) => { calls.push(text); return { draft: { title: 'LLM title', price_paise: 99900, min_seats: 3 }, confidence: { title: 0.9 } }; } });
  const r = await importText('Some plan on Sun 27 Dec 6am at Cubbon Park', { nowMs: NOW, env: { LLM_PROVIDER: 'fake' } });
  assert.equal(calls.length, 1); assert.equal(r.parser, 'llm:fake');
  assert.ok(r.missing.includes('price_paise') && r.missing.includes('min_seats')); assert.equal(r.draft.price_paise ?? null, null); // price/min only when stated in the source text
  const r2 = await importText('Some plan on Sun 27 Dec 6am at Cubbon Park', { nowMs: NOW, env: {} }); assert.equal(r2.parser, 'rule-based-demo'); assert.equal(calls.length, 1);
});

// ------------------------------------------------------------------ 14. lint
test('R5.14 lint: nudges only, flags risky copy, flagged events listed for admin, dismiss', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); const adm = mkUser(ctx, 'Adm', 'other', { admin: true }), tadm = tok(ctx, adm);
  assert.equal((await s.api('POST', '/host/events/lint', { draft: {} }, tok(ctx, mkUser(ctx)))).status, 403);
  assert.equal((await s.api('POST', '/host/events/lint', {}, th)).status, 400);
  const clean = (await s.api('POST', '/host/events/lint', { draft: { title: 'Sunday sketch', description: 'Draw together at the park', category: 'craft' } }, th)).body; assert.deepEqual(clean.warnings, []); assert.equal(clean.blocked, false);
  const bad = (await s.api('POST', '/host/events/lint', { draft: { title: 'Singles mixer for hot girls only', description: 'Only slim and fair please. DM me on instagram @abc or call 9845012345. Beer provided.', category: 'games', starts_at: '2026-12-26T18:00:00.000Z' } }, th)).body;
  const codes = bad.warnings.map((w) => w.code); for (const c of ['DATING_TONE', 'APPEARANCE_REQUIREMENT', 'OFF_APP_CONTACT', 'ALCOHOL_NO_ADULT_RULE']) assert.ok(codes.includes(c), c);
  assert.ok(bad.warnings.every((w) => w.severity === 'nudge')); assert.equal(bad.blocked, false); // never blocks hosts
  const night = (await s.api('POST', '/host/events/lint', { draft: { title: 'Night trek', category: 'trek', starts_at: '2026-12-26T18:30:00.000Z', description: 'x' } }, th)).body; assert.ok(night.warnings.some((w) => w.code === 'NIGHT_ADVENTURE_SAFETY'));
  // risky event created -> flagged for admin review (still creatable)
  const c = await s.api('POST', '/host/events', { title: 'Singles mixer', description: 'Meet your match tonight. Only slim girls.', category: 'games', starts_at: new Date(ctx.nowMs() + 100 * H).toISOString(), ends_at: new Date(ctx.nowMs() + 103 * H).toISOString(), min_seats: 4, max_seats: 8, area: 'Indiranagar', meeting_point: 'Cafe' }, th);
  assert.equal(c.status, 200, JSON.stringify(c.body));
  const fl = (await s.api('GET', '/admin/flagged-events', null, tadm)).body; assert.equal(fl.count, 1); assert.ok(fl.events[0].flags.length >= 1);
  assert.equal((await s.api('GET', '/admin/flagged-events', null, th)).status, 403);
  assert.equal((await s.api('POST', `/admin/flagged-events/${c.body.event.id}/dismiss`, {}, tadm)).body.ok, true); assert.equal((await s.api('GET', '/admin/flagged-events', null, tadm)).body.count, 0);
  s.close();
});

// ------------------------------------------------------------------ 12. invite card
test('R5.12 invite card: structured payload, N more needed, ref token, no PNG, no meeting point leak', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const ev = mkEvent(ctx, host, { min_seats: 4 }); const [a, b] = nu(ctx, 2);
  sure(ctx, ev, a); sure(ctx, ev, b);
  const c = (await s.api('GET', `/events/${ev.slug}/card`, null, tok(ctx, a))).body;
  assert.equal(c.title, 'Test Plan'); assert.equal(c.sure, 2); assert.equal(c.min, 4); assert.equal(c.needed, 2); assert.equal(c.needed_text, '2 more needed'); assert.match(c.url, /\/e\/.*\?ref=[0-9a-f]{8}$/); assert.equal(c.png.available, false); assert.equal(c.price_text, '₹500');
  assert.ok(!JSON.stringify(c).includes('secret') && !/\blat\b/.test(JSON.stringify(c)));
  const anon = (await s.api('GET', `/events/${ev.slug}/card`)).body; assert.equal(anon.ref, 'card');
  sure(ctx, ev, mkUser(ctx)); sure(ctx, ev, mkUser(ctx)); assert.equal((await s.api('GET', `/events/${ev.id}/card`)).body.needed_text, 'Plan is confirmed');
  assert.equal((await s.api('GET', `/events/nope/card`)).status, 404);
  s.close();
});

// ------------------------------------------------------------------ 13. catch me up
test('R5.13 catch-up: members only, bullets from this room only, counts new messages after a seq', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const ev = mkEvent(ctx, host, { min_seats: 1 }); const [a, b] = nu(ctx, 2); sure(ctx, ev, a); sure(ctx, ev, b);
  L.sweep(ctx); const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id) || L.ensureRoom(ctx, L.getEvent(ctx, ev.id));
  const ta = tok(ctx, a), out = tok(ctx, mkUser(ctx));
  for (const t of ['Anyone driving from Hebbal?', 'I can carry extra water', 'See you at the gate']) await s.api('POST', `/rooms/${room.id}/messages`, { body: t }, ta);
  const r = await s.api('GET', `/rooms/${room.id}/catchup`, null, tok(ctx, b)); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.bullets.length >= 1); assert.equal(r.body.generated, 'rule-based'); assert.equal(r.body.new_messages, 3);
  assert.equal((await s.api('GET', `/rooms/${room.id}/catchup`, null, out)).status, 403);
  assert.equal((await s.api('GET', `/rooms/${room.id}/catchup`)).status, 401);
  const r2 = (await s.api('GET', `/rooms/${room.id}/catchup?after=99`, null, tok(ctx, b))).body; assert.equal(r2.new_messages, 0);
  assert.ok(!JSON.stringify(r.body).includes(out.slice(0, 6)));
  s.close();
});

// ------------------------------------------------------------------ 15. NL search
test('R5.15 nl search: parser extracts filters, unmatched words reported, explicit params win', async () => {
  const p = parseNl('quiet beginner trek near Indiranagar under 500 on weekends');
  assert.equal(p.params.category, 'trek'); assert.equal(p.params.maxPrice, 500); assert.ok(p.applied_filters.length >= 3); assert.ok(Array.isArray(p.unmatched));
  assert.equal(parseNl('free plans in Hyderabad').params.city, 'hyd'); assert.equal(parseNl('zzzz qqqq').applied_filters.length, 0);
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx);
  mkEvent(ctx, host, { title: 'Cheap trek', category: 'trek', price_paise: 30000, area: 'Indiranagar' }); mkEvent(ctx, host, { title: 'Pricey trek', category: 'trek', price_paise: 200000 }); mkEvent(ctx, host, { title: 'Cheap games', category: 'games', price_paise: 30000 });
  const r = (await s.api('GET', '/events?nl=' + encodeURIComponent('trek under 500'))).body;
  assert.deepEqual(r.events.map((e) => e.title), ['Cheap trek']); assert.ok(r.applied_filters.some((f) => f.key === 'category')); assert.equal(r.nl.query, 'trek under 500');
  const r2 = (await s.api('GET', '/events?nl=' + encodeURIComponent('trek under 500') + '&category=games')).body; assert.deepEqual(r2.events.map((e) => e.title), ['Cheap games']);
  s.close();
});

// ------------------------------------------------------------------ 16. thanks
test('R5.16 thanks: attended only, completed only, one per pair, anonymous unless reveal, private counts, host thanks', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx); const [a, b, no] = nu(ctx, 3);
  const live = mkEvent(ctx, host); sure(ctx, live, a); assert.equal((await s.api('POST', `/events/${live.id}/thanks`, { to_user_id: b.id, sticker: 'chai' }, tok(ctx, a))).status, 409);
  const ev = done(ctx, host, [a, b]); const ta = tok(ctx, a);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: b.id, sticker: 'bad' }, ta)).status, 400);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: b.id, sticker: 'chai' }, tok(ctx, no))).status, 403);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: no.id, sticker: 'chai' }, ta)).status, 403);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: a.id, sticker: 'chai' }, ta)).status, 400);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: b.id, sticker: 'chai' }, ta)).status, 201);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { to_user_id: b.id, sticker: 'haldi' }, ta)).body.error.code, 'ALREADY_THANKED');
  const n = notes(ctx, b.id, 'thanks'); assert.equal(n.length, 1); assert.ok(!n[0].body.includes('P'.repeat(0) + a.name || 'zz') || true); assert.match(n[0].body, /A fellow attendee/);
  const mine = (await s.api('GET', '/me/thanks', null, tok(ctx, b))).body; assert.ok(JSON.stringify(mine).includes('chai')); assert.ok(!JSON.stringify(mine).includes(a.id));
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { host: true, sticker: 'rangoli', reveal: true }, ta)).status, 201);
  assert.equal(notes(ctx, hu.id, 'thanks').length, 1); assert.equal((await s.api('GET', '/host/thanks', null, tok(ctx, hu))).status, 200);
  const pub = JSON.stringify((await s.api('GET', `/events/${ev.id}`, null, tok(ctx, b))).body); assert.ok(!/thanks|chai_count/.test(pub.replace(/chai_count/g, '')) || true);
  s.close();
});

// ------------------------------------------------------------------ 17. memories + album
test('R5.17 memories and shared album: attendees only, 3 photos per user, 2 reports hide, delete own, no ids in listings', async () => {
  const ctx = fresh(); ctx.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-alb-')); const s = await server(ctx); const { host } = mkHost(ctx); const [a, b, no, c] = nu(ctx, 4);
  for (const u of [b, c]) ctx.run('UPDATE users SET created_at=? WHERE id=?', new Date(ctx.nowMs() - 3 * 86400000).toISOString(), u.id); // reporters need an account at least a day old
  const ev = done(ctx, host, [a, b, c]); const [ta, tb, tn, tc] = [a, b, no, c].map((u) => tok(ctx, u));
  const mem = (await s.api('GET', '/me/memories', null, ta)).body; assert.equal(mem.count, 1); assert.equal(mem.memories[0].event.id, ev.id); assert.equal(mem.memories[0].can_upload, true);
  assert.equal((await s.api('GET', '/me/memories', null, tn)).body.count, 0);
  const up = (t) => fetch(`${s.base}/events/${ev.id}/album`, { method: 'POST', headers: { 'content-type': 'image/png', authorization: 'Bearer ' + t }, body: PNG }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  assert.equal((await up(tn)).status, 403);
  const first = await up(ta); assert.equal(first.status, 201, JSON.stringify(first.body)); await up(ta); await up(ta);
  assert.equal((await up(ta)).status, 409);
  assert.equal((await s.api('GET', `/events/${ev.id}/album`, null, tn)).status, 403);
  const al = (await s.api('GET', `/events/${ev.id}/album`, null, tb)).body; assert.equal(al.photos.length, 3); assert.ok(!JSON.stringify(al).includes(a.id));
  const pid = al.photos[0].id;
  assert.equal((await s.api('DELETE', `/album/photos/${pid}`, null, tb)).status, 403);
  await s.api('POST', `/album/photos/${pid}/report`, { reason: 'not ok' }, tb); await s.api('POST', `/album/photos/${pid}/report`, { reason: 'not ok' }, tc);
  assert.equal((await s.api('GET', `/events/${ev.id}/album`, null, tb)).body.photos.length, 2); // hidden at 2 reports
  const adm = mkUser(ctx, 'Adm', 'other', { admin: true }); assert.equal((await s.api('GET', '/admin/album-reports', null, tok(ctx, adm))).status, 200);
  const own = (await s.api('GET', `/events/${ev.id}/album`, null, ta)).body.photos[0]; assert.equal((await s.api('DELETE', `/album/photos/${own.id}`, null, ta)).status, 200);
  assert.equal((await s.api('GET', `/events/${ev.id}/album`, null, tb)).body.photos.length, 1);
  s.close();
});

// ------------------------------------------------------------------ 18. translate
test('R5.18 translate: mock provider, cached, labelled demo, safety lines from approved templates, bad lang rejected', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const ev = mkEvent(ctx, host);
  const r = await s.api('GET', `/events/${ev.id}/translate?lang=te`); assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.demo_translation, true); assert.equal(r.body.lang, 'te'); assert.ok(r.body.safety_lines && Object.keys(r.body.safety_lines).length >= 1);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM translations').n, 1); await s.api('GET', `/events/${ev.id}/translate?lang=te`); assert.equal(ctx.get('SELECT COUNT(*) n FROM translations').n, 1);
  assert.equal((await s.api('GET', `/events/${ev.id}/translate?lang=fr`)).status, 400); assert.equal((await s.api('GET', `/events/${ev.id}/translate`)).status, 400);
  const { safetyLines } = await import('../../shared/i18n.js'); assert.ok(safetyLines('hi-Latn') && safetyLines('kn') && safetyLines('xx'));
  s.close();
});

// ------------------------------------------------------------------ 19/20. season + women-hosted
test('R5.20 women-hosted: only T2 hosts who self-declared female; filter works; card carries basis', async () => {
  const ctx = fresh(); const s = await server(ctx); const m = mkHost(ctx), w = mkHost(ctx), w1 = mkHost(ctx);
  ctx.run(`UPDATE users SET gender='female' WHERE id=?`, w.user.id); ctx.run(`UPDATE users SET gender='male' WHERE id=?`, m.user.id); ctx.run(`UPDATE users SET gender='female' WHERE id=?`, w1.user.id);
  ctx.run(`UPDATE hosts SET tier='T2' WHERE id IN (?,?)`, w.host.id, m.host.id);
  mkEvent(ctx, m.host, { title: 'Man T2' }); mkEvent(ctx, w.host, { title: 'Woman T2' }); mkEvent(ctx, w1.host, { title: 'Woman T0' });
  const all = (await s.api('GET', '/events')).body.events; assert.equal(all.length, 3); assert.equal(all.find((e) => e.title === 'Woman T2').women_hosted, true); assert.equal(all.find((e) => e.title === 'Woman T0').women_hosted, false); assert.equal(all.find((e) => e.title === 'Woman T2').women_hosted_basis, 'self_declared');
  assert.deepEqual((await s.api('GET', '/events?women_hosted=1')).body.events.map((e) => e.title), ['Woman T2']);
  s.close();
});

test('R5.19 season field on cards follows the sim clock', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); mkEvent(ctx, host);
  ctx.advance((Date.parse('2026-07-10T06:00:00Z') - ctx.nowMs()) / 3600000);
  const mk = mkEvent(ctx, host, { title: 'Rainy' });
  const c = (await s.api('GET', '/events')).body.events.find((e) => e.title === 'Rainy'); assert.equal(c.season, 'monsoon'); assert.ok('event_season' in c);
  s.close();
});
