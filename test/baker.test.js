import test from 'node:test';
import assert from 'node:assert/strict';
import { presetsFor, siteOf } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { sampleSlate } from './sample.js';
import { optimize } from '../src/engine/optimizer.js';
import { lateIds, bakerRules } from '../src/engine/baker.js';
import { highs } from './helpers.js';

const build = async (sport, k, edit = (p) => p, extra = {}) => {
  const site = siteOf(sport, k), s = { ...presetsFor('gpp', 'classic', sport).mid, count: 10, baker: true, ...extra };
  const players = derive(sampleSlate(k, 'classic', sport).map(edit), site, 'classic');
  return { ...(await optimize({ highs, site, type: 'classic', players, s })), by: new Map(players.map((p) => [p.id, p])), players };
};

for (const k of ['dk', 'fd']) {
  test(`${k} NFL Sharp mode stacks, stays near the top projection and mixes in low-owned players`, async () => {
    const { lineups, by, notes, players } = await build('nfl', k);
    assert.equal(lineups.length, 10); assert.deepEqual(notes, []);
    const top = await optimize({ highs, site: siteOf('nfl', k), type: 'classic', players, s: { ...presetsFor('gpp', 'classic').mid, count: 1, ceilW: 0, fade: 0, variance: 0, stack: 0, bring: 0, oneRbPerTeam: false, maxVsDst: 8 } });
    const qbs = {};
    for (const l of lineups) {
      const ps = l.ids.map((id) => by.get(id)), qb = ps.find((p) => p.pos === 'QB');
      assert.ok(ps.filter((p) => p.team === qb.team && ['WR', 'TE'].includes(p.pos)).length >= 2);
      assert.ok(ps.filter((p) => p.ownV < 10).length >= 3); assert.ok(l.proj >= top.lineups[0].proj - 10.02); assert.ok(l.fit.own >= 4);
      qbs[qb.id] = (qbs[qb.id] ?? 0) + 1;
    }
    assert.ok(Math.max(...Object.values(qbs)) <= 2);
  });
  test(`${k} NBA Sharp mode keeps later games open and grades against the field`, async () => {
    const games = [...new Set(sampleSlate(k, 'classic', 'nba').map((p) => p.game))], tip = Date.UTC(2026, 11, 28, 19);
    const edit = (p) => (k === 'dk' ? { ...p, start: tip + (games.indexOf(p.game) >= games.length / 2 ? 9e6 : 0) } : { ...p, start: 0, late: games.indexOf(p.game) >= games.length / 2 });
    const site = siteOf('nba', k), est = new Map(derive(sampleSlate(k, 'classic', 'nba'), site, 'classic').map((p) => [p.id, p.ownV]));
    const { lineups, by, notes, players } = await build('nba', k, (p) => ({ ...edit(p), own: est.get(p.id) })), late = lateIds(players);
    assert.equal(lineups.length, 10); assert.deepEqual(notes, []);
    lineups.forEach((l) => { assert.ok(l.ids.filter((id) => late.has(id)).length >= 3); assert.ok(l.ids.some((id) => by.get(id).ownV < 10)); assert.ok(l.fit.proj >= 79 && l.fit.own >= 29); });
  });
}
test('questionable players go in half the lineups at most, and missing game times are pointed out', async () => {
  const plain = await build('nba', 'fd', (p) => ({ ...p, start: 0 }), { baker: false, maxExp: 100, variance: 0 }), n = {};
  plain.lineups.forEach((l) => l.ids.forEach((id) => { n[id] = (n[id] ?? 0) + 1; }));
  const [star, had] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  assert.ok(had > 5); assert.ok(plain.lineups.every((l) => !l.fit));
  const r = await build('nba', 'fd', (p) => ({ ...p, start: 0, ...(p.id === star ? { status: 'Q' } : {}) }), { maxExp: 100, variance: 0 });
  assert.ok(r.lineups.filter((l) => l.ids.includes(star)).length <= 5); assert.match(r.notes.join(), /no game times/);
});
test('Sharp mode rules that cannot be met are dropped and reported', async () => {
  const r = await build('nfl', 'fd', (p) => ({ ...p, own: 50 }), { count: 2 });
  assert.equal(r.lineups.length, 2); assert.match(r.notes.join(), /2 of 2 lineups could not meet every Sharp mode rule/);
});
test('NBA total ownership is only limited once real ownership is imported', () => {
  const site = siteOf('nba', 'fd'), raw = sampleSlate('fd', 'classic', 'nba'), top = [...raw].sort((a, b) => b.proj - a.proj).slice(0, 8).map((p) => p.id);
  const limit = (ps) => { const players = derive(ps, site, 'classic'); return bakerRules({ site, players, pool: players, n: 20, best: 400 }).maxOwn; };
  assert.equal(limit(raw), 0);
  assert.ok(limit(raw.map((p) => (top.includes(p.id) ? { ...p, own: 25 } : p))) > 0);
});

test('rules that cannot hold are ruled out once, not again for every lineup', async () => {
  const site = siteOf('nfl', 'fd'), players = derive(sampleSlate('fd', 'classic', 'nfl').map((p) => ({ ...p, own: p.pos === 'DST' ? 5 : 40 })), site, 'classic'); // nobody else is low-owned
  let solves = 0, no = 0;
  const counted = { solve: (...a) => { const r = highs.solve(...a); solves++; no += r.Status === 'Infeasible'; return r; } };
  const { lineups, notes } = await optimize({ highs: counted, site, type: 'classic', players, s: { ...presetsFor('gpp', 'classic', 'nfl').mid, count: 10, baker: true } });
  assert.equal(lineups.length, 10);
  assert.match(notes.join(' '), /10 of 10 lineups could not meet every Sharp mode rule/);
  assert.ok(no <= 4, `${no} impossible solves for 10 lineups (${solves} solves in all)`);
});
