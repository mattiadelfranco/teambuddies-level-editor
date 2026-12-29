// What helps a first map along: the four steps, the check of what would go wrong in the game, and the help window.
import { store } from './store.js';
import * as It from './items.js';
import * as T from './teams.js';
import * as ST from './statics.js';
import * as ZC from './zonecard.js';
import * as SF from './surface.js';
import { armTeam } from './catalog.js';
import { select, look } from './stage.js';
import { selectTeam } from './card.js';
import { save } from './mapinfo.js';
import { cfg } from './api.js';
import { room, most, EXTENDED, MOST_PLACED, PICTURES, TABLE } from './limits.js';
import { map as MAP } from './size.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
let go = () => {};

// the map's all vehicles and turrets, as many as a battle has room for or more: [bad, text, the first of them to show]
function standingProblem(all) {
  const { standing, more } = room(), top = most('standing'), them = `${all} turrets and vehicles`;
  if (more && all > MOST_PLACED) return [true, `${them}: with more than ${MOST_PLACED} the game refuses the map.`, MOST_PLACED];
  if (all > top) return [false, `${them}, and a battle has room for ${top}: the last ${all - top} in the map’s list will be missing.`, top];
  if (all > standing) return [false, `${them}: all of them are there only when the battle has ${EXTENDED}. On Original there is room for ${standing}, so the last ${all - standing} in the map’s list will be missing.`, standing];
  if (all === standing) return [false, `${them}, all that a battle has room for${more ? ` unless it has ${EXTENDED}` : ''}: until one is destroyed, crates give health and ammo instead of a vehicle.`, 0];
  return [];
}

// ---- what is wrong with the map: [{bad: the battle can't be played, text, label, fix(): puts it right or shows it}] ----
export function problems() {
  const ed = store.ed, out = [], t = ed.teams, n = T.count(), parts = T.parts(), battle = t.battles.length > 0;
  const say = (bad, text, label, fix) => out.push({ bad, text, label, fix });
  const act = fn => () => { let err; store.apply(() => { err = fn(); }); if (err) store.say('⚠ ' + err); };
  const show = it => () => { select(it); look(it.x, it.z); };
  if (battle && n < 2) say(true, 'A battle needs two teams.', 'Add a team', () => { go('teams'); armTeam(); });
  parts.slice(0, n).forEach((p, i) => {
    const see = () => { go('teams'); selectTeam(i); look(p.pad.x, p.pad.z); };
    if (!p.house) say(true, `Team ${i + 1} has no house.`, 'Add a house', act(() => T.addPart(i, 'house')));
    if (!p.flag) say(false, `Team ${i + 1} has no flag.`, 'Add a flag', act(() => T.addPart(i, 'flag')));
    if (T.wantsCrates() && !T.cratesNear(p)) say(false, `No crates fall near Team ${i + 1}.`, 'Add a crate zone', act(() => T.addPart(i, 'crates')));
    if (It.padWaterWarning(p.pad.x, p.pad.z)) say(true, `Team ${i + 1} stands on water.`, 'Show it', see);
    if (SF.kinds((p.pad.z / 8 | 0) * MAP.n + (p.pad.x / 8 | 0)).some(SF.burns)) say(true, `Team ${i + 1} starts on ground that burns.`, 'Show it', see);
  });
  if (ed.s0.length > n) say(false, `Only the first ${n} teams play: this map has room for no more.`, 'Show the teams', () => go('teams'));
  if (n > 2 && t.allies === 'sides' && ed.s0[0][T.SIDE] === ed.s0[1][T.SIDE]) say(true, 'Teams 1 and 2 are on the same side: with two players the battle would be over at once.', 'Change the sides', () => go('teams'));
  const zones = It.items().filter(o => o.k === 'cz'), rules = store.msn && store.msn.model ? store.script().records.filter(r => r.t === 1) : [];
  const run = ZC.scriptEffects(ed.s3, rules);
  if (T.wantsCrates() && zones.length && zones.every(z => ed.zcfg[z.i] && !ZC.isOn(ed.zcfg[z.i], 0) && !ZC.isOn(ed.zcfg[z.i], 1)))
    say(true, 'No crates fall anywhere: every zone is off.', 'Show the zones', () => go('crates'));
  for (const z of zones) {
    const row = ed.zcfg[z.i] || ZC.GAME_DEFAULT;
    if ([0, 1].some(k => ZC.isOn(row, k) && row[8 + k] === 1 && row[4 + k] !== 0)) say(false, `${z.lbl}: only one crate can lie there, so a new one waits until it is picked up.`, 'Show it', show(z));
    if (run.some(e => e.zone === z.i && e.starts && [0, 1].some(k => ZC.isOn(row, k) && row[4 + k] < 0))) say(false, `${z.lbl}: a rule starts it, but it has no time to stop at, so nothing falls.`, 'Show it', show(z));
  }
  const { crates, more } = room(), asked = zones.reduce((n, z) => n + ZC.mostWaiting(ed.zcfg[z.i] || ZC.GAME_DEFAULT), 0);
  if (more && asked > crates) say(false, `The crate zones ask for up to ${asked} crates on the map at once. With “Battle limits” on Original there is room for ${crates}, on Extended for ${more.crates}: the others wait.`, 'Show the zones', () => go('crates'));
  const kinds = ST.vehiclePlaces();
  if (kinds > room().kinds) say(!room().starts, `${kinds} kinds of vehicle and turret, those that crates build included: ${room().starts ? `a battle has room for ${room().kinds}, so some on the map would become another vehicle.` : `with more than ${room().kinds} the battle never starts.`}`, 'Show what crates build', () => { go('crates'); $('tab-recipes').scrollIntoView({ block: 'center' }); });
  else if (ed.padSize === 3 && ST.leftOut().length) say(false, 'Some of the bigger piles build what 8 crates build: a battle has no room for more toys.', 'Show what crates build', () => { go('crates'); $('tab-recipes').scrollIntoView({ block: 'center' }); });
  if (room().starts && ST.differentVehicles() > PICTURES) say(false, `${ST.differentVehicles()} different vehicles and turrets, those that crates build included: with the HD graphics off, past about ${PICTURES} some can wear the picture of another one.`, 'Show the vehicles', () => go('things'));
  const [bad, text, from] = standingProblem(ST.standing());
  if (text) say(bad, text, 'Show them', () => {
    const them = It.items().filter(o => o.k === 'tr' && ST.recordModel(store.ed.extra[o.i])).slice(from);
    go('things');
    store.apply(() => It.setSelection(them), 'select');
    look(them[0].x, them[0].z);
  });
  for (const o of It.items()) if (o.k === 'tp' && o.entrance && !ed.s10[o.dest]) say(true, `${o.lbl} leads nowhere.`, 'Show it', show(o));
  return out;
}

let open = false, list = [];
export function render() {
  if (!store.ed) return;
  list = problems();
  const bad = list.filter(p => p.bad).length, b = $('ready');
  b.className = 'pill ' + (bad ? 'bad' : list.length ? 'warn' : 'good');
  b.textContent = bad ? `${bad} to fix` : list.length ? `Ready, ${list.length} tip${list.length > 1 ? 's' : ''}` : '✓ Ready to play';
  b.setAttribute('aria-expanded', open);
  $('readypop').hidden = !open;
  if (open) {
    $('readypop').innerHTML = `<h3>${bad ? 'Fix these before you play' : list.length ? 'It can be played. You may want to look at:' : 'Nothing is missing. Save it and play.'}</h3>`
      + list.map((p, i) => `<div class="prob${p.bad ? ' bad' : ''}"><span>${esc(p.text)}</span><button type="button" class="pill" data-p="${i}">${p.label}</button></div>`).join('');
  }
  steps();
}

// ---- your first map ----
const seen = () => { try { return localStorage.tbGuide === 'done'; } catch (e) { return true; } };
let startThings = {}, saved = false;
const count = () => store.ed.inst.length + (store.ed.extra || []).length + store.ed.s10.length + store.ed.s6.records.length;
function steps() {
  const g = $('guide');
  if (seen()) { g.hidden = true; return; }
  if (startThings[store.entry] === undefined) startThings[store.entry] = count();
  const n = T.count(), near = T.parts().slice(0, n).every(p => T.cratesNear(p));
  const S = [
    [n >= 2, 'Place the teams', 'At least two. Each comes with its house, flag and crates.', 'Add a team', 'team'],
    [near && n > 0, 'Let crates fall near them', 'Click a crate zone on the map to choose how many and how often.', 'Crates', 'crates'],
    [count() > startThings[store.entry], 'Put something on the map', 'Trees, turrets, animals: whatever makes it yours.', 'Things', 'things'],
    [saved, 'Save and play', cfg.map && cfg.map.entry ? 'Then in the game: BATTLE SELECT, Maps.' : 'Then export it for the PC game, or build the ISO.', 'Save', 'save'],
  ];
  const now = S.findIndex(s => !s[0]);
  g.hidden = false;
  const h = `<header><h3>Your first map</h3><button type="button" class="round" data-g="close" aria-label="Close">✕</button></header><ol>${S.map((s, i) =>
    `<li class="${s[0] ? 'done' : i === now ? 'now' : ''}"><i>${s[0] ? '✓' : i + 1}</i><div><b>${s[1]}</b>${i === now ? `<small>${s[2]}</small><button type="button" class="pill main" data-g="${s[4]}">${s[3]}</button>` : ''}</div></li>`).join('')}</ol>
    ${now < 0 ? '<p>That’s a map. Change it, save it and play it as often as you like.</p>' : ''}`;
  if (g.innerHTML !== h) g.innerHTML = h;
}

function help() {
  const d = document.createElement('dialog'), mac = /Mac/.test(navigator.platform), k = t => `<kbd>${t}</kbd>`;
  d.className = 'help';
  const r = rows => '<table>' + rows.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join('') + '</table>';
  d.innerHTML = `<header><h2>How it works</h2><button type="button" class="round" aria-label="Close">✕</button></header>
    <p>Choose at the left what you want to change. Click anything on the map to see its settings beside it, or drag it to move it.</p>
    <h3>Moving around the map</h3>${r([
    ['Turn and tilt it', 'Drag the disc at the bottom left, or the map with the right mouse button' + (mac ? '. On a trackpad: two fingers sideways' : '')],
    ['Move over it', 'Drag the ground, or click the small map. The arrow at the edge of the panel hides it, for more room'],
    ['Zoom', mac ? 'Mouse wheel, or two fingers up and down' : 'Mouse wheel'],
    ['See all of it', 'Whole map, under the disc'],
    ['Line things up', 'Turn on Grid, at the bottom. The yellow lines cross in the middle of the map: count from them to give every team the same distances'],
    ['Make it the same for every team', 'Turn on Symmetry, beside Grid: what you do on a part of the map is repeated on the others']])}
    <h3>With the mouse</h3>${r([['Several things at once', 'Hold Shift and drag around them, or click them one by one'], ['Copy, delete', 'Right-click a thing'], ['Stop placing', 'Esc, right-click, or the Stop button'], ['The ground, in its section', 'Right-click it to paste there, turn the copy, paint with its tile, see what it does, or change tool']])}
    <h3>With the keyboard</h3>${r([
    [k(mac ? '⌘' : 'Ctrl') + ' ' + k('Z'), 'Undo' ], [k(mac ? '⌘' : 'Ctrl') + ' ' + k('S'), 'Save'], [k(mac ? '⌘' : 'Ctrl') + ' ' + k('D'), 'Duplicate'], [k('Delete'), 'Delete what is selected'],
    [k('Q') + ' ' + k('E'), 'Turn the map'], [k('+') + ' ' + k('−'), 'Zoom'], [k('G'), 'Show or hide the grid'], [k('Arrows'), 'Move over the map'], [k('Space') + ' and drag', 'Move over the map while you paint or shape it'],
    [k('T') + ' ' + k('C'), 'A team, a crate zone where the pointer is'], [k('H') + ' ' + k('P') + ' ' + k('V'), 'Shape the ground, paint it, put the tool down'], [k('R'), 'Turn the copy to paste, or the tile to paint with']])}
    ${room().more ? `<h3>How much a battle holds</h3><p class="hint">Whoever starts a battle chooses “Battle limits” in the launcher. A map can count on Extended, but on Original it is played with less.</p>
    <table class="limits"><tr><th></th><td><b>Original</b></td><td><b>Extended</b></td></tr>${TABLE.map(([what, less, more]) => `<tr><th>${what}</th><td>${less}</td><td>${more}</td></tr>`).join('')}</table>
    <p class="hint">With either one, a map of your own has room for ${room().kinds} kinds of vehicle and turret and ${room().weapons} weapons, those that crates build included, up to 12 teams, and 4 to 12 buddies in each.</p>` : ''}
    <footer><button type="button" class="pill" data-again>Show “Your first map” again</button></footer>`;
  document.body.append(d);
  d.querySelector('.round').onclick = () => d.close();
  d.querySelector('[data-again]').onclick = () => { try { delete localStorage.tbGuide; } catch (e) {} d.close(); render(); };
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  d.addEventListener('keydown', e => e.stopPropagation());
  d.showModal();
}

export function wire(goTo) {
  go = goTo;
  $('help').onclick = help;
  $('ready').onclick = () => { open = !open; render(); };
  $('readypop').onclick = e => {
    const b = e.target.closest('[data-p]');
    if (b) { const p = list[+b.dataset.p]; open = false; p.fix(); render(); }
  };
  window.addEventListener('mousedown', e => { if (open && !e.target.closest('#readypop, #ready')) { open = false; render(); } }, true);
  $('guide').onclick = e => {
    const b = e.target.closest('[data-g]'), what = b && b.dataset.g;
    if (what === 'close') { try { localStorage.tbGuide = 'done'; } catch (x) {} render(); } else if (what === 'team') { go('teams'); armTeam(); } else if (what === 'save') save();
    else if (what) go(what);
  };
  store.onChange(what => {
    if (what === 'saved') saved = true;
    if (what !== 'log' && what !== 'spots' && what !== 'hm' && what !== 'pth' && !document.body.classList.contains('dragging')) render();
  });
}
