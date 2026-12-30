// The ways a part of the map is laid on another: mirrored, or turned round its middle. Where a place goes, which way what
// stands there then looks, and the ground's own records, whose picture and split in two triangles go along. Rows go down (z)
// and columns right (x), as everywhere here. No page and no store, so node can test it.
//
// A way is [a, b, c, d]: what is (x, z) from the middle goes to (a x + b z, c x + d z).
import { map as MAP } from './size.js';

export const LEFT_RIGHT = [-1, 0, 0, 1], TOP_BOTTOM = [1, 0, 0, -1];
export const QUARTER = [0, 1, -1, 0], HALF = [-1, 0, 0, -1], THREE = [0, -1, 1, 0];      // THREE: three quarters
const mirrors = ([a, b, c, d]) => a * d - b * c < 0;
export const swaps = way => !way[0];      // width and depth change places

// a place of a square `side` wide, from its corner
export const moved = ([a, b, c, d], x, z, side) => {
  const m = side / 2;
  return [m + a * (x - m) + b * (z - m), m + c * (x - m) + d * (z - m)];
};
// the same for number i of a grid `side` wide: cells (tiles, half-tiles), or the corners of the tiles
export const cellTo = (way, i, side) => {
  const [x, z] = moved(way, i % side + 0.5, Math.floor(i / side) + 0.5, side);
  return Math.floor(z) * side + Math.floor(x);
};
export const cornerTo = (way, i) => {
  const [x, z] = moved(way, i % MAP.c, Math.floor(i / MAP.c), MAP.n);
  return z * MAP.c + x;
};

// Which way a thing looks then, of `full` to a whole turn. Nothing can be made its own mirror image: what is mirrored looks
// where its image would, which is the same for whatever has a left and a right side alike.
const partOfTurn = way => Math.atan2(way[2], mirrors(way) ? -way[0] : way[0]) / (2 * Math.PI);
export function facing(way, angle, full) {
  const to = partOfTurn(way) * full + (mirrors(way) ? -angle : angle);
  return ((to % full) + full) % full;
}
// how many quarters a crate zone's shape is turned by (the server turns it; a mirrored one stays as it is or goes half round)
const quarters = way => (4 - Math.round(partOfTurn(way) * 4)) % 4;

// the record of a thing of kind k (items.js) as it is there; its place is written by who puts it
export function movedRecord(way, k, record) {
  const r = record.slice();
  if (k === 'tr') r[7] = (r[7] & ~0xfff | facing(way, r[7] & 0xfff, 4096)) & 0xffff;
  if (k === 'cz') r[3] = ((r[3] || 0) + quarters(way)) % 4;
  if (k === 'in') {      // +14 is its turn, counted the other way when the game mirrors it (view3d.js instYaw)
    const other = Math.abs((r[5] << 16) >> 16) > 500, turn = v => (other ? 2048 - v : v) & 0xfff;
    r[5] = r[5] & ~0x0fff0000 | turn(facing(way, turn(r[5] >>> 16), 4096)) << 16;
  }
  return r;
}

// a tile's record (tiles.js says what is in it). bent: its corners are not on one plane, so how it is split in two shows
export function movedTile([a, b, c, d], record, bent) {
  const r = record.slice(), v = new DataView(r.buffer, r.byteOffset), s8 = k => v.getInt8(k);
  const u = v.getUint16(0, true), [du, dv, eu, ev] = [3, 4, 5, 6].map(s8);
  // the picture's place at the tile's corner (x, z), each -1 or 1; the record starts from the south-west one
  const picture = (x, z) => [u + (x > 0 ? du : 0) + (z < 0 ? eu : 0), record[2] + (x > 0 ? dv : 0) + (z < 0 ? ev : 0)];
  const was = (x, z) => picture(a * x + c * z, b * x + d * z);      // what is at (x, z) now came from there
  const [south, east, north] = [was(-1, 1), was(1, 1), was(-1, -1)];
  v.setUint16(0, south[0], true);
  r[2] = south[1];
  [east[0] - south[0], east[1] - south[1], north[0] - south[0], north[1] - south[1]].forEach((q, k) => v.setInt8(3 + k, q));
  if (bent && (mirrors([a, b, c, d]) || !a)) v.setUint32(24, v.getUint32(24, true) ^ 3, true);
  return r;
}
// whether the four corners (north-west, north-east, south-west, south-east) are not on one plane
export const isBent = (nw, ne, sw, se) => nw + se !== ne + sw;
