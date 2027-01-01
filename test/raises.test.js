import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, presetsFor } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { optimize } from '../src/engine/optimizer.js';
import { sampleSlate } from '../src/engine/sample.js';
import { applyNews, autoRaises, boosts, raiseBy, raises } from '../src/engine/news.js';
import { importProjections, carryOver } from '../src/engine/csv.js';
import { lateSwap, lineupCounts } from '../src/engine/lateswap.js';
import { highs } from './helpers.js';

const P = (id, name, proj, more = {}) => ({ id, name, team: 'NO', opp: 'LAL', game: 'LAL@NO', elig: ['SF'], pos: 'SF', salary: 3600, proj, start: 0, ...more });
const team = () => [P('1', 'Michael Porter', 30), P('2', 'Herbert Jones', 20), P('3', 'Bennedict Mathurin', 8.3), P('4', 'Trendon Watford', 12.7), P('5', 'Jeremiah Fears', 30.7)];
const out = (name, ...next) => ({ name, team: 'NOP', status: 'OUT', next }), porter = out('Michael Porter Jr.', 'Bennedict Mathurin', 'Trendon Watford'), jones = out('Herbert Jones', 'Trendon Watford', 'Bennedict Mathurin');
const to = (ps, items) => Object.fromEntries(raises(ps, items).map((r) => [r.name, r.to]));
const use = (ps, items) => { const up = new Map(autoRaises(ps, items).map((r) => [r.id, r])); return ps.map((p) => (up.has(p.id) ? { ...p, ...raiseBy(up.get(p.id)) } : p)); };

test('a teammate who covers for two missing players gains from both', () => {
  const one = applyNews(team(), [porter]), two = applyNews(team(), [porter, jones]);
  assert.deepEqual(to(one, [porter]), { 'Bennedict Mathurin': 15.8, 'Trendon Watford': 14.5 }); // 25% of 30; half of 12% of 30, since he already plays a regular role
  assert.deepEqual(to(two, [porter, jones]), { 'Bennedict Mathurin': 18.3, 'Trendon Watford': 16.9 });
  assert.deepEqual(boosts(two, porter, raises(two, [porter, jones])).map((b) => [b.name, b.to, b.used]), [['Bennedict Mathurin', 18.3, false], ['Trendon Watford', 16.9, false]]);
  assert.deepEqual(to(applyNews(team().map((p) => (p.id === '1' ? { ...p, proj: 0, out: true, status: 'O' } : p)), [porter]), [porter]), {}); // the projections already had Porter out
  assert.deepEqual(raises(two, [porter, porter]), raises(two, [porter]));
});

test('automatic raises leave typed, undone, lowered and locked players alone', () => {
  const ps = applyNews(team(), [porter, jones]), names = (x, lock) => autoRaises(x, [porter, jones], lock).map((r) => r.name);
  const mathurin = (patch) => ps.map((p) => (p.id === '3' ? { ...p, ...patch } : p));
  assert.deepEqual(names(ps), ['Bennedict Mathurin', 'Trendon Watford']);
  assert.deepEqual(names(mathurin({ fixed: true })), ['Trendon Watford']);
  assert.deepEqual(names(mathurin({ proj: 6, boost: { from: 8.3 } })), ['Trendon Watford']);
  assert.deepEqual(names(ps, (p) => p.id === '4'), ['Bennedict Mathurin']);
  assert.deepEqual(names(use(ps, [porter, jones])), []); // once is enough
  const first = use(applyNews(team(), [porter]), [porter]); // Jones is ruled out later: the raise grows from the original number
  assert.deepEqual(autoRaises(applyNews(first, [porter, jones]), [porter, jones]).map((r) => [r.name, r.from, r.to]), [['Bennedict Mathurin', 8.3, 18.3], ['Trendon Watford', 12.7, 16.9]]);
  // A typed number survives loading the site's file again, and new projections start over.
  const typed = mathurin({ proj: 14, fixed: true });
  assert.equal(carryOver(typed, team(), true).players[2].fixed, true);
  assert.equal(importProjections('Name,Team,Pos,Proj\nBennedict Mathurin,NO,SF,11', typed).players[2].fixed, false);
});

test('the raise goes away when the missing player is back', () => {
  const up = use(applyNews(team(), [porter, jones]), [porter, jones]), back = applyNews(up, [{ ...porter, status: 'ACTIVE' }, jones]);
  assert.deepEqual([up[2].proj, back[2].proj, back[2].boost, back[0].out], [18.3, 8.3, null, false]);
  assert.deepEqual(autoRaises(back, [{ ...porter, status: 'ACTIVE' }, jones]).map((r) => [r.name, r.to]), [['Trendon Watford', 15.1], ['Bennedict Mathurin', 10.8]]);
  assert.equal(applyNews(up, [porter, jones]), up);
});

test('a late swap uses the raised teammate, and the counts for the news add up', async () => {
  const site = siteOf('nba', 'fd'), s = { ...presetsFor('gpp', 'classic', 'nba').mid, count: 6, maxExp: 100 }, now = Date.UTC(2026, 11, 31, 19, 40);
  const base = sampleSlate('fd', 'classic', 'nba').map((p) => ({ ...p, start: Date.UTC(2026, 11, 31, 20) }));
  const built = await optimize({ highs, site, type: 'classic', players: derive(base, site, 'classic'), s });
  const gone = built.lineups[0].ids.map((id) => base.find((p) => p.id === id)).filter((p) => p.proj > 15).sort((a, b) => b.salary - a.salary)[0];
  const used = new Set(built.lineups.flatMap((l) => l.ids)), sub = base.filter((p) => p.team === gone.team && !used.has(p.id) && p.proj < 20 && p.salary <= gone.salary && p.elig.some((e) => gone.elig.includes(e))).sort((a, b) => a.proj - b.proj)[0];
  const items = [{ name: gone.name, team: gone.team, status: 'OUT', next: [sub.name] }], ruled = applyNews(base.map((p) => (p.id === sub.id ? { ...p, proj: 11 } : p.id === gone.id ? { ...p, proj: 200 } : p)), items); // an extreme star makes the raise decisive
  const run = (ps) => lateSwap({ highs, site, type: 'classic', players: derive(ps, site, 'classic'), s, lineups: built.lineups, now }), count = (r) => r.lineups.filter((l) => l.ids.includes(sub.id)).length;
  const plain = await run(ruled), raised = await run(use(ruled, items));
  assert.deepEqual([count(plain), count(raised) > 0], [0, true]);
  const c = lineupCounts(raised.lineups, new Map(ruled.map((p) => [p.id, p])), { sport: 'nba', site: 'FanDuel', type: 'classic', entered: true }, 5 * 36e5);
  assert.deepEqual([c.total, c.slate, c.lastStart], [6, 'main slate', '2027-01-01T01:00:00.000Z']);
  assert.equal(c.players.reduce((a, p) => a + p.n, 0), 6 * 9);
  assert.equal(c.players.find((p) => p.name === sub.name).n, count(raised));
  assert.deepEqual(Object.keys(c.players[0]), ['name', 'team', 'n']);
});
