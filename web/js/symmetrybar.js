// The Symmetry button beside the grid's, and its card: which way the map repeats what you do, and for a map already begun,
// which part of it to lay over the others. The work is in symmetry.js.
import { store } from './store.js';
import { WAYS, choose, evenOut, on } from './symmetry.js';

const $ = id => document.getElementById(id);
const CHOICES = [
  ['off', 'Off', 'Only the place you work on changes.'],
  ['sides', 'Left and right', 'Each side is the mirror image of the other.'],
  ['ends', 'Top and bottom', 'Top and bottom are mirror images.'],
  ['half', 'Half turn', 'What you do appears opposite, turned round. For 2, 6 or 10 teams.'],
  ['mirrored', 'Four corners, mirrored', 'Every corner is the mirror image of the next. For 4, 8 or 12 teams.'],
  ['turned', 'Four corners, turned', 'Every corner is the last one turned a quarter. For 4, 8 or 12 teams.'],
];
// the parts that can be kept: [name, x, z], z going up on the page
const HALVES = { sides: [['Left', -1, 0], ['Right', 1, 0]], ends: [['Top', 0, 1], ['Bottom', 0, -1]] };
const CORNERS = [['Top left', -1, 1], ['Top right', 1, 1], ['Bottom left', -1, -1], ['Bottom right', 1, -1]];
const PARTS = { ...HALVES, half: [...HALVES.sides, ...HALVES.ends], mirrored: CORNERS, turned: CORNERS };

// the map with a flag in one part of it, and faint ones where it is repeated. Up on the page is up the map's columns
const FLAG = 'M7 17V7l6 3-6 3';
function picture(name) {
  const mirror = { sides: 'M20 3v34', ends: 'M3 20h34', mirrored: 'M20 3v34M3 20h34' }[name];
  const flag = (way, faint) => `<path d="${FLAG}" transform="translate(20 20) matrix(${way[0]} ${-way[2]} ${-way[1]} ${way[3]} 0 0) translate(-20 -20)"${faint ? ' opacity=".5"' : ''}/>`;
  return `<svg class="ic" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect x="3" y="3" width="34" height="34" rx="5" opacity=".45"/>${
    mirror ? `<path d="${mirror}" stroke-dasharray="2 4" opacity=".6"/>` : ''}${flag([1, 0, 0, 1])}${WAYS[name].map(way => flag(way, true)).join('')}</svg>`;
}
const part = ([name, x, z], i) => `<button type="button" data-part="${i}"><svg class="ic" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><rect x="1" y="1" width="16" height="16" rx="3"/><rect x="${x > 0 ? 9 : 1}" y="${z < 0 ? 9 : 1}" width="${x ? 8 : 16}" height="${z ? 8 : 16}" rx="2" fill="currentColor" stroke="none"/></svg>${name}</button>`;

function render() {
  const now = store.view.symmetry, open = !$('sym-card').hidden;
  $('sym-now').textContent = CHOICES.find(c => c[0] === now)[1];
  $('sym-open').classList.toggle('on', on());
  $('sym-open').setAttribute('aria-expanded', open);
  if (!open) return;
  $('sym-ways').innerHTML = CHOICES.map(([name, title, text]) => `<button type="button" data-way="${name}" aria-pressed="${name === now}">${picture(name)}<b>${title}</b><small>${text}</small></button>`).join('');
  $('sym-even').hidden = !on();
  $('sym-parts').innerHTML = on() ? PARTS[now].map(part).join('') : '';
}
function show(open) { $('sym-card').hidden = !open; render(); }

export function wire() {
  $('sym-open').onclick = () => show($('sym-card').hidden);
  $('sym-close').onclick = () => { show(false); $('sym-open').focus(); };
  $('sym-card').onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); $('sym-close').click(); } };
  $('sym-ways').onclick = e => {
    const b = e.target.closest('[data-way]');
    if (!b) return;
    choose(b.dataset.way);
    render();
    $('sym-ways').querySelector('[aria-pressed=true]').focus();
  };
  $('sym-parts').onclick = e => {
    const b = e.target.closest('[data-part]');
    if (!b) return;
    const [name, x, z] = PARTS[store.view.symmetry][+b.dataset.part];
    evenOut([x, z]);
    store.say(`The ${name.toLowerCase()} part is now on the whole map.`, 'undo');
    show(false);
  };
  store.onChange(what => { if (what === 'level') render(); });
  render();
}
