// Plain names for what the page shows: the disc calls things INF_TREE_LEMON2, the page "Lemon tree, medium". No page
// and no store here, so node can test it (tools/tests/names.test.mjs).
import { map as MAP } from './size.js';

const MODELS = {
  BSE_DESERT: 'Team house, desert', BSE_FIELDS: 'Team house, fields', BSE_MOUNTAIN: 'Team house, mountain',
  BSE_PLAINS: 'Team house, plains', BSE_PYRAMID: 'Team house, pyramid', BSE_RUBBER: 'Team house, jungle',
  BSE_WOODS: 'Team house, woods', BSE_SPACE: 'Team house, space', BASE_FLAG: 'Team flag pole',
  CHURCH2: 'Church', DOGHOUSE: 'Dog house', FOOTBALL_GOAL: 'Football goal', FRN_FARMHOUSE: 'Farmhouse',
  FRN_SNOWBUD: 'Snowman', FRN_TRUNK2: 'Tree trunk', FRN_STATUE_1: 'Statue', GINGER_HOUSE: 'Gingerbread house',
  MECH_BUILD: 'Mech workshop', MECH_CHARGER: 'Mech charger', POST_OFFICE: 'Post office', ANKH: 'Ankh',
  FRN_SNOW_ROCKLARGE: 'Snowy rock, large', FRN_SNOW_ROCKMEDIUM: 'Snowy rock, medium', FRN_SNOW_ROCKSMALL: 'Snowy rock, small',
  BAD_POST_STRAIGHT: 'Dark fence post', POST_STRAIGHT: 'Fence post', BADDIE_STATUE: 'Baddie statue', BEACON: 'Beacon',
  BIN_OVER: 'Knocked over bin', BUS_STOP: 'Bus stop', CAGE: 'Cage', CLAMPED_BIKE: 'Clamped bike', EVAPORATER: 'Evaporator',
  FRN_CLEO_NEEDLE: 'Obelisk', FRN_CLEO_NEEDLE_FAT: 'Obelisk, wide', FRN_CLEO_SPHINX: 'Sphinx',
  FROZEN_SCIENTIST: 'Frozen scientist', GENERATOR: 'Generator', HANGAR: 'Hangar', JAP_DOORWAY: 'Temple gate',
  JAP_HUT: 'Temple hut', JAP_LANTERN1_OFF: 'Stone lantern', JAP_STATUE: 'Temple statue', NORTH_POLE: 'North pole',
  SOUTH_POLE: 'South pole', PAGODA: 'Pagoda', PARK_BENCH_ORANGE: 'Orange bench', PARK_BENCH_YELLOW: 'Yellow bench',
  PARK_BIN: 'Park bin', 'PHOENIX.Q3D': 'Phoenix', PLAQUE: 'Plaque', PROTECT_BUILDING: 'Building to protect',
  SOIL_PILE: 'Pile of soil', STAND_SHORT: 'Short stand', TARGET: 'Target', TENT: 'Tent', TROUGH: 'Trough',
  WINDMILL: 'Windmill',
};
const SIZES = { 1: 'small', 2: 'medium', 3: 'large', Small: 'small', Medium: 'medium', Large: 'large', small: 'small', medium: 'medium', tall: 'tall' };
const PATTERNS = [
  [/^inf_tree_apple(\d)$/i, m => 'Apple tree, ' + SIZES[m[1]]],
  [/^inf_tree_lemon(\d)$/i, m => 'Lemon tree, ' + SIZES[m[1]]],
  [/^inf_tree_flower(\d)$/i, m => 'Flower tree, ' + SIZES[m[1]]],
  [/^FRN_TreeLong_(\w+)$/i, m => 'Tall tree, ' + m[1].toLowerCase()],
  [/^FRN_Tree_Round(\w+)$/i, m => 'Round tree, ' + m[1].toLowerCase()],
  [/^FRN_Tree(small|medium|tall)_(bent)?palm$/i, m => (m[2] ? 'Bent palm, ' : 'Palm, ') + m[1].toLowerCase()],
  [/^FRN_FIRTREE(\d)$/i, m => 'Fir tree ' + m[1]],
  [/^FRN_B_ROCK(\d)$/i, m => 'Rock ' + m[1]],
  [/^FRN_CACTUS(\d)$/i, m => 'Cactus ' + m[1]],
  [/^house(\d+)$/i, m => 'House ' + m[1]],
  [/^jap_tree(\d)$/i, m => 'Bonsai tree ' + m[1]],
  [/^jap_willow(\d)$/i, m => 'Willow ' + m[1]],
  [/^moon_fungus(\d)$/i, m => 'Moon mushroom ' + m[1]],
  [/^pot_(\d)$/i, m => 'Pot ' + m[1]],
  [/^totem_(\d)$/i, m => 'Totem ' + m[1]],
  [/^towerb?_(\d)x(\d)$/i, m => `Tower ${m[1]} x ${m[2]}` + (/^towerb/i.test(m[0]) ? ', dark' : '')],
];

export function modelName(raw) {
  if (!raw) return 'Object';
  const own = MODELS[raw.toUpperCase()];
  if (own) return own;
  for (const [re, name] of PATTERNS) { const m = re.exec(raw); if (m) return name(m); }
  const t = raw.replace(/^(FRN|INF|JAP)_/i, '').replace(/\.q3d$/i, '').replace(/_/g, ' ').toLowerCase().trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export const isTeamHouse = raw => /^BSE/i.test(raw || '');
export const isFlagPole = raw => /^base_flag$/i.test(raw || '');

// "TurretGatling (Auto)" -> "Gatling turret (auto)"
export function turretName(raw) {
  const m = /^Turret[\s_]*(.*?)\s*(\(.*\))?$/i.exec(raw || '');
  if (!m) return raw || 'Turret';
  const words = m[1].replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim();
  return ((words ? words.charAt(0).toUpperCase() + words.slice(1) + ' turret' : 'Turret') + (m[2] ? ' ' + m[2].toLowerCase() : ''));
}

// the units' names carry notes for modders ("(objective)")
export const unitName = raw => (raw || 'Unit').replace(/\s*\((team )?objective\)$/i, '').replace(/ CP$/, '');

// where something is, as the game shows the map: x to the right, z up (tiles, 0-64 on one of the game's maps)
export function placeName(x, z) {
  const row = z > MAP.n * 2 / 3 ? 'Top' : z < MAP.n / 3 ? 'Bottom' : '', col = x < MAP.n / 3 ? 'left' : x > MAP.n * 2 / 3 ? 'right' : '';
  if (!row && !col) return 'Middle';
  return row && col ? row + ' ' + col : row || col.charAt(0).toUpperCase() + col.slice(1);
}
// a name each for a list of places: two in the same part of the map get a number
export function placeNames(list) {
  const names = list.map(p => placeName(p[0], p[1])), n = {};
  return names.map(t => {
    if (names.filter(x => x === t).length < 2) return t;
    n[t] = (n[t] || 0) + 1;
    return t + ' ' + n[t];
  });
}

// one of the level's own HD models, by its file's name: "candy-tree" is "Candy tree"
export const ownModelName = file => { const s = file.replace(/[-_]+/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); };
