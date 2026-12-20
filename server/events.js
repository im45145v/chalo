// Event service: validation, creation, publish, clone, serialization helpers.
import crypto from 'node:crypto';
import { err, uuid, token, jparse, jstr, slugify, HOUR, DAY, haversineKm, round1, maskField, inr, safeMapsLink, stripUrls } from './util.js';
import { inviteCohosts } from './cohosts.js';
import { tx, getEvent, transitionEvent, audit, notify } from './lifecycle.js';
import { validateTiers, DEFAULT_TIERS } from './refund.js';
import { validatePhotos, syncEventMedia, deleteEventMedia } from './uploads.js';
import { cityBBox } from './cities.js';
import { refreshRiskFlags } from './r5/lint.js';

export const CATEGORIES = ['trek', 'craft', 'food', 'workshop', 'games', 'music', 'sports'];
export const KINDS = ['group_threshold', 'recurring_series', 'one_to_one', 'open_dropin', 'multi_day'];
export const CAT_STYLE = {
  trek: { emoji: '⛰️', gradient: ['#2F9E5B', '#7A8B3A'] }, craft: { emoji: '🏺', gradient: ['#FF5A1F', '#FFC21A'] },
  food: { emoji: '🍛', gradient: ['#FFC21A', '#FF5A1F'] }, workshop: { emoji: '🧵', gradient: ['#F2548B', '#FFC21A'] },
  games: { emoji: '🎲', gradient: ['#0E8F8A', '#2F9E5B'] }, music: { emoji: '🎤', gradient: ['#F2548B', '#7A3FF2'] },
  sports: { emoji: '🏃', gradient: ['#0E8F8A', '#FFC21A'] },
};
const HEX = /^#[0-9a-fA-F]{6}$/;
const JSON_COLS = ['itinerary', 'cover', 'photos', 'vibe_tags', 'inclusions', 'exclusions', 'refund_tiers', 'recurring_rule', 'icebreakers', 'collection', 'community_ids', 'risk_flags'];
/** Hooks run after an event is published (series holds, request fulfilment, run-again priority...). Registered by server/r5 modules. */
export const publishHooks = [];
export const createHooks = [];

export function defaultCover(category, emoji, gradient) {
  const s = CAT_STYLE[category] || CAT_STYLE.craft;
  return { emoji: emoji || s.emoji, gradient: gradient || s.gradient, category };
}

// Raw insert (used by seed & createDraft). `f` has already-validated columns.
export function insertEventRaw(ctx, f) {
  const now = ctx.nowISO(), id = f.id || uuid();
  // new events get a 96-bit random slug suffix (unguessable); demo seed keeps the short legacy suffix
  const slug = (f.slug || slugify(f.title)) + '-' + (f.demo ? id.slice(0, 4) : crypto.randomBytes(12).toString('hex'));
  const row = {
    description: '', kind: 'group_threshold', price_paise: 0, join_mode: 'auto', visibility: 'public', min_policy: 'auto_cancel_refund',
    deposit_mode: 'none', deposit_amount: 0, deposit_cap: 0, no_show_rule: 'forfeit', gender_rule: 'any', age_min: 18, chat_mode: 'open',
    status: 'draft', extensions_used: 0, waiver_required: 0, first_timer_buddy: 0, demo: 0, ...f,
    id, slug, share_token: f.share_token || token(12), created_at: now, updated_at: now,
  };
  row.cover = row.cover || defaultCover(row.category);
  row.refund_tiers = row.refund_tiers || [{ hours_before: 24, refund_pct: 100 }];
  for (const c of JSON_COLS) if (row[c] !== undefined && row[c] !== null && typeof row[c] !== 'string') row[c] = JSON.stringify(row[c]);
  const cols = Object.keys(row);
  ctx.run(`INSERT INTO events(${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`, ...cols.map((c) => row[c]));
  return getEvent(ctx, id);
}

const str = (v, max, name, req = false) => {
  if (v == null || v === '') { if (req) throw err(400, 'VALIDATION', `${name} is required`); return null; }
  if (typeof v !== 'string') throw err(400, 'VALIDATION', `${name} must be text`);
  if (v.length > max) throw err(400, 'VALIDATION', `${name} too long (max ${max})`);
  return v.trim();
};
const int = (v, name, min, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw err(400, 'VALIDATION', `${name} must be an integer between ${min} and ${max}`);
  return n;
};
const oneOf = (v, list, name) => { if (!list.includes(v)) throw err(400, 'VALIDATION', `${name} must be one of ${list.join('|')}`); return v; };
const iso = (v, name) => { const d = new Date(v); if (isNaN(d)) throw err(400, 'VALIDATION', `${name} is not a valid date`); return d.toISOString(); };
const strList = (v, name, maxItems, maxLen) => {
  if (!Array.isArray(v) || v.length > maxItems || v.some((x) => typeof x !== 'string' || x.length > maxLen)) throw err(400, 'VALIDATION', `${name} must be a list of up to ${maxItems} short strings`);
  return v;
};

// Returns {fields, warnings}. partial=true for PATCH.
export function validateEventInput(ctx, b, opts = {}) {
  const { partial = false } = opts;
  const f = {}, warnings = [], has = (k) => b[k] !== undefined;
  const need = (k) => { if (!partial && !has(k)) throw err(400, 'VALIDATION', `${k} is required`); return has(k); };
  const mk = (v, field) => { const r = maskField(v, field); if (r.warning && !warnings.some((w) => w.field === field)) warnings.push(r.warning); return r.text; };
  if (need('title')) {
    const t0 = str(b.title, 120, 'title', true), t1 = stripUrls(t0);
    if (t1 !== t0) warnings.push({ code: 'URL_REMOVED', field: 'title', message: 'Links are not allowed in titles and were removed.' });
    f.title = mk(t1.slice(0, 120), 'title');
  }
  if (f.title && f.title.length < 3) throw err(400, 'VALIDATION', 'title too short');
  if (has('description')) f.description = mk(str(b.description, 4000, 'description') || '', 'description');
  if (need('category')) f.category = oneOf(b.category, CATEGORIES, 'category');
  if (has('kind')) f.kind = oneOf(b.kind, KINDS, 'kind');
  if (has('itinerary')) {
    if (!Array.isArray(b.itinerary) || b.itinerary.length > 30) throw err(400, 'VALIDATION', 'itinerary must be a list');
    f.itinerary = b.itinerary.map((i) => ({ time: mk(str(i?.time, 40, 'itinerary.time') || '', 'itinerary'), text: mk(str(i?.text, 300, 'itinerary.text', true), 'itinerary') }));
  }
  if (has('cover')) {
    const c = b.cover && typeof b.cover === 'object' ? b.cover : {};
    if (c.gradient !== undefined && !(Array.isArray(c.gradient) && c.gradient.length === 2 && c.gradient.every((x) => typeof x === 'string' && HEX.test(x)))) throw err(400, 'VALIDATION', 'cover.gradient must be two #RRGGBB colours');
    f.cover = defaultCover(f.category || b.category || 'craft', typeof c.emoji === 'string' ? c.emoji.replace(/[<>&"'`\\]/g, '').slice(0, 8) : undefined, c.gradient);
  }
  if (has('photos')) f.photos = validatePhotos(ctx, b.photos, opts.ownerUserId || null);
  if (has('cover_photo_index')) {
    if (b.cover_photo_index === null) f.cover_photo_index = null;
    else {
      const n = Number(b.cover_photo_index), count = (f.photos || opts.existingPhotos || []).length;
      if (!Number.isInteger(n) || n < 0 || n >= Math.max(1, count)) throw err(400, 'VALIDATION', `cover_photo_index must be between 0 and ${Math.max(0, count - 1)} (index into photos)`);
      if (count === 0) throw err(400, 'VALIDATION', 'cover_photo_index needs photos');
      f.cover_photo_index = n;
    }
  }
  for (const k of ['area', 'venue_name']) if (has(k)) f[k] = mk(str(b[k], 120, k), k);
  for (const k of ['meeting_point', 'what_to_bring', 'rain_plan']) if (has(k)) f[k] = mk(str(b[k], 600, k), k);
  if (has('maps_link')) {
    const v = str(b.maps_link, 600, 'maps_link');
    if (v === null) f.maps_link = null;
    else { const ok = safeMapsLink(v); if (!ok) throw err(400, 'BAD_MAPS_LINK', 'maps_link must be an https link from Google Maps, OpenStreetMap or Apple Maps'); f.maps_link = ok; }
  }
  // staff-only field: keeps a phone number (that is its purpose) but never links, UPI ids or handles
  if (has('emergency_contact')) { const r = maskField(str(b.emergency_contact, 600, 'emergency_contact'), 'emergency_contact', { allowPhone: true }); if (r.warning) warnings.push(r.warning); f.emergency_contact = r.text; }
  if (has('city_id')) {
    if (b.city_id != null && typeof b.city_id !== 'string') throw err(400, 'VALIDATION', 'city_id must be text');
    if (b.city_id && !ctx.get('SELECT 1 x FROM cities WHERE id=?', b.city_id)) throw err(400, 'VALIDATION', 'unknown city_id');
    f.city_id = b.city_id || null;
  }
  for (const k of ['lat', 'lng']) if (has(k)) {
    if (b[k] === null) { f[k] = null; continue; }
    const ok = typeof b[k] === 'number' || (typeof b[k] === 'string' && b[k].trim() !== '');
    const n = ok ? Number(b[k]) : NaN, lim = k === 'lat' ? 90 : 180;
    if (!isFinite(n) || Math.abs(n) > lim) throw err(400, 'VALIDATION', `${k} must be a number between -${lim} and ${lim}`);
    f[k] = n;
  }
  if (need('starts_at')) f.starts_at = iso(b.starts_at, 'starts_at');
  if (!partial && f.starts_at && Date.parse(f.starts_at) <= ctx.nowMs()) throw err(400, 'VALIDATION', 'Start date must be in the future');
  if (!has('ends_at') && has('duration_min') && f.starts_at) { const dm = int(b.duration_min, 'duration_min', 10, 1440); f.ends_at = new Date(Date.parse(f.starts_at) + dm * 60000).toISOString(); }
  else if (need('ends_at')) f.ends_at = iso(b.ends_at, 'ends_at');
  if (f.starts_at && f.ends_at && f.ends_at <= f.starts_at) throw err(400, 'VALIDATION', 'ends_at must be after starts_at');
  if (has('duration_min')) f.duration_min = b.duration_min == null ? null : int(b.duration_min, 'duration_min', 10, 1440);
  if (has('micro_plan')) f.micro_plan = b.micro_plan ? 1 : 0;
  if (f.micro_plan) {
    const dm = f.duration_min ?? (f.starts_at && f.ends_at ? Math.round((Date.parse(f.ends_at) - Date.parse(f.starts_at)) / 60000) : null);
    if (dm == null || dm > 120) throw err(400, 'MICRO_TOO_LONG', 'Weekday micro-plans must be 120 minutes or shorter (send duration_min <= 120)');
    f.duration_min = dm;
  }
  if (has('office_zone')) f.office_zone = mk(str(b.office_zone, 60, 'office_zone'), 'office_zone');
  if (has('collection')) f.collection = strList(b.collection, 'collection', 5, 40).map((x) => x.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40)).filter(Boolean);
  if (has('community_ids')) {
    const ids = strList(b.community_ids, 'community_ids', 5, 60);
    for (const sl of ids) if (!ctx.get('SELECT 1 x FROM communities WHERE slug=?', sl)) throw err(400, 'VALIDATION', `unknown community: ${sl}`);
    f.community_ids = ids;
  }
  if (has('difficulty')) f.difficulty = b.difficulty == null ? null : oneOf(b.difficulty, ['easy', 'moderate', 'hard'], 'difficulty');
  for (const k of ['vibe_tags', 'inclusions', 'exclusions']) if (has(k)) f[k] = strList(b[k], k, 20, 80).map((x) => mk(x, k));
  if (has('icebreakers')) f.icebreakers = strList(b.icebreakers, 'icebreakers', 5, 160).map((x) => mk(x, 'icebreakers'));
  if (has('price_paise')) f.price_paise = int(b.price_paise, 'price_paise', 0, 5000000);
  if (need('min_seats')) f.min_seats = int(b.min_seats, 'min_seats', 1, 500);
  if (need('max_seats')) f.max_seats = int(b.max_seats, 'max_seats', 1, 500);
  if (f.min_seats && f.max_seats && f.max_seats < f.min_seats) throw err(400, 'VALIDATION', 'max_seats must be >= min_seats');
  if (f.min_seats && f.min_seats < 4) warnings.push({ code: 'MIN_SEATS_LOW', message: 'Groups under 4 feel awkward and are fragile if one person drops. We recommend min_seats of 4 or more.' });
  if (has('join_mode')) f.join_mode = oneOf(b.join_mode, ['auto', 'approval'], 'join_mode');
  if (has('visibility')) f.visibility = oneOf(b.visibility, ['public', 'unlisted'], 'visibility');
  if (has('decision_deadline') && b.decision_deadline) f.decision_deadline = iso(b.decision_deadline, 'decision_deadline');
  if (has('min_policy')) f.min_policy = oneOf(b.min_policy, ['auto_cancel_refund', 'extend', 'run_anyway'], 'min_policy');
  const dep = b.deposit || {};
  const dm = has('deposit_mode') ? b.deposit_mode : dep.mode, da = has('deposit_amount') ? b.deposit_amount : dep.amount, dc = has('deposit_cap') ? b.deposit_cap : dep.cap;
  if (dm !== undefined) {
    f.deposit_mode = oneOf(dm, ['none', 'fixed', 'percent'], 'deposit.mode');
    if (f.deposit_mode === 'none') { f.deposit_amount = 0; f.deposit_cap = 0; }
    else if (f.deposit_mode === 'fixed') { f.deposit_amount = int(da, 'deposit.amount', 100, 1000000); f.deposit_cap = 0; }
    else { f.deposit_amount = int(da, 'deposit.amount (percent)', 1, 100); f.deposit_cap = dc == null ? 0 : int(dc, 'deposit.cap', 0, 1000000); }
  }
  if (has('refund_tiers')) {
    f.refund_tiers = validateTiers(b.refund_tiers);
  }
  if (has('no_show_rule')) f.no_show_rule = oneOf(b.no_show_rule, ['forfeit', 'refund'], 'no_show_rule');
  if (has('gender_rule')) f.gender_rule = oneOf(b.gender_rule, ['any', 'women_only'], 'gender_rule');
  if (has('require_verified_gender')) {
    f.require_verified_gender = b.require_verified_gender ? 1 : 0;
    if (f.require_verified_gender && f.gender_rule !== undefined && f.gender_rule !== 'women_only') throw err(400, 'VALIDATION', 'require_verified_gender only works with gender_rule women_only');
    if (f.require_verified_gender && !partial && f.gender_rule !== 'women_only') throw err(400, 'VALIDATION', 'require_verified_gender only works with gender_rule women_only');
  }
  if (has('max_pct_men')) f.max_pct_men = b.max_pct_men == null ? null : int(b.max_pct_men, 'max_pct_men', 10, 100);
  if (has('age_min')) f.age_min = int(b.age_min, 'age_min', 0, 99);
  if (has('chat_mode')) f.chat_mode = oneOf(b.chat_mode, ['open', 'announcement_only'], 'chat_mode');
  if (has('first_timer_buddy')) f.first_timer_buddy = b.first_timer_buddy ? 1 : 0;
  if (has('waiver_required')) f.waiver_required = b.waiver_required ? 1 : 0;
  if (has('recurring_rule')) f.recurring_rule = b.recurring_rule == null ? null : { freq: 'weekly', count: Math.min(12, Math.max(1, parseInt(b.recurring_rule.count, 10) || 4)) };
  if (!partial) checkDeposit({ price_paise: f.price_paise || 0, deposit_mode: f.deposit_mode || 'none', deposit_amount: f.deposit_amount || 0, deposit_cap: f.deposit_cap || 0 });
  if (f.deposit_mode && f.deposit_mode !== 'none' && f.refund_tiers === undefined && !partial) f.refund_tiers = DEFAULT_TIERS;
  return { fields: f, warnings };
}

export const MAX_DEPOSIT_PAISE = 200000, MAX_FREE_EVENT_DEPOSIT_PAISE = 50000;
export function checkDeposit(m) {
  if (!m.deposit_mode || m.deposit_mode === 'none') return;
  const price = m.price_paise || 0;
  const bad = (msg) => err(400, 'DEPOSIT_TOO_HIGH', msg);
  if (m.deposit_mode === 'fixed') {
    if (price > 0 && m.deposit_amount > price) throw bad(`Deposit (${inr(m.deposit_amount)}) cannot be more than the ticket price (${inr(price)}).`);
    if (price === 0 && m.deposit_amount > MAX_FREE_EVENT_DEPOSIT_PAISE) throw bad(`For a free plan the deposit can be at most ${inr(MAX_FREE_EVENT_DEPOSIT_PAISE)}.`);
    if (m.deposit_amount > MAX_DEPOSIT_PAISE) throw bad(`Deposit cannot be more than ${inr(MAX_DEPOSIT_PAISE)}.`);
  } else {
    if (m.deposit_cap > MAX_DEPOSIT_PAISE) throw bad(`Deposit cap cannot be more than ${inr(MAX_DEPOSIT_PAISE)}.`);
    if (price > 0 && m.deposit_cap > price) throw bad(`Deposit cap (${inr(m.deposit_cap)}) cannot be more than the ticket price (${inr(price)}).`);
    const per = Math.round(price * m.deposit_amount / 100), eff = m.deposit_cap > 0 ? Math.min(per, m.deposit_cap) : per;
    if (eff > MAX_DEPOSIT_PAISE) throw bad(`Deposit cannot be more than ${inr(MAX_DEPOSIT_PAISE)}; set a lower cap.`);
  }
}

export function defaultDeadline(ctx, startsAtIso) {
  const s = Date.parse(startsAtIso), now = ctx.nowMs();
  let d = s - 48 * HOUR;
  if (d <= now + HOUR) d = s - 24 * HOUR;
  if (d <= now + HOUR) d = now + (s - now) / 2;
  return new Date(d).toISOString();
}

/** Validate custom venue lat/lng against the city bounding box; fall back to a named-area preset. Mutates f. */
export function resolveLocation(ctx, f, cityId, ev = null) {
  const hasLat = f.lat !== undefined, hasLng = f.lng !== undefined;
  if (hasLat !== hasLng) throw err(400, 'VALIDATION', 'lat and lng must be sent together');
  const city = ctx.get('SELECT * FROM cities WHERE id=?', cityId);
  if (hasLat && f.lat !== null) {
    const bb = cityBBox(cityId);
    if (bb && (f.lat < bb.min_lat || f.lat > bb.max_lat || f.lng < bb.min_lng || f.lng > bb.max_lng))
      throw err(400, 'LOCATION_OUT_OF_CITY', `That pin is outside ${city?.name || 'the chosen city'}. Pick a point inside the city, or choose another city.`);
    f.location_source = 'custom';
    return;
  }
  if (hasLat) { f.location_source = null; return; } // explicit null/null
  const area = f.area !== undefined ? f.area : ev?.area;
  const keepsCustom = ev && ev.location_source === 'custom' && ev.lat != null;
  if (keepsCustom || !area || !city) return;
  if (ev && ev.lat != null && f.area === undefined) return;
  const a = String(area).toLowerCase().trim();
  const hit = jparse(city.areas, []).find((x) => { const n = x.name.toLowerCase(), first = n.split(' / ')[0]; return a === n || a === first || a.startsWith(first) || n.startsWith(a); });
  if (hit) { f.lat = hit.lat; f.lng = hit.lng; f.location_source = 'preset'; }
}

export function createDraft(ctx, host, body, extra = {}) {
  const { fields, warnings } = validateEventInput(ctx, body, { ownerUserId: host.user_id });
  if (!fields.decision_deadline) fields.decision_deadline = defaultDeadline(ctx, fields.starts_at);
  checkDeadline(fields);
  if (fields.gender_rule === 'women_only') fields.vibe_tags = Array.from(new Set([...(fields.vibe_tags || []), 'women-only']));
  const city = fields.city_id || host.city_id || 'blr';
  resolveLocation(ctx, fields, city);
  const ev = insertEventRaw(ctx, { ...fields, ...extra, city_id: city, host_id: host.id, status: 'draft' });
  if (fields.photos) syncEventMedia(ctx, ev.id, [], fields.photos);
  const co = Array.isArray(body.cohost_phones) ? body.cohost_phones : [];
  addCohosts(ctx, ev.id, co);
  refreshRiskFlags(ctx, ev.id);
  return { event: getEvent(ctx, ev.id), warnings };
}
function checkDeadline(f) {
  if (f.decision_deadline && f.starts_at && Date.parse(f.starts_at) - Date.parse(f.decision_deadline) < 0)
    throw err(400, 'VALIDATION', 'decision_deadline must be before the event starts');
}
/** Invite (never directly add) co-hosts. Same answer whether or not the numbers belong to a Chalo account. */
export function addCohosts(ctx, evId, phones, invitedBy) {
  const ev = getEvent(ctx, evId);
  const by = invitedBy || ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
  inviteCohosts(ctx, ev, by, phones);
}

const LOCKED_AFTER_PUBLISH = ['micro_plan', 'price_paise', 'min_seats', 'deposit_mode', 'deposit_amount', 'deposit_cap', 'join_mode', 'starts_at', 'ends_at', 'gender_rule', 'refund_tiers', 'no_show_rule', 'visibility', 'max_pct_men', 'kind', 'require_verified_gender'];
const LOCATION_KEYS = ['venue_name', 'meeting_point', 'maps_link', 'area', 'lat', 'lng'];
const KNOWN_BODY_KEYS = new Set(['title', 'description', 'category', 'kind', 'itinerary', 'cover', 'photos', 'area', 'venue_name', 'meeting_point', 'what_to_bring', 'rain_plan', 'maps_link', 'emergency_contact',
  'city_id', 'lat', 'lng', 'starts_at', 'ends_at', 'difficulty', 'vibe_tags', 'inclusions', 'exclusions', 'icebreakers', 'cover_photo_index', 'price_paise', 'min_seats', 'max_seats', 'join_mode', 'visibility', 'decision_deadline', 'min_policy',
  'deposit', 'deposit_mode', 'deposit_amount', 'deposit_cap', 'refund_tiers', 'no_show_rule', 'gender_rule', 'require_verified_gender', 'max_pct_men', 'age_min', 'chat_mode', 'first_timer_buddy', 'waiver_required', 'recurring_rule', 'cohost_phones', 'duration_min', 'micro_plan', 'office_zone', 'collection', 'community_ids']);
export function updateEvent(ctx, ev, body) {
  const ownerUserId = ctx.get('SELECT user_id FROM hosts WHERE id=?', ev.host_id)?.user_id;
  const { fields, warnings } = validateEventInput(ctx, body, { partial: true, ownerUserId, existingPhotos: jparse(ev.photos, []) });
  const ignored_fields = Object.keys(body).filter((k) => !KNOWN_BODY_KEYS.has(k));
  if (['completed', 'cancelled', 'running'].includes(ev.status)) throw err(409, 'EVENT_CLOSED', 'This event can no longer be edited');
  const same = (k) => (JSON_COLS.includes(k) ? JSON.stringify(fields[k]) === JSON.stringify(jparse(ev[k], null)) : String(fields[k]) === String(ev[k]));
  if (ev.status === 'draft' && ev.source_request_id) {
    for (const k of ['title', 'category', 'city_id', 'community_ids']) if (fields[k] !== undefined && !same(k)) throw err(409, 'REQUEST_LOCKED', `${k} is fixed by the plan request this draft fulfils until it is published`);
  }
  if (ev.status !== 'draft') {
    for (const k of LOCKED_AFTER_PUBLISH) if (fields[k] !== undefined && !same(k)) throw err(409, 'FIELD_LOCKED', `${k} cannot change after publishing${k === 'starts_at' || k === 'ends_at' ? ' (use postpone for time changes)' : ''}`);
    if (fields.max_seats !== undefined && fields.max_seats < ev.max_seats) throw err(409, 'FIELD_LOCKED', 'max_seats can only increase after publishing');
    if (fields.decision_deadline !== undefined && fields.decision_deadline !== ev.decision_deadline) {
      if (ev.deadline_locked) throw err(409, 'FIELD_LOCKED', 'decision_deadline cannot change once the plan has met its minimum');
      if (fields.decision_deadline <= ctx.nowISO()) throw err(400, 'VALIDATION', 'decision_deadline must be in the future');
    }
  } else if (fields.starts_at !== undefined && fields.starts_at !== ev.starts_at && Date.parse(fields.starts_at) <= ctx.nowMs()) throw err(400, 'VALIDATION', 'Start date must be in the future');
  resolveLocation(ctx, fields, fields.city_id || ev.city_id, ev);
  const merged = { ...ev, ...fields };
  if (fields.cover_photo_index != null && fields.cover_photo_index >= (fields.photos || jparse(ev.photos, [])).length) throw err(400, 'VALIDATION', 'cover_photo_index must point at one of the photos');
  if (merged.require_verified_gender && merged.gender_rule !== 'women_only') throw err(400, 'VALIDATION', 'require_verified_gender only works with gender_rule women_only');
  if (merged.max_seats < merged.min_seats) throw err(400, 'VALIDATION', 'max_seats must be >= min_seats');
  if (merged.ends_at <= merged.starts_at) throw err(400, 'VALIDATION', 'ends_at must be after starts_at');
  checkDeadline(merged);
  if (ev.status === 'draft') checkDeposit(merged);
  if (fields.photos && fields.cover_photo_index === undefined && ev.cover_photo_index != null && ev.cover_photo_index >= fields.photos.length) fields.cover_photo_index = null;
  const sets = [], vals = [];
  for (const [k, v] of Object.entries(fields)) { sets.push(`${k}=?`); vals.push(JSON_COLS.includes(k) ? jstr(v) : v); }
  if (sets.length) ctx.run(`UPDATE events SET ${sets.join(',')}, updated_at=? WHERE id=?`, ...vals, ctx.nowISO(), ev.id);
  if (fields.photos) { syncEventMedia(ctx, ev.id, jparse(ev.photos, []), fields.photos); }
  if (Array.isArray(body.cohost_phones)) addCohosts(ctx, ev.id, body.cohost_phones);
  if (ev.status !== 'draft' && LOCATION_KEYS.some((k) => fields[k] !== undefined && !same(k))) {
    for (const r of ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','maybe','waitlist')`, ev.id))
      notify(ctx, r.user_id, 'event_updated', 'Plan location updated', `${ev.title}: the host updated the venue or meeting point. Please check the plan details.`, ev.id);
  }
  refreshRiskFlags(ctx, ev.id);
  return { event: getEvent(ctx, ev.id), warnings, ignored_fields };
}

export function publishEvent(ctx, ev, actorId, opts = {}) {
  return tx(ctx, () => {
    if (ev.status !== 'draft') throw err(409, 'ILLEGAL_EVENT_TRANSITION', 'Only drafts can be published');
    const miss = ['title', 'meeting_point', 'area', 'starts_at'].filter((k) => !ev[k]);
    if (miss.length) throw err(400, 'VALIDATION', `Missing before publishing: ${miss.join(', ')}`);
    if (ev.starts_at <= ctx.nowISO()) throw err(400, 'VALIDATION', 'starts_at must be in the future');
    let dl = ev.decision_deadline;
    if (dl <= ctx.nowISO() || dl >= ev.starts_at) dl = defaultDeadline(ctx, ev.starts_at);
    // snapshot the refund policy (normalised) so later edits to defaults can never change what attendees agreed to
    const tiers = jstr(sortedTiers(ev));
    ctx.run('UPDATE events SET decision_deadline=?, published_at=?, refund_tiers=? WHERE id=?', dl, ctx.nowISO(), tiers, ev.id);
    const out = transitionEvent(ctx, ev.id, 'published', { actor: actorId });
    const hours = Number(opts.early_access_hours);
    if (hours > 0 && hours <= 24) ctx.run('UPDATE events SET early_access_until=? WHERE id=?', new Date(ctx.nowMs() + hours * HOUR).toISOString(), ev.id);
    for (const hook of publishHooks) hook(ctx, getEvent(ctx, ev.id), opts);
    const warnings = ev.min_seats < 4 ? [{ code: 'MIN_SEATS_LOW', message: 'Groups under 4 are fragile; consider min_seats >= 4.' }] : [];
    if (ev.lat == null || ev.lng == null) warnings.push({ code: 'NO_COORDS', message: 'No map location set, so this plan will not show up in "near me" searches. Pick a named area or drop a pin.' });
    return { event: getEvent(ctx, ev.id), warnings };
  });
}

const sortedTiers = (ev) => [...(jparse(ev.refund_tiers, null) || DEFAULT_TIERS)].sort((a, b) => b.hours_before - a.hours_before);

/** What is still missing before a draft can be published (UI checklist). */
export function missingForPublish(ev) {
  return ['title', 'meeting_point', 'area', 'starts_at'].filter((k) => !ev[k]);
}

/** Delete a draft/cancelled event and its uploaded photos. */
export function deleteEvent(ctx, ev) {
  if (!['draft', 'cancelled'].includes(ev.status)) throw err(409, 'CANNOT_DELETE', 'Only drafts and cancelled plans can be deleted. Cancel the plan first.');
  return tx(ctx, () => {
    deleteEventMedia(ctx, ev);
    for (const t of ['event_sessions', 'event_cohosts', 'cohost_invites', 'event_nudges', 'would_meet_again']) ctx.run(`DELETE FROM ${t} WHERE event_id=?`, ev.id);
    ctx.run('DELETE FROM share_links WHERE event_id=?', ev.id);
    const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id);
    if (room) { for (const t of ['chat_memberships', 'messages', 'polls']) ctx.run(`DELETE FROM ${t} WHERE room_id=?`, room.id); ctx.run('DELETE FROM chat_rooms WHERE id=?', room.id); }
    // registrations/payments keep history: cancelled events may carry refunds, so only delete when nothing financial exists
    if (ctx.get('SELECT 1 x FROM payments WHERE event_id=?', ev.id) || ctx.get('SELECT 1 x FROM registrations WHERE event_id=?', ev.id)) {
      ctx.run('UPDATE events SET photos=NULL, cover_photo_index=NULL, updated_at=? WHERE id=?', ctx.nowISO(), ev.id);
      audit(ctx, 'host', 'event.delete_soft', 'event', ev.id, null);
      return { deleted: false, archived: true, id: ev.id };
    }
    ctx.run('DELETE FROM events WHERE id=?', ev.id);
    audit(ctx, 'host', 'event.delete', 'event', ev.id, null);
    return { deleted: true, id: ev.id };
  });
}

export function cloneEvent(ctx, ev, { starts_at, shift_days = 7, extra = {} } = {}) {
  const dur = Date.parse(ev.ends_at) - Date.parse(ev.starts_at);
  const s = starts_at ? Date.parse(starts_at) : Date.parse(ev.starts_at) + shift_days * DAY;
  if (isNaN(s)) throw err(400, 'VALIDATION', 'bad starts_at');
  const copy = { ...ev };
  for (const k of ['id', 'slug', 'share_token', 'created_at', 'updated_at', 'published_at', 'confirm_window_opened_at', 'postponed_free_cancel_until', 'cancel_reason', 'deadline_extended_at', 'early_access_until', 'priority_until', 'priority_from_event_id', 'auto_publish_at', 'series_state', 'series_index', 'source_request_id', 'risk_flags', 'risk_dismissed']) delete copy[k];
  Object.assign(copy, { status: 'draft', starts_at: new Date(s).toISOString(), ends_at: new Date(s + dur).toISOString(), extensions_used: 0, deadline_locked: 0, force_confirmed: 0, series_id: ev.series_id || ev.id, demo: ev.demo });
  copy.decision_deadline = defaultDeadline(ctx, copy.starts_at);
  Object.assign(copy, extra);
  const n = insertEventRaw(ctx, copy);
  for (const c of ctx.all('SELECT user_id FROM event_cohosts WHERE event_id=?', ev.id)) ctx.run('INSERT OR IGNORE INTO event_cohosts VALUES (?,?)', n.id, c.user_id);
  return n;
}

export const parseEvent = (ev) => {
  const o = { ...ev };
  for (const c of JSON_COLS) o[c] = jparse(ev[c], c === 'cover' || c === 'recurring_rule' ? null : []);
  return o;
};
export { haversineKm, round1 };
