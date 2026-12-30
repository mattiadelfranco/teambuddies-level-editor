// Generate a map: the section with the two ways to have a whole map made, one on the page at a time: at random on this computer, without
// any AI (random.js), and by an AI (ai.js). Each way says what it takes before it is chosen; the random one is the first shown.
import { cfg } from './api.js';
import * as AI from './ai.js';
import * as RANDOM from './random.js';

const $ = id => document.getElementById(id);
const WAYS = { random: RANDOM, ai: AI };
let way = 'random', shown = false;

function pick(to) {
  way = to;
  try { localStorage.tbGenerate = way; } catch (e) {}
  for (const w of Object.keys(WAYS)) {
    const tab = $('gen-to-' + w), on = w === way;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', on);
    tab.tabIndex = on ? 0 : -1;
    $('gen-' + w).hidden = !on;
    WAYS[w].show(shown && on);
  }
  const at = new URL(location);
  if (WAYS[at.searchParams.get('go')]) { at.searchParams.set('go', way); history.replaceState(null, '', at); }      // the page loads again on this way
}

export const dirty = on => AI.dirty(on);
export function show(on) {
  shown = on;
  WAYS[way].show(on);
}
// asked: the way that the launcher opened the editor for. -> the section to open for it, "" none; can: is there a map to put another in place of?
export function start(asked) {
  const can = !!(cfg.map && cfg.map.entry);
  $('nav-generate').hidden = !can;
  if (!can) return { can, section: '' };
  let was = '';
  try { was = localStorage.tbGenerate; } catch (e) {}
  pick(WAYS[asked] ? asked : WAYS[was] ? was : 'random');
  AI.start();
  RANDOM.start();
  return { can, section: WAYS[asked] ? 'generate' : '' };
}
export function wire() {
  AI.wire();
  RANDOM.wire();
  for (const w of Object.keys(WAYS)) $('gen-to-' + w).onclick = () => pick(w);
  $('gen-ways').onkeydown = e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    pick(way === 'ai' ? 'random' : 'ai');
    $('gen-to-' + way).focus();
  };
}
