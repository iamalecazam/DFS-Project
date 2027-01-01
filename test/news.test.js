import test from 'node:test';
import assert from 'node:assert/strict';
import { applyNews, boosts, cuts, isFresh, starBoosts, thisWeek } from '../src/engine/news.js';
import { importProjections } from '../src/engine/csv.js';

const pool = () => [
  { id: '1', name: 'Chase Brown', team: 'CIN', pos: 'RB', proj: 16, lock: true }, { id: '2', name: 'Samaje Perine', team: 'CIN', pos: 'RB', proj: 4 },
  { id: '3', name: 'Brian Thomas Jr.', team: 'JAC', pos: 'WR', proj: 12 },
];
const brown = { name: 'Chase Brown', team: 'CIN', status: 'OUT', next: ['Samaje Perine'] };

test('news that a player is out excludes them and moves work to the backup', () => {
  const ps = applyNews(pool(), [brown]);
  assert.deepEqual([ps[0].out, ps[0].lock, ps[0].status, ps[1].out], [true, false, 'O', undefined]);
  assert.deepEqual(boosts(ps, brown), [{ id: '2', name: 'Samaje Perine', from: 4, to: 12.8, used: false, gone: ['1'] }]);
  assert.deepEqual(boosts(pool(), brown), []);
});
test('each status is applied once, so the user can overrule it, and a player who is cleared comes back', () => {
  const ps = applyNews(pool(), [brown]), mine = ps.map((p) => (p.id === '1' ? { ...p, out: false } : p));
  assert.equal(applyNews(mine, [brown]), mine);
  assert.equal(applyNews(ps, [{ ...brown, status: 'ACTIVE' }])[0].out, false);
});
test('a player already out in the projections file gets no extra bump for the backup', () => {
  const ps = pool(); ps[0].out = true; ps[0].status = 'O';
  assert.deepEqual(boosts(applyNews(ps, [brown]), brown), []);
});
test('names and teams match across spellings, and questionable players stay in', () => {
  const p = applyNews(pool(), [{ name: 'Brian Thomas', team: 'JAX', status: 'QUESTIONABLE' }])[2];
  assert.deepEqual([p.status, p.out], ['Q', undefined]);
});
test('importing older projections does not bring back a player the news ruled out', () => {
  const r = importProjections('Name,Team,Pos,Proj,Injury\nChase Brown,CIN,RB,16,', applyNews(pool(), [brown]));
  assert.deepEqual([r.players[0].out, r.players[0].status], [true, 'O']);
});
test('news goes stale after three days', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  assert.equal(isFresh({ checkedAt: '2026-12-26T12:00:00Z' }, 'nfl', now), true);
  assert.equal(isFresh({ checkedAt: '2026-12-20T12:00:00Z' }, 'nfl', now), false);
  assert.equal(isFresh(null, 'nfl', now), false);
});
test('a returning player lowers whoever covered, unless the user keeps them', () => {
  const ps = [{ id: 'd', name: 'Jalen Duren', team: 'DET', pos: 'C', elig: ['C'], proj: 24 }, { id: 'r', name: 'Paul Reed', team: 'DET', pos: 'C', elig: ['C'], proj: 29 }, { id: 'x', name: 'Bench Guy', team: 'DET', pos: 'C', elig: ['C'], proj: 2 }];
  const it = { name: 'Jalen Duren', team: 'DET', status: 'ACTIVE', loses: ['Paul Reed', 'Bench Guy'] };
  assert.deepEqual(cuts(ps, it), [{ id: 'r', name: 'Paul Reed', back: 'Jalen Duren', from: 29, to: 23, used: false, kept: false }]);
  const but = (patch, i = 1) => ps.map((p, k) => (k === i ? { ...p, ...patch } : p));
  assert.equal(cuts(but({ kept: 'Jalen Duren' }), it)[0].kept, true);
  assert.deepEqual(cuts(but({ proj: 23, boost: { from: 29 } }), it).map((c) => [c.from, c.to, c.used]), [[29, 23, true]]);
  assert.equal(cuts(but({ proj: 33, boost: { from: 29 } }), it)[0].used, false); // raised earlier while the starter was out
  assert.deepEqual([cuts(but({ out: true }), it), cuts(but({ out: true }, 0), it), cuts(ps, { ...it, status: 'QUESTIONABLE' }), cuts(ps, { ...it, loses: undefined })], [[], [], [], []]);
});
test('remaining NBA stars are raised when stars sit, unless the projection already shows it', () => {
  const now = Date.parse('2026-12-31T00:00:00Z'), at = '2026-12-30T21:00:00Z', mk = (id, name, avg, proj, more) => ({ id, name, team: 'PHI', pos: 'SF', elig: ['SF'], avg, proj, ...more });
  const ps = [mk('e', 'Joel Embiid', 42, 0, { out: true }), mk('l', 'LeBron James', 38, 0, { out: true }), mk('m', 'Tyrese Maxey', 40, 41.5), mk('b', 'Jaylen Brown', 34, 33.5), mk('v', 'VJ Edgecombe', 32, 32), mk('x', 'Bench Guy', 10, 10)];
  const items = [{ name: 'Joel Embiid', team: 'PHI', status: 'OUT', at }, { name: 'LeBron James', team: 'PHI', status: 'OUT', at }], but = (id, patch) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p));
  assert.deepEqual(starBoosts(ps, items, now).map((b) => [b.id, b.from, b.to, b.used]), [['m', 41.5, 46, false], ['b', 33.5, 39.1, false]]);
  assert.deepEqual(starBoosts(ps, items, now)[0].gone, ['Joel Embiid', 'LeBron James']);
  assert.deepEqual(starBoosts(but('m', { proj: 47 }), items, now).map((b) => b.id), ['b']); // already projected for it
  assert.deepEqual(starBoosts(but('b', { proj: 29 }), items, now).map((b) => b.id), ['m']); // limited minutes
  assert.deepEqual(starBoosts(but('m', { proj: 46, boost: { from: 41.5, star: true } }), items, now)[0], { id: 'm', name: 'Tyrese Maxey', gone: ['Joel Embiid', 'LeBron James'], from: 41.5, to: 46, used: true });
  assert.deepEqual(starBoosts(ps, items.map((i) => ({ ...i, at: '2026-12-10T00:00:00Z' })), now), []); // averages already show a long absence
  assert.deepEqual(starBoosts(ps, items.map((i) => ({ ...i, status: 'QUESTIONABLE' })), now), []);
});
test('a player ruled out last week is only questionable for this week, and long-term statuses stay', () => {
  const now = Date.parse('2026-12-31T15:00:00Z'), items = [brown, { ...brown, name: 'Samaje Perine', status: 'IR' }], monday = { checkedAt: '2026-12-29T00:09:46Z', items };
  assert.deepEqual(thisWeek(monday, 'nfl', now).items.map((i) => i.status), ['QUESTIONABLE', 'IR']);
  const back = applyNews(applyNews(pool(), [brown]), thisWeek(monday, 'nfl', now).items);
  assert.deepEqual([back[0].out, back[0].status, back[1].out], [false, 'Q', true]);
  const wednesday = { checkedAt: '2026-12-30T20:00:00Z', items };
  assert.equal(thisWeek(wednesday, 'nfl', now), wednesday);
  for (const at of ['2026-12-28T17:00:00Z', '2026-12-29T03:00:00Z']) assert.equal(thisWeek({ checkedAt: '2026-12-27T16:00:00Z', items }, 'nfl', Date.parse(at)).lastWeek, undefined); // still the same week through Monday night
  assert.equal(thisWeek({ checkedAt: '2026-12-29T00:09:46Z', items }, 'nfl', Date.parse('2026-12-29T14:00:00Z')).lastWeek, true);
  assert.equal(thisWeek(monday, 'nba', now), monday);
});
test('a player the news took out comes back when a newer check no longer lists them', () => {
  const ps = applyNews(pool(), [brown]), other = [{ name: 'Someone Else', team: 'CIN', status: 'OUT' }];
  assert.deepEqual([applyNews(ps, other)[0].out, applyNews(ps, other)[0].status], [false, '']);
  assert.equal(applyNews(ps, [])[0].out, true); // an empty check says nothing
  const mine = pool(); mine[0].out = true; mine[0].status = 'O';
  assert.equal(applyNews(applyNews(mine, [brown]), other)[0].out, true); // the projections had them out as well
});
