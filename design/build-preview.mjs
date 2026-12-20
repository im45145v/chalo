// node design/build-preview.mjs  -> writes design/preview.html (self-contained, fonts loaded from ./fonts)
import fs from 'node:fs';
import { coverSvg, CATEGORIES } from './kit/covers.js';
const K = new URL('./kit/', import.meta.url).pathname;
const rd = (p) => fs.readFileSync(K + p, 'utf8');
const icons = JSON.parse(rd('icons/index.json'));
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const cr = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return ((x + .05) / (y + .05)); };
const pairs = [
  ['ink on cream', '#1F1A17', '#FFF4E0'], ['muted on cream', '#5E5249', '#FFF4E0'], ['muted on paper', '#5E5249', '#FFFBF2'],
  ['ink on orange (CTA)', '#1F1A17', '#FF5A1F'], ['accent-text on cream', '#B33A0A', '#FFF4E0'], ['accent-text on paper', '#B33A0A', '#FFFBF2'],
  ['teal-text on cream', '#0A6B67', '#FFF4E0'], ['error-text on cream', '#B81F33', '#FFF4E0'], ['ink on haldi', '#1F1A17', '#FFC21A'],
  ['ink on gulabi', '#1F1A17', '#F2548B'], ['ink on leaf', '#1F1A17', '#2F9E5B'], ['paper on teal-deep sticker', '#FFFBF2', '#0A6B67'],
  ['dark text on #14110F', '#F5EBDD', '#14110F'], ['dark muted on card', '#BBAE9F', '#1E1A17'], ['dark accent-text on card', '#FF9A66', '#1E1A17'],
  ['ink on dark accent', '#1F1A17', '#FF7A3D'], ['dark teal-text on card', '#4FD1CB', '#1E1A17'], ['dark error-text on card', '#FF7B8B', '#1E1A17'],
];
const rows = pairs.map(([n, a, b]) => { const r = cr(a, b); return `<tr><td>${n}</td><td><span class="sw" style="background:${b};color:${a}">Aa</span></td><td>${r.toFixed(2)}</td><td>${r >= 4.5 ? 'AA' : r >= 3 ? 'large only' : 'FAIL'}</td></tr>`; }).join('');
console.log(pairs.map(([n, a, b]) => n + ' ' + cr(a, b).toFixed(2)).join('\n'));
const pal = [['Cream', '#FFF4E0'], ['Paper', '#FFFBF2'], ['Ink', '#1F1A17'], ['Orange', '#FF5A1F'], ['Haldi', '#FFC21A'], ['Teal', '#0E8F8A'], ['Gulabi', '#F2548B'], ['Leaf', '#2F9E5B'], ['Mehendi', '#7A8B3A'], ['Error', '#D7263D']];
const sw = pal.map(([n, h]) => `<div class="pal"><i style="background:${h}"></i><b>${n}</b><span>${h}</span></div>`).join('');
const ic = icons.map((n) => `<figure>${rd(`icons/${n}.svg`)}<figcaption>${n}</figcaption></figure>`).join('');
const catMeta = { trek: '🥾', craft: '🏺', food: '🍛', workshop: '🛠️', games: '🎲', music: '🎤', sports: '🏃' };
const covers = (seed) => CATEGORIES.map((c) => `<div class="cov">${coverSvg({ category: c, seed, emoji: catMeta[c] })}<span>${c}</span></div>`).join('');
const empties = ['empty', 'cancelled', 'confirmed', 'refund', 'offline', 'error'].map((n) => `<figure>${rd(`empty-states/${n}.svg`)}<figcaption>${n}</figcaption></figure>`).join('');
const dots = (on, maybe, need) => `<span class="dots">${Array.from({ length: need + 2 }, (_, i) => `<i class="${i < on ? 'on' : i < on + maybe ? 'maybe' : ''} ${i === need - 1 ? 'min' : ''}"></i>`).join('')}</span>`;
const eventCard = (cat, title, meta, on, maybe, need) => `<article class="card ev"><div class="evc">${coverSvg({ category: cat, seed: title, emoji: catMeta[cat] })}<span class="sticker tilt-l">${need - on} more needed</span></div><div class="evb"><h3>${title}</h3><p class="muted">${meta}</p><p class="row">${dots(on, maybe, need)}<span>${on} of ${need} sure</span></p><p class="row"><span class="chip">${rd('icons/pin.svg')}Koramangala</span><span class="chip">${rd('icons/rupee.svg')}800 all-in</span></p><button class="btn">Pakka, I'm in</button></div></article>`;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chalo visual kit preview</title>
<style>
${['baloo800:Baloo 2:800', 'baloo600:Baloo 2:600', 'nsans400:Noto Sans:400', 'nsans600:Noto Sans:600', 'nsd800:Noto Sans Devanagari:800', 'nsd400:Noto Sans Devanagari:400', 'nsk400:Noto Sans Kannada:400', 'nst400:Noto Sans Telugu:400'].map((s) => { const [f, fam, w] = s.split(':'); return `@font-face{font-family:"${fam}";font-weight:${w};src:url(fonts/${f}.ttf) format("truetype");font-display:swap}`; }).join('\n')}
${rd('patterns.css')}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:400 16px/1.55 var(--font-body)}
main{max-width:1160px;margin:0 auto;padding:24px 16px 64px}
h1,h2,h3{font-family:var(--font-display);font-weight:800;line-height:1.1;margin:0}h1{font-size:clamp(32px,6vw,56px)}h2{font-size:28px;margin:48px 0 16px}h3{font-size:20px}
.muted{color:var(--text-muted)}.lead{max-width:60ch}
.logos{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}.lp{border:2px solid var(--ink);border-radius:16px;padding:20px;display:flex;gap:16px;align-items:center;justify-content:center;background:var(--paper)}.lp.d{background:#14110F;border-color:#F5EBDD}.lp svg{max-width:100%;height:auto}
.pals{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:12px}.pal i{display:block;height:56px;border:2px solid var(--ink);border-radius:12px;box-shadow:2px 2px 0 var(--ink)}.pal b{display:block;font-family:var(--font-display);margin-top:6px}.pal span{font-size:13px;color:var(--text-muted)}
table{border-collapse:collapse;width:100%;font-size:14px}td{padding:6px 8px;border-bottom:1px solid var(--dot)}.sw{display:inline-block;padding:2px 10px;border-radius:8px;border:1px solid var(--dot);font-weight:600}
.icons{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:12px}.icons figure{margin:0;text-align:center}.icons svg{width:40px;height:40px;color:var(--text)}.icons figcaption{font-size:12px;color:var(--text-muted)}
.panel{border:2px solid var(--line);border-radius:16px;padding:16px;background:var(--bg);color:var(--text);margin-bottom:16px}.panel>h3{margin-bottom:12px}
.covs{display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:12px}.cov{position:relative}.cov svg{display:block;width:100%;aspect-ratio:4/3;border:2px solid var(--line);border-radius:14px;box-shadow:var(--sh)}.cov span{font-size:13px;color:var(--text-muted)}
.emp{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}.emp figure{margin:0;text-align:center}.emp svg{width:100%;max-width:200px;height:auto}.emp figcaption{font-size:13px;color:var(--text-muted)}
.evs{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px}.ev{overflow:hidden}.evc{position:relative}.evc svg{display:block;width:100%;aspect-ratio:4/3;border-bottom:2px solid var(--line)}.evc .sticker{position:absolute;left:10px;top:10px}.evb{padding:14px 16px 16px;display:grid;gap:8px}.evb p{margin:0}.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.chip svg{width:20px;height:20px;margin-right:6px}
.type p{margin:4px 0}.hi{font-family:var(--font-display);font-weight:800}
.btnrow{display:flex;flex-wrap:wrap;gap:12px;align-items:center}.conf{position:relative;min-height:120px;border:2px dashed var(--line);border-radius:16px;display:grid;place-items:center}
.sk{display:grid;gap:8px;max-width:320px}
</style></head><body><main>
<p class="sticker tilt-r">PROTOTYPE · visual kit v0.1</p>
<h1>Chalo <span class="hi" style="color:var(--teal-text)">चलो</span> visual kit</h1>
<p class="lead muted">Warm zine/sticker system: hard ink shadows, block-print dots, chai-cup mascot, doodle icons. No hearts, no stock photos.</p>
<h2>Logo and app icon</h2>
<div class="logos"><div class="lp">${rd('logo.svg')}</div><div class="lp d">${rd('logo-dark.svg')}</div><div class="lp">${rd('logo-mark.svg').replace('width="256" height="256"', 'width="96" height="96"')}${rd('app-icon-512.svg').replace('width="512" height="512"', 'width="96" height="96"')}${rd('app-icon-maskable-512.svg').replace('width="512" height="512"', 'width="96" height="96" style="border-radius:50%"')}</div></div>
<h2>Palette</h2><div class="pals">${sw}</div>
<h2>Contrast (computed)</h2><table><tr><td>Pair</td><td>Sample</td><td>Ratio</td><td>Result</td></tr>${rows}</table>
<h2>Type</h2><div class="type"><p class="hi" style="font-size:40px">Baloo 2 800: Sunrise at Nandi</p><p style="font-family:var(--font-display);font-weight:600;font-size:22px">Baloo 2 600: 3 aa gaye, 3 aur chahiye.</p><p>Noto Sans 400 body, 16/1.55. Meet at the Metro gate, 5:15 AM. Cancel free until Fri 6 PM.</p><p class="muted">Noto Sans 600 muted, 14px. Kannada: ನಮಸ್ಕಾರ. Telugu: నమస్కారం. Hindi: चलो, कुछ करते हैं।</p></div>
<h2>Icons (currentColor stroke)</h2><div class="icons">${ic}</div>
<h2>Covers, every category</h2>
<div class="panel"><h3>Light</h3><div class="covs">${covers(1)}</div></div>
<div class="panel" data-theme="dark"><h3>Dark</h3><div class="covs">${covers(2)}</div></div>
<h2>Empty states</h2>
<div class="panel"><div class="emp">${empties}</div></div>
<div class="panel" data-theme="dark"><div class="emp">${empties}</div></div>
<h2>Event cards and progress dots</h2>
<div class="evs">${eventCard('trek', 'Nandi Hills sunrise trek', 'Sat 6 Dec, 4:30 AM. 4.2 km away', 3, 2, 6)}${eventCard('craft', 'Pottery in Jayanagar', 'Sun 7 Dec, 11 AM. 1.8 km away', 5, 1, 6)}</div>
<div class="panel" data-theme="dark" style="margin-top:16px"><div class="evs">${eventCard('music', 'Open mic, Indiranagar', 'Fri 12 Dec, 7 PM. 2.3 km away', 4, 0, 8)}${eventCard('food', 'Irani chai walk, Old City', 'Sun 14 Dec, 6 PM. 6 km away', 6, 1, 6)}</div></div>
<h2>Buttons, sticker, confetti, skeleton</h2>
<div class="btnrow"><button class="btn">Pakka, I'm in</button><span class="chip">Weekend</span><span class="sticker sticker--teal">Verified host</span><span class="sticker sticker--gulabi">Women only</span><span class="sticker sticker--leaf">Confirmed</span></div>
<div class="conf" style="margin-top:16px"><div class="confetti" aria-hidden="true">${'<i></i>'.repeat(16)}</div><h3>Pakka! Aap in ho.</h3></div>
<div class="sk" style="margin-top:16px"><div class="skeleton" style="height:120px"></div><div class="skeleton" style="height:18px;width:70%"></div><div class="skeleton" style="height:18px;width:40%"></div></div>
</main></body></html>`;
fs.writeFileSync(new URL('./preview.html', import.meta.url).pathname, html);
