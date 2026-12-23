// Create with AI: the talk with the AI that designs the map, the player's key, what they want on the map, and how to
// connect an AI app instead (tools/tb_aidesk.py answers). The server puts a finished map in place of this one: this
// page then loads again.
import { api, cfg } from './api.js';
import { store } from './store.js';
import { toyPicture } from './itempicker.js';
import * as INFO from './mapinfo.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text ? { textContent: text } : {});
const bad = e => store.say('⚠ ' + e.message);

let unsaved = false, seen = 0, state = null, timer = 0, asking = false;

// ---- what may go on the map ----
const PAD = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 34l16-7 16 7-16 8z" fill="#8a8f9e"/><ellipse cx="24" cy="34" rx="7" ry="3" fill="#ff5a3c"/><path d="M24 30V8M16 15l8-8 8 8" fill="none" stroke="#ecc248" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const toyNamed = name => Object.keys(store.cat.toyNames).find(i => store.cat.toyNames[i].toLowerCase() === name);
const SPECIAL = [
  ['manual', 'Turrets to climb on', () => toyPicture(87)], ['auto', 'Automatic turrets', () => toyPicture(100)],
  ['vehicles', 'Vehicles', () => toyPicture(toyNamed('medium tank'))],
  ['jumps', 'Launch pads', () => { const b = el('span', 'toy-pic'); b.innerHTML = PAD; return b; }],
  ['powerups', 'Power-ups', () => toyPicture(toyNamed('shield'))], ['items', 'Items on the ground', () => toyPicture(toyNamed('bazooka'))],
];
function drawSpecial() {
  $('ai-special').replaceChildren(...SPECIAL.map(([k, name, pic]) => {
    const l = el('label', 'pick'), i = el('input');
    i.type = 'checkbox';
    i.checked = state.special[k];
    i.onchange = () => api.ai('special', { [k]: i.checked }).catch(e => { i.checked = !i.checked; bad(e); });
    l.append(i, pic(), el('span', '', name));
    return l;
  }));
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
    foot.replaceChildren(el('span', busy ? 'ai-doing' : '', busy ? state.doing + '…' : ''), el('span', '', state.spent ? 'So far ' + money(state.spent) : ''));
    if (!busy) { const b = el('button', 'link', 'New talk'); b.onclick = () => act('clear'); foot.append(b); }
    talk.append(foot);
  } else if (foot) foot.remove();
  if (low) talk.scrollTop = talk.scrollHeight;
  $('ai-ways').hidden = has;
  $('ai-form').hidden = !has;
  $('ai-settings').hidden = !has;
  $('ai-text').placeholder = seen ? 'What should change?' : 'A frozen harbour with a wreck in the middle…';
  $('ai-send').textContent = seen ? 'Send' : 'Create';
  $('ai-send').disabled = $('ai-any').disabled = $('ai-roll').disabled = busy;
  $('ai-any').hidden = busy;
  $('ai-stop').hidden = !busy;
  $('ai-undo').hidden = busy || !state.before;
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

async function apps() {
  let s;
  try { s = await api.ai('apps'); } catch (e) { return bad(e); }
  $('ai-line').value = s.line;
  $('ai-json').value = s.json;
  const b = el('button', 'pill main', s.connected ? 'Connect again' : 'Connect the Claude app');
  b.onclick = async () => {
    try { await api.ai('connect', {}); } catch (e) { return bad(e); }
    apps();
  };
  $('ai-claude').replaceChildren(...(s.connected ? [
    el('p', 'ai-ok', 'Added to the Claude app.'),
    el('p', 'hint', 'Claude sees it only after a restart: quit it completely (⌘Q on a Mac, closing the window is not enough) and open it again, once. Then ask in a new chat: “Create a Team Buddies map”.'),
  ] : s.claude ? [b] : [el('p', 'hint', 'The Claude app is not on this computer. Get it from claude.com/download, open it once, then come back here.')]));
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
  if (can) ask();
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
  $('ai-roll').onclick = async () => {
    $('ai-roll').disabled = true;
    await act('random', { world: $('ai-world').value, goal: $('ai-goal').value }, 'Making a map: about ten seconds…');
    $('ai-roll').disabled = false;
  };
  $('ai-apps').ontoggle = e => { if (e.target === $('ai-apps') && e.target.open) apps(); };
  $('ai-toapps').onclick = () => { $('ai-apps').open = true; $('ai-apps').scrollIntoView({ block: 'start' }); };
  for (const id of ['ai-line', 'ai-json']) $(id).onfocus = e => e.target.select();
}
