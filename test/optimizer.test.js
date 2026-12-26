import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/engine/rules.js';
import { slate, run, count } from './helpers.js';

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

