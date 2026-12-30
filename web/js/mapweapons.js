// The player's own weapons in the map that is open: which of them its weapon set has, how one gets in, is brought up to date and is
// taken out. They are made in the Weapon workshop, a page of its own (workshop.js); a map has a copy, as the weapon was when it was put there.
import { api } from './api.js';
import { FIRST_OWN, store } from './store.js';

// [{id: null for one that is not among the player's, name, png or picture: the toy it has the picture of, place: the toy it replaces or null,
// toy: which one it is in the map or null, changed: the player's differs from the map's}], those of the map first
export const weapons = async () => (await api.weaponsInMap(store.ed.weapons)).weapons;
export const notInMap = async () => (await weapons()).filter(w => w.toy === null && w.place === null).map(w => ({ id: w.id, name: w.name, png: w.png, toy: w.picture }));      // for the window of the toys (itempicker.js)

const take = numbers => s => { s.ed.weapons = numbers; s.ed.weaponsTouched = true; };
// the toy it is there; null: it could not go in, and why was said. was: the toy it is already, to bring it up to date
export async function putInMap(id, was = null) {
  try {
    const { numbers, toy } = await api.mapWeapon({ numbers: store.ed.weapons, id, without: was });
    store.apply(take(numbers));
    return toy;
  } catch (e) { store.say('⚠ ' + e.message); return null; }
}
// the workshop in a tab of its own, always the same one: on a weapon, or to make a new one
export const openWorkshop = id => window.open(id ? '/weapons?weapon=' + encodeURIComponent(id) : '/weapons?new', 'tb-workshop');
export async function takeOut(toy) {
  try {
    const { numbers, instead } = await api.mapWeapon({ numbers: store.ed.weapons, id: null, without: toy });
    store.apply(s => {
      take(numbers)(s);
      if (toy >= FIRST_OWN && s.ed.crates) {      // the crates that built it build the game's weapon it was made from
        s.ed.crates = s.ed.crates.map(p => p.map(t => (t === toy ? instead : t))); s.ed.cratesTouched = true;
      }
    });
    return true;
  } catch (e) { store.say('⚠ ' + e.message); return false; }
}
