// Link-preview support: og/twitter meta injection into the SPA html + a generated cover-art SVG card.
import { jparse, istWhen } from './util.js';
import { parseEvent } from './events.js';
import { canView } from './lifecycle.js';

let coverSvg = null;
try { coverSvg = (await import('../design/kit/covers.js')).coverSvg; } catch { coverSvg = null; }

export const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1).trimEnd() + '…' : String(s));

function wrap(text, max, lines) {
  const words = String(text).split(/\s+/), out = [];
  let cur = '';
  for (const w of words) { if ((cur + ' ' + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + ' ' + w).trim(); }
  if (cur) out.push(cur);
  if (out.length > lines) { out.length = lines; out[lines - 1] = clip(out[lines - 1] + '…', max); }
  return out;
}

/** 1200x630 card for an event (or a generic Chalo card when ev is null). */
const HEX = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_GRADIENT = ['#FFC21A', '#FF5A1F'];
/** Cover values are host-supplied (older rows may hold anything): only #RRGGBB colours, no markup characters in the emoji. */
export function safeCover(c) {
  const cover = c && typeof c === 'object' ? c : {};
  const gradient = Array.isArray(cover.gradient) && cover.gradient.length === 2 && cover.gradient.every((x) => typeof x === 'string' && HEX.test(x)) ? cover.gradient : DEFAULT_GRADIENT;
  const emoji = typeof cover.emoji === 'string' ? cover.emoji.replace(/[<>&"'`\\]/g, '').slice(0, 8) || '🎉' : '🎉';
  const category = typeof cover.category === 'string' && /^[a-z_-]{1,20}$/.test(cover.category) ? cover.category : 'trek';
  return { category, gradient, emoji };
}

export function ogSvg(ev) {
  const e = ev ? parseEvent(ev) : null;
  const cover = safeCover(e?.cover);
  if (!e?.cover?.category && /^[a-z_-]{1,20}$/.test(e?.category || '')) cover.category = e.category;
  let art = '';
  if (coverSvg) {
    try { art = coverSvg({ emoji: cover.emoji, gradient: cover.gradient, category: cover.category || 'trek', seed: String(e?.slug || 'chalo').replace(/[^a-z0-9-]/gi, '') }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''); } catch { art = ''; }
  }
  const [c1, c2] = cover.gradient;
  const title = wrap(e ? e.title : 'Chalo, kuch karte hain', 26, 2);
  const sub = e ? `${istWhen(e.starts_at)} · ${e.area || ''}`.replace(/ · $/, '') : 'Group plans in Bangalore and Hyderabad';
  const price = e ? (e.price_paise ? `₹${Math.round(e.price_paise / 100)}` : 'Free') : '';
  const bg = art
    ? `<svg x="0" y="0" width="1200" height="630" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">${art}</svg>`
    : `<defs><linearGradient id="og" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="${esc(c1)}"/><stop offset="1" stop-color="${esc(c2)}"/></linearGradient></defs><rect width="1200" height="630" fill="url(#og)"/><text x="900" y="360" font-size="220" text-anchor="middle">${esc(cover.emoji || '🎉')}</text>`;
  const ty = 392 - (title.length - 1) * 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${esc(e ? e.title : 'Chalo')}">
${bg}
<g transform="translate(60 330)"><rect x="6" y="6" width="860" height="250" rx="24" fill="#1F1A17"/><rect width="860" height="250" rx="24" fill="#FFFBF2" stroke="#1F1A17" stroke-width="4"/>
${title.map((l, i) => `<text x="36" y="${72 + i * 62}" font-family="Baloo 2,Arial Black,sans-serif" font-weight="800" font-size="56" fill="#1F1A17">${esc(l)}</text>`).join('')}
<text x="36" y="${72 + title.length * 62 + 6}" font-family="Noto Sans,Arial,sans-serif" font-size="30" fill="#1F1A17">${esc(clip(sub, 52))}${price ? ' · ' + esc(price) : ''}</text></g>
<g transform="translate(60 48) rotate(-4)"><rect width="190" height="62" rx="31" fill="#FF5A1F" stroke="#1F1A17" stroke-width="4"/><text x="95" y="44" text-anchor="middle" font-family="Baloo 2,Arial Black,sans-serif" font-weight="800" font-size="38" fill="#FFFBF2">Chalo?</text></g>
</svg>`;
}

const setMeta = (html, tags) => {
  let out = html.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>\s*/gi, '').replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '');
  return out.replace(/<\/head>/i, () => tags + '\n</head>'); // replacer fn: no $-pattern expansion of user text
};
export function injectMeta(html, m) {
  const t = [`<title>${esc(m.title)}</title>`, `<meta name="description" content="${esc(m.description)}" />`, `<link rel="canonical" href="${esc(m.url)}" />`,
    `<meta property="og:site_name" content="Chalo" />`, `<meta property="og:type" content="${esc(m.type || 'website')}" />`, `<meta property="og:title" content="${esc(m.title)}" />`,
    `<meta property="og:description" content="${esc(m.description)}" />`, `<meta property="og:url" content="${esc(m.url)}" />`,
    `<meta property="og:image" content="${esc(m.image)}" />`, `<meta property="og:image:type" content="image/svg+xml" />`, `<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`, `<meta name="twitter:title" content="${esc(m.title)}" />`, `<meta name="twitter:description" content="${esc(m.description)}" />`, `<meta name="twitter:image" content="${esc(m.image)}" />`].join('\n');
  return setMeta(html, t);
}

export function eventMeta(ctx, ev, base, share) {
  const e = parseEvent(ev), host = ctx.get('SELECT display_name FROM hosts WHERE id=?', ev.host_id);
  const sure = ctx.get(`SELECT COALESCE(SUM(seats),0) n FROM registrations WHERE event_id=? AND state IN ('sure','attended')`, ev.id).n;
  const need = Math.max(0, ev.min_seats - sure);
  const price = ev.price_paise ? `₹${Math.round(ev.price_paise / 100)}` : 'Free';
  const description = clip(`${istWhen(ev.starts_at)} · ${e.area || ''} · ${price} · ${sure} sure${need ? `, ${need} more needed to confirm` : ', plan confirmed'}. Hosted by ${host?.display_name || 'a Chalo host'}.`, 200);
  return { title: `${e.title} — Chalo`, description, url: `${base}/e/${ev.slug}${share ? `?t=${ev.share_token}` : ''}`, image: `${base}/og/${ev.slug}.svg${share ? `?t=${ev.share_token}` : ''}` };
}
export function hostMeta(ctx, ho, base) {
  const n = ctx.all(`SELECT * FROM events WHERE host_id=? AND status IN ('published','confirmed','full') AND visibility='public'`, ho.id).filter((e) => canView(ctx, e, null, null)).length; // anonymous crawler view
  return { title: `${ho.display_name} on Chalo`, description: clip(`${ho.bio ? ho.bio + ' · ' : ''}${n} upcoming plan${n === 1 ? '' : 's'} on Chalo.`, 200), url: `${base}/h/${ho.handle}`, image: `${base}/og/host.svg` };
}
export function communityMeta(ctx, c, base) {
  const n = ctx.all(`SELECT * FROM events WHERE status IN ('published','confirmed','full') AND visibility='public' AND starts_at>?`, ctx.nowISO()).filter((e) => jparse(e.community_ids, []).includes(c.slug) && canView(ctx, e, null, null)).length;
  return { title: `${c.name} on Chalo`, description: clip(`${c.description ? c.description + ' · ' : ''}${n} upcoming plan${n === 1 ? '' : 's'} for ${c.name}.`, 200), url: `${base}/c/${c.slug}`, image: `${base}/og/host.svg` };
}
