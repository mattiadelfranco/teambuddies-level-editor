// The page's plain names (web/js/names.js): node --test tools/tests/names.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { modelName, placeNames, turretName, unitName } from '../../web/js/names.js';

test('models: the disc\'s spelling never reaches the page', () => {
  assert.equal(modelName('INF_TREE_LEMON2'), 'Lemon tree, medium');
  assert.equal(modelName('FRN_Treemedium_bentpalm'), 'Bent palm, medium');
  assert.equal(modelName('towerb_2x4'), 'Tower 2 x 4, dark');
  assert.equal(modelName('FRN_NEW_THING'), 'New thing');      // one no table knows
  assert.equal(modelName(''), 'Object');
});
test('turrets and units', () => {
  assert.equal(turretName('TurretGatling (Auto)'), 'Gatling turret (auto)');
  assert.equal(turretName('Turret_Homing(Auto)'), 'Homing turret (auto)');
  assert.equal(turretName('Turret'), 'Turret');
  assert.equal(unitName('Hostage (team objective)'), 'Hostage');
});
test('places: as the game shows the map, numbered when two share a part of it', () => {
  assert.deepEqual(placeNames([[32, 32], [57, 6], [6, 57], [30, 34]]), ['Middle 1', 'Bottom right', 'Top left', 'Middle 2']);
  assert.deepEqual(placeNames([[32, 60], [2, 32]]), ['Top', 'Left']);
});
