const TZ = 'Asia/Kolkata';
export const rupees = (paise) => '₹' + Math.round((paise || 0) / 100).toLocaleString('en-IN');
export const price = (e) => (e?.price_paise > 0 ? rupees(e.price_paise) : 'Free');
const f = (o, d) => { try { return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...o }).format(new Date(d)); } catch { return ''; } };
export const fmtDay = (d) => f({ weekday: 'short', day: 'numeric', month: 'short' }, d);
export const fmtTime = (d) => f({ hour: 'numeric', minute: '2-digit', hour12: true }, d).toLowerCase();
export const fmtWhen = (d) => (d ? `${fmtDay(d)}, ${fmtTime(d)}` : '');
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
export function share(e) { const u = `${location.origin}/e/${e.slug || e.id}`; return `https://wa.me/?text=${encodeURIComponent(`Chalo, ${e.title} (${fmtWhen(e.starts_at)}). Join me: ${u}`)}`; }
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
