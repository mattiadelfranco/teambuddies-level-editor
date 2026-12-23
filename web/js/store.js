// Single source of truth for the editor. Every mutation goes through
// store.apply(fn) so both views stay in sync (and undo can hook in later).
import { api, b64i16, b64u8 } from './api.js';
import * as TEAMS from './teams.js';

function u8b64(a) {
  let s = '';
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}

export const tos16 = v => (v >= 32768 ? v - 65536 : v);
// a pad's record is the corner of the square its crates stand on, a quarter of the way into its first tile and a half
// (the game's 2 x 2 crates) or three quarters (3 x 3 crates, ed.padSize); the pad's middle is as much further on
export const CORNER = { 2: 256, 3: 384 };
export const snapPad = (r, size) => {
  const t = Math.round((tos16(r) - CORNER[size]) / 512);
  return Math.max(-32, Math.min(32 - size, t)) * 512 + CORNER[size] & 0xffff;
};

const copyPairs = c => (c ? c.map(p => p.slice()) : null);

const listeners = [];

export const store = {
  cat: null,            // catalogs (levels, names, recipes, toys, zcfg, mteams)
  entry: null,          // current level entry ("0512")
  lvl: null,            // parsed level data from /api/level
  hm: null,             // Int16Array 65x65
  ed: null,             // editable state (s0/s3/s6/extra/inst/zcfg/teams)
  edits: {},            // per-entry editable states (kept across level switches)
  sel: null,            // {k, i}
  group: [],            // with two or more selected: all of them ({k, i}), sel one of them
  dirty: false,
  tool: 'select',
  view: {
    mode: '3d', mirrorX: false, mirrorY: true, rot: 0, zoom: 1, cx: 256, cz: 256,      // zoom, cx, cz: from above
    layers: { ground: true, hm: false, pth: false, obj: true },
    sections: new Set([0, 1, 2, 3, 6, 10, 12, 14, 15, 16]),   // PLD lists shown on the map (ui.js)
    coords: false,      // the pointer's coordinates shown
    spot: null,         // while the pointer is on a row of that panel: the only list shown
  },
  log: '', undoable: false,      // what the page last said, and whether it offers Undo beside it

  onChange(fn) { listeners.push(fn); },
  rev: 0,               // goes up at every change: what was worked out from the data is worked out again
  emit(what) { if (what !== 'log') this.rev++; for (const fn of listeners) fn(what); },

  // ---- undo/redo: one snapshot per user gesture ----
  _undo: [], _redo: [], _gesture: false,

  _snap() {
    const ed = this.ed;
    return {
      s0: ed.s0.map(r => r.slice()), s3: ed.s3.map(r => r.slice()),
      s10: ed.s10.map(r => r.slice()),
      pts: JSON.parse(JSON.stringify(ed.pts)),
      zcfg: ed.zcfg.map(c => (c ? c.slice() : null)),
      zcfgTouched: ed.zcfgTouched, teams: { ...ed.teams },
      s6: JSON.parse(JSON.stringify(ed.s6)),
      extra: ed.extra ? ed.extra.map(r => r.slice()) : null,
      inst: ed.inst.map(r => r.slice()),
      hm: ed.hm.slice(), hmTouched: ed.hmTouched,
      tiles: ed.tiles.slice(), tilesTouched: ed.tilesTouched,
      pth: ed.pth ? ed.pth.slice() : null, pthTouched: ed.pthTouched,
      addModels: ed.addModels.map(m => ({ ...m })),
      scripts: JSON.stringify(ed.scripts),
      crates: copyPairs(ed.crates), cratesTouched: ed.cratesTouched,
      padSize: ed.padSize, bigCrates: copyPairs(ed.bigCrates),
      sel: this.sel ? { ...this.sel } : null, group: (this.group || []).map(g => ({ ...g })), dirty: this.dirty,
      entry: this.entry,
    };
  },
  _restore(s) {
    const ed = this.ed;
    ed.s0 = s.s0.map(r => r.slice()); ed.s3 = s.s3.map(r => r.slice());
    ed.s10 = s.s10.map(r => r.slice());
    ed.pts = JSON.parse(JSON.stringify(s.pts));
    ed.zcfg = s.zcfg.map(c => (c ? c.slice() : null));
    ed.zcfgTouched = s.zcfgTouched; ed.teams = { ...s.teams };
    ed.s6 = JSON.parse(JSON.stringify(s.s6));
    ed.extra = s.extra ? s.extra.map(r => r.slice()) : null;
    ed.inst = s.inst.map(r => r.slice());
    const hmChanged = ed.hm.some((v, i) => v !== s.hm[i]);
    ed.hm.set(s.hm); ed.hmTouched = s.hmTouched;         // keep shared refs
    let tilesChanged = false;
    for (let i = 0; i < ed.tiles.length; i++)
      if (ed.tiles[i] !== s.tiles[i]) { tilesChanged = true; break; }
    ed.tiles.set(s.tiles); ed.tilesTouched = s.tilesTouched;
    let pthChanged = false;
    if (ed.pth && s.pth) {
      pthChanged = ed.pth.some((v, i) => v !== s.pth[i]);
      ed.pth.set(s.pth); ed.pthTouched = s.pthTouched;
    }
    ed.addModels = s.addModels.map(m => ({ ...m }));
    ed.scripts = JSON.parse(s.scripts);
    this.lvl.models = this.lvl.models.slice(0, ed.baseModelCount)
      .concat(ed.addModels.map(m => m.name));
    ed.crates = copyPairs(s.crates); ed.cratesTouched = s.cratesTouched;
    ed.padSize = s.padSize; ed.bigCrates = copyPairs(s.bigCrates);
    const l = this.lvl, same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);   // back over a save: to be saved again
    if (ed.padSize !== l.padSize || !same(ed.crates, l.crates) || !same(ed.bigCrates, l.bigCrates)) ed.cratesTouched = true;
    this.sel = s.sel ? { ...s.sel } : null;
    this.group = (s.group || []).map(g => ({ ...g }));
    this.dirty = s.dirty;
    return { hmChanged, tilesChanged, pthChanged };
  },
  pushUndo() {
    if (!this.ed) return;
    this._undo.push(this._snap());
    if (this._undo.length > 50) this._undo.shift();
    this._redo.length = 0;
  },
  beginGesture() {
    if (this._gesture) return;
    this.pushUndo();
    this._gesture = true;
  },
  endGesture() { this._gesture = false; },
  undo() {
    const s = [...this._undo].reverse().find(x => x.entry === this.entry);
    if (!s) { this.say('Nothing to undo.'); return; }
    this._undo.splice(this._undo.lastIndexOf(s), 1);
    this._redo.push(this._snap());
    const ch = this._restore(s);
    this.emit('undo');
    if (ch.hmChanged) this.emit('hm-restored');
    if (ch.tilesChanged) this.emit('tiles-restored');
    if (ch.pthChanged) this.emit('pth');
    this.say('Undone.');
  },
  redo() {
    const s = [...this._redo].reverse().find(x => x.entry === this.entry);
    if (!s) { this.say('Nothing to redo.'); return; }
    this._redo.splice(this._redo.lastIndexOf(s), 1);
    this._undo.push(this._snap());
    const ch = this._restore(s);
    this.emit('undo');
    if (ch.hmChanged) this.emit('hm-restored');
    if (ch.tilesChanged) this.emit('tiles-restored');
    if (ch.pthChanged) this.emit('pth');
    this.say('Done again.');
  },

  // every mutation goes through here
  apply(fn, what = 'edit') {
    const dirties = what === 'edit' || what === 'hm' || what === 'tiles' || what === 'pth';
    if (dirties && !this._gesture) this.pushUndo();
    fn(this);
    if (dirties) this.dirty = true;
    this.emit(what);
  },

  say(msg, how) { this.log = msg; this.undoable = how === 'undo'; this.emit('log'); },

  mission() { return parseInt(this.entry, 10) - 512; },

  async init() {
    this.cat = await api.catalogs();
  },

  async load(entry) {
    const known = this.edits[entry];
    const [lvl, teams] = await Promise.all([api.level(entry), known ? null : api.teams(entry)]);
    this.lvl = lvl;
    this.entry = entry;
    if (!known) {
      const l = this.lvl, mis = this.mission();
      const zc = this.cat.zcfg[mis] || [];
      this.edits[entry] = {
        s0: l.s0.map(r => r.slice()),
        s3: l.s3.map(p => p.slice()),
        s10: (l.s10 || []).map(r => r.slice()),  // teleport zones (raw, half-tiles)
        pts: this._points(),
        zcfg: l.s3.map((_, i) => (zc[i] ? zc[i].slice() : null)),
        zcfgTouched: false,
        s6: JSON.parse(JSON.stringify(l.s6)),
        extra: l.extra ? l.extra.map(r => r.slice()) : null,
        inst: l.inst.map(r => r.slice()),
        hm: b64i16(this.lvl.hm),          // editable heightmap (65x65 s16)
        hmTouched: false,
        tiles: b64u8(this.lvl.tiles),     // editable tile array (4096 x 28B)
        tilesTouched: false,
        pth: this.lvl.pth ? b64u8(this.lvl.pth) : null,  // AI walk grid 128x128
        pthTouched: false,
        addModels: [],                    // models imported from other levels
        baseModelCount: this.lvl.models.length,
        scripts: {},                      // changed mission scripts by battle type: {model, relations}
        crates: copyPairs(l.crates),      // the map's own crate recipes (null: the toys of the base map's world)
        cratesTouched: false,
        padSize: l.padSize || 2,          // how many crates wide every team's pad is, 2 or 3 (then crates has 12 pairs)
        bigCrates: copyPairs(l.bigCrates),   // with 2: the recipes of the piles only the larger pads have, kept aside
        smallPads: {},                    // where a pad of 3 x 3 (its first tile) stood when it was of 2 x 2: its record
      };
    }
    this.ed = this.edits[entry];
    if (!known) TEAMS.start(this.ed, teams);
    this.msn = null;
    this.loadMission();
    // unsaved imports survive a level round-trip: re-extend the model list
    for (const m of this.ed.addModels)
      if (!this.lvl.models.some(n => (n || '').toUpperCase() === m.name.toUpperCase()))
        this.lvl.models.push(m.name);
    this.hm = this.ed.hm;                 // views read the editable copy
    this.sel = null;
    this.group = [];
    this.emit('level');
  },

  // the mission script of a battle type of this level (default its first battle), as it is on disk
  loadMission(mode) {
    const entry = this.entry;
    return api.mission(entry, mode).then(m => {
      if (this.entry !== entry) return undefined;
      const b = mode === undefined && this.ed.teams.battles.length && !(m.mode >= 1 && m.mode <= 4) ? m.battles.find(q => q.mode >= 1 && q.mode <= 4) : null;
      if (b) return this.loadMission(b.mode);      // a map that is a story mission too: the battle first
      this.msn = m;
      this.emit('mission');
    }).catch(e => this.say('⚠ The rules could not be read: ' + e.message));
  },
  // the script shown, with the changes not saved yet
  script() { return (this.ed.scripts[this.msn.mode] || {}).model || this.msn.model; },
  relations() { return (this.ed.scripts[this.msn.mode] || {}).relations || this.msn.relations; },
  // a change to it: fn gets a copy that becomes the level's (key: 'model' or 'relations')
  editScript(key, fn) {
    this.apply(s => {
      const now = JSON.parse(JSON.stringify(key === 'model' ? s.script() : s.relations()));
      fn(now);
      s.ed.scripts[s.msn.mode] = { ...s.ed.scripts[s.msn.mode], [key]: now };
    });
    this.emit('mission');
  },

  // the level's lists of points (tools/tb_pld.py): raw world units as in the file. timers: what drops at each power-up
  // point (LEVELS.BIN; null: nothing), in the points' order
  _points() {
    const l = this.lvl, own = (this.cat.powerups || {})[this.mission()] || [];
    return JSON.parse(JSON.stringify({
      s1: l.s1, s2: l.s2, s12: l.s12, s14: l.s14, s15: l.s15, s16: l.s16,
      timers: l.s12.map((_, i) => own[i] || null), timersTouched: false,
    }));
  },

  async save() {
    const ed = this.ed;
    const edits = {
      s0: ed.s0.map(p => p.slice(0, 4).map(v => tos16(v) / 256)),
      teams: TEAMS.edits(ed),
      s6: {
        extra: ed.s6.extra,
        records: ed.s6.records.map(r => [r[0], r[1], r[2], tos16(r[3]) / 256, tos16(r[4]) / 256]),
      },
      instFull: ed.inst,
    };
    if (ed.s3.length) edits.s3 = ed.s3;
    if (ed.s10.length || (this.lvl.s10 || []).length) edits.s10 = ed.s10;
    // power-up point k runs on timer k: the points with nothing to drop go last
    const pt = ed.pts, order = pt.s12.map((_, i) => i).sort((a, b) => !pt.timers[a] - !pt.timers[b] || a - b);
    if (pt.timersTouched && order.some((v, i) => v !== i)) {
      pt.s12 = order.map(i => pt.s12[i]);
      pt.timers = order.map(i => pt.timers[i]);
      if (this.sel && this.sel.k === 'pu') this.sel = { k: 'pu', i: order.indexOf(this.sel.i) };
      this.group = [];
    }
    for (const k of ['s1', 's2', 's12', 's14', 's15', 's16']) edits[k] = pt[k];
    if (pt.timersTouched) edits.powerups = pt.timers.filter(t => t);
    if (ed.zcfgTouched) edits.zoneCfg = ed.zcfg;
    if (ed.cratesTouched) Object.assign(edits, { crates: ed.crates, padSize: ed.padSize, bigCrates: ed.padSize === 2 ? ed.bigCrates : null });
    if (ed.extra) edits.extra = ed.extra;
    if (ed.hmTouched) edits.hm = u8b64(new Uint8Array(ed.hm.buffer.slice(0)));
    if (ed.tilesTouched) edits.tiles = u8b64(ed.tiles);
    if (ed.pthTouched && ed.pth) edits.pth = u8b64(ed.pth);
    if (ed.addModels.length) edits.addModels = ed.addModels;
    if (Object.keys(ed.scripts).length) edits.scripts = ed.scripts;
    const r = await api.save(this.entry, edits);
    if (r.ok) {
      this.dirty = false;
      if (r.powerups) {
        pt.timersTouched = false;
        this.cat.powerups[this.mission()] = edits.powerups.map(t => ({ ...t, items: t.items.slice() }));
      }
      ed.cratesTouched = false;
      ed.hmTouched = false;
      ed.tilesTouched = false;
      ed.pthTouched = false;
      TEAMS.saved(ed);
      if (r.mission) {
        ed.scripts = {};
        await this.loadMission(this.msn && this.msn.mode);
      }
      // reload from disk so the baseline matches what was written
      this.lvl = await api.level(this.entry);
      ed.hm.set(b64i16(this.lvl.hm));     // keep the shared references alive
      ed.tiles.set(b64u8(this.lvl.tiles));
      if (ed.pth && this.lvl.pth) ed.pth.set(b64u8(this.lvl.pth));
      ed.addModels = [];                  // imports are now part of the level
      ed.baseModelCount = this.lvl.models.length;
      this.emit('saved');
    }
    return r;
  },
};
