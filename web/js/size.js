// The side of the open map in tiles: the game's 64, or more (up to 120) on one of the PC port's bigger maps. Tile
// z * n + x; corners n + 1 a side (c); half-tiles of the .PTH 2n a side (h); the middle n / 2 (m); the world is 8 units
// a tile (w).
export const map = { n: 64, get c() { return this.n + 1; }, get h() { return this.n * 2; }, get m() { return this.n / 2; }, get w() { return this.n * 8; } };
