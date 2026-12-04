import test from 'node:test';
import assert from 'node:assert/strict';
import { RoverTiles, WHEELS, AHEAD, SCENERY } from '../mars/rover-tiles.js';

test('Le sol garde la priorité et le trajet suit la marche arrière à la longitude 180°', () => {
  const level = 17, rows = 2 ** level, width = 2 * rows, y = rows / 2;
  const plan = new RoverTiles(level, 3389.5);
  const up = { x: -1, y: 0, z: 0 }, east = { x: 0, y: 0, z: 1 };
  const rank = x => plan.rank(level, x, y);

  plan.update(up, east, 80);
  assert.equal(rank(width - 1), WHEELS);
  assert.equal(rank(0), WHEELS);
  assert.equal(rank(2), AHEAD);
  assert.equal(rank(width - 3), SCENERY);
  assert.equal(plan.rank(level - 1, 0, y >> 1), WHEELS);

  plan.update(up, east, -80);
  assert.equal(rank(width - 3), AHEAD);
  assert.equal(rank(2), SCENERY);
  plan.update(up, east, 0);
  assert.equal(rank(width - 3), SCENERY);
  const version = plan.version;
  plan.update(up, east, 0);
  assert.equal(plan.version, version);
});
