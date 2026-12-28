// The Weapon workshop's model builder: a weapon's model, or its shot's, as pieces that are added, dragged, turned, sized,
// deformed, coloured and painted with a picture. The shapes are shapes.js's; the page draws them at once, and the server makes the
// game's drawing of them (/api/workshop_build), kept in the weapon's look with the pieces it came from:
//   looks[key]: {pieces: {mesh: [piece]}, pics: {id: {w, h, png}}, data: {id: a drawing that was brought in}, models: {mesh: drawing}, textured: {mesh: drawing}}
// key: the model's folder, or "s" and the folder for the shot that comes with it.
import { api } from './api.js';
import { KINDS, angles, build, fresh, pulled, reduced, rotation } from './shapes.js';
import { image, imageAt, sheet, weight } from './sheet.js';
import { asNumbers, inPage, onSheet, partsOf, pieceOf } from './weaponview.js';

const MOST_FACES = 3000, MOST_PIECES = 40, SIDE = 256, SPARE_FACES = 700, ROOM = 130000, MOST_ROOM = 190000, STEPS = [72, 60, 52, 44, 36, 30, 24, 19, 15, 11, 8, 5, 0];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (label, cls, onclick) => Object.assign(el('button', cls, label), { type: 'button', onclick });
const svg = d => { const b = el('span'); b.innerHTML = `<svg class="ic" width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; return b.firstChild; };
const ICONS = {
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.500l8 4.500 8-4.500M12 12v9', ball: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12c3 3 15 3 18 0', cylinder: 'M5 6c0-4 14-4 14 0v12c0 4-14 4-14 0zM5 6c0 4 14 4 14 0',
  tube: 'M5 6c0-4 14-4 14 0v12c0 4-14 4-14 0zM5 6c0 4 14 4 14 0M9 6c0-1.500 6-1.500 6 0s-6 1.500-6 0', cone: 'M12 3l7 15c0 4-14 4-14 0zM5 18c1-3 13-3 14 0', pyramid: 'M12 3l9 14-9 4-9-4zM12 3v18', wedge: 'M3 18V8l18 10zM3 8l5-3 13 13', ring: 'M12 5c5 0 9 3 9 7s-4 7-9 7-9-3-9-7 4-7 9-7zM12 9.500c2.500 0 4 1 4 2.500s-1.500 2.500-4 2.500-4-1-4-2.500 1.500-2.500 4-2.500',
};
const copy = o => JSON.parse(JSON.stringify(o));
const id = () => Math.random().toString(36).slice(2, 8);

export const sourceOf = key => (key[0] === 's' ? { shot: +key.slice(1) } : { folder: +key });
export const partName = p => (p.name === 'bone_back' ? 'On the back' : p.name === 'bone_palm_l' ? 'In the left hand' : 'In the hand');

// ---- what the pieces are made of: read once, then at hand ----
const drawings = new Map();
const nameOf = piece => (piece.data ? 'd' + piece.data : `g${piece.of ? piece.of.key + '/' + piece.of.hash : ''}`);
async function ready(look, key, parts) {      // -> {models, pictures}, as build() asks for them
  const per = new Map(), pics = new Map(), images = new Map(), jobs = [];
  for (const [hash, pieces] of Object.entries(look.pieces || {})) for (const p of pieces) {
    if (p.pic && look.pics[p.pic.id]) jobs.push(image(look.pics[p.pic.id].png).then(q => { images.set(p.pic.id, q); pics.set(p.pic.id, inFew(q)); }));
    if (p.kind !== 'model') continue;
    const data = p.data && look.data[p.data], from = p.of ? p.of.key : key, mesh = p.of ? p.of.hash : hash, name = data ? data + key + hash : `${from}/${mesh}`;
    if (!drawings.has(name)) drawings.set(name, (p.of ? partsOf(sourceOf(from)) : Promise.resolve(parts)).then(all => pieceOf(mesh, data, all.find(a => a.hash === mesh).frame)));
    jobs.push(drawings.get(name).then(d => per.set(hash + nameOf(p), d)));
  }
  await Promise.all(jobs);
  return { model: hash => p => per.get(hash + nameOf(p)), picture: i => pics.get(i) || null, image: i => images.get(i) || imageAt(i) };
}
const few = new Map();
const inFew = q => { if (!few.has(q.id)) few.set(q.id, reduced(q.px, q.w, q.h)); return few.get(q.id); };
export function pictureFile(file, side = SIDE, square = false) {      // a picture of the player's, made small, or put whole in the middle of a square: {w, h, png}
  return new Promise((done, fail) => {
    const im = new Image(), url = URL.createObjectURL(file);
    im.onload = () => {
      const k = Math.min(square ? 8 : 1, side / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k)), c = Object.assign(document.createElement('canvas'), square ? { width: side, height: side } : { width: w, height: h }), g = c.getContext('2d');
      g.imageSmoothingQuality = 'high'; g.drawImage(im, square ? (side - w) / 2 : 0, square ? (side - h) / 2 : 0, w, h);
      URL.revokeObjectURL(url);
      done({ w, h, png: c.toDataURL('image/png').split(',')[1] });
    };
    im.onerror = () => { URL.revokeObjectURL(url); fail(new Error('That file is not a picture this browser can read. Use a PNG or a JPG.')); };
    im.src = url;
  });
}
// the faces of a part's pieces with the pictures themselves, or null: there are none, or a part has its team's colour, which such a model can't
const asOne = (look, hash, frame, has) => { const faces = build(look.pieces[hash], has.model(hash), has.picture, 'whole'); return faces.some(f => f.uv) && !faces.some(f => f.team) ? inPage(faces, frame) : null; };
function made(look, hash, frame, has) {      // {faces, on: their sheet}; without it, a picture is cut as fine as the game takes
  const pieces = look.pieces[hash], all = asOne(look, hash, frame, has), on = all && sheet(all, has.image);
  if (on) return { faces: on.faces, on };
  let faces = [];
  for (const fine of pieces.some(p => p.pic) ? STEPS : [1]) { faces = build(pieces, has.model(hash), has.picture, fine); if (faces.length <= MOST_FACES) break; }
  return { faces: inPage(faces, frame), on: null };
}
// a look's pieces as the view draws them: {mesh: {faces, on}}
export async function faces(look, key) {
  if (!look || !look.pieces) return null;
  const parts = await partsOf(sourceOf(key)), has = await ready(look, key, parts), all = {};
  for (const p of parts) if (look.pieces[p.hash]) all[p.hash] = made(look, p.hash, p.frame, has);
  return all;
}

// ---- the game's drawing of the pieces ----
// with pictures it is two: the pictures themselves on one sheet, and, for a computer that can't show those, patches of their colours
async function sheeted(mesh, faces, has) {
  let best = null;
  for (const scale of [1, 0.75, 0.55, 0.4, 0.3, 0.2]) {      // smaller pictures until it fits, with room for the other weapons of the battle
    const on = sheet(faces, has.image, scale), png = on.cv.toDataURL('image/png').split(',')[1], n = weight(on, png);
    if (n <= MOST_ROOM && !best || n <= ROOM) best = { on, png };
    if (n <= ROOM) break;
  }
  if (!best) throw new Error('The model has more faces than the game takes. Take away a piece, or a picture.');
  return (await api.workshopDo('build', { mesh, faces: onSheet(best.on.faces), png: best.png, low: best.on.low, line: best.on.line })).model;
}
const baked = new Map();

const whole = size => ({ ...fresh('model', size, null), at: [0, 0, 0] });
export async function bake(w) {      // every look of a weapon whose drawing is not of its pieces as they are; -> whether something changed
  let any = false;
  for (const [key, look] of Object.entries(w.looks)) {
    if (!look.pieces) continue;
    const parts = await partsOf(sourceOf(key));
    for (const [hash, pieces] of Object.entries(look.pieces)) {
      const part = parts.find(p => p.hash === hash);
      if (!part) continue;
      const sign = key + hash + JSON.stringify([pieces, pieces.map(p => [p.pic && look.pics[p.pic.id].png, p.data && look.data[p.data]])]);
      if (!baked.has(sign)) {
        const has = await ready(look, key, parts);
        baked.set(sign, (async () => {
          const all = asOne(look, hash, part.frame, has), textured = all && await sheeted(hash, all, has);
          const cut = i => inPage(build(pieces, has.model(hash), has.picture, STEPS[i]), part.frame), any = pieces.some(p => p.pic);
          for (let i = any ? 0 : STEPS.length - 1, most = textured ? SPARE_FACES : MOST_FACES; ; i++) {      // pictures coarser until it fits
            let faces = cut(i);
            while (faces.length > most && i + 1 < STEPS.length) faces = cut(++i);
            try { return { model: (await api.workshopDo('build', { mesh: hash, faces: asNumbers(faces) })).model, textured }; } catch (e) {
              const n = /(\d+) bytes: more/.exec(e.message);
              if (!/bytes/.test(e.message)) throw e;
              if (i + 1 >= STEPS.length) throw new Error('The model has more faces than the game takes. Take away a piece, or a picture.');
              if (n) most = faces.length * 190000 / n[1];
            }
          }
        })());
        baked.get(sign).catch(() => baked.delete(sign));
      }
      const now = await baked.get(sign);
      for (const [k, data] of [['models', now.model], ['textured', now.textured]]) {
        if ((look[k] || {})[hash] === (data || undefined)) continue;
        any = true;
        if (data) look[k] = { ...look[k], [hash]: data }; else delete look[k][hash];
        if (!Object.keys(look[k]).length) delete look[k];
      }
    }
    const used = new Set(Object.values(look.pieces).flat().flatMap(p => [p.pic && p.pic.id, p.data]));
    for (const k of ['pics', 'data']) for (const i of Object.keys(look[k] || {})) if (!used.has(i)) { delete look[k][i]; any = true; }
  }
  return any;
}
// a look with its part's pieces, the game's own drawing the first of them; colors: those chosen for it before
export function begin(look, hash, part, parts = [part]) {
  look.pieces = look.pieces || {};
  const colors = look.colors && Object.keys(look.colors).length ? look.colors : null;
  for (const p of colors ? parts : [part]) if (!look.pieces[p.hash]) look.pieces[p.hash] = [{ ...whole(p.frame.size), ...(colors ? { colors: { ...colors } } : {}) }];
  delete look.colors;
  look.pics = look.pics || {}; look.data = look.data || {};
  return look.pieces[hash];
}
export async function brought(look, key, hash, data, name) {      // a 3D file's drawing, in the place of the pieces there were
  const part = (await partsOf(sourceOf(key))).find(p => p.hash === hash), i = id(), d = await pieceOf(hash, data, part.frame);
  look.pieces = { ...look.pieces, [hash]: [{ ...whole(d.size), at: d.at, data: i, name }] }; look.data = { ...look.data, [i]: data }; look.pics = look.pics || {};
}

// ---- the panel ----
const TOOLS = [['move', 'Move', 'Drag a piece to move it'], ['turn', 'Turn', 'Drag a piece to turn it'], ['size', 'Size', 'Drag a piece outwards or inwards'], ['bend', 'Deform', 'Drag a yellow dot to pull a corner']];
// host: {w: () => the weapon, change(fn, what), key, view, stage, say, done, pickWeapon: async () => {key, name} or null, fileModel: async (hash) => {data, name} or null}
export class Builder {
  constructor(host, hash = null, first = null) {
    Object.assign(this, { host, hash, tool: 'move', at: 0, buddy: host.key[0] !== 's', first });
    this.panel = el('div', 'ws-build');
    this.bar = el('div'); this.bar.id = 'ws-tools'; this.bar.setAttribute('role', 'toolbar'); this.bar.setAttribute('aria-label', 'What dragging does');
    this.dots = el('div'); this.dots.id = 'ws-dots';
    host.stage.append(this.dots, this.bar);
    host.view.tool = this; host.view.drawn = () => this.place();
    host.stage.classList.add('building');
    this.keys = e => this.key(e);
    window.addEventListener('keydown', this.keys);
    this.opening = this.open();
  }
  close() { this.shut = true; window.removeEventListener('keydown', this.keys); this.dots.remove(); this.bar.remove(); Object.assign(this.host.view, { tool: null, drawn: null, close: null, zoom: 1 }); this.host.stage.classList.remove('building'); }
  async open() {
    this.parts = await partsOf(sourceOf(this.host.key));
    if (this.shut || !this.parts.length) return;
    this.hash = this.hash || (this.parts.find(p => p.name !== 'bone_back') || this.parts[0]).hash;
    this.host.view.zoom = 1;
    this.toolbar(); this.near();
    if (this.first) await this.first(this);
    await this.show(true);
  }
  get part() { return this.parts.find(p => p.hash === this.hash); }
  get look() { return this.host.w().looks[this.host.key] || {}; }
  get pieces() { return (this.look.pieces || {})[this.hash] || [whole(this.part.frame.size)]; }
  get piece() { return this.pieces[this.at] || null; }
  near() { const f = this.part.frame; this.host.view.close = { place: this.part.place, frame: f, wide: Math.max(0.28, Math.hypot(...f.size) / 100) }; }
  // fn(pieces, look) changes them; what: a drag is one step of Undo
  edit(fn, what = '') {
    this.host.change(w => { const l = w.looks[this.host.key] = w.looks[this.host.key] || {}; fn(begin(l, this.hash, this.part, this.parts), l); }, what);
    this.show(!what);
  }
  set(fn, what) { this.edit(all => { if (all[this.at]) fn(all[this.at]); }, what); }
  async show(panel) {      // draws the pieces; panel: writes the panel anew too
    const n = this.n = (this.n || 0) + 1, w = this.host.w(), key = this.host.key;
    try {
      const l = copy({ pieces: this.look.pieces, pics: this.look.pics, data: this.look.data, colors: this.look.colors });
      begin(l, this.hash, this.part, this.parts);
      const built = await faces(l, key);
      if (n !== this.n || this.shut) return;
      this.patches = built[this.hash] && !built[this.hash].on;
      if (panel) this.write();
      await this.host.view.show({ ...sourceOf(key), row: w.base, colors: {}, models: this.look.models, textured: this.look.textured, built, picked: this.at, alone: !this.buddy });
    } catch (e) { this.host.say('⚠ ' + e.message); }
  }
  // ---- on the picture ----
  toolbar() {
    const all = TOOLS.map(([k, name, title]) => { const b = button(name, this.tool === k ? 'on' : '', () => { this.tool = k; this.toolbar(); this.place(); }); b.title = title; b.setAttribute('aria-pressed', String(this.tool === k)); return b; });
    const seg = el('div', 'seg'); seg.append(...all);
    this.bar.replaceChildren(seg, el('small', '', TOOLS.find(t => t[0] === this.tool)[2] + '. Drag beside it to look around.'));
    if (this.host.key[0] !== 's') { const t = el('label', 'tick'), c = Object.assign(el('input'), { type: 'checkbox', checked: this.buddy }); c.onchange = () => { this.buddy = c.checked; this.show(); }; t.append(c, el('span', '', 'Buddy')); this.bar.append(t); }
  }
  place() {      // the dots of a piece's corners, where the picture has them
    const p = this.tool === 'bend' && this.piece;
    if (!p || !this.part) { this.dots.replaceChildren(); return; }
    if (this.dots.children.length !== 8) this.dots.replaceChildren(...Array.from({ length: 8 }, (_, i) => {
      const d = el('i'); let from = null;
      d.onpointerdown = e => { e.preventDefault(); d.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY]; this.drag = 'corner' + id(); };
      d.onpointermove = e => { if (from) { const v = this.host.view.pulled(e.clientX - from[0], e.clientY - from[1]); from = [e.clientX, e.clientY]; this.pull(i, v); } };
      d.onpointerup = d.onpointercancel = () => { from = null; this.up(); };
      return d;
    }));
    [...this.dots.children].forEach((d, i) => { const [x, y] = this.host.view.seen(this.part.frame.to(pulled(p, i)), this.part.place); d.style.transform = `translate(${x}px,${y}px)`; });
  }
  pull(i, v) {
    this.set(p => {
      const R = rotation(p.turn), b = [0, 1, 2].map(k => R[0][k] * v[0] + R[1][k] * v[1] + R[2][k] * v[2]);
      p.corners = p.corners || Array.from({ length: 8 }, () => [0, 0, 0]);
      p.corners[i] = p.corners[i].map((x, k) => round(Math.max(-1.5, Math.min(1.5, x + b[k] * (k === 2 && p.flip ? -1 : 1) / p.size[k])), 3));
    }, this.drag);
  }
  down(e) {
    const r = this.host.view.cv.getBoundingClientRect(), n = this.host.view.at(e.clientX - r.left, e.clientY - r.top);
    if (n < 0) return false;
    if (n !== this.at) { this.at = n; this.show(true); }
    this.from = [e.clientX, e.clientY]; this.drag = this.tool + id();
    return true;
  }
  move(e) {
    if (!this.from) return false;
    const d = [e.clientX - this.from[0], e.clientY - this.from[1]], view = this.host.view;
    if (!d[0] && !d[1]) return true;
    this.from = [e.clientX, e.clientY];
    if (this.tool === 'move') { const v = view.pulled(...d); this.set(p => { p.at = p.at.map((x, i) => round(Math.max(-150, Math.min(150, x + v[i])), 2)); }, this.drag); }
    else if (this.tool === 'size') { const k = Math.exp((d[0] - d[1]) * 0.006); this.set(p => { p.size = p.size.map(x => round(Math.max(0.5, Math.min(200, x * k)), 2)); }, this.drag); }
    else if (this.tool === 'turn') {
      const a = view.axes(), spin = (R, from, to, by) => { const s = Math.sin(by), c = Math.cos(by) - 1; const M = [0, 1, 2].map(i => [0, 1, 2].map(j => (i === j ? 1 : 0) + s * (to[i] * from[j] - from[i] * to[j]) + c * (from[i] * from[j] + to[i] * to[j]))); return M.map(r => [0, 1, 2].map(j => r[0] * R[0][j] + r[1] * R[1][j] + r[2] * R[2][j])); };
      this.set(p => { p.turn = angles(spin(spin(rotation(p.turn), a.toward, a.right, d[0] * 0.012), a.toward, a.up, -d[1] * 0.012)); }, this.drag);
    }
    return true;
  }
  up() { if (!this.from && !this.drag) return; this.from = this.drag = null; this.write(); }
  key(e) {
    if (document.querySelector('dialog[open]') || document.activeElement.matches('input:not([type=range],[type=checkbox]), textarea, select')) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && this.piece) { e.preventDefault(); this.remove(); }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd' && this.piece) { e.preventDefault(); this.twice(false); }
  }
  // ---- pieces ----
  add(piece) {
    if (this.pieces.length >= MOST_PIECES) { this.host.say(`⚠ A model has at most ${MOST_PIECES} pieces.`); return; }
    this.at = this.pieces.length;
    this.edit(all => { all.push(piece); });
  }
  shape(kind) {
    const s = this.part.frame.size, k = Math.max(3, Math.min(60, Math.cbrt(s[0] * s[1] * s[2]) * 0.4)), long = ['cylinder', 'tube', 'cone'].includes(kind) ? 1.7 : kind === 'ring' ? 0.35 : 1;
    const colors = ['E5533D', '4C8DDB', 'F2C230', '5BB35B', '9A62C9', 'E98A2E'];
    this.add({ ...fresh(kind, [round(k * long, 1), round(k, 1), round(k, 1)], colors[this.pieces.length % colors.length]), at: [0, round(s[1] / 2 + k / 2, 1), 0] });
  }
  remove() { const i = this.at; this.at = Math.max(0, i - 1); this.edit(all => { all.splice(i, 1); }); }
  twice(mirror) {
    const p = copy(this.piece);
    if (mirror) { p.at[2] = -p.at[2]; p.turn = [-p.turn[0], -p.turn[1], p.turn[2]]; p.flip = !p.flip; if (!p.flip) delete p.flip; } else p.at[1] = round(p.at[1] + p.size[1] * 0.6, 2);
    this.add(p);
  }
  async other() {
    const t = await this.host.pickWeapon();
    if (!t) return;
    const parts = await partsOf(sourceOf(t.key)), part = parts.find(p => p.name !== 'bone_back') || parts[0];
    if (!part) { this.host.say('⚠ That weapon has no HD drawing to take.'); return; }
    this.add({ ...whole((await pieceOf(part.hash, null, part.frame)).size), of: { key: t.key, hash: part.hash }, name: t.name });
  }
  async file() {
    const t = await this.host.fileModel(this.hash);
    if (!t) return;
    const d = await pieceOf(this.hash, t.data, this.part.frame), i = id();
    this.at = this.pieces.length;
    this.edit((all, l) => { l.data[i] = t.data; all.push({ ...whole(d.size), at: d.at, data: i, name: t.name }); });
  }
  picture() {
    const pick = Object.assign(el('input'), { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' });
    pick.onchange = async () => {
      try { const q = await pictureFile(pick.files[0]), i = id(), had = this.piece.pic; this.edit((all, l) => { l.pics[i] = q; all[this.at].pic = { all: false, size: 1, x: 0, y: 0, ...had, id: i }; }); } catch (e) { this.host.say('⚠ ' + e.message); }
    };
    pick.click();
  }
  title(p, i) { return p.name || (p.kind === 'model' ? 'The game’s model' : `${KINDS[p.kind].name}${this.pieces.slice(0, i).filter(q => q.kind === p.kind && !q.name).length ? ' ' + (this.pieces.slice(0, i).filter(q => q.kind === p.kind && !q.name).length + 1) : ''}`); }
  // ---- the panel at the right ----
  write() {
    if (this.shut || !this.part) return;
    const was = this.panel.scrollTop, p = this.piece, head = el('div', 'ws-row ws-buildhead'), all = [];
    head.append(el('h3', '', this.host.title), button('Done', 'pill main', () => this.host.done()));
    all.push(head);
    if (this.parts.length > 1) { const seg = el('div', 'seg'); for (const q of this.parts) { const b = button(partName(q), q.hash === this.hash ? 'on' : '', () => { this.hash = q.hash; this.at = 0; this.near(); this.show(true); }); b.setAttribute('aria-pressed', String(q.hash === this.hash)); seg.append(b); } all.push(seg); }
    const add = box('Add a piece'), grid = el('div', 'ws-kinds');
    for (const [k, { name }] of Object.entries(KINDS)) { const b = button('', '', () => this.shape(k)); b.append(svg(ICONS[k]), el('small', '', name)); grid.append(b); }
    const more = el('div', 'ws-row');
    more.append(button('Part of another weapon…', 'pill', () => this.other()), button('3D file…', 'pill', () => this.file()));
    add.append(grid, more);
    all.push(add);
    const list = el('div', 'ws-pieces'), pieces = box(`Pieces (${this.pieces.length})`);
    this.pieces.forEach((q, i) => { const b = button('', i === this.at ? 'on' : '', () => { this.at = i; this.show(true); }), dot = el('i'); dot.style.background = q.color ? '#' + q.color : 'conic-gradient(#e5533d,#f2c230,#5bb35b,#4c8ddb,#e5533d)'; b.append(dot, el('span', '', this.title(q, i))); b.setAttribute('aria-pressed', String(i === this.at)); list.append(b); });
    pieces.append(this.pieces.length ? list : el('p', 'hint', 'Nothing left: add a piece, or press Undo.'));
    all.push(pieces);
    if (p) all.push(...this.about(p));
    this.panel.replaceChildren(...all);
    this.panel.scrollTop = was;
  }
  about(p) {
    const act = el('div', 'ws-row'), out = [], name = this.title(p, this.at);
    act.append(button('Copy', 'pill', () => this.twice(false)), Object.assign(button('Mirror copy', 'pill', () => this.twice(true)), { title: 'A second one on the other side' }), button('Delete', 'pill danger', () => this.remove()));
    const look = box(name, '', act);
    if (p.kind === 'model') look.append(this.host.colors(this, p));
    else {
      const row = el('label', 'ws-color'), c = Object.assign(el('input'), { type: 'color', value: '#' + p.color.toLowerCase() });
      c.oninput = () => this.set(q => { q.color = c.value.slice(1).toUpperCase(); }, 'color' + this.at);
      c.onchange = () => this.write();
      row.append(c, el('span', 'grow', 'Colour'));
      look.append(row);
    }
    out.push(look);
    const pic = box('Picture on it');
    if (!p.pic) pic.append(el('p', 'hint', 'A photo, a logo or a pattern of yours: PNG or JPG.'), button('Choose a picture…', 'pill', () => this.picture()));
    else {
      const q = this.look.pics[p.pic.id], im = Object.assign(new Image(), { src: 'data:image/png;base64,' + q.png, alt: 'Your picture', className: 'ws-mypic' }), seg = el('div', 'seg');
      for (const [v, t, h] of [[false, 'On its sides', 'Once, on both sides'], [true, 'All over', 'Repeated, on every face']]) { const b = button(t, p.pic.all === v ? 'on' : '', () => this.set(x => { x.pic.all = v; })); b.title = h; b.setAttribute('aria-pressed', String(p.pic.all === v)); seg.append(b); }
      const r = el('div', 'ws-row'); r.append(button('Change…', 'pill', () => this.picture()), button('Take it off', 'pill', () => this.set(x => { delete x.pic; })));
      const row = el('div', 'ws-now'); row.append(im, seg);
      pic.append(row, r, this.slide('Picture size', p.pic.size, 0.2, 4, 0.05, (x, v) => { x.pic.size = v; }, v => Math.round(v * 100), '%'), this.slide('Forward', p.pic.x, -1, 1, 0.02, (x, v) => { x.pic.x = v; }, v => Math.round(v * 100), ''), this.slide('Up', p.pic.y, -1, 1, 0.02, (x, v) => { x.pic.y = v; }, v => Math.round(v * 100), ''),
        el('small', '', this.patches ? 'A piece of this model takes the team’s colour, so the picture becomes small patches of colour. On a model without such a piece it is sharp.' : 'In the game it looks as it does here. See-through parts of a PNG show the piece’s own colour.'));
    }
    out.push(pic);
    const tri = (title, names, field, lo, hi, st, unit) => this.fold(title, names.map((n, i) => this.slide(n, p[field][i], lo, hi, st, (x, v) => { x[field] = x[field].slice(); x[field][i] = v; }, v => round(v, 1), unit)));
    out.push(tri('Position', ['Forward', 'Up', 'Right'], 'at', -80, 80, 0.5, ''), tri('Size', ['Length', 'Height', 'Width'], 'size', 0.5, 120, 0.5, ''), tri('Turn', ['Roll', 'Left and right', 'Up and down'], 'turn', -180, 180, 1, '°'));
    const deform = this.fold('Deform', [this.slide('Narrow one end', p.taper || 0, -1, 1, 0.02, (x, v) => { x.taper = v; }, v => Math.round(v * 100), '%'), this.slide('Bend', p.bend || 0, -180, 180, 2, (x, v) => { x.bend = v; }, v => v, '°'), this.slide('Twist', p.twist || 0, -360, 360, 5, (x, v) => { x.twist = v; }, v => v, '°')]);
    deform.append(el('p', 'hint', 'To pull a single corner, choose Deform above the picture and drag a yellow dot.'));
    if (p.corners || p.taper || p.bend || p.twist) deform.append(button('Undo all deforming', 'pill', () => this.set(x => { x.taper = x.bend = x.twist = 0; x.corners = null; })));
    out.push(deform);
    return out;
  }
  fold(title, rows) {
    const d = el('details', 'box ws-more');
    d.open = !(Builder.closed.has(title)); d.ontoggle = () => { if (d.open) Builder.closed.delete(title); else Builder.closed.add(title); };
    d.append(el('summary', '', title), ...rows);
    return d;
  }
  slide(name, v, lo, hi, st, put, shown, unit) {
    const row = el('label', 'ws-axis'), s = Object.assign(el('input'), { type: 'range', min: lo, max: hi, step: st, value: v }), o = el('output', '', shown(+v) + unit);
    s.oninput = () => { const x = +s.value; o.textContent = shown(x) + unit; this.set(p => put(p, x), name + this.at); };
    s.onchange = () => { this.host.change(() => {}, ''); this.host.rest(); };
    row.append(el('span', '', name), s, o);
    return row;
  }
}
Builder.closed = new Set(['Turn']);
const round = (x, n) => +x.toFixed(n);
function box(name, hint, ...rows) { const b = el('section', 'box'); b.append(el('h3', '', name)); if (hint) b.append(el('p', 'hint', hint)); b.append(...rows); return b; }
