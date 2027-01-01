import test from 'node:test';
import assert from 'node:assert/strict';
import { applyFeed, ownFrom, pickOwn, playersFrom, slateNo } from '../src/engine/feed.js';
import { applyNews, autoRaises } from '../src/engine/news.js';
import { carryOver, exportUpload, importSalaries, onlyAverages } from '../src/engine/csv.js';
import { siteOf } from '../src/engine/rules.js';

// Invented players. Columns: id, name, positions, team, salary, status, injury, average, projection, floor, ceiling, cash, single, mid, mass.
const row = (n, name, pos, team, salary, status, avg, proj, own = [10, 11, 12, 13]) => [`900-${n}`, name, pos, team, salary, status, status && 'ankle', avg, proj, proj * 0.7, proj * 1.3, ...own];
const doc = (rows, more = {}) => ({ site: 'fd', sport: 'nba', type: 'classic', slate: '900', name: 'Main', asOf: '2027-01-01T20:00:00Z', start: '2027-01-02T00:30:00Z',
  games: [{ away: 'NYK', home: 'PHX', start: '2027-01-02T00:30:00Z' }, { away: 'DAL', home: 'HOU', start: '2027-01-02T01:30:00Z' }],
  teams: { NYK: [110, null], PHX: [112.5, null], DAL: [103, null], HOU: [116.5, null] }, own: { cash: 'A', single: 'B', mid: 'C', mass: 'D' }, players: rows, ...more });
const rows = [row(1, 'Lúka Kesslér', 'PG/SG', 'NYK', 9000, '', 40, 44), row(2, 'Ben Ode', 'PF', 'NYK', 5000, '', 20, 22), row(3, 'Cal Reed', 'C', 'PHX', 7000, 'O', 33, 0, [0, 0, 0, 0]), row(4, 'Dan Poe', 'SF', 'HOU', 6000, 'Q', 30, 31)];
const noon = Date.UTC(2027, 0, 1, 15), load = (d = doc(rows)) => applyFeed(playersFrom(d), d, true, noon);

test('a slate loads with FanDuel IDs, names, games, start times, projections and injuries', () => {
  const ps = load(), [a, , c, q] = ps;
  assert.equal(slateNo(ps), '900');
  assert.deepEqual([a.name, a.elig, a.team, a.opp, a.game], ['Luka Kessler', ['PG', 'SG'], 'NY', 'PHO', 'NY@PHO']);
  assert.deepEqual([a.proj, a.ceil, a.implied, a.total, a.start], [44, 44 * 1.3, 110, 222.5, Date.UTC(2027, 0, 1, 19, 30)]);
  assert.deepEqual([c.out, c.status, c.proj, q.out, q.status], [true, 'O', 0, false, 'Q']);
  assert.equal(onlyAverages(ps), false);
  assert.match(exportUpload([{ slots: [{ id: '900-1' }], ids: ['900-1'] }], ps, 'fd', siteOf('nba', 'fd'), 'classic'), /900-1:Luka Kessler/);
});

test('ownership follows the contest type, falls back on small slates, and never replaces a typed number', () => {
  const ps = load();
  assert.deepEqual(['cash', 'single', 'mid', 'mass'].map((g) => pickOwn(ps, g)[0].own), [10, 11, 12, 13]);
  assert.equal(pickOwn(ps.map((p) => ({ ...p, own: 50 })), 'mass')[0].own, 50);
  const d = doc([row(1, 'A B', 'PG', 'NYK', 9000, '', 40, 44, [7, 8])], { own: { cash: 'A', single: 'B' } });
  assert.equal(ownFrom(load(d)[0].owns, 'mass'), 'single');
  assert.equal(pickOwn(load(d), 'mass')[0].own, 8);
  const one = doc([row(1, 'A B', 'PG', 'NYK', 9000, '', 40, 44, [[60, 20]])], { type: 'showdown', own: { mass: 'D' } }), p = pickOwn(load(one), 'mass')[0];
  assert.deepEqual([p.own, p.mvp], [60, 20]);
  const plain = [{ id: 'x', own: null }];
  assert.equal(pickOwn(plain, 'mass'), plain);
});

test('an update keeps typed projections, locks, limits and started games', () => {
  const ps = load().map((p, i) => (i === 0 ? { ...p, proj: 50, fixed: true, lock: true, maxExp: 40 } : p));
  const next = doc([row(1, 'Lúka Kesslér', 'PG/SG', 'NYK', 9000, '', 40, 41), row(2, 'Ben Ode', 'PF', 'NYK', 5000, '', 20, 27), rows[2], row(4, 'Dan Poe', 'SF', 'HOU', 6000, 'O', 30, 0)], { asOf: '2027-01-01T21:00:00Z' });
  const up = applyFeed(ps, next, false, noon);
  assert.deepEqual([up[0].proj, up[0].lock, up[0].maxExp, up[1].proj, up[3].out, up[3].status], [50, true, 40, 27, true, 'O']);
  const late = applyFeed(ps, next, false, Date.UTC(2027, 0, 1, 20)); // the 7:30 game has started, the 8:30 game has not
  assert.deepEqual([late[1].proj, late[3].out], [22, true]);
});

test('injuries apply once, so a player put back in stays in, and clearing works both ways', () => {
  const ps = load(), back = ps.map((p) => (p.id === '900-3' ? { ...p, out: false } : p));
  assert.equal(applyFeed(back, doc(rows), false, noon)[2].out, false);
  const healthy = doc(rows.map((r) => (r[0] === '900-3' ? row(3, 'Cal Reed', 'C', 'PHX', 7000, '', 33, 34) : r)));
  const well = applyFeed(ps, healthy, false, noon)[2];
  assert.deepEqual([well.out, well.status, well.proj], [false, '', 34]);
});

test('news that beats the projections keeps the player out and keeps raises, until the projections catch up', () => {
  const item = { name: 'Luka Kessler', team: 'NYK', status: 'OUT', next: ['Ben Ode'], at: '2027-01-01T20:30:00Z' };
  let ps = applyNews(load(), [item]);
  assert.deepEqual([ps[0].out, ps[0].newsOut], [true, true]);
  const [r] = autoRaises(ps, [item]);
  assert.equal(r.name, 'Ben Ode');
  ps = ps.map((p) => (p.id === r.id ? { ...p, proj: r.to, boost: { from: r.from, for: ['900-1'] } } : p));
  const behind = applyFeed(ps, doc(rows, { asOf: '2027-01-01T21:00:00Z' }), false, noon);
  assert.deepEqual([behind[0].out, behind[1].proj], [true, r.to]);
  const caught = applyFeed(behind, doc([row(1, 'Lúka Kesslér', 'PG/SG', 'NYK', 9000, 'O', 40, 0), row(2, 'Ben Ode', 'PF', 'NYK', 5000, '', 20, 33), ...rows.slice(2)]), false, noon);
  assert.deepEqual([caught[0].out, caught[0].newsOut, caught[1].proj, caught[1].boost], [true, false, 33, null]);
  assert.deepEqual(autoRaises(applyNews(caught, [item]), [item]), []); // not counted twice
});

test("FanDuel's own file gets the same slate's projections, and keeps them when loaded again", () => {
  const file = `Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator,Injury Details,Tier,,,Roster Position\n${[['1', 'PG/SG', 'Luka Kessler', 9000, 'NY@PHO', 'NY', 'PHO', 40], ['2', 'PF', 'Ben Ode', 5000, 'NY@PHO', 'NY', 'PHO', 20], ['3', 'C', 'Cal Reed', 7000, 'NY@PHO', 'PHO', 'NY', 33], ['4', 'SF', 'Dan Poe', 6000, 'DAL@HOU', 'HOU', 'DAL', 30]].map(([n, pos, name, sal, g, t, o, avg]) => `900-${n},${pos},,${name},,${avg},20,${sal},${g},${t},${o},,,,,,${pos}`).join('\n')}\n`;
  const r = importSalaries(file), linked = applyFeed(r.players, doc(rows), true, noon);
  assert.deepEqual(linked.map((p) => p.proj), [44, 22, 0, 31]);
  assert.equal(linked[2].out, true);
  const again = carryOver(linked, r.players, true).players;
  assert.deepEqual(again.map((p) => [p.proj, p.owns.mass, p.feed]), linked.map((p) => [p.proj, p.owns.mass, p.feed]));
});
