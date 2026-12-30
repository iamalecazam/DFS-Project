import test from 'node:test';
import assert from 'node:assert/strict';
import { importSalaries, importProjections, carryOver } from '../src/engine/csv.js';

const fd = (st = {}) => importSalaries(['Id,Position,Nickname,FPPG,Salary,Game,Team,Opponent,Injury Indicator',
  ...['Ann Ace', 'Bob Base', 'Cy Cole', 'Di Dunn'].map((n, i) => `1-${i},${i < 2 ? 'PG' : 'C'},${n},30,6000,AAA@BBB,${i % 2 ? 'BBB' : 'AAA'},${i % 2 ? 'AAA' : 'BBB'},${st[n] ?? ''}`)].join('\n')).players;
const dff = (st = {}) => ['first_name,last_name,position,injury_status,team,opp,salary,L5_fppg_avg,ppg_projection',
  ...['Ann Ace', 'Bob Base', 'Cy Cole', 'Di Dunn'].map((n, i) => `${n.replace(' ', ',')},PG,${st[n] ?? ''},${i % 2 ? 'BBB' : 'AAA'},${i % 2 ? 'AAA' : 'BBB'},6000,30,${st[n] === 'O' ? 0 : 31}`)].join('\n');
const get = (ps, n) => { const p = ps.find((x) => x.name === n); return [p.status || '', !!p.out]; };
const reload = (from, st) => carryOver(from, fd(st), true).players;

test('reloading the site list keeps players the projections marked out', () => {
  let ps = importProjections(dff({ 'Ann Ace': 'O', 'Bob Base': 'Q' }), fd()).players;
  ps = reload(reload(ps));
  assert.deepEqual(get(ps, 'Ann Ace'), ['O', true]);
  assert.deepEqual(get(ps, 'Bob Base'), ['Q', false]);
  assert.deepEqual(get(reload(ps, { 'Ann Ace': 'Q' }), 'Ann Ace'), ['O', true]);
  assert.deepEqual(get(importProjections(dff(), ps).players, 'Ann Ace'), ['', false]); // newer projections clear it
});
test('the site list still rules a player out, and clears one it had listed out', () => {
  assert.deepEqual(get(reload(importProjections(dff(), fd()).players, { 'Cy Cole': 'O' }), 'Cy Cole'), ['O', true]);
  const out = importProjections(dff({ 'Di Dunn': 'O' }), fd({ 'Di Dunn': 'O' })).players;
  assert.deepEqual(get(reload(out), 'Di Dunn'), ['', false]);
});
test('slates saved before this change keep players out too, and manual choices stay', () => {
  const old = importProjections(dff({ 'Ann Ace': 'O' }), fd()).players.map(({ listed, ...p }) => p);
  assert.deepEqual(get(reload(old), 'Ann Ace'), ['O', true]);
  const mine = fd().map((p) => (p.name === 'Cy Cole' ? { ...p, out: true } : p));
  assert.deepEqual(get(reload(mine), 'Cy Cole'), ['', true]);
  const kept = importProjections(dff({ 'Ann Ace': 'O' }), fd()).players.map((p) => (p.name === 'Ann Ace' ? { ...p, out: false } : p));
  assert.deepEqual(get(reload(kept), 'Ann Ace'), ['O', false]);
});
test('blank projections do not hide a Questionable tag from the site', () => {
  const ps = importProjections(dff(), fd({ 'Bob Base': 'Q' })).players;
  assert.deepEqual(get(ps, 'Bob Base'), ['Q', false]);
  assert.deepEqual(get(reload(ps), 'Bob Base'), ['', false]); // the site dropped it
});
