import { Engine } from './core/Engine.js';
import { Persistence } from './core/Persistence.js';
import { Shell } from './ui/Shell.js';
import { WORLDS, DEFAULT_WORLD, WORLD_LIST } from './worlds/index.js';
import { Loader } from './ui/Loader.js';
import { WorldSwitcher } from './ui/WorldSwitcher.js';

const params = new URLSearchParams(location.search);
const settings = Persistence.loadSettings();
if (params.get('quality')) settings.quality = params.get('quality');
if (params.get('light')) settings.lighting = params.get('light');
if (params.has('nointro')) settings.seenIntro = true;

const LOADING_KEY = 'pw-loading';
const loader = new Loader();
document.getElementById('boot')?.classList.add('done');

function failCard(title, err, engine, shell) {
  const detail = (err && (err.stack || err.message)) || String(err || '');
  loader.fail(title, (detail ? detail.slice(0, 900) + '\n\n' : '') + navigator.userAgent, [
    { label: 'Try again', onClick: () => location.reload() },
    { label: 'Try again, lighter graphics', onClick: () => { settings.quality = engine?.qualityName === 'high' ? 'medium' : 'low'; Persistence.saveSettings(settings); location.reload(); } },
    { label: 'Go to the aquarium', onClick: () => { settings.world = DEFAULT_WORLD; Persistence.saveSettings(settings); location.href = location.pathname + '?world=' + DEFAULT_WORLD; } },
  ]);
}

(async () => {
  let engine, shell;
  try {
    const canvas = document.getElementById('world');
    engine = new Engine(canvas, settings);
    engine.renderer.debug.onShaderError = (gl, program, vs, fs) => {
      const log = (gl.getProgramInfoLog(program) || '') + '\n' + (gl.getShaderInfoLog(vs) || '') + '\n' + (gl.getShaderInfoLog(fs) || '');
      failCard('A shader failed to build', new Error(log.trim().slice(0, 1500)), engine, shell);
    };
    // ?world= wins, then the last world you visited, then the aquarium
    let worldId = params.get('world') && WORLDS[params.get('world')] ? params.get('world') : WORLDS[settings.world] ? settings.world : DEFAULT_WORLD;
    // if this world never finished loading last time (e.g. the phone killed the page), open the aquarium instead
    const stuck = localStorage.getItem(LOADING_KEY);
    let skipped = null;
    if (stuck && stuck === worldId && !params.get('world') && worldId !== DEFAULT_WORLD) { skipped = worldId; worldId = DEFAULT_WORLD; localStorage.removeItem(LOADING_KEY); }

    shell = new Shell(document.getElementById('ui'), engine, settings);
    engine.ui = shell;
    engine.onFirstFrame = () => document.getElementById('boot')?.classList.add('done');
    engine.onContextLost = () => {
      // step graphics down one notch and come straight back (once per session per notch)
      const order = ['high', 'medium', 'low'];
      const cur = engine.qualityName, next = order[order.indexOf(cur) + 1];
      const key = 'pw-ctxlost-' + cur;
      if (next && !sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        settings.quality = next; Persistence.saveSettings(settings);
        loader.show('Lightening the graphics');
        loader.set(0.3, 'Your phone ran short of graphics memory, so I switched to ' + next + ' quality.');
        setTimeout(() => location.reload(), 1600);
        return;
      }
      failCard('Your phone ran out of graphics memory', new Error('The graphics context was lost. A lighter graphics setting usually fixes this.'), engine, shell);
    };
    window.__pw = { engine, shell, loader };

    /** build a world behind the loading card; resolves once it is on screen */
    const openWorld = async (id) => {
      const meta = WORLD_LIST.find((w) => w.id === id) || { name: 'Pocket Worlds' };
      loader.show(meta.name);
      localStorage.setItem(LOADING_KEY, id);
      const slow = setTimeout(() => loader.set(loader.p, 'Still working. The first visit to a world can take a little while on a phone.'), 15000);
      let world;
      try {
        world = WORLDS[id]();
        await engine.loadWorld(world, (p, msg, creep) => (creep ? loader.creep(0.92, msg, 25) : loader.set(p, msg)));
      } finally { clearTimeout(slow); loader.stopCreep(); }
      shell.attachWorld(world);
      window.__pw.world = world;
      loader.hide();
      setTimeout(() => { if (localStorage.getItem(LOADING_KEY) === id) localStorage.removeItem(LOADING_KEY); }, 5000);
      return world;
    };

    engine.start();
    const switcher = new WorldSwitcher(shell, engine, settings, openWorld, (w) => {
      const url = new URL(location.href); url.searchParams.delete('world'); history.replaceState(null, '', url);
      if (w.config?.arrival) setTimeout(() => shell.hint(w.config.arrival, 4200), 700);
    }, (e) => failCard("That world didn't load", e, engine, shell));
    switcher.current = worldId;
    shell.onWorlds = () => switcher.open();
    window.__pw.switcher = switcher;

    await openWorld(worldId);
    if (skipped) {
      const name = WORLD_LIST.find((w) => w.id === skipped)?.name || skipped;
      setTimeout(() => shell.toast?.(`${name} didn't finish loading last time, so here's the aquarium. Try it again from the globe button.`, 6000), 1200);
    }
  } catch (e) {
    failCard("That world didn't load", e, engine, shell);
  }
})();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
