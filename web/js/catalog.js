// The Things section: everything that can be put on the map, with its picture, and what each click on one arms
// (placing.js). Pictures come from thumbs.js (WebGL renders of the real models).
import { cfg } from './api.js';
import { room, EXTENDED } from './limits.js';
import { store } from './store.js';
import * as It from './items.js';
import * as TH from './thumbs.js';
import * as ST from './statics.js';
import * as P from './placing.js';
import * as T from './teams.js';
import { api } from './api.js';
import { crateIcon, PRESETS } from './zonecard.js';
import { isFlagPole, isTeamHouse, modelName, unitName } from './names.js';
import { look } from './hdmodels.js';
import { standIn } from './ownmodels.js';
import { snapped } from './grid.js';
import * as SC from './scene.js';
import { map } from './size.js';

const $ = id => document.getElementById(id);

// Units of one story mission: the game gives them a special way in there. On another map they appear with no context,
// often invisible, while what they do on contact still works (the bomb dogs kill who walks over them).
export const RISKY = {
  30: 'Nursery Crimes', 35: 'Rong Bros and Inflammable Cannibals', 44: 'Sub Zero Hero', 49: 'Bow Wow Kapow', 50: 'the tutorial',
};
// Kung Fu and the first five Super Buddies: the game never puts one that a level names on the map, whatever the battle.
// A map that has one already keeps it.
export const NEVER_COMES = new Set([2, 36, 37, 38, 39, 40]);
const odd = i => RISKY[i] || !(store.cat.s6Models || {})[i];      // these, and the ones with no picture ("Dummy 3")

let importModel = null;      // set by main.js -> view3d.importModel
export function setImportHook(fn) { importModel = fn; }

const svg = body => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">${body}</svg>`);
const ZONE_PIC = 'data:image/svg+xml,' + encodeURIComponent(crateIcon(0, 40).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
const TUNNEL_PIC = svg('<path d="M8 40V24a16 16 0 0132 0v16z" fill="#c56cf0"/><path d="M15 40V25a9 9 0 0118 0v15z" fill="#1a1022"/>');
const dotPic = col => svg(`<circle cx="24" cy="24" r="13" fill="${col}" stroke="#fff" stroke-width="3"/>`);
const POINT_COL = { fs: '#ffd166', hw: '#7bed9f', pu: '#1dd1a1', fp: '#8c5cf5', hp: '#54a0ff' };

// the picture of an item that is on the map
export async function catalogPicture(k, i) {
  const ed = store.ed, cat = store.cat;
  if (k === 'hm') return TH.ownThumb(ed.scene.placed[i].model);
  if (k === 'in') return modelPicture(ed.inst[i][0], T.coloursOfThings().get(i));
  if (k === 's6') { const d = (cat.s6Models || {})[ed.s6.records[i][0]]; return d ? TH.globalThumb(String(d)) : null; }
  if (k === 'tr') { const d = ST.recordModel(ed.extra[i]); return d ? TH.globalThumb(String(d)) : null; }
  return k === 'cz' ? ZONE_PIC : k === 'tp' ? TUNNEL_PIC : dotPic(k === 'wp' ? It.routeColor(It.wpAt(i)[0]) : POINT_COL[k] || '#fff');
}
// the level a model comes from: this one, or the one it was taken from since the last save
const imported = m => {
  const name = (store.lvl.models[m] || '').toUpperCase(), a = store.ed.addModels.find(q => q.name.toUpperCase() === name);
  return a ? a.from : store.entry;
};

// one of the level's models as it is seen there: as one of the level's own HD models, when it has that look
const modelPicture = (m, team) => {
  const raw = store.lvl.models[m] || '', as = standIn(raw), original = () => TH.levelModelThumb(imported(m), raw, team);
  return as ? TH.ownThumb(as.model).then(u => u || original()) : original();
};

// ---- what the sections' "+ Add" buttons arm ----
const houseOf = () => store.lvl.models.find((n, m) => isTeamHouse(n) && store.ed.inst.some(r => r[0] === m)) || store.lvl.models.find(isTeamHouse);

export function armTeam() {
  if (!T.room()) { store.say(T.FULL()); return; }
  const n = store.ed.s0.length, col = T.COLORS[n % T.COLORS.length], team = T.colourOf(n), house = houseOf(), flag = store.lvl.models.find(isFlagPole);
  P.arm({
    label: `Team ${n + 1}`, how: 'Click the map where it starts. Its house, flag and crates come with it.', once: true, middle: It.padMiddle(),
    img: house ? TH.levelModelThumb(store.entry, house, team) : null,
    ghost: [{ dx: 0, dz: 0, square: It.padHalf(), col }, ...(house ? [{ dx: 3.5, dz: -0.5, model: house, team }] : []), ...(flag ? [{ dx: 1.5, dz: 1.5, model: flag, team }] : [])],
    put: addTeam,
  });
}
export function addTeam(wx, wz) {
  if (!T.room()) return T.FULL();
  store.apply(() => { It.addTeamAt(...snapped(wx, wz, It.padMiddle())); });
  store.say(`Team ${store.ed.s0.length} is on the map.`, 'undo');
}
export function armZone() {
  P.arm({ label: 'Crate zone', how: 'Click the map where crates should fall.', middle: 0, img: ZONE_PIC, ghost: [{ dx: 0, dz: 0, square: 4, col: '#ff9f1a' }], put: addZone });
}
export function addZone(wx, wz) {
  let ok;
  store.apply(() => { ok = It.addZoneAt(wx, wz, PRESETS.Normal); });
  return ok ? null : 'This map has no crate zone to copy the shape of.';
}
export function armTunnel() {
  P.arm({ label: 'Tunnel', how: 'Click where buddies go in. The way out appears next to it: drag it where you want.', img: TUNNEL_PIC,
    ghost: [{ dx: 0, dz: 0, square: 0.5, col: '#c56cf0' }, { dx: 4, dz: 0, square: 0.5, col: '#7f8fa6' }],
    put: (wx, wz) => { store.apply(() => { It.addTeleportPair(wx, wz); store.group = []; }); } });
}
export function armCopy(i) {
  const own = T.ownParts(i), pad = own[0], n = store.ed.s0.length;
  const house = own.find(o => o.k === 'in' && isTeamHouse(o.raw));
  P.arm({ label: `Copy of Team ${i + 1}`, how: 'Click the map where its pad goes.', once: true, middle: It.padMiddle(), img: house ? TH.levelModelThumb(store.entry, house.raw, T.colourOf(n)) : null,
    ghost: own.map(o => ({ dx: (o.x - pad.x) / 8, dz: (o.z - pad.z) / 8, ...(o.k === 'in' ? { model: o.raw, rot: o.rot, team: T.colourOf(n) }
      : { square: o.k === 'cz' ? 4 : It.padHalf(), col: o.k === 'cz' ? '#ff9f1a' : T.COLORS[n % T.COLORS.length] }) })),
    put: (wx, wz) => { let err; store.apply(() => { err = T.copyTeam(i, wx, wz); }); return err; } });
}
export function armPoint(k) {
  const name = It.ONE[k].replace(/^an? /, '');
  P.arm({ label: name.charAt(0).toUpperCase() + name.slice(1), img: dotPic(POINT_COL[k]), ghost: [{ dx: 0, dz: 0, square: 0.35, col: POINT_COL[k] }],
    put: (wx, wz) => { let err; store.apply(() => { err = It.addPoint(k, wx, wz); }); return err; } });
}
// each click is one more point of the route (r; -1: a new one), in the order it is walked; unit: who walks the new one
export function armRoute(r = -1, unit = -1) {
  const col = It.routeColor(r < 0 ? store.ed.pts.s16.length : r);
  P.arm({ label: unit >= 0 ? `Route for: ${unitName(store.cat.s6Names[store.ed.s6.records[unit][0]])}` : r < 0 ? 'New route' : 'Route ' + (r + 1), how: 'Click each point in the order it is walked, then press Stop.', many: true, alone: true,
    img: dotPic(col), ghost: [{ dx: 0, dz: 0, square: 0.3, col }],
    put: (wx, wz) => {
      let got;
      store.apply(s => {
        got = It.addWaypoint(r, wx, wz);
        if (r < 0 && unit >= 0 && typeof got === 'number') s.ed.s6.records[unit][2] = got + 1;
      });
      if (typeof got === 'string') return got;
      r = got;
      return null;
    } });
}

// ---- the things of the catalog ----
// {name, find: more words to find it by, pic(): its picture, same(it): an item of the map that is one of these, arm()}
const thing = (name, group, o) => ({ name, group, ...o });
const put = fn => (wx, wz) => { store.apply(() => { fn(wx, wz); store.group = []; }); };

function sceneryOf() {
  const l = store.lvl;
  return l.models.map((raw, m) => raw && thing(modelName(raw), isTeamHouse(raw) || isFlagPole(raw) ? 'teamparts' : 'scenery', {
    find: raw, pic: () => modelPicture(m), same: it => it.k === 'in' && it.m === m,
    arm() { P.arm({ label: this.name, img: this.pic(), ghost: [{ dx: 0, dz: 0, model: raw }], put: put((x, z) => It.addObject(m, x, z)) }); },
  })).filter(Boolean);
}
// turrets, and the vehicles that wait on the map: the one that follows the toys, then every other
function placedOf() {
  const one = (id, group) => {
    const rec = ST.newRecord(id, 0, 0, 0), dat = String(ST.recordModel(rec)), turret = group === 'turrets';
    return thing(ST.recordName(rec), group, {
      find: turret ? 'turret' : 'vehicle tank', pic: () => TH.globalThumb(dat),
      same: it => it.k === 'tr' && ST.recordId(store.ed.extra[it.i]) === id,
      arm() {
        const why = !store.ed.extra ? 'Turrets and vehicles of this map can’t be changed: its list is not readable.' : ST.tooManyKinds(id);
        if (why) { store.say('⚠ ' + why); return; }
        P.arm({ label: this.name, img: this.pic(), ghost: [{ dx: 0, dz: 0, dat }], team: turret ? 'tr' : null, kind: id,
          put: (x, z) => ST.tooManyKinds(id) || put((a, b) => It.addExtra(id, turret ? P.team.tr : 0, a, b))(x, z) });
      },
    });
  };
  return [...ST.turrets().map(id => one(id, 'turrets')), one(ST.TOYS_TANK, 'vehicles'), ...ST.vehicles().map(id => one(id, 'vehicles'))];
}
function unitsOf() {
  const cat = store.cat;
  return cat.s6Names.map((n, u) => u).filter(u => !NEVER_COMES.has(u)).map(u => {
    const dat = (cat.s6Models || {})[u];
    return thing(unitName(cat.s6Names[u]), odd(u) ? 'odd' : 'units', {
      find: 'unit animal ' + (RISKY[u] || ''), pic: () => (dat ? TH.globalThumb(String(dat)) : Promise.resolve(null)),
      same: it => it.k === 's6' && store.ed.s6.records[it.i][0] === u,
      arm() { P.arm({ label: this.name, img: this.pic(), ghost: [dat ? { dx: 0, dz: 0, dat: String(dat) } : { dx: 0, dz: 0, square: 0.35, col: '#f9ca24' }],
        team: 's6', put: put((x, z) => It.addUnit(u, P.team.s6, x, z)) }); },
    });
  });
}

function importThing(src, name, tpl) {
  return thing(modelName(name), 'maps', {
    find: name, pic: () => TH.levelModelThumb(src, name), same: () => false,
    arm() {
      if (importModel) importModel(src, name);
      P.arm({ label: this.name, img: this.pic(), ghost: [{ dx: 0, dz: 0, model: name, from: src }], put: put((wx, wz) => {
        const l = store.lvl;
        let m = l.models.findIndex(n => (n || '').toUpperCase() === name.toUpperCase());
        if (m < 0) {
          l.models.push(name);
          store.ed.addModels.push({ from: src, name });
          m = l.models.length - 1;
        }
        const t = tpl || [0, 0, 0, 0, ST.defaultProfile(name), 0, 0];
        store.ed.inst.push([m, Math.round(wx), Math.round(It.heightAt(wx / 8, wz / 8) * 8), Math.round(8 * map.n - wz), t[4], t[5], t[6]]);
        store.sel = { k: 'in', i: store.ed.inst.length - 1 };
      }) });
    },
  });
}

// ---- the page ----
const CHIPS = [['scenery', 'Scenery'], ['turrets', 'Turrets'], ['vehicles', 'Vehicles'], ['units', 'Animals and units'], ['models', 'Your 3D models'], ['maps', 'From other maps']];
let chip = 'scenery', things = [], from = '', brought = [], busy = '';

function tile(t) {
  const n = It.items().filter(t.same).length, b = document.createElement('div');
  b.className = 'cat-item';
  b.innerHTML = `<button type="button" class="cat-go"><span class="cat-pic"></span><span class="cat-name"></span></button>${
    n ? `<button type="button" class="cat-n" title="Select all of them">${n} on the map</button>` : ''}`;
  b.querySelector('.cat-name').textContent = t.name;
  t.pic().then(u => {
    if (!u) return;
    const im = new Image();
    im.alt = '';
    im.src = u;
    b.querySelector('.cat-pic').replaceChildren(im);
  }).catch(() => {});
  b.querySelector('.cat-go').onclick = () => t.arm();
  if (n) b.querySelector('.cat-n').onclick = () => { P.stop(); store.apply(() => It.setSelection(It.items().filter(t.same)), 'select'); };
  return b;
}
const grid = list => { const d = document.createElement('div'); d.className = 'grid-cat'; d.append(...list.map(tile)); return d; };
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; e.innerHTML = html || ''; return e; };
const group = g => things.filter(t => t.group === g);
function folded(title, note, list) {
  const d = el('details', '', `<summary>${title}</summary><p class="hint">${note}</p>`);
  d.ontoggle = () => { if (d.open && !d.querySelector('.grid-cat')) d.append(grid(list)); };
  return d;
}

let drawn = '';
export function render() {
  if (!store.ed || !$('sec-things').classList.contains('on')) return;
  const q = $('cat-search').value.trim().toLowerCase();
  const key = JSON.stringify([store.entry, look(), chip, q, from, busy, brought.length, SC.state(), store.lvl.models.length, It.items().map(i => i.k + (i.m === undefined ? '' : i.m)).sort().join('')
    + (store.ed.extra || []).map(r => r[5] + r[9]) + store.ed.s6.records.map(r => r[0])]);
  if (key === drawn) return;
  drawn = key;
  things = [...sceneryOf(), ...placedOf(), ...unitsOf()];
  const open = [...$('cat-list').querySelectorAll('details')].map(d => d.open);
  $('cat-chips').innerHTML = CHIPS.map(([k, t]) => `<button type="button" data-chip="${k}" aria-pressed="${!q && k === chip}">${t}</button>`).join('');
  const out = [];
  if (q) {
    const hit = [...things, ...SC.things(), ...brought].filter(t => (t.name + ' ' + (t.find || '')).toLowerCase().includes(q));
    if (hit.length) out.push(grid(hit));
    const path = ['route', 'tunnel', 'teleport'].some(w => w.startsWith(q) || q.startsWith(w));
    if (path && q.length > 2) out.push(el('p', 'hint', 'Routes and tunnels are in <button type="button" class="link" data-go="paths">Paths</button>.'));
    $('cat-none').hidden = out.length > 0;
  } else {
    $('cat-none').hidden = true;
    if (chip === 'scenery') {
      out.push(grid(group('scenery')));
      if (group('teamparts').length) out.push(folded('Team houses and flags', 'Each team already comes with its own. More of them are only scenery.', group('teamparts')));
    } else if (chip === 'turrets') {
      const b = el('button', 'pill', 'Two turrets at every base');
      b.type = 'button';
      b.onclick = defend;
      out.push(el('p', 'hint', `Choose the team while you place one. A battle has room for ${room().kinds} kinds of turret and vehicle. ${standingHint()} Leave a few free, or crates can’t build vehicles.`), b, grid(group('turrets')));
    } else if (chip === 'vehicles') {
      out.push(el('p', 'hint', `Ready to drive from the start. A battle has room for ${room().kinds} kinds of vehicle and turret, those that crates build included: now ${ST.vehiclePlaces()}. ${standingHint()}${cfg.port ? '' : ' Works in the PC game; on a disc image (ISO) they are baby tanks.'}`), grid(group('vehicles')));
    } else if (chip === 'units') {
      out.push(el('p', 'hint', 'They appear only in Capture and in story missions.'), grid(group('units')), folded('Made for one mission', 'On other maps these are often invisible, or do nothing.', group('odd')));
    } else if (chip === 'models') out.push(SC.panel());
    else out.push(maps());
  }
  $('cat-list').replaceChildren(...out);
  [...$('cat-list').querySelectorAll('details')].forEach((d, i) => { if (open[i]) d.open = true; });
}

const standingHint = () => `At most ${room().standing} stand on the map at once${room().more
  ? `, or ${room().more.standing} when the battle has ${EXTENDED}` : ''}: now ${ST.standing()}.`;

function defend() {
  let id = P.armed && ST.isTurret(P.armed.kind) ? P.armed.kind : 117, n = 0;      // the one being placed, else the automatic gatling
  P.stop();
  const why = store.ed.extra ? ST.tooManyKinds(id) : 'Turrets of this map can’t be changed: its list is not readable.';
  if (why) { store.say('⚠ ' + why); return; }
  store.apply(() => { n = It.addDefenses(id); store.sel = null; store.group = []; });
  store.say(n ? `${n} turrets added, each for the team of its base.` : 'No team here has a house yet: add one first.', n ? 'undo' : '');
}

function maps() {
  const d = el('div', '', '<p class="hint">Take a tree, a house or anything else from another map of the game.</p>');
  const s = el('select');
  s.setAttribute('aria-label', 'Map to take things from');
  s.innerHTML = '<option value="">Choose a map</option>' + store.cat.levels.filter(l => l.entry !== store.entry)
    .map(l => `<option value="${l.entry}"${l.entry === from ? ' selected' : ''}>${ST.mapName(l.entry - 512)}</option>`).join('');
  s.onchange = () => bring(s.value);
  d.append(s);
  if (busy) d.append(el('p', 'hint', busy)); else if (brought.length) d.append(grid(brought));
  return d;
}
async function bring(src) {
  from = src; brought = []; busy = src ? 'Loading…' : '';
  render();
  if (!src) return;
  try {
    const l = await api.level(src);
    if (from !== src) return;
    brought = l.models.map((name, m) => name && importThing(src, name, l.inst.find(r => r[0] === m))).filter(Boolean);
    busy = '';
  } catch (e) { busy = 'That map could not be read. Choose it again to retry.'; }
  render();
}

export function wire() {
  $('cat-search').oninput = () => store.emit('chip');
  $('cat-chips').onclick = e => {
    const b = e.target.closest('[data-chip]');
    if (b) showChip(b.dataset.chip);
  };
}
export function showChip(k) { chip = k; $('cat-search').value = ''; store.emit('chip'); }
export const chipNow = () => ($('cat-search').value.trim() ? 'search' : chip);
