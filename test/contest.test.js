import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, PRESETS } from '../src/engine/rules.js';
import { outcomeModel, rng } from '../src/engine/stats.js';
import { simulate, payouts, buildField, CONTESTS } from '../src/engine/contest.js';
import { slate, run } from './helpers.js';

test('simulated outcomes keep each mean and correlate in the expected direction', () => {
  const ps = slate('dk', 'classic').filter((p) => p.game === 'BUF@KC'), m = outcomeModel(ps, rng(5)), N = 20000;
  const pick = [ps.findIndex((p) => p.pos === 'QB' && p.team === 'BUF'), ps.findIndex((p) => p.pos === 'WR' && p.team === 'BUF'), ps.findIndex((p) => p.pos === 'DST' && p.team === 'KC'), ps.findIndex((p) => p.pos === 'WR' && p.team === 'KC')];
  const z = [], sum = ps.map(() => 0);
  for (let i = 0; i < N; i++) { const d = m.draw(); z.push(pick.map((j) => d[j])); ps.forEach((_, j) => { sum[j] += m.points(j, d[j]); }); }
  const corr = (a, b) => z.reduce((t, r) => t + r[a] * r[b], 0) / N;
  ps.forEach((p, j) => assert.ok(Math.abs(sum[j] / N / p.proj - 1) < 0.03));
  assert.ok(corr(0, 1) > 0.33 && corr(0, 1) < 0.47);
  assert.ok(corr(0, 3) > 0.05);
  assert.ok(corr(0, 2) < -0.3);
});

test('payouts add up, and the field simulation is consistent', async () => {
  const pay = payouts(CONTESTS.mass, 8000);
  assert.ok(Math.abs(pay.reduce((a, b) => a + b, 0) - 8000 * 0.84) < 1);
  assert.ok(pay.every((x, i) => !i || x <= pay[i - 1]));
  const { lineups, players } = await run('dk', 'classic', PRESETS.gpp.mid);
  for (const contest of ['mid', 'double', 'h2h']) {
    const r = simulate({ site: SITES.dk, type: 'classic', players, lineups, contest, size: 500, sims: 400 });
    assert.equal(r.lineups.length, 25);
    r.lineups.forEach((l) => assert.ok(l.win <= l.cash + 1e-9 && l.cash <= 100 && l.p10 < l.p50 && l.p50 < l.p90));
  }
});

test('an average field entry loses the rake', () => {
  // Enter field-like lineups: ROI must be close to -rake, or the simulator is biased.
  const players = slate('dk', 'classic'), ids = players.filter((p) => p.proj >= 2 && !p.out);
    const f = buildField(ids, SITES.dk, 'classic', 300, rng(99));
    assert.ok(new Set(f.map(String)).size > 290);
    const lineups = f.map((l, i) => ({ key: String(i), ids: l.map((j) => ids[j].id), slots: l.map((j) => ({ id: ids[j].id })) }));
    const r = simulate({ site: SITES.dk, type: 'classic', players, lineups, contest: 'double', size: 1000, sims: 1500 });
    assert.ok(Math.abs(r.roi + 10) < 5, `roi ${r.roi}`);
});

