// The card beside what is selected on the map, in both views: all the settings of that one thing, and nothing about
// it is anywhere else. The views tell where the thing is on the screen each time they draw (follow).
import { store } from './store.js';
import { api } from './api.js';
import { room } from './limits.js';
import * as It from './items.js';
import * as T from './teams.js';
import * as P from './placing.js';
import * as ST from './statics.js';
import * as ZC from './zonecard.js';
import { decorationCard, wearsCard } from './scene.js';
import { chooseHidden, dropPics, fillPics, hiddenPicture } from './hiddenpicker.js';
import { toyPicture } from './itempicker.js';
import { armCopy, armRoute, catalogPicture, NEVER_COMES, RISKY } from './catalog.js';
import { words } from './mission.js';
import { timeText } from './script.js';
import { crateIcon } from './zonecard.js';
import { areaCard, glyph } from './effects.js';
import { isFlagPole, isTeamHouse, placeName, unitName } from './names.js';
import { map as MAP } from './size.js';

const $ = id => document.getElementById(id);
export const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let openRule = () => {};
export const onOpenRule = fn => { openRule = fn; };
let openPads = () => {};
export const onOpenPads = fn => { openPads = fn; };
export const showPads = () => openPads();
let openPaths = () => {};
export const onOpenPaths = fn => { openPaths = fn; };

const item = (k, i) => It.items().find(o => o.k === k && o.i === i);
const opt = (v, t, now, off) => `<option value="${v}"${v === now ? ' selected' : ''}${off ? ' disabled' : ''}>${esc(t)}</option>`;
export const field = (label, html) => `<div class="field"><label>${label}</label>${html}</div>`;
export const step = (id, v, min, by, label) => `<span class="step"><button type="button" data-by="-1" aria-label="Less">−</button>`
  + `<input type="number" id="${id}" min="${min}" step="${by}" value="${v}" aria-label="${label}"><button type="button" data-by="1" aria-label="More">+</button></span>`;
const turn = deg => field('Facing', `<button type="button" class="pill" id="if-rotl">Turn left</button><button type="button" class="pill" id="if-rotr">Turn right</button>
  <input id="if-rot" type="number" value="${deg}" step="15" aria-label="Facing, degrees">°`);
function wireTurn(get, set) {
  const go = d => store.apply(() => set(Math.round(((d % 360 + 360) % 360) / 360 * 4096) & 0xfff));
  const deg = () => Math.round((get() & 0xfff) / 4096 * 360);
  $('if-rot').onchange = e => go(+e.target.value || 0);
  $('if-rotl').onclick = () => go(deg() + 45);
  $('if-rotr').onclick = () => go(deg() - 45);
}

// ---- a team: its pad is selected, alone or with its own house, flag and crate zone ----
export function teamOf(sel = It.selection()) {
  const pads = sel.filter(s => s.k === 's0');
  if (pads.length !== 1) return -1;
  const own = T.ownParts(pads[0].i);
  return sel.every(s => own.some(o => o.k === s.k && o.i === s.i)) ? pads[0].i : -1;
}
export function selectTeam(i) {
  store.apply(() => { It.setSelection(T.ownParts(i).map(o => ({ k: o.k, i: o.i }))); }, 'select');
}
const change = fn => {
  let err;
  store.apply(() => { err = fn(); });
  if (err) store.say('⚠ ' + err);
};
function teamCard(F, i) {
  const t = store.ed.teams, p = T.parts()[i], battle = t.battles.length > 0, whole = T.ownParts(i).length > 1, alone = It.selection().length < 2;
  const off = i >= T.count(), part = (ok, name, what, fix) => `<li class="${ok ? 'ok' : 'no'}"><span>${ok ? '✓' : '!'}</span>${name}${
    ok ? '' : `<button type="button" class="link" data-part="${what}">${fix}</button>`}</li>`;
  F.innerHTML = `${off ? `<p class="zc-warn">Not used: this map has room for ${T.count()} teams.</p>` : ''}
    <ul class="parts">${part(p.house, 'House', 'house', 'Add a house')}${part(p.flag, 'Flag', 'flag', 'Add a flag')}${
    T.wantsCrates() ? part(T.cratesNear(p), 'Crates falling nearby', 'crates', 'Add a crate zone') : ''}</ul>
    ${It.padWaterWarning(p.pad.x, p.pad.z) ? `<p class="zc-warn">${It.padWaterWarning(p.pad.x, p.pad.z)}</p>` : ''}
    ${field('Pad', `${store.ed.padSize} × ${store.ed.padSize} crates <button type="button" class="link" id="if-size" title="The same for every team">Change for all</button>`)}
    ${i === 0 ? `<p class="hint">${battle ? t.starts === 'fixed' ? 'Player 1 starts here.' : 'Who starts here is drawn at each battle: see Teams.' : 'You start here.'}</p>`
    : `<button type="button" class="pill" id="if-p1">${battle ? 'Player 1 starts here' : 'You start here'}</button>`}
    ${whole ? `<label class="tick"><input type="checkbox" id="if-alone"${alone ? ' checked' : ''}> Move only the pad, leave the rest</label>` : ''}`;
  F.querySelectorAll('[data-part]').forEach(b => { b.onclick = () => change(() => {
    const err = T.addPart(i, b.dataset.part);
    if (!err) It.setSelection(T.ownParts(i).map(o => ({ k: o.k, i: o.i })));
    return err;
  }); });
  $('if-size').onclick = showPads;
  if ($('if-p1')) $('if-p1').onclick = () => { change(() => T.makePlayer1(i)); selectTeam(0); };
  if (whole) $('if-alone').onchange = e => (e.target.checked
    ? store.apply(() => It.setSelection([{ k: 's0', i }]), 'select') : selectTeam(i));
  return { title: `Team ${i + 1}`, whole: whole && alone ? 'Delete only the pad' : 'Delete team', colour: T.COLORS[i % T.COLORS.length] };
}

// ---- a crate zone ----
const scriptRules = () => (store.msn && store.msn.model ? store.script().records.filter(r => r.t === 1) : []);
function zoneCard(F, i) {
  const st = store.ed;
  ZC.render(F, {
    row: st.zcfg[i],
    canReset: st.zcfg.slice(i + 1).every(x => !x),      // only the last zones can have no row: the game's run in order
    effects: ZC.scriptEffects(st.s3, scriptRules()).filter(e => e.zone === i),
    say: t => store.say(t),
    write: row => store.apply(s => {
      s.ed.zcfg[i] = row;
      if (row) for (let j = 0; j < i; j++) if (!s.ed.zcfg[j]) s.ed.zcfg[j] = ZC.GAME_DEFAULT.slice();
      s.ed.zcfgTouched = true;
    }),
    openRule: n => openRule(n),
    crates: room().crates, moreCrates: room().more && room().more.crates,
  });
  return { title: item('cz', i).lbl };
}

// ---- the points that are only a place, or little more ----
const DROPS = Array.from({ length: 20 }, (_, i) => 64 + i);   // the toys that are power-ups
const POINTS = {
  fs(F) {
    F.innerHTML = '<p>When the battle ends the buddies left gather here and the camera looks at them. Leave some free ground around it.</p>';
  },
  hp(F) { F.innerHTML = '<p>A computer buddy that waits goes to the nearest free post. Home posts are best near the bases.</p>'; },
  fp(F) { F.innerHTML = '<p>Like a home post, for when the computer’s buddies go farther out.</p>'; },
  hw(F, i) {
    const p = store.ed.pts.s2[i];
    const now = It.hiddenWeapon(p[2]);
    F.innerHTML = field('Item', `<button type="button" class="ms-weapon" id="if-hw" title="Choose what lies here">${esc(now || 'Not chosen')}</button>`)
      + '<p class="hint">Here when the battle starts, only in Bomb Ball and in story missions.</p>';
    $('if-hw').prepend(hiddenPicture(p[2]));
    $('if-hw').onclick = async () => {
      const kind = await chooseHidden('What lies here at the start?', i);
      if (kind !== null && kind !== p[2] && store.ed.pts.s2[i] === p) store.apply(s => { s.ed.pts.s2[i][2] = kind; });
    };
  },
  pu(F, i) {
    const t = store.ed.pts.timers[i], toys = store.cat.toyNames || {};
    const set = fn => store.apply(s => {
      const q = s.ed.pts;
      if (!q.timers[i]) q.timers[i] = { once: false, every: 14, start: 10, end: 0, items: [66] };
      fn(q.timers[i]);
      q.timersTouched = true;
    });
    if (!t) {
      F.innerHTML = '<p>Nothing falls here yet.</p><button type="button" class="pill main" id="if-puon">Choose what falls here</button>';
      $('if-puon').onclick = () => set(() => {});
      return;
    }
    const ids = [...new Set([...DROPS, ...t.items])];
    F.innerHTML = `<h4>What falls</h4><p class="hint">Choose one or more: with several, the game picks one each time.</p>
      <div class="picks" id="if-puit">${ids.map(id => `<label class="pick"><input type="checkbox" value="${id}"${t.items.includes(id) ? ' checked' : ''}><span>${
        esc(ST.title(toys[id] || 'toy ' + id))}</span></label>`).join('')}</div>
      ${field('First one after', step('if-pust', t.start, t.once ? 1 : 0, 5, 'First one after, seconds') + ' <small>seconds</small>')}
      <label class="tick"><input type="checkbox" id="if-puonce"${t.once ? ' checked' : ''}> Only once</label>
      ${t.once ? '' : field('Then every', step('if-puev', t.every + It.PERIOD, It.PERIOD, 5, 'Then every, seconds') + ' <small>seconds</small>')
        + field('Stop after', step('if-puend', t.end, 0, 30, 'Stop after, seconds') + ' <small>seconds, 0 never</small>')}`;
    const picks = [...F.querySelectorAll('.pick')];
    picks.forEach(l => l.children[0].after(toyPicture(+l.children[0].value)));
    api.toyIcons().then(all => {      // the ones the disc has no picture of: by their names, out of the way
      const bare = picks.filter(l => l.isConnected && !all[l.children[0].value]);
      if (!bare.length) return;
      const more = document.createElement('details');
      more.innerHTML = '<summary>Without a picture</summary><p class="hint">The game has no picture for these.</p><div class="picks"></div>';
      more.open = bare.some(l => l.children[0].checked);
      more.lastChild.append(...bare);
      $('if-puit').append(more);
    }).catch(() => {});
    const num = (id, lo) => Math.max(lo, Math.min(3600, Math.round(+$(id).value || 0)));
    $('if-puit').onchange = e => {
      const pick = [...F.querySelectorAll('#if-puit input:checked')].map(o => +o.value).slice(0, 15);
      if (pick.length) set(x => { x.items = pick; });
      else { e.target.checked = true; store.say('At least one power-up must be chosen. To have none here, delete this place.'); }
    };
    $('if-pust').onchange = () => set(x => { x.start = num('if-pust', x.once ? 1 : 0); if (x.end && x.end < x.start) x.end = x.start; });
    $('if-puonce').onchange = e => set(x => { x.once = e.target.checked; if (x.once) x.start = Math.max(1, x.start); });
    if (t.once) return;
    $('if-puev').onchange = () => set(x => { x.every = num('if-puev', It.PERIOD) - It.PERIOD; });
    $('if-puend').onchange = () => set(x => { const v = num('if-puend', 0); x.end = v ? Math.max(x.start, v) : 0; });
  },
  wp(F, i) {
    const [r] = It.wpAt(i), route = store.ed.pts.s16[r];
    const users = store.ed.s6.records.map((u, n) => (u[2] === r + 1 ? `<button type="button" class="link" data-unit="${n}">${esc(unitName(store.cat.s6Names[u[0]]))}</button>` : '')).filter(Boolean);
    F.innerHTML = `<p>${users.length ? 'Walked by: ' + users.join(', ') : 'Nobody walks it yet: click an animal or unit and choose this route.'}</p>
      <label class="tick"><input type="checkbox" id="if-loop"${route.loop ? ' checked' : ''}> From the last point back to the first</label>
      <div class="line"><button type="button" class="pill" id="if-wpadd">Add points</button><button type="button" class="pill danger" id="if-wpdel">Delete the whole route</button></div>`;
    F.querySelectorAll('[data-unit]').forEach(b => { b.onclick = () => { store.apply(s => { s.group = []; s.sel = { k: 's6', i: +b.dataset.unit }; }, 'select'); }; });
    $('if-loop').onchange = e => store.apply(s => { s.ed.pts.s16[r].loop = e.target.checked; });
    $('if-wpadd').onclick = () => armRoute(r);
    $('if-wpdel').onclick = () => { store.apply(s => { s.sel = null; s.group = []; It.deleteRoute(r); }); store.say('Route deleted.', 'undo'); };
  },
};

// ---- things ----
function unitCard(F, i) {
  const st = store.ed, r = st.s6.records[i], sides = Math.max(4, r[1] + 1);
  F.innerHTML = `${RISKY[r[0]] ? `<p class="zc-warn">Made for one story mission (${esc(RISKY[r[0]])}). On other maps it is often invisible, and a bomb dog still kills who touches it.</p>` : ''}
    ${field('What', `<select id="if-type">${store.cat.s6Names.map((n, k) => (NEVER_COMES.has(k) && k !== r[0] ? '' : opt(k, unitName(n), r[0]))).join('')}</select>`)}
    ${field('Side', `<select id="if-team">${Array.from({ length: sides }, (_, k) => opt(k, 'Team ' + (k + 1), r[1])).join('')}</select>`)}
    <div class="box walks"><h3>Walks</h3><div class="chips" role="group" aria-label="Walks">${['Freely', ...st.pts.s16.map((_, k) => `<i class="dot" style="background:${It.routeColor(k)}"></i>Route ${k + 1}`)].map((t, k) =>
      `<button type="button" data-route="${k}" aria-pressed="${k === r[2]}">${t}</button>`).join('')}</div>
      ${st.pts.s16.length < It.MAX_ROUTES ? '<button type="button" class="add" id="if-newroute">+ Draw a new route for it</button>' : ''}</div>
    <p class="hint">Appears only in Capture and in story missions.</p>`;
  $('if-type').onchange = e => store.apply(s => { s.ed.s6.records[i][0] = +e.target.value; });
  $('if-team').onchange = e => store.apply(s => { s.ed.s6.records[i][1] = +e.target.value; It.countSides(); });
  F.querySelectorAll('[data-route]').forEach(b => { b.onclick = () => store.apply(s => { s.ed.s6.records[i][2] = +b.dataset.route; }); });
  if ($('if-newroute')) $('if-newroute').onclick = () => { openPaths(); armRoute(-1, i); };
}
function turretCard(F, i) {
  const r = store.ed.extra[i], known = ST.recordModel(r), turret = ST.isTurret(r[5]) && !ST.placesVehicle(r);
  const own = turret && !(r[8] > 0) ? It.owner(item('tr', i)) : null, n = ST.vehiclePlaces(), auto = /auto/i.test(store.cat.statics[r[5]] || '');
  F.innerHTML = `${turret || r[8] > 0 ? field('Team', `<select id="if-trteam">${opt(0, own ? `Nearest base: Team ${own.team + 1}` : 'Nearest base', r[8] || 0)}${
    Array.from({ length: Math.max(T.count(), r[8] || 0, 2) }, (_, k) => opt(k + 1, 'Team ' + (k + 1), r[8])).join('')}</select>`) : ''}
    ${turn(Math.round((r[7] & 0xfff) / 4096 * 360))}
    ${turret && auto ? '<p class="hint">It shoots by itself, at every team but its own and its allies.</p>' : ''}
    ${ST.followsToys(r) ? '<p class="hint">Here at the start: the tank that crates build in that battle.</p>' : ST.placesVehicle(r) ? '<p class="hint">Here at the start, for whoever gets in first.</p>' : ''}
    ${!known ? '<p class="zc-warn">What appears here can change from one battle to the next. Better delete it.</p>' : ''}
    ${n > room().kinds ? `<p class="zc-warn">This map has ${n} kinds of vehicle and turret, those that crates build included. ${room().starts
      ? `A battle has room for ${room().kinds}: some would become another vehicle.` : `With more than ${room().kinds} the battle never starts.`}</p>` : ''}`;
  if ($('if-trteam')) $('if-trteam').onchange = e => store.apply(s => { s.ed.extra[i][8] = +e.target.value; });
  wireTurn(() => store.ed.extra[i][7], v => { store.ed.extra[i][7] = v; });
}
function objectCard(F, i) {
  const st = store.ed, r = st.inst[i], raw = store.lvl.models[r[0]], it = item('in', i);
  const part = isTeamHouse(raw) ? 'house' : isFlagPole(raw) ? 'flag' : '';
  const team = part ? T.parts().findIndex(p => p[part] && p[part].i === i) : -1;
  const low = Math.round(It.heightAt(it.x / 8, it.z / 8) * 8);
  F.innerHTML = `${team >= 0 ? `<p>Team ${team + 1}’s ${part}. <button type="button" class="link" id="if-team">Select the whole team</button></p>`
    : part ? `<p class="hint">Of no team: every team already has a ${part} nearer.</p>` : ''}
    ${turn(Math.round(((r[5] >>> 16) & 0xfff) / 4096 * 360))}
    ${field('Height', `<input id="if-alt" type="number" value="${r[2]}" aria-label="Height">${r[2] === low ? '<small>on the ground</small>'
      : '<button type="button" class="pill" id="if-snap">Put it on the ground</button>'}`)}
    ${field('When it is hit', `<select id="if-prof">${ST.profileChoices(r[4], raw).map(([g, list]) => `<optgroup label="${g}">${
      list.map(k => opt(k, ST.profileText(k), r[4])).join('')}</optgroup>`).join('')}</select>`)}<div id="if-wears"></div>`;
  wearsCard($('if-wears'), raw);
  if ($('if-team')) $('if-team').onclick = () => selectTeam(team);
  $('if-prof').onchange = e => store.apply(s => { s.ed.inst[i][4] = +e.target.value; });
  $('if-alt').onchange = e => store.apply(s => { s.ed.inst[i][2] = +e.target.value | 0; });
  if ($('if-snap')) $('if-snap').onclick = () => store.apply(s => { s.ed.inst[i][2] = low; });
  wireTurn(() => store.ed.inst[i][5] >>> 16, v => { const o = store.ed.inst[i]; o[5] = ((v << 16) | (o[5] & 0xffff)) | 0; });
}
function tunnelCard(F, i) {
  const st = store.ed, r = st.s10[i], entrance = !!(r[1] & 0x100), names = It.tunnelNames(st.s10);
  const where = k => { const q = st.s10[k]; return `${names[k]} (${placeName((q[2] + q[4]) / 4, (q[3] + q[5]) / 4).toLowerCase()})`; };
  const others = st.s10.map((_, k) => k).filter(k => k !== i);
  F.innerHTML = `<label class="tick"><input type="checkbox" id="if-tpin"${entrance ? ' checked' : ''}> Buddies can go in here</label>
    ${entrance ? field('They come out at', `<select id="if-tpdest">${others.map(k => opt(k, where(k), r[0])).join('') || opt(0, 'no other end yet', 0)}</select>`) : ''}
    ${field('Size', `<input id="if-tpw" type="number" min="1" max="32" value="${r[4] - r[2]}" aria-label="Width"> x
      <input id="if-tph" type="number" min="1" max="32" value="${r[5] - r[3]}" aria-label="Depth"> <small>half tiles</small>`)}
    ${entrance && !st.s10[r[0]] ? '<p class="zc-warn">It leads nowhere: choose where they come out.</p>' : ''}
    <p class="hint">Deleting one end deletes the ends that lead to it.</p>`;
  $('if-tpin').onchange = e => store.apply(s => { const q = s.ed.s10[i]; q[1] = e.target.checked ? q[1] | 0x100 : q[1] & ~0x100; });
  if ($('if-tpdest')) $('if-tpdest').onchange = e => store.apply(s => { s.ed.s10[i][0] = +e.target.value; });
  const size = () => store.apply(s => {
    const q = s.ed.s10[i], of = id => Math.max(1, Math.min(32, +$(id).value || 1));
    q[4] = Math.min(MAP.h, q[2] + of('if-tpw')); q[5] = Math.min(MAP.h, q[3] + of('if-tph'));
  });
  $('if-tpw').onchange = $('if-tph').onchange = size;
}

// ---- a black crate that a rule drops, and the switch that sets it off: told here, changed in the rule ----
const again = c => (c.again === null ? 'Only once in a battle.' : c.again ? `Then the switch rests: it works again after ${timeText(c.again)}.` : 'Every time.');
const things = (k, list) => list.map(i => `<button type="button" class="link" data-thing="${k}${i}">${esc(item(k, i).lbl)}</button>`).join(', ');
function wireRules(F) {
  F.querySelectorAll('[data-rule]').forEach(b => { b.onclick = () => openRule(+b.dataset.rule); });
  F.querySelectorAll('[data-thing]').forEach(b => { b.onclick = () => store.apply(() => It.setSelection([item(b.dataset.thing.slice(0, 2), +b.dataset.thing.slice(2))]), 'select'); });
}
function blackCard(F, i) {
  const c = It.ruleThings().crates[i], r = words(true).rules[c.rule], it = item('bc', i), src = It.hiddenSource(c.kind);
  F.innerHTML = `<p class="inside"><span>Inside</span> <b>${esc(it.lbl.split(': ')[1])}</b></p>
    ${c.switches.length ? `<p>Falls here when a team steps on ${things('sw', c.switches)}. ${again(c)}</p>`
    : `<p>Falls here ${r.when.length ? 'when ' + r.when.join(' and ') : 'at once'}.</p>`}
    <p class="hint">${src.own ? '' : 'What it is depends on the toys of the battle. '}It is big and can’t be picked up: break it to get what is inside.</p>
    <button type="button" class="pill" data-rule="${c.rule}">Change it in its rule</button>`;
  F.querySelector('.inside span').after(hiddenPicture(c.kind));
  wireRules(F);
}
function switchCard(F, i) {
  const own = It.ruleThings(), o = own.switches[i], first = own.crates[o.crates[0]], who = words(true).who[o.ri];
  F.innerHTML = `<p>When ${who} steps on it, it drops ${things('bc', o.crates)}. ${again(first)}</p>
    <p class="hint">${o.painted ? 'It is painted on the ground, so it can’t be dragged. Its picture changes while it rests.' : 'Nothing is painted here: in the battle nobody sees it.'}</p>
    <button type="button" class="pill" data-rule="${first.rule}">Show its rule</button>`;
  wireRules(F);
}

const KIND = { s0: 'teams', cz: 'crate zones', tp: 'tunnel ends', s6: 'units', tr: 'turrets and vehicles', in: 'objects', hm: 'decorations',
  fs: 'ending spots', hw: 'items at the start', pu: 'power-ups', fp: 'forward posts', hp: 'home posts', wp: 'route points', bc: 'black crates', sw: 'switches', ea: 'areas' };
function groupCard(F, sel) {
  const n = {};
  for (const s of sel) n[s.k] = (n[s.k] || 0) + 1;
  F.innerHTML = `<p>${Object.keys(n).map(k => n[k] + ' ' + (n[k] === 1 ? KIND[k].replace(/s$/, '') : KIND[k])).join(', ')}.</p>
    <p class="hint">Drag one to move them all. Shift + click adds one or leaves it out.</p>`;
  return { title: sel.length + ' things selected' };
}

export function remove() {
  const team = teamOf(), n = It.selection().length;
  let err;
  if (!n) return;
  if (It.selection().every(s => It.isRules(s.k))) { store.say(It.OF_RULES); return; }
  const what = team >= 0 && n > 1 ? `Team ${team + 1}` : n > 1 ? n + ' things' : item(store.sel.k, store.sel.i).lbl;
  const left = store.ed.s0.length + store.ed.s3.length + store.ed.pts.s1.length;
  store.apply(() => { err = team >= 0 && n > 1 ? T.deleteTeam(team) : It.deleteSelection(); });
  if (err && left === store.ed.s0.length + store.ed.s3.length + store.ed.pts.s1.length) store.say('⚠ ' + err);
  else store.say(`${what} deleted.${err ? ' ' + err : ''}`, 'undo');
}
export function duplicate() {
  if (It.selection().every(s => It.isRules(s.k))) { store.say(It.OF_RULES); return; }
  const team = teamOf();
  if (team >= 0) { if (T.room()) armCopy(team); else store.say(T.FULL()); return; }
  if (It.selection().some(s => s.k === 's0') && !T.room()) { store.say(T.FULL()); return; }
  store.apply(() => It.duplicateSelection());
}

// ---- the card itself ----
const C = { s6: unitCard, tr: turretCard, in: objectCard, hm: decorationCard, tp: tunnelCard, cz: zoneCard, bc: blackCard, sw: switchCard, ea: areaCard, ...POINTS };
let shut = '', shown = '', dragging = false;       // shut: the selection whose card was closed with ✕
const nameOf = () => It.selection().map(s => s.k + s.i).join();

export function render() {
  const card = $('card'), sel = store.ed ? It.selection() : [], key = nameOf();
  if (shut !== key) shut = '';
  const hide = !sel.length || P.armed || shut || store.tool !== 'select';
  card.hidden = !!hide;
  if (hide) { shown = ''; $('card-arrow').hidden = true; return; }
  const one = store.sel, team = teamOf(sel);
  if (team < 0 && sel.length < 2 && !item(one.k, one.i)) { store.sel = null; card.hidden = true; return; }
  // the field in use stays in use when its card is made again
  const active = card.contains(document.activeElement) ? document.activeElement : null;
  const back = active && (active.id ? '#' + active.id : active.dataset.zf ? `[data-zf="${active.dataset.zf}"]` : null);
  const scroll = shown === key && card.querySelector('.card-body') ? card.querySelector('.card-body').scrollTop : 0;
  card.innerHTML = '<header><span class="card-pic"></span><h3></h3><button type="button" class="round" id="card-x" aria-label="Close">✕</button></header>'
    + '<div class="card-body"></div><footer><button type="button" class="pill" id="ins-dup">Duplicate</button><button type="button" class="pill danger" id="ins-del">Delete</button></footer>';
  const F = card.querySelector('.card-body');
  const o = (team >= 0 ? teamCard(F, team) : sel.length > 1 ? groupCard(F, sel) : C[one.k](F, one.i)) || { title: item(one.k, one.i).lbl };
  card.querySelector('h3').textContent = o.title.split(':')[0];
  const pic = card.querySelector('.card-pic');
  if (team >= 0) pic.innerHTML = `<i class="chip" style="background:${o.colour}">${team + 1}</i>`;
  else if (sel.length < 2 && It.isRules(one.k)) pic.innerHTML = one.k === 'bc' ? crateIcon(2, 26) : `<i class="dot" style="background:${item('sw', one.i).col}"></i>`;
  else if (sel.length < 2 && (one.k === 'pu' || one.k === 'hw')) { pic.innerHTML = dropPics(item(one.k, one.i)); fillPics(pic); }
  else if (sel.length < 2 && one.k === 'ea') pic.innerHTML = glyph(item('ea', one.i).kind, 38);
  else if (sel.length < 2) catalogPicture(one.k, one.i).then(u => { if (u) { const im = new Image(); im.alt = ''; im.src = u; pic.replaceChildren(im); } }).catch(() => {});
  card.querySelector('footer').hidden = sel.every(s => It.isRules(s.k));
  $('card-x').onclick = () => { shut = key; render(); };
  $('ins-dup').onclick = duplicate;
  $('ins-dup').hidden = team >= 0 && !T.room();
  $('ins-dup').textContent = team >= 0 ? 'Copy team' : one.k === 'wp' && sel.length < 2 ? 'Add a point after it' : 'Duplicate';
  $('ins-del').onclick = remove;
  if (team >= 0) $('ins-del').textContent = o.whole;
  $('ins-del').hidden = team >= 0 && store.ed.s0.length <= 1;
  F.scrollTop = scroll;
  if (back && shown === key) { const el = card.querySelector(back); if (el) el.focus(); }
  shown = key;
  size = [card.offsetWidth, card.offsetHeight];
}
export function reopen() { if (shut) { shut = ''; render(); } }
export const drag = on => { dragging = on; $('card').classList.toggle('faded', on); };
let size = [0, 0];
new ResizeObserver(() => { size = [$('card').offsetWidth, $('card').offsetHeight]; }).observe($('card'));

// beside the thing: at its right, or its left when there is no room; at(x, z, y) gives a point's place on the page's map
export function follow(at) {
  const card = $('card'), arrow = $('card-arrow');
  if (card.hidden || !store.sel) return;
  const it = It.items().find(o => o.k === store.sel.k && o.i === store.sel.i);
  if (!it) return;
  const V = $('viewport'), W = V.clientWidth, H = V.clientHeight, [w, h] = size;
  const y3 = it.k === 'in' ? (it.alt || 0) / 8 : It.heightAt(it.x / 8, it.z / 8);
  const p = at(it.x, it.z, y3 + 0.5) || [W / 2, H / 2];
  const [hw, hh] = it.k === 'ea' ? [it.w / 2, it.h / 2] : [32, 32];
  const edge = it.k === 'cz' || it.k === 'ea' ? Math.max(...[[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]].map(([dx, dz]) => { const q = at(it.x + dx, it.z + dz, y3); return q ? Math.abs(q[0] - p[0]) : 0; })) : 0;
  const gap = Math.min(edge + 24, W / 3) + (edge ? 0 : 22), right = p[0] + gap + w <= W - 8, left = !right && p[0] - gap - w >= 8;
  const x = right ? p[0] + gap : left ? p[0] - gap - w : W - w - 8;
  const y = Math.max(8, Math.min(H - h - 8, p[1] - 70));
  card.style.transform = `translate(${Math.round(Math.max(8, Math.min(W - w - 8, x)))}px,${Math.round(y)}px)`;
  const far = p[0] < 0 || p[0] > W || p[1] < 0 || p[1] > H;
  arrow.hidden = far || !(right || left);
  arrow.style.transform = `translate(${Math.round(right ? x - 15 : x + w - 1)}px,${Math.round(Math.max(y + 12, Math.min(y + h - 34, p[1] - 11)))}px)${right ? '' : ' scaleX(-1)'}`;
}
