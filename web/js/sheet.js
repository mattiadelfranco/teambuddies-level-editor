// Pictures of the player's on a model built in the Weapon workshop: the game takes one picture for a whole model ("hd_textured"),
// so the pictures on its pieces and the plain colours of the rest are laid out on one sheet.
const EDGE = 2, SWATCH = 4, MOST_SIDE = 1024, MOST_CELL = 512;

const images = new Map(), numbers = [];
// a picture from its PNG in base64: {id, w, h, cv, clear: whether it is see-through somewhere, at(u, v): its colour there}
export function image(png) {
  if (!images.has(png)) images.set(png, new Promise((done, fail) => {
    const im = new Image();
    im.onload = () => {
      const w = im.naturalWidth, h = im.naturalHeight, cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d', { willReadFrequently: true });
      g.drawImage(im, 0, 0);
      const px = g.getImageData(0, 0, w, h).data;
      let clear = false;
      for (let i = 3; i < px.length && !clear; i += 4) clear = px[i] < 250;
      const at = (u, v) => { const [x, y] = [[u, w], [v, h]].map(([t, n]) => Math.min(n - 1, Math.floor((t - Math.floor(t)) * n))), i = (y * w + x) * 4; return [0, 1, 2].map(k => px[i + k].toString(16).padStart(2, '0')).join('').toUpperCase(); };
      done(numbers[numbers.length] = { id: 'image' + numbers.length, w, h, cv, px, clear, at });
    };
    im.onerror = () => { images.delete(png); fail(new Error('The picture can’t be read.')); };
    im.src = 'data:image/png;base64,' + png;
  }));
  return images.get(png);
}
export const imageAt = id => numbers[+String(id).slice(5)];

// where cells of [w, h] go on a sheet, in rows, the tallest first: {w, h, at: [[x, y]]}
export function rows(cells) {
  const area = cells.reduce((s, [w, h]) => s + (w + 2 * EDGE) * (h + 2 * EDGE), 0), wide = Math.max(Math.ceil(Math.sqrt(area)), ...cells.map(c => c[0] + 2 * EDGE)), at = [];
  let x = 0, y = 0, tall = 0, w = 0;
  for (const i of cells.map((_, i) => i).sort((a, b) => cells[b][1] - cells[a][1] || a - b)) {
    const [cw, ch] = cells[i].map(n => n + 2 * EDGE);
    if (x + cw > wide) { x = 0; y += tall; tall = 0; }
    at[i] = [x + EDGE, y + EDGE];
    x += cw; w = Math.max(w, x); tall = Math.max(tall, ch);
  }
  return { w, h: y + tall, at };
}
// the light and the line around are one for the whole model: those of most of it
function commonest(faces, of) {
  const n = new Map();
  for (const f of faces) n.set(of(f), (n.get(of(f)) || 0) + f.v.length);
  return [...n].sort((a, b) => b[1] - a[1])[0][0];
}
const kept = new Map();
// faces of shapes.js's build(..., 'whole') with every corner's place on one sheet; image: the number in `on` -> an image() of above;
// scale: how large the pictures are on it. -> {cv, faces, low, line}; null: there is no picture on them
export function sheet(faces, image, scale = 1) {
  if (!faces.some(f => f.uv)) return null;
  const cells = new Map(), within = (f, c) => [c[0] - f.off[0] - f.cell.lo[0], c[1] - f.off[1] - f.cell.lo[1]];
  const all = faces.map(f => {      // a cell for each colour, and one for each picture, as much of it as the faces reach over
    const p = f.uv && image(f.on), key = p ? `${p.id}/${f.once ? 'once' : ''}/${f.holes ? 'holes' : f.once || p.clear ? f.color : ''}` : f.color;
    if (!cells.has(key)) cells.set(key, { key, p, f, lo: [1e9, 1e9], hi: [-1e9, -1e9] });
    const cell = cells.get(key), off = [0, 0];
    if (p) for (const k of [0, 1]) {
      const at = f.uv.map(c => c[k]), low = Math.min(...at);
      if (!f.once) off[k] = Math.floor(low + 1e-4);      // the same place of it, side by side with itself
      cell.lo[k] = Math.min(cell.lo[k], low - off[k]); cell.hi[k] = Math.max(cell.hi[k], Math.max(...at) - off[k]);
    }
    return { ...f, off, cell };
  }), list = [...cells.values()];
  for (const c of list) c.size = c.p ? c.hi.map((x, k) => Math.max(x - c.lo[k], 1e-3)) : [1, 1];
  let laid;
  for (let k = scale; ; k *= 0.8) {
    for (const c of list) if (c.p) { const whole = [c.p.w * c.size[0], c.p.h * c.size[1]], n = Math.min(k, MOST_CELL / Math.max(...whole)); c.px = whole.map(x => Math.max(SWATCH, Math.round(x * n))); } else c.px = [SWATCH, SWATCH];
    laid = rows(list.map(c => c.px));
    if (Math.max(laid.w, laid.h) <= MOST_SIDE) break;
  }
  list.forEach((c, i) => { c.at = laid.at[i]; });
  const name = list.map(c => [c.key, c.px, c.lo, c.hi]).join();
  if (!kept.has(name)) {
    const cv = Object.assign(document.createElement('canvas'), { width: laid.w, height: laid.h }), g = cv.getContext('2d');
    g.imageSmoothingQuality = 'high';
    for (const { p, f, lo, size, px: [w, h], at: [x, y] } of list) {      // each goes on a little over its edges, so that nothing beside it shows there
      g.save(); g.beginPath(); g.rect(x - EDGE, y - EDGE, w + 2 * EDGE, h + 2 * EDGE); g.clip();
      if (!p || !f.holes) { g.fillStyle = '#' + f.color; g.fillRect(x - EDGE, y - EDGE, w + 2 * EDGE, h + 2 * EDGE); }
      if (p) {
        const [pw, ph] = [w / size[0], h / size[1]], over = k => [EDGE / [pw, ph][k] - lo[k], EDGE / [pw, ph][k] + lo[k] + size[k]], [i0, i1, j0, j1] = f.once ? [0, 1, 0, 1] : [0, 1].flatMap(k => [Math.floor(-over(k)[0]), Math.ceil(over(k)[1])]);
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) g.drawImage(p.cv, x + (i - lo[0]) * pw, y + (j - lo[1]) * ph, pw, ph);
      }
      g.restore();
    }
    kept.set(name, cv);
    if (kept.size > 8) kept.delete(kept.keys().next().value);
  }
  return {
    cv: kept.get(name), low: commonest(faces, f => f.low), line: commonest(faces, f => !!f.ink),
    faces: all.map(({ off, cell, ...f }) => {
      const { at, px, size } = cell, uv = f.uv ? f.uv.map(c => within({ off, cell }, c).map((x, k) => x / size[k])) : f.v.map(() => [0.5, 0.5]);
      return { ...f, uv: uv.map(c => [(at[0] + c[0] * px[0]) / laid.w, (at[1] + c[1] * px[1]) / laid.h]) };
    }),
  };
}
// how many bytes tb_shapes.textured() makes of it, about: a point for every corner, two bytes for each of its triangles'
export const weight = (s, png) => s.faces.reduce((n, f) => n + f.v.length * 14 + (f.v.length - 2) * 6, 48) + png.length * 0.75;
