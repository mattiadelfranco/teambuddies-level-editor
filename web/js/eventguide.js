// "New event", in the Rules section: asks one thing at a time (what has to happen, to which objects or where, what happens
// then, where) and adds the event at the end (script_edit.js addEvent). Nothing changes until then.
import { store } from './store.js';
import * as It from './items.js';
import * as P from './placing.js';
import * as SE from './script_edit.js';
import { objectSpot, parseTime, timeText } from './script.js';
import { chooseObject, chooseZone, objectAt, zoneOf } from './ruleobjects.js';
import { chooseHidden, hiddenPicture } from './hiddenpicker.js';
import { levelModelThumb, globalThumb } from './thumbs.js';
import { crateIcon } from './zonecard.js';
import { isTeamHouse, placeName, unitName } from './names.js';

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SIDE = 32;         // of a new zone to enter, canvas world: 4 tiles
const pic = body => `<svg viewBox="0 0 48 48" aria-hidden="true">${body}</svg>`;
const PLACE = pic('<rect x="7" y="20" width="34" height="20" rx="3" fill="#7ee04a44" stroke="#7ee04a" stroke-width="3"/><circle cx="24" cy="11" r="5" fill="#ecedf0"/><path d="M16 32c0-9 3-13 8-13s8 4 8 13z" fill="#ecedf0"/>');
const CLOCK = pic('<circle cx="24" cy="24" r="17" fill="#0f1014" stroke="#ecedf0" stroke-width="3.5"/><path d="M24 13v11l8 5" fill="none" stroke="#ecc248" stroke-width="3.5" stroke-linecap="round"/>');
const WHEN = {
  destroyed: ['Something is destroyed', 'One or more houses, trees, anything that breaks'],
  enters: ['Someone enters a place', 'You choose where on the map'],
  time: ['Some time passes', 'From the start of the battle'],
};
const THEN = {
  crate: ['A black crate falls', 'With a weapon, a vehicle or a power-up in it'],
  zone: ['A crate zone starts', 'No crates fall in it before'],
  units: ['Units arrive', 'Animals, baddies and other units'],
};

let e = null, ctx = null, step = 0;      // the event so far; ctx: {render, words(event), add(event), units()}: mission.js
export const open = () => !!e;
export function start(c) {
  ctx = c;
  e = { key: c.key(), objects: [], need: 0, time: 60000, kind: It.hiddenWeapon(0) ? 0 : 2, count: 1 };
  step = 0;
  go(0);
}
export function close() { if (!e) return; e = null; P.stop(); if (ctx) ctx.render(); }
export function check(key) { if (e && e.key !== key) { e = null; P.stop(); } }      // another level or battle: its places mean nothing here

const units = () => ctx.units();
const ready = [
  () => !!e.when,
  () => (e.when === 'destroyed' ? e.objects.length > 0 : e.when === 'enters' ? !!e.zone : e.time > 0),
  () => !!e.then,
  () => (e.then === 'zone' ? !!e.crates : !!e.at),
];
function go(n) {
  P.stop();
  step = n;
  ctx.render();
  const box = document.querySelector('.ev');
  if (box) box.scrollIntoView({ block: 'nearest' });
  if (step === 1 && !ready[1]() || step === 3 && !ready[3]()) ask();      // what the step wants is on the map: asked at once
}

// what the step now shown wants from the map
function ask() {
  const again = () => { if (e) ctx.render(); };
  if (step === 1 && e.when === 'destroyed') {
    chooseObject({ label: 'What has to be destroyed?', how: 'Click one object, or more. Then Done.', many: true, had: () => e.objects, stopped: again,
      put: place => { const all = e.need === e.objects.length; e.objects.push(place); if (all) e.need = e.objects.length; again(); } });
  } else if (step === 1 && e.when === 'enters') {
    P.arm({ alone: true, label: 'Where do they have to go?', how: 'Click the middle of the place on the map.', once: true, stopped: again, ghost: [{ dx: 0, dz: 0, square: SIDE / 16, col: '#7ee04a' }],
      put: (x, z) => { e.zone = { x, z }; again(); } });
  } else if (step === 3 && e.then === 'zone') chooseZone({ label: 'Which crate zone starts?', stopped: again, put: (place, i) => { e.crates = place; e.zoneAt = i; again(); } });
  else if (step === 3) {
    P.arm({ alone: true, label: e.then === 'crate' ? 'Where does the crate fall?' : 'Where do they arrive?', how: 'Click the place on the map.', once: true, stopped: again,
      ghost: [{ dx: 0, dz: 0, square: 0.6, col: '#ffc061' }], put: (x, z) => { e.at = { x, z }; again(); } });
  }
  ctx.render();
}

// what the event is about, ringed on the map while it is made
export function spots() {
  if (!e) return null;
  const out = [];
  if (e.when === 'destroyed') out.push(...e.objects.map(p => { const o = objectAt(p); return o ? o.at : objectSpot(...p); }));
  if (e.when === 'enters' && e.zone) out.push({ x: e.zone.x - SIDE / 2, z: e.zone.z - SIDE / 2, w: SIDE, h: SIDE });
  if (e.then === 'zone' && e.crates) out.push(zoneOf({ zones: [e.crates] }, 0).at); else if (e.then && e.then !== 'zone' && e.at) out.push(e.at);
  return out.length ? out : null;
}

const card = (key, k, [name, text], off) => `<button type="button" class="ev-choice${e[key] === k ? ' on' : ''}" data-ev-${key}="${k}"${off ? ' disabled' : ''}><span class="ev-pic" data-ev-pic="${k}"></span><b>${name}</b><small>${text}</small></button>`;
const where = p => placeName(p.x / 8, p.z / 8).toLowerCase();
const onMap = (done, text, first, change) => `<div class="ev-map">${done ? `<span>✓ ${esc(text)}</span>` : ''}${P.armed ? `<b class="ev-now">${done ? '' : 'Click on the map.'}</b>`
  : `<button type="button" class="pill${done ? '' : ' main'}" data-ev-ask>${done ? change : first}</button>`}</div>`;
function body() {
  if (step === 0) return `<div class="ev-choices">${Object.entries(WHEN).map(([k, v]) => card('when', k, v)).join('')}</div>`;
  if (step === 1 && e.when === 'destroyed') {
    const n = e.objects.length;
    return `<p class="hint">Point at the map: what you can choose lights up, with its name. Click it.</p>
      <div class="ms-objs">${e.objects.map((p, k) => { const o = objectAt(p), name = o.label.replace(/^the /, ''); return `<span class="ms-obj"><span class="ms-spot" data-pic="${o.i}" data-spot='${JSON.stringify([o.at])}'>${esc(name)}</span><button type="button" class="ms-out" data-ev-out="${k}" title="Take it out" aria-label="Take ${esc(name)} out">✕</button></span>`; }).join('')}</div>
      ${P.armed ? '' : `<button type="button" class="pill${n ? '' : ' main'}" data-ev-ask>${n ? '+ Choose more' : 'Choose on the map'}</button>`}
      ${n > 1 ? `<div class="field ev-need"><label for="ev-need">How many of them</label><select id="ev-need">${e.objects.map((_, k) => `<option value="${k + 1}"${k + 1 === e.need ? ' selected' : ''}>${k + 1 === n ? 'All ' + n : k ? 'Any ' + (k + 1) : 'Any one'}</option>`).join('')}</select></div>` : ''}`;
  }
  if (step === 1 && e.when === 'enters') return '<p class="hint">Any buddy who walks in sets it off. Nothing is drawn on the ground: put something there to show the place.</p>' + onMap(!!e.zone, e.zone && `The place: ${where(e.zone)}`, 'Choose the place', 'Change the place');
  if (step === 1) return `<div class="field"><label for="ev-time">Time</label><input type="text" id="ev-time" value="${timeText(e.time)}" size="6"> <small>minutes:seconds</small></div>`;
  if (step === 2) {
    const can = units().length > 0;
    return `<div class="ev-choices">${Object.entries(THEN).map(([k, v]) => card('then', k, v, k === 'units' && !can)).join('')}</div>
      ${can ? '' : '<p class="hint"><b>Units arrive</b> works only in missions and in Capture, with a unit of that kind already on the map (add one in Things): elsewhere they would join Team 1.</p>'}`;
  }
  if (e.then === 'crate') return `<div class="field"><label>In the crate</label><button type="button" class="ms-weapon" data-ev-kind>${esc(It.hiddenWeapon(e.kind) || 'Choose')}</button></div>` + onMap(!!e.at, e.at && `It falls: ${where(e.at)}`, 'Choose where it falls', 'Change the place');
  if (e.then === 'zone') return onMap(!!e.crates, e.crates && zoneOf({ zones: [e.crates] }, 0).label, 'Choose the crate zone', 'Choose another');
  return `<div class="field"><label for="ev-unit">Which units</label><select id="ev-unit">${units().map(u => `<option value="${u}"${u === e.unit ? ' selected' : ''}>${esc(unitName(store.cat.s6Names[u]))}</option>`).join('')}</select></div>
    <div class="field"><label for="ev-count">How many</label><input type="number" id="ev-count" min="1" max="8" value="${e.count}"></div>` + onMap(!!e.at, e.at && `They arrive: ${where(e.at)}`, 'Choose where they arrive', 'Change the place');
}
const TITLES = () => ['What has to happen?', { destroyed: 'What has to be destroyed?', enters: 'Where do they have to go?', time: 'After how long?' }[e.when], 'What happens then?',
  { crate: 'Which crate, and where?', zone: 'Which crate zone starts?', units: 'Which units, and where?' }[e.then]];

export function html() {
  if (!e) return '';
  if (e.then === 'units' && !units().includes(e.unit)) e.unit = units()[0];
  const last = step === 3, ok = ready[step](), said = step > 1 ? ctx.words(e, ready[3]() && step === 3) : '';
  return `<div class="ev"><header><b>New event</b><span class="hint">Step ${step + 1} of 4</span><button type="button" class="round" data-ev-close aria-label="Cancel" title="Cancel">✕</button></header>
    <div class="ev-bar">${[0, 1, 2, 3].map(k => `<i class="${k <= step ? 'on' : ''}"></i>`).join('')}</div>
    ${said ? `<p class="ev-said">${said}</p>` : ''}<h4>${TITLES()[step]}</h4>${body()}
    <footer>${step ? '<button type="button" class="pill" data-ev-back>Back</button>' : ''}
    ${step === 1 || last ? `<button type="button" class="pill main" data-ev-next${ok ? '' : ' disabled'}>${last ? 'Add the event' : 'Next'}</button>` : ''}</footer></div>`;
}

// the pictures of html(), once it is on the page, and what its buttons do
export function wire(root) {
  const box = root.querySelector('.ev');
  if (!box) return;
  const on = (sel, ev, fn) => box.querySelectorAll(sel).forEach(b => b.addEventListener(ev, () => fn(b)));
  box.querySelectorAll('[data-ev-pic]').forEach(s => {
    const k = s.dataset.evPic, put = u => { if (u) s.innerHTML = `<img alt="" src="${u}">`; };
    if (k === 'destroyed') { const h = store.lvl.models.find(isTeamHouse); if (h) levelModelThumb(store.entry, h).then(put).catch(() => {}); } else if (k === 'units') {
      const d = (store.cat.s6Models || {})[units()[0] === undefined ? 0 : units()[0]];
      if (d) globalThumb(String(d)).then(put).catch(() => {});
    } else s.innerHTML = { enters: PLACE, time: CLOCK, crate: crateIcon(2, 40), zone: crateIcon(0, 40) }[k];
  });
  const kind = box.querySelector('[data-ev-kind]');
  if (kind) {
    kind.prepend(hiddenPicture(e.kind));
    kind.onclick = async () => { const mine = e, k = await chooseHidden('What is in this crate?', null, e.kind); if (k !== null && e === mine) { e.kind = k; ctx.render(); } };
  }
  on('[data-ev-when]', 'click', b => { if (e.when !== b.dataset.evWhen) { e.when = b.dataset.evWhen; } go(1); });
  on('[data-ev-then]', 'click', b => { if (e.then !== b.dataset.evThen) { e.then = b.dataset.evThen; e.at = null; } go(3); });
  on('[data-ev-out]', 'click', b => { e.objects.splice(+b.dataset.evOut, 1); e.need = Math.min(e.need, e.objects.length); ctx.render(); });
  on('[data-ev-ask]', 'click', ask);
  on('[data-ev-close]', 'click', close);
  on('[data-ev-back]', 'click', () => go(step - 1));
  on('[data-ev-next]', 'click', () => {
    if (step < 3) { go(step + 1); return; }
    const made = e;
    e = null;
    P.stop();
    ctx.add(made);
  });
  on('#ev-need', 'change', s => { e.need = +s.value; ctx.render(); });
  on('#ev-unit', 'change', s => { e.unit = +s.value; ctx.render(); });
  on('#ev-count', 'change', s => { e.count = Math.max(1, Math.min(8, Math.round(+s.value) || 1)); ctx.render(); });
  on('#ev-time', 'change', s => { const t = parseTime(s.value); if (t > 0) e.time = t; else store.say('Write the time as minutes:seconds, like 1:30.'); s.value = timeText(e.time); });
}
