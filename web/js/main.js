import { store } from './store.js';
import { api, cfg } from './api.js';
import { init2d, draw, loadGround, reloadGround, stopPlacing } from './view2d.js';
import * as V3 from './view3d.js';
import { initUI, setViewButtons, setTool } from './ui.js';
import { deleteSelection, duplicateSelection, clearSelection } from './items.js';
import { brush, strokeActive } from './terrain.js';
import * as TL from './tiles.js';
import * as CAT from './catalog.js';
import * as IM from './atlasimport.js';
import * as PAD from './padoverlay.js';
import { addKit, addCrates } from './ctxmenu.js';

// repainting the 3D ground texture is ~10ms: throttle during paint drags
let composeTimer = 0;
function scheduleCompose() {
  if (composeTimer) return;
  composeTimer = setTimeout(() => { composeTimer = 0; V3.composeGround(); }, 150);
}

const $ = id => document.getElementById(id);

function setMode(mode) {
  store.view.mode = mode;
  $('cv2d').style.display = mode === '2d' ? '' : 'none';
  $('cv3d').style.display = mode === '3d' ? 'block' : 'none';
  $('minimap').style.display = mode === '3d' ? 'block' : 'none';
  $('nav3d').style.display = mode === '3d' ? 'block' : 'none';
  V3.show3d(mode === '3d');
  setViewButtons(mode);
  if (mode === '2d') draw();
}

async function boot() {
  await store.init();
  initUI(setMode);
  init2d($('cv2d'), $('st-pos'), $('tip'));
  V3.init3d($('cv3d'), $('st-pos'));
  CAT.setImportHook((from, name) => V3.importModel(from, name));

  // camera buttons (Layers tab, 3D mode)
  $('ly-rotl').onclick = () => V3.rotateCam(Math.PI / 2);
  $('ly-rotr').onclick = () => V3.rotateCam(-Math.PI / 2);
  $('ly-gamecam').onclick = () => V3.gameCam();

  const sel = $('level');
  sel.innerHTML = store.cat.levels
    .map(l => `<option value="${l.entry}">${l.entry} — ${l.name}</option>`).join('');

  store.onChange(what => {
    if (what === 'level') {
      loadGround(() => { PAD.update(true); V3.composeGround(); });
      V3.reload();
      TL.loadAtlas(store.entry).then(() => store.emit('atlas')).catch(() => {});
      if (sel.value !== store.entry) sel.value = store.entry;
    }
    if (what === 'saved') {           // baseline reloaded from disk
      reloadGround(() => { PAD.update(true); V3.composeGround(); });
      V3.refreshTerrainMesh();
    }
    if (what === 'layers') V3.composeGround();
    if (what === 'pth') scheduleCompose();
    if (what === 'hm' || what === 'hm-restored') V3.refreshTerrainMesh();
    if (what === 'tiles') scheduleCompose();
    if (what === 'tiles-restored') { TL.repaintAll(); scheduleCompose(); }
    // live pad visuals: repaint the ground canvas cells under moved s0 pads
    // (force after events that redrew the canvas or swapped the baseline)
    if (PAD.update(['tiles', 'tiles-restored', 'atlas', 'saved', 'level'].includes(what)))
      scheduleCompose();
    if (store.view.mode === '2d') draw();
  });

  window.addEventListener('keydown', e => {
    const inInput = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
      if (inInput) return;             // let text inputs keep their own undo
      e.preventDefault();
      if (e.shiftKey) store.redo(); else store.undo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && (e.key === 'y' || e.key === 'Y')) {
      if (inInput) return;
      e.preventDefault();
      store.redo();
      return;
    }
    if (e.key === 'Escape' && inInput) { document.activeElement.blur(); return; }
    if (inInput) return;
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (store.sel && store.tool === 'select') {
        let err;
        store.apply(() => { err = deleteSelection(); });
        if (err) store.say(err);
        e.preventDefault();
      }
    } else if ((e.metaKey || e.ctrlKey) && (e.key === 'd' || e.key === 'D')) {
      if (store.sel && store.tool === 'select') { e.preventDefault(); store.apply(() => duplicateSelection()); }
    } else if (e.key === 'Escape') {
      if (stopPlacing()) store.say('');
      else if (IM.pickActive()) IM.cancelPick();
      else if (CAT.pending) CAT.cancel();
      else if (store.sel) store.apply(() => clearSelection(), 'select');
      else if (store.tool !== 'select') setTool('select');
    } else if (store.view.mode === '3d' && /^Arrow/.test(e.key)) {   // 3D: slide over the map
      e.preventDefault();
      const s = e.shiftKey ? 3 : 1;
      V3.slideCam(s * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')), s * ((e.key === 'ArrowUp') - (e.key === 'ArrowDown')));
    } else if (store.view.mode === '3d' && (e.key === 'q' || e.key === 'Q' || e.key === 'e' || e.key === 'E')) {
      V3.rotateCam((e.key === 'q' || e.key === 'Q') ? 0.2 : -0.2);
    } else if (store.view.mode === '3d' && (e.key === '+' || e.key === '=' || e.key === '-')) {
      V3.zoomCam(e.key === '-' ? 1.15 : 1 / 1.15);
    } else if ((e.key === 'b' || e.key === 'B' || e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && store.mouse) {
      if (store.tool !== 'select') setTool('select');   // B: a team kit, C: a crate zone, where the pointer is
      if (e.key === 'b' || e.key === 'B') addKit(store.mouse[0], store.mouse[1]); else addCrates(store.mouse[0], store.mouse[1]);
    } else if (e.key === 'v' || e.key === 'V') setTool('select');
    else if (e.key === 'h' || e.key === 'H') setTool('height');
    else if (e.key === 't' || e.key === 'T') setTool('tiles');
    else if (e.key === 'a' || e.key === 'A') setTool('ai');
    else if ((e.key === '[' || e.key === ']') && store.tool === 'height' && !strokeActive()) {
      brush.radius = Math.max(1, Math.min(8, brush.radius + (e.key === ']' ? 0.5 : -0.5)));
      document.getElementById('br-radius').value = brush.radius;
      document.getElementById('br-radiusv').textContent = String(brush.radius);
      if (store.view.mode === '2d') draw();
    }
  });

  setMode('2d');
  try { Object.assign(cfg, await api.config()); } catch (e) {}
  // the PC port's launcher: no ISO to build, the package goes to the game
  if (cfg.port) $('build').style.display = 'none';
  if (cfg.map && cfg.map.entry) {   // one custom map, chosen in the launcher: no other level to pick or change
    const from = String(512 + (cfg.map.madeFrom >= 0 ? cfg.map.madeFrom : cfg.map.base)).padStart(4, '0');
    const base = store.cat.levels.find(l => l.entry === from);
    sel.style.display = 'none';
    const t = document.createElement('span');
    t.id = 'mapname';
    const title = n => n.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
    t.textContent = (cfg.map.name || 'Custom map') + (base ? '  ·  made from ' + title(base.name) : '');
    sel.after(t);
    document.title = (cfg.map.name || 'Custom map') + ' — Team Buddies map editor';
    $('save').textContent = '💾 Save map';
    $('save').title = 'Save the map: it is in the game at once (Maps, BATTLE SELECT)';
    $('export').textContent = '⚙ Map settings';
    $('export').title = 'Name, battles, music, crates and loading picture of this custom map';
    await store.load(cfg.map.entry);
    return;
  }
  // ?level=NNNN opens that level
  const want = new URLSearchParams(location.search).get('level');
  const first = store.cat.levels.find(l => l.entry === want) || store.cat.levels[0];
  if (want && first.entry === want) sel.value = want;
  await store.load(first.entry);
}

boot().catch(e => {
  document.body.innerHTML = '<pre style="padding:20px;color:#ff8f8f">Editor failed to start: '
    + e.message + '\n\nIs the server running?  python3 tools/editor_server.py</pre>';
  console.error(e);
});
