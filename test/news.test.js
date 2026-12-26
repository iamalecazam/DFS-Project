import test from 'node:test';
import assert from 'node:assert/strict';
import { applyNews, boosts, isFresh } from '../src/engine/news.js';
import { importProjections } from '../src/engine/csv.js';

const pool = () => [
  { id: '1', name: 'Chase Brown', team: 'CIN', pos: 'RB', proj: 16, lock: true }, { id: '2', name: 'Samaje Perine', team: 'CIN', pos: 'RB', proj: 4 },
  { id: '3', name: 'Brian Thomas Jr.', team: 'JAC', pos: 'WR', proj: 12 },
];
const brown = { name: 'Chase Brown', team: 'CIN', status: 'OUT', next: ['Samaje Perine'] };

test('news that a player is out excludes them and moves work to the backup', () => {
  const ps = applyNews(pool(), [brown]);
  assert.deepEqual([ps[0].out, ps[0].lock, ps[0].status, ps[1].out], [true, false, 'O', undefined]);
  assert.deepEqual(boosts(ps, brown), [{ id: '2', name: 'Samaje Perine', from: 4, to: 12.8, used: false }]);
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
