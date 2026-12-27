// Weapons: what the game's weapons and their shots do, changed number by number (docs/FORMATS.md, "Weapon sets").
// A set holds only what differs from the game. It is either the map's own (store.ed.weapons: saved with the map, in
// its .tbmap as weapons.json) or one on its own (a .tbweapons file in the sets' folder, tools/tb_weapons.py).
import { api, cfg } from './api.js';
import { store } from './store.js';
import { title } from './statics.js';
import { pickWindow, toyName } from './itempicker.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (label, cls, onclick) => {
  const b = el('button', cls, label);
  b.type = 'button';
  b.onclick = onclick;
  return b;
};
const copy = o => JSON.parse(JSON.stringify(o || {}));

let game = null;               // the game's own values, from the player's disc (/api/weapons)
let sets = [];                 // the sets on their own: [{file, name, author, weapons, shots, toys}]
const drafts = {};             // those opened here, by file ('' a new one): {file, name, author, numbers, dirty}
let target = 'map';            // 'map', or a draft's key
let filter = 'hand', query = '';

// ---- the set being changed ----
const numbers = () => (target === 'map' ? store.ed.weapons : drafts[target].numbers);
function change(fn) {
  if (target === 'map') store.apply(s => { fn(s.ed.weapons); s.ed.weaponsTouched = true; });
  else { fn(drafts[target].numbers); drafts[target].dirty = true; render(); }
}
const own = (part, n) => (part === 'toys' ? game.toys[n] || {} : game[part][n]);
const changed = (part, n, field) => ((numbers()[part] || {})[n] || {})[field] !== undefined;
const get = (part, n, field) => (changed(part, n, field) ? numbers()[part][n][field] : own(part, n)[field]);
function put(part, n, field, value) {
  change(all => {
    const rec = (all[part] = all[part] || {})[n] = (all[part] || {})[n] || {};
    if (value === own(part, n)[field] || value === undefined) delete rec[field]; else rec[field] = value;
    if (!Object.keys(rec).length) delete all[part][n];
    if (!Object.keys(all[part]).length) delete all[part];
  });
}
const count = (all = numbers()) => ['weapons', 'shots', 'toys'].reduce((n, p) => n + Object.values(all[p] || {}).reduce((m, r) => m + Object.keys(r).length, 0), 0);

// ---- names and pictures ----
const toysOf = n => Object.keys(game.toys).map(Number).filter(t => get('toys', t, 'weapon') === n);
const nameOfToy = t => (changed('toys', t, 'name_en') ? get('toys', t, 'name_en') : toyName(t));
function weaponName(n) {
  const w = game.weapons[n], toys = toysOf(n);
  if (toys.length) return title(nameOfToy(toys[0]));
  if (w.toys.length) return toyName(w.toys[0]) + ' (no toy gives it now)';
  if (w.vehicles.length) return 'Weapon of ' + toyName(w.vehicles[0]) + (w.vehicles.length > 1 ? ` and ${w.vehicles.length - 1} more` : '');
  return `Weapon ${n}`;
}
// as the game has it, whatever the set says: for "the game's: ..."
const gameName = n => { const w = game.weapons[n]; return w.toys.length ? toyName(w.toys[0]) : weaponName(n); };
const kind = n => { const w = game.weapons[n]; return w.toys.length ? 'hand' : w.vehicles.length ? 'vehicle' : 'other'; };
const shotName = s => `${s} · ` + (game.shots[s].weapons.length ? game.shots[s].weapons.slice(0, 3).map(w => (game.weapons[w].toys.length ? toyName(game.weapons[w].toys[0]) : weaponName(w))).join(', ')
  + (game.shots[s].weapons.length > 3 ? '…' : '') : 'no weapon of the game fires it');
function picture(n) {
  const box = el('span', 'toy-pic'), toy = toysOf(n)[0] ?? game.weapons[n].toys[0];
  box.classList.add('wp-pic');
  if (toy === undefined) return box;
  api.toyIcons().then(all => { if (all[toy]) { const im = new Image(); im.alt = ''; im.className = 'px'; im.src = all[toy]; box.append(im); } }).catch(() => {});
  return box;
}

// ---- the fields, in the sections of a weapon's window: [part, field, label, kind, help]; part w the weapon, s its
// shot; kinds: n a number, t ticks, a an angle, b yes or no, or a list. Only the first section starts open ----
const SHOT_CLASSES = { 1: 'A beam or a jet', 2: 'Flies straight', 3: 'Thrown, with a fuse', 4: 'Seeks its target', 6: 'Frees other shots', 7: 'A patch on the ground' };
const SECTIONS = [
  ['Basics', 'What most changes how it plays.', [
    ['w', 'start_ammo', 'Ammo it comes with', 'n'], ['w', 'ammo_per_shot', 'Ammo a shot takes', 'n'],
    ['s', 'damage', 'Damage of a hit', 'n'], ['s', 'blast_radius', 'Blast reaches', 'n', 'Under 65, only what it hits.'],
    ['w', 'ticks_between_shots', 'Time between two shots', 't'], ['s', 'range', 'Flies as far as', 'n']]],
  ['Firing', 'Bursts, pellets, how the shot leaves the weapon.', [
    ['w', 'shots_per_trigger', 'Shots at once', 'n', 'A shotgun\'s pellets.'], ['w', 'shots_per_burst', 'Shots in a burst', 'n'],
    ['w', 'pause_after_burst', 'Pause after a burst', 't'], ['w', 'spread', 'Spread', 'a', 'How far a shot may leave the aim.'],
    ['w', 'launch_speed', 'Speed as it leaves', 'n'], ['w', 'launch_elevation', 'Angle, upwards', 'a'],
    ['w', 'recoil', 'Recoil', 'n', 'How hard it pushes its Buddy back.'],
    ['w', 'fire_on_release', 'Fires when the button is let go', 'b'],
    ['w', 'thrown', 'Thrown like a grenade', 'b', 'At the angle above, whatever the height of the aim.'],
    ['w', 'lock_min_distance', 'The aim locks from', 'n'], ['w', 'lock_max_distance', 'The aim locks up to', 'n']]],
  ['The shot', 'What it fires and how that flies, hits and looks.', [
    ['w', 'shot', 'It fires', 'shot'], ['s', 'class', 'Kind of shot', 'class'],
    ['s', 'knockback', 'Pushes what it hits', 'n'], ['s', 'temperature', 'Heat', 'n', 'Above 0 it burns, below 0 it freezes.'],
    ['s', 'max_speed', 'Top speed', 'n'], ['s', 'acceleration', 'Speeds up by', 'n'], ['s', 'gravity', 'Falls by', 'n'],
    ['s', 'bounce', 'Bounce', 'n'], ['s', 'fuse_ticks', 'Fuse', 't', '-30: none.'],
    ['s', 'trail_like', 'Leaves the trail of', 'shot'], ['s', 'launch_effect_like', 'Leaves the weapon like', 'shot'],
    ['s', 'end_effect_like', 'Ends like', 'shot'],
    ['s', 'child_shot', 'When it goes off it frees', 'shot'], ['s', 'child_count', 'How many of them', 'n'],
    ['s', 'homing_turn', 'Seeking: turns by', 'n'], ['s', 'homing_speed', 'Seeking: speed', 'n'], ['s', 'seek_distance', 'Seeking: sees as far as', 'n'],
    ['s', 'seek_cone', 'Seeking: sees within', 'a'], ['s', 'retarget_ticks', 'Seeking: looks again every', 't']]],
  ['Sound and look', 'Borrowed from another weapon of the game.', [
    ['w', 'sounds_like', 'Sounds like', 'weapon', 'Its shot, the sound that lasts while it fires, its hit.'],
    ['w', 'model_folder', 'Looks like', 'folder', 'Its model in hand, its Buddy\'s poses and its toy\'s files.'],
    ['w', 'lasting_sound', 'Its sound goes on while it fires', 'b', 'As a flame thrower\'s; else one sound a shot.'],
    ['w', 'upgraded', 'Marked as an upgraded weapon', 'b']]],
  ['Computer players', 'How the computer\'s Buddies choose and use it.', [
    ['w', 'ai_value', 'How much they want it', 'n'], ['w', 'ai_range', 'They use it from', 'n'], ['w', 'ai_distance', 'They like to use it from', 'n']]],
];
const openNow = new Set(['Basics']);
const unit = (kind, v) => (kind === 't' ? (v < 0 ? '' : `${(v / 25).toFixed(2).replace(/\.?0+$/, '')} s`) : kind === 'a' ? `${Math.round(v * 3600 / 4096) / 10}°` : '');

function options(kind, plain) {
  if (kind === 'weapon') return game.weapons.map((w, n) => [n, plain ? gameName(n) : weaponName(n)]);
  if (kind === 'shot') return game.shots.map((s, n) => [n, shotName(n)]);
  if (kind === 'class') return Object.entries(SHOT_CLASSES).map(([n, t]) => [+n, t]);
  if (kind === 'icon') return Object.entries(game.toys).filter(([, t]) => t.icon >= 36 && t.icon <= 62).sort((a, b) => a[1].icon - b[1].icon).map(([t, v]) => [v.icon, toyName(+t) + '\'s']);
  // a folder of weapon files: the game's weapon it belongs to, or one of the spare ones
  const by = {};
  game.weapons.forEach((w, n) => { if (w.folder && by[w.model_folder] === undefined) by[w.model_folder] = gameName(n); });
  for (const [f, name] of Object.entries(game.folders)) by[f] = name + ' (never used by the game)';
  return Object.entries(by).map(([f, name]) => [+f, name]).sort((a, b) => a[1].localeCompare(b[1]));
}

// one field of a weapon, a shot or a toy: the row follows the set (its value, whether it is the game's)
function field(part, n, [name, label, kind, help], redraw) {
  const row = el('div', 'wp-field'), id = `wp-${part}-${n}-${name}`, [low, high] = (game.fields[part] || {})[name] || [0, 0];
  const was = own(part, n)[name], back = button('↺', 'wp-back', () => { put(part, n, name, undefined); redraw(); });
  back.title = 'Back to the game\'s';
  back.setAttribute('aria-label', `${label}: back to the game's`);
  const note = el('small');
  let input;
  const set = v => { put(part, n, name, v); redraw(); };
  if (kind === 'b') {
    const tick = el('label', 'tick');
    input = Object.assign(el('input'), { type: 'checkbox', id, checked: !!get(part, n, name) });
    input.onchange = () => set(input.checked ? 1 : 0);
    tick.append(input, el('span', '', label));
    row.append(tick);
  } else {
    row.append(Object.assign(el('label', '', label), { htmlFor: id }));
    if (kind === 'n' || kind === 't' || kind === 'a') {
      input = Object.assign(el('input'), { type: 'number', id, min: low, max: high, step: 1, value: get(part, n, name) });
      input.onchange = () => {
        const v = Math.round(+input.value);
        if (input.value === '' || !(v >= low && v <= high)) { input.value = get(part, n, name); store.say(`⚠ ${label}: a whole number from ${low} to ${high}.`); return; }
        set(v);
      };
    } else {
      input = Object.assign(el('select'), { id });
      const now = get(part, n, name), list = options(kind);
      if (!list.some(([v]) => v === now)) list.unshift([now, now === null || now < 0 ? 'None' : String(now)]);
      for (const [v, text] of list) input.append(Object.assign(el('option', '', text), { value: String(v), selected: v === now }));
      input.onchange = () => set(input.value === 'null' ? undefined : +input.value);
    }
    row.append(input);
  }
  const isChanged = changed(part, n, name);
  row.classList.toggle('changed', isChanged);
  const u = unit(kind, get(part, n, name)), gameText = kind === 'b' ? (was ? 'yes' : 'no') : input.tagName === 'SELECT' ? (options(kind, true).find(([v]) => v === was) || [0, was === null || was < 0 ? 'none' : was])[1] : was;
  note.textContent = [u, isChanged ? `the game's: ${gameText}` : '', help || ''].filter(Boolean).join(' · ');
  if (isChanged) row.append(back);
  if (note.textContent) row.append(note);
  return row;
}


// ---- a toy that gives the weapon: its names in the game's three languages and its picture ----
function toyBox(n, t, redraw) {
  const b = el('div', 'wp-toy');
  b.append(el('b', '', `Toy: ${toyName(t)}` + (game.toys[t].weapon !== n ? ' (its place)' : '')));
  for (const [key, lang] of [['name_en', 'English'], ['name_it', 'Italian'], ['name_es', 'Spanish']]) {
    const row = el('div', 'wp-field'), id = `wp-toy-${t}-${key}`;
    const input = Object.assign(el('input'), { type: 'text', id, maxLength: 28, value: get('toys', t, key) || '' });
    input.onchange = () => {
      const v = input.value.trim();
      if (v && !/^[\x20-\x7e]{1,28}$/.test(v)) { input.value = get('toys', t, key) || ''; store.say('⚠ A name is 1 to 28 plain letters, digits or signs (no accents).'); return; }
      put('toys', t, key, v || undefined); redraw();
    };
    row.classList.toggle('changed', changed('toys', t, key));
    row.append(Object.assign(el('label', '', `Name, ${lang}`), { htmlFor: id }), input);
    b.append(row);
  }
  b.append(field('toys', t, ['icon', 'Picture', 'icon'], redraw));
  if (game.toys[t].weapon !== n) b.append(button(`Give the toy back to ${weaponName(game.toys[t].weapon)}`, 'link', () => { put('toys', t, 'weapon', undefined); redraw(); }));
  return b;
}

function toyPart(n, redraw) {
  const rows = toysOf(n).map(t => toyBox(n, t, redraw));
  if (!rows.length) rows.push(el('p', 'hint', 'No toy gives this weapon: crates can\'t build it. Give it the place of a weapon toy and it can be built, with a name of its own.'));
  const row = el('div', 'wp-field'), pick = Object.assign(el('select'), { id: `wp-place-${n}` });
  pick.append(Object.assign(el('option', '', 'Choose a toy…'), { value: '' }));
  for (const t of Object.keys(game.toys).map(Number).filter(t => get('toys', t, 'weapon') !== n).sort((a, b) => toyName(a).localeCompare(toyName(b))))
    pick.append(Object.assign(el('option', '', toyName(t)), { value: t }));
  pick.onchange = () => { if (pick.value !== '') { put('toys', +pick.value, 'weapon', n); redraw(); } };
  row.append(Object.assign(el('label', '', 'Take the place of'), { htmlFor: pick.id }), pick,
    el('small', '', 'That toy then gives this weapon; the weapon it gave has no toy any more.'));
  rows.push(row);
  return rows;
}

// ---- the window of one weapon, over the map ----
const perSecond = n => {
  const burst = Math.max(1, get('weapons', n, 'shots_per_burst')), gap = get('weapons', n, 'ticks_between_shots') + 1, pause = get('weapons', n, 'pause_after_burst');
  return 25 * burst / (burst * gap + pause);
};
// what the numbers come to, in a player's words
function summary(n) {
  const s = get('weapons', n, 'shot'), ammo = get('weapons', n, 'start_ammo'), per = get('weapons', n, 'ammo_per_shot'), at = get('weapons', n, 'shots_per_trigger');
  const box = el('div', 'wp-sum'), fact = (big, small) => { const f = el('div'); f.append(el('b', '', big), el('small', '', small)); box.append(f); };
  fact(per ? String(Math.floor(ammo / per)) : '∞', per ? 'shots before it is empty' : 'shots: it uses no ammo');
  fact(perSecond(n).toFixed(1).replace(/\.0$/, ''), 'shots a second');
  fact(String(get('shots', s, 'damage') * at), at > 1 ? `damage, ${at} hits at once` : 'damage a hit');
  fact(get('shots', s, 'blast_radius') >= 65 ? 'Yes' : 'No', 'blast around the hit');
  return box;
}
const changedIn = (n, s, fields) => fields.filter(([part, name]) => (part === 'w' ? changed('weapons', n, name) : changed('shots', s, name))).length;

function open(n) {
  const w = pickWindow({ title: weaponName(n), sub: '', picture: picture(n) }), win = w.top.parentNode;
  win.classList.add('wp-win');
  const foot = el('div', 'wp-foot');
  win.append(foot);
  function redraw() {
    const at = w.grid.scrollTop, focus = document.activeElement && document.activeElement.id;
    const s = get('weapons', n, 'shot'), others = game.weapons.map((_, k) => k).filter(k => k !== n && get('weapons', k, 'shot') === s);
    const has = Object.keys((numbers().weapons || {})[n] || {}).length + Object.keys((numbers().shots || {})[s] || {}).length;
    w.top.querySelector('h2').textContent = weaponName(n);
    w.top.querySelector('.hint').textContent = ({ hand: 'Hand weapon', vehicle: 'Weapon of a vehicle or a turret', other: 'Not used by the game' })[kind(n)]
      + (has ? ` · ${has} number${has > 1 ? 's' : ''} changed` : ' · as in the game');
    w.grid.replaceChildren(summary(n));
    if (game.weapons[n].own_code) w.grid.append(el('div', 'rc-warn', 'The game has code of its own for this weapon: the numbers change, what it does stays.'));
    const shared = others.length ? `Its shot is also fired by ${others.slice(0, 3).map(weaponName).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}: what you change of the shot changes for them too.` : '';
    const section = (name, hint, rows, n2) => {
      const d = el('details', 'wp-sec'), sum = el('summary'), body = el('div', 'wp-fields');
      d.open = openNow.has(name);
      d.ontoggle = () => { if (d.open) openNow.add(name); else openNow.delete(name); };
      sum.append(el('b', '', name), el('small', '', hint));
      if (n2) sum.append(el('em', '', `${n2} changed`));
      body.append(...rows);
      d.append(sum, body);
      return d;
    };
    for (const [name, hint, fields] of SECTIONS) {
      const rows = fields.map(([part, ...f]) => { const r = field(part === 'w' ? 'weapons' : 'shots', part === 'w' ? n : s, f, redraw); if (part === 's') r.classList.add('of-shot'); return r; });
      if (shared && fields.some(f => f[0] === 's')) rows.push(el('p', 'wp-shared', '◆ ' + shared));
      w.grid.append(section(name, hint, rows, changedIn(n, s, fields)));
    }
    const toys = toysOf(n);
    w.grid.append(section('Toy and name', toys.length ? 'What crates build, and what it is called.' : 'No toy gives it: crates can\'t build it yet.', toyPart(n, redraw),
      toys.reduce((m, t) => m + Object.keys((numbers().toys || {})[t] || {}).length, 0)));
    const reset = button('Back to the game\'s', 'pill', () => {
      change(all => { for (const [part, k] of [['weapons', n], ['shots', s]]) if (all[part]) { delete all[part][k]; if (!Object.keys(all[part]).length) delete all[part]; } });
      redraw();
    });
    reset.disabled = !has;
    reset.title = others.length ? 'This weapon and its shot' : '';
    foot.replaceChildren(reset, el('span', 'grow'), button('Done', 'pill main', () => w.close()));
    w.grid.scrollTop = at;
    if (focus && $(focus)) $(focus).focus();
  }
  redraw();
  return w.open().then(render);
}

// ---- the sets on their own ----
async function loadSets() { try { sets = (await api.weaponSets()).sets; } catch (e) { sets = []; } }
async function choose(key) {
  if (key !== 'map' && key !== '' && !drafts[key]) {
    try { const s = await api.weaponSet(key); drafts[key] = { file: s.file, name: s.name, author: s.author, numbers: s.numbers, dirty: false }; } catch (e) { store.say('⚠ ' + e.message); return; }
  }
  if (key === '' && !drafts['']) drafts[''] = { file: '', name: 'My weapons', author: '', numbers: {}, dirty: true };
  target = key;
  render();
}
async function saveSet() {
  const d = drafts[target];
  try {
    const r = await api.saveWeaponSet({ file: d.file, name: d.name, author: d.author, numbers: d.numbers });
    if (!r.ok) throw new Error(r.err);
    delete drafts[target];
    drafts[r.file] = { ...d, file: r.file, dirty: false };
    target = r.file;
    await loadSets();
    store.say(`Saved the set “${d.name}”.`);
  } catch (e) { store.say('⚠ ' + e.message); }
  render();
}
async function exportSet() {
  const d = target === 'map' ? { name: (cfg.map && cfg.map.name) || 'Map weapons', author: '', numbers: numbers() } : drafts[target];
  try {
    const r = await api.weaponSetFile({ name: d.name, author: d.author, numbers: d.numbers });
    if (!r.ok) throw new Error(r.err);
    const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
    const a = Object.assign(el('a'), { href: URL.createObjectURL(new Blob([bytes], { type: 'application/zip' })), download: r.file });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    store.say(`${r.file} is in your downloads.`);
  } catch (e) { store.say('⚠ ' + e.message); }
}
function importSet(into) {
  const pick = Object.assign(el('input'), { type: 'file', accept: '.tbweapons' });
  pick.onchange = async () => {
    const f = pick.files[0];
    if (!f) return;
    try {
      if (f.size > 1 << 20) throw new Error('A weapon set is 1 MB at most.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = await api.importWeaponSet(btoa(s));
      if (!r.ok) throw new Error(r.err);
      if (into === 'map') { target = 'map'; change(all => { for (const k of Object.keys(all)) delete all[k]; Object.assign(all, copy(r.numbers)); }); store.say(`The map now has the weapons of “${r.name}”.`, 'undo'); } else {
        drafts[''] = { file: '', name: r.name || 'Imported weapons', author: r.author, numbers: r.numbers, dirty: true };
        target = '';
        store.say(`Opened “${r.name}”. Save it to keep it among your sets.`);
      }
    } catch (e) { store.say('⚠ ' + e.message); }
    render();
  };
  pick.click();
}

// ---- the section ----
const FILTERS = [['hand', 'Hand weapons'], ['vehicle', 'Vehicles and turrets'], ['other', 'Others'], ['changed', 'Changed']];
const isChanged = n => !!(numbers().weapons || {})[n] || !!(numbers().shots || {})[get('weapons', n, 'shot')] || Object.keys(numbers().toys || {}).some(t => get('toys', +t, 'weapon') === n || game.toys[t].weapon === n);

function whose() {
  const box = el('div', 'box'), pick = Object.assign(el('select'), { id: 'wp-target' });
  box.append(el('h3', '', 'You are changing'));
  const seg = el('div', 'wp-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'You are changing');
  const keys = [...new Set([...sets.map(s => s.file), ...Object.keys(drafts)])];
  for (const [isMap, big, small] of [[true, 'This map\'s weapons', 'They travel with the map'], [false, 'A weapon set', 'A file for any battle']]) {
    const b = button('', '', () => choose(isMap ? 'map' : keys[0] ?? ''));
    b.setAttribute('aria-pressed', String(isMap === (target === 'map')));
    b.append(el('b', '', big), el('small', '', small));
    seg.append(b);
  }
  box.append(seg);
  if (target !== 'map') {
    pick.setAttribute('aria-label', 'Which set');
    for (const k of keys) {
      const d = drafts[k], s = sets.find(x => x.file === k);
      pick.append(Object.assign(el('option', '', ((d || s).name || 'New set') + (d && d.dirty ? ' (not saved)' : '')), { value: k, selected: target === k }));
    }
    if (!drafts['']) pick.append(Object.assign(el('option', '', '+ New set…'), { value: '' }));
    pick.onchange = () => choose(pick.value);
    box.append(pick);
  }
  const n = count(), acts = el('div', 'wp-acts');
  if (target === 'map') {
    box.append(el('p', 'hint', n ? `${n} number${n > 1 ? 's' : ''} changed. They travel inside the map: its battles are played with them, online too.`
      : 'This map is played with the game\'s weapons, or with the set the players choose. Change a weapon below and the map brings its own.'));
    const from = Object.assign(el('select'), { id: 'wp-from' });
    from.setAttribute('aria-label', 'Give the map the weapons of a set');
    from.append(Object.assign(el('option', '', 'Take them from a set…'), { value: '' }), ...sets.map(s => Object.assign(el('option', '', s.name), { value: s.file })));
    from.onchange = async () => {
      if (!from.value) return;
      try { const s = await api.weaponSet(from.value); change(all => { for (const k of Object.keys(all)) delete all[k]; Object.assign(all, copy(s.numbers)); }); store.say(`The map now has the weapons of “${s.name}”.`, 'undo'); } catch (e) { store.say('⚠ ' + e.message); }
    };
    if (sets.length) box.append(from);
    acts.append(button('Import a .tbweapons…', 'pill', () => importSet('map')), button('Save them as a set', 'pill', () => {
      drafts[''] = { file: '', name: ((cfg.map && cfg.map.name) || 'Map') + ' weapons', author: '', numbers: copy(numbers()), dirty: true };
      target = ''; render();
    }));
    acts.lastChild.disabled = !n;
  } else {
    const d = drafts[target];
    for (const [key, label] of [['name', 'Name'], ['author', 'Author']]) {
      const row = el('div', 'field'), input = Object.assign(el('input'), { type: 'text', id: 'wp-' + key, maxLength: 60, value: d[key] });
      input.oninput = () => { d[key] = input.value; d.dirty = true; };
      row.append(Object.assign(el('label', '', label), { htmlFor: input.id }), input);
      box.append(row);
    }
    box.append(el('p', 'hint', `${n} number${n === 1 ? '' : 's'} changed. A set is a .tbweapons file: players choose it for their battles, and the host's is everybody's online.`));
    const save = button('Save set', 'pill main', saveSet), del = button('Delete', 'pill danger', async () => {
      const file = d.file;
      try { if (file) { const r = await api.deleteWeaponSet(file); if (!r.ok) throw new Error(r.err); } } catch (e) { store.say('⚠ ' + e.message); return; }
      delete drafts[target]; target = 'map';
      await loadSets(); store.say(`Deleted the set “${d.name}”.`); render();
    });
    acts.append(save, button('Export .tbweapons', 'pill', exportSet), button('Import a .tbweapons…', 'pill', () => importSet('set')), del);
  }
  box.append(acts);
  if (n) box.append(button('Back to the game\'s weapons, all of them', 'link', () => { change(all => { for (const k of Object.keys(all)) delete all[k]; }); if (target === 'map') store.say('The map has the game\'s weapons again.', 'undo'); }));
  if (target === 'map' && n) acts.append(button('Export .tbweapons', 'pill', exportSet));
  return box;
}

function list() {
  const box = el('div'), search = Object.assign(el('input'), { type: 'search', id: 'wp-search', placeholder: 'Search a weapon', value: query });
  search.setAttribute('aria-label', 'Search a weapon');
  const chips = el('div', 'chips'), rows = el('div', 'wp-list');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Kind of weapon');
  function fill() {
    const q = query.trim().toLowerCase();
    rows.replaceChildren();
    for (let n = 0; n < game.weapons.length; n++) {
      if (q ? !weaponName(n).toLowerCase().includes(q) : filter === 'changed' ? !isChanged(n) : kind(n) !== filter) continue;
      const b = button('', 'wp-row' + (isChanged(n) ? ' changed' : ''), () => open(n)), text = el('span', 'wp-name');
      const s = get('weapons', n, 'shot'), hit = get('shots', s, 'damage') * get('weapons', n, 'shots_per_trigger');
      text.append(el('b', '', weaponName(n)), el('small', '', `${get('weapons', n, 'start_ammo')} ammo · ${hit} damage` + (isChanged(n) ? ' · changed' : '')));
      b.dataset.weapon = n;
      b.append(picture(n), text);
      rows.append(b);
    }
    if (!rows.firstChild) rows.append(el('p', 'hint', q ? `No weapon is called “${query.trim()}”.` : filter === 'changed' ? 'Nothing is changed yet: every weapon is the game\'s.' : 'None.'));
    chips.querySelectorAll('button').forEach(c => c.setAttribute('aria-pressed', String(!q && c.dataset.f === filter)));
  }
  for (const [f, label] of FILTERS) { const c = button(label, '', () => { filter = f; query = search.value = ''; fill(); }); c.dataset.f = f; chips.append(c); }
  search.oninput = () => { query = search.value; fill(); };
  box.append(search, chips, rows);
  fill();
  return box;
}

function render() {
  const root = $('wp-root');
  if (!root || !game || !store.ed) return;
  if (target !== 'map' && !drafts[target]) target = 'map';
  const at = $('panel').scrollTop, typing = document.activeElement && document.activeElement.id === 'wp-search';
  root.replaceChildren(whose(), list());
  $('panel').scrollTop = at;
  if (typing) { const s = $('wp-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}

export const unsaved = () => Object.values(drafts).some(d => d.dirty && count(d.numbers));

export async function init() {
  const root = $('wp-root');
  try { game = await api.weapons(); } catch (e) { root.replaceChildren(el('p', 'hint', 'The weapons could not be read from the disc: ' + e.message)); return; }
  await loadSets();
  store.onChange(what => { if (what !== 'log' && $('sec-weapons').classList.contains('on')) render(); });
  render();
}
export const show = () => render();
