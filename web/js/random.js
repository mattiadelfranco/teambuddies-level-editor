// Random map: a map that this computer makes from a few choices and a seed, without any AI (tools/tb_randomdesk.py answers).
// The finished map takes the place of the open one, which is saved before; its code makes the same map on another PC.
import { api } from './api.js';
import { store } from './store.js';
import { drawPicks, NAMES, UNASKED } from './picks.js';
import * as INFO from './mapinfo.js';

const $ = id => document.getElementById(id);
const KEPT = 'tbRandomMap';
// the degrees (tools/levelgen/degrees.py): a name, and what one gets
const DEGREES = [
  ['Classic', 'It could be one of the game’s own maps, with its own rules and crates.'],
  ['Twisted', 'More hills and ponds, and crates that build another world’s weapons.'],
  ['Wild', 'Two layouts mixed. More turrets, vehicles and power-ups, of any world.'],
  ['Crazy', 'It rains crates, or hardly any fall. Black crates drop in the middle, and in Domination the flag there counts double.'],
  ['Total chaos', 'Everything the game has on one map: any weapon in the crates, black crates, the most turrets, vehicles and power-ups.'],
];
const GOALS = { deathmatch: 'Death Match', domination: 'Domination', capture: 'Capture', bombball: 'Bomb Ball' };
const TEAMS = [2, 4, 6, 8, 10, 12], SIZES = [64, 96, 120];
const CODE = /^\s*[0-9a-z]{4}[- ]?[0-9a-z]{4}[- ]?[0-9a-z]{4}\s*$/i;

let limits = null, state = null, timer = 0, shown = false, putting = false, problem = '';      // problem: why the last thing asked was refused
let mine = { crazy: 1, goal: '', world: '', size: 0, teams: 0, special: Object.fromEntries(NAMES.map(k => [k, UNASKED.includes(k)])) };

const WORLD = w => w[0].toUpperCase() + w.slice(1);
const keep = () => { try { localStorage[KEPT] = JSON.stringify(mine); } catch (e) {} };
const isCode = () => CODE.test($('rnd-seed').value) && /[0-9]/.test($('rnd-seed').value);
// the battles that go with the choices c, none if they cannot be together (tb_randommap.py choose fills in what is left open by the same rule)
const goalsFor = c => Object.keys(GOALS).filter(g => (!c.goal || c.goal === g) && (!c.world || limits.worlds[g].includes(c.world)) && c.teams <= limits.teams[g][c.size || 120]);

// ---- the choices ----
function render() {
  const d = limits.degrees[mine.crazy], [name, says] = DEGREES[mine.crazy], code = isCode(), goals = goalsFor(mine), teams = mine.teams;
  const size = mine.size || SIZES.find(n => n >= d.size && goals.some(g => teams <= limits.teams[g][n]));
  const theirs = goals.map(g => Math.min(d.teams, limits.teams[g][size])), most = Math.max(...theirs);
  $('rnd-degree').value = mine.crazy;
  $('rnd-degree').setAttribute('aria-valuetext', name);
  $('rnd-name').textContent = name;
  $('rnd-says').textContent = `${says} Teams have up to ${d.buddies} Buddies${d.buddies > 6 ? ', fewer when there are many teams' : ''}.`;
  // what does not go with the other choices cannot be picked, and says why: nothing chosen is ever changed for the player
  fill('goal', 'Any', g => !mine.world || limits.worlds[g].includes(mine.world) ? `up to ${limits.teams[g][mine.size || 120]} teams` : `not in the ${WORLD(mine.world)}`);
  fill('world', 'Any', () => `no ${GOALS[mine.goal]}`);
  fill('size', `By the slider: ${size} × ${size}`, n => `up to ${limits.teams[mine.goal || 'deathmatch'][n]} teams`);
  fill('teams', `By the slider: ${theirs.some(n => n < most) ? 'up to ' : ''}${most}`, () => mine.goal && limits.teams[mine.goal][120] <= 4 ? `not in ${GOALS[mine.goal]}` : 'needs a larger map');
  const fewer = !mine.goal && teams && goals.length < goalsFor({ ...mine, teams: 0 }).length;
  $('rnd-fits').textContent = fewer ? `With ${teams} teams the battle is ${goals.map(g => GOALS[g]).join(' or ')}.` : '';
  $('rnd-form').classList.toggle('by-code', code);      // a code has all the choices in it
  $('rnd-form').querySelectorAll('.rnd-crazy input, .field select, .special input').forEach(e => { e.disabled = code; });
  $('rnd-seed-says').textContent = code ? 'A code holds every choice: the ones above are not used.'
    : $('rnd-seed').value.trim() ? 'The same seed with the same choices always gives the same map.' : 'Empty: a new map every time.';
}
// the options of a choice: those that cannot be with the others are off, with the reason
function fill(k, open, why) {
  for (const o of $('rnd-' + k).options) {
    const v = typeof mine[k] === 'number' ? +o.value : o.value;
    o.dataset.name ??= o.textContent;
    o.disabled = !!v && !goalsFor({ ...mine, [k]: v }).length;
    o.textContent = !v ? open : o.dataset.name + (o.disabled ? ` (${why(v)})` : '');
  }
  $('rnd-' + k).value = mine[k];
}
function pick(k, v) { mine[k] = v; render(); keep(); }

// ---- the map being made, and the one that is open ----
function renderState() {
  const busy = state.busy || putting, open = state.open;
  $('rnd-make').disabled = busy;
  $('rnd-stop').hidden = !state.busy;
  $('rnd-work').hidden = !busy;
  $('rnd-bar').max = state.of;
  $('rnd-bar').value = putting ? state.of : state.done;
  $('rnd-doing').textContent = putting ? 'Putting it in the editor…' : state.done ? `Trying layout ${state.done - 2} of ${state.of - 3}, to keep the best one…` : 'Getting the world’s ground and things ready…';
  $('rnd-err').textContent = problem || state.err;
  $('rnd-err').hidden = busy || !(problem || state.err);
  $('rnd-undo').hidden = busy || !state.before;
  $('rnd-now').hidden = !open;
  if (open) {
    $('rnd-code').textContent = open.code;
    $('rnd-note').textContent = open.changed ? 'You have changed the map since. The code gives it as it was: to pass on your changes, send the map’s file.'
      : open.other ? 'This is not exactly the map your friend has: their game or editor is of another version. Update both and try again.'
      : 'Whoever types it here gets this same map.';
    $('rnd-note').classList.toggle('warn', open.other);
    $('rnd-rules').replaceChildren(...open.rules.map(t => Object.assign(document.createElement('li'), { textContent: t })));
  }
}
async function ask() {
  clearTimeout(timer);
  try {
    state = await api.random('state');
    renderState();
    if (state.ready && !putting && !document.hidden) await put();
  } catch (e) { /* the editor's window was closed, or it is busy: asked again */ }
  if (shown || (state && state.busy)) timer = setTimeout(ask, state && state.busy ? 500 : 4000);
}
// what is on the page is saved first: the map before can be brought back with it
async function put() {
  putting = true;
  renderState();
  await INFO.save();
  if (!store.dirty && !INFO.touched()) {
    try { await api.random('put', {}); location.reload(); return; } catch (e) { store.say('⚠ ' + e.message); }
  }
  putting = false;
}
async function act(what, body = {}) {
  problem = '';
  try { await api.random(what, body); } catch (e) { problem = e.message; }
  await ask();
  return !problem;
}

export function show(on) {
  shown = on;
  if (on && limits) ask();
}
export async function start() {
  try { const was = JSON.parse(localStorage[KEPT]); mine = { ...mine, ...was, special: { ...mine.special, ...was.special } }; } catch (e) {}
  limits = await api.random('limits');
  $('rnd-teams').append(...TEAMS.map(n => new Option(n, n)));
  drawPicks($('rnd-special'), $('rnd-count'), mine.special, keep);
  render();
  ask();
}
export function wire() {
  $('rnd-degree').oninput = e => pick('crazy', +e.target.value);
  for (const k of ['goal', 'world']) $('rnd-' + k).onchange = e => pick(k, e.target.value);
  for (const k of ['size', 'teams']) $('rnd-' + k).onchange = e => pick(k, +e.target.value);
  $('rnd-seed').oninput = render;
  $('rnd-form').onsubmit = e => {
    e.preventDefault();
    act('make', { ...mine, special: NAMES.filter(k => mine.special[k]), seed: $('rnd-seed').value });
  };
  $('rnd-stop').onclick = () => act('stop');
  $('rnd-undo').onclick = async () => { await INFO.save(); if (await act('undo')) location.reload(); };
  $('rnd-copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('rnd-code').textContent); } catch (e) {
      getSelection().selectAllChildren($('rnd-code'));
      document.execCommand('copy');
    }
    $('rnd-copy').textContent = 'Copied';
    setTimeout(() => { $('rnd-copy').textContent = 'Copy'; }, 1500);
  };
}
