import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, presetsFor, retune } from '../src/engine/rules.js';
import { auditLineup } from '../src/engine/audit.js';
import { run } from './helpers.js';

// Invented numbers: the measured ones are kept in the app's private database.
const tuned = { version: 'a', 'classic-gpp': { mass: { variance: 15, fade: 5, ceilW: 10, maxExp: 65, stack: 0, count: 3, label: 'x', groups: [1], minProj: 'high', nope: 1 } } };

test('measured settings change only the preset and the settings they name', () => {
  const old = presetsFor('gpp', 'classic', 'nba'), now = presetsFor('gpp', 'classic', 'nba', tuned);
  assert.deepEqual({ ...old.mass, variance: 15, fade: 5, ceilW: 10, maxExp: 65, stack: 0 }, now.mass, 'counts, names, groups, unknown settings and wrong types are ignored');
  assert.deepEqual(old.mid, now.mid);
  assert.deepEqual(presetsFor('gpp', 'showdown', 'nba'), presetsFor('gpp', 'showdown', 'nba', tuned));
  assert.deepEqual(presetsFor('cash', 'classic', 'nba'), presetsFor('cash', 'classic', 'nba', tuned));
});

test('settings saved on the phone move to the measured ones, and personal choices stay', () => {
  const nba = { ...presetsFor('gpp', 'classic', 'nba').mass, count: 80, baker: true, groups: [{ op: 'max', n: 1, ids: ['a'] }] }, nfl = presetsFor('gpp', 'classic').mass, mid = presetsFor('gpp', 'classic', 'nba').mid;
  const r = retune({ 'nba-classic-gpp': nba, 'classic-gpp': nfl, 'nba-showdown-gpp': mid, odd: { a: 1 } }, 'nba', tuned);
  assert.deepEqual(r['nba-classic-gpp'], { ...nba, variance: 15, fade: 5, ceilW: 10, maxExp: 65, stack: 0 });
  assert.equal(r['classic-gpp'], nfl, 'football is untouched by basketball numbers');
  assert.equal(r['nba-showdown-gpp'], mid);
  assert.deepEqual(r.odd, { a: 1 });
  assert.equal(retune({ 'nba-classic-gpp': mid }, 'nba', tuned)['nba-classic-gpp'], mid, 'a preset without measured settings is left alone');
});

test('a build with measured settings is legal and keeps its limits', async () => {
  const s = { ...presetsFor('gpp', 'classic', 'nfl', tuned).mass, count: 12 }, { lineups, by } = await run('fd', 'classic', s), used = {};
  assert.equal(lineups.length, 12);
  lineups.forEach((l) => { assert.deepEqual(auditLineup(l, by, SITES.fd, 'classic', s), []); l.ids.forEach((id) => { used[id] = (used[id] ?? 0) + 1; }); });
  assert.ok(Math.max(...Object.values(used)) <= Math.ceil(12 * 0.65));
});
