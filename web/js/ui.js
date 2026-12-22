// Panel + top bar wiring. All mutations go through store.apply.
import { api, cfg } from './api.js';
import { store, ZONE_PRESETS } from './store.js';
import * as It from './items.js';
import { modelColor, setSpots, placeNext, dropPlacing, stopPlacing } from './view2d.js';
import { brush } from './terrain.js';
import * as TL from './tiles.js';
import * as CAT from './catalog.js';
import * as IM from './atlasimport.js';
import * as ST from './statics.js';
import * as AI from './aiwalk.js';
import * as PAREA from './playarea.js';
import * as MS from './script.js';
import * as PANEL from './mappanel.js';
import * as SE from './script_edit.js';

const $ = id => document.getElementById(id);
const isAuto = name => /auto/i.test(name || '');

export function setTool(tool) {
  store.apply(s => { s.tool = tool; }, 'tool');
  $('t_select').classList.toggle('on', tool === 'select');
  $('t_height').classList.toggle('on', tool === 'height');
  $('t_tiles').classList.toggle('on', tool === 'tiles');
  $('t_ai').classList.toggle('on', tool === 'ai');
  $('subbar').style.display = tool === 'height' ? 'flex' : 'none';
  $('subbar-tiles').style.display = tool === 'tiles' ? 'flex' : 'none';
  $('subbar-ai').style.display = tool === 'ai' ? 'flex' : 'none';
  if (tool === 'height' && !store.view.layers.hm)
    store.apply(s => { s.view.layers.hm = true; }, 'layers');
  if (tool === 'ai' && !store.view.layers.pth)
    store.apply(s => { s.view.layers.pth = true; }, 'layers');
  if (tool === 'ai' && !store.ed.pth)
    store.say('this level has no PTH file — AI grid editing unavailable.');
  if (tool === 'tiles') {
    const tabBtn = document.querySelector('#tabs button[data-tab="palette"]');
    if (tabBtn && !document.getElementById('tab-palette').classList.contains('on'))
      tabBtn.click();
    drawStamp();
  }
}

// ---- palette ----
function rotStamp() { TL.T.stamp.orient = (TL.T.stamp.orient & 4) | ((TL.T.stamp.orient + 1) & 3); store.emit('stamp'); }
function mirStamp() { TL.T.stamp.orient ^= 4; store.emit('stamp'); }

export function drawPalette() {
  if (!TL.T.atlas) return;
  // keep the CLUT dropdown in sync with this level's atlas
  const n = TL.T.atlas.cluts.length, selEl = $('pl-clut');
  if (selEl.options.length !== n + 1) {
    const cur = selEl.value;
    selEl.innerHTML = '<option value="-1">auto (per cell)</option>'
      + Array.from({ length: n }, (_, i) => `<option value="${i}">${i}</option>`).join('');
    selEl.value = [...selEl.options].some(o => o.value === cur) ? cur : '-1';
  }
  const cx = TL.cellsX(), rows = TL.T.atlas.h >> 6;
  const cvp = $('pl-atlas');
  cvp.width = cx * 32; cvp.height = rows * 32;
  const x = cvp.getContext('2d');
  const clutSel = +($('pl-clut').value || -1);
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 64;
  for (let cell = 0; cell < cx * rows; cell++) {
    const clut = clutSel < 0 ? TL.autoClutFor(cell) : clutSel;
    tmp.getContext('2d').putImageData(TL.renderCell(cell, clut, 0), 0, 0);
    x.imageSmoothingEnabled = false;
    x.drawImage(tmp, (cell % cx) * 32, (cell / cx | 0) * 32, 32, 32);
  }
  // highlight the selected cell
  x.strokeStyle = '#fff'; x.lineWidth = 2;
  x.strokeRect((TL.T.stamp.cell % cx) * 32 + 1, (TL.T.stamp.cell / cx | 0) * 32 + 1, 30, 30);
  IM.drawOverlay(x);          // free/used markers while picking an import target
  drawStamp();
}

export function drawStamp() {
  if (!TL.T.atlas) return;
  const im = TL.renderCell(TL.T.stamp.cell, TL.stampClut(), TL.T.stamp.orient);
  for (const id of ['pl-stamp', 'tl-stamp']) {
    const c = $(id);
    const tmp = document.createElement('canvas');
    tmp.width = tmp.height = 64;
    tmp.getContext('2d').putImageData(im, 0, 0);
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(tmp, 0, 0, c.width, c.height);
  }
  $('pl-info').textContent = `cell ${TL.T.stamp.cell} · clut ${TL.stampClut()}`
    + (TL.T.stamp.autoClut ? ' (auto)' : '') + ` · orient ${TL.T.stamp.orient}`;
}

function initPalette() {
  $('pl-atlas').onclick = e => {
    const r = $('pl-atlas').getBoundingClientRect();
    const cx = TL.cellsX();
    const cell = Math.floor((e.clientY - r.top) / r.height * (TL.T.atlas.h >> 6)) * cx
               + Math.floor((e.clientX - r.left) / r.width * cx);
    if (IM.pickActive()) return IM.pickDst(cell);   // import destination pick
    TL.T.stamp.cell = cell;
    const clutSel = +($('pl-clut').value || -1);
    TL.T.stamp.autoClut = clutSel < 0;
    if (clutSel >= 0) TL.T.stamp.clut = clutSel;
    store.emit('stamp');
  };
  IM.initImport();
  $('pl-clut').onchange = () => {
    const v = +$('pl-clut').value;
    TL.T.stamp.autoClut = v < 0;
    if (v >= 0) TL.T.stamp.clut = v;
    drawPalette();
    store.emit('stamp');
  };
  $('pl-rot').onclick = rotStamp;
  $('pl-mir').onclick = mirStamp;
  $('tl-rot').onclick = rotStamp;
  $('tl-mir').onclick = mirStamp;
  document.querySelectorAll('#subbar-tiles [data-tm]').forEach(b => b.onclick = () => {
    document.querySelectorAll('#subbar-tiles [data-tm]').forEach(o =>
      o.classList.toggle('on', o === b));
    TL.T.mode = b.dataset.tm;
    if (b.dataset.tm !== 'clone') TL.T.cloneSrc = null;
  });
  $('tl-size').oninput = e => { TL.T.size = +e.target.value; $('tl-sizev').textContent = e.target.value; };
  $('tl-rel').onchange = e => { TL.T.rel = e.target.checked; };
}

export function initUI(onViewMode) {
  // tabs
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach(x =>
      x.classList.toggle('on', x.id === 'tab-' + b.dataset.tab));
  });

  // top bar
  $('level').onchange = async e => {
    if (store.dirty && !confirm('Unsaved changes on this level will stay in memory. Switch anyway?')) {
      e.target.value = store.entry; return;
    }
    await store.load(e.target.value);
  };
  wireMission(onViewMode);
  $('undo').onclick = () => store.undo();
  $('redo').onclick = () => store.redo();
  $('save').onclick = () => store.save().catch(e => store.say('SAVE ERROR: ' + e.message));
  $('build').onclick = async () => {
    store.say('building ISO…');
    try {
      const j = await (await fetch('/api/build', { method: 'POST', body: '{}' })).json();
      store.say((j.ok ? '✓ ISO ready (teambudd/rebuild.cue)' : 'BUILD ERROR') + '\n' + (j.log || []).join('\n'));
    } catch (e) { store.say('BUILD ERROR: ' + e.message); }
  };
  $('export').onclick = () => exportDialog();
  $('v2d').onclick = () => onViewMode('2d');
  $('v3d').onclick = () => onViewMode('3d');

  // tools + brush sub-bar
  // play area (playarea.js): drawn in the 2D view
  const paSync = () => {
    const r = PAREA.PA.rect;
    $('pa-size').textContent = PAREA.PA.drawing ? 'drag on the 2D map…' : r ? `${r[2] - r[0]} x ${r[3] - r[1]} tiles` : '';
    $('pa-apply').disabled = !r;
    $('pa-draw').classList.toggle('on', PAREA.PA.drawing);
  };
  $('pa-draw').onclick = () => {
    PAREA.PA.drawing = !PAREA.PA.drawing;
    if (PAREA.PA.drawing) { onViewMode('2d'); setTool('select'); }
    paSync();
    store.emit('view');
  };
  $('pa-border').onchange = e => { PAREA.PA.border = e.target.value; };
  $('pa-centre').onchange = e => { PAREA.PA.centre = e.target.checked; };
  $('pa-apply').onclick = () => {
    try { store.say(PAREA.apply()); } catch (e) { store.say('PLAY AREA: ' + e.message); }
    PAREA.PA.rect = null;
    store.emit('playarea');
  };
  store.onChange(what => { if (what === 'playarea' || what === 'level') { if (what === 'level') PAREA.PA.rect = null; paSync(); } });
  // the top bar's quick placing (catalog.js armQuick): Team kit and Crate zone, one click on the map
  $('q-kit').onclick = () => { setTool('select'); CAT.armQuick('kit'); };
  $('q-zone').onclick = () => { setTool('select'); CAT.armQuick('zone'); };
  $('t_select').onclick = () => setTool('select');
  $('t_height').onclick = () => setTool('height');
  $('t_tiles').onclick = () => setTool('tiles');
  $('t_ai').onclick = () => setTool('ai');
  document.querySelectorAll('#subbar-ai [data-am]').forEach(b => b.onclick = () => {
    document.querySelectorAll('#subbar-ai [data-am]').forEach(o =>
      o.classList.toggle('on', o === b));
    AI.A.mode = b.dataset.am;
  });
  $('ai-size').oninput = e => { AI.A.size = +e.target.value; $('ai-sizev').textContent = e.target.value; };
  $('ai-auto').onclick = () => {
    store.beginGesture();
    const n = AI.autoFromSlopes();
    store.endGesture();
    store.say(n ? `⚡ blocked ${n} half-tile cells under steep slopes (add-only: `
      + 'vanilla water/cliff blocks untouched). Check the red layer, free gates with ✓ Free.'
      : 'no new steep cells to block — the AI grid already covers the current terrain.');
  };
  document.querySelectorAll('#subbar [data-bm]').forEach(b => b.onclick = () => {
    document.querySelectorAll('#subbar [data-bm]').forEach(x =>
      x.classList.toggle('on', x === b));
    brush.mode = b.dataset.bm;
    $('br-valrow').style.display = brush.mode === 'set' ? '' : 'none';
  });
  $('br-radius').oninput = e => { brush.radius = +e.target.value; $('br-radiusv').textContent = e.target.value; };
  $('br-strength').oninput = e => { brush.strength = +e.target.value; $('br-strengthv').textContent = e.target.value; };
  $('br-value').onchange = e => { brush.value = +e.target.value | 0; };
  $('br-snap').onchange = e => { brush.snap4 = e.target.checked; };
  initPalette();

  // view / layers
  $('ly-mx').onchange = e => store.apply(s => { s.view.mirrorX = e.target.checked; }, 'view');
  $('ly-my').onchange = e => store.apply(s => { s.view.mirrorY = e.target.checked; }, 'view');
  $('ly-rot').onchange = e => store.apply(s => { s.view.rot = +e.target.value; }, 'view');
  for (const k of ['ground', 'hm', 'pth', 'obj'])
    $('ly-' + k).onchange = e => store.apply(s => { s.view.layers[k] = e.target.checked; }, 'layers');

  // catalog (grid + place mode in catalog.js)
  $('cat-search').oninput = () => CAT.filter();
  $('cat-defenses').onclick = () => {
    if (!store.ed.extra) return store.say('extra list not decodable for this level');
    let t = CAT.pending && CAT.pending.kind === 'tr' ? CAT.pending.id : 117;
    if (!ST.isTurret(t)) t = 117;   // Gatling (Auto)
    const why = ST.tooManyKinds(t);
    if (why) return store.say(why);
    let n = 0;
    store.apply(() => { n = It.addDefenses(t); });
    store.say(n ? `added ${n} × "${ST.placedName(t)}" around the bases (owner's team via ENG patch). Drag to refine.`
                : 'no BSE_* base in this level');
  };
  $('cat-addteam').onclick = () => { setTool('select'); CAT.armQuick('kit'); };   // then a click on the map
  $('cat-addtp').onclick = () => {
    let i;
    store.apply(() => { i = It.addTeleportPair(256, 256); });
    store.say(`new teleport pair: entrance ${i} → exit ${i + 1}, both near the map center — `
      + 'drag them where you want (the arrow shows the link).');
  };
  $('cat-addzone').onclick = () => { setTool('select'); CAT.armQuick('zone'); };


  // level tab
  $('lv-teams').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8]
    .map(n => `<option value="${n}">${n}${n > 4 ? ' ⚠' : ''}</option>`).join('');
  $('lv-teams').onchange = e => store.apply(s => {
    s.ed.tcount = +e.target.value; s.ed.tcountTouched = true;
    s.log = `mission set to ${e.target.value} teams on next save (needs as many s0 pads, ideally as many crate zones).`;
  });
  $('lv-rset').innerHTML = Object.keys(store.cat.recipes)
    .map(n => `<option value="${n}">${n}${store.cat.recipes[n].name ? ' — ' + store.cat.recipes[n].name : ''}</option>`).join('');
  $('lv-rset').onchange = e => {
    if (store.rec.touched && !confirm(`Discard unsaved recipe edits for set ${store.rec.set}?`)) {
      e.target.value = String(store.rec.set); return;
    }
    store.loadRecipeSet(e.target.value);
  };

  store.onChange(what => {
    if (what === 'level') onLevel();
    if (what === 'mission' || what === 'undo') renderMission();
    if (what === 'recipes' || what === 'level') renderRecipes();
    if (what === 'view' || what === 'layers' || what === 'level') syncViewControls();
    if (what === 'stamp' || what === 'atlas' || what === 'palette') drawPalette();
    PANEL.render();
    refreshInspector();
    $('dirty').textContent = store.dirty ? '● unsaved changes' : '';
    $('st-sel').textContent = store.sel ? selLabel() : '';
    $('st-log').textContent = store.log;
  });
}

// several selected: how many of each, and Duplicate / Delete on all of them
const KIND = { s0: 'pads', cz: 'crate zones', tp: 'teleports', s6: 'units', tr: 'turrets/vehicles', in: 'objects',
  fs: 'finale spots', hw: 'hidden weapons', pu: 'power-ups', fp: 'forward posts', hp: 'home posts', wp: 'route points' };
function groupInspector() {
  const g = store.group, n = {};
  for (const s of g) n[s.k] = (n[s.k] || 0) + 1;
  $('ins-title').textContent = g.length + ' selected';
  $('ins-pos').textContent = Object.keys(n).map(k => n[k] + ' ' + (KIND[k] || k)).join(' · ');
  $('ins-fields').innerHTML = '';
  $('ins-note').style.color = '';
  $('ins-note').textContent = 'Drag one of them to move them all. Shift+click adds or takes one out; Esc lets go.';
  $('ins-dup').onclick = () => store.apply(() => It.duplicateSelection());
  $('ins-del').onclick = () => {
    if (g.some(s => s.k === 's0') && !confirm(`Delete ${g.length} items, pads among them? Teams are bound to pad order.`)) return;
    let err;
    store.apply(() => { err = It.deleteSelection(); });
    if (err) store.say(err);
  };
}

function selLabel() {
  if (store.group && store.group.length > 1) return store.group.length + ' selected';
  const it = It.items().find(o => o.k === store.sel.k && o.i === store.sel.i);
  return it ? it.lbl : '';
}

export function setViewButtons(mode) {
  $('v2d').classList.toggle('on', mode === '2d');
  $('v3d').classList.toggle('on', mode === '3d');
  document.querySelectorAll('#ly-mx,#ly-my,#ly-rot').forEach(el =>
    el.closest('label, .row').style.display = mode === '2d' ? '' : 'none');
  $('ly-3dhint').style.display = mode === '3d' ? '' : 'none';
  $('ly-camrow').style.display = mode === '3d' ? 'flex' : 'none';
}

function syncViewControls() {
  $('ly-mx').checked = store.view.mirrorX;
  $('ly-my').checked = store.view.mirrorY;
  $('ly-rot').value = String(store.view.rot);
  for (const k of ['ground', 'hm', 'pth', 'obj']) $('ly-' + k).checked = store.view.layers[k];
}

// ---- per-level refresh ----
function onLevel() {
  const l = store.lvl;
  CAT.rebuild();
  $('cat-note').textContent = store.ed.extra ? '' :
    '⚠ extra list not decodable for this level: turret editing disabled, data left untouched.';
  const tc = store.ed.tcount;
  $('lv-teams').disabled = tc === null;
  if (tc !== null) $('lv-teams').value = String(tc);
  // legend
  const counts = {};
  for (const r of store.ed.inst) {
    const nm = l.models[r[0]] || '#' + r[0];
    counts[nm] = (counts[nm] || 0) + 1;
  }
  $('ly-legend').innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1])
    .map(([nm, n]) => `<div class="leg"><span class="sw" style="background:${modelColor(nm)}"></span>${nm} ×${n}</div>`)
    .join('');
  renderRecipes();
}

// ---- mission script: alliances, then the rules in words (script.js) ----
let rawOpen = false;

// the object the engine takes for a place of the script: the nearest one, however far (ENG 800abd20)
function nearestObject(x, z) {
  let best = null, bd = Infinity;
  for (const it of It.items()) {
    if (it.k !== 'in') continue;
    const d = Math.hypot(it.x - x, it.z - z);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return null;
  let label = best.lbl;
  if (/^BSE/i.test(label)) {
    const o = It.owner(best);
    // a Death Match and Domination deal the bases out anew at each battle (ENG 80071078): there a base has only a number
    const dealt = store.msn && (store.msn.mode === 1 || store.msn.mode === 3);
    label = !o || o.base.i !== best.i ? 'a base without a team' : dealt ? 'base ' + (o.team + 1) : `Team ${o.team + 1}'s base`;
  }
  return { label, at: { x: best.x, z: best.z }, far: bd > 24 ? Math.round(bd / 8) : 0 };
}

function renderMission() {
  const A = $('lv-almx'), R = $('lv-msrec'), B = $('lv-msbattle');
  setSpots(null);
  if (asking && asking.script !== scriptKey()) stopPlacing();     // another level or battle: its places mean nothing here
  if (!store.msn || !store.msn.model) {
    A.innerHTML = R.innerHTML = B.innerHTML = '';
    R.innerHTML = `<div class="hint">${store.msn ? 'This level has no battle, so no script.' : 'loading mission script…'}</div>`;
    return;
  }
  renderAlliances(A);
  const msn = store.msn, m = store.script();
  B.innerHTML = msn.battles.length < 2 ? `<span class="hint">${MS.BATTLE_NAMES[msn.battles[0].name]}</span>`
    : '<label>Rules of</label> <select>' + msn.battles.map(b =>
      `<option value="${b.mode}"${b.mode === msn.mode ? ' selected' : ''}>${MS.BATTLE_NAMES[b.name]}</option>`).join('') + '</select>';
  const sel = B.querySelector('select');
  if (sel) sel.onchange = () => store.loadMission(+sel.value);

  const d = MS.describe(m, {
    units: store.cat.s6Names, battle: msn.mode >= 1 && msn.mode <= 4, mode: msn.mode, mission: store.mission(),
    teams: store.ed.tcount || msn.teams, nearest: nearestObject, send: unitsToSend(),
  });
  const note = n => (n.length ? ` <span class="hint">(${n.join('; ')})</span>` : '');
  const card = (html, cls = '') => `<div class="ms-card ${cls}">${html}</div>`;
  const tools = (ri, copy = true) => `<span class="ms-tools">${copy ? `<button data-copy="${ri}" title="Copy">⧉</button>` : ''}`
    + `<button data-remove="${ri}" title="Remove">✕</button></span>`;
  const goals = d.goals.map(g => card(`${tools(g.ri)}<b class="ms-${g.kind}">${g.title}</b>${g.when.length ? ' when ' + g.when.join(' and ') : ''}${note(g.notes)}`));
  const rules = d.rules.map(r => card(`${tools(r.ri)}<span class="ms-n">${r.n + 1}</span> <b class="ms-when">${r.when.length ? 'When' : 'At once'}</b> ${r.when.join(' and ')}`
    + `<br><b class="ms-when">Then</b> ${r.then.join(', ') || 'nothing'}${note(r.notes)}`));
  const dealt = msn.mode === 1 || msn.mode === 3
    ? '<div class="hint">In this type of battle the game deals the bases out to the teams anew each time: base 1 is not always Team 1\'s.</div>' : '';
  R.innerHTML = dealt + '<h4>Goals</h4>' + (goals.join('') || '<div class="hint">None: the game uses its own.</div>') + addGoal()
    + '<h4>What happens during the battle</h4>' + (rules.join('') || '<div class="hint">Nothing special.</div>') + addRule()
    + '<h4>Zones that act by themselves</h4>' + d.effects.map(x => card(tools(x.ri, false) + x.text)).join('') + addZone()
    + '<h4>Setup</h4>' + d.setup.map(x => card(x)).join('')
    + `<details id="lv-msraw"${rawOpen ? ' open' : ''}><summary>Advanced: raw records (${m.records.length}, DAT ${msn.dat})</summary><div></div></details>`;
  const raw = $('lv-msraw');
  const fill = () => { raw.querySelector('div').innerHTML = rawOpen ? rawRecords(m) : ''; };
  fill();
  raw.ontoggle = () => { if (raw.open !== rawOpen) { rawOpen = raw.open; fill(); } };
}

// ---- goals and rules from templates (script_edit.js) ----
const chosen = { goal: 'destroy', when: 'destroyed', then: 'crate', zone: 'hurts', unit: null };
let asking = null;      // a template waiting for its places: {script, text, done: for a list of places, its "Done"}
const scriptKey = () => store.entry + '/' + (store.msn && store.msn.mode);
const unitsToSend = () => SE.unitsToSend(store.msn.mode, store.ed.s6.records.map(r => r[0]));

const choices = (key, list, off = () => false) => `<select data-add="${key}">` + Object.entries(list).map(([k, v]) =>
  `<option value="${k}"${String(chosen[key]) === k ? ' selected' : ''}${off(v) ? ' disabled' : ''}>${v.label}</option>`).join('') + '</select>';
function addRow(kind, html) {
  if (!asking) return `<div class="ms-add">${html} <button data-make="${kind}">Add</button></div>`;
  if (asking.kind !== kind) return '';
  return `<div class="ms-add ms-ask">▸ Click on the map: ${asking.text} ${asking.done ? '<button data-done>Done</button>' : ''}<button data-cancel>Cancel</button></div>`;
}
const addGoal = () => addRow('goal', choices('goal', SE.GOALS));
const addZone = () => addRow('zone', choices('zone', SE.ZONES));
function addRule() {
  const units = unitsToSend();
  if (!units.length && chosen.then === 'units') chosen.then = 'crate';
  if (!units.includes(chosen.unit)) chosen.unit = units[0];
  const names = Object.fromEntries(units.map(u => [u, { label: store.cat.s6Names[u] || 'unit type ' + u }]));
  return addRow('rule', `When ${choices('when', SE.WHEN)} then ${choices('then', SE.THEN, t => t.units && !units.length)}`
    + (chosen.then === 'units' ? choices('unit', names) : ''))
    + (units.length || asking ? '' : '<div class="hint">Sending in units works only in missions and Capture, with a unit of that type already placed on the map: elsewhere the game would give them to Team 1.</div>');
}

// asks for a template's places one by one, then adds it to the script as one step to undo
function addTemplate(kind) {
  const t = kind === 'goal' ? SE.GOALS[chosen.goal] : kind === 'zone' ? SE.ZONES[chosen.zone] : SE.ruleFrom(chosen.when, chosen.then);
  const places = [], script = scriptKey();
  const finish = () => {
    asking = null;
    changeScript(m => t.make(m, places, { battle: store.msn.mode >= 1 && store.msn.mode <= 4, teams: store.ed.tcount || store.msn.teams, unit: chosen.unit }));
  };
  const cancel = () => { asking = null; store.say(''); renderMission(); };
  const next = () => {
    const step = t.places[Math.min(places.length, t.places.length - 1)];
    if (!step || (places.length >= t.places.length && !step.many)) { finish(); return; }
    asking = { kind, script, text: step.say + (step.many ? ` (${places.length} so far)` : ''),
      done: step.many && places.length ? () => { asking = null; dropPlacing(); finish(); } : null };
    renderMission();
    placeNext((wx, wz) => {
      const near = step.object && nearestObject(wx, wz);
      if (step.object && (!near || near.far)) store.say('no object there: click on one');
      else if (near && places.some(p => p.x === near.at.x && p.z === near.at.z)) store.say(near.label + ' is already in the list');
      else {
        places.push(near ? near.at : { x: wx, z: wz });
        if (near) store.say(near.label);
      }
      next();
    }, cancel);
  };
  next();
}

// a change that can be refused (no room, still in use): then nothing changes, and the page says why
function changeScript(fn) {
  const m = JSON.parse(JSON.stringify(store.script()));
  try { fn(m); } catch (e) { store.say('⚠ ' + e.message); renderMission(); return; }
  store.editScript('model', now => { for (const k of Object.keys(now)) delete now[k]; Object.assign(now, m); });
}

function rawRecords(m) {
  const nth = {};
  return m.records.map((r, i) => {
    const n = nth[r.t] = (nth[r.t] === undefined ? -1 : nth[r.t]) + 1;
    return `<details class="msrec"><summary>${MS.TYPE_NAMES[r.t]} ${n} <span class="hint">record ${i}, type ${r.t}</span></summary>
      <div class="msflds">` + MS.rawFields(r, i).map(f => `<label class="msf">${f.label}`
      + (f.path ? `<input type="number" data-p="${f.path}" value="${f.val}">` : '') + '</label>').join('') + '</div></details>';
  }).join('');
}

function renderAlliances(M) {
  const n = store.msn.teams, rel = store.relations();
  const you = store.msn.mode ? '' : ' (you)';
  const name = t => 'T' + (t + 1) + (t === 0 ? you : '');
  let h = '<table class="almx"><tr><th></th>'
    + [...Array(n).keys()].map(u => `<th>${name(u)}</th>`).join('') + '</tr>';
  for (let t = 0; t < n; t++) {
    h += `<tr><th>${name(t)}</th>`;
    for (let u = 0; u < n; u++) {
      if (t === u) { h += '<td class="hint">·</td>'; continue; }
      const r = rel[t] || { nemici: [], alleati: [] };
      const v = r.nemici.includes(u) ? 'E' : r.alleati.includes(u) ? 'A' : 'N';
      h += `<td><select data-t="${t}" data-u="${u}">`
        + ['E', 'A', 'N'].map(k =>
          `<option value="${k}"${k === v ? ' selected' : ''}>${k === 'N' ? '–' : k}</option>`).join('')
        + '</select></td>';
    }
    h += '</tr>';
  }
  M.innerHTML = h + '</table>';
  M.querySelectorAll('select').forEach(sel => sel.onchange = () => store.editScript('relations', all => {
    const t = +sel.dataset.t, u = +sel.dataset.u;
    const r = all[t] || (all[t] = { nemici: [], alleati: [] });
    r.nemici = r.nemici.filter(x => x !== u);
    r.alleati = r.alleati.filter(x => x !== u);
    if (sel.value === 'E') r.nemici.push(u);
    if (sel.value === 'A') r.alleati.push(u);
  }));
}

// the script's fields and places: one set of listeners for whatever renderMission() shows
function wireMission(onViewMode) {
  const R = $('lv-msrec');
  R.addEventListener('change', e => {
    const { p, f } = e.target.dataset;
    if (!p) return;
    let ok = true;
    store.editScript('model', m => { ok = MS.setValue(m, p, f, e.target.value); });
    if (!ok) store.say('that is not a value for this field');
  });
  const show = e => {
    const s = e.target.closest && e.target.closest('.ms-spot');
    setSpots(s ? JSON.parse(s.dataset.spot) : null);
  };
  R.addEventListener('mouseover', show);
  R.addEventListener('focusin', show);
  R.addEventListener('mouseleave', () => setSpots(null));
  R.addEventListener('change', e => {
    const { add } = e.target.dataset;
    if (!add) return;
    chosen[add] = add === 'unit' ? +e.target.value : e.target.value;
    renderMission();
  });
  R.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) {
      const { make, copy, remove } = b.dataset;
      if (make) { if (store.view.mode !== '2d') onViewMode('2d'); addTemplate(make); }
      else if (copy) changeScript(m => SE.copyRecord(m, +copy));
      else if (remove) changeScript(m => (m.records[remove].t === 3 ? SE.removeZone : SE.removeRecord)(m, +remove));
      else if ('done' in b.dataset) asking.done();
      else if ('cancel' in b.dataset) stopPlacing();
      return;
    }
    const s = e.target.closest('.ms-spot');
    if (!s || !s.dataset.move) return;
    if (store.view.mode !== '2d') { store.say('switch to the 2D view to move it'); return; }
    placeNext((wx, wz) => store.editScript('model', m => MS.moveTo(m, s.dataset.move, wx, wz)));
    store.say('▸ click its new place on the map — right-click or Esc stops.');
  });
}

// ---- recipes ----
function renderRecipes() {
  $('lv-rsetlbl').textContent = '— set ' + store.rec.set
    + (store.cat.recipes[store.rec.set].name ? ' (' + store.cat.recipes[store.rec.set].name + ')' : '');
  if ($('lv-rset').value !== String(store.rec.set)) $('lv-rset').value = String(store.rec.set);
  const toyOpt = v => Object.keys(store.cat.toyNames)
    .map(t => `<option value="${t}"${+t === v ? ' selected' : ''}>${t} — ${store.cat.toyNames[t]}</option>`).join('');
  $('lv-rrows').innerHTML = store.rec.pairs
    .map((p, i) => `<div class="rrow"><span class="hint" style="width:12px">${i + 1}</span>
      <select data-i="${i}" data-j="0" title="normal crate">${toyOpt(p[0])}</select>
      <select data-i="${i}" data-j="1" title="mega version">${toyOpt(p[1])}</select></div>`).join('');
  $('lv-rrows').querySelectorAll('select').forEach(s => s.onchange = () => store.apply(st => {
    st.rec.pairs[+s.dataset.i][+s.dataset.j] = +s.value;
    st.rec.touched = true;
  }));
  // recipes are PER MISSION: set N belongs to mission N (entry 512+N)
  const lvName = (store.cat.levels.find(l => +l.entry === 512 + store.rec.set) || {}).name;
  $('lv-ruse').textContent = lvName
    ? `set ${store.rec.set} = mission ${store.rec.set} — ${lvName} (entry ${512 + store.rec.set})`
    : `set ${store.rec.set} = mission ${store.rec.set} (no campaign level with that index)`;
  // guard: a set that THIS level does not use has no effect on what you test
  const own = store.mission();
  const warn = $('lv-rwarn');
  if (own !== undefined && own !== store.rec.set) {
    const oname = store.cat.recipes[own] && store.cat.recipes[own].name;
    warn.style.display = '';
    warn.style.color = '#ff8f8f';
    warn.innerHTML = `⚠ <b>${store.lvl.name} is mission ${own}, so it uses set ${own}`
      + `${oname ? ' (' + oname + ')' : ''}</b> — not set ${store.rec.set}. `
      + 'Edits here will NOT show up in this level.';
    const b = document.createElement('button');
    b.textContent = `switch to set ${own}`;
    b.style.marginTop = '4px';
    b.onclick = () => {
      if (store.rec.touched
          && !confirm(`Discard unsaved edits to set ${store.rec.set}?`)) return;
      store.loadRecipeSet(own);
    };
    warn.appendChild(document.createElement('br'));
    warn.appendChild(b);
  } else {
    warn.style.display = 'none';
    warn.textContent = '';
  }
}

// ---- inspector ----
function zoneCfgName(c) {
  if (!c) return 'engine default';
  for (const [k, v] of Object.entries(ZONE_PRESETS))
    if (v && v.join() === c.join()) return k;
  return 'custom [' + c.join(',') + ']';
}

// ---- a crate zone's settings, as the game reads them (docs/FORMATS.md, Crate zones) ----
// One row of LEVELS.BIN per zone: [init0, init1, start0, start1, end0, end1, rate0, rate1, max0, max1], stream 0 the
// normal crates, 1 the mega ones, times in game ticks (25 a second on the European disc). What the game does with
// them: init = crates dropped at the start (both init values drop NORMAL ones, so mega's is kept 0 here); start = the
// first timed crate; end = when the stream stops (< 0 never, 0 no timed crates at all); a crate every rate + 1 ticks;
// max = crates of that stream lying in the zone at most (0 = the stream off). rate 0 with an end crashes the game, so
// the shortest interval offered is 0.2 s. The game holds 40 crates at most in all.
const TICKS = 25;
const secs = t => Math.round(t / TICKS * 10) / 10;
const zoneDefault = () => ZONE_PRESETS['standard (3 at start, every 150)'].slice();
function zoneInspector(F, note, zi) {
  const st = store.ed;
  const c = st.zcfg[zi];
  const v = c || zoneDefault();
  const tail = st.zcfg.slice(zi + 1).every(x => !x);   // "the base map's" only for the last zones (the game's rows run in order)
  const until = (end, k) => `<select id="zf-${k}until">
      <option value="ever"${end < 0 ? ' selected' : ''}>until the end of the match</option>
      <option value="at"${end > 0 ? ' selected' : ''}>until second…</option>
      <option value="none"${end === 0 ? ' selected' : ''}>none after the start</option></select>
    <input id="zf-${k}end" type="number" min="1" step="1" value="${end > 0 ? secs(end) : 120}" style="width:60px${end > 0 ? '' : ';display:none'}"> `;
  const megaOn = v[9] > 0 && v[5] !== 0;
  F.innerHTML = `
    <div class="row"><label>Quick choice</label><select id="zf-pre">
      <option value="">— keep these —</option>
      <option value="light">few: 1 at the start, one every 6 s</option>
      <option value="standard">normal: 3 at the start, one every 6 s</option>
      <option value="rich">lots: 4 at the start, one every 1.2 s, mega ones too</option>
      <option value="mega">crazy: 10 at the start, one every 3.6 s, mega ones too</option>
      ${tail ? '<option value="base">the base map\'s settings</option>' : ''}
    </select></div>
    ${c ? '' : '<div class="hint" style="color:#ffd166">This zone uses the base map\'s settings: change anything below to give it its own.</div>'}
    <h4 style="margin:8px 0 4px">Normal crates</h4>
    <div class="row"><label>At the start</label><input id="zf-init" type="number" min="0" max="40" value="${v[0] + v[1]}" style="width:60px"> crates</div>
    <div class="row"><label>Then one every</label><input id="zf-0rate" type="number" min="0.2" step="0.2" value="${secs(v[6] + 1)}" style="width:60px"> s</div>
    <div class="row"><label>From second</label><input id="zf-0start" type="number" min="0" step="1" value="${secs(Math.max(0, v[2]))}" style="width:60px"> ${until(v[4], 0)}</div>
    <div class="row"><label>At most</label><input id="zf-0max" type="number" min="0" max="40" value="${v[8]}" style="width:60px"> lying in the zone (0 = none at all)</div>
    <h4 style="margin:8px 0 4px"><label class="xchk"><input type="checkbox" id="zf-mega"${megaOn ? ' checked' : ''}> Mega crates too</label>
      <span class="hint">big, worth more</span></h4>
    <div id="zf-megabox"${megaOn ? '' : ' style="opacity:0.45;pointer-events:none"'}>
      <div class="row"><label>One every</label><input id="zf-1rate" type="number" min="0.2" step="0.2" value="${secs((megaOn ? v[7] : 899) + 1)}" style="width:60px"> s</div>
      <div class="row"><label>From second</label><input id="zf-1start" type="number" min="0" step="1" value="${secs(Math.max(0, megaOn ? v[3] : 0))}" style="width:60px"> ${until(megaOn ? v[5] : -1, 1)}</div>
      <div class="row"><label>At most</label><input id="zf-1max" type="number" min="1" max="40" value="${megaOn ? v[9] : 1}" style="width:60px"> lying in the zone</div>
    </div>`;
  note.style.color = '';
  note.textContent = 'Each crate falls on a random spot of the zone (its tiles). The computer\'s buddies go to the '
    + 'nearest zone that has crates. The game keeps at most 40 crates on the map in all.';
  const num = (id, lo, hi) => { const n = parseFloat($(id).value); return isNaN(n) ? lo : Math.max(lo, Math.min(hi, n)); };
  const read = () => {
    const r = new Array(10).fill(0);
    r[0] = Math.round(num('zf-init', 0, 40));
    r[6] = Math.max(4, Math.round(num('zf-0rate', 0.2, 3600) * TICKS)) - 1;
    r[2] = Math.round(num('zf-0start', 0, 3600) * TICKS);
    const u0 = $('zf-0until').value;
    r[4] = u0 === 'ever' ? -1 : u0 === 'none' ? 0 : Math.max(r[2] + TICKS, Math.round(num('zf-0end', 1, 3600) * TICKS));
    r[8] = Math.round(num('zf-0max', 0, 40));
    if (r[8] && r[0] > r[8]) r[0] = r[8];
    if ($('zf-mega').checked) {
      r[7] = Math.max(4, Math.round(num('zf-1rate', 0.2, 3600) * TICKS)) - 1;
      r[3] = Math.round(num('zf-1start', 0, 3600) * TICKS);
      const u1 = $('zf-1until').value;
      r[5] = u1 === 'ever' ? -1 : u1 === 'none' ? 0 : Math.max(r[3] + TICKS, Math.round(num('zf-1end', 1, 3600) * TICKS));
      r[9] = Math.max(1, Math.round(num('zf-1max', 1, 40)));
    }
    return r;
  };
  const write = row => store.apply(s => {
    s.ed.zcfg[zi] = row;
    if (row) for (let j = 0; j < zi; j++) if (!s.ed.zcfg[j]) s.ed.zcfg[j] = zoneDefault();   // the rows before need their own
    s.ed.zcfgTouched = true;
  });
  for (const id of ['zf-init', 'zf-0rate', 'zf-0start', 'zf-0end', 'zf-0max', 'zf-1rate', 'zf-1start', 'zf-1end', 'zf-1max'])
    $(id).onchange = () => write(read());
  for (const k of [0, 1]) $(`zf-${k}until`).onchange = () => write(read());
  $('zf-mega').onchange = () => write(read());
  $('zf-pre').onchange = e => {
    const P = { light: 'light (1 at start, every 150)', standard: 'standard (3 at start, every 150)',
      rich: 'rich (4 at start, every 30)', mega: 'mega (10 at start, every 90)' };
    if (e.target.value === 'base') write(null);
    else if (P[e.target.value]) write(ZONE_PRESETS[P[e.target.value]].slice());
  };
}

// ---- the points of the PLD's lists (mappanel.js) ----
const DROPS = Array.from({ length: 20 }, (_, i) => 64 + i);   // the toys that are power-ups
const POINT_FIELDS = {
  fs(F, note) {
    F.innerHTML = '';
    note.textContent = 'When the battle ends the surviving buddies gather around this spot and the camera looks at it. '
      + 'Keep some free ground around it.';
  },
  hp(F, note) {
    F.innerHTML = '';
    note.textContent = 'A computer buddy told to wait takes the nearest post that no teammate has. Home posts are '
      + 'mostly near the bases in the game\'s own maps.';
  },
  fp(F, note) {
    F.innerHTML = '';
    note.textContent = 'Like a home post, for the moments the computer\'s buddies go farther out. In the game\'s own maps '
      + 'they are mostly farther from the bases.';
  },
  hw(F, note, i) {
    const p = store.ed.pts.s2[i];
    F.innerHTML = `<div class="row"><label>Weapon</label><select id="if-hw">${Array.from({ length: It.HIDDEN_CHOICES }, (_, w) => {
      const t = It.hiddenWeapon(w);
      return `<option value="${w}"${p[2] === w ? ' selected' : ''}${t ? '' : ' disabled'}>${esc(t || 'none set for this map')}</option>`;
    }).join('')}</select></div>`;
    $('if-hw').onchange = e => store.apply(s => { s.ed.pts.s2[i][2] = +e.target.value; });
    note.textContent = 'On the map from the start, in the story and in Bomb Ball only.';
  },
  pu(F, note, i) {
    const t = store.ed.pts.timers[i], toys = store.cat.toyNames || {};
    const set = fn => store.apply(s => {
      const q = s.ed.pts;
      if (!q.timers[i]) q.timers[i] = { once: false, every: 14, start: 10, end: 0, items: [66] };
      fn(q.timers[i]);
      q.timersTouched = true;
    });
    if (!t) {
      F.innerHTML = '<div class="row"><button id="if-puon">Choose what drops here</button></div>';
      $('if-puon').onclick = () => set(() => {});
      note.textContent = 'Nothing drops here yet.';
      return;
    }
    const ids = [...new Set([...DROPS, ...t.items])];
    F.innerHTML = `<div class="row"><label>What</label><select id="if-puit" multiple size="6">${ids.map(id =>
      `<option value="${id}"${t.items.includes(id) ? ' selected' : ''}>${esc(toys[id] || 'toy ' + id)}</option>`).join('')}</select></div>
      <div class="hint">Several (Ctrl or ⌘ + click): one of them at random each time.</div>
      <div class="row"><label>First drop after</label><input id="if-pust" type="number" min="${t.once ? 1 : 0}" max="3600" value="${t.start}" style="width:64px"> s</div>
      <label><input type="checkbox" id="if-puonce"${t.once ? ' checked' : ''}> only once (it stays until taken)</label>
      ${t.once ? '' : `<div class="row"><label>Then every</label><input id="if-puev" type="number" min="${It.PERIOD}" max="3600" value="${t.every + It.PERIOD}" style="width:64px"> s</div>
      <div class="row"><label>Stop after</label><input id="if-puend" type="number" min="0" max="3600" value="${t.end}" style="width:64px"> s <span class="hint">0: never</span></div>`}`;
    const num = (id, lo) => Math.max(lo, Math.min(3600, Math.round(+$(id).value || 0)));
    $('if-puit').onchange = e => {
      const pick = [...e.target.selectedOptions].map(o => +o.value).slice(0, 15);
      if (pick.length) set(x => { x.items = pick; });
    };
    $('if-pust').onchange = () => set(x => { x.start = num('if-pust', x.once ? 1 : 0); if (x.end && x.end < x.start) x.end = x.start; });
    $('if-puonce').onchange = e => set(x => { x.once = e.target.checked; if (x.once) x.start = Math.max(1, x.start); });
    if (!t.once) {
      $('if-puev').onchange = () => set(x => { x.every = num('if-puev', It.PERIOD) - It.PERIOD; });
      $('if-puend').onchange = () => set(x => { const v = num('if-puend', 0); x.end = v ? Math.max(x.start, v) : 0; });
    }
    note.textContent = 'Seconds of the European disc.';
  },
  wp(F, note, i) {
    const [r, j] = It.wpAt(i), route = store.ed.pts.s16[r];
    const users = store.ed.s6.records.filter(u => u[2] === r + 1).map(u => store.cat.s6Names[u[0]] || 'unit ' + u[0]);
    F.innerHTML = `<label title="Off: the game counts the way from the last point to the first as very long when it looks for the shorter way round.">
        <input type="checkbox" id="if-loop"${route.loop ? ' checked' : ''}> the last point leads back to the first</label>
      <div class="row"><button id="if-wpadd">Add points at the end</button><button id="if-wpdel" class="danger">Delete the route</button></div>
      <div class="hint">${users.length ? 'Walked by: ' + esc(users.join(', ')) : 'No unit takes this route: choose it in a unit\'s Inspector.'}</div>`;
    $('if-loop').onchange = e => store.apply(s => { s.ed.pts.s16[r].loop = e.target.checked; });
    $('if-wpadd').onclick = () => CAT.armPoint('wp', 'unit routes', r);
    $('if-wpdel').onclick = () => store.apply(s => { s.sel = null; s.group = []; It.deleteRoute(r); });
    note.textContent = `Point ${j + 1} of ${route.pts.length}. Duplicate puts one more half way to the next.`;
  },
};

function refreshInspector() {
  const sel = store.sel;
  $('ins-empty').style.display = sel ? 'none' : '';
  $('ins-body').style.display = sel ? '' : 'none';
  if (!sel) return;
  if (store.group && store.group.length > 1) return groupInspector();
  const it = It.items().find(o => o.k === sel.k && o.i === sel.i);
  if (!it) { store.sel = null; return refreshInspector(); }
  $('ins-title').textContent = it.lbl;
  $('ins-pos').textContent = `tile (${(it.x / 8).toFixed(2)}, ${(it.z / 8).toFixed(2)})`
    + `  ·  h ${It.heightAt(it.x / 8, it.z / 8).toFixed(1)}`;
  const F = $('ins-fields');
  const note = $('ins-note');
  note.textContent = '';
  const st = store.ed;

  if (sel.k === 's6') {
    const r = st.s6.records[sel.i];
    if (CAT.OBJECTIVE_UNITS[r[0]])
      note.textContent = '⚠ mission-objective unit (' + CAT.OBJECTIVE_UNITS[r[0]]
        + '). Outside its mission it often spawns INVISIBLE while its contact '
        + 'logic still runs — a frequent cause of "invisible zones that kill you".';
    F.innerHTML = `<div class="row"><label>Type</label><select id="if-type"></select></div>
      <div class="row"><label title="In Capture: the team whose animal it is. In the story: the sides that are not players.">Side</label>
      <select id="if-team">${[1, 2, 3, 4].map((n, i) => `<option value="${i}"${r[1] === i ? ' selected' : ''}>side ${n}</option>`).join('')}</select></div>
      <div class="row"><label>Route</label><select id="if-route"><option value="0">none</option>${st.pts.s16.map((_, i) =>
        `<option value="${i + 1}"${r[2] === i + 1 ? ' selected' : ''}>route ${i + 1}</option>`).join('')}</select></div>
      <div class="hint">Placed units are on the map in the story and in Capture only.</div>`;
    $('if-type').innerHTML = store.cat.s6Names
      .map((n, i) => `<option value="${i}"${r[0] === i ? ' selected' : ''}>${i} — ${n}</option>`).join('');
    $('if-type').onchange = e => store.apply(s => { s.ed.s6.records[sel.i][0] = +e.target.value; });
    $('if-team').onchange = e => store.apply(s => { s.ed.s6.records[sel.i][1] = +e.target.value; It.countSides(); });
    $('if-route').onchange = e => store.apply(s => { s.ed.s6.records[sel.i][2] = +e.target.value; });
  } else if (sel.k === 'tr') {
    const r = st.extra[sel.i], f8 = r[8] || 0;
    const deg = Math.round((r[7] & 0xfff) / 4096 * 360);
    F.innerHTML = `<div class="row"><label>Team</label><select id="if-trteam">
      <option value="0">auto (vanilla)</option>${[1, 2, 3, 4]
        .map(n => `<option value="${n}"${f8 === n ? ' selected' : ''}>team ${n}${n === 1 ? ' (P1)' : ''}</option>`).join('')}
      </select></div>
      <div class="row"><label>Rotation</label>
      <input id="if-rot" type="number" value="${deg}" step="45" style="width:60px">°
      <button id="if-rotl">−90°</button><button id="if-rotr">+90°</button></div>`;
    $('if-trteam').onchange = e => store.apply(s => { s.ed.extra[sel.i][8] = +e.target.value; });
    const setRot = d => store.apply(s => {
      s.ed.extra[sel.i][7] = Math.round(((d % 360 + 360) % 360) / 360 * 4096) & 0xfff;
    });
    $('if-rot').onchange = e => setRot(+e.target.value || 0);
    $('if-rotl').onclick = () => setRot(Math.round((st.extra[sel.i][7] & 0xfff) / 4096 * 360) - 90);
    $('if-rotr').onclick = () => setRot(Math.round((st.extra[sel.i][7] & 0xfff) / 4096 * 360) + 90);
    if (!store.cat.staticModels[r[5]])
      note.textContent = `⚠ “${store.cat.statics[r[5]] || 'type ' + r[5]}” places nothing certain: the game reads memory `
        + 'nobody set, so what appears can change from one battle to the next. Better deleted.';
    else if (!ST.isTurret(r[5]))
      note.textContent = `The game places a vehicle here, whatever the entry's own name says (“${store.cat.statics[r[5]]}”, ${r[5]}).`;
    else if (f8 > 0) note.textContent = `TEAM ${f8} FORCED (via ENG patch).`;
    else if (isAuto(store.cat.statics[r[5]]))
      note.textContent = '⚠ AUTO turret without a team: in practice hostile to the player — set a team above.';
    else {
      const ow = It.owner(it);
      note.textContent = ow ? `→ nearest claimed base: TEAM ${ow.team + 1} (verify in game)`
                            : '→ no base: ownership undefined';
    }
    const kinds = ST.kindsPlaced().size;
    if (kinds > ST.MAX_KINDS)
      note.textContent += ` ⚠ This map has ${kinds} kinds of turret and vehicle: with more than ${ST.MAX_KINDS} the battle may not start.`;
  } else if (sel.k === 'in') {
    const r = st.inst[sel.i];
    const deg = Math.round(((r[5] >>> 16) & 0xfff) / 4096 * 360);
    F.innerHTML = `<div class="row"><label>Altitude</label>
      <input id="if-alt" type="number" value="${r[2]}" style="width:70px">
      <button id="if-snap" title="set altitude to the terrain height under the object">Snap to ground</button></div>
      <div class="row"><label>Rotation</label>
      <input id="if-rot" type="number" value="${deg}" step="45" style="width:60px">°
      <button id="if-rotl">−90°</button><button id="if-rotr">+90°</button></div>
      <div class="row"><label>When hit</label><select id="if-prof" title="How much damage it takes before it breaks, and what it leaves on the ground then">${
        ST.profileChoices(r[4], store.lvl.models[r[0]]).map(([g, list]) => `<optgroup label="${g}">${
          list.map(i => `<option value="${i}"${i === r[4] ? ' selected' : ''}>${esc(ST.profileText(i) + ' · ' + store.cat.statics[i])}</option>`).join('')
        }</optgroup>`).join('')}</select></div>
      <div class="hint">${esc(ST.profileText(r[4]))} — the game's “${esc(store.cat.statics[r[4]] || '?')}” (${r[4]})</div>`;
    $('if-prof').onchange = e => store.apply(s => { s.ed.inst[sel.i][4] = +e.target.value; });
    $('if-alt').onchange = e => store.apply(s => { s.ed.inst[sel.i][2] = +e.target.value | 0; });
    $('if-snap').onclick = () => store.apply(s => {
      s.ed.inst[sel.i][2] = Math.round(It.heightAt(it.x / 8, it.z / 8) * 8);
    });
    const setRot = d => store.apply(s => {
      const raw = Math.round(((d % 360 + 360) % 360) / 360 * 4096) & 0xfff;
      s.ed.inst[sel.i][5] = ((raw << 16) | (s.ed.inst[sel.i][5] & 0xffff)) | 0;
    });
    $('if-rot').onchange = e => setRot(+e.target.value || 0);
    $('if-rotl').onclick = () => setRot(Math.round(((st.inst[sel.i][5] >>> 16) & 0xfff) / 4096 * 360) - 90);
    $('if-rotr').onclick = () => setRot(Math.round(((st.inst[sel.i][5] >>> 16) & 0xfff) / 4096 * 360) + 90);
  } else if (sel.k === 'cz') {
    zoneInspector(F, note, sel.i);
  } else if (sel.k === 'tp') {
    const r = st.s10[sel.i], entrance = !!(r[1] & 0x100);
    const others = st.s10.map((_, k) => k).filter(k => k !== sel.i);
    F.innerHTML = `<label><input type="checkbox" id="if-tpin" ${entrance ? 'checked' : ''}>
        entrance (sends the buddy to the destination)</label>
      <div class="row"><label>Destination</label><select id="if-tpdest">${
        others.map(k => `<option value="${k}"${r[0] === k ? ' selected' : ''}>zone ${k}</option>`).join('')
        || '<option value="0">— no other zone —</option>'}</select></div>
      <div class="row"><label>Size</label>
        <input id="if-tpw" type="number" min="1" max="32" value="${r[4] - r[2]}" style="width:52px">×
        <input id="if-tph" type="number" min="1" max="32" value="${r[5] - r[3]}" style="width:52px">
        <span class="hint">half-tiles</span></div>
      <div class="hint">variant ${r[1] & 0xff} · rect ${r[2]},${r[3]}–${r[4]},${r[5]} (half-tiles)</div>`;
    $('if-tpin').onchange = e => store.apply(s2 => {
      const rr = s2.ed.s10[sel.i];
      rr[1] = e.target.checked ? (rr[1] | 0x100) : (rr[1] & ~0x100);
    });
    $('if-tpdest').onchange = e => store.apply(s2 => { s2.ed.s10[sel.i][0] = +e.target.value; });
    const setSize = () => store.apply(s2 => {
      const rr = s2.ed.s10[sel.i];
      const w = Math.max(1, Math.min(32, +$('if-tpw').value || 1));
      const h = Math.max(1, Math.min(32, +$('if-tph').value || 1));
      rr[4] = Math.min(128, rr[2] + w); rr[5] = Math.min(128, rr[3] + h);
    });
    $('if-tpw').onchange = setSize; $('if-tph').onchange = setSize;
    const dst = st.s10[r[0]];
    note.textContent = entrance
      ? (dst ? `Entering this rect tosses the buddy to zone ${r[0]} at tile `
               + `(${((dst[2] + dst[4]) / 4).toFixed(1)}, ${((dst[3] + dst[5]) / 4).toFixed(1)}).`
             : 'destination zone missing!')
      : 'Exit pad: something else points here. Explosions never crater teleport zones.';
  } else if (sel.k in POINT_FIELDS) {
    note.style.color = '';
    POINT_FIELDS[sel.k](F, note, sel.i);
  } else if (sel.k === 's0') {
    F.innerHTML = '';
    const w = It.padWaterWarning(it.x, it.z);
    if (w) { note.textContent = w; note.style.color = '#ff8f8f'; }
    else note.style.color = '';
    note.textContent = `Pad ${sel.i + 1}: spawn + stacking logic. The painted 2x2 pad art follows the `
      + 'marker live (the ground around it stays put); animations + terrain flattening apply on save. '
      + 'Teams claim the nearest base, in pad order.';
  } else {
    F.innerHTML = '';
  }

  $('ins-dup').onclick = () => store.apply(() => It.duplicateSelection());
  $('ins-del').onclick = () => {
    if (sel.k === 's0' && !confirm(`Delete pad ${sel.i + 1}? Teams are bound to record ORDER — prefer deleting the last one.`)) return;
    let err;
    store.apply(() => { err = It.deleteSelection(); });
    if (err) store.say(err);
  };
}


// ---- Export .tbmap: the package for the PC port, with format 2's settings (docs/TBMAP_FORMAT.md) ----
// The BATTLE SELECT maps that have each battle type (the game's map table; record types 1 death match, 2 capture,
// 3 domination, 4 bomb ball): the rules a custom level's battle can take, and what its base map offers.
const BT = [
  { key: 'deathmatch', label: 'Death Match', maps: [0, 6, 8, 11, 17, 21, 25, 31] },
  { key: 'bombball', label: 'Bomb Ball', maps: [34, 42, 43, 44] },
  { key: 'domination', label: 'Domination', maps: [35, 36, 37, 45] },
  { key: 'capture', label: 'Capture', maps: [38, 39, 40, 41] },
];
const MUSIC = ['Track 1', 'Track 2', 'Track 3', 'Track 4', 'Track 5', 'Track 6', 'Track 7', 'Track 8'];
const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function exportDialog() {
  if (store.dirty && !confirm('This level has unsaved changes: the package takes the saved level. Go on anyway?')) return;
  const base = (+store.entry) - 512;
  if (!(base >= 0 && base <= 45)) { store.say('EXPORT ERROR: only the BATTLE SELECT maps (0512-0557) can be exported'); return; }
  const lvl = (document.querySelector('#level option:checked') || {}).textContent || store.entry;
  // a level imported from a package (the launcher's Edit) or exported before: that package's settings and id, so the
  // export replaces it in the game
  let saved = {};
  try { saved = await (await fetch('/api/tbmap/' + store.entry)).json(); } catch (e) { saved = {}; }
  const levels = (store.cat.levels || []);
  const mapName = m => { const l = levels.find(x => +x.entry === 512 + m); return (l ? l.name : 'map ' + m); };
  const toys = store.cat.toyNames || {};
  const toyOpts = v => Object.keys(toys).map(t => `<option value="${t}"${+t === v ? ' selected' : ''}>${esc(toys[t])}</option>`).join('');
  const sb = saved.battles || [];
  const crates = saved.crates || null;
  // the TOYS row's first choice (0_BT_PARK_AREA.BIN): where a level's own crates start
  const PARK = [[38, 112], [39, 113], [28, 104], [40, 114], [30, 106], [2, 3]];
  const cr = crates || PARK;
  const d = document.createElement('dialog');
  d.className = 'xdlg';
  d.innerHTML = `<form method="dialog">
    <h3>${cfg.map && cfg.map.entry ? 'Map settings' : 'Export .tbmap'}</h3>
    <label>Name <input name="name" value="${esc(saved.name || localStorage.getItem('tbmapName:' + store.entry) || lvl)}"></label>
    <label>Author <input name="author" value="${esc(saved.author || localStorage.getItem('tbmapAuthor') || '')}"></label>
    <label>Description <input name="description" value="${esc(saved.description || '')}"></label>
    <h4>Battles <small>none ticked: the base map's (${esc(mapName(base))})</small></h4>
    ${BT.map(t => {
      const b = sb.find(x => x.type === t.key);
      return `<div class="xrow"><label class="xchk"><input type="checkbox" name="bt_${t.key}"${b ? ' checked' : ''}> ${t.label}</label>
        players <select name="pl_${t.key}">${[2, 3, 4, 5, 6].map(n => `<option${(b ? b.players || 4 : 4) === n ? ' selected' : ''}>${n}</option>`).join('')}</select>
        rules of <select name="ru_${t.key}"><option value="">the base map's</option>${t.maps.map(m =>
          `<option value="${m}"${b && b.rules === m ? ' selected' : ''}>${esc(mapName(m))}</option>`).join('')}</select></div>`;
    }).join('')}
    <h4>Music</h4>
    <select name="music"><option value="">the base map's</option>${MUSIC.map((m, i) =>
      `<option value="${i}"${saved.music === i ? ' selected' : ''}>${m}</option>`).join('')}</select>
    <div class="xrow">its own song (MP3, played in place of the track above)${saved.hasSong ? ' <small>it has one</small>' : ''}</div>
    <input type="file" name="song" accept=".mp3,audio/mpeg">
    <label class="xchk"><input type="checkbox" name="song_clear"> remove the song it has</label>
    <h4><label class="xchk"><input type="checkbox" name="crates_on"${crates ? ' checked' : ''}> Crates of its own</label>
      <small>in place of the TOYS row's choice</small></h4>
    <div class="xcrates">${[0, 1, 2, 3, 4, 5].map(i => `<div class="xrow">${i + 1}
      <select name="cn_${i}"${crates ? '' : ' disabled'}>${toyOpts(cr[i][0])}</select>
      mega <select name="cm_${i}"${crates ? '' : ' disabled'}>${toyOpts(cr[i][1])}</select></div>`).join('')}</div>
    <h4>Loading picture <small>any size, shown at 640 x 512</small></h4>
    <input type="file" name="loading" accept="image/png">
    <label class="xchk"><input type="checkbox" name="loading_clear"> remove the one it has</label>
    <p class="xnote">Rules scripts (rules/&lt;type&gt;.bin) and unit stats (units/ST*.BIN) come from the level's folder.</p>
    <menu><button value="cancel">Cancel</button><button value="ok" class="primary">${cfg.map && cfg.map.entry ? 'Save' : 'Export'}</button></menu>
  </form>`;
  document.body.appendChild(d);
  const fe = d.querySelector('form').elements;
  fe.crates_on.onchange = () => d.querySelectorAll('.xcrates select').forEach(x => { x.disabled = !fe.crates_on.checked; });
  d.showModal();
  const res = await new Promise(r => d.addEventListener('close', () => r(d.returnValue), { once: true }));
  const f = d.querySelector('form').elements;
  d.remove();
  if (res !== 'ok') return;
  const battles = BT.filter(t => f['bt_' + t.key].checked).map(t => {
    const b = { type: t.key, players: +f['pl_' + t.key].value };
    if (f['ru_' + t.key].value !== '') b.rules = +f['ru_' + t.key].value;
    return b;
  });
  const opts = {
    entry: store.entry, name: f.name.value, author: f.author.value, description: f.description.value,
    id: saved.id || '', battles, music: f.music.value === '' ? null : +f.music.value,
    crates: f.crates_on.checked ? [0, 1, 2, 3, 4, 5].map(i => [+f['cn_' + i].value, +f['cm_' + i].value]) : null,
    loadingClear: f.loading_clear.checked,
    songClear: f.song_clear.checked,
  };
  const file = f.loading.files && f.loading.files[0];
  if (file) opts.loading = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(file); });
  const song = f.song.files && f.song.files[0];
  if (song && song.size > 24 * 1024 * 1024) { store.say('EXPORT ERROR: the song is ' + Math.round(song.size / 1048576) + ' MB, at most 24 MB'); return; }
  if (song) opts.song = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(song); });
  localStorage.setItem('tbmapName:' + store.entry, opts.name);
  localStorage.setItem('tbmapAuthor', opts.author);
  store.say('exporting .tbmap…');
  try {
    const r = await api.exportTbmap(opts);
    store.say('✓ ' + r.path + ' (' + Math.round(r.bytes / 1024) + ' KB, format ' + r.manifest.format + ')'
      + (r.copied ? '\ncopied to the game: ' + r.copied : '\nput it in the maps folder next to the PC game')
      + (r.warnings || []).map(w => '\nnote: ' + w).join(''));
  } catch (e) { store.say('EXPORT ERROR: ' + e.message); }
}
