// Round 5 helpers: graceful fetch, canvas cards, share.
import { get } from '../api.js';
import { coverVariant } from '../assets/covers.js';

/** GET that resolves null when the endpoint is missing (404/network) so UI can hide itself. */
export const safeGet = (path, params) => get(path, params).catch((e) => (e.status === 404 || e.status === 0 || e.status === 405 ? null : Promise.reject(e)));
export const quiet = (p) => p.catch(() => null);

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function wrap(ctx, text, maxW, max = 3) {
  const words = String(text).split(' '); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines.slice(0, max);
}
const rr = (x, a, b, w, h, r) => { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); };

/**
 * Render a 1080x1080 sticker card. kind: 'ticket' (confirmed seat) | 'invite' (N more needed).
 * Everything is drawn client-side from the generated cover art; no personal names are printed.
 */
export async function renderCard({ event, title, when, area, sure = 0, min = 0, headline, sub, kind = 'invite', brand = 'Chalo, kuch karte hain' }) {
  const c = document.createElement('canvas'); c.width = c.height = 1080; const x = c.getContext('2d');
  const INK = '#1F1A17';
  x.fillStyle = '#FFF4E0'; x.fillRect(0, 0, 1080, 1080);
  try {
    const { svg } = coverVariant({ gradient: event?.cover?.gradient, category: event?.cover?.category || event?.category, slug: event?.slug || event?.id || title, title });
    const img = await load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    x.save(); x.beginPath(); x.rect(0, 0, 1080, 560); x.clip(); x.drawImage(img, 0, -40, 1080, 640); x.restore();
  } catch { x.fillStyle = '#FFC21A'; x.fillRect(0, 0, 1080, 560); }
  x.strokeStyle = INK; x.lineWidth = 10; x.strokeRect(5, 5, 1070, 1070); x.lineWidth = 8; x.beginPath(); x.moveTo(0, 560); x.lineTo(1080, 560); x.stroke();
  x.textBaseline = 'top'; x.fillStyle = INK;
  x.font = '800 62px "Baloo 2","Trebuchet MS",sans-serif';
  const lines = wrap(x, title, 960, 2); lines.forEach((l, i) => x.fillText(l, 52, 590 + i * 64));
  let y = 590 + lines.length * 64 + 6;
  x.font = '600 36px "Noto Sans",sans-serif'; x.fillStyle = '#5E5249'; x.fillText([when, area].filter(Boolean).join(' · '), 52, y); y += 58;
  // seat capsules
  const n = Math.max(1, Math.min(min || sure || 1, 12)); const w = Math.min(84, (960 - (n - 1) * 12) / n);
  for (let i = 0; i < n; i++) {
    const px = 52 + i * (w + 12); rr(x, px, y + 6, w, 44, 22);
    if (i < sure) { x.fillStyle = '#2F9E5B'; x.fill(); } else { x.fillStyle = '#FFFBF2'; x.fill(); }
    x.lineWidth = 5; x.strokeStyle = INK; x.stroke();
  }
  y += 78;
  x.fillStyle = INK; x.font = '800 60px "Baloo 2",sans-serif'; x.fillText(headline || '', 52, y);
  if (sub) { x.font = '600 34px "Noto Sans",sans-serif'; x.fillStyle = '#5E5249'; x.fillText(sub, 52, y + 76); }
  x.fillStyle = '#B33A0A'; x.font = '800 36px "Baloo 2",sans-serif'; x.fillText(brand, 52, 1012);
  // one tilted sticker
  x.save(); x.translate(850, 130); x.rotate(kind === 'ticket' ? -0.05 : 0.044);
  rr(x, -170, -44, 340, 88, 16); x.fillStyle = '#FFC21A'; x.fill(); x.lineWidth = 6; x.strokeStyle = INK; x.stroke();
  x.fillStyle = INK; x.font = '800 48px "Baloo 2",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(kind === 'ticket' ? 'PAKKA!' : 'CHALO?', 0, 4); x.restore();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  return { blob, url: c.toDataURL('image/png') };
}

/** Share the PNG with the native sheet when possible; otherwise resolves 'link' so the caller can fall back. */
export async function shareImage(blob, text, url) {
  try {
    if (!blob) return 'link';
    const file = new File([blob], 'chalo-plan.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${url}` }); return 'shared'; }
    return 'link';
  } catch (e) { return e?.name === 'AbortError' ? 'cancelled' : 'link'; }
}
export const waLink = (text, url) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
export async function copyText(s) { try { await navigator.clipboard.writeText(s); return true; } catch { return false; } }
export function saveBlob(blob, name = 'chalo-plan.png') { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
