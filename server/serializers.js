import { jparse, firstName, haversineKm, round1, maskPhone, HOUR, safeMapsLink } from './util.js';
import { parseEvent } from './events.js';
import { passCodeOf, counts, depositDue, refundPct, isStaff, isOwner, getReg, menSeats, disputeEndsAt, getEvent } from './lifecycle.js';
import * as pay from './payments.js';
import { tiersOf, summaryText, summaryLines } from './refund.js';
import { hostReliability, womenHosted, cardExtras, familiarStats, broadcastState } from './r5/derive.js';
import { cameWithFriendCount, inviteInfo } from './r5/invites.js';

export const AVATAR_EMOJI = ['🦚', '🐯', '🦋', '🌻', '🐘', '🥭', '🪁', '🌶️', '🐒', '🪔', '🦜', '🍃'];
export const AVATAR_COLORS = ['#FF5A1F', '#FFC21A', '#0E8F8A', '#F2548B', '#2F9E5B', '#7A8B3A'];
export function avatarFor(name) {
  let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { emoji: AVATAR_EMOJI[h % AVATAR_EMOJI.length], color: AVATAR_COLORS[(h >> 3) % AVATAR_COLORS.length] };
}
export const publicUser = (u) => u && ({ id: u.id, first_name: firstName(u.name), avatar: jparse(u.avatar, null), verified: !!u.verified, gender: u.gender });

export function meView(u) {
  return { id: u.id, name: u.name, first_name: firstName(u.name), phone_masked: maskPhone(u.phone), gender: u.gender, dob: u.dob,
    avatar: jparse(u.avatar, null), bio: u.bio, language: u.language, verified: !!u.verified, gender_verified: !!u.gender_verified, is_admin: !!u.is_admin, city_id: u.city_id,
    home_set: u.home_lat != null, notify_radius_km: u.notify_radius_km, prefs: jparse(u.prefs, {}), is_host: false };
}

export function hostSummary(ctx, hostId) {
  const h = ctx.get('SELECT * FROM hosts WHERE id=?', hostId);
  if (!h) return null;
  const r = ctx.get(`SELECT AVG(rv.rating) a, COUNT(*) n FROM reviews rv JOIN events e ON e.id=rv.event_id WHERE e.host_id=?`, hostId);
  const done = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='completed'`, hostId).n;
  const fol = ctx.get('SELECT COUNT(*) n FROM host_follows WHERE host_id=?', hostId).n;
  return { id: h.id, handle: h.handle, display_name: h.display_name, bio: h.bio, verified: !!h.verified, tier: h.tier,
    reliability_score: h.reliability_score, events_hosted: done, avg_rating: r.n ? Math.round(r.a * 10) / 10 : null, rating_count: r.n,
    followers: fol, city_id: h.city_id, demo: !!h.demo, cover: jparse(h.cover, null), reliability: hostReliability(ctx, hostId), women_hosted: womenHosted(ctx, h), women_hosted_basis: 'self_declared' };
}

export function progress(ctx, ev) {
  const c = counts(ctx, ev.id);
  return { sure: c.sure, maybe: c.maybe, waitlist: c.waitlist, pending_approval: c.pending, min: ev.min_seats, max: ev.max_seats,
    needed: Math.max(0, ev.min_seats - c.sure), spots_left: Math.max(0, ev.max_seats - c.sure - c.held),
    interested_total: c.sure + c.maybe, confirm_window_open: !!ev.confirm_window_opened_at && ['published', 'confirmed', 'full'].includes(ev.status),
    decision_deadline: ev.decision_deadline, deadline_locked: !!ev.deadline_locked };
}

export function depositView(ev) {
  return { mode: ev.deposit_mode, amount: ev.deposit_amount, cap: ev.deposit_cap, due_paise: depositDue(ev, 1) };
}

export function refundSummary(ev) {
  const lines = summaryLines(tiersOf(ev));
  if (ev.deposit_mode !== 'none') lines.push(ev.no_show_rule === 'forfeit' ? 'Deposit refunded when you check in; forfeited if you no-show' : 'Deposit refunded even on no-show');
  lines.push('If the plan does not reach its minimum or the host cancels: full refund, automatically');
  return lines;
}

export const refundPolicy = (ev) => ({ tiers: tiersOf(ev), summary: summaryText(tiersOf(ev)), applies_to: ['deposit'] });
const photoFields = (e) => {
  const photos = Array.isArray(e.photos) ? e.photos : [];
  const idx = Number.isInteger(e.cover_photo_index) && e.cover_photo_index < photos.length ? e.cover_photo_index : (photos.length ? 0 : null);
  return { photos, cover_photo_index: e.cover_photo_index ?? null, cover_photo: idx == null ? null : photos[idx] };
};

export function regView(ctx, reg, ev) {
  if (!reg) return null;
  const held = pay.heldForReg(ctx, reg.id);
  const a = jparse(reg.answers, {});
  const v = { id: reg.id, event_id: reg.event_id, state: reg.state, seats: reg.seats, intent: a.intent || null,
    qr_token: ['sure', 'attended'].includes(reg.state) ? reg.qr_token : undefined,
    pass_code: ['sure', 'attended'].includes(reg.state) ? passCodeOf(ctx, reg) : undefined,
    payment_due_at: reg.payment_due_at, claim_expires_at: reg.claim_expires_at, checked_in_at: reg.checked_in_at,
    deposit_held_paise: held, created_at: reg.created_at };
  if (reg.state === 'waitlist') v.waitlist_size = ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND state='waitlist'`, reg.event_id).n;
  if (reg.state === 'waitlist') v.waitlist_position = ctx.get(`SELECT COUNT(*) n FROM registrations WHERE event_id=? AND state='waitlist' AND waitlist_at<=?`, reg.event_id, reg.waitlist_at).n;
  if (reg.state === 'sure' && ev) {
    const pct = refundPct(ev, ctx.nowMs());
    v.cancel_preview = { refund_pct: pct, refund_paise: Math.round(held * pct / 100), forfeit_paise: held - Math.round(held * pct / 100) };
  }
  if (['maybe', 'waitlist'].includes(reg.state) && ev) v.deposit_due_paise = depositDue(ev, reg.seats);
  if (reg.state === 'no_show' && ev) {
    const c = ctx.get('SELECT status FROM attendance_claims WHERE registration_id=?', reg.id), ends = disputeEndsAt(ev);
    v.dispute = { window_ends_at: ends, can_claim: !c && ctx.nowISO() <= ends, claim_status: c ? c.status : null };
  }
  return v;
}

const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100); // ~1.1 km
/** Coordinates a given viewer may see. Exact only for staff/admin, or (preset areas only) for confirmed members. Custom pins are always fuzzed for everyone else. */
export function visibleCoords(ev, { staff = false, sure = false } = {}) {
  if (ev.lat == null || ev.lng == null) return { lat: ev.lat ?? null, lng: ev.lng ?? null, exact: true };
  if (staff || (sure && ev.location_source !== 'custom')) return { lat: ev.lat, lng: ev.lng, exact: true };
  return { lat: r2(ev.lat), lng: r2(ev.lng), exact: false };
}
export const STATUS_LABELS = { draft: 'Draft', published: 'Open', confirmed: 'Confirmed', full: 'Full', running: 'Happening now', completed: 'Completed', cancelled: 'Cancelled' };
export function eventCard(ctx, ev, viewer, geo) {
  const e = parseEvent(ev);
  const host = ctx.get('SELECT id,handle,display_name,verified,tier FROM hosts WHERE id=?', ev.host_id);
  const reg = viewer ? ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, viewer.id) : null;
  const staffView = !!viewer && (isStaff(ctx, ev, viewer.id) || !!viewer.is_admin), vc = visibleCoords(e, { staff: staffView, sure: !!reg && ['sure', 'attended'].includes(reg.state) });
  const card = {
    id: e.id, slug: e.slug, title: e.title, category: e.category, kind: e.kind, cover: e.cover, city_id: e.city_id, area: e.area, venue_name: e.venue_name,
    lat: vc.lat, lng: vc.lng, starts_at: e.starts_at, ends_at: e.ends_at, price_paise: e.price_paise, deposit: depositView(ev), status: e.status,
    status_label: STATUS_LABELS[e.status] || e.status, vibe_tags: e.vibe_tags, join_mode: e.join_mode, gender_rule: e.gender_rule, require_verified_gender: !!e.require_verified_gender, difficulty: e.difficulty, first_timer_buddy: !!e.first_timer_buddy,
    progress: progress(ctx, ev), host: host && { id: host.id, handle: host.handle, display_name: host.display_name, verified: !!host.verified, tier: host.tier, reliability: hostReliability(ctx, host.id) },
    ...cardExtras(ctx, ev, e, viewer, staffView),
    ...photoFields(e), location_source: e.location_source || null,
    demo: !!e.demo, my_state: reg && ['maybe', 'sure', 'waitlist', 'pending_approval', 'attended'].includes(reg.state) ? reg.state : null,
  };
  if (geo && vc.lat != null && geo.lat != null) card.distance_km = round1(haversineKm(geo.lat, geo.lng, vc.lat, vc.lng)); // from the coordinates we show, so pins cannot be triangulated
  return card;
}

export function eventDetail(ctx, ev, viewer, opts = {}) {
  const e = parseEvent(ev);
  const staff = viewer && (isStaff(ctx, ev, viewer.id) || viewer.is_admin);
  const reg = viewer ? ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, viewer.id) : null;
  const confirmed = reg && ['sure', 'attended'].includes(reg.state);
  const card = eventCard(ctx, ev, viewer);
  const roster = ctx.all(`SELECT r.state, r.seats, u.* FROM registrations r JOIN users u ON u.id=r.user_id WHERE r.event_id=? AND r.state IN ('sure','attended','maybe') ORDER BY r.created_at`, ev.id)
    .filter((r) => !(viewer && ctx.get('SELECT 1 x FROM blocks WHERE blocker_id=? AND blocked_id=?', viewer.id, r.id)))
    .map((r) => ({ r, state: r.state === 'attended' ? 'sure' : r.state }));
  const g = { female: 0, male: 0, other: 0 };
  for (const x of roster) if (x.state === 'sure') g[x.r.gender || 'other'] += x.r.seats || 1;
  // No user id, no gender here. Strangers see an initial only; confirmed members and staff see first names.
  const showName = !!(confirmed || staff);
  // initial = last-name initial (null if none); disambiguator 'A','B',... only when two people share first name + initial. Never an id.
  const lastInitial = (name) => { const parts = String(name || '').trim().split(/\s+/); return parts.length > 1 ? (parts[parts.length - 1].match(/\p{L}/u)?.[0] || '').toUpperCase() || null : null; };
  const seen = new Map(), keyOf = (r) => firstName(r.name).toLowerCase() + '|' + (lastInitial(r.name) || '');
  for (const { r } of roster) seen.set(keyOf(r), (seen.get(keyOf(r)) || 0) + 1);
  const idx = new Map();
  const rosterOut = roster.map(({ r, state }) => {
    const first = firstName(r.name), k = keyOf(r), n = idx.get(k) || 0; idx.set(k, n + 1);
    return { first_name: showName ? first : first.slice(0, 1).toUpperCase() + '.', initial: lastInitial(r.name), disambiguator: seen.get(k) > 1 ? String.fromCharCode(65 + (n % 26)) : null,
      avatar: jparse(r.avatar, null), verified: !!r.verified, state, seats: r.seats, ...(staff && ev.gender_rule === 'women_only' ? { unverified_gender: !r.gender_verified } : {}) };
  });
  const room = confirmed || staff ? ctx.get('SELECT id, archived FROM chat_rooms WHERE event_id=?', ev.id) : null;
  const d = {
    ...card, description: e.description, itinerary: e.itinerary, what_to_bring: e.what_to_bring, rain_plan: e.rain_plan,
    inclusions: e.inclusions, exclusions: e.exclusions, min_policy: e.min_policy, no_show_rule: e.no_show_rule, refund_tiers: tiersOf(ev),
    refund_summary: refundSummary(ev), refund_summary_text: summaryText(tiersOf(ev)), refund_policy: refundPolicy(ev), age_min: e.age_min, chat_mode: e.chat_mode, waiver_required: !!e.waiver_required, recurring_rule: e.recurring_rule,
    max_pct_men: e.max_pct_men, deadline_extended_at: e.deadline_extended_at || null, extensions_left: Math.max(0, 2 - (e.extensions_used || 0)),
    rating_open: !!(reg && reg.state === 'attended' && e.status === 'completed'), rated: !!(viewer && ctx.get('SELECT 1 x FROM reviews WHERE event_id=? AND user_id=?', ev.id, viewer.id)),
    icebreakers: e.first_timer_buddy || e.icebreakers.length ? e.icebreakers : [], extensions_used: e.extensions_used,
    postponed_free_cancel_until: e.postponed_free_cancel_until, cancel_reason: e.status === 'cancelled' ? e.cancel_reason : null,
    sessions: ctx.all('SELECT label, starts_at, ends_at FROM event_sessions WHERE event_id=? ORDER BY starts_at', ev.id),
    roster: rosterOut, gender_split: g, host_summary: hostSummary(ctx, ev.host_id),
    myRegistration: regView(ctx, reg, ev), is_host: !!(viewer && isStaff(ctx, ev, viewer.id)), is_admin_view: !!(viewer && viewer.is_admin && !isStaff(ctx, ev, viewer.id)), room_id: room ? room.id : null,
    approx_location: { area: e.area, lat: r2(e.lat), lng: r2(e.lng) },
  };
  // Exact meeting info: only sure members, hosts/cohosts, admins
  if (confirmed || staff) { d.meeting_point = e.meeting_point; d.maps_link = safeMapsLink(e.maps_link); }
  if (staff) { d.emergency_contact = e.emergency_contact; d.visibility = e.visibility; d.share_token = e.share_token; d.can_edit = isOwner(ctx, ev, viewer.id);
    d.min_seats = ev.min_seats; d.max_seats = ev.max_seats; d.decision_deadline = ev.decision_deadline;
    const bs = broadcastState(ctx, ev); d.can_broadcast = bs.can; d.broadcast_blocked_reason = bs.can ? null : bs.message; }
  d.meeting_point_locked = !(confirmed || staff);
  d.came_with_friend_count = cameWithFriendCount(ctx, ev.id);
  d.early_access_until = ev.early_access_until && ev.early_access_until > ctx.nowISO() ? ev.early_access_until : null;
  if (viewer && !staff) Object.assign(d, familiarStats(ctx, ev, viewer));
  if (opts.inviteToken) d.invite = inviteInfo(ctx, ev, opts.inviteToken);
  return d;
}

export function shareView(ctx, ev, baseUrl) {
  const e = parseEvent(ev);
  const host = ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id);
  const p = progress(ctx, ev), dep = depositView(ev);
  const when = new Date(ev.starts_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const price = ev.price_paise ? `₹${Math.round(ev.price_paise / 100)}` : 'Free';
  const path = `/e/${ev.slug}` + (ev.visibility === 'unlisted' ? `?t=${ev.share_token}` : '');
  const desc = `${when} · ${e.area || ''} · ${price}${dep.due_paise ? ` (₹${Math.round(dep.due_paise / 100)} refundable deposit)` : ''} · ${p.sure} sure, ${p.maybe} maybe — need ${p.needed} more. Hosted by ${host.display_name}.`;
  return { slug: ev.slug, og: { title: `${e.title} — Chalo`, description: desc, image_descriptor: e.cover, type: 'website' }, price_paise: ev.price_paise,
    deposit_due_paise: dep.due_paise, path, url: baseUrl ? baseUrl + path : path,
    whatsapp_text: `Chalo? ${e.title} on ${when}. ${p.needed ? `${p.needed} more needed to confirm. ` : ''}${baseUrl ? baseUrl + path : path}` };
}

export const broadcastOk = (ctx, ev) => broadcastState(ctx, ev).can;
