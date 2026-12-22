// A crate zone's settings in the Inspector: the form, a sentence that says what they do, and what will fall in the
// first minutes, worked out as the game does it. The numbers: docs/FORMATS.md, "Crate zones".
//
// A zone's row: [init0, init1, start0, start1, end0, end1, rate0, rate1, max0, max1], stream 0 the red crates, 1 the
// blue (mega) ones, times in game ticks. No store here (ui.js gives the row and takes the new one), so node can test it.

export const TICKS = 25;                                              // a second, European disc
export const GAME_DEFAULT = [0, 0, 0, 0, -1, -1, 60, 60, 5, 5];       // what the game does with a zone that has no row
export const PRESETS = {
  Few: [1, 0, 0, 0, 45000, 0, 150, 0, 2, 0],
  Normal: [3, 0, 0, 0, 45000, 0, 150, 0, 4, 0],
  Lots: [4, 0, 0, 0, -30, -30, 30, 3600, 8, 1],
  Crazy: [10, 0, 0, 3600, -30, -30, 90, 900, 6, 1],
};
const SHOWN = 180;                                                    // seconds of the timeline
const MIN_RATE = 4;                                                   // ticks; 0 with an end divides by zero in the game

// ---- what the game does ----
export const isOn = (row, k) => row[8 + k] > 0 && (row[4 + k] !== 0 || (k === 0 && row[0] + row[1] > 0));

// the ticks at which stream k's crates fall in the first len ticks, every crate being picked up at once
export function drops(row, k, len) {
  const [start, end, max] = [row[2 + k], row[4 + k], row[8 + k]];
  let rate = row[6 + k];
  const out = [];
  if (max <= 0) return out;
  // the most crates in all, those at the start included: the game keeps the low 16 bits of an unsigned division
  const budget = end !== 0 && rate > 0 ? (Math.floor(((end - start) >>> 0) / rate) << 16) >> 16 : -1;
  const drop = t => {
    out.push(t);
    if (budget > 0 && budget - out.length < 5) rate = (rate * 4915) >> 12;     // the last ones come slower and slower
  };
  if (k === 0) for (let i = Math.min(row[0] + row[1], max); i > 0; i--) drop(0);
  for (let t = Math.max(0, start), wait = 0; t < len; t++) {
    if ((end >= 0 && t >= end) || (budget >= 0 && out.length >= budget)) break;
    if (wait > 0) wait--;
    else { drop(t); wait = rate; }
  }
  return out;
}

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
        const d = (c[0] - x / 2) ** 2 + (c[1] - (127 - z) / 2) ** 2;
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
const waiting = max => (max === 1 ? 'one at a time' : `up to ${max} waiting`);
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
  const n = [0, 1].map(k => drops(row, k, SHOWN * TICKS).length);
  return `${parts.join(' ')}<br><span class="hint">In the first ${SHOWN / 60} minutes: up to ${n[0]} red and ${n[1]} blue.</span>`;
}

// ---- pictures: a crate as in the game, and the timeline ----
const COLOURS = [['#e81818', '#a00c0c'], ['#1726f0', '#0a1290']];
function crate(x, y, s, k) {
  const [side, line] = COLOURS[k], q = s * 0.22;
  return `<g transform="translate(${x.toFixed(1)},${y})"><rect width="${s}" height="${s}" fill="${side}" stroke="#0a0a10"/>`
    + `<path d="M0 0L${s} ${s}M${s} 0L0 ${s}" stroke="${line}"/>`
    + `<rect x="${q}" y="${q}" width="${s - 2 * q}" height="${s - 2 * q}" fill="#f4ee00" stroke="${line}"/></g>`;
}
const icon = k => `<svg width="20" height="20">${crate(1, 1, 18, k)}</svg>`;

export function timeline(row) {
  const S = 10, W = 320, len = SHOWN * TICKS, at = t => 4 + t / len * (W - 8 - S);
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
  const piles = [0, 1].map(k => pile(drops(row, k, len), k));
  const high = piles.map(p => p.reduce((h, c) => Math.max(h, c[1] + 1), 0));
  const top = high[1] * (S + 1) + 4, base = top + Math.max(1, high[0]) * (S + 1) + 2;
  let g = '';
  for (let s = 0; s <= SHOWN; s += 30) {
    const x = at(s * TICKS) + (s === SHOWN ? S : 0);
    g += `<line x1="${x}" x2="${x}" y1="0" y2="${base}" stroke="#2b2f3a"/>`
      + `<text x="${x}" y="${base + 12}" fill="#8b93a1" font-size="10" text-anchor="${s ? (s === SHOWN ? 'end' : 'middle') : 'start'}">${clock(s * TICKS)}</text>`;
  }
  for (const [x, n, k] of piles.flat()) g += crate(x, (k ? top : base) - (n + 1) * (S + 1), S, k);
  return `<svg class="zc-time" viewBox="0 0 ${W} ${base + 16}">${g}</svg>`;
}

// ---- the form ----
const rateOf = (row, k) => (row[6 + k] >= MIN_RATE - 1 ? row[6 + k] : k ? 899 : 149);
const same = (a, b) => a.every((v, i) => v === b[i]);

function streamForm(row, k) {
  const end = row[4 + k], rate = rateOf(row, k);
  const line = (label, field) => `<div class="row"><label>${label}</label>${field}</div>`;
  const number = (f, v, min, step = 1) => `<input type="number" data-zf="${f}${k}" min="${min}" step="${step}" value="${v}">`;
  const time = (f, v) => `<input type="text" data-zf="${f}${k}" value="${clock(v)}" title="minutes:seconds">`;
  const stops = `<select data-zf="stop${k}"><option value="never"${end < 0 ? ' selected' : ''}>never</option>
    <option value="at"${end > 0 ? ' selected' : ''}>at a time</option>
    ${k ? '' : `<option value="start"${end === 0 ? ' selected' : ''}>right after the start</option>`}</select>`;
  return (k ? '' : line('At the start', number('init', row[0] + row[1], 0) + ' crates'))
    + (end === 0 ? '' : line(k ? 'One every' : 'Then one every', number('rate', seconds(rate + 1), 0.2, 0.2) + ' seconds')
      + line(k ? 'First at' : 'First of these at', time('start', Math.max(0, row[2 + k]))))
    + line('Stops', stops + (end > 0 ? ' ' + time('end', end) : ''))
    + line('Waiting, at most', number('max', row[8 + k], k))
    + (k ? '' : '<div class="hint">When that many are waiting none fall, until one is picked up. 0: no red crates.</div>');
}

// the row after the field f (as in data-zf, without the stream) of stream k is given a new value; null: not a value
export function change(row, f, k, value) {
  const r = row.slice();
  const n = parseFloat(value), within = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (f === 'on') {
    if (value) {
      if (r[4 + k] === 0) r[4 + k] = -1;
      r[8 + k] = Math.max(1, r[8 + k]);
    } else r[8 + k] = r[4 + k] = r[2 + k] = r[6 + k] = 0;
  } else if (f === 'stop') {
    r[4 + k] = value === 'never' ? -1 : value === 'start' ? 0 : Math.max(120 * TICKS, r[2 + k] + 60 * TICKS);
  } else if (f === 'start' || f === 'end') {
    const t = parseClock(value);
    if (t === null) return null;
    r[(f === 'start' ? 2 : 4) + k] = within(t, 0, 3600 * TICKS);
    if (f === 'end' || r[4 + k] > 0) r[4 + k] = Math.max(r[4 + k], r[2 + k] + TICKS);      // an end before the first crate means none
  } else if (isNaN(n)) return null;
  else if (f === 'init') { r[0] = within(Math.round(n), 0, 40); r[1] = 0; r[8] = Math.max(r[8], r[0]); }
  else if (f === 'rate') r[6 + k] = within(Math.round(n * TICKS), MIN_RATE, 3600 * TICKS) - 1;
  else if (f === 'max') { r[8 + k] = within(Math.round(n), k, 40); if (!k && r[8] && r[0] + r[1] > r[8]) { r[0] = r[8]; r[1] = 0; } }
  if (r[4 + k] !== 0) r[6 + k] = rateOf(r, k);
  return r;
}

// The game adds the moment a rule fires to the start and the end of the zones it starts, an end of -1 ("never") too: that
// one is then already past.
export function ruleText(row, starts) {
  if (!starts) return 'stops this zone: from then on nothing falls.';
  const never = [0, 1].some(k => isOn(row, k) && row[4 + k] < 0);
  return 'starts this zone: its timed crates wait until the rule fires, and their times count from then.'
    + (never ? ' <b>With "Stops: never" they would not fall at all: choose a time.</b>' : '');
}

// F: where the form goes. o: {row (null: the game's default), canReset: null allowed for this zone, effects: its
// scriptEffects(), write(row), say(text), openRule(n)}
export function render(F, o) {
  const row = o.row || GAME_DEFAULT, preset = o.row && Object.keys(PRESETS).find(n => same(PRESETS[n], row));
  const chip = (name, on, title = '') => `<button type="button" class="zc-chip${on ? ' on' : ''}" data-zp="${name}" title="${title}">${name}</button>`;
  const blue = isOn(row, 1);
  F.innerHTML = `<div class="zc">
    <div class="zc-chips">${Object.keys(PRESETS).map(n => chip(n, n === preset)).join('')}
      ${o.canReset || !o.row ? chip('Game default', !o.row, 'No settings of its own: the game drops red and blue crates, one of each every 2.4 s, up to 5 of each') : ''}
      ${o.row && !preset ? '<span class="zc-chip on">My own</span>' : ''}</div>
    <div class="zc-sum">${sentence(row)}</div>
    ${o.effects.map(e => `<div class="zc-warn">⚠ A mission script rule ${ruleText(row, e.starts)} <a href="#" data-zr="${e.rule}">Open the rule</a></div>`).join('')}
    <div class="zc-box red"><h4>${icon(0)} Red crates <span class="hint">normal</span></h4>${streamForm(row, 0)}</div>
    <div class="zc-box blue"><h4>${icon(1)} Blue crates <span class="hint">mega</span>
      <label class="xchk"><input type="checkbox" data-zf="on1"${blue ? ' checked' : ''}> on</label></h4>
      <div class="hint">Same size as a red one. One blue crate in a stack is enough: the whole stack turns blue and builds
        the super version.</div>${blue ? streamForm(row, 1) : ''}</div>
    <h4>What will fall here</h4>${timeline(row)}
    <div class="hint">The first ${SHOWN / 60} minutes, if every crate is picked up at once${o.effects.length ? ' and leaving the mission script out' : ''}.
      Times of the European disc: on the American one everything comes a sixth sooner.</div></div>`;
  F.querySelectorAll('[data-zf]').forEach(el => {
    el.onchange = () => {
      const f = el.dataset.zf, r = change(row, f.slice(0, -1), +f.slice(-1), el.type === 'checkbox' ? el.checked : el.value);
      if (r) o.write(r);
      else { o.say('that is not a value for this field'); render(F, o); }
    };
  });
  F.querySelectorAll('[data-zp]').forEach(el => {
    el.onclick = () => o.write(PRESETS[el.dataset.zp] ? PRESETS[el.dataset.zp].slice() : null);
  });
  F.querySelectorAll('[data-zr]').forEach(el => { el.onclick = e => { e.preventDefault(); o.openRule(+el.dataset.zr); }; });
}
