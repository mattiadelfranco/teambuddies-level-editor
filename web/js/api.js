// Thin fetch wrappers for the editor server API.
async function j(url, opts) {
  const r = await fetch(url, opts);
  const body = await r.json();
  if (!r.ok) throw new Error(body.err || r.statusText);
  return body;
}

const cache = new Map();
function cached(url) {
  if (!cache.has(url)) cache.set(url, j(url).catch(e => { cache.delete(url); throw e; }));
  return cache.get(url);
}

// the launcher's editor: this page's session (from /api/config), sent with every change so a page left open from a map
// that is no longer open can't write into the one that is
export const cfg = { session: '', map: null, port: false };
const withSession = o => Object.assign({ session: cfg.session }, o);

export const api = {
  levels: () => j('/api/levels'),
  catalogs: () => j('/api/catalogs'),
  toyIcons: () => cached('/api/toyicons'),
  weapons: () => cached('/api/weapons'),
  buddyHold: () => cached('/api/hold/buddy'),
  weaponHold: (folder, weapon) => cached(`/api/hold/${folder}/${weapon}`),
  shotHold: folder => cached(`/api/hold/shot/${folder}`),
  workshop: () => j('/api/workshop'),
  workshopDo: (what, body) => j('/api/workshop_' + what, { method: 'POST', body: JSON.stringify(body) }),
  weaponsInMap: numbers => j('/api/weapons_in_map', { method: 'POST', body: JSON.stringify({ numbers }) }),
  mapWeapon: body => j('/api/map_weapon', { method: 'POST', body: JSON.stringify(body) }),
  weaponSets: () => j('/api/weaponsets'),
  weaponSet: file => j('/api/weaponset/' + encodeURIComponent(file)),
  saveWeaponSet: body => j('/api/weaponset', { method: 'POST', body: JSON.stringify(body) }),
  deleteWeaponSet: file => j('/api/weaponset_delete', { method: 'POST', body: JSON.stringify({ file }) }),
  weaponSetFile: body => j('/api/weaponset_file', { method: 'POST', body: JSON.stringify(body) }),
  importWeaponSet: data => j('/api/weaponset_import', { method: 'POST', body: JSON.stringify({ data }) }),
  sceneModel: async (entry, name) => { const r = await fetch(`/api/scene_model/${entry}/${name}`); if (!r.ok) throw new Error(r.statusText); return r.arrayBuffer(); },
  makeSceneModel: body => j('/api/scene_model', { method: 'POST', body: JSON.stringify(withSession(body)) }),
  groundPicture: body => j('/api/ground_picture', { method: 'POST', body: JSON.stringify(withSession(body)) }),
  level: entry => j('/api/level/' + entry),
  mission: (entry, mode) => j('/api/mission/' + entry + (mode === undefined ? '' : '?battle=' + mode)),
  teams: entry => j('/api/teams/' + entry),
  models3d: entry => cached('/api/3d/' + entry),
  global3d: dat => cached('/api/global3d/' + dat),
  files3d: (entry, again) => { const u = '/api/files3d/' + entry; if (again) cache.delete(u); return cached(u); },
  groundUrl: entry => '/ground3d/' + entry + '.png?v=' + Date.now(),
  save: (entry, edits) => j('/api/save', { method: 'POST', body: JSON.stringify(withSession({ entry, edits })) }),
  importCell: body => j('/api/import_cell', { method: 'POST', body: JSON.stringify(withSession(body)) }),
  tbmap: entry => j('/api/tbmap/' + entry),
  config: () => j('/api/config'),
  build: () => j('/api/build', { method: 'POST', body: '{}' }),
  ai: (what, body) => j('/api/ai/' + what, body && { method: 'POST', body: JSON.stringify(body) }),
  random: (what, body) => j('/api/random/' + what, body && { method: 'POST', body: JSON.stringify(body) }),
  graphics: (entry, graphics, size) => j('/api/graphics', { method: 'POST', body: JSON.stringify(withSession({ entry, graphics, size })) }),
  exportTbmap: opts => j('/api/export_tbmap', { method: 'POST', body: JSON.stringify(withSession(opts)) }),
};

export function b64i16(s) {
  const b = atob(s), n = b.length / 2, a = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    let v = b.charCodeAt(2 * i) | (b.charCodeAt(2 * i + 1) << 8);
    if (v > 32767) v -= 65536;
    a[i] = v;
  }
  return a;
}

export function b64u8(s) {
  const b = atob(s), a = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
  return a;
}
