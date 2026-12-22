// The Teams part of the Level tab: the teams on the map, whose base player 1 starts at, and the alliances.
import { store } from './store.js';
import * as T from './teams.js';
import { selection, setSelection } from './items.js';
import { armCopy, armQuick } from './catalog.js';
import { setSpots } from './view2d.js';
import { openMenu } from './ctxmenu.js';
import { cfg } from './api.js';

const $ = id => document.getElementById(id);
let rows = 2;            // the sides shown: the used ones, and the empty ones asked for
let shownFor = '';

const act = fn => {
  let err;
  store.apply(() => { err = fn(); });
  store.emit('mission');
  if (err) store.say(err);
};

export function render() {
  const box = $('lv-teamlist'), ed = store.ed;
  if (!box || !ed || !ed.teams) return;
  if (shownFor !== store.entry) { shownFor = store.entry; rows = 2; }
  if (box.contains(document.activeElement)) document.activeElement.blur();   // it is about to be made again
  const t = ed.teams, all = T.parts(), n = T.count(), extra = ed.s0.length - n, battle = t.battles.length > 0;
  let h = '';
  if (t.wrong > n) h += `<div class="tm-info"><b>Team count corrected</b><br>This map was set to ${t.wrong} teams but has ${n}
    base${n === 1 ? '' : 's'}. Save to make it a ${n}-team map.</div>`;
  h += `<div class="tm-head"><h3>Teams <span class="hint">${ed.s0.length} on the map</span></h3>
    <button class="tm-link" data-do="add"${T.room() ? '' : ' disabled'}>+ Add team</button></div>
    <div class="hint">${!battle ? 'The team at the top is yours.' : n < 2 ? 'Add one more team: a battle needs two.'
    : (n === 2 ? 'For 2 players.' : `For 2 ${n === 3 ? 'or' : 'to'} ${n} players.`) + ' Drag to change the order: the first team is player 1.'}
    ${T.room() ? '' : T.FULL()}</div>`;
  h += all.map((p, i) => row(p, i, i >= n)).join('');
  if (extra > 0) h += `<div class="tm-info">Only the first ${n} teams play: ${cfg.port ? 'the level this map is made from' : 'a battle'}
    has room for ${n}.</div>`;
  if (battle && n > 1) {
    const fixed = t.starts === 'fixed';
    h += `<h4>Starting bases</h4>${seg('starts', [['fixed', 'As numbered'], ['shuffled', 'Shuffled']], t.starts)}
      <div class="hint">${fixed ? 'Player 1 always starts at the base marked ★, player 2 at the second, and so on.'
      : t.battles.some(b => b === 'capture' || b === 'bombball')
        ? 'Death Match, Domination and every online battle draw the bases; ★ counts only in Capture and Bomb Ball on one PC.'
        : 'Every battle draws who starts where; ★ does not count.'}</div>`;
    h += '<h4>Alliances</h4>' + (n < 3 ? '<div class="hint">With three teams or more they can be on sides.</div>' : allies(n, t));
  }
  box.innerHTML = h;
}

const seg = (name, opts, now) => `<div class="tm-seg">${opts.map(([v, label]) =>
  `<button data-do="${name}" data-v="${v}" aria-pressed="${v === now}">${label}</button>`).join('')}</div>`;
const chip = (i, drag) => `<span class="tm-n" style="background:${T.COLORS[i % 4]}"${drag ? ` draggable="true" data-chip="${i}"` : ''}>${i + 1}</span>`;

function row(p, i, off) {
  const t = store.ed.teams, battle = t.battles.length > 0;
  const crates = T.cratesNear(p), want = T.wantsCrates();
  const part = (ok, name) => `<span class="${ok ? 'tm-ok' : 'tm-no'}">${ok ? '✓' : '!'} ${name}</span>`;
  const fix = (what, text, label) => `<div class="tm-fix">${text} <button class="tm-link" data-do="part" data-v="${what}">${label}</button></div>`;
  const side = t.allies === 'sides' && !off ? store.ed.s0[i][T.SIDE] || 0 : -1;
  const on = selection().some(s => s.k === 's0' && s.i === i);
  return `<div class="tm-row${on ? ' sel' : ''}${off ? ' off' : ''}" draggable="true" data-i="${i}">
    <div class="tm-line"><span class="tm-grip" aria-hidden="true">⠿</span>${chip(i)}<b>Team ${i + 1}</b>
      ${side >= 0 ? `<button class="tm-side s${side}" data-do="side" title="Side ${T.SIDE_NAMES[side]}: click for the next side">${T.SIDE_NAMES[side]}</button>` : ''}
      <span class="tm-gap"></span>
      ${off ? '<span class="hint">not used</span>' : i === 0
    ? `<span class="tm-p1${battle && t.starts !== 'fixed' ? ' dim' : ''}">★ ${battle ? 'Player 1' : 'You'}</span>`
    : battle ? '<button class="tm-link" data-do="p1">Make player 1</button>' : ''}
      <button class="tm-more" data-do="menu" aria-label="Team ${i + 1}: more">⋯</button></div>
    ${off ? '</div>' : `<div class="tm-parts">${part(true, 'Pad')}${part(p.house, 'House')}${part(p.flag, 'Flag')}${want ? part(crates, 'Crates') : ''}</div>
    ${p.house ? '' : fix('house', 'No house of its own.', 'Add a house')}
    ${p.flag ? '' : fix('flag', 'No flag pole of its own.', 'Add a flag')}
    ${crates || !want ? '' : fix('crates', 'No crates fall near this base.', 'Add a crate zone')}</div>`}`;
}

function allies(n, t) {
  let h = seg('allies', [['none', 'Free for all'], ['sides', 'Sides']], t.allies);
  if (t.allies === 'custom') return h + `<div class="tm-info">This map's script has alliances of its own, which are not two or more
    sides. They stay as they are until you choose here.</div>`;
  if (t.allies !== 'sides') return h;
  const side = [...Array(n).keys()].map(i => store.ed.s0[i][T.SIDE] || 0);
  const shown = Math.min(n, 4, Math.max(rows, Math.max(...side) + 1));
  for (let s = 0; s < shown; s++) {
    const in_ = side.map((v, i) => (v === s ? chip(i, true) : '')).join('');
    h += `<div class="tm-drop" data-side="${s}"><span class="tm-side s${s}">${T.SIDE_NAMES[s]}</span>${in_ || '<span class="hint">drag a team here</span>'}</div>`;
  }
  if (shown < Math.min(n, 4)) h += '<button class="tm-link" data-do="addside">+ Side</button>';
  const has = b => t.battles.includes(b), points = t.battles.some(b => b !== 'deathmatch');
  h += '<div class="tm-info">' + [
    has('deathmatch') ? '<b>Death Match:</b> a side wins when none of its enemies is left. A team with nobody left when its side wins does not count as a winner.' : '',
    points ? '<b>Domination, Capture, Bomb Ball:</b> allies can\'t hurt each other, but points stay per team.' : '',
    t.starts === 'fixed' ? '' : 'Choose <b>As numbered</b> above to keep allies where you put them.',
  ].filter(Boolean).join('<br>') + '</div>';
  if (side[0] === side[1]) h += `<div class="tm-info warn">Put teams 1 and 2 on different sides: in a battle with only two teams they would
    have nobody to fight, and it would be over at once.</div>`;
  return h;
}

function menu(i, x, y) {
  const n = store.ed.s0.length;
  openMenu(x, y, [
    { label: 'Show on the map', run: () => show(i) },
    ...(T.room() ? [{ label: 'Copy team', run: () => armCopy(i) }] : []),
    ...(i > 0 ? [{ label: 'Move up', run: () => act(() => T.moveTeam(i, i - 1)) }] : []),
    ...(i < n - 1 ? [{ label: 'Move down', run: () => act(() => T.moveTeam(i, i + 1)) }] : []),
    ...(n > 1 ? ['-', { label: 'Delete team', danger: true, run: () => {
      act(() => T.deleteTeam(i));
      if (store.ed.s0.length < n) store.say(`Team ${i + 1} deleted with its base. Undo brings it back.`);
    } }] : []),
  ]);
}
const show = i => store.apply(() => setSelection(T.ownParts(i).map(o => ({ k: o.k, i: o.i }))), 'select');

export function wire() {
  const box = $('lv-teamlist');
  const team = e => { const r = e.target.closest('.tm-row'); return r ? +r.dataset.i : -1; };
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), i = team(e);
    if (!b) { if (i >= 0) show(i); return; }
    const v = b.dataset.v, t = store.ed.teams;
    if (b.dataset.do === 'add') armQuick('kit');
    else if (b.dataset.do === 'p1') act(() => T.makePlayer1(i));
    else if (b.dataset.do === 'part') act(() => T.addPart(i, v));
    else if (b.dataset.do === 'starts') act(() => { t.starts = v; });
    else if (b.dataset.do === 'allies' && v !== t.allies) act(() => { T.setAllies(v); if (v === 'sides') t.starts = 'fixed'; });
    else if (b.dataset.do === 'side') act(() => {
      const n = Math.min(T.count(), 4), most = Math.max(rows, ...store.ed.s0.map(p => (p[T.SIDE] || 0) + 1));
      return T.setSide(i, ((store.ed.s0[i][T.SIDE] || 0) + 1) % Math.min(n, most));
    });
    else if (b.dataset.do === 'addside') { rows = Math.max(rows, ...store.ed.s0.map(p => (p[T.SIDE] || 0) + 1)) + 1; render(); }
    else if (b.dataset.do === 'menu') { const r = b.getBoundingClientRect(); menu(i, r.left, r.bottom + 2); }
  });
  box.addEventListener('contextmenu', e => { if (team(e) >= 0) { e.preventDefault(); menu(team(e), e.clientX, e.clientY); } });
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
