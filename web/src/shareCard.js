import { coverVariant } from './assets/covers.js';
import { fmtWhen, price } from './util.js';

const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function wrap(ctx, text, maxW) {
  const words = String(text).split(' '); const lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines.slice(0, 3);
}
// Builds a square 1080px WhatsApp card from the generated cover art. Falls back to 'link' when sharing files is unsupported.
export async function shareCard(e, url) {
  try {
    const { svg } = coverVariant({ gradient: e.cover?.gradient, category: e.cover?.category || e.category, slug: e.slug || e.id, title: e.title });
    const img = await load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
    const c = document.createElement('canvas'); c.width = c.height = 1080; const x = c.getContext('2d');
    x.fillStyle = '#FFF4E0'; x.fillRect(0, 0, 1080, 1080);
    x.drawImage(img, 0, 0, 1080, 760);
    x.strokeStyle = '#1F1A17'; x.lineWidth = 8; x.strokeRect(4, 4, 1072, 1072); x.beginPath(); x.moveTo(0, 760); x.lineTo(1080, 760); x.stroke();
    x.fillStyle = '#1F1A17'; x.textBaseline = 'top';
    x.font = '800 60px "Baloo 2", "Trebuchet MS", sans-serif';
    const lines = wrap(x, e.title, 960); lines.forEach((l, i) => x.fillText(l, 48, 790 + i * 62));
    x.font = '600 34px "Noto Sans", sans-serif'; x.fillStyle = '#5E5249';
    x.fillText(`${fmtWhen(e.starts_at)} · ${e.area} · ${price(e)}`, 48, 790 + lines.length * 62 + 8);
    x.fillStyle = '#FF5A1F'; x.font = '800 40px "Baloo 2", sans-serif'; x.fillText('Chalo, kuch karte hain', 48, 1010);
    const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
    if (!blob) return 'link';
    const file = new File([blob], 'chalo-plan.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: `Chalo, ${e.title} (${fmtWhen(e.starts_at)}). Join me: ${url}` }); return 'shared'; }
    return 'link';
  } catch (err) { return err?.name === 'AbortError' ? 'cancelled' : 'link'; }
}
