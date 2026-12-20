const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  for (const w of [390, 1200]) {
    const p = await b.newPage({ viewport: { width: w, height: 900 } });
    await p.goto('file:///home/user/chalo/design/preview.html'); await p.waitForTimeout(800);
    await p.screenshot({ path: `/home/user/chalo/design/shots/preview-${w}.png`, fullPage: true });
  }
  await b.close();
})();
