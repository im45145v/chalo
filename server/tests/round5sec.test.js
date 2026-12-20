// Round 5 security hardening: image metadata stripping, size caps, visibility, request fulfilment, caps, invites, prefs, moderation, thanks, fuzz, crews+blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as L from '../lifecycle.js';
import { createSession } from '../session.js';
import { fresh, mkUser, mkHost, mkEvent, server, H } from './helpers.js';
import { makePng, makeJpeg, makeWebp, exifSeg, jpegSeg, pngChunk, webpChunk } from './img.js';
import { sanitizeJpeg, sanitizePng, sanitizeWebp } from '../imgsanitize.js';
import { lintDraft } from '../r5/lint.js';
import { validatePrefs } from '../routes.js';

const tok = (ctx, u) => { const t = crypto.randomBytes(12).toString('hex'); createSession(ctx, t, u.id); return t; };
const sure = (ctx, ev, u) => L.registerInterest(ctx, u, ev.id, { state: 'sure' });
const old = (ctx, u, days = 3) => { ctx.run('UPDATE users SET created_at=? WHERE id=?', new Date(ctx.nowMs() - days * 86400000).toISOString(), u.id); return u; };
const nu = (ctx, n, g = 'female', days = 3) => Array.from({ length: n }, () => old(ctx, mkUser(ctx, 'P', g), days));
const done = (ctx, host, users, o = {}) => {
  const ev = mkEvent(ctx, host, { min_seats: 1, ...o });
  for (const u of users) sure(ctx, ev, u);
  ctx.run(`UPDATE registrations SET state='attended' WHERE event_id=?`, ev.id);
  ctx.run(`UPDATE events SET status='completed' WHERE id=?`, ev.id);
  return L.getEvent(ctx, ev.id);
};
const withUploads = (ctx) => { ctx.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chalo-sec-')); return ctx; };
const post = (s, p, type, token, body) => fetch(s.base + p, { method: 'POST', headers: { 'content-type': type, authorization: 'Bearer ' + token }, body }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null), headers: r.headers }));
const site = (s) => s.base.replace('/api', '');
const has = (buf, str) => buf.includes(Buffer.from(str));

// ------------------------------------------------------------------ 1. image metadata stripping
test('SEC1a sanitisers: JPEG drops EXIF/XMP/IPTC/COM/ICC and trailing bytes, keeps JFIF + image segments; malformed is rejected', () => {
  const xmp = jpegSeg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>author=Priya</x:xmpmeta>'));
  const iptc = jpegSeg(0xed, Buffer.from('Photoshop 3.0\0city=Bengaluru'));
  const icc = jpegSeg(0xe2, Buffer.from('ICC_PROFILE\0\0\0secret-camera-serial'));
  const com = jpegSeg(0xfe, Buffer.from('shot on phone 9845012345'));
  const src = makeJpeg({ segments: [exifSeg(), xmp, iptc, icc, com], trailer: Buffer.from('HIDDEN-TRAILER-DATA') });
  assert.ok(has(src, 'GPSLatitude'));
  const out = sanitizeJpeg(src);
  for (const needle of ['GPSLatitude', 'Exif', 'xmpmeta', 'Photoshop', 'ICC_PROFILE', 'phone 98450', 'HIDDEN-TRAILER']) assert.ok(!has(out, needle), needle);
  assert.ok(has(out, 'JFIF')); assert.deepEqual([...out.subarray(0, 2)], [0xff, 0xd8]); assert.deepEqual([...out.subarray(-2)], [0xff, 0xd9]);
  assert.ok(out.includes(Buffer.from([0xff, 0xc0])) && out.includes(Buffer.from([0xff, 0xda])), 'SOF0 and SOS survive');
  assert.throws(() => sanitizeJpeg(src.subarray(0, src.length - 30)), /jpeg/); // truncated: no EOI/segments broken
  assert.throws(() => sanitizeJpeg(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff]), Buffer.alloc(8)])), /jpeg/);
});
test('SEC1b sanitisers: PNG keeps only rendering chunks (drops tEXt/iTXt/zTXt/eXIf/tIME + trailing); WebP drops EXIF/XMP and fixes RIFF size + VP8X flags', () => {
  const extra = [pngChunk('tEXt', Buffer.from('Comment\0GPS 12.97,77.59')), pngChunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x/>')), pngChunk('zTXt', Buffer.from('k\0\0abc')), pngChunk('eXIf', Buffer.from('MM\0*GPS')), pngChunk('tIME', Buffer.alloc(7)), pngChunk('gAMA', Buffer.alloc(4))];
  const src = Buffer.concat([makePng({ extra }), Buffer.from('TRAILING-SECRET')]);
  const out = sanitizePng(src);
  for (const n of ['tEXt', 'iTXt', 'zTXt', 'eXIf', 'tIME', 'GPS', 'TRAILING-SECRET']) assert.ok(!has(out, n), n);
  assert.ok(has(out, 'IHDR') && has(out, 'IDAT') && has(out, 'IEND') && has(out, 'gAMA'));
  const badCrc = Buffer.from(src); badCrc[40] ^= 0xff; assert.throws(() => sanitizePng(badCrc), /png/);
  const w = makeWebp({ vp8xFlags: 0x2c, extra: [webpChunk('EXIF', Buffer.from('Exif\0\0GPSLatitude')), webpChunk('XMP ', Buffer.from('<x:xmpmeta/>')), webpChunk('ICCP', Buffer.from('profile'))] });
  assert.ok(has(w, 'GPSLatitude'));
  const wo = sanitizeWebp(w);
  for (const n of ['EXIF', 'XMP ', 'ICCP', 'GPSLatitude']) assert.ok(!has(wo, n), n);
  assert.equal(wo.readUInt32LE(4), wo.length - 8, 'RIFF size matches'); assert.equal(wo[20] & 0x2c, 0, 'ICC/EXIF/XMP flags cleared'); assert.ok(has(wo, 'VP8 '));
  assert.throws(() => sanitizeWebp(Buffer.from('RIFF\x04\0\0\0WEBPxxxxxxxx')), /webp/);
});
test('SEC1c uploads (host + album) are re-written: GPS APP1 is not in the served bytes, image still decodes; /uploads headers; hidden/deleted urls 404; hidden photos keep counting', async () => {
  const ctx = withUploads(fresh()); const s = await server(ctx); const { host, user: hu } = mkHost(ctx); const ht = tok(ctx, hu);
  const jpg = makeJpeg({ segments: [exifSeg()], pad: 32 });
  const up = await post(s, '/host/uploads', 'image/jpeg', ht, jpg); assert.equal(up.status, 201);
  let served = await fetch(site(s) + up.body.url); const bytes = Buffer.from(await served.arrayBuffer());
  assert.equal(served.status, 200); assert.ok(!has(bytes, 'GPSLatitude') && !has(bytes, 'Exif')); assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff]); assert.deepEqual([...bytes.subarray(-2)], [0xff, 0xd9]);
  assert.equal(served.headers.get('cache-control'), 'public, max-age=3600'); assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(up.body.bytes, bytes.length, 'recorded size is the sanitised size');
  assert.equal((await post(s, '/host/uploads', 'image/jpeg', ht, jpg.subarray(0, 40))).status, 415);
  assert.equal((await post(s, '/host/uploads', 'image/png', ht, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]))).status, 415);
  // album
  const [a, b, c] = nu(ctx, 3); const ev = done(ctx, host, [a, b, c]); const [ta, tb, tc] = [a, b, c].map((u) => tok(ctx, u));
  const alb = await post(s, `/events/${ev.id}/album`, 'image/png', ta, makePng({ extra: [pngChunk('tEXt', Buffer.from('GPS=1,2'))], pad: 16 })); assert.equal(alb.status, 201);
  const pbytes = Buffer.from(await (await fetch(site(s) + alb.body.photo.url)).arrayBuffer()); assert.ok(!has(pbytes, 'tEXt') && !has(pbytes, 'GPS=1,2'));
  const pid = alb.body.photo.id; const file = path.join(ctx.uploadDir, path.basename(alb.body.photo.url));
  await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tb); const r2 = await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tc);
  assert.equal(r2.body.auto_hidden, true);
  assert.equal((await fetch(site(s) + alb.body.photo.url)).status, 404, 'hidden url 404s immediately'); assert.ok(fs.existsSync(file), 'file kept for a possible restore');
  // hidden photos still count toward the per-user limit and the quota
  await post(s, `/events/${ev.id}/album`, 'image/png', ta, makePng({ seed: 1 })); await post(s, `/events/${ev.id}/album`, 'image/png', ta, makePng({ seed: 2 }));
  assert.equal((await post(s, `/events/${ev.id}/album`, 'image/png', ta, makePng({ seed: 3 }))).status, 409);
  assert.ok(ctx.get('SELECT COUNT(*) n FROM media WHERE url=?', alb.body.photo.url).n === 1);
  // deleting makes the url 404 as well
  assert.equal((await s.api('DELETE', `/album/photos/${pid}`, null, ta)).status, 200); assert.equal((await fetch(site(s) + alb.body.photo.url)).status, 404);
  s.close();
});

// ------------------------------------------------------------------ 2. text caps
test('SEC2 lint/import-text: oversized input rejected before processing (413), pathological input is fast, field caps, global JSON caps', async () => {
  const ctx = fresh(); const s = await server(ctx); const { user: hu } = mkHost(ctx); const ht = tok(ctx, hu);
  const big = await s.api('POST', '/host/events/lint', { draft: { description: 'a'.repeat(20001) } }, ht); assert.equal(big.status, 413);
  assert.equal((await s.api('POST', '/host/events/lint', { draft: { description: 'a'.repeat(5001) } }, ht)).status, 413, 'field cap');
  assert.equal((await s.api('POST', '/host/events/lint', { draft: { description: 'a'.repeat(4000), what_to_bring: 'b'.repeat(4000), rain_plan: 'c'.repeat(4000), meeting_point: 'd'.repeat(4000), venue_name: 'e'.repeat(4500) } }, ht)).status, 413, 'total cap');
  assert.equal((await s.api('POST', '/host/events/lint', { draft: [1, 2] }, ht)).status, 400);
  assert.equal((await s.api('POST', '/host/events/lint', { draft: { itinerary: Array.from({ length: 900 }, () => ({ time: '1', text: 'x' })) } }, ht)).status, 413, 'too many nodes');
  assert.equal((await s.api('POST', '/host/events/import-text', { text: 'x'.repeat(6001) }, ht)).status, 413);
  for (const text of ['1 '.repeat(2400), 'night trek '.repeat(400), 'a'.repeat(4900) + ' ' + ' '.repeat(90), '12:'.repeat(1600), 'beer 18+ '.repeat(500)]) {
    const t = Date.now(); const r = await s.api('POST', '/host/events/lint', { draft: { description: text.slice(0, 4900), what_to_bring: text.slice(0, 4900), rain_plan: text.slice(0, 4900), meeting_point: text.slice(0, 4900) } }, ht);
    assert.equal(r.status, 200); assert.ok(Date.now() - t < 1500, 'lint of max-size text stays fast');
    const t2 = Date.now(); await s.api('POST', '/host/events/import-text', { text: text.slice(0, 6000) }, ht); assert.ok(Date.now() - t2 < 1500, 'import-text stays fast');
  }
  const t0 = Date.now(); lintDraft({ description: ('night trek kids beer '.repeat(1200)).slice(0, 5000), title: 'x'.repeat(5000) }); assert.ok(Date.now() - t0 < 200);
  // global caps on every JSON endpoint
  assert.equal((await s.api('POST', '/requests', { title: 'x'.repeat(10001) }, tok(ctx, mkUser(ctx)))).status, 413);
  assert.equal((await s.api('POST', '/requests', { title: 'ok title', note: { a: 'y'.repeat(21000) } }, tok(ctx, mkUser(ctx)))).status, 413);
  assert.equal((await s.api('POST', '/requests', { title: 'ok title', note: JSON.parse('{"a":'.repeat(20).replace(/\{"a":/g, '[') + '1' + ']'.repeat(20)) }, tok(ctx, mkUser(ctx)))).status, 400, 'depth cap');
  s.close();
});

// ------------------------------------------------------------------ 3/4. familiar-faces is covered in round5.test.js (R5.6); visibility crawl
test('SEC4 anonymous / non-follower crawl of every public GET never leaks early-access or unlisted events (title, slug, id)', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx, 'ea-host'); const th = tok(ctx, hu);
  const [fol, stranger] = nu(ctx, 2); ctx.run('INSERT INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', host.id, fol.id, ctx.nowISO());
  ctx.run(`INSERT INTO communities(id,slug,name,kind,city_id,created_at) VALUES ('c1','tech-park','Tech Park','tech_park','blr',?)`, ctx.nowISO());
  const mk = (title, extra = {}) => mkEvent(ctx, host, { title, community_ids: JSON.stringify(['tech-park']), collection: JSON.stringify(['diwali', 'monsoon']), ...extra });
  const ea = mk('ZZEARLYTITLE', { early_access_until: new Date(ctx.nowMs() + 20 * H).toISOString() }); const un = mk('ZZUNLISTEDTITLE', { visibility: 'unlisted' }); const pub = mk('PUBLICOK');
  const sr = ctx.run(`INSERT INTO event_series(id,host_id,title,freq,count,created_at) VALUES ('s1',?,'ZZEARLYSERIES','weekly',2,?)`, host.id, ctx.nowISO());
  const se = mk('ZZSERIESEA', { series_id: 's1', series_index: 1, early_access_until: new Date(ctx.nowMs() + 20 * H).toISOString() });
  // request fulfilled by the early-access event
  const rq = old(ctx, mkUser(ctx)); const rid = (await s.api('POST', '/requests', { title: 'Need pottery', category: 'craft', city_id: 'blr' }, tok(ctx, rq))).body.request.id;
  ctx.run(`UPDATE plan_requests SET status='fulfilled', fulfilled_event_id=?, fulfilled_by_host=? WHERE id=?`, ea.id, host.id, rid);
  const secrets = [ea, un, se].flatMap((e) => [e.title, e.slug, e.id, e.share_token]).concat(['ZZEARLYSERIES']);
  const paths = ['/events', '/events?q=ZZ', '/events?nl=zz', '/hosts/ea-host', '/series/s1', '/requests', '/requests?city=blr', '/communities', '/communities/tech-park', '/shelves?include_empty=1', '/cities', ...[ea, un, se].flatMap((e) => [`/events/${e.id}`, `/events/${e.slug}`, `/events/${e.id}/card`, `/events/${e.id}/translate?lang=te`, `/events/${e.id}/album`, `/events/${e.slug}/share`])];
  for (const [who, t] of [['anonymous', null], ['stranger', tok(ctx, stranger)]]) {
    for (const p of paths) {
      const r = await fetch(s.base + p, { headers: t ? { authorization: 'Bearer ' + t } : {} }); const txt = await r.text();
      for (const x of secrets) assert.ok(!txt.includes(x), `${who} GET ${p} leaked ${x}`);
    }
    const og = await fetch(site(s) + `/og/${ea.slug}.svg`); assert.ok(!(await og.text()).includes('ZZEARLYTITLE'));
  }
  // follower sees the early-access event; public one is visible to all
  const fr = await fetch(s.base + `/events/${ea.id}`, { headers: { authorization: 'Bearer ' + tok(ctx, fol) } }); assert.equal(fr.status, 200);
  assert.ok((await s.api('GET', '/hosts/ea-host', null, tok(ctx, fol))).body.upcoming.some((e) => e.id === ea.id));
  assert.ok((await s.api('GET', '/hosts/ea-host')).body.upcoming.some((e) => e.id === pub.id));
  assert.equal((await s.api('GET', '/communities/tech-park')).body.community.upcoming_count, 1, 'counts exclude hidden plans');
  assert.equal((await s.api('POST', '/series/s1/hold', { count: 1 }, tok(ctx, stranger))).status < 500, true);
  s.close();
});

// ------------------------------------------------------------------ 5. requests
const RB = { title: 'Pottery after work', category: 'craft', city_id: 'blr', area: 'Indiranagar' };
test('SEC5 request fulfilment: verified hosts only, locked fields until published, auto-reopen after 7 days, notification text from the request', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); const { host: h2, user: u2 } = mkHost(ctx), t2 = tok(ctx, u2);
  const [a, b] = nu(ctx, 2); const ta = tok(ctx, a), tb = tok(ctx, b);
  const id = (await s.api('POST', '/requests', RB, ta)).body.request.id; await s.api('POST', `/requests/${id}/plusone`, {}, tb);
  const start = new Date(ctx.nowMs() + 300 * H).toISOString();
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: start }, th)).body.error.code, 'HOST_NOT_VERIFIED');
  ctx.run(`UPDATE hosts SET tier='T1' WHERE id IN (?,?)`, host.id, h2.id);
  const f = await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: start }, th); assert.equal(f.status, 201);
  assert.equal((await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: start, ends_at: { x: 1 } }, t2)).status < 500, true);
  for (const patch of [{ title: 'Free iPhone giveaway' }, { category: 'trek' }, { city_id: 'hyd' }]) {
    const r = await s.api('PATCH', `/host/events/${f.body.event.id}`, patch, th); assert.equal(r.status, 409, JSON.stringify(patch)); assert.equal(r.body.error.code, 'REQUEST_LOCKED');
  }
  assert.equal((await s.api('PATCH', `/host/events/${f.body.event.id}`, { description: 'Bring an apron', meeting_point: 'Studio', area: 'Indiranagar' }, th)).status, 200, 'other fields stay editable');
  // not published in 7 days: request goes back on the board and another host can take it
  ctx.advance(24 * 6); L.sweep(ctx); assert.equal(ctx.get('SELECT status FROM plan_requests WHERE id=?', id).status, 'fulfilled');
  ctx.advance(24 * 1.1); L.sweep(ctx); assert.equal(ctx.get('SELECT status FROM plan_requests WHERE id=?', id).status, 'open');
  assert.equal(ctx.get('SELECT source_request_id s FROM events WHERE id=?', f.body.event.id).s, null);
  const f2 = await s.api('POST', `/host/requests/${id}/fulfil`, { starts_at: new Date(ctx.nowMs() + 300 * H).toISOString() }, t2); assert.equal(f2.status, 201);
  await s.api('PATCH', `/host/events/${f2.body.event.id}`, { meeting_point: 'Gate 1', area: 'Indiranagar' }, t2);
  assert.equal((await s.api('POST', `/host/events/${f2.body.event.id}/publish`, {}, t2)).status, 200);
  const n = ctx.all(`SELECT body FROM notifications WHERE user_id=? AND type='request_fulfilled'`, b.id); assert.equal(n.length, 1); assert.match(n[0].body, /^Pottery after work is now open/);
  await s.api('PATCH', `/host/events/${f2.body.event.id}`, { title: 'Totally different title' }, t2);
  assert.equal((await s.api('GET', '/requests?city=blr')).body.requests[0].fulfilled_event.title, 'Pottery after work', 'public text comes from the request');
  s.close();
});

// ------------------------------------------------------------------ 6. caps
test('SEC6 caps: same-again 1/day/host and 1/event, run-again 1/source, series draft cap, per-recipient daily nudge budget (transactional unaffected)', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); const [fan] = nu(ctx, 1);
  const prev = done(ctx, host, [fan]); ctx.run('INSERT INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', host.id, fan.id, ctx.nowISO());
  const e1 = mkEvent(ctx, host), e2 = mkEvent(ctx, host);
  assert.equal((await s.api('POST', `/host/events/${e1.id}/same-again`, {}, th)).status, 200);
  assert.equal((await s.api('POST', `/host/events/${e1.id}/same-again`, {}, th)).status, 409, 'one per event');
  const r2 = await s.api('POST', `/host/events/${e2.id}/same-again`, {}, th); assert.equal(r2.status, 429, 'one per day per host'); assert.equal(r2.body.error.code, 'BROADCAST_LIMIT');
  ctx.advance(25); assert.equal((await s.api('POST', `/host/events/${e2.id}/same-again`, {}, th)).status, 200);
  // run again: once per source event
  const when = (d) => new Date(ctx.nowMs() + d * 24 * H).toISOString();
  assert.equal((await s.api('POST', `/host/events/${prev.id}/run-again`, { starts_at: when(10) }, th)).status, 201);
  const dup = await s.api('POST', `/host/events/${prev.id}/run-again`, { starts_at: when(11) }, th); assert.equal(dup.status, 409); assert.equal(dup.body.error.code, 'RUN_AGAIN_EXISTS');
  // series draft cap
  const SB = (n) => ({ freq: 'weekly', count: n, title: 'Sketch', category: 'workshop', city_id: 'blr', area: 'Indiranagar', meeting_point: 'Garden', starts_at: when(20), duration_min: 90, min_seats: 2, max_seats: 8, price_paise: 0 });
  for (let i = 0; i < 2; i++) assert.equal((await s.api('POST', '/host/series', SB(8), th)).status, 201);
  assert.equal((await s.api('POST', '/host/series', SB(8), th)).status, 429, 'more than 20 open drafts'); 
  // notification budget
  const u = nu(ctx, 1)[0]; for (let i = 0; i < 8; i++) L.notify(ctx, u.id, 'same_again', 't', 'b', null);
  assert.equal(ctx.get(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type='same_again'`, u.id).n, L.DAILY_NUDGE_BUDGET);
  L.notify(ctx, u.id, 'payment_received', 'tx', 'b', null); assert.equal(ctx.get(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type='payment_received'`, u.id).n, 1, 'transactional unaffected');
  ctx.advance(25); L.notify(ctx, u.id, 'same_again', 't', 'b', null); assert.equal(ctx.get(`SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type='same_again'`, u.id).n, L.DAILY_NUDGE_BUDGET + 1);
  s.close();
});

// ------------------------------------------------------------------ 7. invites
test('SEC7 invite tokens: url never embeds share_token, inv alone opens that one event until redeemed/expired, card never leaks share_token', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); const [a, g] = nu(ctx, 2); const ta = tok(ctx, a);
  const ev = mkEvent(ctx, host), other = mkEvent(ctx, host); sure(ctx, ev, a); ctx.run(`UPDATE events SET visibility='unlisted' WHERE id IN (?,?)`, ev.id, other.id);
  const inv = (await s.api('POST', `/events/${ev.id}/invite-friend`, {}, ta)).body;
  assert.ok(!inv.url.includes(ev.share_token) && !/[?&]t=/.test(inv.url));
  assert.equal((await s.api('GET', `/events/${ev.id}`)).status, 404);
  assert.equal((await s.api('GET', `/events/${ev.id}?inv=${inv.token}`)).status, 200, 'inv token alone grants view');
  assert.equal((await s.api('GET', `/events/${other.id}?inv=${inv.token}`)).status, 404, 'but only of its own event');
  // card: a registered member gets no share_token; staff do
  const card = JSON.stringify((await s.api('GET', `/events/${ev.id}/card`, null, ta)).body); assert.ok(!card.includes(ev.share_token));
  assert.ok(!JSON.stringify((await s.api('GET', `/events/${ev.id}/card?inv=${inv.token}`)).body).includes(ev.share_token));
  assert.ok(JSON.stringify((await s.api('GET', `/events/${ev.id}/card`, null, th)).body).includes(ev.share_token), 'staff can still share');
  // redeemed token grants nothing to anyone else
  const tg = tok(ctx, g); assert.equal((await s.api('POST', `/events/${ev.id}/interest`, { state: 'maybe', invite_token: inv.token }, tg)).body.invite.applied, true);
  assert.equal((await s.api('GET', `/events/${ev.id}?inv=${inv.token}`)).status, 404, 'redeemed token is dead for strangers');
  // expiry
  const [b] = nu(ctx, 1); const ev2 = mkEvent(ctx, host); sure(ctx, ev2, b); ctx.run(`UPDATE events SET visibility='unlisted' WHERE id=?`, ev2.id); const inv2 = (await s.api('POST', `/events/${ev2.id}/invite-friend`, {}, tok(ctx, b))).body;
  assert.equal((await s.api('GET', `/events/${ev2.id}?inv=${inv2.token}`)).status, 200); ctx.advance(24 * 15);
  ctx.run('UPDATE events SET starts_at=?, ends_at=?, decision_deadline=? WHERE id=?', new Date(ctx.nowMs() + 100 * H).toISOString(), new Date(ctx.nowMs() + 103 * H).toISOString(), new Date(ctx.nowMs() + 52 * H).toISOString(), ev2.id);
  assert.equal((await s.api('GET', `/events/${ev2.id}?inv=${inv2.token}`)).status, 404, 'expired token grants nothing');
  s.close();
});

// ------------------------------------------------------------------ 8. prefs
test('SEC8 PATCH /me prefs: whitelisted keys, booleans/enums only, <= 2KB', async () => {
  const ctx = fresh(); const s = await server(ctx); const u = mkUser(ctx), t = tok(ctx, u);
  assert.equal((await s.api('PATCH', '/me', { prefs: { hide_familiar: true, accept_thanks: false, locale: 'te', notify_radius: 10 } }, t)).status, 200);
  for (const bad of [{ evil: 'x' }, { hide_familiar: 'yes' }, { locale: 'klingon' }, { notify_radius: 5000 }, { hide_familiar: { a: 1 } }, { __proto__x: 1 }, { blob: 'x'.repeat(100) }, [1], 'str']) assert.equal((await s.api('PATCH', '/me', { prefs: bad }, t)).status, 400, JSON.stringify(bad));
  assert.equal((await s.api('PATCH', '/me', { prefs: { channels: { whatsapp: false } } }, t)).status, 200);
  assert.equal((await s.api('PATCH', '/me', { prefs: { channels: { whatsapp: 'x' } } }, t)).status, 400);
  assert.equal((await s.api('PATCH', '/me', { prefs: { locale: 'x'.repeat(3000) } }, t)).status, 413);
  assert.throws(() => validatePrefs({ constructor: 1 }));
  assert.equal(ctx.get('SELECT prefs FROM users WHERE id=?', u.id).prefs.includes('evil'), false);
  s.close();
});

// ------------------------------------------------------------------ 9. album + request moderation
test('SEC9 album moderation: >=2 distinct attended reporters with day-old accounts; owner can appeal; admin restore; restored photo is not instantly re-hidden', async () => {
  const ctx = withUploads(fresh()); const s = await server(ctx); const { host } = mkHost(ctx); const adm = mkUser(ctx, 'Adm', 'other', { admin: true });
  const [a, b, c] = nu(ctx, 3); const [fresh1] = nu(ctx, 1, 'female', 0); const outsider = old(ctx, mkUser(ctx));
  const ev = done(ctx, host, [a, b, c, fresh1]); const [ta, tb, tc, tf, to, tadm] = [a, b, c, fresh1, outsider, adm].map((u) => tok(ctx, u));
  const pid = (await post(s, `/events/${ev.id}/album`, 'image/png', ta, makePng())).body.photo.id;
  await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tb);
  assert.equal((await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tb)).body.auto_hidden, false, 'same account twice is one report');
  assert.equal((await s.api('POST', `/album/photos/${pid}/report`, {}, to)).status, 404, 'non-attendees cannot report');
  assert.equal((await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tf)).body.auto_hidden, false, 'brand-new account does not count');
  assert.equal((await s.api('POST', `/album/photos/${pid}/report`, { reason: { a: 1 } }, tc)).status, 400);
  assert.equal((await s.api('POST', `/album/photos/${pid}/report`, { reason: 'x' }, tc)).body.auto_hidden, true);
  const mine = (await s.api('GET', `/events/${ev.id}/album`, null, ta)).body; assert.equal(mine.my_hidden.length, 1); assert.equal(mine.photos.length, 0);
  assert.equal((await s.api('POST', `/album/photos/${pid}/appeal`, {}, tb)).status, 404, 'only the owner appeals'); assert.equal((await s.api('POST', `/album/photos/${pid}/appeal`, {}, ta)).status, 200);
  assert.equal((await s.api('GET', '/admin/album-reports', null, tadm)).body.photos[0].appealed, 1);
  assert.equal((await s.api('POST', `/admin/album-photos/${pid}/restore`, {}, ta)).status, 403);
  assert.equal((await s.api('POST', `/admin/album-photos/${pid}/restore`, {}, tadm)).status, 200);
  assert.equal((await s.api('GET', `/events/${ev.id}/album`, null, ta)).body.photos.length, 1, 'visible again');
  assert.equal(ctx.get('SELECT hidden FROM album_photos WHERE id=?', pid).hidden, 0);
  s.close();
});
test('SEC9b request reports: only day-old distinct accounts count toward auto-hide', async () => {
  const ctx = fresh(); const s = await server(ctx); const a = old(ctx, mkUser(ctx)); const id = (await s.api('POST', '/requests', RB, tok(ctx, a))).body.request.id;
  for (const u of nu(ctx, 5, 'female', 0)) await s.api('POST', `/requests/${id}/report`, { reason: 'spam' }, tok(ctx, u));
  assert.equal(ctx.get('SELECT hidden FROM plan_requests WHERE id=?', id).hidden, 0, 'throwaway accounts cannot brigade');
  const olds = nu(ctx, 3); for (const u of olds) await s.api('POST', `/requests/${id}/report`, { reason: 'spam' }, tok(ctx, u));
  assert.equal(ctx.get('SELECT hidden FROM plan_requests WHERE id=?', id).hidden, 1);
  s.close();
});

// ------------------------------------------------------------------ 10. thanks
test('SEC10 thanks: opt-out pref, per-sender daily cap, blocked pairs (anonymous too, host too)', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host, user: hu } = mkHost(ctx);
  const users = nu(ctx, 14); const [a, b, c, ...rest] = users; const ev = done(ctx, host, users); const ta = tok(ctx, a);
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'chai', to_user_id: b.id }, ta)).status, 201);
  assert.equal(ctx.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type=?', b.id, 'thanks').n, 1);
  await s.api('PATCH', '/me', { prefs: { accept_thanks: false } }, tok(ctx, c));
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'chai', to_user_id: c.id }, ta)).status, 201, 'silent: sender cannot tell');
  assert.equal(ctx.get('SELECT COUNT(*) n FROM thanks WHERE to_user=?', c.id).n, 0); assert.equal(ctx.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND type=?', c.id, 'thanks').n, 0);
  // blocked: even anonymous (reveal:false) thanks are refused using the real sender id
  ctx.run('INSERT INTO blocks VALUES (?,?,?)', rest[0].id, a.id, ctx.nowISO());
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'chai', to_user_id: rest[0].id, reveal: false }, ta)).status, 403);
  ctx.run('INSERT INTO blocks VALUES (?,?,?)', hu.id, a.id, ctx.nowISO());
  assert.equal((await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'chai', host: true }, ta)).status, 403);
  // daily cap
  let last = 201; let sent = 0; for (const u of rest.slice(1)) { last = (await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'haldi', to_user_id: u.id }, ta)).status; if (last === 201) sent++; }
  assert.ok(sent <= 10); const lim = await s.api('POST', `/events/${ev.id}/thanks`, { sticker: 'rangoli', to_user_id: users[13].id }, ta); assert.equal(lim.status === 429 || sent < 10, true);
  // thanks from someone who later got blocked by the recipient are not counted
  const t0 = (await s.api('GET', '/me/thanks', null, tok(ctx, b))).body.total; ctx.run('INSERT INTO blocks VALUES (?,?,?)', b.id, a.id, ctx.nowISO());
  assert.equal((await s.api('GET', '/me/thanks', null, tok(ctx, b))).body.total, t0 - 1);
  s.close();
});

// ------------------------------------------------------------------ 11. fuzz
test('SEC11 fuzz: objects/arrays/huge numbers/null/wrong types on every r5 endpoint never produce a 5xx', async () => {
  const ctx = withUploads(fresh()); const s = await server(ctx); const { host, user: hu } = mkHost(ctx), th = tok(ctx, hu); ctx.run(`UPDATE hosts SET tier='T1' WHERE id=?`, host.id);
  const adm = mkUser(ctx, 'Adm', 'other', { admin: true }), tadm = tok(ctx, adm); const [a, b, c] = nu(ctx, 3); const ta = tok(ctx, a);
  const ev = done(ctx, host, [a, b, c]); const live = mkEvent(ctx, host); sure(ctx, live, a);
  const rid = (await s.api('POST', '/requests', RB, ta)).body.request.id;
  ctx.run(`INSERT INTO event_series(id,host_id,title,freq,count,created_at) VALUES ('s1',?,'S','weekly',2,?)`, host.id, ctx.nowISO());
  const crewId = 'crew1'; ctx.run(`INSERT INTO crews(id,name,created_at) VALUES (?,?,?)`, crewId, 'Crew', ctx.nowISO()); for (const u of [a, b, c]) ctx.run(`INSERT INTO crew_members(crew_id,user_id,state,invited_at) VALUES (?,?,'member',?)`, crewId, u.id, ctx.nowISO());
  const tpl = (await s.api('POST', `/host/events/${ev.id}/save-template`, { name: 'T' }, th)).body.template.id;
  const weird = [null, [], {}, [1, 2], 'str', 12345678901234567890, -1e308, { a: { b: [1] } }, true, '', 'x'.repeat(50), { __proto__: { x: 1 } }, NaN];
  const fields = ['title', 'category', 'city_id', 'area', 'note', 'lat', 'lng', 'radius_km', 'when_window', 'max_price', 'starts_at', 'ends_at', 'count', 'freq', 'duration_min', 'text', 'draft', 'reason', 'name', 'sticker', 'to_user_id', 'host', 'event_id', 'broadcasts', 'first_look', 'early_access', 'publish', 'prefs', 'hide_familiar', 'invite_token', 'min_seats', 'max_seats', 'price_paise'];
  const routes = [['POST', '/requests', ta], ['POST', `/requests/${rid}/plusone`, ta], ['POST', `/requests/${rid}/report`, ta], ['POST', `/requests/${rid}/accept`, ta], ['POST', `/host/requests/${rid}/fulfil`, th],
    ['POST', '/host/series', th], ['POST', '/series/s1/hold', ta], ['POST', `/host/events/${ev.id}/run-again`, th], ['POST', `/host/events/${ev.id}/save-template`, th], ['POST', `/host/templates/${tpl}/create-event`, th],
    ['POST', `/host/events/${live.id}/same-again`, th], ['POST', '/hosts/' + host.handle + '/follow/preferences', ta], ['POST', '/host/events/import-text', th], ['POST', '/host/events/lint', th],
    ['POST', `/events/${ev.id}/thanks`, ta], ['POST', `/events/${live.id}/invite-friend`, ta], ['POST', `/events/${live.id}/interest`, ta], ['PATCH', '/me', ta], ['PATCH', `/crews/${crewId}`, ta], ['POST', `/crews/${crewId}/propose-plan`, ta],
    ['POST', `/crews/${crewId}/invite-to-event`, ta], ['POST', `/crews/${crewId}/accept`, ta], ['POST', '/host/events', th], ['PATCH', `/host/events/${live.id}`, th], ['POST', `/admin/requests/${rid}/hide`, tadm]];
  let n = 0;
  for (const [m, p, t] of routes) {
    const bodies = [...weird.map((w) => w), ...fields.flatMap((f) => weird.slice(0, 9).map((w) => ({ [f]: w }))), { draft: { description: weird[7], itinerary: weird[3] } }];
    for (const body of bodies) {
      const r = await fetch(s.base + p, { method: m, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: typeof body === 'string' ? JSON.stringify(body) : JSON.stringify(body, (k, v) => (typeof v === 'number' && !isFinite(v) ? null : v)) });
      n++; assert.ok(r.status < 500, `${m} ${p} body=${JSON.stringify(body)?.slice(0, 80)} -> ${r.status} ${(await r.text()).slice(0, 120)}`);
    }
  }
  for (const q of ['/events?nl=' + 'x'.repeat(500), '/requests?city[]=a&category[a]=b&area[]=x', '/communities?city[a]=b&kind[]=x', '/shelves?city[]=x', '/events/' + ev.id + '/translate?lang[]=te', '/rooms/x/catchup?after[]=1', '/series/s1?x[]=1']) { const r = await fetch(s.base + q, { headers: { authorization: 'Bearer ' + ta } }); assert.ok(r.status < 500, q + ' -> ' + r.status); }
  const al = await post(s, `/events/${ev.id}/album`, 'image/png', ta, Buffer.alloc(5)); assert.ok(al.status < 500);
  assert.ok((await post(s, `/events/${ev.id}/album`, 'application/json', ta, '{}')).status < 500);
  assert.ok(n > 500);
  s.close();
});

// ------------------------------------------------------------------ 12. crews + blocks
test('SEC12 crew + block: blocked members vanish from each other, messages hidden both ways (future ones for the blocked), block prevents invites, crew event invites limited per week', async () => {
  const ctx = fresh(); const s = await server(ctx); const { host } = mkHost(ctx); const [a, b, c, d] = nu(ctx, 4);
  const ev = done(ctx, host, [a, b, c, d]); const crewId = 'cr1'; ctx.run(`INSERT INTO crews(id,name,source_event_id,created_at) VALUES (?,?,?,?)`, crewId, 'Crew', ev.id, ctx.nowISO()); for (const u of [a, b, c]) ctx.run(`INSERT INTO crew_members(crew_id,user_id,state,invited_at) VALUES (?,?,'invited',?)`, crewId, u.id, ctx.nowISO());
  const [ta, tb, tc] = [a, b, c].map((u) => tok(ctx, u));
  for (const u of [a, b, c]) assert.equal((await s.api('POST', `/crews/${crewId}/accept`, {}, tok(ctx, u))).status < 300, true);
  const room = ctx.get('SELECT id FROM chat_rooms WHERE crew_id=?', crewId).id;
  await s.api('POST', `/rooms/${room}/messages`, { body: 'hello from A before' }, ta); await s.api('POST', `/rooms/${room}/messages`, { body: 'hello from B before' }, tb);
  ctx.advance(0.01); assert.equal((await s.api('POST', '/blocks', { user_id: a.id }, tb)).status < 300, true); ctx.advance(0.01);
  await s.api('POST', `/rooms/${room}/messages`, { body: 'A after block' }, ta); await s.api('POST', `/rooms/${room}/messages`, { body: 'C after block' }, tc); await s.api('POST', `/rooms/${room}/messages`, { body: 'B after block' }, tb);
  const bodies = (r) => r.body.messages.map((m) => m.body).join('|');
  const seenByB = bodies(await s.api('GET', `/rooms/${room}/messages`, null, tb)); assert.ok(!seenByB.includes('hello from A') && !seenByB.includes('A after block') && seenByB.includes('C after block'), seenByB);
  const seenByA = bodies(await s.api('GET', `/rooms/${room}/messages`, null, ta)); assert.ok(seenByA.includes('hello from B before'), 'past messages stay'); assert.ok(!seenByA.includes('B after block'), 'blocker\'s future messages are hidden from the blocked'); assert.ok(seenByA.includes('C after block'));
  const members = async (tk) => (await s.api('GET', '/me/crews', null, tk)).body.crews[0].members.length;
  assert.equal(await members(tb), 2, 'B no longer sees A'); assert.equal(await members(ta), 2, 'A no longer sees B'); assert.equal(await members(tc), 3);
  const rooms = (await s.api('GET', '/rooms', null, tb)).body; const crewRoom = (rooms.rooms || rooms).find((r) => r.id === room); assert.ok(!(crewRoom.last_message?.body || '').includes('A after block'));
  // block prevents (re)joining and new crew offers between the pair
  const ev3 = done(ctx, host, [a, b, d]); const { computeCliques } = await import('../r5/crews.js');
  for (const [x, y] of [[a, b], [b, a], [a, d], [d, a], [b, d], [d, b]]) ctx.run('INSERT OR IGNORE INTO would_meet_again VALUES (?,?,?,?)', ev3.id, x.id, y.id, ctx.nowISO());
  assert.equal(computeCliques(ctx, ev3.id).length, 0, 'a blocked pair never gets a crew offer');
  // invite-to-event limit
  const evs = [0, 1, 2].map(() => mkEvent(ctx, host)); const codes = [];
  for (const e of evs) codes.push((await s.api('POST', `/crews/${crewId}/invite-to-event`, { event_id: e.id }, tc)).status);
  assert.deepEqual(codes, [200, 200, 429]); ctx.advance(24 * 8); assert.equal((await s.api('POST', `/crews/${crewId}/invite-to-event`, { event_id: evs[2].id }, tc)).status, 200);
  s.close();
});
