// The mission script in words: what each record of store.script() does, as sentences with the values to change in
// them. The format: docs/FORMATS.md, "Mission script". No page here (ui.js shows it), so the tests can load it.
//
// A sentence is HTML; what can be changed is an <input>/<select data-p="path in the model" data-f="format">, what is on
// the map a <span class="ms-spot" data-spot='[shapes]'> (lit up in the 2D view) and, where a click on the map can move
// it, data-move="path".

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const BATTLE_NAMES = {
  story: 'Story mission', deathmatch: 'Death Match', capture: 'Capture', domination: 'Domination', bombball: 'Bomb Ball',
};
export const TYPE_NAMES = {
  1: 'Rule', 2: 'Unit health', 3: 'Sensor', 4: 'Condition or action', 5: 'Ending: win', 6: 'Ending: lose', 7: 'Craters',
  8: 'Alliances', 9: 'Turned object', 10: 'Ground animation', 11: 'Object colour and health', 12: 'Smoke',
  13: 'Ending: bonus goal', 14: 'Ending: most points win', 15: 'Ending: fewest points lose',
};
const isEnding = t => t === 5 || t === 6 || t >= 13;
export const isAction = op => (op >= 3 && op <= 6) || op >= 15;
const ZONES = [1, 2, 3, 4, 6];     // the sensor modes that watch zones
const TIMER = 5;

// the records of one type, each with its place in the model (ri); their order is how the script names them
export const ofType = (m, t) => m.records.map((r, ri) => ({ r, ri })).filter(x => x.r.t === t);

// ---- places: half-tiles of the script -> the 2D view's world (512 = 64 tiles). An object's z is mirrored like the
// PND's; the others are half-tile cells, so their mirror starts at 127 (ENG 800ee510, GAME 800ede64) ----
export const objectSpot = (x, z) => ({ x: x * 4, z: 512 - z * 4 });
export const cellSpot = (x, z) => ({ x: x * 4, z: (127 - z) * 4 });
export const zoneSpot = ([x, z, w, h]) => ({ x: x * 4, z: (127 - h - z) * 4, w: w * 4, h: h * 4 });
export const toObject = (wx, wz) => [clamp(wx / 4), clamp(128 - wz / 4)];
export const toCell = (wx, wz) => [clamp(wx / 4), clamp(127 - wz / 4)];
export const toZone = (wx, wz, w, h) => [clamp(wx / 4 - w / 2), clamp(127 - h / 2 - wz / 4)];     // by its middle
const clamp = v => Math.max(0, Math.min(127, Math.round(v)));

// ---- times: the script has milliseconds, the page minutes:seconds. A clock that is to meet the time limit is tested
// one millisecond before it, as the disc's scripts do (at the limit the battle is already over) ----
export function timeText(ms) {
  const s = Math.round(ms / 100) / 10, m = Math.floor(s / 60), rest = Math.round((s - m * 60) * 10) / 10;
  return m + ':' + (rest < 10 ? '0' : '') + rest;
}
export function parseTime(text) {
  const p = /^\s*(?:(\d+):)?(\d+(?:\.\d+)?)\s*$/.exec(text);
  return p ? Math.round(((+p[1] || 0) * 60 + +p[2]) * 1000) : null;
}

// ---- the model's changes from the page ----
export function setAt(m, path, val) {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, k) => o[k], m)[last] = val;
}
export function setValue(m, path, format, text) {
  let v;
  if (format === 'time') {
    v = parseTime(text);
    if (v === null) return false;
    if (path === 'timeLimit') return setLimit(m, v || -1000);
    if (v === m.timeLimit) v -= 1;
  } else {
    v = Math.round(Number(text));
    if (text === '' || !Number.isFinite(v)) return false;
    if (format === 'more') v -= 1;      // "more than 1" is shown as 2
  }
  setAt(m, path, v);
  return true;
}
function setLimit(m, ms) {
  const sensors = ofType(m, 3);
  if (m.timeLimit > 0 && ms > 0)      // the clocks that waited for the old limit wait for the new one
    for (const { r } of ofType(m, 4))
      if (!isAction(r.op) && r.op < 7 && r.a >= 0 && sensors[r.a].r.mode === TIMER && r.value === m.timeLimit - 1)
        r.value = ms - 1;
  m.timeLimit = ms;
  return true;
}

// ---- the objects a counter counts ----
// "When 2 of these 4 are destroyed" takes, in the script, a counter, a rule for each object that adds 1 to it, and the
// rule or goal that reads it. {counter: {objs: [{ri: its rule, at: its place}], readers: [records that test it], whole}}
// for each counter that only such rules change; whole: they do nothing else, so the page shows the lot as one thing
export function counted(m) {
  const sensors = ofType(m, 3), conds = ofType(m, 4), rules = ofType(m, 1), out = {};
  const again = new Set(rules.flatMap(x => x.r.rearm));
  sensors.forEach(({ r: s }, a) => {
    if (![s.units, s.teams, s.props, s.items].every(l => l && !l.length) || s.zones.length || s.mode === TIMER || s.mode === 7 || s.mode === 8) return;
    const acts = c => conds[c] && isAction(conds[c].r.op) && conds[c].r.a === a, tests = c => conds[c] && !isAction(conds[c].r.op) && (conds[c].r.a === a || conds[c].r.b === a);
    const mine = rules.map((x, n) => ({ ...x, n })).filter(x => x.r.conds.some(acts));
    if (!mine.length || m.start.some(acts) || !mine.every(({ r, n }) => r.objs.length === 1 && !r.props.length && !(r.mode >= 4 && r.mode <= 6) && !again.has(n)
      && r.conds.every(c => conds[c] && isAction(conds[c].r.op)) && r.conds.filter(acts).length === 1
      && r.conds.filter(acts).every(c => conds[c].r.op === 4 && conds[c].r.value === 1))) return;
    if (new Set(mine.map(x => x.r.objs[0].join())).size < mine.length) return;
    const readers = m.records.map((r, ri) => ({ r, ri })).filter(x => x.r.conds && x.r.conds.some(tests))
      .sort((x, y) => isEnding(y.r.t) - isEnding(x.r.t) || x.ri - y.ri);      // as the page shows them
    const plain = r => r.mode < 0 && r.conds.length === 1 && !r.ownerPoints && !r.otherPoints
      && ['crates', 'anims', 'rearm', 'strengths', 'spawnProps', 'zones', 'unitsAt', 'unitsRandom'].every(k => !r[k].length);
    out[a] = { objs: mine.map(({ r, ri }) => ({ ri, at: r.objs[0] })), readers: readers.map(x => x.ri), whole: readers.length > 0 && mine.every(x => plain(x.r)) };
  });
  return out;
}
// how many of them a condition waits for ("more than 1" is 2), null when it says something else
export const wanted = c => (c.op === 0 ? c.value : c.op === 2 ? c.value + 1 : null);

// ---- sentences ----
// ctx: {units: {id: name}, battle: a battle's script (else the story's), teams, nearest(x, z) -> {label, at, i, far} of
// the object at a spot of the world, zone(rule, k) -> {label, at, far} of the crate zone that its place k is about, send:
// the unit types a rule can send in here, weapon(kind): the name of what a hidden weapon crate gives, '' when it has none,
// plain: only to be read, without fields and places}
export function describe(m, ctx) {
  const sensors = ofType(m, 3), conds = ofType(m, 4), rules = ofType(m, 1);
  const num = (path, v, w = 4) => ctx.plain ? String(v) : `<input type="number" class="ms-v" style="width:${w}em" data-p="${path}" value="${v}">`;
  const time = (path, v) => ctx.plain ? timeText(v) : `<input class="ms-v" style="width:4.6em" data-p="${path}" data-f="time" value="${timeText(v)}">`;
  const pick = (path, v, names) => ctx.plain ? esc(names[v] === undefined ? v : names[v]) : `<select class="ms-v" data-p="${path}">`
    + Object.entries(names[v] === undefined ? { [v]: v, ...names } : names)
      .map(([k, n]) => `<option value="${k}"${+k === v ? ' selected' : ''}>${esc(n)}</option>`).join('') + '</select>';
  const spot = (text, shapes, move) => ctx.plain ? esc(text) : `<span class="ms-spot" tabindex="0" data-spot='${JSON.stringify(shapes)}'`
    + (move ? ` data-move="${move}" title="click, then click its new place on the map"` : '') + `>${esc(text)}</span>`;
  const unit = id => ctx.units[id] || 'unit type ' + id;
  const teamName = t => (t >= 4 ? `Team ${t - 3}'s animals` : 'Team ' + (t + 1) + (t === 0 && !ctx.battle ? ' (you)' : ''));
  const list = (a, word = 'and') => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' ' + word + ' ' + a[a.length - 1]);

  // each sensor's kind and number within it ("zone 2", "clock 1", "counter 3")
  const groups = counted(m), nth = {}, info = sensors.map(({ r }, i) => {
    const none = l => l !== null && !l.length;
    const kind = r.mode === TIMER ? 'clock' : r.mode === 7 ? 'items' : r.mode === 8 ? 'health'
      : none(r.units) && none(r.teams) && none(r.props) && none(r.items) ? 'counter'
        : ZONES.includes(r.mode) ? 'zone' : 'count';
    if (groups[i] && groups[i].whole) return { r, kind, n: 0 };      // it needs no name: the page never shows it
    nth[kind] = (nth[kind] || 0) + 1;
    return { r, kind, n: nth[kind] };
  });
  const teamsOf = r => (r.teams || []).map(([t, extra]) => (extra ? t + 4 : t));
  const zoneOf = s => (s.r.zones.length ? spot('zone ' + s.n, s.r.zones.map(zoneSpot)) : 'zone ' + s.n);
  const everyone = r => r.teams === null || (teamsOf(r).filter(t => t < 4).length >= Math.min(4, ctx.teams));
  function who(r) {
    if (r.units.length) {
      const names = list(r.units.map(u => unit(u[0])), 'or');
      return r.teams && r.teams.length && !everyone(r) ? `${names} of ${list(teamsOf(r).map(teamName), 'or')}` : names;
    }
    if (r.scope === 3) return 'the buddy a player controls' + (everyone(r) ? '' : ` (${list(teamsOf(r).map(teamName), 'or')})`);
    if (r.teams && r.teams.length && !everyone(r)) return list(teamsOf(r).map(teamName), 'or');
    return r.scope === 2 ? 'an animal or civilian' : 'any team';
  }
  function sensorName(i) {
    const s = info[i];
    if (!s) return 'nothing';
    if (s.kind === 'counter' && groups[i] && groups[i].whole) return `how many of the ${groups[i].objs.length} ${broken(i).what} are destroyed`;
    if (s.kind === 'counter' && !ctx.plain) return `<b title="A number that rules of this map change and look at.">counter ${s.n}</b>`;
    if (s.kind === 'counter' || s.kind === 'clock') return `<b>${s.kind} ${s.n}</b>`;
    if (s.kind === 'zone') return zoneOf(s);
    if (s.kind === 'items') return 'the listed items';
    if (s.kind === 'health') return 'the health of the listed objects';
    if (s.r.props.length && !s.r.units.length) return `the number of props of type ${s.r.props.map(p => p[0]).join(', ')}`;
    return s.r.units.length ? `the number of ${esc(who(s.r))}` : `the teams alive (${esc(who(s.r))})`;
  }

  function condition(ci, from) {      // from: the record it is read in
    const c = conds[ci];
    if (!c) return 'a condition that is not there';
    const { r } = c, p = `records.${c.ri}.value`, s = info[r.a];
    if (!s) return `sensor ${r.a}, which does not exist, is ${num(p, r.value)}`;
    const cmp = ['is', 'is less than', 'is more than'][r.op];
    if (r.op >= 7 && r.op <= 12) {
      const words = ['is the same as', 'is less than', 'is more than'][(r.op - 7) >> 1];
      return `${sensorName(r.a)} ${words} ${(r.op - 7) % 2 ? 'the times it was switched on' + (r.a === r.b ? '' : ` (${sensorName(r.b)})`) : sensorName(r.b)}`;
    }
    if (r.op === 13) return r.value ? `${esc(who(s.r))} takes ${zoneOf(s)}` : `${zoneOf(s)} is left empty`;
    if (r.op === 14) {      // one that several sentences share is only told: a change here would change them all
      const shared = m.records.filter(x => x.conds && x.conds.includes(ci)).length > 1;
      return `${zoneOf(s)} belongs to ${shared ? esc(teamNames()[r.value]) : pick(p, r.value, teamNames())}`;
    }
    if (s.kind === 'clock') return `${sensorName(r.a)} ${r.op ? cmp : 'reaches'} ${time(p, r.value)}`;
    if (s.kind === 'count' && !s.r.units.length && !s.r.props.length) {
      const t = teamsOf(s.r);
      if (t.length === 1) {
        const alone = !s.r.teams[0][1] && conds.filter(x => x.r.a === r.a || x.r.b === r.a).length === 1;   // no other sentence changes with it
        if (r.op === 0 && r.value === 0) return `${alone ? pick(`records.${sensors[r.a].ri}.teams.0.0`, t[0], teamNames(false)) : `<b>${esc(teamName(t[0]))}</b>`} has nobody left`;
        if ((r.op === 2 && r.value === 0) || (r.op === 0 && r.value === 1)) return `<b>${esc(teamName(t[0]))}</b> has somebody left`;
      }
      const of = everyone(s.r) ? '' : ` of ${esc(list(t.map(teamName)))}`;
      return `${['only', 'fewer than', 'more than'][r.op]} ${num(p, r.value, 3)} team${r.value === 1 ? '' : 's'}${of} ${r.value === 1 ? 'is' : 'are'} left alive`;
    }
    if (s.kind === 'zone') {
      if (!s.r.units.length && r.op === 2 && r.value === 0) return `${esc(who(s.r))} is in ${zoneOf(s)}`;
      if (!s.r.units.length && r.op === 0 && r.value < 2)
        return r.value ? `${teamsOf(s.r).length > 1 && !everyone(s.r) ? 'one of ' : ''}${esc(who(s.r))} is in ${zoneOf(s)}` : `nobody of ${esc(who(s.r))} is in ${zoneOf(s)}`;
      return `${s.r.units.length ? 'the number of ' + esc(who(s.r)) : 'the number of teams (' + esc(who(s.r)) + ')'} in ${zoneOf(s)} ${cmp} ${num(p, r.value, 3)}`;
    }
    if (s.kind !== 'counter') return `${sensorName(r.a)} ${cmp} ${num(p, r.value)}`;
    const g = groups[r.a], by = rules.map((x, n) => (x.r.conds.some(c => changes(c, r.a)) ? shownAs(n) : 0)).filter(n => n);
    if (g && g.whole && wanted(r) !== null) return objectsDown(r.a, c, from);
    if (g && (g.whole || g.objs.length > 1)) {
      const b = broken(r.a), many = g.objs.length;
      return `${['', 'fewer than ', 'more than '][r.op]}${num(p, r.value, 3)} of the ${many} ${spot(b.what, b.places)} are destroyed${g.whole ? '' : ` <span class="hint">(${sensorName(r.a)})</span>`}`
        + (r.value > many ? ` <span class="ms-warn">⚠ only ${many} are counted</span>` : '');
    }
    const still = r.value && !changed.has(r.a) ? ` <span class="ms-warn">⚠ nothing changes ${sensorName(r.a)}</span>` : '';
    return `${sensorName(r.a)} ${cmp} ${num(p, r.value)}${by.length ? ` <span class="hint">(changed by ${by.length > 4 ? by.length + ' events' : `event${by.length > 1 ? 's' : ''} ${list(by)}`})</span>` : ''}${still}`;
  }
  const changes = (ci, a) => !!conds[ci] && (conds[ci].r.op === 3 || conds[ci].r.op === 4) && conds[ci].r.a === a;
  // the objects a counter counts: {what: their name, places, near}
  function broken(a) {
    const near = groups[a].objs.map(o => { const at = objectSpot(...o.at); return { at, near: ctx.nearest && ctx.nearest(at.x, at.z) }; });
    return { what: near.every(o => o.near && /\bhouse\b/.test(o.near.label)) ? 'houses' : 'objects', places: near.map(o => (o.near && o.near.at) || o.at) };
  }
  // "2 of these 4 houses are destroyed", with the objects themselves in the first sentence that is about them
  function objectsDown(a, c, from) {
    const g = groups[a], { r, ri } = c, n = g.objs.length, want = wanted(r), b = broken(a), first = g.readers[0] === from || from === undefined;
    const label = o => { const at = objectSpot(...o.at), near = ctx.nearest && ctx.nearest(at.x, at.z); return near ? near.label : ''; };
    const names = g.objs.map((o, k) => ({ name: label(o), html: object(o.ri, 'objs', 0, o.at, first && n > 1 ? { counter: a, k } : null) }))
      .sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true })).map(x => x.html);
    const many = want > n ? ` <span class="ms-warn">⚠ only ${n} are in the list</span>` : '';
    if (n === 1 && want === 1) return `${names[0]} is destroyed${more(`counter:${a}`)}`;
    if (ctx.plain) return `${want === n ? `the ${n}` : `${want} of the ${n}`} ${b.what} are destroyed`;
    const choice = `<select class="ms-v" data-p="records.${ri}.value"${r.op === 2 ? ' data-f="more"' : ''} aria-label="How many of them">`
      + [...new Set([...Array(n).keys()].map(k => k + 1).concat(want))].map(k => `<option value="${k}"${k === want ? ' selected' : ''}>${k === n ? 'all ' + n : k}</option>`).join('') + '</select>';
    if (!first) return `${choice} of the ${n} ${spot(b.what, b.places)} <span class="hint">listed in ${isEnding(m.records[g.readers[0]].t) ? 'the goal above' : 'event ' + shownAs(rules.findIndex(x => x.ri === g.readers[0]))}</span> are destroyed${many}`;
    return `${choice} of these ${b.what} ${want === 1 ? 'is' : 'are'} destroyed${many}<span class="ms-objs">${names.join('')}${more(`counter:${a}`)}</span>`;
  }
  const more = to => (ctx.plain ? '' : `<button type="button" class="ms-more" data-more="${to}" title="Choose one more object on the map">+ object</button>`);
  // the rules that only add 1 to a count shown in another sentence have no card of their own, and no number
  const parts = new Set(Object.values(groups).filter(g => g.whole).flatMap(g => g.objs.map(o => o.ri)));
  const shownAs = n => rules.slice(0, n + 1).filter(x => !parts.has(x.ri)).length;
  const changed = new Set([...m.start, ...rules.flatMap(x => x.r.conds)].map(c => conds[c] && conds[c].r).filter(r => r && (r.op === 3 || r.op === 4)).map(r => r.a));
  const teamNames = (none = true) => ({ ...(none ? { '-1': 'nobody' } : {}), ...Object.fromEntries([...Array(Math.max(ctx.teams, 2)).keys()].map(t => [t, teamName(t)])) });

  function action(ci) {
    const { r, ri } = conds[ci], p = `records.${ri}.value`, name = sensorName(r.a);
    switch (r.op) {
      case 3: return `take ${num(p, r.value, 3)} from ${name}`;
      case 4: return `add ${num(p, r.value, 3)} to ${name}`;
      case 5: return `switch ${name} off`;
      case 6: return `switch ${name} on`;
      case 15: case 17: return `start ${name} from zero`;
      case 16: case 18: return `stop ${name}`;
      case 19: return `set the player's marker to ${num(p, r.value, 3)} <span class="hint">(what it does is not known)</span>`;
      default: return `show message ${num(p, r.value, 3)}`;
    }
  }

  // an object of the map: its picture and name; a click chooses another. inList: {counter, k} when it can be taken out
  function object(ri, key, k, [x, z], inList) {
    const at = objectSpot(x, z), near = ctx.nearest && ctx.nearest(at.x, at.z), gone = near && near.far;
    const text = !near ? 'the object here' : gone ? 'an object that is not there' : ctx.plain ? near.label : near.label.replace(/^the /, '');
    if (ctx.plain) return esc(text);
    const spots = near && near.at && !gone ? [near.at] : [at];
    return `<span class="ms-obj"><button type="button" class="ms-spot${gone ? ' gone' : ''}" data-spot='${JSON.stringify(spots)}' data-object="records.${ri}.${key}.${k}"${near && near.i !== undefined && !gone ? ` data-pic="${near.i}"` : ''}`
      + ` title="Choose another object on the map">${esc(text)}</button>${inList ? `<button type="button" class="ms-out" data-out="${inList.counter}.${inList.k}" title="Take it out of the list" aria-label="Take ${esc(text)} out of the list">✕</button>` : ''}</span>`
      + (gone ? ` <span class="ms-warn">⚠ choose one: the game would take ${esc(near.label)}, ${near.far} tiles away</span>` : '');
  }

  function rule({ r, ri }, n) {
    const P = `records.${ri}`, when = [], then = [], notes = [];
    const place = (key, k, word = 'here') => spot(word, [(key === 'crates' ? cellSpot : objectSpot)(...placeOf(key, r[key][k]))], `${P}.${key}.${k}`);
    const objs = r.objs.map((o, k) => object(ri, 'objs', k, o));
    const props = r.props.map((o, k) => spot('the prop here', [cellSpot(...o)], `${P}.props.${k}`));
    const actsOnObjects = r.mode >= 4 && r.mode <= 6;
    if (objs.length && !actsOnObjects) when.push(`${list(objs)} ${objs.length > 1 ? 'are' : 'is'} destroyed${objs.length === 1 && !props.length && !r.conds.some(c => conds[c] && isAction(conds[c].r.op)) ? more(`rule:${ri}`) : ''}`);
    if (props.length) when.push(`${list(props)} ${props.length > 1 ? 'are' : 'is'} destroyed`);
    for (const c of r.conds) if (conds[c] && !isAction(conds[c].r.op)) when.push(condition(c, ri));
    when.sort((a, b) => a.includes('ms-objs') - b.includes('ms-objs'));      // a list of objects goes last

    const zones = r.zones.map((z, k) => crateZone(ri, k, z));
    if (r.mode === 0 && zones.length) then.push(`start the crates of ${list(zones)} <span class="hint">(none fall there before)</span>`);
    if (r.mode === 1 && zones.length) then.push(`stop the crates of ${list(zones)}`);
    const sendable = ctx.send ? Object.fromEntries(ctx.send.map(u => [u, unit(u)])) : ctx.units;
    const some = (key, k) => `${num(`${P}.${key}.${k}.1`, r[key][k][1], 3)} ${pick(`${P}.${key}.${k}.0`, r[key][k][0], sendable)}`;
    if (r.mode === 2) {
      r.unitsAt.forEach((_, k) => then.push(`send in ${some('unitsAt', k)} ${place('unitsAt', k)}`));
      r.unitsRandom.forEach((_, k) => then.push(`send in ${some('unitsRandom', k)} at a place of the game's choice`));
    }
    if (r.mode === 3) then.push(`take ${list(r.unitsRandom.map(u => esc(unit(u[0])))) || 'the units'} in the zone away`);
    if (objs.length && r.mode === 4) then.push(`switch ${list(objs)} on`);
    if (objs.length && r.mode === 5) then.push(`switch ${list(objs)} off`);
    if (objs.length && r.mode === 6) then.push(`paint ${list(objs)} in the colour of the zone's team`);
    if (r.mode === 7) r.spawnProps.forEach((q, k) => then.push(`bring in ${num(`${P}.spawnProps.${k}.1`, q[1], 3)} props of type ${num(`${P}.spawnProps.${k}.0`, q[0])} ${place('spawnProps', k)}`));
    r.crates.forEach((q, k) => {
      const what = ctx.weapon(q[3]);
      then.push(ctx.plain ? `drop a black crate with ${esc(what || 'nothing in it')}` : `drop a black crate with <button type="button" class="ms-weapon" data-weapon="${P}.crates.${k}.3" title="Choose what is in the crate">${esc(what || 'nothing in it')}</button> ${place('crates', k)}`
        + (what ? '' : ' <span class="ms-warn">⚠ this map has no such weapon: choose one</span>'));
    });
    if (r.ownerPoints) then.push(`give ${num(P + '.ownerPoints', r.ownerPoints)} points to the zone's team`);
    if (r.otherPoints) then.push(`give ${num(P + '.otherPoints', r.otherPoints)} points to the other teams`);
    r.anims.forEach(a => then.push('change ' + ground(a)));
    r.strengths.forEach((q, k) => then.push(`set the strength of ${sensorName(q[0])} to ${num(`${P}.strengths.${k}.1`, q[1])}`));
    for (const c of r.conds) if (conds[c] && isAction(conds[c].r.op)) then.push(action(c));
    const wakes = r.rearm.filter(k => k !== n);
    if (wakes.length) then.push(`make ${list(wakes.map(k => 'event ' + shownAs(k)))} ready again`);
    if (r.rearm.includes(n)) notes.push('every time');
    // GAME 800ede64: outside Domination (and mission 29) a rule that switches objects on starts as already done
    if (r.mode === 4 && ctx.mode !== 3 && ctx.mission !== 29) notes.push('only once another event makes it ready');
    return { n, ri, when, then, notes, no: shownAs(n), part: parts.has(ri) };
  }
  function crateZone(ri, k, z) {
    const got = ctx.zone && ctx.zone(m.records[ri], k), at = cellSpot(...z);
    if (!got) return spot('the crate zone nearest here', [at], `records.${ri}.zones.${k}`);
    if (ctx.plain) return esc(got.label);
    return `<button type="button" class="ms-spot" data-spot='${JSON.stringify([got.at])}' data-object="records.${ri}.zones.${k}" title="Choose another crate zone on the map">${esc(got.label)}</button>`
      + (got.far ? ` <span class="ms-warn">⚠ it is ${got.far} tiles from this rule's place: check that it is the right one</span>` : '');
  }
  const placeOf = (key, item) => (key === 'crates' ? item.slice(0, 2) : item.slice(2, 4));
  function ground(a) {
    const g = ofType(m, 10)[a];
    return g ? spot('the ground here', [{ x: g.r.x * 8, z: (64 - g.r.h - g.r.z) * 8, w: g.r.w * 8, h: g.r.h * 8 }]) : 'the ground';
  }

  function ending({ r, ri }) {
    const teams = r.teams && r.teams.length ? r.teams.map(teamName) : null;
    const who = !teams ? 'Whoever is left' : teams.length > 1 ? esc(list(teams)) : pick(`records.${ri}.teams.0`, r.teams[0], teamNames(false));
    const when = r.conds.map(c => (conds[c] ? (isAction(conds[c].r.op) ? action(c) : condition(c, ri)) : 'a condition that is not there'));
    const w = {
      5: ['win', teams ? who + (teams.length > 1 ? ' win' : ' wins') : 'Win'], 6: ['lose', teams ? who + (teams.length > 1 ? ' lose' : ' loses') : 'Everyone loses'],
      13: ['bonus', 'Bonus goal'], 14: ['win', 'Most points win'], 15: ['lose', 'Fewest points lose'],
    }[r.t];
    if (r.t === 14 || r.t === 15) when.unshift(ctx.battle ? 'the time or the points limit is reached' : 'the time is up');
    const notes = [];
    if (r.t === 13) notes.push('counts only if the mission is won');
    if (r.unlocks.length) notes.push(`unlocks reward ${r.unlocks.join(', ')}` + (r.missions.length ? ` if mission ${list(r.missions.map(String))} is done` : ''));
    return { ri, kind: w[0], title: w[1], when, notes };
  }

  // the zones that act by themselves, without a rule
  const effects = () => sensors.map(({ r, ri }, i) => {
    const s = info[i], v = num(`records.${ri}.strength`, r.strength);
    if (r.mode === 2) return { ri, text: `${zoneOf(s)} changes the health of ${esc(who(r))}: strength ${v} <span class="hint">(health a second: below 0 it hurts, above 0 it heals)</span>` };
    if (r.mode === 3) return { ri, text: `${zoneOf(s)} has its own temperature for ${esc(who(r))}: ${v} <span class="hint">(-80 freezes)</span>` };
    return null;
  }).filter(Boolean);

  function setup() {
    const out = [];
    out.push(m.timeLimit > 0
      ? `Time limit ${time('timeLimit', m.timeLimit)} <span class="hint">(0:00 for none)</span>`
      : `No time limit. Set one: ${time('timeLimit', 0)}`);
    out.push(`Timed power-ups: ${pick('powerUps', m.powerUps, { 0: 'off', 1: 'on' })}`);
    if (m.start.length) out.push('At the start: ' + list(m.start.map(c => (conds[c] ? action(c) : '?'))));
    if (info[m.hudSensor]) out.push(`On screen: ${sensorName(m.hudSensor)}, out of ${num('hudTotal', m.hudTotal)}`);
    info.forEach((s, i) => {
      const P = `records.${sensors[i].ri}`;
      if (s.r.zones.length) out.push(`${s.r.zones.map((z, k) => `${spot('zone ' + s.n + (k ? ` (part ${k + 1})` : ''), [zoneSpot(z)], `${P}.zones.${k}`)}: ${num(`${P}.zones.${k}.2`, z[2], 3)} by ${num(`${P}.zones.${k}.3`, z[3], 3)}`).join(', ')} <span class="hint">half tiles</span>`);
      if (!s.r.enabled) out.push(`Off until a rule switches it on: ${sensorName(i)}`);
      if (s.r.mode === 6) out.push(`${zoneOf(s)} is the goal of ${esc(teamName(s.r.owner))}`);
    });
    for (const { r, ri } of ofType(m, 2)) out.push(`Health of ${pick(`records.${ri}.unit`, r.unit, ctx.units)}: ${num(`records.${ri}.health`, r.health, 5)}`);
    for (const { r, ri } of ofType(m, 11)) {
      const o = objectSpot(r.x, r.z), near = ctx.nearest && ctx.nearest(o.x, o.z);
      out.push(`${spot(near ? near.label : 'The object here', [o])} starts ` + [
        r.team >= 0 ? `in the colour of ${pick(`records.${ri}.team`, r.team, { 9: 'nobody (grey)', 0: teamName(0), 1: teamName(1), 2: teamName(2), 3: teamName(3) })}` : '',
        r.health >= 0 ? `with ${num(`records.${ri}.health`, r.health)} health` : ''].filter(Boolean).join(' and ')
        + (near && near.far ? ' <span class="ms-warn">⚠ no object at this place: put one back here</span>' : ''));
    }
    for (const { r, ri } of ofType(m, 7)) out.push(`Craters: ${list(r.craters.map((c, k) => spot('here', [objectSpot(c[0], c[1])], `records.${ri}.craters.${k}`)))}`);
    for (const { r, ri } of ofType(m, 9)) out.push(`${spot('The prop nearest here', [objectSpot(r.x, r.z)])} is turned by ${num(`records.${ri}.angle`, r.angle, 5)} <span class="hint">(4096 is a full turn)</span>`);
    for (const { r } of ofType(m, 12)) if (r.raw.length >= 8) {
      const [, , x0, z0, x1, z1] = r.raw;
      out.push('Smoke ' + spot('here', [cellSpot(x0, z0), cellSpot(x1, z1)]));
    }
    return out;
  }

  // the events in the order the page shows them; part: one that is told in another's sentence (counted)
  return {
    goals: m.records.map((r, ri) => ({ r, ri })).filter(x => isEnding(x.r.t)).map(ending),
    rules: rules.map(rule), effects: effects(), setup: setup(),
    who: Object.fromEntries(sensors.map(({ r, ri }) => [ri, esc(who(r))])),      // who counts for each sensor, by its record
  };
}

// a click on the map: the place a sentence's data-move names goes there
export function moveTo(m, path, wx, wz) {
  const [, , key] = path.split('.');
  const item = path.split('.').reduce((o, k) => o[k], m);
  const cell = key === 'crates' || key === 'zones' || key === 'props';
  const [x, z] = key === 'zones' && item.length === 4 ? toZone(wx, wz, item[2], item[3]) : cell ? toCell(wx, wz) : toObject(wx, wz);
  const at = key === 'unitsAt' || key === 'spawnProps' ? 2 : 0;
  item[at] = x; item[at + 1] = z;
}

// ---- every number of every record, for "Advanced" ----
export function rawFields(r, ri) {
  const out = [];
  const walk = (v, path, label) => {
    if (v === null) out.push({ label: label + ': any', path: null });
    else if (Array.isArray(v)) v.forEach((x, k) => walk(x, `${path}.${k}`, `${label}[${k + 1}]`));
    else out.push({ label, path, val: v });
  };
  for (const [k, v] of Object.entries(r)) if (k !== 't') walk(v, `records.${ri}.${k}`, k);
  return out;
}
