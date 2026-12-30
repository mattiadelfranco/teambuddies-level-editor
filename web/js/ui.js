// The page around the map: the sections at the left, the bar at the top, the message at the bottom. What each section
// holds is in a module of its own; the settings of one thing are in its card on the map (card.js), never here too.
import { store } from './store.js';
import * as It from './items.js';
import * as CAT from './catalog.js';
import * as P from './placing.js';
import * as CARD from './card.js';
import * as STAGE from './stage.js';
import * as GROUND from './ground.js';
import * as MISSION from './mission.js';
import * as INFO from './mapinfo.js';
import * as TEAMS from './teamlist.js';
import * as FX from './effects.js';
import * as PATHS from './paths.js';
import * as PANEL from './mappanel.js';
import * as LOOK from './look.js';
import * as GRID from './grid.js';
import * as SYMMETRY from './symmetry.js';
import * as SYMBAR from './symmetrybar.js';
import * as GUIDE from './guide.js';
import * as AI from './ai.js';
import * as RANDOM from './random.js';
import * as V3 from './view3d.js';
import { setSpots } from './spots.js';
import { dropPics, fillPics } from './hiddenpicker.js';
import { initRecipes } from './recipes.js';
import { crateIcon, GAME_DEFAULT, isOn, sentence } from './zonecard.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

// ---- sections: each shows on the map only the things it is about ----
const SECTIONS = {
  ai: [[0, 3], 'teams and crate zones'], random: [[0, 3], 'teams and crate zones'], teams: [[0], 'teams'], crates: [[0, 3, 2, 12, It.SECTION.bc], 'teams and crates'], things: [[0, 6], 'teams and units'],
  paths: [[0, 6, 10, 16], 'teams, units, routes and tunnels'],
  ground: [[0, It.SECTION.ea], 'teams and areas'], rules: [[0, 3, It.SECTION.bc], 'teams, crate zones, black crates and switches'], info: [[0], 'teams'], advanced: [null, 'what you tick'],
};
const EVERYTHING = [0, 1, 2, 3, 6, 10, 12, 14, 15, 16, It.SECTION.bc, It.SECTION.ea];
let now = '', everything = false;

function sections() {
  const list = everything ? EVERYTHING : now === 'advanced' ? [...PANEL.shownHere] : SECTIONS[now][0];
  store.view.sections = new Set(list);
  $('showing').querySelector('span').textContent = everything ? 'Showing everything' : 'Showing ' + SECTIONS[now][1];
  $('show-all').textContent = everything ? 'Only this section' : 'Show everything';
  $('show-all').setAttribute('aria-pressed', everything);
  if (It.selection().some(s => !(It.SECTION[s.k] === undefined || store.view.sections.has(It.SECTION[s.k])))) It.clearSelection();      // nothing selected out of sight
}
export function go(name) {
  if (name !== now) {
    P.stop();
    if (name !== 'ground') fold(false);      // its settings are in the panel; the ground's tools are on the map
  }
  now = name;
  document.querySelectorAll('#rail .nav').forEach(b => {
    b.classList.toggle('on', b.dataset.go === name);
    if (b.dataset.go === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('#panel .sec').forEach(s => s.classList.toggle('on', s.id === 'sec-' + name));
  $('panel').scrollTop = 0;
  setSpots(null);
  GROUND.show(name === 'ground');
  AI.show(name === 'ai');
  RANDOM.show(name === 'random');
  if (name === 'rules' && store.ed) MISSION.render();      // the areas may have changed the script
  store.apply(sections, 'layers');
  try { localStorage.tbSection = name; } catch (e) {}
  const at = new URL(location), asked = at.searchParams.get('go');
  if (asked && asked !== name) { at.searchParams.delete('go'); history.replaceState(null, '', at); }      // the page loads again where the player is
}
export function groundTool(t) { if (now !== 'ground') go('ground'); GROUND.take(t); }

// the panel put away, for more room on the map
let folded = false;
function fold(on) {
  folded = on;
  const say = on ? 'Show the panel' : 'Hide the panel';
  document.body.classList.toggle('folded', on);
  $('panel-fold').title = say;
  $('panel-fold').setAttribute('aria-label', say);
  $('panel-fold').setAttribute('aria-expanded', !on);
}

// ---- Crates: the zones and the other things to pick up ----
let crates = '';
function renderCrates() {
  const all = It.items(), on = o => (It.isSelected(o) ? ' on' : '');
  const item = (o, pic, name, text) => `<button type="button" class="item${on(o)}" data-item="${o.k}${o.i}">${pic}<b>${esc(name)}</b><small>${text}</small></button>`;
  const zone = o => {
    const row = store.ed.zcfg[o.i] || GAME_DEFAULT, s = sentence(row).replace(/<[^>]*>/g, '');
    return item(o, `<span class="pics">${[0, 1].filter(k => isOn(row, k)).map(k => crateIcon(k, 18)).join('') || '–'}</span>`, o.place, esc(s));
  };
  const zones = all.filter(o => o.k === 'cz').map(zone).join('')
    + '<button type="button" class="add" data-add="zone">+ Add a crate zone</button>';
  const list = (k, title, note, word) => `<div class="box"><h3>${title}</h3><p class="hint">${note}</p>${
    all.filter(o => o.k === k).map(o => item(o, dropPics(o), o.lbl.split(': ')[1] || o.lbl, '')).join('')}
    <button type="button" class="add" data-add="${k}">+ Add ${word}</button></div>`;
  const own = It.ruleThings().crates;
  const black = `<div class="box"><h3>Black crates</h3><p class="hint">${own.length ? 'A rule drops them, often when a team steps on a switch. Break one to get what is in it.'
    : 'A rule can drop one when something happens. This battle has none.'}</p>${all.filter(o => o.k === 'bc').map(o => {
    const c = own[o.i], n = all.filter(s => s.k === 'sw' && c.switches.includes(s.i));
    return `<button type="button" class="item${on(o)}" data-item="bc${o.i}" data-also="${n.map(s => 'sw' + s.i).join(' ')}">${dropPics(o)}<b>${esc(o.lbl.split(': ')[1])}</b><small>${
      n.length ? 'When a team steps on ' + esc(n.map(s => s.lbl.toLowerCase()).join(' or ')) : 'See its rule'}</small></button>`;
  }).join('')}<button type="button" class="link" data-go="rules">${own.length ? 'Change them in Rules' : 'Make one in Rules'}</button></div>`;
  const extras = black + list('pu', 'Power-ups', 'They fall on one spot, once or every so often.', 'a power-up')
    + list('hw', 'Items at the start', 'Weapons, vehicles and power-ups that lie on the map when the battle starts. Only in Bomb Ball and in story missions.', 'an item');
  if (zones + extras === crates) return;
  crates = zones + extras;
  $('cr-zones').innerHTML = zones;
  $('cr-extras').innerHTML = extras;
  fillPics($('cr-extras'));
}

// ---- the message at the bottom: what was done goes by itself, what went wrong stays until it is closed ----
let gone = 0, about = null;      // about: the step Undo would take back
function toast() {
  const t = $('toast'), text = store.log;
  clearTimeout(gone);
  t.hidden = !text;
  if (!text) return;
  const bad = text.includes('⚠');
  t.classList.toggle('bad', bad);
  t.querySelector('span').textContent = text;
  $('toast-undo').hidden = !store.undoable;
  about = store.undoable ? store._undo[store._undo.length - 1] : null;
  if (!bad) gone = setTimeout(() => { t.hidden = true; }, 3500 + text.length * 45);
}

function rowsOnMap(box) {      // the rows that stand for a thing of the map: shown on it under the pointer, selected with a click
  const all = e => { const b = e.target.closest('[data-item]'), of = b ? [b.dataset.item, ...(b.dataset.also || '').split(' ')] : []; return b ? It.items().filter(o => of.includes(o.k + o.i)) : []; };
  const of = e => { const b = e.target.closest('[data-item]'); return b && all(e).find(o => o.k + o.i === b.dataset.item); };
  box.addEventListener('mouseover', e => { const l = all(e); setSpots(l.length ? l.map(o => (o.k === 'cz' ? { x: o.x - 32, z: o.z - 32, w: 64, h: 64 } : o.k === 'ea' ? { x: o.x - o.w / 2, z: o.z - o.h / 2, w: o.w, h: o.h } : { x: o.x, z: o.z })) : null); });
  box.addEventListener('mouseleave', () => setSpots(null));
  box.addEventListener('click', e => { const o = of(e); if (o) { STAGE.select(o); CARD.reopen(); STAGE.look(o.x, o.z); } });
}

export function initUI() {
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-go]');
    if (b && b.dataset.go === now && b.closest('#rail')) fold(!folded);
    else if (b) go(b.dataset.go);
    const s = e.target.closest('.step [data-by]');      // − and + beside a number
    if (s) {
      const i = s.parentElement.querySelector('input'), v = (+i.value || 0) + s.dataset.by * i.step;
      i.value = Math.max(+i.min, Math.round(v * 100) / 100);
      i.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });

  // top bar
  $('level').onchange = e => { store.load(e.target.value).catch(x => store.say('⚠ That map could not be opened: ' + x.message)); };
  $('undo').onclick = () => store.undo();
  $('redo').onclick = () => store.redo();
  $('save').onclick = () => INFO.save();
  $('export').onclick = () => INFO.exportMap();
  $('build').onclick = async () => {
    store.say('Building the ISO…');
    try {
      const j = await (await fetch('/api/build', { method: 'POST', body: '{}' })).json();
      if (!j.ok) console.error((j.log || []).join('\n'));
      store.say(j.ok ? 'The ISO is ready: teambudd/rebuild.cue' : '⚠ The ISO was not built. ' + ((j.log || []).slice(-1)[0] || ''));
    } catch (e) { store.say('⚠ The ISO was not built: ' + e.message); }
  };
  $('v2d').onclick = () => STAGE.setMode('2d');
  $('v3d').onclick = () => STAGE.setMode('3d');
  $('show-all').onclick = () => { everything = !everything; store.apply(sections, 'layers'); };

  $('panel-fold').onclick = () => fold(!folded);
  fold(false);

  // moving around the map with the mouse alone
  for (const [id, fn] of [['nv-left', () => STAGE.turn(-1)], ['nv-right', () => STAGE.turn(1)], ['nv-out', () => STAGE.zoom(-1)], ['nv-in', () => STAGE.zoom(1)], ['nv-home', STAGE.whole]]) $(id).onclick = fn;
  const disc = $('orbit');
  let held = null;
  disc.onpointerdown = e => { held = [e.clientX, e.clientY]; disc.setPointerCapture(e.pointerId); disc.classList.add('held'); };
  disc.onpointermove = e => {
    if (!held) return;
    V3.orbit((e.clientX - held[0]) * 1.4, (e.clientY - held[1]) * 1.2);
    held = [e.clientX, e.clientY];
  };
  disc.onpointerup = disc.onpointercancel = () => { held = null; disc.classList.remove('held'); };
  disc.onkeydown = e => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (by) { e.preventDefault(); e.stopPropagation(); V3.orbit(by[0] * 18, by[1] * 14); }
  };

  // view (Advanced)
  $('ly-mx').onchange = e => store.apply(s => { s.view.mirrorX = e.target.checked; }, 'view');
  $('ly-my').onchange = e => store.apply(s => { s.view.mirrorY = e.target.checked; }, 'view');
  $('ly-rot').onchange = e => store.apply(s => { s.view.rot = +e.target.value; }, 'view');
  $('ly-coords').onchange = e => { store.view.coords = e.target.checked; $('st-pos').hidden = true; };
  for (const k of ['ground', 'obj']) $('ly-' + k).onchange = e => store.apply(s => { s.view.layers[k] = e.target.checked; }, 'layers');

  $('toast-x').onclick = () => { $('toast').hidden = true; };
  $('toast-undo').onclick = () => store.undo();

  $('sec-crates').addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (b) { if (b.dataset.add === 'zone') CAT.armZone(); else CAT.armPoint(b.dataset.add); }
  });
  rowsOnMap($('cr-zones')); rowsOnMap($('cr-extras')); rowsOnMap($('pt-list')); rowsOnMap($('fx-list'));

  CAT.wire(); GROUND.wire(); FX.wire(); TEAMS.wire(); PANEL.wire(); PATHS.wire(); MISSION.wire(); INFO.wire(); LOOK.wire(); GRID.wire(); SYMMETRY.wire(); SYMBAR.wire(); AI.wire(); RANDOM.wire(); GUIDE.wire(go);
  for (const b of document.querySelectorAll('[data-to]')) b.onclick = () => go(b.dataset.to);
  initRecipes();
  CARD.onOpenPaths(() => go('paths'));
  STAGE.onSwitch(() => go('crates'));
  CARD.onOpenPads(() => { go('crates'); $('tab-recipes').scrollIntoView({ block: 'start' }); });
  CARD.onOpenRule(n => {
    go('rules');
    const at = $('lv-msrec').querySelector(`[data-rule="${n}"]`);
    if (at) { at.parentElement.scrollIntoView({ block: 'center' }); at.parentElement.classList.add('flash'); }
  });

  store.onChange(what => {
    if (what === 'log') { toast(); return; }
    if (what === 'again') { CARD.reopen(); return; }
    if (what === 'spots' || !store.ed) return;
    if (what === 'mission' || what === 'undo' || what === 'moved') MISSION.render();
    if (what === 'view' || what === 'level') {
      $('ly-mx').checked = store.view.mirrorX;
      $('ly-my').checked = store.view.mirrorY;
      $('ly-rot').value = String(store.view.rot);
    }
    if (what === 'undo' || what === 'saved' || about && about !== store._undo[store._undo.length - 1]) { $('toast').hidden = true; about = null; }
    renderCrates();
    CAT.render();
    PANEL.render();
    PATHS.render();
    TEAMS.render();
    if (!document.body.classList.contains('dragging')) CARD.render();
    const dirty = store.dirty || INFO.touched();
    $('dirty').textContent = dirty ? 'Not saved yet' : 'Saved';
    $('dirty').classList.toggle('yes', dirty);
    AI.dirty(dirty);
    const mine = q => q.some(s => s.entry === store.entry);
    $('undo').disabled = !mine(store._undo);
    $('redo').disabled = !mine(store._redo);
  });
  let first = 'teams';
  try { if (SECTIONS[localStorage.tbSection]) first = localStorage.tbSection; } catch (e) {}
  return () => {
    const makes = ['ai', 'random'], can = AI.start(), asked = new URLSearchParams(location.search).get('go');      // the launcher's Random map and Create with AI
    RANDOM.start();
    go(can && makes.includes(asked) ? asked : makes.includes(first) && !can ? 'teams' : first);
  };
}
