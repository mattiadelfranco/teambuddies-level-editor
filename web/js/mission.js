// The rules of a battle on this map, in the Rules section: its goals and special events in words (script.js), new goals
// from templates (script_edit.js) and new events a step at a time (eventguide.js). In a story mission the alliances too.
import { store } from './store.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as MS from './script.js';
import * as SE from './script_edit.js';
import * as GUIDE from './eventguide.js';
import * as ZC from './zonecard.js';
import { basesDealt, chooseObject, chooseZone, objectAt, zoneOf } from './ruleobjects.js';
import { catalogPicture } from './catalog.js';
import { chooseHidden, hiddenPicture } from './hiddenpicker.js';
import { setSpots } from './spots.js';
import { count as teamCount } from './teams.js';
import { unitName } from './names.js';

const $ = id => document.getElementById(id);

// ---- mission script: alliances, then the rules in words (script.js) ----
let rawOpen = false, restOpen = false;

// what the rules say, in words; plain: only to be read
export function words(plain, script = store.script()) {
  const msn = store.msn;
  return MS.describe(script, {
    plain, units: store.cat.s6Names.map(unitName), battle: msn.mode >= 1 && msn.mode <= 4, mode: msn.mode, mission: store.mission(),
    teams: teamCount(), nearest: (x, z) => objectAt(MS.toObject(x, z)), zone: zoneOf, send: unitsToSend(), weapon: k => (It.hiddenWeapon(k) || '').replace(/^What/, 'what'),
  });
}

export function render() {
  const A = $('lv-almx'), R = $('lv-msrec'), B = $('lv-msbattle');
  GUIDE.check(scriptKey());
  setSpots(GUIDE.spots());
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
  const rules = d.rules.filter(r => !r.part).map(r => card(`${tools(r.ri)}<span class="ms-n" data-rule="${r.n}">${r.no}</span> <b class="ms-when">${r.when.length ? 'When' : 'At once'}</b> ${r.when.join(' and ')}`
    + `${r.when.some(w => w.includes('ms-objs')) ? '' : '<br>'}<b class="ms-when">Then</b> ${r.then.join(', ') || 'nothing'}${note(r.notes)}`));
  const dealt = basesDealt()
    ? '<div class="hint">In this type of battle the game draws who starts where each time: house 1 is not always Team 1\'s. Teams, Who starts where, changes it.</div>' : '';
  const box = (title, note, html) => `<div class="box"><h3>${title}</h3>${note ? `<p class="hint">${note}</p>` : ''}${html}</div>`;
  const zones = d.effects.map(x => card(tools(x.ri, false) + x.text)).join('');
  R.innerHTML = box('Goals', goals.length ? '' : 'None added: the usual ones of this battle count.', dealt + goals.join('') + addGoal())
    + box('Special events', rules.length || GUIDE.open() ? '' : 'None. For example: when a house is destroyed, a black crate falls.', rules.join('') + (GUIDE.open() ? GUIDE.html() : '<button type="button" class="add" data-new-event>+ New event</button>'))
    + box('Zones that hurt or freeze', '', zones + addZone())
    + `<details${restOpen ? ' open' : ''} id="ms-rest"><summary>Time limit and everything else</summary>${d.setup.map(x => card(x)).join('')}
      <details id="lv-msraw"${rawOpen ? ' open' : ''}><summary>For experts: every number of the file (${m.records.length} records)</summary><div></div></details></details>`;
  R.querySelectorAll('.ms-weapon[data-weapon]').forEach(b => b.prepend(hiddenPicture(weaponAt(b))));
  R.querySelectorAll('[data-pic]').forEach(b => {
    const im = Object.assign(new Image(), { alt: '', className: 'ms-pic' });
    b.prepend(im);
    catalogPicture('in', +b.dataset.pic).then(u => { if (u) im.src = u; else im.remove(); }).catch(() => im.remove());
  });
  GUIDE.wire(R);
  $('ms-rest').ontoggle = e => { if (e.target.id === 'ms-rest') restOpen = e.target.open; };
  const raw = $('lv-msraw');
  const fill = () => { raw.querySelector('div').innerHTML = rawOpen ? rawRecords(m) : ''; };
  fill();
  raw.ontoggle = () => { if (raw.open !== rawOpen) { rawOpen = raw.open; fill(); } };
}

// ---- goals and rules from templates (script_edit.js) ----
const chosen = { goal: 'destroy', zone: 'hurts' };
let asking = null;      // a template waiting for its places: {script, text, done: for a list of places, its "Done"}
const scriptKey = () => store.entry + '/' + (store.msn && store.msn.mode);
const unitsToSend = () => SE.unitsToSend(store.msn.mode, store.ed.s6.records.map(r => r[0]));

const choices = (key, list) => `<select data-add="${key}">` + Object.entries(list).map(([k, v]) =>
  `<option value="${k}"${chosen[key] === k ? ' selected' : ''}>${v.label}</option>`).join('') + '</select>';
function addRow(kind, html) {
  if (!asking) return `<div class="ms-add">${html} <button type="button" class="pill" data-make="${kind}">Add</button></div>`;
  if (asking.kind !== kind) return '';
  return `<div class="ms-add ms-ask">Click on the map: ${asking.text} ${asking.done ? '<button class="pill" data-done>Done</button>' : ''}<button class="pill" data-cancel>Cancel</button></div>`;
}
const addGoal = () => addRow('goal', choices('goal', SE.GOALS));
const addZone = () => addRow('zone', choices('zone', SE.ZONES));

// "New event": the steps are eventguide.js's
function newEvent() {
  P.stop();
  GUIDE.start({ key: scriptKey, render, units: unitsToSend, add: addEvent, words: (e, whole) => {
    const m = JSON.parse(JSON.stringify(store.script()));
    try { SE.addEvent(m, whole ? e : { ...e, then: 'crate', at: { x: 0, z: 0 } }); } catch (x) { return '⚠ ' + x.message; }
    const r = words(true, m).rules.pop();
    return `<b class="ms-when">When</b> ${r.when.join(' and ')}${whole ? `<br><b class="ms-when">then</b> ${r.then.join(', ')}` : '…'}`;
  } });
  $('lv-msrec').querySelector('.ev').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
const FOR_A_WHILE = 10 * 60 * ZC.TICKS;
function addEvent(e) {
  store.beginGesture();      // one step to undo
  const n = store.script().records.length;
  changeScript(m => SE.addEvent(m, e));
  let more = '';
  if (e.then === 'zone' && store.script().records.length > n) {
    // a zone that a rule starts needs a time to stop at, or nothing falls (docs/FORMATS.md, "Crate zones")
    const row = store.ed.zcfg[e.zoneAt] || ZC.GAME_DEFAULT;
    if ([0, 1].some(k => ZC.isOn(row, k) && row[4 + k] < 0)) {
      store.apply(({ ed }) => {
        for (let i = 0; i <= e.zoneAt; i++) if (!ed.zcfg[i]) ed.zcfg[i] = ZC.GAME_DEFAULT.slice();
        for (const k of [0, 1]) if (ed.zcfg[e.zoneAt][4 + k] < 0) ed.zcfg[e.zoneAt][4 + k] = FOR_A_WHILE;
        ed.zcfgTouched = true;
      });
      more = ' Its crates stop 10 minutes after they start: the zone\'s card, on the map, changes it.';
    }
  }
  store.endGesture();
  if (store.script().records.length === n) return;
  store.say('The event is added.' + more, 'undo');
  const all = $('lv-msrec').querySelectorAll('[data-rule]'), at = all[all.length - 1];
  if (at) { at.parentElement.scrollIntoView({ block: 'center' }); at.parentElement.classList.add('flash'); }
}

// asks for a template's places one by one, then adds it to the script as one step to undo
function addTemplate(kind) {
  const t = kind === 'goal' ? SE.GOALS[chosen.goal] : SE.ZONES[chosen.zone];
  const places = [], script = scriptKey();
  const finish = () => {
    asking = null;
    changeScript(m => t.make(m, places, { battle: store.msn.mode >= 1 && store.msn.mode <= 4, teams: teamCount() }));
  };
  const cancel = () => { asking = null; render(); };
  const next = () => {
    const step = t.places[Math.min(places.length, t.places.length - 1)];
    if (!step || (places.length >= t.places.length && !step.many)) { finish(); return; }
    asking = { kind, script, text: step.say + (step.many ? ` (${places.length} so far)` : ''),
      done: step.many && places.length ? () => { P.finish(); finish(); } : null };
    render();
    const say = step.say.charAt(0).toUpperCase() + step.say.slice(1), put = p => { places.push(p); next(); };
    if (step.object) chooseObject({ label: say, stopped: cancel, had: () => places, put });
    else P.arm({ label: say, how: 'Click it on the map.', once: true, stopped: cancel, ghost: [{ dx: 0, dz: 0, square: 2, col: '#ffc061' }], put: (x, z) => put({ x, z }) });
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

// another object, or crate zone, for a place of the script
function chooseAgain(path) {
  const [, ri, list, k] = path.split('.'), rule = store.script().records[ri], put = place => store.editScript('model', m => MS.setAt(m, path, place));
  if (list === 'zones') { chooseZone({ label: 'Another crate zone', put }); return; }
  const whole = Object.values(MS.counted(store.script())).find(g => g.objs.some(o => o.ri === +ri));      // not one its event has already
  chooseObject({ label: 'Another object', put, had: () => (whole ? whole.objs.map(o => o.at) : rule[list]) });
}
// one more object for an event: to: 'counter:its number' or 'rule:its record', one that is about a single object
function chooseMore(to) {
  const [what, n] = to.split(':'), had = () => (what === 'rule' ? store.script().records[n].objs : MS.counted(store.script())[n].objs.map(o => o.at));
  chooseObject({ label: 'One more object', had, put: place => changeScript(m => (what === 'rule' ? SE.addToRule : SE.addToCount)(m, +n, place)) });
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
    setSpots(s ? JSON.parse(s.dataset.spot) : GUIDE.spots());
  };
  R.addEventListener('mouseover', show);
  R.addEventListener('focusin', show);
  R.addEventListener('mouseleave', () => setSpots(GUIDE.spots()));
  R.addEventListener('change', e => {
    const { add } = e.target.dataset;
    if (!add) return;
    chosen[add] = e.target.value;
    render();
  });
  R.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b) {
      const { make, copy, remove } = b.dataset;
      if (b.dataset.weapon) pickWeapon(b);
      else if ('newEvent' in b.dataset) newEvent();
      else if (b.dataset.object) chooseAgain(b.dataset.object);
      else if (b.dataset.more) chooseMore(b.dataset.more);
      else if (b.dataset.out) { const [a, k] = b.dataset.out.split('.'); changeScript(m => SE.takeFromCount(m, +a, +k)); }
      else if (make) addTemplate(make);
      else if (copy) changeScript(m => SE.copyRecord(m, +copy));
      else if (remove) changeScript(m => (m.records[remove].t === 3 ? SE.removeZone : SE.removeWhole)(m, +remove));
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
