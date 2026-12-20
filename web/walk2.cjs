const { chromium } = require('playwright');
const BASE = 'http://localhost:5173';
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = []; p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', e => errs.push('PAGEERR ' + e.message));
  const S = (n) => p.screenshot({ path: `/home/user/chalo/web/shots/${n}.png` });
  await p.goto(BASE); await p.waitForSelector('.card');
  await p.locator('.card', { hasText: 'Board Games' }).first().click(); await p.waitForSelector('h1');
  await p.click('.cta >> text=Maybe');
  await p.fill('#ph', '9000000098'); await p.click('text=Send OTP'); await p.fill('#otp', '123456'); await p.click('text=Verify & continue');
  await p.fill('#nm', 'Tester'); await p.click('text=Woman'); await p.click('.check input'); await p.click('text=Verify & continue'); await p.waitForTimeout(1200);
  await S('10-maybe');
  // confirm & pay
  await p.click('.cta >> text=/I.m sure|Confirm/'); await p.waitForTimeout(800); await S('11-pay');
  await p.click('text=Pay with GPay').catch(()=>{}); await p.waitForTimeout(2000); await S('12-confirmed');
  const t = await p.locator('.cta').innerText(); console.log('CTA', t.replace(/\n/g,' | '));
  await p.click('text=Open chat').catch(()=>console.log('no chat button')); await p.waitForTimeout(1500); await S('13-chat');
  await p.goto(BASE + '/plans'); await p.waitForTimeout(1000); await p.click('text=Confirmed'); await p.waitForTimeout(800); await S('14-plans');
  await p.goto(BASE + '/inbox'); await p.waitForTimeout(800); await S('15-inbox');
  await p.goto(BASE + '/me'); await p.waitForTimeout(600); await S('16-profile');
  console.log('ERRS', errs.slice(0, 10));
  await b.close();
})();
