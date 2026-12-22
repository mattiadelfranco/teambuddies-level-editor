// What the map's package says about it (docs/TBMAP_FORMAT.md): its battles, in the Rules section, and its name, author,
// description, music and loading picture, in Map info. They are saved with the map; outside the launcher Export makes
// the package.
import { store } from './store.js';
import { api, cfg } from './api.js';
import { mapName } from './statics.js';
import { count, sidesNow } from './teams.js';
import { esc } from './card.js';

const $ = id => document.getElementById(id);
// The BATTLE SELECT maps that have each battle (the game's map table; record types 1 death match, 2 capture,
// 3 domination, 4 bomb ball): the rules a battle of this map can take
const BATTLES = [
  { key: 'deathmatch', label: 'Death Match', maps: [0, 6, 8, 11, 17, 21, 25, 31], text: 'The last team alive wins.' },
  { key: 'bombball', label: 'Bomb Ball', maps: [34, 42, 43, 44], text: 'Carry the ball bomb to an enemy’s base.' },
  { key: 'domination', label: 'Domination', maps: [35, 36, 37, 45], text: 'Hold the zones to score points.' },
  { key: 'capture', label: 'Capture', maps: [38, 39, 40, 41], text: 'Bring the other teams’ animals home.' },
];
const base = () => +store.entry - 512;
export const canExport = () => base() >= 0 && base() <= 45;      // the BATTLE SELECT maps

const all = {};           // by level: {id, name, author, ..., touched: not in the package yet}
let info = null;

async function load() {
  const entry = store.entry;
  if (!all[entry]) {
    let s = {};
    try { s = await api.tbmap(entry); } catch (e) {}
    all[entry] = {
      id: s.id || '', name: s.name || (cfg.map && cfg.map.name) || localStorage.getItem('tbmapName:' + entry) || mapName(entry - 512),
      author: s.author || localStorage.getItem('tbmapAuthor') || '', description: s.description || '',
      battles: (s.battles || []).map(b => ({ ...b })), music: s.music === undefined ? null : s.music, hasSong: !!s.hasSong, hasPicture: !!s.hasPicture,
      song: null, songName: '', songClear: false, loading: null, loadingName: '', loadingClear: false, touched: false,
    };
  }
  if (store.entry !== entry) return;
  info = all[entry];
  render(true);
}
export const touched = () => !!(info && info === all[store.entry] && info.touched);

function touch(fn) {
  fn(info);
  info.touched = true;
  if (cfg.map && cfg.map.entry) $('mapname').textContent = info.name || 'Custom map';
  store.emit('info');
}

// ---- Rules: which battles ----
// those chosen, or those of the map this one is made from when none is
const playedNow = () => (info.battles.length ? info.battles : BATTLES.filter(t => t.maps.includes(base())).map(t => ({ type: t.key, players: Math.max(2, count()) })));
function battles() {
  const n = count(), six = t => !(t.key === 'deathmatch' && sidesNow());      // the bases the game adds are on no side
  const players = (t, b) => [...new Set([Math.max(2, n), ...(six(t) && n === 4 ? [5, 6] : []), ...(b && b.players > 4 ? [b.players] : [])])];
  $('ru-battles').innerHTML = `<h3>Battles to play here</h3>
    <p class="hint">Turn on those this map appears in. With none on, it takes those of ${esc(mapName(base()))}, the map it is made from.</p>
    ${BATTLES.map(t => {
      const b = playedNow().find(x => x.type === t.key);
      return `<div class="battle"><label class="switch"><input type="checkbox" data-bt="${t.key}"${b ? ' checked' : ''}><b>${t.label}</b> <small>${t.text}</small></label>
        ${b ? `<div class="field"><label>Players, up to</label><select data-pl="${t.key}">${players(t, b).map(k =>
          `<option value="${k}"${b.players === k ? ' selected' : ''}>${k}${k > n && k > 4 ? ' (online)' : ''}</option>`).join('')}</select></div>
        <div class="field"><label>Rules</label><select data-ru="${t.key}"><option value="">as they are now</option>${t.maps.map(m =>
          `<option value="${m}"${b.rules === m ? ' selected' : ''}>those of ${esc(mapName(m))}</option>`).join('')}</select></div>` : ''}</div>`;
    }).join('')}`;
}

// ---- Map info ----
function form() {
  const file = (k, accept, has, name, clear, what) => `<div class="field"><label>${what}</label><span class="file">
    <label class="pill">Choose a file<input type="file" data-file="${k}" accept="${accept}"></label>
    <small>${esc(name || (has && !clear ? 'It has one' : 'None'))}</small>${has && !clear || name ? ` <button type="button" class="link" data-clear="${k}">Remove</button>` : ''}</span></div>`;
  $('in-form').innerHTML = `<div class="stack"><label for="in-name">Name</label><input id="in-name" type="text" data-in="name" maxlength="60" value="${esc(info.name)}"></div>
    <div class="stack"><label for="in-author">Made by</label><input id="in-author" type="text" data-in="author" maxlength="60" value="${esc(info.author)}"></div>
    <div class="stack"><label for="in-desc">Description</label><textarea id="in-desc" data-in="description" rows="3">${esc(info.description)}</textarea></div>
    <div class="box"><h3>Music</h3>
      <div class="field"><label for="in-music">Track</label><select id="in-music" data-in="music"><option value="">as ${esc(mapName(base()))}</option>${
        Array.from({ length: 8 }, (_, i) => `<option value="${i}"${info.music === i ? ' selected' : ''}>Track ${i + 1}</option>`).join('')}</select></div>
      ${file('song', '.mp3,audio/mpeg', info.hasSong, info.songName, info.songClear, 'Your own song')}
      <p class="hint">An MP3 of at most 24 MB. It plays in place of the track.</p></div>
    <div class="box"><h3>Loading picture</h3>
      ${file('loading', 'image/png', info.hasPicture, info.loadingName, info.loadingClear, 'Picture')}
      <p class="hint">A PNG of any size, shown at 640 x 512 while the battle loads.</p></div>
    ${cfg.map && cfg.map.entry ? '' : '<p class="hint">These go into the package that Export .tbmap makes.</p>'}`;
}

let was = '';
export function render(now) {
  if (!info || info !== all[store.entry]) return;
  if (!canExport()) {
    $('ru-battles').innerHTML = '<h3>Battles to play here</h3><p class="hint">Only the maps of BATTLE SELECT can be chosen for a battle.</p>';
    $('in-form').innerHTML = '<p class="hint">Only the maps of BATTLE SELECT can go in a package of their own.</p>';
    return;
  }
  const key = JSON.stringify([store.entry, info.battles, count(), sidesNow()]);
  if (key !== was || now) { was = key; battles(); }
  if (now) form();
}

const read = (f, how) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.split(',')[1]);
  r.onerror = () => no(new Error('that file could not be read'));
  r[how](f);
});

export function wire() {
  $('ru-battles').addEventListener('change', e => {
    const { bt, pl, ru } = e.target.dataset, b = t => info.battles.find(x => x.type === t);
    touch(q => {
      q.battles = playedNow();
      if (bt) {
        q.battles = q.battles.filter(x => x.type !== bt);
        if (e.target.checked) q.battles.push({ type: bt, players: Math.max(2, count()) });
        if (q.battles.length) store.ed.teams.battles = q.battles.map(x => x.type);
      } else if (pl) b(pl).players = +e.target.value;
      else if (ru) { if (e.target.value === '') delete b(ru).rules; else b(ru).rules = +e.target.value; }
    });
  });
  const F = $('in-form');
  F.addEventListener('input', e => { const k = e.target.dataset.in; if (k && k !== 'music') touch(q => { q[k] = e.target.value; }); });
  F.addEventListener('change', async e => {
    const { file } = e.target.dataset;
    if (e.target.dataset.in === 'music') touch(q => { q.music = e.target.value === '' ? null : +e.target.value; });
    const f = file && e.target.files[0], mine = info;
    if (!f) return;
    if (file === 'song' && f.size > 24 * 1024 * 1024) { store.say(`⚠ That song is ${Math.round(f.size / 1048576)} MB. The most is 24 MB.`); e.target.value = ''; return; }
    try {
      mine[file] = await read(f, 'readAsDataURL');
      touch(() => { mine[file + 'Name'] = f.name; mine[file + 'Clear'] = false; mine.touched = true; });
      form();
    } catch (x) { store.say('⚠ ' + x.message); }
  });
  F.addEventListener('click', e => {
    const k = e.target.dataset.clear;
    if (k) { touch(q => { q[k] = null; q[k + 'Name'] = ''; q[k + 'Clear'] = true; }); form(); }
  });
  store.onChange(what => { if (what === 'level') load(); else if (what !== 'log' && what !== 'spots') render(); });
}

// writes them into the package; the launcher's game has it at once
async function pack() {
  const q = info, sent = JSON.stringify(q);
  const r = await api.exportTbmap({ entry: store.entry, name: q.name || 'Custom map', author: q.author, description: q.description, id: q.id,
    battles: q.battles, music: q.music, loadingClear: q.loadingClear, songClear: q.songClear,
    ...(q.loading ? { loading: q.loading } : {}), ...(q.song ? { song: q.song } : {}) });
  localStorage.setItem('tbmapName:' + store.entry, q.name);
  localStorage.setItem('tbmapAuthor', q.author);
  if (r.manifest && r.manifest.id) q.id = r.manifest.id;
  if (JSON.stringify({ ...q, id: JSON.parse(sent).id }) === sent) {
    Object.assign(q, { hasSong: q.song ? true : q.hasSong && !q.songClear, hasPicture: q.loading ? true : q.hasPicture && !q.loadingClear,
      song: null, songName: '', songClear: false, loading: null, loadingName: '', loadingClear: false, touched: false });
    form();
  }
  return r;
}

let saving = false;
export async function save() {
  if (saving) return;
  saving = true;
  document.body.classList.add('saving');
  try {
    const mine = cfg.map && cfg.map.entry, r = await store.save();
    if (!r.ok) { store.say('⚠ Not saved: ' + (r.err || 'the editor gave no reason') + '. Your changes are still here: try again.'); return; }
    let notes = [];
    if (mine && touched()) notes = (await pack()).warnings || [];
    if (r.mission && r.mission.note) notes.push(r.mission.note);
    store.say((mine ? `Saved. In the game: BATTLE SELECT, Maps, “${info.name}”.` : 'Saved.') + (notes.length ? ' ⚠ ' + notes.join(' ') : ''));
    localStorage.setItem('tbSavedOnce', '1');
    store.emit('info');
  } catch (e) {
    store.say('⚠ Not saved: ' + e.message + '. Your changes are still here: try again.');
  } finally { saving = false; document.body.classList.remove('saving'); }
}

export async function exportMap() {
  if (!canExport()) { store.say('⚠ Only the maps of BATTLE SELECT can be exported.'); return; }
  if (store.dirty) await save();
  if (store.dirty) return;      // it could not be saved: the page says why
  store.say('Making the package…');
  try {
    const r = await pack();
    store.emit('info');
    store.say(`Exported to ${r.path}. ${r.copied ? 'It is in the game too.' : 'Put it in the maps folder next to the PC game.'}`
      + ((r.warnings || []).length ? ' ⚠ ' + r.warnings.join(' ') : ''));
  } catch (e) { store.say('⚠ Not exported: ' + e.message); }
}
