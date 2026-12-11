// node dump-rig.js <module path> <SPEC export> <out.json> [pose]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const [mod, specName, out, poseName = 'stand'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  await p.goto('http://localhost:8080/?nointro&world=test');
  await p.waitForTimeout(1500);
  const json = await p.evaluate(async ([mod, specName, poseName]) => {
    const M = await import(mod);
    const { Rig, pose } = await import('/src/worlds/common/Rig.js');
    const { dumpRig } = await import('/src/worlds/common/SkinnedBody.js');
    const spec = M[specName];
    const rig = new Rig(spec);
    const P = spec.poses[poseName];
    rig.cur = pose({ ...P }); rig.target = pose({ ...P }); rig.breath = 0;
    rig.update(0, 0, null);
    return JSON.stringify(dumpRig(rig));
  }, [mod, specName, poseName]);
  fs.writeFileSync(out, json);
  console.log('wrote', out, (json.length / 1e6).toFixed(2) + 'MB');
  await b.close();
})();
