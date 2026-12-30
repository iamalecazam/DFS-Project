import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, PRESETS, presetsFor, captainSalary } from '../src/engine/rules.js';
import { auditLineup } from '../src/engine/audit.js';
import { run, count } from './helpers.js';

export function legality(k) {
  for (const [mode, name] of [['cash', 'spread'], ['gpp', 'mid']]) {
    test(`${k} ${mode} classic lineups are legal and follow the rules`, async () => {
      const s = PRESETS[mode][name], { lineups, notes, by } = await run(k, 'classic', s);
      assert.equal(lineups.length, s.count, notes.join());
      for (const l of lineups) {
        const ps = l.slots.map((q) => by.get(q.id));
        assert.equal(new Set(l.ids).size, 9);
        l.slots.forEach((q, i) => assert.ok(q.slot === 'FLEX' ? ['RB', 'WR', 'TE'].includes(ps[i].pos) : ps[i].pos === (q.slot === 'DEF' ? 'DST' : q.slot)));
        const sal = ps.reduce((a, p) => a + p.salary, 0);
        assert.equal(sal, l.salary);
        assert.ok(sal <= SITES[k].cap && sal >= SITES[k].cap - s.leave);
        for (const p of ps) assert.ok(count(ps, (x) => x.team === p.team) <= SITES[k].classic.maxPerTeam);
        assert.ok(new Set(ps.map((p) => p.game)).size >= 2);
        assert.deepEqual(auditLineup(l, by, SITES[k], 'classic', s), []);
        const qb = ps[0], d = ps[8];
        assert.equal(count(ps, (p) => p.team === d.opp && p.pos !== 'DST'), 0);
        assert.ok(count(ps, (p) => p.team === qb.team && ['WR', 'TE'].includes(p.pos)) >= s.stack);
        assert.ok(count(ps, (p) => p.team === qb.opp && ['RB', 'WR', 'TE'].includes(p.pos)) >= s.bring);
      }
      lineups.forEach((a, i) => lineups.slice(i + 1).forEach((b) => assert.ok(count(a.ids, (x) => b.ids.includes(x)) <= 9 - s.uniques)));
      if (s.count > 1) for (const id of by.keys()) assert.ok(count(lineups, (l) => l.ids.includes(id)) <= Math.floor((s.count * s.maxExp) / 100));
    });
  }
  test(`${k} showdown lineups are legal`, async () => {
    const { lineups, by, notes } = await run(k, 'showdown', presetsFor('gpp', 'showdown').mid);
    assert.equal(lineups.length, 25, notes.join());
    for (const l of lineups) {
      const ps = l.slots.map((q) => by.get(q.id));
      assert.equal(new Set(l.ids).size, 6);
      assert.equal(l.salary, ps.reduce((a, p, i) => a + (i ? p.salary : captainSalary(p.salary)), 0));
      assert.ok(l.salary <= SITES[k].cap);
      assert.equal(new Set(ps.map((p) => p.team)).size, 2);
    }
  });
}
