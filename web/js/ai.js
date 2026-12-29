// Create with AI: three ways to a new map, one on the page at a time: the talk with the AI here (with the player's key),
// an AI app connected to the editor, a random map without AI (tools/tb_aidesk.py answers). What goes on the map is the
// same for all three. The server puts a finished map in place of this one: this
// page then loads again.
import { api, cfg } from './api.js';
import { store } from './store.js';
import { toyPicture } from './itempicker.js';
import { drawPad } from './recipes.js';
import * as INFO from './mapinfo.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text ? { textContent: text } : {});
const bad = e => store.say('⚠ ' + e.message);

let unsaved = false, seen = 0, state = null, timer = 0, asking = false, way = '', talking = null;

// ---- what may go on the map ----
const PAD = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 34l16-7 16 7-16 8z" fill="#8a8f9e"/><ellipse cx="24" cy="34" rx="7" ry="3" fill="#ff5a3c"/><path d="M24 30V8M16 15l8-8 8 8" fill="none" stroke="#ecc248" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const toyNamed = name => Object.keys(store.cat.toyNames).find(i => store.cat.toyNames[i].toLowerCase() === name);
const SPECIAL = [
  ['manual', 'Turrets to climb on', () => toyPicture(87)], ['auto', 'Automatic turrets', () => toyPicture(100)],
  ['vehicles', 'Vehicles', () => toyPicture(toyNamed('medium tank'))],
  ['jumps', 'Launch pads', () => { const b = el('span', 'toy-pic'); b.innerHTML = PAD; return b; }, 'not in Park, Temple'],
  ['powerups', 'Power-ups', () => toyPicture(toyNamed('shield'))], ['items', 'Items on the ground', () => toyPicture(toyNamed('bazooka')), 'only Bomb Ball'],
  ['bigpads', '3 × 3 pads', () => { const b = el('span', 'toy-pic'); b.append(drawPad(3)); return b; }],
];
function count() {
  const n = SPECIAL.filter(([k]) => state.special[k]).length;
  $('ai-count').textContent = n === SPECIAL.length ? 'everything' : n ? `${n} of ${SPECIAL.length}` : 'nothing special';
}
function drawSpecial() {
  $('ai-special').replaceChildren(...SPECIAL.map(([k, name, pic, only]) => {
    const l = el('label', 'pick'), i = el('input');
    i.type = 'checkbox';
    i.checked = state.special[k];
    i.onchange = () => {
      state.special[k] = i.checked;
      count();
      api.ai('special', { [k]: i.checked }).catch(e => { state.special[k] = i.checked = !i.checked; count(); bad(e); });
    };
    l.append(i, pic(), el('span', '', name));
    if (only) l.append(el('small', '', only));
    return l;
  }));
  count();
  const s = $('ai-mapsize');
  s.value = String(state.size || 64);
  $('ai-mapsize-note').hidden = s.value === '64';
  s.onchange = () => {
    const was = state.size || 64;
    state.size = +s.value;
    $('ai-mapsize-note').hidden = s.value === '64';
    api.ai('special', { size: state.size }).catch(e => { state.size = was; s.value = String(was); $('ai-mapsize-note').hidden = was === 64; bad(e); });
  };
}

// ---- the three ways ----
const WAYS = { here: 'Ask the AI here', app: 'Use an AI app', random: 'Random map' };
function pickWay(to) {
  way = WAYS[to] ? to : '';
  try { localStorage.tbAiWay = way; } catch (e) {}
  for (const w of Object.keys(WAYS)) $('ai-' + w).hidden = w !== way;
  $('ai-ways').hidden = !!way;
  $('ai-back').hidden = !way;
  $('ai-title').textContent = WAYS[way] || 'Create with AI';
  if (way) $('ai-' + way).querySelector('.ai-what-goes').append($('ai-what'));
  $('ai-mapsize-row').hidden = way === 'random';      // a random map is always the game's size
  $('ai-settings').hidden = true;
  if (way !== 'here') apps();
  if (state) render();
}

// ---- the talk ----
const money = v => (v < .01 ? 'less than $0.01' : '$' + v.toFixed(2));
function line(s) {
  const p = el('div', 'ai-' + s.who, s.who === 'map' ? '' : s.text);
  if (s.who === 'map') {
    const im = new Image(), b = el('button', 'pill', 'Put it in the editor');
    im.src = '/api/ai/picture/' + s.map;
    im.alt = 'The map from above';
    b.type = 'button';
    b.onclick = () => act('put', { map: s.map });
    p.append(im, el('b', '', s.text), s.fine ? b : el('small', '', 'Not finished: the AI goes on with it.'));
  }
  return p;
}
function render() {
  const talk = $('ai-talk'), busy = state.busy, has = state.key.has, low = talk.scrollHeight - talk.scrollTop - talk.clientHeight < 40;
  if (state.count < seen) { talk.replaceChildren(); seen = 0; ask(); return; }      // another talk
  for (const s of state.said) if (s.n >= seen) talk.append(line(s));
  seen = state.count;
  let foot = $('ai-foot');
  if (seen || busy) {
    foot = foot || Object.assign(el('div'), { id: 'ai-foot' });
    foot.replaceChildren(el('span', busy ? 'ai-doing' : '', busy ? state.doing + '…' : ''), el('span', '', state.spent ? 'Spent ' + money(state.spent) : ''));
    if (!busy) { const b = el('button', 'link', 'Start over'); b.onclick = () => act('clear'); foot.append(b); }
    talk.append(foot);
  } else if (foot) foot.remove();
  if (low) talk.scrollTop = talk.scrollHeight;
  $('ai-keyform').hidden = has;
  $('ai-form').hidden = !has;
  $('ai-gear').hidden = !has || way !== 'here';
  if (!has) $('ai-settings').hidden = true;
  $('ai-gear').setAttribute('aria-expanded', !$('ai-settings').hidden);
  $('ai-what').hidden = !way || (way === 'here' && !has);
  if (way === 'here' && talking !== !!seen) $('ai-what').open = !(talking = !!seen);      // once a talk is going, the talk has the room
  $('ai-has-key').hidden = !has;
  $('ai-asks').textContent = seen ? 'What should change?' : 'What map do you want?';
  $('ai-text').placeholder = seen ? 'More hills around the bases…' : 'A frozen harbour with a wreck in the middle…';
  $('ai-send').textContent = seen ? 'Send' : 'Create the map';
  $('ai-send').disabled = $('ai-any').disabled = $('ai-roll').disabled = busy;
  $('ai-any').hidden = busy || !!seen;
  $('ai-stop').hidden = !busy;
  $('ai-undo').hidden = busy || !way || (way === 'here' && !has) || !state.before;
  $('ai-send').hidden = busy;
  if (has) {
    $('ai-end').textContent = '…' + state.key.end;
    if (!$('ai-model').options.length) $('ai-model').append(...state.key.models.map(m => new Option(m.name, m.id)));
    $('ai-model').value = state.key.model;
  }
}

// ---- the server's side ----
async function ask() {      // what is new; also tells the server whether this page has changes that are not saved
  clearTimeout(timer);
  if (asking) return;
  asking = true;
  try {
    const first = !state;
    state = await api.ai(`state?since=${seen}&dirty=${unsaved ? 1 : 0}`);
    if (state.session !== cfg.session) { if (!unsaved) { location.reload(); return; } } else {
      if (first) drawSpecial();
      render();
    }
  } catch (e) { /* the editor's window was closed, or it is busy: asked again */ }
  if (way === 'app') await apps(true);      // an app that was opened again, or has another editor since
  asking = false;
  timer = setTimeout(ask, state && state.busy ? 900 : 2500);
}
async function act(what, body = {}, wait = '') {
  if (unsaved && ['send', 'put', 'undo', 'random'].includes(what)) {      // what is on the page is kept, to go back to
    await INFO.save();
    if (unsaved) return false;
  }
  if (wait) store.say(wait);
  try { await api.ai(what, body); } catch (e) { bad(e); return false; }
  asking = false;
  await ask();
  return true;
}
const send = async text => { if (await act('send', { text })) $('ai-text').value = ''; };

// ---- an AI app ----
// what each app needs after it has the editor: again (how it notices it), tip
const QUIT = 'Quit it completely (⌘Q on a Mac): closing its window is not enough.';
const APPS = {
  claude: { again: QUIT },
  chatgpt: { again: QUIT, tip: 'In the ChatGPT desktop app or Codex, not on the website. The desktop app keeps such tools under Settings, MCP servers.' },
  grok: { again: QUIT, tip: 'The app that was called Cursor.' },
  antigravity: { again: QUIT, tip: 'Google’s app for Gemini, and its command line.' },
  copilot: { again: QUIT, tip: 'In VS Code with the Copilot session, or in the Copilot command line.' },
  lmstudio: { again: QUIT, tip: 'Runs on your computer. Pick a model that can use tools and see pictures: small ones may not manage.' },
  code: { name: 'Claude Code', add: 'Run this in a terminal', field: 'ai-line', key: 'line', again: 'Sessions already open don’t have it.', open: 'Start a new session' },
  other: { name: 'Other app', add: 'Add this to the app’s MCP servers', field: 'ai-json', key: 'json', again: QUIT, open: 'Quit the app and open it again', tip: 'Any app that takes local MCP servers.' },
};
let app = '', known = null;
function copyable(id, text, label) {
  const d = el('div', 'ai-copy'), t = el('textarea'), b = el('button', 'pill', 'Copy');
  Object.assign(t, { id, value: text, readOnly: true, rows: 4 });
  t.setAttribute('aria-label', label);
  b.type = 'button';
  b.dataset.copy = id;
  d.append(t, b);
  return d;
}
function drawApp() {
  const all = [...known.apps, { id: 'code', ...known.code }, { id: 'other' }], now = all.find(a => a.id === app) || all.find(a => a.connected || a.other) || all.find(a => a.here) || all[0];
  const more = APPS[now.id], name = now.name || more.name;
  app = now.id;
  const wrong = all.find(a => a.other), closed = all.find(a => a.opened === false), badge = $('ai-has-app');
  badge.hidden = !wrong && !all.some(a => a.connected);
  badge.className = wrong || closed ? 'warn' : '';
  badge.textContent = wrong ? 'Has another editor' : closed ? 'To be reopened' : 'Added';
  $('ai-apps').replaceChildren(...all.map(a => {
    const b = el('button', '', a.name || APPS[a.id].name);
    b.type = 'button';
    b.setAttribute('aria-pressed', a.id === app);
    b.onclick = () => {
      app = a.id;
      try { localStorage.tbAiApp = app; } catch (e) {}
      drawApp();
      $('ai-apps').querySelector('[aria-pressed=true]').focus();
    };
    return b;
  }));
  const step = $('ai-add');
  step.classList.toggle('done', !!now.connected);
  if (more.field) step.replaceChildren(...otherEditor(now, name), el('b', '', more.add), copyable(more.field, known[more.key], more.add));
  else if (!now.here) step.replaceChildren(el('b', '', `Get ${name}`), el('p', 'hint', `${name} was not found on this computer. Install it, open it once, then come back here.`));
  else {
    const b = el('button', now.connected ? 'link' : 'pill main', now.connected ? 'Add again' : now.other ? `Use this editor in ${name}` : `Add to ${name}`);
    b.type = 'button';
    b.onclick = async () => {
      try { await api.ai('connect', { app: now.id }); } catch (e) { return bad(e); }
      apps();
    };
    step.replaceChildren(...otherEditor(now, name), ...(now.other ? [] : [el('b', '', now.connected ? `The editor is in ${name}` : `Add the editor to ${name}`)]), b);
  }
  $('ai-again').classList.toggle('done', now.opened === true);
  $('ai-again').querySelector('b').textContent = more.open || `Quit ${name} and open it again`;
  $('ai-again').querySelector('p').textContent = now.opened === false ? `${name} has not started this editor yet: until it does, it works with what it had when it was opened. ${more.again}` : more.again;
  $('ai-tip').textContent = more.tip || '';
  $('ai-tip').hidden = !more.tip;
}
// the app has an entry already, for another editor on this computer (or this one, set up in another way)
function otherEditor(a, name) {
  if (!a.other) return [];
  const o = a.other, which = o.version && o.version !== '0' ? `version ${o.version}` : o.version ? 'one without a version' : 'one that is no longer there';
  return [el('b', 'warn', o.same ? `${name} has an old setup of this editor` : `${name} uses another level editor`),
    el('p', 'hint', o.same ? 'The folders of the game’s files have changed since. Update it, or its maps don’t come here.' :
      `It has ${which}, of the game in “${o.game}”. This one is ${known.version === '0' ? 'without a version' : `version ${known.version}`}, of the game in “${known.game}”. Maps you ask for there are made by the other one, with what that one can do.`)];
}
let drawn = '';
async function apps(quiet = false) {
  try { known = await api.ai('apps'); } catch (e) { return quiet ? undefined : bad(e); }
  const now = JSON.stringify(known);
  if (quiet && now === drawn) return;
  drawn = now;
  drawApp();
}
async function copy(b) {
  const t = $(b.dataset.copy);
  t.focus();
  t.select();
  try { await navigator.clipboard.writeText(t.value); } catch (e) { document.execCommand('copy'); }
  b.textContent = 'Copied';
  setTimeout(() => { b.textContent = 'Copy'; }, 1500);
}

export function dirty(on) {
  if (on === unsaved) return;
  unsaved = on;
  if (state) ask();
}
export function show(on) {
  if (on && state) { ask(); $('ai-talk').scrollTop = $('ai-talk').scrollHeight; }
}
export function start() {      // true when this editor can take an AI's map: one custom map, from the launcher
  const can = !!(cfg.map && cfg.map.entry);
  $('nav-ai').hidden = !can;
  let was = '';
  try { was = localStorage.tbAiWay; app = localStorage.tbAiApp; } catch (e) {}
  if (can) { pickWay(was); ask(); }
  return can;
}
export function wire() {
  document.addEventListener('visibilitychange', () => { if (!document.hidden && state) ask(); });
  $('ai-form').onsubmit = e => { e.preventDefault(); if ($('ai-text').value.trim()) send($('ai-text').value); else $('ai-text').focus(); };
  $('ai-text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('ai-form').requestSubmit(); } };
  $('ai-any').onclick = () => send('');
  $('ai-stop').onclick = () => { $('ai-stop').disabled = true; act('stop').then(() => { $('ai-stop').disabled = false; }); };
  $('ai-undo').onclick = () => act('undo');
  $('ai-keyform').onsubmit = async e => { e.preventDefault(); const key = $('ai-key').value; if (key.trim() && await act('key', { key })) { $('ai-key').value = ''; $('ai-text').focus(); } };
  $('ai-forget').onclick = () => act('key', { key: '' });
  $('ai-model').onchange = e => act('key', { model: e.target.value });
  $('ai-goal').onchange = () => {
    const few = ['capture', 'bombball'].includes($('ai-goal').value), pick = $('ai-teams');      // these need a pen or a goal for every team
    for (const o of pick.options) o.disabled = few && +o.value > 4;
    if (few && +pick.value > 4) pick.value = '4';
    $('ai-teams-note').textContent = few ? 'Capture and Bomb Ball maps made here are for 2 or 4 teams.' : '';
    $('ai-teams-note').hidden = !few;
  };
  $('ai-roll').onclick = async () => {
    $('ai-roll').disabled = true;
    await act('random', { world: $('ai-world').value, goal: $('ai-goal').value, teams: +$('ai-teams').value }, 'Making a map: about ten seconds…');
    $('ai-roll').disabled = false;
  };
  for (const b of document.querySelectorAll('.ai-way')) b.onclick = () => { pickWay(b.dataset.way); $('ai-back').focus(); };
  $('ai-back').onclick = () => { const was = way; pickWay(''); document.querySelector(`[data-way=${was}]`).focus(); };
  $('ai-gear').onclick = () => { $('ai-settings').hidden = !$('ai-settings').hidden; render(); };
  $('ai-app').addEventListener('click', e => { const b = e.target.closest('[data-copy]'); if (b) copy(b); });
}
