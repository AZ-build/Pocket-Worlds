import { Engine } from './core/Engine.js';
import { Persistence } from './core/Persistence.js';
import { Shell } from './ui/Shell.js';
import { WORLDS, DEFAULT_WORLD } from './worlds/index.js';

const params = new URLSearchParams(location.search);
const settings = Persistence.loadSettings();
if (params.get('quality')) settings.quality = params.get('quality');
if (params.get('light')) settings.lighting = params.get('light');
if (params.has('nointro')) settings.seenIntro = true;

const showError = (msg) => (window.__pwShowError ? window.__pwShowError(msg) : console.error(msg));

try {
  const canvas = document.getElementById('world');
  const engine = new Engine(canvas, settings);
  engine.renderer.debug.onShaderError = (gl, program, vs, fs) => {
    const log = (gl.getProgramInfoLog(program) || '') + '\n' + (gl.getShaderInfoLog(vs) || '') + '\n' + (gl.getShaderInfoLog(fs) || '');
    showError('Shader error:\n' + log.trim().slice(0, 1500));
  };
  const worldId = params.get('world') && WORLDS[params.get('world')] ? params.get('world') : DEFAULT_WORLD;
  const world = WORLDS[worldId]();

  const shell = new Shell(document.getElementById('ui'), engine, settings);
  engine.ui = shell;
  engine.setWorld(world);
  shell.attachWorld(world);
  engine.onFirstFrame = () => document.getElementById('boot')?.classList.add('done');
  engine.start();

  // test hooks (used by automated screenshots; harmless in production)
  window.__pw = { engine, world, shell };
} catch (e) {
  showError((e && (e.stack || e.message)) || String(e));
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
