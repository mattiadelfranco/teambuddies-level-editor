import { store } from './store.js';
import { api, cfg } from './api.js';
import { init2d, draw, loadGround, reloadGround, slide } from './view2d.js';
import * as V3 from './view3d.js';
import * as STAGE from './stage.js';
import * as P from './placing.js';
import * as TL from './tiles.js';
import * as CAT from './catalog.js';
import * as IM from './atlasimport.js';
import * as PAD from './padoverlay.js';
import * as INFO from './mapinfo.js';
import { initUI, go, groundTool } from './ui.js';
import { setTool, turn } from './ground.js';
import { clearSelection } from './items.js';
import { duplicate, remove } from './card.js';
import { brush, strokeActive } from './terrain.js';
import { mapName } from './statics.js';
import * as HDG from './hdground.js';
import * as LOOK from './look.js';
import { toggle as toggleGrid } from './grid.js';
import * as WORKSHOP from './workshop.js';

const $ = id => document.getElementById(id);

// repainting the 3D ground texture is ~10ms: throttle during paint drags
let composeTimer = 0;
function scheduleCompose() {
  if (composeTimer) return;
  composeTimer = setTimeout(() => { composeTimer = 0; V3.composeGround(); }, 150);
}

function escape() {
  if (P.stop()) return;
  if (IM.pickActive()) IM.cancelPick();
  else if (store.sel) store.apply(() => clearSelection(), 'select');
  else setTool('select');
}
const tell = err => { if (err) store.say('⚠ ' + err); };

function keys() {
  window.addEventListener('keyup', e => { if (e.key === ' ') store.space = false; });
  window.addEventListener('blur', () => { store.space = false; });
  window.addEventListener('keydown', e => {
    if (WORKSHOP.on()) return;       // its own keys
    const el = document.activeElement, k = e.key.toLowerCase(), cmd = e.metaKey || e.ctrlKey, is3d = STAGE.is3d();
    const writing = /SELECT|TEXTAREA/.test(el.tagName) || el.tagName === 'INPUT' && !/checkbox|range|file/.test(el.type);
    if (cmd && k === 's') { e.preventDefault(); if (writing) el.blur(); INFO.save(); return; }
    if (e.key === 'Escape') { if (writing && !P.armed) el.blur(); else escape(); return; }
    if (writing) return;             // fields keep their own keys and undo
    if (cmd) {
      if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) store.redo(); else store.undo(); } else if (k === 'd' && store.sel) { e.preventDefault(); duplicate(); }
      return;
    }
    if (k === ' ') { if (el === document.body) { e.preventDefault(); store.space = true; } } else if (k === 'delete' || k === 'backspace') {
      if (store.sel && store.tool === 'select') { e.preventDefault(); remove(); }
    } else if (/^arrow/.test(k)) {
      if (el !== document.body) return;
      e.preventDefault();
      const s = e.shiftKey ? 3 : 1, right = s * ((k === 'arrowright') - (k === 'arrowleft')), up = s * ((k === 'arrowup') - (k === 'arrowdown'));
      if (is3d) V3.slideCam(right, up); else slide(right, up);
    } else if (k === 'q' || k === 'e') STAGE.turn(k === 'q' ? -1 : 1);
    else if (k === '+' || k === '=' || k === '-') STAGE.zoom(k === '-' ? -1 : 1);
    else if ((k === 't' || k === 'b' || k === 'c') && store.mouse && store.tool === 'select') {      // where the pointer is
      P.stop();
      if (k === 'c') { go('crates'); tell(CAT.addZone(...store.mouse)); } else { go('teams'); tell(CAT.addTeam(...store.mouse)); }
    } else if (k === 'r') turn();
    else if (k === 'g') toggleGrid();
    else if (k === 'v') setTool('select');
    else if (k === 'h') groundTool('shape');
    else if (k === 'p') groundTool('paint');
    else if ((k === '[' || k === ']') && store.tool === 'height' && !strokeActive()) {
      brush.radius = Math.max(1, Math.min(8, brush.radius + (k === ']' ? 0.5 : -0.5)));
      $('br-radius').value = brush.radius;
      $('br-radiusv').textContent = String(brush.radius);
      draw();
    }
  });
}

async function boot() {
  await store.init();
  const start = initUI();
  init2d($('cv2d'));
  V3.init3d($('cv3d'));
  CAT.setImportHook((from, name) => V3.importModel(from, name));
  keys();

  const sel = $('level');
  sel.innerHTML = store.cat.levels.map(l => `<option value="${l.entry}">${mapName(l.entry - 512)}</option>`).join('');

  let atlasPads = 2;                  // the size of the pads the atlas was read with
  store.onChange(what => {
    if (what === 'log') return;
    if (what === 'level') {
      loadGround(() => { PAD.update(true); V3.composeGround(); });
      V3.reload();
      atlasPads = store.lvl.padSize;
      TL.loadAtlas(store.entry).then(() => store.emit('atlas')).catch(() => {});
      if (sel.value !== store.entry) sel.value = store.entry;
    }
    if (what === 'saved') {           // baseline reloaded from disk
      const size = store.lvl.padSize;
      if (size === 3 || size !== atlasPads) TL.loadAtlas(store.entry, true).then(() => store.emit('atlas')).catch(() => {});   // the save may have put the pads' cells in it
      atlasPads = size;
      reloadGround(() => { PAD.update(true); V3.composeGround(); });
      V3.refreshTerrainMesh();
    }
    HDG.update();
    if (what === 'layers' || what === 'look') V3.composeGround();
    if (what === 'hm' || what === 'hm-restored') V3.refreshTerrainMesh();
    if (what === 'tiles' || what === 'pth') scheduleCompose();
    if (what === 'tiles-restored') { TL.repaintAll(); scheduleCompose(); }
    // live pad visuals: repaint the ground canvas cells under moved s0 pads
    // (force after events that redrew the canvas or swapped the baseline)
    if (PAD.update(['tiles', 'tiles-restored', 'atlas', 'saved', 'level'].includes(what))) scheduleCompose();
    draw();
  });

  // outside the launcher nothing asks before the page is closed with changes in it
  window.addEventListener('beforeunload', e => { if (store.dirty || INFO.touched() || WORKSHOP.unsaved()) e.preventDefault(); });

  let view = '3d';
  try { view = localStorage.tbView === '2d' ? '2d' : '3d'; } catch (e) {}
  try { Object.assign(cfg, await api.config()); } catch (e) {}
  if (cfg.port) $('build').hidden = true;     // the PC port's launcher: no ISO to build, the package goes to the game
  if (cfg.weapons) {      // the Weapon workshop alone: no map is open
    document.body.classList.add('ws-only');
    document.title = 'Weapon workshop · Team Buddies';
    WORKSHOP.init();
    return;
  }
  if (cfg.map && cfg.map.entry) {   // one custom map, chosen in the launcher: no other level to pick or change
    const from = String(512 + (cfg.map.madeFrom >= 0 ? cfg.map.madeFrom : cfg.map.base)).padStart(4, '0');
    const base = store.cat.levels.find(l => l.entry === from);
    sel.hidden = $('export').hidden = true;
    $('mapname').textContent = cfg.map.name || 'Custom map';
    if (base) $('mapname').title = 'Made from ' + mapName(base.entry - 512);
    document.title = (cfg.map.name || 'Custom map') + ' · Team Buddies map editor';
    $('save').textContent = 'Save map';
    await store.load(cfg.map.entry);
  } else {
    // ?level=NNNN opens that level
    const want = new URLSearchParams(location.search).get('level');
    await store.load((store.cat.levels.find(l => l.entry === want) || store.cat.levels[0]).entry);
  }
  STAGE.setMode(view);
  start();
  WORKSHOP.init();
  LOOK.ask();
}

boot().catch(e => {
  const p = document.createElement('p');
  p.className = 'failed';
  p.textContent = `The editor could not start: ${e.message}. Close it and open it again${cfg.port ? ' from the launcher' : ' (python3 tools/editor_server.py)'}.`;
  document.body.replaceChildren(p);
  console.error(e);
});
