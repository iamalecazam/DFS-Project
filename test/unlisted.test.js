import test from 'node:test';
import assert from 'node:assert/strict';
import { importSalaries, importProjections, importSlate, carryOver } from '../src/engine/csv.js';

const P = [['Ann Ace', 'QB', 18], ['Bo Bell', 'WR', 14], ['Cy Cole', 'WR', 9], ['Di Dunn', 'WR', 4], ['Ed East', 'WR', 3], ['Flo Fox', 'WR', 2], ['Gus Gray', 'WR', 6], ['Kit King', 'K', 8]];
const list = () => ['Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator', ...['AAA', 'BBB'].flatMap((t, a) => P.map(([n, pos, v], i) => `1-${a}${i},${pos},x,${n} ${t},x,${v},9,${5000 + i * 100},AAA@BBB,${t},${a ? 'AAA' : 'BBB'},`))].join('\n');
const file = (skip = () => false) => ['first_name,last_name,position,injury_status,team,opp,salary,ppg_projection,L5_fppg_avg,szn_fppg_avg,site', ...['AAA', 'BBB'].flatMap((t, a) => P.filter(([n, pos]) => !skip(n, t, pos)).map(([n, pos, v]) => `${n.split(' ')[0]},${n.split(' ')[1]} ${t},${pos},,${t},${a ? 'AAA' : 'BBB'},${5000 + P.findIndex((x) => x[0] === n) * 100},${v + 0.7},${v},${v},fanduel`))].join('\n');
const proj = (ps, n) => ps.find((p) => p.name === n).proj;

test('a full projections file sets a player it leaves out to zero, in either loading order', () => {
  const text = file((n, t) => n === 'Gus Gray' && t === 'AAA');
  const r = importProjections(text, importSalaries(list()).players);
  assert.deepEqual([r.matched, r.dropped, proj(r.players, 'Gus Gray AAA'), proj(r.players, 'Gus Gray BBB')], [15, ['Gus Gray AAA'], 0, 6.7]);
  const c = carryOver(importSlate(text).players, importSalaries(list()).players);
  assert.deepEqual([c.dropped, proj(c.players, 'Gus Gray AAA'), proj(c.players, 'Ann Ace AAA')], [['Gus Gray AAA'], 0, 18.7]);
});
test('a short file, a missing position or a missing team leaves season averages alone', () => {
  const run = (skip) => importProjections(file(skip), importSalaries(list()).players);
  assert.deepEqual(run((n) => !/Ann|Bo |Cy/.test(n)).dropped, []);
  assert.deepEqual(run((n, t, pos) => pos === 'K').dropped, []);
  assert.deepEqual(run((n, t) => t === 'BBB').dropped, []);
});
test('a projection the user typed is not overwritten', () => {
  const ps = importSalaries(list()).players.map((p) => (p.name === 'Gus Gray AAA' ? { ...p, proj: 7 } : p));
  assert.equal(proj(importProjections(file((n) => n === 'Gus Gray'), ps).players, 'Gus Gray AAA'), 7);
});
