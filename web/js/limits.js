// How much a battle has room for. The PC game took most of the console's limits away (its runtime/battle_toys.cpp and
// battle_lists.cpp); a disc image (ISO) has them all, and so has a PC game up to 0.19, which can't be told apart by its
// maps but by this: its launcher doesn't tell the editor how to start a battle (cfg.try).
import { cfg } from './api.js';

// kinds: of vehicle and turret, those that crates build included, and what happens past them (starts: the battle does,
// without the ones too many). weapons, buddies: toys of each. toys: places for the hidden items' toys beside the game's
// own. standing: vehicles and turrets at once. crates: with so many on the map no more fall.
// more: the same with the launcher's "Battle limits" on Extended, which who starts a battle chooses; null: no such choice
const DISC = { kinds: 8, starts: false, weapons: 12, buddies: 12, toys: 0, standing: 18, crates: 40, more: null };
const PC = { kinds: 32, starts: true, weapons: 32, buddies: 12, toys: 46, standing: 18, crates: 40, more: { standing: 64, crates: 195 } };
export const room = () => (cfg.port && cfg.try ? PC : DISC);

// the most a map can ask for, whatever the battle's limits
export const most = what => (room().more || room())[what];
export const MOST_PLACED = 64;     // vehicles and turrets in a package: with more the game refuses the map
export const PICTURES = 20;        // different vehicles whose pictures the console's video memory holds

export const EXTENDED = '“Battle limits” on Extended';

// the rows of the help's table: [what, with Original, with Extended]
export const TABLE = [
  ['Crates on the map', 'no more fall past 40', 'no more fall past 195'],
  ['Vehicles and turrets standing', '18', '64'],
  ['Weapons, hearts and ammo on the ground', '48', '192'],
  ['Shots in the air', '70', '256'],
];
