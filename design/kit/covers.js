// Chalo procedural cover art. coverSvg({emoji,gradient,category,seed}) -> inline SVG string (4:3, 400x300).
// gradient: [c1,c2] hex array, or a CSS string containing two hex colours; falls back to the category default.
// No stock photos, no people. Deterministic per seed. Typically 1.5-3.5 KB.
const INK = '#1F1A17', PAPER = '#FFFBF2';
const DEF = {
  trek: ['#FFC21A', '#FF5A1F'], craft: ['#F2548B', '#FFC21A'], food: ['#FF5A1F', '#FFC21A'],
  workshop: ['#0E8F8A', '#FFC21A'], games: ['#0E8F8A', '#7A8B3A'], music: ['#F2548B', '#7A3FA0'],
  sports: ['#2F9E5B', '#FFC21A'],
};
const ALIAS = { pottery: 'craft', hike: 'trek', run: 'sports', cycling: 'sports', dining: 'food', 'open-mic': 'music' };
function rng(seed) {
  let s = 0;
  const str = String(seed ?? 1);
  for (let i = 0; i < str.length; i++) s = (Math.imul(s, 31) + str.charCodeAt(i)) | 0;
  s = s >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const f = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/[<>&"]/g, '');
function colors(g, cat) {
  let c = Array.isArray(g) ? g : typeof g === 'string' ? (g.match(/#[0-9a-fA-F]{6}/g) || []) : [];
  return c.length >= 2 ? c : DEF[cat];
}
const hills = (r, n, base, cols, amp) => {
  let out = '';
  for (let i = 0; i < n; i++) {
    const y = base + i * 26, pts = [];
    let d = `M-10 300V${f(y)}`;
    for (let x = -10; x <= 410; x += 70) d += `Q${f(x + 35)} ${f(y - amp * (0.4 + r()))} ${f(x + 70)} ${f(y - amp * r() * 0.5)}`;
    out += `<path d="${d}V300z" fill="${cols[i % cols.length]}" stroke="${INK}" stroke-width="2.5"/>`;
  }
  return out;
};
const scenes = {
  trek(r, c) {
    const px = 60 + r() * 220, tall = 90 + r() * 50;
    return `<circle cx="${f(300 - r() * 160)}" cy="${f(70 + r() * 25)}" r="34" fill="#FFF4E0" stroke="${INK}" stroke-width="3"/>` +
      `<path d="M${f(px - 150)} 230L${f(px)} ${f(230 - tall - 60)}L${f(px + 60)} ${f(230 - tall)}L${f(px + 100)} ${f(230 - tall + 30)}L${f(px + 220)} 230z" fill="#0E8F8A" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
      `<path d="M${f(px - 24)} ${f(230 - tall - 28)}L${f(px)} ${f(230 - tall - 60)}L${f(px + 22)} ${f(230 - tall - 26)}L${f(px + 8)} ${f(230 - tall - 36)}L${f(px - 4)} ${f(230 - tall - 22)}z" fill="${PAPER}"/>` +
      hills(r, 2, 215, ['#2F9E5B', '#7A8B3A'], 40) +
      `<path d="M0 285q80-30 150-14t120-4 130 18" fill="none" stroke="${PAPER}" stroke-width="5" stroke-dasharray="2 12" stroke-linecap="round"/>`;
  },
  craft(r, c) {
    const b = f(54 + r() * 16), cx = 200, n = f(18 + r() * 6);
    return `<ellipse cx="200" cy="262" rx="130" ry="22" fill="${INK}" opacity=".15"/><rect x="${cx - 62}" y="236" width="124" height="26" rx="8" fill="${PAPER}" stroke="${INK}" stroke-width="3"/>` +
      `<path d="M${cx - n} 66H${cx + n}C${cx + n} 100 ${cx + b} 108 ${cx + b} 160C${cx + b} 202 ${cx + 40} 226 ${cx + 34} 236H${cx - 34}C${cx - 40} 226 ${cx - b} 202 ${cx - b} 160C${cx - b} 108 ${cx - n} 100 ${cx - n} 66z" fill="#FF5A1F" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>` +
      `<path d="M${cx - b + 6} 140q${b - 6} 18 ${2 * b - 12} 0M${cx - b + 4} 176q${b - 4} 16 ${2 * b - 8} 0" fill="none" stroke="#FFC21A" stroke-width="6" stroke-linecap="round"/>` +
      `<path d="M${cx - n - 4} 66h${2 * n + 8}" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>` +
      `<g fill="${PAPER}" stroke="${INK}" stroke-width="2.5"><ellipse cx="${f(70 + r() * 30)}" cy="244" rx="26" ry="16"/><circle cx="${f(310 + r() * 40)}" cy="${f(90 + r() * 30)}" r="14"/></g>`;
  },
  food(r, c) {
    const n = 3 + Math.floor(r() * 2);
    let s = `<ellipse cx="200" cy="205" rx="150" ry="62" fill="${PAPER}" stroke="${INK}" stroke-width="3.5"/><ellipse cx="200" cy="205" rx="112" ry="42" fill="#FFC21A" stroke="${INK}" stroke-width="3"/>`;
    const cols = ['#2F9E5B', '#F2548B', '#FF5A1F', '#7A8B3A'];
    for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = r() * 70; s += `<circle cx="${f(200 + Math.cos(a) * d)}" cy="${f(205 + Math.sin(a) * d * 0.38)}" r="${f(8 + r() * 8)}" fill="${cols[i % 4]}" stroke="${INK}" stroke-width="2.5"/>`; }
    for (let i = 0; i < n; i++) { const x = 130 + i * 50 + r() * 14; s += `<path d="M${f(x)} 130q-14-16 0-30t0-30" fill="none" stroke="${PAPER}" stroke-width="5" stroke-linecap="round"/>`; }
    return s;
  },
  workshop(r, c) {
    let s = `<g fill="none" stroke="${INK}" stroke-width="2" opacity=".35">`;
    for (let x = 0; x <= 400; x += 40) s += `<path d="M${x} 0V300"/>`;
    for (let y = 0; y <= 300; y += 40) s += `<path d="M0 ${y}H400"/>`;
    s += '</g>';
    const t = (x, y, rot, col) => `<g transform="rotate(${rot} ${x} ${y})"><rect x="${x}" y="${y}" width="150" height="26" rx="6" fill="${col}" stroke="${INK}" stroke-width="3"/><path d="M${x + 14} ${y}v10M${x + 34} ${y}v14M${x + 54} ${y}v10M${x + 74} ${y}v14M${x + 94} ${y}v10" stroke="${INK}" stroke-width="2.5"/></g>`;
    return s + t(60, 70 + r() * 20, -12, '#FFC21A') + `<rect x="${f(120 + r() * 40)}" y="140" width="160" height="110" rx="10" fill="${PAPER}" stroke="${INK}" stroke-width="3.5" transform="rotate(${f(r() * 6 - 3)} 200 195)"/><path d="M150 170h100M150 195h70M150 220h90" stroke="#0E8F8A" stroke-width="7" stroke-linecap="round"/><path d="M290 90l50 50-20 20-50-50z" fill="#FF5A1F" stroke="${INK}" stroke-width="3"/>`;
  },
  games(r, c) {
    let s = '';
    const cols = ['#FF5A1F', '#FFC21A', '#F2548B', '#FFFBF2'];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) s += `<rect x="${60 + i * 50}" y="${90 + j * 38}" width="50" height="38" fill="${(i + j) % 2 ? PAPER : '#FFC21A'}" stroke="${INK}" stroke-width="2.5"/>`;
    const die = (x, y, rot, pips) => `<g transform="rotate(${rot} ${x + 30} ${y + 30})"><rect x="${x}" y="${y}" width="60" height="60" rx="12" fill="#FF5A1F" stroke="${INK}" stroke-width="3.5"/>${pips.map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="5.5" fill="${PAPER}"/>`).join('')}</g>`;
    const n = r() > 0.5;
    return s + die(250, 50 + r() * 20, f(r() * 30 - 10), n ? [[15, 15], [30, 30], [45, 45]] : [[15, 15], [45, 15], [30, 30], [15, 45], [45, 45]]) + die(290, 160 + r() * 30, f(r() * 40 - 20), [[18, 18], [42, 42]]) + `<circle cx="${f(110 + r() * 60)}" cy="${f(130 + r() * 60)}" r="16" fill="#F2548B" stroke="${INK}" stroke-width="3"/>`;
  },
  music(r, c) {
    let s = `<g stroke="${INK}" stroke-width="2.5" opacity=".5">`;
    for (let i = 0; i < 5; i++) s += `<path d="M0 ${70 + i * 14}H400"/>`;
    s += `</g><rect x="188" y="130" width="24" height="120" rx="6" fill="#1F1A17"/><rect x="140" y="246" width="120" height="14" rx="7" fill="#1F1A17"/>`;
    s += `<rect x="160" y="60" width="80" height="96" rx="40" fill="#FFC21A" stroke="${INK}" stroke-width="3.5"/><path d="M168 96h64M168 112h64M168 128h64" stroke="${INK}" stroke-width="3"/>`;
    for (let i = 0; i < 4; i++) { const x = 40 + r() * 320, y = 40 + r() * 180; if (Math.abs(x - 200) < 80) continue; s += `<g fill="${PAPER}" stroke="${INK}" stroke-width="3"><ellipse cx="${f(x)}" cy="${f(y + 26)}" rx="11" ry="8"/><path d="M${f(x + 10)} ${f(y + 24)}V${f(y)}q16 4 14 20" fill="none"/></g>`; }
    return s;
  },
  sports(r, c) {
    const x = f(60 + r() * 160);
    return `<path d="M-10 230q200-60 420 0V300H-10z" fill="#2F9E5B" stroke="${INK}" stroke-width="3"/><path d="M-10 262q200-50 420 0" fill="none" stroke="${PAPER}" stroke-width="5" stroke-dasharray="14 10"/>` +
      `<g transform="translate(${x} ${f(110 + r() * 20)})"><circle cx="70" cy="70" r="62" fill="${PAPER}" stroke="${INK}" stroke-width="3.5"/><path d="M70 8v124M8 70h124M24 28q46 42 92 0M24 112q46-42 92 0" fill="none" stroke="${INK}" stroke-width="3"/></g>` +
      `<g fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round" opacity=".6"><path d="M30 120h60M10 150h56M40 180h40"/></g><circle cx="${f(320 + r() * 30)}" cy="62" r="30" fill="#FFF4E0" stroke="${INK}" stroke-width="3"/>`;
  },
};
export const CATEGORIES = Object.keys(scenes);
export function coverSvg({ emoji = '', gradient, category = 'trek', seed = 1 } = {}) {
  const cat = scenes[category] ? category : ALIAS[category] || 'trek';
  const [c1, c2] = colors(gradient, cat);
  const r = rng(`${cat}:${seed}`);
  const id = 'g' + Math.floor(r() * 1e6).toString(36);
  let dots = '';
  for (let i = 0; i < 9; i++) dots += `<circle cx="${f(r() * 400)}" cy="${f(r() * 300)}" r="${f(2 + r() * 3)}"/>`;
  const em = emoji ? `<g transform="rotate(-8 348 252)"><circle cx="348" cy="252" r="30" fill="${PAPER}" stroke="${INK}" stroke-width="3.5"/><text x="348" y="264" font-size="32" text-anchor="middle" font-family="Noto Color Emoji,Apple Color Emoji,Segoe UI Emoji,sans-serif">${esc(emoji)}</text></g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(cat)} illustration"><defs><linearGradient id="${id}" x1="0" y1="0" x2=".4" y2="1"><stop stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="400" height="300" fill="url(#${id})"/><g fill="${PAPER}" opacity=".35">${dots}</g>${scenes[cat](r, [c1, c2])}${em}</svg>`;
}
export default coverSvg;
