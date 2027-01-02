import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFeed, playersFrom, workOf } from '../src/engine/feed.js';

// Invented numbers. Tonight's work first, then the usual.
const p = (use, more = {}) => ({ pos: 'PG', proj: 20, use, ...more });

test('expected work shows the change from usual only when it is big', () => {
  assert.deepEqual(workOf(p([30.4, 27.6, 15.2, 20.1]), 'nba'), [['30 min', 15], ['28% usage', 8]]);
  assert.deepEqual(workOf(p([30, 25, 28, 24]), 'nba'), [['30 min', 0], ['25% usage', 0]]);
  assert.deepEqual(workOf(p([18, 20, 31, 21]), 'nba'), [['18 min', -13], ['20% usage', 0]]);
  assert.deepEqual(workOf(p([62, 19.6, null, 9.9], { pos: 'RB' }), 'nfl'), [['62% snaps', 0], ['20 touches', 10]]);
  assert.deepEqual(workOf(p([30, 25, null, null]), 'nba'), [['30 min', 0], ['25% usage', 0]], 'nothing to compare with');
});

test('players without the numbers, quarterbacks and players who are out show nothing', () => {
  assert.deepEqual(workOf(p(undefined), 'nba'), []);
  assert.deepEqual(workOf(p([100, null, null, null], { pos: 'QB' }), 'nfl'), []);
  assert.deepEqual(workOf(p([30, 25, 20, 20], { proj: 0 }), 'nba'), []);
});

test('a slate brings the numbers in, and an older slate without them still loads', () => {
  const doc = { sport: 'nba', type: 'classic', asOf: '2026-12-01T20:00:00Z', own: {}, teams: {}, games: [{ away: 'AAA', home: 'BBB', start: '2026-12-02T00:30:00Z' }], players: [['9-1', 'Test Guard', 'PG', 'AAA', 5000, '', '', 20, 25, 15, 35]] };
  const now = Date.UTC(2026, 11, 1, 15), load = (d) => applyFeed(playersFrom(d), d, true, now)[0];
  assert.deepEqual(load({ ...doc, use: { '9-1': [30, 25, 20, 20] } }).use, [30, 25, 20, 20]);
  assert.equal(load(doc).use, undefined);
});
