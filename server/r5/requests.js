// Plan Requests (demand board): people ask for a plan, others +1, verified hosts fulfil. No contact info, no auto-join.
import { err, uuid, jparse, maskField, stripUrls, roundCoord, DAY } from '../util.js';
import * as L from '../lifecycle.js';
import * as E from '../events.js';

export const REQUEST_TTL_DAYS = 30, WEEKLY_LIMIT = 3, HIDE_AT_REPORTS = 3, FULFIL_WINDOW_DAYS = 7, REPORTER_MIN_AGE_MS = 24 * 3600000;
const WINDOW_KINDS = ['weekend', 'weekday_evening', 'weekday', 'any', 'dates'];

const clean = (v, max, field, req) => {
  if (v == null || v === '') { if (req) throw err(400, 'VALIDATION', `${field} is required`); return null; }
  if (typeof v !== 'string' || v.length > max) throw err(400, 'VALIDATION', `${field} must be text up to ${max} characters`);
  return maskField(stripUrls(v).trim(), field).text;
};

export function validateRequest(ctx, user, b) {
  const title = clean(b.title, 100, 'title', true);
  if (title.length < 3) throw err(400, 'VALIDATION', 'title too short');
  if (b.category != null && !E.CATEGORIES.includes(b.category)) throw err(400, 'VALIDATION', `category must be one of ${E.CATEGORIES.join('|')}`);
  if (b.city_id != null && typeof b.city_id !== 'string') throw err(400, 'VALIDATION', 'city_id must be text');
  const city = b.city_id || user.city_id;
  if (!city || !ctx.get('SELECT 1 x FROM cities WHERE id=?', city)) throw err(400, 'VALIDATION', 'city_id is required');
  const o = { title, category: b.category || null, city_id: city, area: clean(b.area, 80, 'area'), note: clean(b.note, 300, 'note') };
  const num = (v, f) => { if (v != null && typeof v !== 'number' && typeof v !== 'string') throw err(400, 'VALIDATION', `${f} must be a number`); return v; };
  if (b.lat != null || b.lng != null) {
    const la = Number(num(b.lat, 'lat') ?? NaN), ln = Number(num(b.lng, 'lng') ?? NaN);
    if (!isFinite(la) || !isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw err(400, 'VALIDATION', 'lat and lng must both be valid numbers');
    o.lat = roundCoord(la); o.lng = roundCoord(ln);
    const rad = b.radius_km == null ? 5 : Number(num(b.radius_km, 'radius_km'));
    if (!isFinite(rad) || rad <= 0 || rad > 50) throw err(400, 'VALIDATION', 'radius_km must be between 0 and 50');
    o.radius_km = rad;
  }
  const w = b.when_window == null ? { kind: 'any' } : b.when_window;
  if (typeof w !== 'object' || Array.isArray(w) || !WINDOW_KINDS.includes(w.kind)) throw err(400, 'VALIDATION', `when_window.kind must be one of ${WINDOW_KINDS.join('|')}`);
  const win = { kind: w.kind };
  if (w.kind === 'dates') {
    const f = typeof w.from === 'string' ? Date.parse(w.from) : NaN, t = typeof w.to === 'string' ? Date.parse(w.to) : NaN;
    if (isNaN(f) || isNaN(t) || t < f) throw err(400, 'VALIDATION', 'when_window dates need valid from <= to');
    win.from = new Date(f).toISOString(); win.to = new Date(t).toISOString();
  }
  o.when_window = win;
  if (b.max_price != null && b.max_price !== '') {
    const mp = Number(num(b.max_price, 'max_price'));
    if (!isFinite(mp) || mp < 0 || mp > 100000) throw err(400, 'VALIDATION', 'max_price must be rupees between 0 and 100000');
    o.max_price_paise = Math.round(mp * 100);
  }
  return o;
}

export function createRequest(ctx, user, b, extra = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw err(400, 'VALIDATION', 'A JSON object is required');
  const o = validateRequest(ctx, user, b);
  const weekAgo = new Date(ctx.nowMs() - 7 * DAY).toISOString();
  const open = ctx.get(`SELECT COUNT(*) n FROM plan_requests WHERE user_id=? AND status='open' AND hidden=0 AND created_at>?`, user.id, weekAgo).n;
  if (open >= WEEKLY_LIMIT) throw err(429, 'REQUEST_LIMIT', `You can have ${WEEKLY_LIMIT} open requests per week. Withdraw or wait for one to be fulfilled.`);
  const id = uuid(), now = ctx.nowISO();
  ctx.run(`INSERT INTO plan_requests(id,user_id,title,category,city_id,area,lat,lng,radius_km,when_window,max_price_paise,note,crew_id,demo,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, user.id, o.title, o.category, o.city_id, o.area, o.lat ?? null, o.lng ?? null, o.radius_km ?? null, JSON.stringify(o.when_window), o.max_price_paise ?? null, o.note, extra.crew_id || null, extra.demo ? 1 : 0, now,
    new Date(ctx.nowMs() + REQUEST_TTL_DAYS * DAY).toISOString());
  ctx.run('INSERT INTO plan_request_plusones(request_id,user_id,created_at) VALUES (?,?,?)', id, user.id, now);
  return ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
}

export const plusCount = (ctx, id) => ctx.get('SELECT COUNT(*) n FROM plan_request_plusones WHERE request_id=?', id).n;
export function requestView(ctx, r, viewer) {
  const ev = r.fulfilled_event_id ? L.getEvent(ctx, r.fulfilled_event_id) : null;
  const pub = ev && !['draft', 'cancelled'].includes(ev.status);
  return { id: r.id, title: r.title, category: r.category, city_id: r.city_id, area: r.area, lat: r.lat, lng: r.lng, radius_km: r.radius_km, when_window: jparse(r.when_window, { kind: 'any' }),
    max_price_paise: r.max_price_paise, note: r.note, plus_count: plusCount(ctx, r.id), i_plusone: !!viewer && !!ctx.get('SELECT 1 x FROM plan_request_plusones WHERE request_id=? AND user_id=?', r.id, viewer.id),
    mine: !!viewer && viewer.id === r.user_id, status: r.status, expires_at: r.expires_at, created_at: r.created_at, crew: !!r.crew_id,
    fulfilled_event: pub && L.canView(ctx, ev, viewer || null, null) ? { id: ev.id, slug: ev.slug, title: r.title, starts_at: ev.starts_at } : null, demo: !!r.demo }; // fulfilled_event.title comes from the request, not the host-editable event title
}

export function listRequests(ctx, viewer, q = {}) {
  const conds = [`hidden=0`, `status IN ('open','fulfilled')`, 'expires_at>?'], vals = [ctx.nowISO()];
  if (q.city) { const c = ctx.get('SELECT id FROM cities WHERE id=? OR LOWER(name)=LOWER(?)', q.city, q.city); if (!c) throw err(400, 'VALIDATION', 'unknown city'); conds.push('city_id=?'); vals.push(c.id); }
  if (q.category) { conds.push('category=?'); vals.push(q.category); }
  if (q.area) { conds.push('LOWER(area) LIKE ?'); vals.push('%' + String(q.area).toLowerCase() + '%'); }
  if (q.status === 'open') conds.push(`status='open'`);
  const rows = ctx.all(`SELECT * FROM plan_requests WHERE ${conds.join(' AND ')}`, ...vals);
  const out = rows.map((r) => requestView(ctx, r, viewer)).sort((a, b) => b.plus_count - a.plus_count || b.created_at.localeCompare(a.created_at));
  return { requests: out, count: out.length };
}

export function plusOne(ctx, user, id) {
  const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
  if (!r || r.hidden) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
  if (r.status !== 'open' || r.expires_at <= ctx.nowISO()) throw err(409, 'REQUEST_NOT_OPEN', 'This request is closed');
  ctx.run('INSERT OR IGNORE INTO plan_request_plusones(request_id,user_id,created_at) VALUES (?,?,?)', id, user.id, ctx.nowISO());
  return requestView(ctx, r, user);
}
export function withdrawPlusOne(ctx, user, id) {
  const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
  if (!r) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
  ctx.run('DELETE FROM plan_request_plusones WHERE request_id=? AND user_id=?', id, user.id);
  return requestView(ctx, r, user);
}

export function reportRequest(ctx, user, id, reason) {
  const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
  if (!r || r.hidden) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
  if (r.user_id === user.id) throw err(400, 'SELF_REPORT', 'You cannot report your own request');
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 500) throw err(400, 'VALIDATION', 'reason required (max 500)');
  if (ctx.get('SELECT 1 x FROM plan_request_reports WHERE request_id=? AND reporter_id=?', id, user.id)) throw err(409, 'DUPLICATE_REPORT', 'You already reported this request.');
  ctx.run('INSERT INTO plan_request_reports(id,request_id,reporter_id,reason,created_at) VALUES (?,?,?,?,?)', uuid(), id, user.id, reason.trim(), ctx.nowISO());
  // only reports from distinct accounts at least a day old count toward auto-hiding (brigading protection)
  const n = ctx.get('SELECT COUNT(DISTINCT pr.reporter_id) n FROM plan_request_reports pr JOIN users u ON u.id=pr.reporter_id WHERE pr.request_id=? AND u.created_at<=? AND pr.reporter_id<>?', id, new Date(ctx.nowMs() - REPORTER_MIN_AGE_MS).toISOString(), r.user_id).n;
  let hidden = false;
  if (n >= HIDE_AT_REPORTS) { ctx.run('UPDATE plan_requests SET hidden=1 WHERE id=?', id); hidden = true; }
  return { ok: true, auto_hidden: hidden };
}

/** Host side: turn a request into a pre-filled DRAFT event. Nobody is joined; +1 people are told once it is published. */
export function fulfil(ctx, host, hostUser, id, b = {}) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw err(400, 'VALIDATION', 'A JSON object is required');
  if (!host.tier || host.tier === 'T0') throw err(403, 'HOST_NOT_VERIFIED', 'Only verified hosts (T1 or above) can take a request. Get verified first.');
  return L.tx(ctx, () => {
    const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
    if (!r || r.hidden) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
    if (r.status !== 'open' || r.expires_at <= ctx.nowISO()) throw err(409, 'REQUEST_NOT_OPEN', 'This request is no longer open');
    const starts = typeof b.starts_at === 'string' ? Date.parse(b.starts_at) : NaN;
    if (isNaN(starts)) throw err(400, 'VALIDATION', 'starts_at is required to turn a request into a plan');
    if (b.ends_at != null && b.ends_at !== '' && (typeof b.ends_at !== 'string' || isNaN(Date.parse(b.ends_at)))) throw err(400, 'VALIDATION', 'ends_at must be a valid date');
    const ends = b.ends_at ? new Date(Date.parse(b.ends_at)) : new Date(starts + 2 * 3600000);
    const n = plusCount(ctx, id);
    const body = {
      title: r.title, category: r.category || 'workshop', city_id: r.city_id, area: r.area || undefined, starts_at: new Date(starts).toISOString(),
      ends_at: ends.toISOString(),
      min_seats: b.min_seats ?? 4, max_seats: b.max_seats ?? Math.max(8, n + 2), price_paise: b.price_paise ?? (r.max_price_paise ?? 0),
      description: `Requested by people on Chalo (${n} interested).` + (r.note ? ' ' + r.note : ''),
    };
    if (r.lat != null) { body.lat = r.lat; body.lng = r.lng; }
    const { event, warnings } = E.createDraft(ctx, host, body, { source_request_id: id });
    ctx.run(`UPDATE plan_requests SET status='fulfilled', fulfilled_event_id=?, fulfilled_by_host=?, fulfilled_at=? WHERE id=?`, event.id, host.id, ctx.nowISO(), id);
    L.audit(ctx, hostUser.id, 'request.fulfil', 'request', id, { event_id: event.id });
    return { event, warnings, request: requestView(ctx, ctx.get('SELECT * FROM plan_requests WHERE id=?', id), null) };
  });
}

/** publish hook: tell every +1 user the plan exists. They must accept themselves. */
export function onPublish(ctx, ev) {
  if (!ev.source_request_id) return;
  const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', ev.source_request_id); if (!r || r.fulfilled_event_id !== ev.id) return;
  const hostUser = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
  for (const p of ctx.all('SELECT user_id FROM plan_request_plusones WHERE request_id=?', r.id)) {
    if (p.user_id === hostUser) continue;
    L.notify(ctx, p.user_id, 'request_fulfilled', 'A host made your plan', `${r.title} is now open. Tap to join as Maybe if you still want in.`, ev.id, { event_id: ev.id, request_id: r.id });
  }
}

/** The +1 person accepts: registers a Maybe through the normal flow. */
export function accept(ctx, user, id) {
  const r = ctx.get('SELECT * FROM plan_requests WHERE id=?', id);
  if (!r) throw err(404, 'REQUEST_NOT_FOUND', 'Request not found');
  if (!ctx.get('SELECT 1 x FROM plan_request_plusones WHERE request_id=? AND user_id=?', id, user.id)) throw err(403, 'NOT_PLUSONE', 'Only people who tapped +1 can accept');
  const ev = r.fulfilled_event_id ? L.getEvent(ctx, r.fulfilled_event_id) : null;
  if (!ev || ev.status === 'draft') throw err(409, 'NOT_PUBLISHED_YET', 'The host has not published the plan yet');
  return L.registerInterest(ctx, user, ev.id, { state: 'maybe', answers: { via_request: id } });
}

export function expireRequests(ctx) {
  let n = 0;
  // a fulfilment that is not published within the window goes back on the board (the draft stays the host's, but no longer blocks the request)
  const cutoff = new Date(ctx.nowMs() - FULFIL_WINDOW_DAYS * DAY).toISOString();
  for (const r of ctx.all(`SELECT * FROM plan_requests WHERE status='fulfilled' AND fulfilled_at IS NOT NULL AND fulfilled_at<=?`, cutoff)) {
    const ev = r.fulfilled_event_id ? L.getEvent(ctx, r.fulfilled_event_id) : null;
    if (ev && !['draft', 'cancelled'].includes(ev.status)) continue;
    ctx.run(`UPDATE plan_requests SET status='open', fulfilled_event_id=NULL, fulfilled_by_host=NULL, fulfilled_at=NULL WHERE id=?`, r.id);
    if (ev && ev.status === 'draft') ctx.run('UPDATE events SET source_request_id=NULL WHERE id=?', ev.id);
  }
  for (const r of ctx.all(`SELECT * FROM plan_requests WHERE status='open' AND expires_at<=?`, ctx.nowISO())) {
    ctx.run(`UPDATE plan_requests SET status='expired' WHERE id=?`, r.id); n++;
    L.notify(ctx, r.user_id, 'request_expired', 'Your plan request expired', `"${r.title}" got ${plusCount(ctx, r.id)} +1s but no host took it within ${REQUEST_TTL_DAYS} days. You can post it again.`, null, { request_id: r.id });
  }
  return n;
}
E.publishHooks.push(onPublish);

export function adminList(ctx, status) {
  const where = status === 'hidden' ? 'hidden=1' : status === 'reported' ? `id IN (SELECT request_id FROM plan_request_reports)` : `status='open' AND hidden=0`;
  return { requests: ctx.all(`SELECT * FROM plan_requests WHERE ${where} ORDER BY created_at DESC LIMIT 200`).map((r) => ({ ...requestView(ctx, r, null), hidden: !!r.hidden, actions: [r.hidden ? 'restore' : 'hide'], user_id: r.user_id, reports: ctx.all('SELECT reason, created_at FROM plan_request_reports WHERE request_id=?', r.id) })) };
}
