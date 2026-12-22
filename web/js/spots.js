// What the page points at on the map, ringed in both views: [{x, z} or {x, z, w, h}] in canvas world units (512).
import { store } from './store.js';

export let spots = null;
export function setSpots(list) {
  if (!list && !spots) return;
  spots = list;
  store.emit('spots');
}
