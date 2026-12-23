// The rules of a battle on this map, in the Rules section: its goals and special events in words (script.js), and new
// ones made from templates (script_edit.js). In a story mission the alliances too.
import { store } from './store.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as MS from './script.js';
import * as SE from './script_edit.js';
import { chooseHidden, hiddenPicture } from './hiddenpicker.js';
import { setSpots } from './spots.js';
import { count as teamCount } from './teams.js';
import { isTeamHouse, unitName } from './names.js';

const $ = id => document.getElementById(id);

// ---- mission script: alliances, then the rules in words (script.js) ----
let rawOpen = false, restOpen = false;

// the object the engine takes for a place of the script: the nearest one, however far (ENG 800abd20)
function nearestObject(x, z) {
  let best = null, bd = Infinity;
  for (const it of It.items()) {
    if (it.k !== 'in') continue;
    const d = Math.hypot(it.x - x, it.z - z);
    if (d < bd) { bd = d; best = it; }
  }
  if (!best) return null;
  let label = 'the ' + best.lbl.charAt(0).toLowerCase() + best.lbl.slice(1);
  if (isTeamHouse(best.raw)) {
    const o = It.owner(best);
    label = !o || o.base.i !== best.i ? 'a house without a team' : basesDealt() ? 'house ' + (o.team + 1) : `Team ${o.team + 1}'s house`;
  }
  return { label, at: { x: best.x, z: best.z }, far: bd > 24 ? Math.round(bd / 8) : 0 };
}

// a Death Match and Domination deal the bases out anew at each battle (ENG 80071078), unless the map has them "As
// numbered" (Teams): there a base has only a number
const basesDealt = () => !!store.msn && (store.msn.mode === 1 || store.msn.mode === 3) && store.ed.teams.starts !== 'fixed';

// what the rules say, in words; plain: only to be read
export function words(plain) {
  const msn = store.msn;
  return MS.describe(store.script(), {
    plain, units: store.cat.s6Names.map(unitName), battle: msn.mode >= 1 && msn.mode <= 4, mode: msn.mode, mission: store.mission(),
    teams: teamCount(), nearest: nearestObject, send: unitsToSend(), weapon: k => (It.hiddenWeapon(k) || '').replace(/^What/, 'what'),
  });
}

export function render() {
  const A = $('lv-almx'), R = $('lv-msrec'), B = $('lv-msbattle');
  setSpots(null);
  if (asking && asking.script !== scriptKey()) P.stop();     // another level or battle: its places mean nothing here
  if (!store.msn || !store.msn.model) {
    A.innerHTML = R.innerHTML = B.innerHTML = '';
    R.innerHTML = `<div class="hint">${store.msn ? 'No battle can be played on this map.' : 'Loading the rules…'}</div>`;
    return;
  }
  $('lv-allies').style.display = store.msn.mode >= 1 && store.msn.mode <= 4 ? 'none' : '';   // a battle's: in Teams
  renderAlliances(A);
  const msn = store.msn, m = store.script();
  B.innerHTML = msn.battles.length < 2 ? `<span class="hint">${MS.BATTLE_NAMES[msn.battles[0].name]}</span>`
    : '<label for="ms-battle">Rules of</label><select id="ms-battle">' + msn.battles.map(b =>
      `<option value="${b.mode}"${b.mode === msn.mode ? ' selected' : ''}>${MS.BATTLE_NAMES[b.name]}</option>`).join('') + '</select>';
  const sel = B.querySelector('select');
  if (sel) sel.onchange = () => store.loadMission(+sel.value);

  const d = words();
  const note = n => (n.length ? ` <span class="hint">(${n.join('; ')})</span>` : '');
  const card = (html, cls = '') => `<div class="ms-card ${cls}">${html}</div>`;
  const tools = (ri, copy = true) => `<span class="ms-tools">${copy ? `<button data-copy="${ri}" title="Copy" aria-label="Copy">⧉</button>` : ''}`
    + `<button data-remove="${ri}" title="Delete" aria-label="Delete">✕</button></span>`;
  const goals = d.goals.map(g => card(`${tools(g.ri)}<b class="ms-${g.kind}">${g.title}</b>${g.when.length ? ' when ' + g.when.join(' and ') : ''}${note(g.notes)}`));
  const rules = d.rules.map(r => card(`${tools(r.ri)}<span class="ms-n">${r.n + 1}</span> <b class="ms-when">${r.when.length ? 'When' : 'At once'}</b> ${r.when.join(' and ')}`
    + `<br><b class="ms-when">Then</b> ${r.then.join(', ') || 'nothing'}${note(r.notes)}`));
  const dealt = basesDealt()
    ? '<div class="hint">In this type of battle the game draws who starts where each time: house 1 is not always Team 1\'s. Teams, Who starts where, changes it.</div>' : '';
  const box = (title, note, html) => `<div class="box"><h3>${title}</h3>${note ? `<p class="hint">${note}</p>` : ''}${html}</div>`;
  const zones = d.effects.map(x => card(tools(x.ri, false) + x.text)).join('');
  R.innerHTML = box('Goals', goals.length ? '' : 'None added: the usual ones of this battle count.', dealt + goals.join('') + addGoal())
    + box('Special events', rules.length ? '' : 'None. For example: when something is destroyed, crates start to fall.', rules.join('') + addRule())
    + box('Zones that hurt or freeze', '', zones + addZone())
    + `<details${restOpen ? ' open' : ''} id="ms-rest"><summary>Time limit and everything else</summary>${d.setup.map(x => card(x)).join('')}
      <details id="lv-msraw"${rawOpen ? ' open' : ''}><summary>For experts: every number of the file (${m.records.length} records)</summary><div></div></details></details>`;
  R.querySelectorAll('.ms-weapon').forEach(b => b.prepend(hiddenPicture(weaponAt(b))));
  $('ms-rest').ontoggle = e => { if (e.target.id === 'ms-rest') restOpen = e.target.open; };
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
  if (!asking) return `<div class="ms-add">${html} <button type="button" class="pill" data-make="${kind}">Add</button></div>`;
  if (asking.kind !== kind) return '';
  return `<div class="ms-add ms-ask">Click on the map: ${asking.text} ${asking.done ? '<button class="pill" data-done>Done</button>' : ''}<button class="pill" data-cancel>Cancel</button></div>`;
}
const addGoal = () => addRow('goal', choices('goal', SE.GOALS));
const addZone = () => addRow('zone', choices('zone', SE.ZONES));
function addRule() {
  const units = unitsToSend();
  if (!units.length && chosen.then === 'units') chosen.then = 'crate';
  if (!units.includes(chosen.unit)) chosen.unit = units[0];
  const names = Object.fromEntries(units.map(u => [u, { label: unitName(store.cat.s6Names[u]) || 'unit ' + u }]));
  return addRow('rule', `When ${choices('when', SE.WHEN)} then ${choices('then', SE.THEN, t => t.units && !units.length)}`
    + (chosen.then === 'units' ? choices('unit', names) : ''))
    + (units.length || asking ? '' : '<div class="hint">Sending in units works only in missions and Capture, with a unit of that type already placed on the map: elsewhere they would join Team 1.</div>');
}

// asks for a template's places one by one, then adds it to the script as one step to undo
function addTemplate(kind) {
  const t = kind === 'goal' ? SE.GOALS[chosen.goal] : kind === 'zone' ? SE.ZONES[chosen.zone] : SE.ruleFrom(chosen.when, chosen.then);
  const places = [], script = scriptKey();
  const finish = () => {
    asking = null;
    changeScript(m => t.make(m, places, { battle: store.msn.mode >= 1 && store.msn.mode <= 4, teams: teamCount(), unit: chosen.unit,
      kind: It.hiddenWeapon(0) ? 0 : 2 }));      // the map's own weapon; without one, what 1 crate builds
  };
  const cancel = () => { asking = null; render(); };
  const next = () => {
    const step = t.places[Math.min(places.length, t.places.length - 1)];
    if (!step || (places.length >= t.places.length && !step.many)) { finish(); return; }
    asking = { kind, script, text: step.say + (step.many ? ` (${places.length} so far)` : ''),
      done: step.many && places.length ? () => { P.finish(); finish(); } : null };
    render();
    const say = step.say.charAt(0).toUpperCase() + step.say.slice(1);
    P.arm({ label: say, how: 'Click it on the map.', once: true, stopped: cancel, ghost: [{ dx: 0, dz: 0, square: step.object ? 0.6 : 2, col: '#ffc061' }], put: (wx, wz) => {
      const near = step.object && nearestObject(wx, wz);
      if (step.object && (!near || near.far)) store.say('Nothing there. Click on an object.');
      else if (near && places.some(p => p.x === near.at.x && p.z === near.at.z)) store.say(near.label + ' is already chosen.');
      else {
        places.push(near ? near.at : { x: wx, z: wz });
      }
      next();
    } });
  };
  next();
}

// a change that can be refused (no room, still in use): then nothing changes, and the page says why
function changeScript(fn) {
  const m = JSON.parse(JSON.stringify(store.script()));
  try { fn(m); } catch (e) { store.say('⚠ ' + e.message); render(); return; }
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

// what is in the crate a rule drops
const weaponAt = b => b.dataset.weapon.split('.').reduce((o, k) => o[k], store.script());
async function pickWeapon(b) {
  const path = b.dataset.weapon, script = scriptKey(), was = weaponAt(b);
  const kind = await chooseHidden('What is in this crate?', null, was);
  if (kind !== null && kind !== was && script === scriptKey()) store.editScript('model', m => MS.setAt(m, path, kind));
  const again = $('lv-msrec').querySelector(`[data-weapon="${path}"]`);
  if (again) again.focus();
}

// the script's fields and places: one set of listeners for whatever render() shows
export function wire() {
  const R = $('lv-msrec');
  R.addEventListener('change', e => {
    const { p, f } = e.target.dataset;
    if (!p) return;
    let ok = true;
    store.editScript('model', m => { ok = MS.setValue(m, p, f, e.target.value); });
    if (!ok) store.say('That value can’t be used here.');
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
    render();
  });
  R.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) {
      const { make, copy, remove } = b.dataset;
      if (b.dataset.weapon) pickWeapon(b);
      else if (make) addTemplate(make);
      else if (copy) changeScript(m => SE.copyRecord(m, +copy));
      else if (remove) changeScript(m => (m.records[remove].t === 3 ? SE.removeZone : SE.removeRecord)(m, +remove));
      else if ('done' in b.dataset) asking.done();
      else if ('cancel' in b.dataset) P.stop();
      return;
    }
    const s = e.target.closest('.ms-spot');
    if (!s || !s.dataset.move) return;
    P.arm({ label: 'New place for ' + s.textContent, how: 'Click its new place on the map.', once: true, ghost: [{ dx: 0, dz: 0, square: 0.6, col: '#ffc061' }],
      put: (wx, wz) => { store.editScript('model', m => MS.moveTo(m, s.dataset.move, wx, wz)); } });
  });
}
