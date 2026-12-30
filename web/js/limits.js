// How much a battle has room for. The PC game took most of the console's limits away (its
// game/battle/memory/places_routines.h); a disc image (ISO) has them all, and so has a PC game up to 0.19, which can't be
// told apart by its maps but by this: its launcher doesn't tell the editor how to start a battle (cfg.try).
import { cfg } from './api.js';

// kinds: of vehicle and turret, those that crates build included, and what happens past them (starts: the battle does,
// without the ones too many). weapons, buddies: toys of each. toys: places for the hidden items' toys beside the game's
// own. standing: vehicles and turrets at once. crates: with so many on the map no more fall
const DISC = { kinds: 8, starts: false, weapons: 12, buddies: 12, toys: 0, standing: 18, crates: 40 };
const PC = { kinds: 32, starts: true, weapons: 32, buddies: 12, toys: 46, standing: 64, crates: 195 };
export const room = () => (cfg.port && cfg.try ? PC : DISC);

export const PICTURES = 20;        // different vehicles whose pictures the console's video memory holds

// the rows of the help's table, for the PC game: [what, how many]
export const TABLE = [
  ['Crates on the map', `no more fall past ${PC.crates}`],
  ['Vehicles and turrets standing', `${PC.standing}`],
  ['Weapons, hearts and ammo on the ground', '192'],
  ['Shots in the air', '256'],
];
