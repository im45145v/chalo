const { chromium } = require('playwright');
const BASE = 'http://localhost:5173';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = []; p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  await p.goto(BASE);
  const r = await p.request.post(BASE + '/api/dev/login-as', { data: { phone: '9000002008' } }); const d = await r.json();
  await p.evaluate((t) => { localStorage.setItem('chalo_token', t); }, d.token);
  const pages = ['/', '/e/glass-bending-evening-f389', '/e/skandagiri-night-trek-8734', '/e/women-s-sunday-run-chai-at-cubbon-park-d272', '/plans', '/inbox', '/me', '/host', '/host/new', '/h/rohan-trails'];
  for (const u of pages) {
    await p.goto(BASE + u); await p.waitForTimeout(900);
    const res = await p.evaluate(() => {
      const bad = [], over = document.documentElement.scrollWidth > innerWidth + 1;
      document.querySelectorAll('a,button,input:not([type=checkbox]),select,textarea').forEach((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); if (r.width && r.height && cs.visibility !== 'hidden' && (r.height < 43.5 || r.width < 43.5) && !el.closest('.chips') ) { if (r.width < 43.5 && el.tagName === 'A' && r.height >= 43.5 && el.closest('.small')) return; bad.push((el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 25) + ` ${Math.round(r.width)}x${Math.round(r.height)}`); } });
      return { over, bad: bad.slice(0, 8) };
    });
    console.log(u, JSON.stringify(res));
  }
  // dark + women-only + hyd near me
  await p.goto(BASE + '/e/women-s-sunday-run-chai-at-cubbon-park-d272'); await p.evaluate(() => localStorage.setItem('chalo_theme', 'dark')); await p.reload(); await p.waitForTimeout(800);
  await p.screenshot({ path: '/home/user/chalo/web/shots/50-dark-women.png' });
  await p.goto(BASE); await p.waitForTimeout(800); await p.screenshot({ path: '/home/user/chalo/web/shots/51-dark-explore.png' });
  await p.evaluate(() => { localStorage.setItem('chalo_theme', 'light'); localStorage.setItem('chalo_loc2', JSON.stringify({ city: 'hyd', near: true, radius: 10, lat: 17.4326, lng: 78.4071, areaName: 'Jubilee Hills' })); }); await p.reload(); await p.waitForTimeout(1200);
  await p.screenshot({ path: '/home/user/chalo/web/shots/52-hyd-near.png' });
  console.log('ERRS', errs.slice(0, 8));
  await b.close();
})();
