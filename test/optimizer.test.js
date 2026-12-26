import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, PRESETS, presetsFor } from '../src/engine/rules.js';
import { auditLineup } from '../src/engine/audit.js';
import { optimalRates } from '../src/engine/optimizer.js';
import { highs, slate, run, count } from './helpers.js';

test('the solver finds the true best lineup on a pool small enough to enumerate', async () => {
  const keep = { QB: 2, RB: 4, WR: 5, TE: 2, DST: 2 }, seen = {};
  const players = slate('dk', 'classic').filter((p) => p.proj > 6 && p.game !== 'BUF@KC').sort((a, b) => a.salary - b.salary).filter((p) => (seen[p.pos] = (seen[p.pos] ?? 0) + 1) <= keep[p.pos]);
  const s = { ...PRESETS.cash.h2h, floorW: 0, leave: 50000, maxVsDst: 8, oneRbPerTeam: false, minProj: 0 };
  let best = 0;
  for (let m = 0; m < 1 << players.length; m++) {
    let n = 0; for (let x = m; x; x &= x - 1) n++;
    if (n !== 9) continue;
    const ps = players.filter((_, i) => (m >> i) & 1), c = (q) => count(ps, (p) => p.pos === q);
    if (c('QB') !== 1 || c('DST') !== 1 || c('RB') < 2 || c('WR') < 3 || c('TE') < 1 || new Set(ps.map((p) => p.game)).size < 2) continue;
    if (ps.reduce((a, p) => a + p.salary, 0) <= 50000) best = Math.max(best, ps.reduce((a, p) => a + p.proj, 0));
  }
  const { lineups } = await run('dk', 'classic', s, players);
  assert.ok(best > 0);
  assert.ok(Math.abs(lineups[0].proj - best) < 0.1, `${lineups[0].proj} vs ${best}`);
});

test('locks, exclusions, exposure and groups are honoured', async () => {
  const raw = slate('dk', 'classic'), wr = raw.filter((p) => p.pos === 'WR' && p.proj > 6), rb = raw.filter((p) => p.pos === 'RB' && p.proj > 6);
  const players = raw.map((p) => (p.id === wr[0].id ? { ...p, lock: true } : p.id === wr[1].id ? { ...p, out: true } : p.id === rb[1].id ? { ...p, minExp: 40 } : p));
  const s = { ...PRESETS.gpp.mid, count: 10, groups: [{ op: 'max', n: 1, ids: rb.slice(2, 8).map((p) => p.id) }, { op: 'min', n: 1, ids: wr.slice(3, 7).map((p) => p.id) }] };
  const { lineups, notes } = await run('dk', 'classic', s, players);
  assert.equal(lineups.length, 10, notes.join());
  assert.equal(count(lineups, (l) => l.ids.includes(wr[0].id)), 10);
  assert.equal(count(lineups, (l) => l.ids.includes(wr[1].id)), 0);
  assert.ok(count(lineups, (l) => l.ids.includes(rb[1].id)) >= 4);
  for (const l of lineups) {
    assert.ok(count(l.ids, (i) => s.groups[0].ids.includes(i)) <= 1);
    assert.ok(count(l.ids, (i) => s.groups[1].ids.includes(i)) >= 1);
  }
});

test('impossible rules explain which one to loosen', async () => {
  const { lineups, notes } = await run('dk', 'classic', { ...PRESETS.gpp.single, ownCap: 1 });
  assert.equal(lineups.length, 0);
  assert.match(notes[0], /total ownership/);
});


test('per-game and per-player ownership limits hold', async () => {
  const s = { ...PRESETS.gpp.mid, count: 5, stack: 1, bring: 1, maxGame: 3, ownMax: 15 };
  const { lineups, by, notes } = await run('dk', 'classic', s);
  assert.equal(lineups.length, 5, notes.join());
  for (const l of lineups) {
    const ps = l.ids.map((i) => by.get(i));
    ps.forEach((p) => assert.ok(p.ownV <= 15 && count(ps, (x) => x.game === p.game) <= 3));
  }
});

test('the independent audit catches illegal lineups', async () => {
  const s = PRESETS.gpp.single, { lineups, by, players } = await run('dk', 'classic', s), l = lineups[0], site = SITES.dk;
  assert.deepEqual(auditLineup(l, by, site, 'classic', s), []);
  const swap = (i, id) => ({ ...l, slots: l.slots.map((q, k) => (k === i ? { ...q, id } : q)) });
  assert.match(auditLineup(swap(1, l.slots[2].id), by, site, 'classic', s).join(), /different players/);
  assert.match(auditLineup(swap(0, players.find((p) => p.pos === 'TE' && !l.ids.includes(p.id)).id), by, site, 'classic', s).join(), /cannot play QB/);
  assert.match(auditLineup(l, by, { ...site, cap: 30000 }, 'classic', s).join(), /over the cap/);
});

test('optimal rates add up to a full roster', async () => {
  for (const [type, size] of [['classic', 9], ['showdown', 6]]) {
    const s = presetsFor('gpp', type).mid, players = slate('dk', type);
    const r = await optimalRates({ highs, site: SITES.dk, type, players, s, draws: 15 });
    assert.ok(Math.abs(r.rows.reduce((a, x) => a + x.rate, 0) - size * 100) < 0.01);
    assert.ok(Math.abs(r.rows.reduce((a, x) => a + x.cap, 0) - (type === 'showdown' ? 100 : 0)) < 0.01);
  }
});
