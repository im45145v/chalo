import crypto from 'node:crypto';

export class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
export const err = (status, code, message, extra) => new ApiError(status, code, message, extra);
export const uuid = () => crypto.randomUUID();
export const token = (n = 24) => crypto.randomBytes(n).toString('hex');
export const jparse = (s, d) => { if (s == null || s === '') return d; try { return JSON.parse(s); } catch { return d; } };
export const jstr = (v) => (v === undefined ? null : JSON.stringify(v));
export const inr = (paise) => '₹' + Math.round(paise / 100).toLocaleString('en-IN');
export const firstName = (n) => String(n || '').trim().split(/\s+/)[0] || 'Guest';

const IST = 330 * 60000;
export function istMidnight(ms) {
  const d = new Date(ms + IST);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST;
}
export function istDow(ms) { return new Date(ms + IST).getUTCDay(); }
export const HOUR = 3600000, DAY = 86400000;

export function ageFromDob(dob, nowMs) {
  const d = new Date(dob);
  if (isNaN(d)) return null;
  const n = new Date(nowMs);
  let a = n.getUTCFullYear() - d.getUTCFullYear();
  const m = n.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && n.getUTCDate() < d.getUTCDate())) a--;
  return a;
}

// Contact masking lives in shared/mask.js
import { maskSensitive } from '../shared/mask.js';
export { maskSensitive };
/** Mask a public string field; returns {text, warning|null}. */
export function maskField(text, field, opts) {
  if (text == null) return { text, warning: null };
  const r = maskSensitive(String(text), opts);
  return { text: r.text, warning: r.masked ? { code: 'CONTACT_MASKED', field, message: 'Phone numbers, UPI ids and chat links are hidden to keep everyone safe. Members talk in the Chalo group chat once they join.' } : null };
}
/** Only https links to the big map services are allowed as maps_link. Returns the normalised URL or null. */
export function safeMapsLink(v) {
  if (typeof v !== 'string' || v.length > 600) return null;
  let u; try { u = new URL(v.trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  const h = u.hostname.toLowerCase(), p = u.pathname;
  const ok = ['maps.google.com', 'maps.app.goo.gl', 'openstreetmap.org', 'www.openstreetmap.org', 'maps.apple.com'].includes(h)
    || ((h === 'google.com' || h === 'www.google.com') && (p === '/maps' || p.startsWith('/maps/')))
    || (h === 'goo.gl' && (p === '/maps' || p.startsWith('/maps/')));
  return ok ? u.href : null;
}
export { stripUrls } from '../shared/mask.js';
export function maskPhone(p) { return p ? p.slice(0, 3) + ' •••••• ' + p.slice(-2) : null; }

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export const round1 = (n) => Math.round(n * 10) / 10;
export const roundCoord = (n) => Math.round(n * 100) / 100; // ~1.1 km
export function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
}
export const istWhen = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
