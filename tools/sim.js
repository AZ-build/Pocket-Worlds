// fast-forward the world logic (no rendering) and log what the creatures do
const { chromium } = require('playwright');
(async () => {
  const [q, minutes = '10'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 393, height: 852 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR: ' + e.message + '\n' + e.stack));
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:8080/?nointro&quality=low&' + q);
  await p.waitForTimeout(2000);
  const out = await p.evaluate(async ([mins, js]) => {
    const { engine, world } = window.__pw;
    engine.running = false;
    if (js) eval(js);
    const log = []; let last = '';
    const steps = Math.round(mins * 60 / 0.05);
    try {
      for (let i = 0; i < steps; i++) {
        engine.time += 0.05; world.update(0.05, engine.time);
        if (i % 20 === 0) {
          const s = world.creatures.map((c) => `${c.name}:${c.activity}/${c.plan?.[0]?.type || '-'}`).join(' ');
          if (s !== last) { log.push(`${engine.time.toFixed(0)}s ${s}`); last = s; }
        }
        if (window.__simHook) window.__simHook(i, engine.time);
      }
    } catch (e) { log.push('ERROR ' + e.message + '\n' + e.stack); }
    return log.join('\n');
  }, [+minutes, process.env.JS || '']);
  console.log(out.split('\n').slice(0, +(process.env.LINES || 120)).join('\n'));
  console.log(errs.slice(0, 5).join('\n'));
  await b.close();
})();
