// The Teams section: the teams on the map in their order, who starts where, and the alliances. What belongs to one team is
// in its card on the map (card.js).
import { store } from './store.js';
import * as T from './teams.js';
import { armTeam } from './catalog.js';
import { selectTeam, showPads, teamOf } from './card.js';
import { setSpots } from './spots.js';
import { look } from './stage.js';
import { openFor } from './ctxmenu.js';
import { cfg } from './api.js';

const $ = id => document.getElementById(id);
let rows = 2;            // the sides shown: the used ones, and the empty ones asked for
let shownFor = '';

const act = fn => {
  let err;
  store.apply(() => { err = fn(); });
  store.emit('mission');
  if (err) store.say('⚠ ' + err);
};

export function render() {
  const box = $('lv-teamlist'), ed = store.ed;
  if (!box || !ed || !ed.teams) return;
  if (shownFor !== store.entry) { shownFor = store.entry; rows = 2; }
  const t = ed.teams, all = T.parts(), n = T.count(), extra = ed.s0.length - n, battle = t.battles.length > 0;
  let h = '';
  if (t.wrong > n) h += `<div class="tm-info">This map was set to ${t.wrong} teams but has ${n}. Save to correct it.</div>`;
  h += all.map((p, i) => row(p, i, i >= n)).join('');
  if (extra > 0) h += `<div class="tm-info warn">Only the first ${n} teams play: ${cfg.port ? 'the map this one is made from' : 'a battle'} has room for ${n}.</div>`;
  h += T.room() ? '<button type="button" class="add" data-do="add">+ Add a team</button>' : `<p class="hint">${T.FULL()}</p>`;
  h += `<p class="hint">${!battle ? 'The first team is yours.' : n < 2 ? 'A battle needs two teams.' : n === 2 ? 'For 2 players.' : `For 2 ${n === 3 ? 'or' : 'to'} ${n} players.`}</p>`;
  h += crowd(n, t);
  h += `<div class="box"><h3>Pads</h3><p class="hint">Every team stacks its crates on a pad of ${ed.padSize} × ${ed.padSize}. <button type="button" class="link" data-do="pads">Change the size</button></p></div>`;
  if (battle && cfg.port) h += `<div class="box"><h3>Max buddies</h3>${seg('buddies', [4, 5, 6].map(v => [v, v]), t.buddies)}
    <p class="hint">The most buddies a team can have${t.buddies === 4 ? ', as in the original game' : ''}. Whoever starts a battle on this map can pick another number.</p></div>`;
  if (battle && n > 1) {
    const fixed = t.starts === 'fixed';
    h += `<div class="box"><h3>Who starts where</h3>${seg('starts', [['fixed', 'In this order'], ['shuffled', 'Drawn each time']], t.starts)}
      <p class="hint">${fixed ? 'Player 1 starts at Team 1, player 2 at Team 2, and so on. Drag a team up or down to change it.'
      : t.battles.some(b => b === 'capture' || b === 'bombball')
        ? 'Drawn at each battle, except in Capture and Bomb Ball on one PC: there player 1 starts at Team 1.'
        : 'Drawn at each battle.'}</p></div>`;
    h += `<div class="box"><h3>Alliances</h3>${n < 3 ? '<p class="hint">With three teams or more they can be on sides.</p>' : allies(n, t)}</div>`;
  }
  if (h === was) return;
  const at = box.contains(document.activeElement) ? [...box.querySelectorAll('button')].indexOf(document.activeElement) : -1;
  box.innerHTML = was = h;
  if (at >= 0) { const b = box.querySelectorAll('button')[at]; if (b) b.focus(); }
}
let was = '';

// what more than six teams cost: the game keeps eight, those of the animals and guards on the map included
function crowd(n, t) {
  if (!t.battles.length || !cfg.port || n <= 6) return '';
  const out = [n === 7 ? 'With 7 teams only the first group of animals and guards on the map comes to the battle.'
    : 'With 8 teams no animals or guards placed on the map come to the battle.'];
  out.push('With fewer teams playing they are all there: whoever starts a battle picks how many.');
  if (t.inCapture) out.push(`<b>Capture</b> has at most ${t.inCapture} teams: the last bases stay empty.`);
  out.push('Older versions of Team Buddies Online refuse a map with more than 6.');
  return `<div class="tm-info">${out.join('<br>')}</div>`;
}

const seg = (name, opts, now) => `<div class="seg wide">${opts.map(([v, label]) =>
  `<button type="button" data-do="${name}" data-v="${v}" aria-pressed="${v === now}"${v === now ? ' class="on"' : ''}>${label}</button>`).join('')}</div>`;
const chip = (i, drag) => `<span class="chip" style="background:${T.COLORS[i % T.COLORS.length]}"${drag ? ` draggable="true" data-chip="${i}"` : ''}>${i + 1}</span>`;

function row(p, i, off) {
  const t = store.ed.teams, battle = t.battles.length > 0, n = store.ed.s0.length;
  const lacks = [p.house ? '' : 'house', p.flag ? '' : 'flag', T.wantsCrates() && !T.cratesNear(p) ? 'crates' : ''].filter(Boolean);
  const side = t.allies === 'sides' && !off ? store.ed.s0[i][T.SIDE] || 0 : -1;
  const note = off ? '<small>not used</small>' : lacks.length ? `<small class="no">no ${lacks.join(', no ')}</small>`
    : i === 0 && (!battle || t.starts === 'fixed') ? `<small class="p1">★ ${battle ? 'player 1' : 'you'}</small>` : '';
  return `<div class="tm-row${teamOf() === i ? ' sel' : ''}${off ? ' off' : ''}" draggable="true" data-i="${i}">
    <span class="tm-grip" aria-hidden="true">⠿</span><button type="button" class="tm-name" data-do="show">${chip(i)}<b>Team ${i + 1}</b>${note}</button>
    ${side >= 0 ? `<button type="button" class="tm-side s${side}" data-do="side" title="On side ${T.SIDE_NAMES[side]}. Click for the next side">${T.SIDE_NAMES[side]}</button>` : ''}
    ${n > 1 ? `<button type="button" class="tm-mv" data-do="up" aria-label="Move Team ${i + 1} up"${i ? '' : ' disabled'}>↑</button><button type="button" class="tm-mv" data-do="down" aria-label="Move Team ${i + 1} down"${i < n - 1 ? '' : ' disabled'}>↓</button>` : ''}</div>`;
}

function allies(n, t) {
  let h = seg('allies', [['none', 'Everyone alone'], ['sides', 'Sides']], t.allies);
  if (t.allies === 'custom') return h + `<div class="tm-info">This map has alliances of its own. They stay as they are until you
    choose here.</div>`;
  if (t.allies !== 'sides') return h;
  const side = [...Array(n).keys()].map(i => store.ed.s0[i][T.SIDE] || 0);
  const shown = Math.min(n, T.SIDE_NAMES.length, Math.max(rows, Math.max(...side) + 1));
  for (let s = 0; s < shown; s++) {
    const in_ = side.map((v, i) => (v === s ? chip(i, true) : '')).join('');
    h += `<div class="tm-drop" data-side="${s}"><span class="tm-side s${s}">${T.SIDE_NAMES[s]}</span>${in_ || '<span class="hint">drag a team here</span>'}</div>`;
  }
  if (shown < Math.min(n, T.SIDE_NAMES.length)) h += '<button type="button" class="link" data-do="addside">+ One more side</button>';
  const has = b => t.battles.includes(b), points = t.battles.some(b => b !== 'deathmatch');
  h += '<div class="tm-info">' + [
    has('deathmatch') ? '<b>Death Match:</b> a side wins when none of its enemies is left. A team with nobody left when its side wins does not count as a winner.' : '',
    points ? '<b>Domination, Capture, Bomb Ball:</b> allies can\'t hurt each other, but points stay per team.' : '',
    t.starts === 'fixed' ? '' : 'Choose <b>In this order</b> above to keep allies where you put them.',
  ].filter(Boolean).join('<br>') + '</div>';
  if (side[0] === side[1]) h += `<div class="tm-info warn">Put teams 1 and 2 on different sides: in a battle with only two teams they would
    have nobody to fight, and it would be over at once.</div>`;
  return h;
}

export function wire() {
  const box = $('lv-teamlist');
  const team = e => { const r = e.target.closest('.tm-row'); return r ? +r.dataset.i : -1; };
  const show = i => { selectTeam(i); const p = T.parts()[i].pad; look(p.x, p.z); };
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), i = team(e);
    if (!b) { if (i >= 0) show(i); return; }
    const v = b.dataset.v, t = store.ed.teams;
    if (b.dataset.do === 'add') armTeam();
    else if (b.dataset.do === 'pads') showPads();
    else if (b.dataset.do === 'show') show(i);
    else if (b.dataset.do === 'up' || b.dataset.do === 'down') act(() => T.moveTeam(i, i + (b.dataset.do === 'up' ? -1 : 1)));
    else if (b.dataset.do === 'starts') act(() => { t.starts = v; });
    else if (b.dataset.do === 'buddies') act(() => { t.buddies = +v; });
    else if (b.dataset.do === 'allies' && v !== t.allies) act(() => { T.setAllies(v); if (v === 'sides') t.starts = 'fixed'; });
    else if (b.dataset.do === 'side') act(() => {
      const n = Math.min(T.count(), T.SIDE_NAMES.length), most = Math.max(rows, ...store.ed.s0.map(p => (p[T.SIDE] || 0) + 1));
      return T.setSide(i, ((store.ed.s0[i][T.SIDE] || 0) + 1) % Math.min(n, most));
    });
    else if (b.dataset.do === 'addside') { rows = Math.max(rows, ...store.ed.s0.map(p => (p[T.SIDE] || 0) + 1)) + 1; render(); }
  });
  box.addEventListener('contextmenu', e => { if (team(e) >= 0) { e.preventDefault(); selectTeam(team(e)); openFor(e.clientX, e.clientY, null, null); } });
  // the team under the pointer, ringed on the map
  box.addEventListener('mouseover', e => {
    const i = team(e);
    setSpots(i < 0 ? null : T.ownParts(i).map(o => ({ x: o.x, z: o.z })));
  });
  box.addEventListener('mouseleave', () => setSpots(null));

  // a row dragged to another place on the list, or a team's number to a side
  let drag = null;
  const over = e => e.target.closest(drag && drag.chip ? '.tm-drop' : '.tm-row');
  const clear = () => box.querySelectorAll('.over').forEach(x => x.classList.remove('over'));
  box.addEventListener('dragstart', e => {
    const c = e.target.closest('[data-chip]');
    drag = c ? { chip: true, i: +c.dataset.chip } : { chip: false, i: team(e) };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(drag.i + 1));
  });
  box.addEventListener('dragover', e => {
    if (!drag) return;
    clear();
    const o = over(e);
    if (o) { e.preventDefault(); o.classList.add('over'); }
  });
  box.addEventListener('drop', e => {
    const o = drag && over(e), d = drag;
    drag = null;
    clear();
    if (!o) return;
    e.preventDefault();
    act(() => (d.chip ? T.setSide(d.i, +o.dataset.side) : T.moveTeam(d.i, +o.dataset.i)));
  });
  box.addEventListener('dragend', () => { drag = null; clear(); });
}
