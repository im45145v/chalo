import express from 'express';
import crypto from 'node:crypto';
import { err, uuid, token, jparse, maskField, firstName, haversineKm, round1, roundCoord, istMidnight, istDow, DAY, HOUR, ageFromDob } from './util.js';
import * as L from './lifecycle.js';
import * as pay from './payments.js';
import * as E from './events.js';
import * as S from './serializers.js';
import * as C from './chat.js';
import { seedAll } from './seed.js';
import { cityBBox } from './cities.js';
import { resolveSession, createSession, bearerOf } from './session.js';
import * as CH from './cohosts.js';
import { renderRow } from './outbound.js';
import { availableLocales, isSupportedLocale, normalizeLocale } from '../shared/i18n.js';
import { nextAction } from './plans.js';
import { mountRound3 } from './routes_r3.js';
import { mountRound5 } from './r5/index.js';
import { mountRound6, requireNote } from './r6.js';
import './r5/hooks.js';
import * as INV from './r5/invites.js';
import { attendeeReliability, womenHosted } from './r5/derive.js';
import * as CREW from './r5/crews.js';
import { parseNl } from './r5/nl.js';

const h = (fn) => (req, res, next) => { try { const r = fn(req, res, next); if (r !== undefined && !res.headersSent) res.json(r); } catch (e) { next(e); } };

/** prefs: whitelisted keys only, booleans / small enums, <= 2KB. Unknown keys are rejected so nobody can park blobs in their profile. */
export const PREF_KEYS = {
  hide_familiar: 'bool', show_familiar_women_only: 'bool', accept_thanks: 'bool', notify_whatsapp: 'bool', notify_sms: 'bool', notify_email: 'bool', notify_push: 'bool', quiet_hours: 'bool',
  weekly_digest: 'bool', marketing: 'bool', locale: ['en', 'hinglish', 'hi', 'hi-Latn', 'te', 'kn'], notify_radius: 'radius', notify_radius_km: 'radius', channels: 'channels', theme: ['light', 'dark', 'system'],
};
export function validatePrefs(p) {
  if (typeof p !== 'object' || p === null || Array.isArray(p)) throw err(400, 'VALIDATION', 'prefs object');
  if (JSON.stringify(p).length > 2048) throw err(413, 'TOO_LARGE', 'prefs must be at most 2KB');
  const out = {};
  for (const [k, v] of Object.entries(p)) {
    const spec = Object.hasOwn(PREF_KEYS, k) ? PREF_KEYS[k] : undefined;
    if (!spec) throw err(400, 'VALIDATION', `unknown pref "${k}"; allowed: ${Object.keys(PREF_KEYS).join(', ')}`);
    if (spec === 'bool') { if (typeof v !== 'boolean') throw err(400, 'VALIDATION', `pref ${k} must be true or false`); }
    else if (spec === 'channels') { if (typeof v !== 'object' || v === null || Array.isArray(v) || Object.entries(v).some(([ck, cv]) => !['whatsapp', 'sms', 'email', 'push'].includes(ck) || typeof cv !== 'boolean')) throw err(400, 'VALIDATION', 'pref channels must be {whatsapp,sms,email,push: true|false}'); }
    else if (spec === 'radius') { if (v !== null && (!Number.isInteger(v) || v < 1 || v > 100)) throw err(400, 'VALIDATION', `pref ${k} must be a whole number 1-100 or null`); }
    else if (!spec.includes(v)) throw err(400, 'VALIDATION', `pref ${k} must be one of ${spec.join('|')}`);
    out[k] = v;
  }
  return out;
}
export function buildRouter(ctx) {
  const r = express.Router();

  // ---- auth middleware
  r.use((req, _res, next) => { try { if (req.user === undefined) req.user = resolveSession(ctx, req); } catch (e) { return next(e); } next(); }); // app.js normally did this already (rate limiter needs it)
  const need = (req) => { if (!req.user) throw err(401, 'AUTH_REQUIRED', 'Please log in'); return req.user; };
  const hostOf = (u) => ctx.get('SELECT * FROM hosts WHERE user_id=?', u.id) || ctx.get('SELECT h.* FROM hosts h JOIN host_members m ON m.host_id=h.id WHERE m.user_id=?', u.id);
  const needHost = (req) => { const u = need(req); const ho = hostOf(u); if (!ho) throw err(403, 'HOST_REQUIRED', 'Create a host profile first'); return ho; };
  const resolveEvent = (idOrSlug) => ctx.get('SELECT * FROM events WHERE id=? OR slug=?', idOrSlug, idOrSlug) || (() => { throw err(404, 'EVENT_NOT_FOUND', 'Event not found'); })();
  const staffEvent = (req, ownerOnly = false) => {
    const u = need(req); const ev = resolveEvent(req.params.id);
    if (!(ownerOnly ? L.isOwner(ctx, ev, u.id) : L.isStaff(ctx, ev, u.id))) throw err(403, 'FORBIDDEN', 'Host only');
    return ev;
  };
  const needAdmin = (req) => { const u = need(req); if (!u.is_admin) throw err(403, 'ADMIN_ONLY', 'Admins only'); return u; };
  const tokenFor = (userId) => { const t = token(24); createSession(ctx, t, userId); return t; };
  const cleanName = (name) => { if (maskField(name, 'name').warning) throw err(400, 'BAD_NAME', 'Names cannot contain phone numbers, links or social handles'); };
  const normPhone = (p) => { const d = String(p || '').replace(/\D/g, '').slice(-10); if (!/^[6-9]\d{9}$/.test(d)) throw err(400, 'BAD_PHONE', 'Enter a valid 10-digit Indian mobile number'); return '+91' + d; };
  const meOut = (u) => ({ ...S.meView(u), is_host: !!hostOf(u), locale: normalizeLocale(u.language), available_locales: availableLocales(), unread_notifications: ctx.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', u.id).n });
  const strictCoord = (v, lim, name) => { const ok = typeof v === 'number' || (typeof v === 'string' && v.trim() !== ''); const n = ok ? Number(v) : NaN; if (!isFinite(n) || Math.abs(n) > lim) throw err(400, 'VALIDATION', `${name} must be a number between -${lim} and ${lim}`); return n; };

  // ---- misc
  r.get('/health', h(() => ({ ok: true, now: ctx.nowISO(), dev_tools: ctx.devTools })));
  r.get('/healthz', h(() => { ctx.get('SELECT 1 x'); return { ok: true, uptime_s: Math.round(process.uptime()), db: true }; }));
  r.get('/cities', h(() => ({ cities: ctx.all('SELECT * FROM cities').map((c) => ({ ...c, areas: jparse(c.areas, []), bbox: cityBBox(c.id) })) })));
  r.get('/locales', h(() => ({ default: 'en', locales: availableLocales(), hide_below_coverage: 60 })));

  // ---- auth (real clock for rate limits)
  const OT = ctx.otp, clientIp = (req) => String(req.ip || req.socket?.remoteAddress || 'unknown');
  const checkOtpEnabled = () => { if (!ctx.otpService.enabled) throw err(503, 'OTP_NOT_CONFIGURED', 'Login by OTP is not available right now. Please try again later.'); };
  r.post('/auth/otp', h((req) => {
    const phone = normPhone(req.body?.phone), ip = clientIp(req);
    checkOtpEnabled();
    OT.sweep();
    if (OT.bump(OT.sends, phone) > 5 || OT.bump(OT.ipSends, ip) > 20) throw err(429, 'OTP_RATE_LIMITED', 'Too many OTP requests. Try again in a few minutes.');
    ctx.otpService.send(phone);
    // identical for new and existing numbers: whether a profile is needed is only revealed after the OTP is proven (verify)
    return { sent: true, ...(ctx.devTools ? { dev_otp: ctx.otpCode } : {}) };
  }));
  r.post('/auth/verify', h((req, res) => {
    const b = req.body || {}, phone = normPhone(b.phone), ip = clientIp(req), pairKey = phone + '|' + ip;
    OT.sweep();
    if (OT.count(OT.fails, pairKey) >= 5) throw err(429, 'OTP_LOCKED', 'Too many wrong attempts. Try again later.');
    // global per-phone soft cap: never locks the real user out, only slows guessing down (exponential backoff, max 5 min)
    const pf = OT.count(OT.phoneFails, phone);
    if (pf >= 10) {
      const waitMs = Math.min(300000, 1000 * 2 ** (pf - 10)), left = OT.last(OT.phoneFails, phone) + waitMs - Date.now();
      if (left > 0) { res.set('Retry-After', String(Math.ceil(left / 1000))); throw err(429, 'OTP_DELAYED', 'Too many wrong attempts for this number. Please wait a moment and try again.', { retry_after_s: Math.ceil(left / 1000) }); }
    }
    checkOtpEnabled();
    if (!ctx.otpService.verify(phone, b.otp)) { OT.bump(OT.fails, pairKey); OT.bump(OT.phoneFails, phone); throw err(401, 'BAD_OTP', 'Wrong OTP'); }
    let u = ctx.get('SELECT * FROM users WHERE phone=?', phone);
    if (!u) {
      const name = typeof b.name === 'string' ? b.name.trim() : '';
      if (!name) return { new_user: true, needs_profile: true, token: null, user: null };
      if (name.length > 60) throw err(400, 'VALIDATION', 'name too long');
      cleanName(name);
      if (b.gender != null && !['female', 'male', 'other'].includes(b.gender)) throw err(400, 'VALIDATION', 'gender must be female|male|other');
      if (b.dob) { if (typeof b.dob !== 'string') throw err(400, 'VALIDATION', 'bad dob'); const a = ageFromDob(b.dob, ctx.nowMs()); if (a == null) throw err(400, 'VALIDATION', 'bad dob'); if (a < 18) throw err(403, 'UNDERAGE', 'Chalo is for 18+'); }
      else if (!b.adult_confirmed) throw err(400, 'ADULT_REQUIRED', 'Please confirm you are 18+');
      if (b.city_id && !ctx.get('SELECT 1 x FROM cities WHERE id=?', b.city_id)) throw err(400, 'VALIDATION', 'unknown city_id');
      const id = uuid();
      ctx.run('INSERT INTO users(id,phone,name,gender,dob,avatar,language,city_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)', id, phone, name, b.gender || null, b.dob || null, JSON.stringify(S.avatarFor(name)), 'en', b.city_id || null, ctx.nowISO());
      u = ctx.get('SELECT * FROM users WHERE id=?', id);
      CH.linkInvitesOnSignup(ctx, u);
    }
    if (!u.is_admin && ctx.adminPhones().includes(u.phone)) { ctx.run('UPDATE users SET is_admin=1 WHERE id=?', u.id); u = ctx.get('SELECT * FROM users WHERE id=?', u.id); } // ADMIN_PHONES bootstrap
    return { token: tokenFor(u.id), user: meOut(u), new_user: false };
  }));
  r.post('/auth/logout', h((req) => { const t = bearerOf(req); if (t) ctx.run('DELETE FROM sessions WHERE token=?', t); return { ok: true }; }));
  r.post('/auth/logout-all', h((req) => { const u = need(req); const n = ctx.run('DELETE FROM sessions WHERE user_id=?', u.id).changes; return { ok: true, revoked: n }; }));

  // ---- me
  r.get('/me', h((req) => ({ user: meOut(need(req)) , ...meOut(need(req)) })));
  r.patch('/me', h((req) => {
    const u = need(req), b = req.body || {}, sets = {};
    if (b.name !== undefined) { if (typeof b.name !== 'string' || !b.name.trim() || b.name.length > 60) throw err(400, 'VALIDATION', 'bad name'); cleanName(b.name); sets.name = b.name.trim(); }
    if (b.gender !== undefined) {
      if (!['female', 'male', 'other'].includes(b.gender)) throw err(400, 'VALIDATION', 'bad gender');
      if (u.gender && u.gender !== b.gender) throw err(409, 'GENDER_LOCKED', 'Gender cannot be changed once set (it keeps women-only plans safe). Contact support if this is a mistake.');
      sets.gender = b.gender;
    }
    if (b.dob !== undefined) { if (typeof b.dob !== 'string') throw err(400, 'VALIDATION', 'dob must be YYYY-MM-DD'); const a = ageFromDob(b.dob, ctx.nowMs()); if (a == null || a < 18) throw err(400, 'VALIDATION', 'dob must make you 18+'); sets.dob = b.dob; }
    const warnings = [];
    if (b.bio !== undefined) { if (typeof b.bio !== 'string') throw err(400, 'VALIDATION', 'bio must be text'); const m = maskField(String(b.bio).slice(0, 300), 'bio'); sets.bio = m.text; if (m.warning) warnings.push(m.warning); }
    if (b.language !== undefined) { if (typeof b.language !== 'string' || !isSupportedLocale(b.language)) throw err(400, 'VALIDATION', 'language must be en|hinglish|hi-Latn|te|kn'); sets.language = b.language === 'hinglish' ? 'hinglish' : normalizeLocale(b.language); }
    if (b.city_id !== undefined) { if (b.city_id !== null && typeof b.city_id !== 'string') throw err(400, 'VALIDATION', 'city_id must be text'); if (b.city_id && !ctx.get('SELECT 1 x FROM cities WHERE id=?', b.city_id)) throw err(400, 'VALIDATION', 'unknown city'); sets.city_id = b.city_id; }
    if (b.prefs !== undefined) { sets.prefs = JSON.stringify({ ...jparse(u.prefs, {}), ...validatePrefs(b.prefs) }); }
    if (b.home_lat !== undefined || b.home_lng !== undefined) {
      if (b.home_lat === null) { sets.home_lat = null; sets.home_lng = null; }
      else { const la = strictCoord(b.home_lat, 90, 'home_lat'), ln = strictCoord(b.home_lng, 180, 'home_lng'); sets.home_lat = roundCoord(la); sets.home_lng = roundCoord(ln); }
    }
    if (b.notify_radius_km !== undefined) { if (b.notify_radius_km !== null && (!Number.isInteger(b.notify_radius_km) || b.notify_radius_km < 1 || b.notify_radius_km > 100)) throw err(400, 'VALIDATION', 'notify_radius_km 1-100 or null'); sets.notify_radius_km = b.notify_radius_km; }
    const ks = Object.keys(sets);
    if (ks.length) ctx.run(`UPDATE users SET ${ks.map((k) => k + '=?').join(',')} WHERE id=?`, ...ks.map((k) => sets[k]), u.id);
    const nu = ctx.get('SELECT * FROM users WHERE id=?', u.id);
    return { user: meOut(nu), ...meOut(nu), warnings };
  }));
  const listNotifs = h((req) => {
    const u = need(req);
    const rows = ctx.all('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 100', u.id);
    return { notifications: rows.map((n) => { const t = renderRow(n, u); return { id: n.id, type: n.type, title: t.title, body: t.body, locale: t.locale, channels: jparse(n.channels, [{ channel: 'in_app', status: 'delivered' }]), event_id: n.event_id, data: jparse(n.data, null), read: !!n.read_at, read_at: n.read_at, created_at: n.created_at }; }),
      unread: ctx.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', u.id).n };
  });
  const readAllFn = (req) => { ctx.run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', ctx.nowISO(), need(req).id); return { ok: true, unread: 0 }; };
  r.get('/notifications', listNotifs); r.get('/me/notifications', listNotifs);
  r.post('/notifications/read-all', h(readAllFn));
  r.post('/notifications/read', h((req) => {
    const u = need(req), ids = req.body?.ids;
    if (Array.isArray(ids) && ids.length) { for (const id of ids.slice(0, 200)) ctx.run('UPDATE notifications SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL', ctx.nowISO(), String(id), u.id); return { ok: true, unread: ctx.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL', u.id).n }; }
    return readAllFn(req);
  }));

  // ---- events: browse
  const whenRange = (when) => {
    const now = ctx.nowMs(), t0 = istMidnight(now);
    if (when === 'today') return [now, t0 + DAY];
    if (when === 'tomorrow') return [t0 + DAY, t0 + 2 * DAY];
    if (when === 'weekend') { const dow = istDow(now); const sat = dow === 0 ? t0 - DAY : t0 + ((6 - dow + 7) % 7) * DAY; return [Math.max(now, sat), sat + 2 * DAY]; }
    if (when === 'next') { const dow = istDow(now); const mon = t0 + (((8 - dow) % 7) || 7) * DAY; return [mon, mon + 7 * DAY]; }
    return null;
  };
  const SIMILAR_VIBE = { 'no-icebreakers': 'introvert-friendly', 'introvert-friendly': 'beginner-friendly', 'women-only': 'women-friendly', '18+': 'beginner-friendly' };
  const RADIUS_LADDER = [2, 5, 10, 15, 25, 50, 100, 200];
  const parseEventFilters = (q) => {
    const f = {};
    if (q.when) { f.range = whenRange(q.when); if (!f.range) throw err(400, 'VALIDATION', 'when must be today|tomorrow|weekend|next'); f.when = q.when; }
    if (q.city) { const c = ctx.get('SELECT id FROM cities WHERE id=? OR LOWER(name)=LOWER(?)', q.city, q.city); if (!c) throw err(400, 'VALIDATION', 'unknown city'); f.city = c.id; }
    if (q.area) f.area = String(q.area).toLowerCase();
    if (q.category) f.category = q.category;
    if (q.maxPrice !== undefined && q.maxPrice !== '') { const mp = Number(q.maxPrice); if (!isFinite(mp)) throw err(400, 'VALIDATION', 'maxPrice must be a number (rupees)'); f.maxPrice = mp; }
    if (q.vibe) f.vibe = String(q.vibe);
    if (q.q) f.q = String(q.q).toLowerCase();
    if (q.micro_plan !== undefined && q.micro_plan !== '') f.micro = ['1', 'true', 'yes'].includes(String(q.micro_plan));
    const hhmm = (v, name) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v)); if (!m) throw err(400, 'VALIDATION', `${name} must be HH:MM (24h, IST)`); return Number(m[1]) * 60 + Number(m[2]); };
    if (q.after !== undefined && q.after !== '') f.after = hhmm(q.after, 'after');
    if (q.before !== undefined && q.before !== '') f.before = hhmm(q.before, 'before');
    if (q.weekday !== undefined && q.weekday !== '') {
      const v = String(q.weekday).toLowerCase();
      if (['1', 'true', 'yes'].includes(v)) f.weekdays = [1, 2, 3, 4, 5];
      else if (['0', 'false', 'no'].includes(v)) f.weekdays = [0, 6];
      else { const names = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }; const ds = v.split(',').map((x) => names[x.trim().slice(0, 3)]); if (ds.some((x) => x === undefined)) throw err(400, 'VALIDATION', 'weekday must be 1 (Mon-Fri), 0 (weekend) or day names like mon,tue'); f.weekdays = ds; }
    }
    if (q.office_zone) f.office_zone = String(q.office_zone).toLowerCase();
    if (q.community) f.community = String(q.community);
    if (q.collection) f.collection = String(q.collection).toLowerCase();
    if (q.women_hosted !== undefined && q.women_hosted !== '') f.women_hosted = ['1', 'true', 'yes'].includes(String(q.women_hosted));
    if (q.lat !== undefined || q.lng !== undefined || q.radius_km !== undefined) {
      const lat = q.lat === undefined || String(q.lat).trim() === '' ? NaN : Number(q.lat), lng = q.lng === undefined || String(q.lng).trim() === '' ? NaN : Number(q.lng);
      if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw err(400, 'VALIDATION', 'lat and lng required and valid');
      f.geo = { lat, lng };
      if (q.radius_km !== undefined && q.radius_km !== '' && q.radius_km !== 'any') {
        const rad = Number(q.radius_km); if (!isFinite(rad) || rad <= 0 || rad > 500) throw err(400, 'VALIDATION', 'radius_km must be 0-500');
        f.radius = rad;
      }
    }
    return f;
  };
  // custom pins are matched/measured on their ~1 km fuzzed position so radius queries cannot triangulate a private location
  const pubLat = (e) => (e.location_source === 'custom' && e.lat != null ? roundCoord(e.lat) : e.lat), pubLng = (e) => (e.location_source === 'custom' && e.lng != null ? roundCoord(e.lng) : e.lng);
  const applyEventFilters = (rows, f, skip = []) => rows.filter((e) => {
    if (f.range && !skip.includes('when') && !(Date.parse(e.starts_at) >= f.range[0] && Date.parse(e.starts_at) < f.range[1])) return false;
    if (f.city && e.city_id !== f.city) return false;
    if (f.area && !skip.includes('area') && !(e.area || '').toLowerCase().includes(f.area)) return false;
    if (f.category && !skip.includes('category') && e.category !== f.category) return false;
    if (f.maxPrice !== undefined && !skip.includes('maxPrice') && e.price_paise > f.maxPrice * 100) return false;
    if (f.vibe && !skip.includes('vibe') && !jparse(e.vibe_tags, []).includes(f.vibe)) return false;
    if (f.q && !skip.includes('q') && ![e.title, e.description, e.area, e.venue_name].some((x) => (x || '').toLowerCase().includes(f.q))) return false;
    if (f.micro !== undefined && !skip.includes('micro') && !!e.micro_plan !== f.micro) return false;
    if (f.after !== undefined || f.before !== undefined || f.weekdays) {
      const ist = new Date(Date.parse(e.starts_at) + 330 * 60000), mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
      if (f.after !== undefined && mins < f.after) return false;
      if (f.before !== undefined && mins > f.before) return false;
      if (f.weekdays && !f.weekdays.includes(ist.getUTCDay())) return false;
    }
    if (f.office_zone && !(e.office_zone || '').toLowerCase().includes(f.office_zone)) return false;
    if (f.community && !jparse(e.community_ids, []).includes(f.community)) return false;
    if (f.collection && !jparse(e.collection, []).includes(f.collection)) return false;
    if (f.women_hosted !== undefined && womenHosted(ctx, ctx.get('SELECT * FROM hosts WHERE id=?', e.host_id)) !== f.women_hosted) return false;
    if (f.radius !== undefined && !skip.includes('radius') && !(e.lat != null && haversineKm(f.geo.lat, f.geo.lng, pubLat(e), pubLng(e)) <= f.radius)) return false;
    return true;
  });
  const emptySuggestions = (all, f) => {
    const geo = f.geo, distOf = (e) => (geo && e.lat != null ? haversineKm(geo.lat, geo.lng, pubLat(e), pubLng(e)) : null);
    const nearest = (rows) => [...rows].sort((a, b) => (distOf(a) ?? 1e9) - (distOf(b) ?? 1e9) || a.starts_at.localeCompare(b.starts_at)).slice(0, 5);
    const out = { message: null, widen_radius_km: null, dropped_filter: null, alternative_vibe: null, nearest_matches: [] };
    const options = [];
    if (f.radius !== undefined) {
      const wider = applyEventFilters(all, f, ['radius']).filter((e) => e.lat != null);
      if (wider.length) {
        const near = nearest(wider), d = distOf(near[0]);
        if (d <= Math.max(f.radius * 3, 15)) {
          const ladder = RADIUS_LADDER.find((x) => x >= Math.ceil(d) && x > f.radius) || Math.ceil(d);
          options.push({ type: 'widen_radius', value: ladder, ids: near.map((e) => e.id) });
        }
      }
    }
    for (const name of ['vibe', 'q', 'category', 'maxPrice', 'area', 'when']) {
      if (f[name] === undefined || f[name] === null) continue;
      let rows = applyEventFilters(all, f, [name]);
      let alt = null;
      if (name === 'vibe' && SIMILAR_VIBE[f.vibe]) {
        const altRows = rows.filter((e) => jparse(e.vibe_tags, []).includes(SIMILAR_VIBE[f.vibe]));
        if (altRows.length) { rows = altRows; alt = SIMILAR_VIBE[f.vibe]; }
      }
      if (rows.length) { options.push({ type: 'drop_filter', value: name, alternative_vibe: alt, ids: nearest(rows).map((e) => e.id) }); break; }
    }
    const widen = options.find((o) => o.type === 'widen_radius'), drop = options.find((o) => o.type === 'drop_filter');
    if (widen) out.widen_radius_km = widen.value;
    if (drop) { out.dropped_filter = drop.value; out.alternative_vibe = drop.alternative_vibe; }
    const primary = widen || drop;
    if (primary) {
      out.nearest_matches = primary.ids;
      out.message = widen ? `Nothing within ${f.radius} km. Try ${widen.value} km to see ${widen.ids.length} plan${widen.ids.length > 1 ? 's' : ''}.`
        : drop.alternative_vibe ? `No "${f.vibe}" plans match. Here are the nearest "${drop.alternative_vibe}" plans.` : `Nothing matches every filter. Try removing "${drop.value}".`;
    }
    if (drop && widen) out.message += ` Or relax "${drop.value}".`;
    out.options = options;
    return out;
  };
  const womenOnlyNearby = (all, f) => {
    if (f.radius === undefined || !f.geo) return null;
    const rows = applyEventFilters(all, f, ['radius', 'vibe', 'q']).filter((e) => e.gender_rule === 'women_only' && e.lat != null)
              .map((e) => haversineKm(f.geo.lat, f.geo.lng, pubLat(e), pubLng(e))).filter((d) => d > f.radius && d <= f.radius + 25).sort((a, b) => a - b);
    return rows.length ? { count: rows.length, nearest_km: round1(rows[0]) } : null;
  };
  r.get('/events', h((req) => {
    const q = req.query, now = ctx.nowISO();
    const all = ctx.all(`SELECT * FROM events WHERE status IN ('published','confirmed','full') AND visibility='public' AND starts_at>? ORDER BY starts_at`, now)
      .filter((e) => !(e.early_access_until && e.early_access_until > now) || L.canView(ctx, e, req.user, null)); // early access: followers only
    let nlInfo = null, qq = q;
    if (typeof q.nl === 'string' && q.nl.trim()) { nlInfo = parseNl(q.nl.slice(0, 200)); qq = { ...nlInfo.params, ...Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== 'nl' && v !== '' && v !== undefined)) }; }
    const f = parseEventFilters(qq), geo = f.geo || null;
    const sort = q.sort || 'soonest';
    if (!['soonest', 'distance'].includes(sort)) throw err(400, 'VALIDATION', 'sort must be soonest|distance');
    if (sort === 'distance' && !geo) throw err(400, 'VALIDATION', 'sort=distance needs lat & lng');
    const rows = applyEventFilters(all, f);
    const cards = rows.map((e) => S.eventCard(ctx, e, req.user, geo));
    if (sort === 'distance') cards.sort((a, b) => (a.distance_km ?? 1e9) - (b.distance_km ?? 1e9) || a.starts_at.localeCompare(b.starts_at));
    const out = { events: cards, count: cards.length };
    if (nlInfo) { out.applied_filters = nlInfo.applied_filters.filter((a) => qq[a.key] === undefined || String(qq[a.key]) === String(a.value) || a.key === 'vibe_hint'); out.nl = { query: q.nl, unmatched: nlInfo.unmatched }; }
    const filtered = ['range', 'area', 'category', 'maxPrice', 'vibe', 'q', 'radius', 'micro', 'after', 'before', 'weekdays', 'office_zone', 'community', 'collection', 'women_hosted'].some((k) => f[k] !== undefined);
    if (!cards.length && filtered) { out.suggestions = emptySuggestions(all, f); out.women_only_nearby = womenOnlyNearby(all, f); }
    return out;
  }));
  const tokenOf = (req) => (typeof req.query.t === 'string' ? req.query.t : typeof req.body?.share_token === 'string' ? req.body.share_token : typeof req.query.inv === 'string' ? req.query.inv : typeof req.body?.invite_token === 'string' ? req.body.invite_token : null);
  const inviteTokenOf = (req) => (typeof req.query.inv === 'string' ? req.query.inv : typeof req.body?.invite_token === 'string' ? req.body.invite_token : null);
  r.get('/events/:idOrSlug', h((req) => {
    const ev = resolveEvent(req.params.idOrSlug), u = req.user;
    L.assertCanView(ctx, ev, u, tokenOf(req));
    const d = S.eventDetail(ctx, ev, u, { inviteToken: inviteTokenOf(req) });
    return { event: d, ...d };
  }));
  r.get('/events/:slug/share', h((req) => {
    const ev = resolveEvent(req.params.slug);
    L.assertCanView(ctx, ev, req.user, tokenOf(req));
    return S.shareView(ctx, ev, ctx.baseUrl(req));
  }));

  // ---- registration
  // women-only plans: tell the joiner their (self-declared) gender is not verified, so the host will see a flag
  const genderHint = (u, ev) => (ev.gender_rule === 'women_only' ? { gender_verified: !!L.getUser(ctx, u.id).gender_verified, ...(L.getUser(ctx, u.id).gender_verified ? {} : { gender_hint: 'Your gender is self-declared and not verified yet. The host may see this on a women-only plan.' }) } : {});
  r.post('/events/:id/interest', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id), b = req.body || {};
    const out = L.registerInterest(ctx, u, ev.id, { state: b.state || 'maybe', seats: b.seats, answers: b.answers && typeof b.answers === 'object' ? b.answers : null, buddy_opt_in: !!b.buddy_opt_in, shareToken: tokenOf(req) });
    const invite = inviteTokenOf(req) ? INV.applyInvite(ctx, u, ev, inviteTokenOf(req)) : undefined;
    return { ...out, registration: S.regView(ctx, L.getReg(ctx, out.registration.id), ev), progress: S.progress(ctx, L.getEvent(ctx, ev.id)), ...(invite ? { invite } : {}), ...genderHint(u, ev) };
  }));
  r.post('/events/:id/confirm', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id);
    const out = L.confirmRegistration(ctx, u, ev.id, { shareToken: tokenOf(req) });
    return { ...out, registration: S.regView(ctx, out.registration, ev), progress: S.progress(ctx, L.getEvent(ctx, ev.id)), ...genderHint(u, ev) };
  }));
  r.post('/events/:id/cancel', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id);
    const out = L.cancelRegistration(ctx, u, ev.id);
    return { ...out, registration: S.regView(ctx, out.registration, ev), message: out.refunded_paise ? `Deposit refunded: ₹${Math.round(out.refunded_paise / 100)} to your UPI account.` : undefined };
  }));
  r.post('/payments/:orderId/mock-pay', h((req) => {
    if (!ctx.mockPayEnabled() || pay.provider.name !== 'mock') throw err(404, 'NOT_FOUND', 'Not found'); // never in production, never once a real provider is active
    const u = need(req);
    const out = L.mockPay(ctx, u, req.params.orderId, req.body?.outcome);
    const reg = L.getReg(ctx, out.payment.registration_id), ev = L.getEvent(ctx, out.payment.event_id);
    const room = ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id);
    return { outcome: out.outcome || (out.duplicate ? 'duplicate' : out.ignored ? 'ignored' : 'ok'), duplicate: !!out.duplicate, payment: { order_id: out.payment.order_id, status: ctx.get('SELECT status FROM payments WHERE id=?', out.payment.id).status },
      registration: S.regView(ctx, reg, ev), event_status: ev.status, room_id: room && ['sure', 'attended'].includes(reg.state) ? room.id : null };
  }));
  // Mock provider webhook endpoint (idempotent). Only mounted when mock payments are on.
  r.post('/webhooks/mock', h((req, res) => {
    if (!ctx.mockPaymentsOn() || pay.provider.name !== 'mock') throw err(404, 'NOT_FOUND', 'Not found');
    if (!ctx.mockSecret) throw err(503, 'WEBHOOK_NOT_CONFIGURED', 'Set MOCK_WEBHOOK_SECRET to enable the mock payment webhook');
    const ip = clientIp(req); OT.sweep();
    if (OT.count(OT.hookFails, ip) >= 5) { res.set('Retry-After', '600'); throw err(429, 'WEBHOOK_THROTTLED', 'Too many bad webhook attempts from this address. Try again later.'); } // throttle secret guessing by IP
    const got = Buffer.from(String(req.headers['x-mock-secret'] || '')), want = Buffer.from(ctx.mockSecret);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) { OT.bump(OT.hookFails, ip); throw err(401, 'BAD_WEBHOOK_SECRET', 'Missing or wrong webhook secret'); }
    const out = L.handleWebhook(ctx, req.body);
    return { received: true, duplicate: !!out.duplicate };
  }));
  r.get('/me/plans', h((req) => {
    const u = need(req), tabQ = req.query.tab;
    if (tabQ !== undefined && !['interested', 'confirmed', 'past'].includes(tabQ)) throw err(400, 'VALIDATION', 'tab must be interested|confirmed|past');
    const regs = ctx.all(`SELECT r.*, e.status es FROM registrations r JOIN events e ON e.id=r.event_id WHERE r.user_id=? ORDER BY e.starts_at`, u.id);
    const live = ['published', 'confirmed', 'full', 'running'];
    const pickFor = (tab) => {
      const pick = regs.filter((x) => tab === 'interested' ? ['maybe', 'waitlist', 'pending_approval'].includes(x.state) && live.includes(x.es)
        : tab === 'confirmed' ? x.state === 'sure' && live.includes(x.es) || (x.state === 'attended' && x.es === 'running')
        : (['completed', 'cancelled'].includes(x.es) || ['attended', 'no_show', 'refunded', 'cancelled', 'rejected'].includes(x.state)) && !(x.state === 'attended' && x.es === 'running'));
      if (tab === 'past') pick.reverse();
      return pick;
    };
    const tab_counts = { interested: pickFor('interested').length, confirmed: pickFor('confirmed').length, past: pickFor('past').length };
    const default_tab = ['confirmed', 'interested', 'past'].find((t) => tab_counts[t] > 0) || 'confirmed';
    const tab = tabQ || 'interested';
    const plans = pickFor(tab).map((x) => {
      const ev = L.getEvent(ctx, x.event_id), p = S.progress(ctx, ev);
      const banner = ['maybe', 'sure'].includes(x.state) && ev.status === 'published' ? { type: 'need_more', needed: p.needed, by: ev.decision_deadline } : null;
      const room = ['sure', 'attended'].includes(x.state) ? ctx.get('SELECT id FROM chat_rooms WHERE event_id=?', ev.id) : null;
      const rated = !!ctx.get('SELECT 1 x FROM reviews WHERE event_id=? AND user_id=?', ev.id, u.id);
      const ratingOpen = ev.status === 'completed' && x.state === 'attended';
      return { registration: S.regView(ctx, x, ev), event: S.eventCard(ctx, ev, u), banner, room_id: room?.id || null,
        rating_open: ratingOpen, rated, can_rate: ratingOpen && !rated, ...nextAction(ctx, x, ev, { rated }) };
    });
    return { plans, tab, default_tab, tab_counts };
  }));
  r.post('/events/:id/attended-claim', h((req, res) => { const u = need(req), ev = resolveEvent(req.params.id); const out = L.fileAttendanceClaim(ctx, u, ev.id, req.body?.note); res.status(201); return out; }));
  r.post('/events/:id/rate', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id), b = req.body || {};
    const reg = ctx.get('SELECT * FROM registrations WHERE event_id=? AND user_id=?', ev.id, u.id);
    if (!reg || reg.state !== 'attended') throw err(403, 'NOT_ATTENDED', 'Only people who attended can rate');
    if (ev.status !== 'completed') throw err(409, 'NOT_COMPLETED', 'Ratings open after the event');
    const rating = Number(b.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw err(400, 'VALIDATION', 'rating 1-5');
    const text = b.text == null ? null : maskField(String(b.text).slice(0, 600), 'text').text;
    ctx.run('INSERT INTO reviews(id,event_id,user_id,rating,text,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET rating=excluded.rating, text=excluded.text', uuid(), ev.id, u.id, rating, text, ctx.nowISO());
    return { ok: true, host: S.hostSummary(ctx, ev.host_id) };
  }));
  const attendedSet = (evId) => ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state='attended'`, evId).map((x) => x.user_id);
  r.post('/events/:id/would-meet-again', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id), ids = req.body?.user_ids;
    if (!Array.isArray(ids) || ids.length > 50) throw err(400, 'VALIDATION', 'user_ids list required');
    const att = new Set(attendedSet(ev.id));
    if (ev.status !== 'completed' || !att.has(u.id)) throw err(403, 'NOT_ATTENDED', 'Only attendees of a completed event can do this');
    L.tx(ctx, () => {
      ctx.run('DELETE FROM would_meet_again WHERE event_id=? AND from_user=?', ev.id, u.id);
      for (const id of new Set(ids)) if (id !== u.id && att.has(id)) ctx.run('INSERT INTO would_meet_again(event_id,from_user,to_user,created_at) VALUES (?,?,?,?)', ev.id, u.id, id, ctx.nowISO());
    });
    const crews = ev.status === 'completed' ? CREW.offerCrews(ctx, ev) : [];
    return { ok: true, matches: matchesFor(ev.id, u.id), crews_offered: crews.length };
  }));
  const matchesFor = (evId, uid) => ctx.all(`SELECT u.* FROM would_meet_again a JOIN would_meet_again b ON b.event_id=a.event_id AND b.from_user=a.to_user AND b.to_user=a.from_user JOIN users u ON u.id=a.to_user WHERE a.event_id=? AND a.from_user=?`, evId, uid).map(S.publicUser);
  r.get('/events/:id/would-meet-again', h((req) => {
    const u = need(req), ev = resolveEvent(req.params.id), att = attendedSet(ev.id);
    if (!att.includes(u.id)) throw err(403, 'NOT_ATTENDED', 'Only people who attended this plan can see this');
    return { matches: matchesFor(ev.id, u.id), my_picks: ctx.all('SELECT to_user FROM would_meet_again WHERE event_id=? AND from_user=?', ev.id, u.id).map((x) => x.to_user).filter((x) => att.includes(x)), attendees: att.filter((x) => x !== u.id).map((id) => S.publicUser(L.getUser(ctx, id))) };
  }));

  // ---- chat
  r.get('/rooms', h((req) => { const u = need(req);
    const rooms = ctx.all(`SELECT cr.* FROM chat_rooms cr JOIN chat_memberships m ON m.room_id=cr.id WHERE m.user_id=? AND m.removed=0`, u.id).map((x) => C.roomSummary(ctx, x, u));
    rooms.sort((a, b) => (b.last_message?.created_at || '').localeCompare(a.last_message?.created_at || ''));
    return { rooms }; }));
  r.get('/rooms/:id', h((req) => ({ room: C.roomDetail(ctx, req.params.id, need(req)), ...C.roomDetail(ctx, req.params.id, need(req)) })));
  r.get('/rooms/:id/messages', h((req) => C.listMessages(ctx, req.params.id, need(req), Math.max(0, parseInt(req.query.after, 10) || 0), Math.min(200, parseInt(req.query.limit, 10) || 100))));
  r.post('/rooms/:id/messages', h((req) => C.postMessage(ctx, req.params.id, need(req), req.body || {})));
  r.post('/rooms/:id/polls', h((req) => C.createPoll(ctx, req.params.id, need(req), req.body || {})));
  r.post('/polls/:id/vote', h((req) => C.votePoll(ctx, req.params.id, need(req), req.body?.option_id)));
  r.post('/rooms/:id/pin/:msgId', h((req) => C.pinMessage(ctx, req.params.id, need(req), req.params.msgId)));
  r.post('/rooms/:id/members/:userId/remove', h((req) => C.removeFromRoom(ctx, req.params.id, need(req), req.params.userId)));
  r.post('/rooms/:id/mute', h((req) => C.toggleMute(ctx, req.params.id, need(req), req.body?.muted)));
  r.post('/rooms/:id/leave', h((req) => C.leaveChat(ctx, req.params.id, need(req))));
  r.patch('/rooms/:id', h((req) => C.setMode(ctx, req.params.id, need(req), req.body)));

  // ---- host
  r.post('/host/profile', h((req) => {
    const u = need(req), b = req.body || {};
    const handle = String(b.handle || '').toLowerCase(), dn = String(b.display_name || '').trim();
    if (!/^[a-z0-9_]{3,30}$/.test(handle)) throw err(400, 'VALIDATION', 'handle: 3-30 chars a-z 0-9 _');
    if (!dn || dn.length > 60) throw err(400, 'VALIDATION', 'display_name required');
    const mDn = maskField(dn, 'display_name'), mBio = maskField(String(b.bio || '').slice(0, 400), 'bio'), hwarn = [mDn.warning, mBio.warning].filter(Boolean);
    if (b.city_id && !ctx.get('SELECT 1 x FROM cities WHERE id=?', b.city_id)) throw err(400, 'VALIDATION', 'unknown city');
    const ex = ctx.get('SELECT * FROM hosts WHERE user_id=?', u.id);
    const clash = ctx.get('SELECT id FROM hosts WHERE handle=?', handle);
    if (clash && (!ex || clash.id !== ex.id)) throw err(409, 'HANDLE_TAKEN', 'That handle is taken');
    if (ex) ctx.run('UPDATE hosts SET handle=?, display_name=?, bio=?, city_id=COALESCE(?,city_id) WHERE id=?', handle, mDn.text, mBio.text, b.city_id, ex.id);
    else ctx.run('INSERT INTO hosts(id,user_id,handle,display_name,bio,city_id,created_at) VALUES (?,?,?,?,?,?,?)', uuid(), u.id, handle, mDn.text, mBio.text, b.city_id || u.city_id || 'blr', ctx.nowISO());
    return { host: S.hostSummary(ctx, hostOf(u).id), warnings: hwarn };
  }));
  r.get('/hosts/:handle', h((req) => {
    const ho = ctx.get('SELECT * FROM hosts WHERE handle=?', req.params.handle); if (!ho) throw err(404, 'NOT_FOUND', 'Host not found');
    const upcoming = ctx.all(`SELECT * FROM events WHERE host_id=? AND status IN ('published','confirmed','full') AND visibility='public' ORDER BY starts_at`, ho.id).filter((e) => L.canView(ctx, e, req.user, null)).map((e) => S.eventCard(ctx, e, req.user));
    const reviews = ctx.all(`SELECT rv.rating, rv.text, rv.created_at, u.name FROM reviews rv JOIN events e ON e.id=rv.event_id JOIN users u ON u.id=rv.user_id WHERE e.host_id=? ORDER BY rv.created_at DESC LIMIT 10`, ho.id).map((x) => ({ rating: x.rating, text: x.text, first_name: firstName(x.name), created_at: x.created_at }));
    const past = ctx.get(`SELECT COUNT(*) n FROM events WHERE host_id=? AND status='completed'`, ho.id).n;
    return { host: S.hostSummary(ctx, ho.id), upcoming, past_events_count: past, reviews, following: req.user ? !!ctx.get('SELECT 1 x FROM host_follows WHERE host_id=? AND user_id=?', ho.id, req.user.id) : false };
  }));
  r.post('/hosts/:handle/follow', h((req) => { const u = need(req); const ho = ctx.get('SELECT id FROM hosts WHERE handle=?', req.params.handle); if (!ho) throw err(404, 'NOT_FOUND', 'Host not found');
    ctx.run('INSERT OR IGNORE INTO host_follows(host_id,user_id,created_at) VALUES (?,?,?)', ho.id, u.id, ctx.nowISO()); return { following: true, followers: S.hostSummary(ctx, ho.id).followers }; }));
  r.delete('/hosts/:handle/follow', h((req) => { const u = need(req); const ho = ctx.get('SELECT id FROM hosts WHERE handle=?', req.params.handle); if (!ho) throw err(404, 'NOT_FOUND', 'Host not found');
    ctx.run('DELETE FROM host_follows WHERE host_id=? AND user_id=?', ho.id, u.id); return { following: false, followers: S.hostSummary(ctx, ho.id).followers }; }));
  r.get('/me/following', h((req) => ({ hosts: ctx.all('SELECT h.id FROM host_follows f JOIN hosts h ON h.id=f.host_id WHERE f.user_id=?', need(req).id).map((x) => S.hostSummary(ctx, x.id)) })));

  r.post('/host/events', h((req) => {
    const ho = needHost(req); const { event, warnings } = E.createDraft(ctx, ho, req.body || {});
    return { event: S.eventDetail(ctx, event, req.user), warnings };
  }));
  r.get('/host/events', h((req) => {
    const ho = needHost(req);
    const rows = ctx.all(`SELECT * FROM events WHERE host_id=? OR id IN (SELECT event_id FROM event_cohosts WHERE user_id=?) ORDER BY starts_at ASC, created_at ASC`, ho.id, req.user.id);
    return { events: rows.map((e) => { const c = L.counts(ctx, e.id); return { ...S.eventCard(ctx, e, req.user), pending_approvals: c.pending, sure: c.sure, maybe: c.maybe, waitlist: c.waitlist, min_seats: e.min_seats, max_seats: e.max_seats, decision_deadline: e.decision_deadline, can_broadcast: S.broadcastOk(ctx, e), share_token: e.share_token, deposit_held_paise: ctx.get(`SELECT COALESCE(SUM(amount_paise-refunded_paise-forfeited_paise),0) s FROM payments WHERE event_id=? AND status='captured'`, e.id).s }; }) };
  }));
  r.patch('/host/events/:id', h((req) => { const ev = staffEvent(req, true); const out = E.updateEvent(ctx, ev, req.body || {}); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings, ignored_fields: out.ignored_fields }; }));
  r.post('/host/events/:id/publish', h((req) => { const ev = staffEvent(req, true); const out = E.publishEvent(ctx, ev, req.user.id, { early_access_hours: req.body?.early_access_hours }); return { event: S.eventDetail(ctx, out.event, req.user), warnings: out.warnings }; }));
  r.post('/host/events/:id/cancel', h((req) => { const ev = staffEvent(req, true); const out = L.cancelEvent(ctx, ev.id, { reason: maskField(String(req.body?.reason || 'host_cancel').slice(0, 200), 'reason').text, actor: req.user.id }); return { ...out, event: S.eventDetail(ctx, L.getEvent(ctx, ev.id), req.user) }; }));
  r.post('/host/events/:id/postpone', h((req) => { const ev = staffEvent(req, true); const out = L.postponeEvent(ctx, ev.id, req.body?.starts_at, req.body?.ends_at); return { event: S.eventDetail(ctx, out, req.user) }; }));
  r.post('/host/events/:id/complete', h((req) => { const ev = staffEvent(req, true); if (ctx.nowISO() < ev.ends_at) throw err(409, 'TOO_EARLY', 'You can mark the plan complete only after it ends'); return { event: S.eventDetail(ctx, L.completeEvent(ctx, ev.id, { actor: req.user.id }), req.user) }; }));
  r.post('/host/events/:id/clone', h((req) => { const ev = staffEvent(req, true); const n = E.cloneEvent(ctx, ev, req.body || {}); return { event: S.eventDetail(ctx, n, req.user) }; }));
  r.post('/host/events/:id/readmit', h((req) => { const ev = staffEvent(req); const uid = req.body?.user_id; if (!uid) throw err(400, 'VALIDATION', 'user_id required'); return { registration: S.regView(ctx, L.readmit(ctx, req.user, ev.id, uid), ev) }; }));
  r.post('/host/events/:id/cohosts', h((req) => { const ev = staffEvent(req, true); E.addCohosts(ctx, ev.id, [req.body?.phone], req.user.id); return { ok: true, invited: true }; })); // same answer whether or not the phone has an account
  r.get('/host/events/:id/cohost-invites', h((req) => ({ invites: CH.listEventInvites(ctx, staffEvent(req, true)) })));
  r.delete('/host/events/:id/cohost-invites/:inviteId', h((req) => CH.revokeInvite(ctx, staffEvent(req, true), req.params.inviteId)));
  r.get('/me/cohost-invites', h((req) => ({ invites: CH.myInvites(ctx, need(req)) })));
  r.post('/cohost-invites/:id/accept', h((req) => CH.acceptInvite(ctx, need(req), req.params.id)));
  r.post('/cohost-invites/:id/decline', h((req) => CH.declineInvite(ctx, need(req), req.params.id)));
  r.get('/host/events/:id/roster', h((req) => {
    const ev = staffEvent(req);
    const rows = ctx.all(`SELECT r.*, u.name, u.gender, u.avatar, u.verified, u.gender_verified FROM registrations r JOIN users u ON u.id=r.user_id WHERE r.event_id=? ORDER BY r.created_at`, ev.id);
    const mk = (x) => ({ ...(ev.gender_rule === 'women_only' ? { unverified_gender: !x.gender_verified } : {}), registration_id: x.id, user_id: x.user_id, first_name: firstName(x.name), avatar: jparse(x.avatar, null), verified: !!x.verified, gender: x.gender, state: x.state, seats: x.seats,
      answers: jparse(x.answers, {}), deposit_held_paise: pay.heldForReg(ctx, x.id), checked_in_at: x.checked_in_at, qr_token: undefined, waitlist_at: x.waitlist_at, claim_expires_at: x.claim_expires_at, buddy_opt_in: !!x.buddy_opt_in, ...(ev.join_mode === 'approval' ? { attendee_reliability: attendeeReliability(ctx, x.user_id) } : {}) });
    const all = rows.map(mk);
    const G = { sure: all.filter((x) => ['sure', 'attended'].includes(x.state)).sort((a, b) => (b.state === 'attended') - (a.state === 'attended')), maybe: all.filter((x) => x.state === 'maybe'),
      waitlist: all.filter((x) => x.state === 'waitlist'), pending_approval: all.filter((x) => x.state === 'pending_approval'), others: all.filter((x) => ['cancelled', 'rejected', 'no_show', 'refunded'].includes(x.state)) };
    const labels = { sure: 'Confirmed', maybe: 'Interested (not confirmed yet)', waitlist: 'Waitlist', pending_approval: 'Waiting for your approval' };
    const groups = ['sure', 'maybe', 'waitlist', 'pending_approval'].map((k) => ({ key: k, label: labels[k], count: G[k].length, members: G[k] }));
    return { event_id: ev.id, status: ev.status, progress: S.progress(ctx, ev), ...G, groups, counts: { sure: G.sure.length, maybe: G.maybe.length, waitlist: G.waitlist.length, pending_approval: G.pending_approval.length, others: G.others.length },
      members: groups.flatMap((g) => g.members.map((m) => ({ ...m, group: g.key }))),
      warnings: ev.min_seats < 4 ? [{ code: 'MIN_SEATS_LOW', message: 'min_seats is under 4' }] : [] };
  }));
  r.post('/host/events/:id/announce', h((req) => {
    const ev = staffEvent(req), u = req.user, body = req.body?.body;
    if (typeof body !== 'string' || !body.trim() || body.length > 1000) throw err(400, 'VALIDATION', 'body required (max 1000)');
    const noteBody = maskField(body, 'body').text;
    const room = ctx.get('SELECT * FROM chat_rooms WHERE event_id=?', ev.id);
    const targets = ctx.all(`SELECT user_id FROM registrations WHERE event_id=? AND state IN ('sure','maybe','waitlist')`, ev.id);
    if (room && !room.archived) {
      const out = C.postMessage(ctx, room.id, u, { body, type: 'announcement', client_msg_id: req.body.client_msg_id });
      if (req.body.pin !== false && !out.duplicate) C.pinMessage(ctx, room.id, u, out.message.id);
      for (const t of targets) L.notify(ctx, t.user_id, 'announcement', 'Host announcement', `${ev.title}: ${noteBody.slice(0, 140)}`, ev.id);
      return { delivered_via: 'chat', message: out.message, notified: targets.length };
    }
    for (const t of targets) L.notify(ctx, t.user_id, 'announcement', 'Host announcement', `${ev.title}: ${noteBody.slice(0, 140)}`, ev.id);
    return { delivered_via: 'notifications', notified: targets.length };
  }));
  r.post('/host/events/:id/checkin', h((req) => { const ev = staffEvent(req); const o = L.checkIn(ctx, req.user, ev.id, req.body || {}); return { ...o, registration: S.regView(ctx, o.registration, ev) }; }));
  r.post('/host/registrations/:id/approve', h((req) => ({ registration: L.approveRegistration(ctx, need(req), req.params.id, true) })));
  r.post('/host/registrations/:id/reject', h((req) => ({ registration: L.approveRegistration(ctx, need(req), req.params.id, false) })));
  mountRound3(r, { ctx, h, need, needHost, staffEvent, resolveEvent });
  mountRound5(r, { ctx, h, need, needHost, needAdmin, staffEvent, resolveEvent, hostOf, tokenOf });
  mountRound6(r, { ctx, h, need, needHost, needAdmin });

  // ---- safety
  r.post('/reports', h((req) => {
    const u = need(req), b = req.body || {};
    if (!['message', 'user', 'event', 'room'].includes(b.target_type)) throw err(400, 'VALIDATION', 'target_type message|user|event|room');
    if (typeof b.target_id !== 'string') throw err(400, 'VALIDATION', 'target_id must be text');
    if (!b.target_id || typeof b.reason !== 'string' || !b.reason.trim() || b.reason.length > 1000) throw err(400, 'VALIDATION', 'target_id and reason required');
    const tbl = { message: 'messages', user: 'users', event: 'events', room: 'chat_rooms' }[b.target_type];
    if (!ctx.get(`SELECT 1 x FROM ${tbl} WHERE id=?`, b.target_id)) throw err(404, 'NOT_FOUND', 'Target not found');
    if (b.target_type === 'user' && b.target_id === u.id) throw err(400, 'SELF_REPORT', 'You cannot report yourself');
    if (b.target_type === 'message') {
      const m = ctx.get('SELECT room_id, user_id FROM messages WHERE id=?', b.target_id);
      const mem = ctx.get('SELECT removed FROM chat_memberships WHERE room_id=? AND user_id=?', m.room_id, u.id);
      if (!mem || mem.removed) throw err(403, 'NOT_IN_ROOM', 'You can only report messages from chats you are in');
      if (m.user_id === u.id) throw err(400, 'SELF_REPORT', 'You cannot report your own message');
    }
    if (b.target_type === 'room') {
      const mem = ctx.get('SELECT removed FROM chat_memberships WHERE room_id=? AND user_id=?', b.target_id, u.id);
      if (!mem || mem.removed) throw err(403, 'NOT_IN_ROOM', 'You can only report chats you are in');
    }
    if (b.target_type === 'event') { const ev = ctx.get('SELECT host_id FROM events WHERE id=?', b.target_id); if (ev && L.isStaff(ctx, ctx.get('SELECT * FROM events WHERE id=?', b.target_id), u.id)) throw err(400, 'SELF_REPORT', 'You cannot report your own event'); }
    if (ctx.get('SELECT 1 x FROM reports WHERE reporter_id=? AND target_type=? AND target_id=? AND created_at>?', u.id, b.target_type, b.target_id, new Date(ctx.nowMs() - DAY).toISOString()))
      throw err(409, 'DUPLICATE_REPORT', 'You already reported this in the last 24 hours. Our team is looking at it.');
    const id = uuid(); ctx.run('INSERT INTO reports(id,reporter_id,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?)', id, u.id, b.target_type, b.target_id, b.reason.trim(), ctx.nowISO());
    return { ok: true, id };
  }));
  r.post('/blocks', h((req) => { const u = need(req), t = req.body?.user_id; if (!t || t === u.id || !L.getUser(ctx, t)) throw err(400, 'VALIDATION', 'valid user_id required'); ctx.run('INSERT OR IGNORE INTO blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)', u.id, t, ctx.nowISO()); return { ok: true }; }));
  r.delete('/blocks/:userId', h((req) => { ctx.run('DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?', need(req).id, req.params.userId); return { ok: true }; }));
  r.get('/blocks', h((req) => ({ blocked: ctx.all('SELECT u.* FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=?', need(req).id).map(S.publicUser) })));

  // ---- admin
  r.get('/admin/reports', h((req) => {
    needAdmin(req); const st = req.query.status || 'open';
    const rows = ctx.all('SELECT * FROM reports WHERE status=? ORDER BY created_at DESC LIMIT 200', st);
    return { reports: rows.map((x) => {
      let target = null;
      if (x.target_type === 'message') { const m = ctx.get('SELECT * FROM messages WHERE id=?', x.target_id); const room = m && ctx.get('SELECT event_id FROM chat_rooms WHERE id=?', m.room_id); target = m && { body: m.body, user: S.publicUser(L.getUser(ctx, m.user_id)), event_id: room?.event_id }; }
      else if (x.target_type === 'user') target = S.publicUser(L.getUser(ctx, x.target_id));
      else if (x.target_type === 'room') { const rm = ctx.get('SELECT * FROM chat_rooms WHERE id=?', x.target_id); target = rm && { room_id: rm.id, event_id: rm.event_id || null, crew_id: rm.crew_id || null, kind: rm.crew_id ? 'crew' : 'event' }; }
      else { const e = L.getEvent(ctx, x.target_id); target = e && { id: e.id, title: e.title, status: e.status, host_id: e.host_id }; }
      return { id: x.id, target_type: x.target_type, target_id: x.target_id, reason: x.reason, status: x.status, resolution: x.resolution, created_at: x.created_at, reporter: S.publicUser(L.getUser(ctx, x.reporter_id)), target };
    }) };
  }));
  r.post('/admin/reports/:id/resolve', h((req) => {
    const a = needAdmin(req), rep = ctx.get('SELECT * FROM reports WHERE id=?', req.params.id); if (!rep) throw err(404, 'NOT_FOUND', 'Report not found');
    if (rep.status !== 'open') throw err(409, 'ALREADY_RESOLVED', 'This report has already been resolved');
    const action = req.body?.action; if (!['dismiss', 'warn', 'cancel_event'].includes(action)) throw err(400, 'VALIDATION', 'action dismiss|warn|cancel_event');
    const note = action === 'dismiss' && !(typeof req.body?.note === 'string' && req.body.note.trim()) ? null : requireNote(req.body?.note);
    if (action === 'cancel_event' && rep.target_type === 'event') L.cancelEvent(ctx, rep.target_id, { reason: 'admin_action', byHost: true, actor: a.id });
    ctx.run(`UPDATE reports SET status='resolved', resolution=?, resolved_at=? WHERE id=?`, action + (note ? ': ' + note : ''), ctx.nowISO(), rep.id);
    L.audit(ctx, a.id, 'report.resolve', 'report', rep.id, { action, note, target_type: rep.target_type, target_id: rep.target_id });
    return { ok: true };
  }));
  r.get('/admin/attendance-claims', h((req) => {
    needAdmin(req); const st = req.query.status || 'open';
    const rows = ctx.all('SELECT * FROM attendance_claims WHERE status=? ORDER BY created_at DESC LIMIT 200', st);
    return { claims: rows.map((c) => ({ id: c.id, event_id: c.event_id, event_title: L.getEvent(ctx, c.event_id)?.title, registration_id: c.registration_id, user: { id: c.user_id, first_name: firstName(L.getUser(ctx, c.user_id)?.name) }, note: c.note, status: c.status, created_at: c.created_at,
      deposit_held_paise: pay.heldForReg(ctx, c.registration_id) })) };
  }));
  r.post('/admin/attendance-claims/:id/resolve', h((req) => L.resolveAttendanceClaim(ctx, needAdmin(req), req.params.id, req.body?.action)));
  const adminUserView = (u) => ({ ...S.publicUser(u), gender_verified: !!u.gender_verified, is_admin: !!u.is_admin, city_id: u.city_id, created_at: u.created_at });
  r.get('/admin/users/:id', h((req) => { needAdmin(req); const t = L.getUser(ctx, req.params.id); if (!t) throw err(404, 'NOT_FOUND', 'User not found'); return { user: adminUserView(t) }; }));
  // mock identity/gender verification (a real KYC provider would call this)
  r.post('/admin/users/:id/verify-gender', h((req) => {
    const a = needAdmin(req), t = L.getUser(ctx, req.params.id); if (!t) throw err(404, 'NOT_FOUND', 'User not found');
    const v = req.body?.verified !== false;
    ctx.run('UPDATE users SET gender_verified=? WHERE id=?', v ? 1 : 0, t.id); L.audit(ctx, a.id, 'user.gender_verified', 'user', t.id, { verified: v });
    return { user: adminUserView(L.getUser(ctx, t.id)) };
  }));
  r.patch('/admin/users/:id', h((req) => {
    const a = needAdmin(req), t = L.getUser(ctx, req.params.id); if (!t) throw err(404, 'NOT_FOUND', 'User not found');
    const g = req.body?.gender; if (!['female', 'male', 'other'].includes(g)) throw err(400, 'VALIDATION', 'gender must be female|male|other');
    ctx.run('UPDATE users SET gender=? WHERE id=?', g, t.id); L.audit(ctx, a.id, 'user.gender', 'user', t.id, { from: t.gender, to: g });
    return { user: adminUserView(L.getUser(ctx, t.id)) };
  }));
  r.get('/admin/hosts', h((req) => { needAdmin(req); return { hosts: ctx.all('SELECT id FROM hosts ORDER BY created_at').map((x) => S.hostSummary(ctx, x.id)) }; }));
  r.post('/admin/hosts/:id/verify', h((req) => {
    const a = needAdmin(req); const ho = ctx.get('SELECT * FROM hosts WHERE id=? OR handle=?', req.params.id, req.params.id); if (!ho) throw err(404, 'NOT_FOUND', 'Host not found');
    const v = req.body?.verified !== false, tier = req.body?.tier || (v ? 'T1' : 'T0'); if (!['T0', 'T1', 'T2'].includes(tier)) throw err(400, 'VALIDATION', 'tier T0|T1|T2');
    const note = requireNote(req.body?.note);
    ctx.run('UPDATE hosts SET verified=?, tier=? WHERE id=?', v ? 1 : 0, tier, ho.id); L.audit(ctx, a.id, 'host.verify', 'host', ho.id, { v, tier, note });
    return { host: S.hostSummary(ctx, ho.id) };
  }));

  // ---- dev tools
  const dev = express.Router();
  dev.use((req, res, next) => (ctx.devTools ? next() : res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } })));
  dev.get('/clock', h(() => ({ now: ctx.nowISO(), real_now: new Date().toISOString(), offset_hours: Math.round(ctx.get('SELECT offset_ms FROM sim_clock').offset_ms / 36e5 * 100) / 100 })));
  dev.get('/webhook-secret', h(() => ({ secret: ctx.mockSecret, header: 'X-Mock-Secret' })));
  dev.post('/clock', h((req) => { const hrs = Number(req.body?.advance_hours); if (!isFinite(hrs) || hrs < 0 || hrs > 24 * 365) throw err(400, 'VALIDATION', 'advance_hours 0-8760'); ctx.advance(hrs); const sweep = L.sweep(ctx); return { now: ctx.nowISO(), sweep }; }));
  dev.post('/sweep', h(() => ({ now: ctx.nowISO(), sweep: L.sweep(ctx) })));
  dev.post('/event/:id/add-confirms', h((req) => {
    const ev = resolveEvent(req.params.id), n = Math.max(1, Math.min(100, parseInt(req.body?.n, 10) || 1)); let added = 0;
    const pool = ctx.all(`SELECT * FROM users WHERE demo=1 AND id NOT IN (SELECT user_id FROM registrations WHERE event_id=? AND state NOT IN ('cancelled')) AND id NOT IN (SELECT user_id FROM hosts) ${ev.gender_rule === 'women_only' ? "AND gender='female'" : ''} ORDER BY created_at, name`, ev.id);
    for (const u of pool) {
      if (added >= n) break;
      const cur = L.getEvent(ctx, ev.id); if (!['published', 'confirmed'].includes(cur.status)) break;
      try {
        const out = L.registerInterest(ctx, u, ev.id, { state: 'sure', bypassVisibility: true });
        if (out.paymentOrder) L.handleWebhook(ctx, { idempotency_key: 'dev:' + out.paymentOrder.order_id, order_id: out.paymentOrder.order_id, outcome: 'success' });
        if (L.getReg(ctx, out.registration.id).state === 'sure') added++;
      } catch (e) { if (!(e.status && e.status < 500)) throw e; }
    }
    return { added, progress: S.progress(ctx, L.getEvent(ctx, ev.id)), status: L.getEvent(ctx, ev.id).status };
  }));
  dev.post('/event/:id/run-deadline', h((req) => { const ev = resolveEvent(req.params.id); if (ev.decision_deadline > ctx.nowISO()) ctx.run('UPDATE events SET decision_deadline=? WHERE id=?', new Date(ctx.nowMs() - 1000).toISOString(), ev.id); const sweep = L.sweep(ctx); return { status: L.getEvent(ctx, ev.id).status, sweep, progress: S.progress(ctx, L.getEvent(ctx, ev.id)) }; }));
  dev.post('/event/:id/complete', h((req) => { const ev = resolveEvent(req.params.id); L.completeEvent(ctx, ev.id, { actor: 'dev' }); return { status: L.getEvent(ctx, ev.id).status }; }));
  dev.get('/outbox', h((req) => {
    const lim = Math.min(500, parseInt(req.query.limit, 10) || 100), conds = [], vals = [];
    if (req.query.user_id) { conds.push('user_id=?'); vals.push(String(req.query.user_id)); }
    if (req.query.template_id) { conds.push('template_id=?'); vals.push(String(req.query.template_id)); }
    if (req.query.channel) { conds.push('channel=?'); vals.push(String(req.query.channel)); }
    const rows = ctx.all(`SELECT * FROM outbound_messages ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY created_at DESC, rowid DESC LIMIT ?`, ...vals, lim);
    return { messages: rows.map((m) => ({ id: m.id, user_id: m.user_id, channel: m.channel, template_id: m.template_id, status: m.status, vars: jparse(m.vars, null), to_masked: m.to_phone ? m.to_phone.slice(0, 3) + ' •••••• ' + m.to_phone.slice(-2) : null, notification_id: m.notification_id, created_at: m.created_at })), count: rows.length };
  }));
  dev.post('/reset', h(() => { seedAll(ctx, { reset: true }); ctx.otp.reset(); return { ok: true, now: ctx.nowISO() }; }));
  dev.get('/demo-accounts', h(() => ({ otp: ctx.otpCode, accounts: ctx.all(`SELECT u.phone, u.name, u.is_admin, h.handle host_handle, u.city_id FROM users u LEFT JOIN hosts h ON h.user_id=u.id WHERE u.demo=1 ORDER BY u.is_admin DESC, h.handle IS NULL, u.phone`).map((a) => ({ phone: a.phone.slice(3), name: a.name, role: a.is_admin ? 'admin' : a.host_handle ? 'host' : 'user', host_handle: a.host_handle, city_id: a.city_id })) })));
  dev.post('/login-as', h((req) => { const d = String(req.body?.phone || '').replace(/\D/g, '').slice(-10); const u = ctx.get('SELECT * FROM users WHERE phone=? AND demo=1', '+91' + d); if (!u) throw err(404, 'NOT_FOUND', 'No demo user with that phone'); return { token: tokenFor(u.id), user: meOut(u) }; }));
  r.use('/dev', dev);
  return r;
}
