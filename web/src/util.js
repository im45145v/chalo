const TZ = 'Asia/Kolkata';
export const rupees = (paise) => '₹' + Math.round((paise || 0) / 100).toLocaleString('en-IN');
export const price = (e, t) => (e?.price_paise > 0 ? rupees(e.price_paise) : t ? t('free') : 'Free');
export const catL = (t, k) => { const v = t('cat_' + k); return v === 'cat_' + k ? (CATS[k]?.label || k) : v; };
const f = (o, d) => { try { return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...o }).format(new Date(d)); } catch { return ''; } };
export const fmtDay = (d) => f({ weekday: 'short', day: 'numeric', month: 'short' }, d);
export const fmtTime = (d) => f({ hour: 'numeric', minute: '2-digit', hour12: true }, d).toLowerCase();
export const fmtWhen = (d) => (d ? `${fmtDay(d)}, ${fmtTime(d)}` : '');
export const fmtDL = (d) => (d ? `${f({ day: 'numeric', month: 'short' }, d)}, ${fmtTime(d)}` : '');
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;
export const fmtFull = (d) => (d ? `${f({ weekday: 'long', day: 'numeric', month: 'long' }, d)} · ${fmtTime(d)}` : '');
export function localInputToIso(v) { return v ? new Date(v + ':00+05:30').toISOString() : undefined; }
export function isoToLocalInput(iso) { const d = new Date(new Date(iso).getTime() + 5.5 * 3600e3); return d.toISOString().slice(0, 16); }
export const initial = (n) => (n || '?').trim()[0]?.toUpperCase() || '?';
const COLS = ['#FFC21A', '#8FD6D2', '#F9A8C5', '#A8D8B5', '#FFB38F', '#CBB8F5'];
export const avColor = (n) => COLS[[...(n || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLS.length];
export const money = rupees;
export const CATS = {
  trek: { c: '#2F9E5B', label: 'Trek', e: '⛰️' }, craft: { c: '#F2548B', label: 'Craft', e: '🏺' },
  food: { c: '#FF5A1F', label: 'Food', e: '🍛' }, workshop: { c: '#7A8B3A', label: 'Workshop', e: '🛠️' },
  games: { c: '#0E8F8A', label: 'Games', e: '🎲' }, music: { c: '#8B5CF6', label: 'Music', e: '🎤' }, sports: { c: '#1E7BD8', label: 'Sports', e: '🏃' },
};
export const VIBES = ['beginner-friendly', 'introvert-friendly', 'no-icebreakers', 'women-only', '18+'];
export function share(e) { const u = `${location.origin}/e/${e.slug || e.id}`; return `https://wa.me/?text=${encodeURIComponent(`Join me on Chalo: ${e.title} (${fmtWhen(e.starts_at)}). ${u}`)}`; }
export function setTitle(t, desc) {
  document.title = t ? `${t} · Chalo` : 'Chalo - kuch karte hain';
  const set = (p, v) => { let m = document.querySelector(`meta[property="${p}"]`); if (!m) { m = document.createElement('meta'); m.setAttribute('property', p); document.head.appendChild(m); } m.setAttribute('content', v); };
  set('og:title', t || 'Chalo'); if (desc) set('og:description', desc.slice(0, 160));
}
export function depositPaise(e) {
  if (!e) return 0;
  if (e.deposit_paise != null) return e.deposit_paise;
  const d = e.deposit || {};
  if (d.due_paise != null) return d.due_paise;
  if (d.mode === 'fixed') return d.amount || 0;
  if (d.mode === 'percent') { const v = Math.round(((e.price_paise || 0) * (d.amount || 0)) / 100); return d.cap ? Math.min(v, d.cap) : v; }
  return d.amount_paise || 0;
}
export function hasDeposit(e) { return depositPaise(e) > 0 || (e?.deposit?.mode && e.deposit.mode !== 'none'); }
export function haversine(a, b) { const R = 6371, r = (x) => (x * Math.PI) / 180; const dl = r(b.lat - a.lat), dn = r(b.lng - a.lng); const h = Math.sin(dl / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
export const CITIES = {
  blr: { id: 'blr', name: 'Bangalore', lat: 12.9716, lng: 77.5946, areas: [['Indiranagar', 12.9784, 77.6408], ['Koramangala', 12.9352, 77.6245], ['HSR Layout', 12.9116, 77.6474], ['Whitefield', 12.9698, 77.7500], ['Jayanagar', 12.9250, 77.5938], ['Cubbon Park', 12.9763, 77.5929]] },
  hyd: { id: 'hyd', name: 'Hyderabad', lat: 17.385, lng: 78.4867, areas: [['Banjara Hills', 17.4126, 78.4482], ['Jubilee Hills', 17.4326, 78.4071], ['Gachibowli', 17.4401, 78.3489], ['HITEC City', 17.4435, 78.3772], ['Madhapur', 17.4483, 78.3915], ['Kondapur', 17.4687, 78.3647], ['Secunderabad', 17.4399, 78.4983], ['Charminar / Old City', 17.3616, 78.4747]] },
};

export const tierName = (t) => { const n = String(t ?? '').match(/\d+/); return n ? `Host level ${n[0]}` : t || ''; };

/** Money split used everywhere: Pay now (deposit, online) · Pay at venue (ticket price). */
export function moneySplit(e) {
  const dep = depositPaise(e); const priceP = e?.price_paise || 0;
  return { now: dep, venue: priceP, free: priceP === 0 && dep === 0 };
}
/** Plain-language refund summary from tiers (mirrors the server wording). */
export function tiersSummary(tiers) {
  const t = [...(tiers || [])].filter((x) => x && x.hours_before != null).sort((a, b) => b.hours_before - a.hours_before);
  if (!t.length) return '';
  const parts = t.map((x, i) => (i === 0 ? `${x.refund_pct}% back until ${x.hours_before}h before` : x.hours_before === 0 ? `${x.refund_pct}% until the plan starts` : `${x.refund_pct}% until ${x.hours_before}h`));
  const last = t[t.length - 1];
  if (last.hours_before > 0) parts.push('then 0%');
  return parts.join(', ');
}
export function tiersProblem(tiers) {
  const t = [...tiers].sort((a, b) => b.hours_before - a.hours_before);
  for (let i = 0; i < t.length; i++) {
    if (!(t[i].hours_before >= 0) || !(t[i].refund_pct >= 0 && t[i].refund_pct <= 100)) return 'Hours must be 0 or more and % between 0 and 100.';
    if (i && t[i].hours_before === t[i - 1].hours_before) return 'Two tiers have the same hours.';
    if (i && t[i].refund_pct > t[i - 1].refund_pct) return 'Refund % cannot go up as the plan gets closer.';
  }
  return '';
}
export function eventPhotos(e) { return Array.isArray(e?.photos) ? e.photos.filter(Boolean) : []; }
export const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export function uniqueNames(list) {
  const count = {}; (list || []).forEach((m) => { count[m.first_name] = (count[m.first_name] || 0) + 1; });
  const seen = {};
  return (list || []).map((m) => {
    if (count[m.first_name] < 2) return m.first_name;
    const n = (seen[m.first_name] = (seen[m.first_name] || 0) + 1);
    const li = m.last_initial || (m.last_name ? m.last_name[0] : '');
    return li ? `${m.first_name} ${li.toUpperCase()}.` : `${m.first_name} (${String.fromCharCode(64 + n)})`;
  });
}

/** Only https links to known map providers are ever rendered as an href (defence in depth; the server validates too). */
const MAP_HOSTS = ['google.com', 'www.google.com', 'maps.google.com', 'maps.app.goo.gl', 'goo.gl', 'openstreetmap.org', 'www.openstreetmap.org', 'maps.apple.com'];
export function safeMapsLink(u) {
  if (typeof u !== 'string' || u.length > 600) return null;
  let x; try { x = new URL(u); } catch { return null; }
  if (x.protocol !== 'https:' || x.username || x.password || !MAP_HOSTS.includes(x.hostname.toLowerCase())) return null;
  const h = x.hostname.toLowerCase();
  if ((h === 'google.com' || h === 'www.google.com' || h === 'goo.gl') && !x.pathname.startsWith('/maps')) return null;
  return x.href;
}
/** Localised status label. Prefers the server's status_label (Draft|Open|Confirmed|Full|Happening now|Completed|Cancelled). */
export function statusLabel(e, t) {
  const l = e?.status_label; if (!l) return e?.status || '';
  const k = 'sl_' + l.toLowerCase().replace(/\s+/g, '_'); const v = t(k); return v === k ? l : v;
}
/** Distance text. Coordinates are rounded to ~1 km for non-staff, so always show an approximate value. */
export function fmtKm(km) { const n = Number(km); if (!isFinite(n)) return ''; return n < 1 ? '< 1 km' : '~' + (n < 10 ? n.toFixed(1) : Math.round(n)) + ' km'; }

/** Quick client-side hint for names the server will reject (phone numbers, links, @handles). The server stays the authority. */
export const looksBadName = (n) => /\d{5,}|@|https?:|www\.|\.(com|in|me|co)\b/i.test(String(n).replace(/[\s-]/g, '')) || /\d{3}[\s-]?\d{3}/.test(n);

/** progress with min/max filled from the event when the server omits them (never show "N of min"). */
export const progOf = (e) => (e?.progress ? { ...e.progress, min: e.progress.min ?? e.min_seats, max: e.progress.max ?? e.max_seats } : null);
/** min/max seats from an event with fallbacks (min_seats, progress.min). */
export const seatsOf = (e) => ({ min: e?.min_seats ?? e?.progress?.min ?? '', max: e?.max_seats ?? e?.progress?.max ?? '' });
