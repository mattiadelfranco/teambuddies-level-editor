// A crate zone's settings, in the card beside it: the form, a sentence that says what they do, and what will fall in the
// first minutes, worked out as the game does it. The numbers: docs/FORMATS.md, "Crate zones".
//
// A zone's row: [init0, init1, start0, start1, end0, end1, rate0, rate1, max0, max1], stream 0 the red crates, 1 the
// blue (mega) ones, times in game ticks. No store here (card.js gives the row and takes the new one), so node can test it.
import { map as MAP } from './size.js';

export const TICKS = 25;                                              // a second, European disc
export const GAME_DEFAULT = [0, 0, 0, 0, -1, -1, 60, 60, 5, 5];       // what the game does with a zone that has no row
export const PRESETS = {
  Few: [1, 0, 0, 0, 45000, 0, 150, 0, 2, 0],
  Normal: [3, 0, 0, 0, 45000, 0, 150, 0, 4, 0],
  Lots: [6, 0, 0, 1500, -1, -1, 74, 1499, 8, 2],
  Crazy: [10, 0, 0, 375, -1, -1, 29, 374, 10, 3],
};
const TALL = 20;                                                      // crates on top of each other in it, at most
const SHOWN = 180;                                                    // seconds of the timeline
const MIN_RATE = 4;                                                   // ticks; 0 with an end divides by zero in the game

// ---- what the game does ----
export const isOn = (row, k) => row[8 + k] > 0 && (row[4 + k] !== 0 || (k === 0 && row[0] + row[1] > 0));

// the most crates of both colours that can wait in the zone
export const mostWaiting = row => [0, 1].reduce((n, k) => n + (!isOn(row, k) ? 0 : row[4 + k] === 0 ? Math.min(row[0] + row[1], row[8]) : row[8 + k]), 0);

// the ticks at which stream k's crates fall in the first len ticks, every crate being picked up at once. As the PC port
// plays a map with crate zones of its own (its runtime/crate_zones.cpp): the end is only a time
export function drops(row, k, len) {
  const [start, end, max] = [row[2 + k], row[4 + k], row[8 + k]];
  const rate = row[6 + k], out = [];
  if (max <= 0) return out;
  if (k === 0) for (let i = Math.min(row[0] + row[1], max); i > 0; i--) out.push(0);
  for (let t = Math.max(0, start), wait = 0; t < len; t++) {
    if (end >= 0 && t >= end) break;
    if (wait > 0) wait--;
    else { out.push(t); wait = rate; }
  }
  return out;
}

// the same when nobody picks any up: once max of them wait, no more fall
export const untouched = (row, k, len) => drops(row, k, len).slice(0, row[8 + k]);

// What the mission script's rules do to the zones: [{zone, starts, rule}]. zones: their centres in tiles. rules: the
// script's records of type 1 in order, {mode: 0 starts the zones, 1 stops them; zones: [[x, z]] in half-tiles, z mirrored}.
// The game takes the zone nearest each point that the rule does not have yet.
export function scriptEffects(zones, rules) {
  const out = [];
  rules.forEach((r, rule) => {
    const taken = new Set();
    for (const [x, z] of r.zones || []) {
      let best = -1, dist = Infinity;
      zones.forEach((c, i) => {
        const d = (c[0] - x / 2) ** 2 + (c[1] - (MAP.h - 1 - z) / 2) ** 2;
        if (d < dist && !taken.has(i)) { best = i; dist = d; }
      });
      if (best < 0) continue;
      taken.add(best);
      out.push({ zone: best, starts: r.mode === 0, rule });
    }
  });
  return out;
}

// ---- words ----
const seconds = ticks => Math.round(ticks / TICKS * 10) / 10;
export function clock(ticks) {
  const s = seconds(ticks), m = Math.floor(s / 60), rest = Math.round((s - m * 60) * 10) / 10;
  return `${m}:${rest < 10 ? '0' : ''}${rest}`;
}
// "1:30", "90" or "0:06.5" in ticks, null for anything else
export function parseClock(text) {
  const p = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(text);
  return p ? Math.round((+(p[1] || 0) * 60 + +p[2]) * TICKS) : null;
}
const count = (n, colour) => `<b class="zc-${colour}">${n} ${colour} crate${n === 1 ? '' : 's'}</b>`;
const waiting = max => `at most ${max} on the ground`;
const until = end => (end > 0 ? `, until ${clock(end)}` : '');

export function sentence(row) {
  const [red, blue] = [isOn(row, 0), isOn(row, 1)];
  const parts = [];
  if (red) {
    const init = Math.min(row[0] + row[1], row[8]);
    let s = init ? `${count(init, 'red')} at the start` : '';
    if (row[4] === 0) s += ', then no more';
    else {
      const from = row[2] > 0 ? `from ${clock(row[2])} ` : '';
      s += init ? `, then ${from}one every ${seconds(row[6] + 1)} s` : `A <b class="zc-red">red crate</b> ${from}every ${seconds(row[6] + 1)} s`;
      s += `, ${waiting(row[8])}${until(row[4])}`;
    }
    parts.push(s + '.');
  }
  if (blue) {
    const what = `<b class="zc-blue">blue crate</b> every ${seconds(row[7] + 1)} s, ${waiting(row[9])}${until(row[5])}.`;
    const also = red ? 'also a ' : 'a ';
    parts.push(row[3] > 0 ? `From ${clock(row[3])} ${also}${what}` : (red ? 'Also a ' : 'A ') + what);
  }
  if (!parts.length) return 'No crates fall here.';
  return parts.join(' ');
}

// ---- pictures: a crate as in the game, and the timeline ----
const COLOURS = [['#e81818', '#a00c0c'], ['#1726f0', '#0a1290'], ['#4a4d57', '#17181d']];      // 2: the black one a rule drops
function crate(x, y, s, k) {
  const [side, line] = COLOURS[k], q = s * 0.22;
  return `<g transform="translate(${x.toFixed(1)},${y})"><rect width="${s}" height="${s}" fill="${side}" stroke="#0a0a10"/>`
    + `<path d="M0 0L${s} ${s}M${s} 0L0 ${s}" stroke="${line}"/>`
    + `<rect x="${q}" y="${q}" width="${s - 2 * q}" height="${s - 2 * q}" fill="#f4ee00" stroke="${line}"/></g>`;
}
export const crateIcon = (k, s = 20) => `<svg class="crate" width="${s}" height="${s}" viewBox="0 0 20 20">${crate(1, 1, 18, k)}</svg>`;

// two lanes: what falls when every crate is picked up at once, and what falls when nobody touches them
export function timeline(row) {
  const S = 9, W = 320, len = SHOWN * TICKS, at = t => 4 + t / len * (W - 8 - S);
  // crates that would cover each other go on top, those at the start always
  const pile = (ticks, k) => {
    const levels = [];
    return ticks.map(t => {
      let n = levels.findIndex(last => at(t) - last >= S);
      if (n < 0) n = levels.length;
      levels[n] = at(t);
      return [at(t), n, k];
    });
  };
  const lane = (title, how) => {
    const all = [0, 1].map(k => (isOn(row, k) ? how(row, k, len) : []));
    const piles = all.map(pile), high = piles.map(p => Math.min(TALL, p.reduce((h, c) => Math.max(h, c[1] + 1), 0)));
    const cut = piles.flat().some(c => c[1] >= TALL) ? ' (not all drawn)' : '';
    const top = high[1] * (S + 1) + (high[1] ? 3 : 0), base = top + Math.max(1, high[0]) * (S + 1);
    let g = '';
    for (let s = 0; s <= SHOWN; s += 30) {
      const x = at(s * TICKS) + (s === SHOWN ? S : 0);
      g += `<line x1="${x}" x2="${x}" y1="0" y2="${base}"/>`
        + `<text x="${x}" y="${base + 11}" text-anchor="${s ? (s === SHOWN ? 'end' : 'middle') : 'start'}">${clock(s * TICKS)}</text>`;
    }
    g += `<line x1="4" x2="${W - 4}" y1="${base}" y2="${base}"/>`;
    for (const [x, n, k] of piles.flat()) if (n < TALL) g += crate(x, (k ? top - (high[1] ? 3 : 0) : base) - (n + 1) * (S + 1), S, k);
    const n = all.map(a => a.length), said = [n[0] ? n[0] + ' red' : '', n[1] ? n[1] + ' blue' : ''].filter(Boolean).join(', ') || 'none';
    return `<div class="zc-lane"><span>${title}</span><b>${said}${cut}</b></div><svg class="zc-time" viewBox="0 0 ${W} ${base + 14}">${g}</svg>`;
  };
  return lane('If players grab them at once', drops) + lane('If nobody touches them', untouched);
}

// ---- the form ----
const rateOf = (row, k) => (row[6 + k] >= MIN_RATE - 1 ? row[6 + k] : k ? 899 : 149);
const same = (a, b) => a.every((v, i) => v === b[i]);
const stepper = (f, v, min, step, label) => `<span class="step"><button type="button" data-by="-1" aria-label="Less">−</button>`
  + `<input type="number" data-zf="${f}" min="${min}" step="${step}" value="${v}" aria-label="${label}">`
  + `<button type="button" data-by="1" aria-label="More">+</button></span>`;

function streamForm(row, k, open, o) {
  const end = row[4 + k], rate = rateOf(row, k), only = end === 0;
  const line = (label, field) => `<div class="field"><label>${label}</label>${field}</div>`;
  const number = (f, v, min, step, label) => stepper(f + k, v, min, step, label);
  const time = (f, v, label) => `<input type="text" class="time" data-zf="${f}${k}" value="${clock(v)}" aria-label="${label}"> <small>min:sec</small>`;
  const stops = `<select data-zf="stop${k}" aria-label="When they stop"><option value="never"${end < 0 ? ' selected' : ''}>never</option>
    <option value="at"${end > 0 ? ' selected' : ''}>at a time</option>
    ${k ? '' : `<option value="start"${only ? ' selected' : ''}>after those at the start</option>`}</select>`;
  return (k ? '' : line('At the start', number('init', Math.min(row[0] + row[1], row[8] || o.crates), 0, 1, 'Crates at the start')))
    + (only ? '' : line(k ? 'One every' : 'Then one every', number('rate', seconds(rate + 1), 0.2, 1, 'Seconds between two crates') + ' <small>seconds</small>'))
    + line('Most on the ground', number('max', row[8 + k], 1, 1, 'Most crates on the ground'))
    + (row[8 + k] === 1 && !only ? `<div class="zc-warn">Only one can lie here: the next falls when somebody has picked it up, however short the time
      above is. <button type="button" class="link" data-zmax="${k}">Allow 3</button></div>` : '')
    + (row[8 + k] > o.crates ? `<div class="zc-warn">More than ${o.crates} only when the battle has “Battle limits” on Extended: whoever starts it chooses that in
      the launcher. On Original this zone stops at ${o.crates}.</div>` : '')
    + `<details data-zd="${k}"${open ? ' open' : ''}><summary>When they begin and stop</summary>${only ? '' : line(k ? 'First one at' : 'First timed one at', time('start', Math.max(0, row[2 + k]), 'When the first one falls'))}`
    + line('They stop', stops + (end > 0 ? ' ' + time('end', end, 'When they stop') : '')) + '</details>';
}

// the row after the field f (as in data-zf, without the stream) of stream k is given a new value; null: not a value. most: the
// crates that a map can ever have
export function change(row, f, k, value, most = 40) {
  const r = row.slice();
  const n = parseFloat(value), within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (f === 'on') {
    if (value) {
      if (r[4 + k] === 0) r[4 + k] = -1;
      r[8 + k] = Math.max(1, r[8 + k]);
    } else r[8 + k] = r[4 + k] = r[2 + k] = r[6 + k] = 0;
    if (!k) { r[1] = 0; r[0] = value ? Math.max(1, r[0]) : 0; }
  } else if (f === 'stop') {
    r[4 + k] = value === 'never' ? -1 : value === 'start' ? 0 : Math.max(120 * TICKS, r[2 + k] + 60 * TICKS);
  } else if (f === 'start' || f === 'end') {
    const t = parseClock(value);
    if (t === null) return null;
    r[(f === 'start' ? 2 : 4) + k] = within(t, 0, 3600 * TICKS);
    if (f === 'end' || r[4 + k] > 0) r[4 + k] = Math.max(r[4 + k], r[2 + k] + TICKS);      // an end before the first crate means none
  } else if (isNaN(n)) return null;
  else if (f === 'init') { r[0] = within(Math.round(n), 0, most); r[1] = 0; r[8] = Math.max(r[8], r[0]); }
  else if (f === 'rate') r[6 + k] = within(Math.round(n * TICKS), MIN_RATE, 3600 * TICKS) - 1;
  else if (f === 'max') { r[8 + k] = within(Math.round(n), k, most); if (!k && r[8] && r[0] + r[1] > r[8]) { r[0] = r[8]; r[1] = 0; } }
  if (r[4 + k] !== 0) r[6 + k] = rateOf(r, k);
  return r;
}

// The game adds the moment a rule fires to the start and the end of the zones it starts, an end of -1 ("never") too: that
// one is then already past.
export function ruleText(row, starts) {
  if (!starts) return 'stops this zone: from then on nothing falls.';
  const never = [0, 1].some(k => isOn(row, k) && row[4 + k] < 0);
  return 'starts this zone: its timed crates wait until the rule fires, and their times count from then.'
    + (never ? ' <b>With “They stop: never” they would not fall at all: choose a time.</b>' : '');
}

// F: where the form goes. o: {row (null: the game's default), canReset: null allowed for this zone, effects: its
// scriptEffects(), write(row), say(text), openRule(n), crates: with so many on the
// map no more fall (limits.js), moreCrates: the same with the extended limits, null without them}
const unfolded = [false, false];
export function render(F, o) {
  const row = o.row || GAME_DEFAULT, preset = o.row && Object.keys(PRESETS).find(n => same(PRESETS[n], row));
  const chip = (name, on, title = '') => `<button type="button" aria-pressed="${on}" data-zp="${name}" title="${title}">${name}</button>`;
  const stream = (k, name, note) => {
    const on = isOn(row, k);
    return `<section class="zc-box ${k ? 'blue' : 'red'}"><label class="switch"><input type="checkbox" data-zf="on${k}"${on ? ' checked' : ''}>
      ${crateIcon(k)} <b>${name}</b></label>${note ? `<p class="hint">${note}</p>` : ''}${on ? streamForm(row, k, unfolded[k], o) : ''}</section>`;
  };
  F.innerHTML = `<div class="chips">${Object.keys(PRESETS).map(n => chip(n, n === preset)).join('')}${o.canReset || !o.row
    ? chip('Game default', !o.row, 'Red and blue crates, one of each every 2.4 seconds, up to 5 of each on the ground') : ''}</div>
    <p class="zc-sum">${sentence(row)}</p>
    ${o.effects.map(e => `<div class="zc-warn">A rule of this map ${ruleText(row, e.starts)} <button type="button" class="link" data-zr="${e.rule}">Show the rule</button></div>`).join('')}
    ${stream(0, 'Red crates', '')}
    ${stream(1, 'Blue crates', 'One blue crate in a pile is enough to build the super version.')}
    <h4>The first ${SHOWN / 60} minutes</h4>${timeline(row)}
    <p class="hint">Each crate falls on a random spot of the square. With ${o.crates} crates on the whole map
      the next ones wait for room, the blue ones first${o.moreCrates ? `; with ${o.moreCrates} when the battle has “Battle limits” on Extended` : ''}.${o.effects.length ? ' The rule above is left out of this picture.' : ''}</p>`;
  F.querySelectorAll('[data-zf]').forEach(el => {
    el.onchange = () => {
      const f = el.dataset.zf, r = change(row, f.slice(0, -1), +f.slice(-1), el.type === 'checkbox' ? el.checked : el.value, o.moreCrates || o.crates);
      if (r) o.write(r);
      else { o.say('Write a time as minutes:seconds, for example 1:30.'); render(F, o); }
    };
  });
  F.querySelectorAll('[data-zmax]').forEach(el => { el.onclick = () => o.write(change(row, 'max', +el.dataset.zmax, 3)); });
  F.querySelectorAll('[data-zd]').forEach(el => { el.ontoggle = () => { unfolded[+el.dataset.zd] = el.open; }; });
  F.querySelectorAll('[data-zp]').forEach(el => {
    el.onclick = () => o.write(PRESETS[el.dataset.zp] ? PRESETS[el.dataset.zp].slice() : null);
  });
  F.querySelectorAll('[data-zr]').forEach(el => { el.onclick = () => o.openRule(+el.dataset.zr); });
}
