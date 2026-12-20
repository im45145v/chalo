// Series / recurring events, "hold my spot for next 4", run-again-with-same-crowd, templates.
import { err, uuid, jparse, maskField, HOUR, DAY, firstName } from '../util.js';
import * as L from '../lifecycle.js';
import * as E from '../events.js';

export const MAX_OCCURRENCES = 8, MAX_HOLDS = 4, PRIORITY_HOURS = 24, STEP_DAYS = { weekly: 7, fortnightly: 14 };

export const MAX_OPEN_SERIES_DRAFTS = 20;
export function createSeries(ctx, host, hostUser, b) {
  if (typeof b.freq !== 'string' || !STEP_DAYS[b.freq]) throw err(400, 'VALIDATION', 'freq must be weekly or fortnightly');
  if (b.title != null && typeof b.title !== 'string') throw err(400, 'VALIDATION', 'title must be text');
  if (typeof b.starts_at !== 'string') throw err(400, 'VALIDATION', 'starts_at (first occurrence) is required');
  if (b.ends_at != null && typeof b.ends_at !== 'string') throw err(400, 'VALIDATION', 'ends_at must be a date string');
  if (b.duration_min != null && typeof b.duration_min !== 'number' && typeof b.duration_min !== 'string') throw err(400, 'VALIDATION', 'duration_min must be a number');
  if (typeof b.count !== 'number' && typeof b.count !== 'string') throw err(400, 'VALIDATION', 'count must be a whole number');
  const count = Number(b.count);
  if (!Number.isInteger(count) || count < 2 || count > MAX_OCCURRENCES) throw err(400, 'VALIDATION', `count must be a whole number from 2 to ${MAX_OCCURRENCES}`);
  const s0 = Date.parse(b.starts_at);
  if (isNaN(s0)) throw err(400, 'VALIDATION', 'starts_at (first occurrence) is required');
  let dur;
  if (b.ends_at) dur = Date.parse(b.ends_at) - s0; else if (b.duration_min) dur = Number(b.duration_min) * 60000;
  if (!(dur > 0)) throw err(400, 'VALIDATION', 'ends_at or duration_min is required');
  if (ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='draft' AND series_id IS NOT NULL`, host.id).n + count > MAX_OPEN_SERIES_DRAFTS) throw err(429, 'DRAFT_LIMIT', `You can have up to ${MAX_OPEN_SERIES_DRAFTS} unpublished series sessions at a time. Publish or skip some first.`);
  return L.tx(ctx, () => {
    const sid = uuid(), now = ctx.nowMs();
    ctx.run('INSERT INTO event_series(id,host_id,title,freq,count,auto_confirm,created_at) VALUES (?,?,?,?,?,?,?)', sid, host.id, maskField(String(b.title || '').slice(0, 120), 'title').text, b.freq, count, b.auto_confirm ? 1 : 0, ctx.nowISO());
    const events = [], warnings = [];
    for (let i = 0; i < count; i++) {
      const st = s0 + i * STEP_DAYS[b.freq] * DAY;
      const body = { ...b, starts_at: new Date(st).toISOString(), ends_at: new Date(st + dur).toISOString(), kind: 'recurring_series' };
      delete body.freq; delete body.count; delete body.auto_confirm; delete body.decision_deadline;
      const pubAt = Math.max(now, st - 7 * DAY);
      const { event, warnings: w } = E.createDraft(ctx, host, body, { series_id: sid, series_index: i + 1, auto_publish_at: new Date(pubAt).toISOString(), series_state: 'pending', recurring_rule: JSON.stringify({ freq: b.freq, count }) });
      events.push(event); if (i === 0) warnings.push(...w);
    }
    L.audit(ctx, hostUser.id, 'series.create', 'series', sid, { count, freq: b.freq });
    return { series: seriesView(ctx, ctx.get('SELECT * FROM event_series WHERE id=?', sid)), events, warnings };
  });
}

export function seriesView(ctx, s) {
  const host = ctx.get('SELECT handle, display_name FROM hosts WHERE id=?', s.host_id);
  const occ = ctx.all('SELECT status, series_state FROM events WHERE series_id=?', s.id);
  return { id: s.id, title: s.title, freq: s.freq, count: s.count, auto_confirm: !!s.auto_confirm, host: host && { handle: host.handle, display_name: host.display_name },
    occurrences_total: occ.length, occurrences_published: occ.filter((e) => e.status !== 'draft' && e.status !== 'cancelled').length, created_at: s.created_at };
}

/** Sweeper: at auto_publish_at either publish (auto_confirm) or ask the host for a one-tap confirm. Also 48h re-confirm nudges for held spots. */
export function sweepSeries(ctx) {
  let asked = 0, published = 0, nudged = 0;
  for (const ev of ctx.all(`SELECT * FROM events WHERE status='draft' AND series_state='pending' AND auto_publish_at<=? ORDER BY starts_at`, ctx.nowISO())) {
    const s = ctx.get('SELECT * FROM event_series WHERE id=?', ev.series_id), host = ctx.get('SELECT * FROM hosts WHERE id=?', ev.host_id);
    if (ev.starts_at <= ctx.nowISO()) { ctx.run(`UPDATE events SET series_state='skipped' WHERE id=?`, ev.id); continue; }
    if (s?.auto_confirm) {
      try { L.tx(ctx, () => E.publishEvent(ctx, ev, host.user_id)); published++; continue; } catch { /* fall through to a manual confirm */ }
    }
    ctx.run(`UPDATE events SET series_state='awaiting_confirm' WHERE id=?`, ev.id);
    L.notify(ctx, host.user_id, 'series_confirm', 'Publish the next session?', `${ev.title} (session ${ev.series_index}) is due to go live. Tap to confirm or skip.`, ev.id, { event_id: ev.id, series_id: ev.series_id });
    asked++;
  }
  const now = ctx.nowMs();
  for (const r of ctx.all(`SELECT r.*, e.title, e.starts_at, e.decision_deadline FROM registrations r JOIN events e ON e.id=r.event_id
      WHERE r.state='maybe' AND r.answers LIKE '%"series_hold":true%' AND e.status IN ('published','confirmed','full') AND e.starts_at>?`, ctx.nowISO())) {
    // the re-confirm ask goes out 24h before the decision deadline (which is ~48h before start) so it is never too late to act
    const due = Math.min(Date.parse(r.starts_at) - 48 * HOUR, r.decision_deadline ? Date.parse(r.decision_deadline) : Infinity) - 24 * HOUR;
    if (now < due) continue;
    if (!ctx.run('INSERT OR IGNORE INTO event_nudges(event_id,kind,sent_at) VALUES (?,?,?)', r.event_id, 'series_reconfirm:' + r.user_id, ctx.nowISO()).changes) continue;
    L.notify(ctx, r.user_id, 'series_reconfirm', 'Still coming?', `You are holding a spot for ${r.title}. Please re-confirm (lock your seat) by ${r.decision_deadline ? new Date(r.decision_deadline).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'the deadline'}.`, r.event_id, { event_id: r.event_id, confirm_by: r.decision_deadline });
    nudged++;
  }
  return { asked, published, nudged };
}

export function seriesConfirm(ctx, user, ev) {
  if (!ev.series_id || !['pending', 'awaiting_confirm'].includes(ev.series_state) || ev.status !== 'draft') throw err(409, 'NOT_AWAITING_CONFIRM', 'This session is not waiting for confirmation');
  return E.publishEvent(ctx, ev, user.id);
}
export function seriesSkip(ctx, ev) {
  if (!ev.series_id || !['pending', 'awaiting_confirm'].includes(ev.series_state) || ev.status !== 'draft') throw err(409, 'NOT_AWAITING_CONFIRM', 'This session is not waiting for confirmation');
  ctx.run(`UPDATE events SET series_state='skipped' WHERE id=?`, ev.id);
  return { skipped: true, id: ev.id };
}

// ---------- holds
const activeHolds = (ctx, uid) => ctx.get(`SELECT COUNT(*) n FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.user_id=? AND r.answers LIKE '%"series_hold":true%' AND r.state IN ('maybe','sure','pending_approval','waitlist') AND e.starts_at>?`, uid, ctx.nowISO()).n;
const remainingHolds = (ctx, uid, exceptSeries) => ctx.get('SELECT COALESCE(SUM(holds),0) n FROM series_holds WHERE user_id=? AND series_id<>?', uid, exceptSeries || '').n;

function fill(ctx, user, sid, strict = false) {
  const sub = ctx.get('SELECT * FROM series_holds WHERE series_id=? AND user_id=?', sid, user.id);
  if (!sub || sub.holds <= 0) return { placed: [], errors: [] };
  const placed = [], errors = []; let left = sub.holds;
  for (const ev of ctx.all(`SELECT * FROM events WHERE series_id=? AND status IN ('published','confirmed','full') AND starts_at>? ORDER BY starts_at`, sid, ctx.nowISO())) {
    if (left <= 0) break;
    if (ctx.get('SELECT 1 x FROM registrations WHERE event_id=? AND user_id=?', ev.id, user.id)) continue;
    try { L.registerInterest(ctx, user, ev.id, { state: 'maybe', answers: { series_hold: true } }); placed.push(ev.id); left--; }
    catch (e) { errors.push({ event_id: ev.id, code: e.code || 'ERROR', message: e.message }); }
  }
  ctx.run('UPDATE series_holds SET holds=? WHERE series_id=? AND user_id=?', left, sid, user.id);
  return { placed, errors };
}

export function holdSpots(ctx, user, sid, count) {
  const s = ctx.get('SELECT * FROM event_series WHERE id=?', sid);
  if (!s) throw err(404, 'SERIES_NOT_FOUND', 'Series not found');
  const n = count == null ? MAX_HOLDS : Number(count);
  if (!Number.isInteger(n) || n < 1 || n > MAX_HOLDS) throw err(400, 'VALIDATION', `count must be 1 to ${MAX_HOLDS}`);
  const mine = ctx.get('SELECT * FROM events WHERE series_id=? LIMIT 1', sid);
  if (mine && ctx.get('SELECT 1 x FROM hosts h WHERE h.id=? AND h.user_id=?', mine.host_id, user.id)) throw err(403, 'HOST_CANNOT_JOIN', 'Hosts cannot hold spots in their own series');
  return L.tx(ctx, () => {
    const placedThis = ctx.get(`SELECT COUNT(*) n FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.series_id=? AND r.user_id=? AND r.answers LIKE '%"series_hold":true%' AND r.state IN ('maybe','sure','pending_approval','waitlist') AND e.starts_at>?`, sid, user.id, ctx.nowISO()).n;
    const wanted = Math.max(0, n - placedThis);
    if (activeHolds(ctx, user.id) + remainingHolds(ctx, user.id, sid) + wanted > MAX_HOLDS) throw err(409, 'HOLD_LIMIT', `You can hold at most ${MAX_HOLDS} upcoming sessions at a time.`);
    ctx.run('INSERT INTO series_holds(series_id,user_id,holds,created_at) VALUES (?,?,?,?) ON CONFLICT(series_id,user_id) DO UPDATE SET holds=excluded.holds', sid, user.id, wanted, ctx.nowISO());
    const r = fill(ctx, user, sid);
    if (!r.placed.length && r.errors.length && !placedThis) { const e = r.errors[0]; throw err(403, e.code, e.message); }
    return { ...r, ...myHold(ctx, user, sid) };
  });
}
export function releaseHold(ctx, user, sid) {
  ctx.run('DELETE FROM series_holds WHERE series_id=? AND user_id=?', sid, user.id);
  let released = 0;
  for (const r of ctx.all(`SELECT r.event_id FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.series_id=? AND r.user_id=? AND r.state='maybe' AND r.answers LIKE '%"series_hold":true%' AND e.starts_at>?`, sid, user.id, ctx.nowISO())) {
    L.cancelRegistration(ctx, user, r.event_id); released++;
  }
  return { released, ...myHold(ctx, user, sid) };
}
export function myHold(ctx, user, sid) {
  const sub = ctx.get('SELECT * FROM series_holds WHERE series_id=? AND user_id=?', sid, user.id);
  const held = ctx.all(`SELECT e.id, e.slug, e.title, e.starts_at, r.state FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.series_id=? AND r.user_id=? AND r.answers LIKE '%"series_hold":true%' AND r.state IN ('maybe','sure','pending_approval','waitlist') AND e.starts_at>? ORDER BY e.starts_at`, sid, user.id, ctx.nowISO());
  return { holding: !!sub || held.length > 0, remaining: sub?.holds || 0, held_sessions: held.map((e) => ({ event_id: e.id, slug: e.slug, title: e.title, starts_at: e.starts_at, state: e.state, needs_reconfirm: e.state === 'maybe' })) };
}
export const myHolds = (ctx, user) => ctx.all('SELECT series_id FROM series_holds WHERE user_id=?', user.id).map((x) => x.series_id)
  .concat(ctx.all(`SELECT DISTINCT e.series_id FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.user_id=? AND e.series_id IS NOT NULL AND r.answers LIKE '%"series_hold":true%' AND e.starts_at>?`, user.id, ctx.nowISO()).map((x) => x.series_id))
  .filter((v, i, a) => ctx.get('SELECT 1 x FROM event_series WHERE id=?', v) && a.indexOf(v) === i);

/** publish hook: fill holds of everyone subscribed, mark series state, open the run-again priority window. */
export function onPublish(ctx, ev) {
  if (ev.series_id && ev.series_state) ctx.run(`UPDATE events SET series_state='published' WHERE id=?`, ev.id);
  if (ev.series_id) for (const sub of ctx.all('SELECT user_id FROM series_holds WHERE series_id=? AND holds>0', ev.series_id)) {
    const u = L.getUser(ctx, sub.user_id); if (u) fill(ctx, u, ev.series_id);
  }
  if (ev.priority_from_event_id) {
    const hostUser = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
    const until = Math.min(ctx.nowMs() + PRIORITY_HOURS * HOUR, Date.parse(ev.starts_at) - HOUR);
    if (until <= ctx.nowMs()) return;
    ctx.run('UPDATE events SET priority_until=? WHERE id=?', new Date(until).toISOString(), ev.id);
    for (const a of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='attended'`, ev.priority_from_event_id)) {
      if (a.user_id === hostUser || ctx.get('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', a.user_id, hostUser, hostUser, a.user_id)) continue;
      ctx.run('INSERT OR IGNORE INTO event_priority(event_id,user_id) VALUES (?,?)', ev.id, a.user_id);
      L.notify(ctx, a.user_id, 'run_again', 'Same crowd, new date', `${ev.title} is running again. You get first pick for 24 hours before it opens to everyone.`, ev.id, { event_id: ev.id, priority_until: new Date(until).toISOString() });
    }
  }
}
E.publishHooks.push(onPublish);

export function runAgain(ctx, user, ev, b = {}) {
  if (ev.status !== 'completed') throw err(409, 'NOT_COMPLETED', 'You can run a plan again once it is completed');
  const s = typeof b.starts_at === 'string' ? Date.parse(b.starts_at) : NaN;
  if (isNaN(s) || s <= ctx.nowMs() + 2 * HOUR) throw err(400, 'VALIDATION', 'starts_at must be a future date and time');
  if (ctx.get(`SELECT 1 x FROM events WHERE priority_from_event_id=? AND status<>'cancelled'`, ev.id)) throw err(409, 'RUN_AGAIN_EXISTS', 'You already ran this plan again. Edit that one instead.');
  const n = E.cloneEvent(ctx, ev, { starts_at: b.starts_at, extra: { priority_from_event_id: ev.id } });
  let out = n, warnings = [];
  if (b.publish) { const r = E.publishEvent(ctx, n, user.id); out = r.event; warnings = r.warnings; }
  const invited = ctx.get('SELECT COUNT(*) n FROM event_priority WHERE event_id=?', n.id).n;
  return { event: L.getEvent(ctx, out.id), warnings, priority_invited: invited };
}

// ---------- templates
const TEMPLATE_FIELDS = ['title', 'description', 'itinerary', 'category', 'kind', 'cover', 'city_id', 'area', 'venue_name', 'meeting_point', 'maps_link', 'lat', 'lng', 'difficulty', 'what_to_bring', 'rain_plan', 'vibe_tags',
  'inclusions', 'exclusions', 'price_paise', 'min_seats', 'max_seats', 'join_mode', 'min_policy', 'deposit_mode', 'deposit_amount', 'deposit_cap', 'refund_tiers', 'no_show_rule', 'gender_rule', 'require_verified_gender',
  'max_pct_men', 'age_min', 'chat_mode', 'first_timer_buddy', 'icebreakers', 'waiver_required', 'emergency_contact', 'duration_min', 'micro_plan', 'office_zone', 'collection', 'community_ids'];
export const MAX_TEMPLATES = 20;
export function saveTemplate(ctx, host, ev, name) {
  const nm = maskField(String(name || ev.title).trim().slice(0, 60), 'name').text;
  if (!nm) throw err(400, 'VALIDATION', 'name required');
  if (ctx.get('SELECT COUNT(*) n FROM event_templates WHERE host_id=?', host.id).n >= MAX_TEMPLATES) throw err(409, 'TEMPLATE_LIMIT', `Up to ${MAX_TEMPLATES} templates per host`);
  const p = E.parseEvent(ev), data = {};
  for (const k of TEMPLATE_FIELDS) if (p[k] !== undefined && p[k] !== null) data[k] = p[k];
  data._duration_min = Math.round((Date.parse(ev.ends_at) - Date.parse(ev.starts_at)) / 60000);
  const id = uuid();
  ctx.run('INSERT INTO event_templates(id,host_id,name,data,created_at) VALUES (?,?,?,?,?)', id, host.id, nm, JSON.stringify(data), ctx.nowISO());
  return templateView(ctx.get('SELECT * FROM event_templates WHERE id=?', id));
}
export const templateView = (t) => { const d = jparse(t.data, {}); return { id: t.id, name: t.name, title: d.title, category: d.category, area: d.area, price_paise: d.price_paise, min_seats: d.min_seats, max_seats: d.max_seats, duration_min: d._duration_min, created_at: t.created_at }; };
export function createFromTemplate(ctx, host, tpl, b = {}) {
  const d = jparse(tpl.data, {});
  const s = typeof b.starts_at === 'string' ? Date.parse(b.starts_at) : NaN;
  if (isNaN(s)) throw err(400, 'VALIDATION', 'starts_at is required');
  const dur = d._duration_min || 120; delete d._duration_min;
  const e = b.ends_at == null || b.ends_at === '' ? NaN : (typeof b.ends_at === 'string' ? Date.parse(b.ends_at) : NaN);
  if (b.ends_at != null && b.ends_at !== '' && isNaN(e)) throw err(400, 'VALIDATION', 'ends_at must be a valid date');
  if (b.title != null && typeof b.title !== 'string') throw err(400, 'VALIDATION', 'title must be text');
  const body = { ...d, starts_at: new Date(s).toISOString(), ends_at: !isNaN(e) ? new Date(e).toISOString() : new Date(s + dur * 60000).toISOString() };
  if (b.title) body.title = b.title;
  return E.createDraft(ctx, host, body);
}
