// usage: node shot.js "<query>" out.png [waitMs] [eyeX eyeY] [jsAfter]
const { chromium } = require('playwright');
(async () => {
  const [q, out, wait = '4000', ex = '0', ey = '0', js = ''] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 393, height: 852 }, deviceScaleFactor: +(process.env.DSF||1) });
  const logs = [];
  p.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
  p.on('pageerror', (e) => logs.push('PAGEERROR: ' + e.message));
  await p.goto('http://localhost:8080/?nointro&quality=medium&' + q);
  await p.waitForTimeout(1500);
  await p.evaluate(([x, y]) => { const m = window.__pw?.engine?.motion; if (m) { m.setManual(+x, +y, 'pointer'); } }, [ex, ey]);
  if (js) await p.evaluate(js);
  await p.waitForTimeout(+wait);
  await p.screenshot({ path: out, ...(process.env.CLIP ? { clip: JSON.parse(process.env.CLIP) } : {}) });
  const err = await p.evaluate(() => document.getElementById('boot')?.className === 'err' ? document.getElementById('boot').textContent : '');
  if (err) console.log('BOOT ERROR', err);
  console.log(logs.filter(l => !l.includes('GPU stall')).slice(0, 30).join('\n'));
  await b.close();
})();
