// Derived, read-only facts used by serializers: reliability, women-hosted, familiar faces, card extras, season. Real data only.
import { jparse } from '../util.js';
import { seasonAt } from './calendar.js';

export const MIN_EVENTS_FOR_BADGE = 5;
const pct = (a, b) => (b > 0 ? Math.round((a * 100) / b) : null);

export function hostReliability(ctx, hostId) {
  const done = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='completed'`, hostId).n;
  const cancelled = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='cancelled' AND published_at IS NOT NULL`, hostId).n;
  const a = ctx.get(`SELECT COALESCE(SUM(CASE WHEN r.state='attended' THEN 1 ELSE 0 END),0) att, COALESCE(SUM(CASE WHEN r.state='no_show' THEN 1 ELSE 0 END),0) ns
    FROM registrations r JOIN events e ON e.id=r.event_id WHERE e.host_id=? AND e.status='completed'`, hostId);
  const isNew = done < MIN_EVENTS_FOR_BADGE;
  const held = pct(done, done + cancelled), show = pct(a.att, a.att + a.ns);
  return { is_new: isNew, label: isNew ? 'New host' : (held >= 90 ? 'Reliable host' : 'Established host'), events_run: done, held_pct: isNew ? null : held, show_up_pct: isNew ? null : show, sample: done + cancelled };
}

/** Coarse private record for hosts of approval-required events only. Never shown to other attendees. */
export function attendeeReliability(ctx, userId) {
  const a = ctx.get(`SELECT COALESCE(SUM(CASE WHEN state='attended' THEN 1 ELSE 0 END),0) att, COALESCE(SUM(CASE WHEN state='no_show' THEN 1 ELSE 0 END),0) ns FROM registrations WHERE user_id=?`, userId);
  const n = a.att + a.ns;
  if (n < 3) return 'new';
  return a.att / n >= 0.7 ? 'reliable' : 'flaky';
}

export function womenHosted(ctx, host) {
  if (!host || host.tier !== 'T2') return false;
  return ctx.get('SELECT gender FROM users WHERE id=?', host.user_id)?.gender === 'female';
}

export function cardExtras(ctx, ev, e) {
  const now = ctx.nowISO(), host = ctx.get('SELECT * FROM hosts WHERE id=?', ev.host_id);
  const comm = jparse(ev.community_ids, []);
  const names = comm.length ? ctx.all(`SELECT slug, name FROM communities WHERE slug IN (${comm.map(() => '?').join(',')})`, ...comm) : [];
  let series = null;
  if (ev.series_id && ev.series_index) { const s = ctx.get('SELECT count FROM event_series WHERE id=?', ev.series_id); series = { id: ev.series_id, index: ev.series_index, count: s?.count ?? null }; }
  const dayMs = Date.parse(ev.starts_at);
  return {
    duration_min: ev.duration_min ?? Math.round((Date.parse(ev.ends_at) - Date.parse(ev.starts_at)) / 60000), micro_plan: !!ev.micro_plan, office_zone: ev.office_zone || null,
    collection: jparse(ev.collection, []), communities: names,
    early_access_until: ev.early_access_until && ev.early_access_until > now ? ev.early_access_until : null,
    priority_until: ev.priority_until && ev.priority_until > now ? ev.priority_until : null,
    series, series_state: ev.series_state || null,
    season: seasonAt(ctx.nowMs()), event_season: seasonAt(dayMs),
    women_hosted: womenHosted(ctx, host), women_hosted_basis: 'self_declared',
  };
}

/** familiar_count / first_timers_count for a logged-in, non-staff viewer. No names, no ids. */
export function familiarStats(ctx, ev, viewer) {
  const prefs = jparse(viewer.prefs, {});
  const rosterIds = ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','attended','maybe') AND user_id<>?`, ev.id, viewer.id).map((x) => x.user_id)
    .filter((id) => !ctx.get('SELECT 1 x FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)', viewer.id, id, id, viewer.id));
  const firstTimers = rosterIds.filter((id) => !ctx.get(`SELECT 1 x FROM registrations WHERE user_id=? AND state='attended'`, id)).length;
  const hiddenByPref = !!prefs.hide_familiar || (ev.gender_rule === 'women_only' && prefs.show_familiar_women_only !== true);
  let familiar = null;
  if (!hiddenByPref) {
    const mine = new Set(ctx.all(`SELECT event_id FROM registrations WHERE user_id=? AND state='attended' AND event_id<>?`, viewer.id, ev.id).map((x) => x.event_id));
    familiar = rosterIds.filter((id) => ctx.all(`SELECT event_id FROM registrations WHERE user_id=? AND state='attended'`, id).some((r) => mine.has(r.event_id))).length;
  }
  return { familiar_count: familiar, familiar_hidden: hiddenByPref, first_timers_count: firstTimers };
}
