import test from 'node:test';
import assert from 'node:assert/strict';
import { readOwnership, applyOwnership, importProjections, carryOver } from '../src/engine/csv.js';
import { siteOf } from '../src/engine/rules.js';
import { derive, rng } from '../src/engine/stats.js';
import { sampleSlate } from '../src/engine/sample.js';
import { buildField } from '../src/engine/contest.js';

// Invented numbers in the layout of a STAT-API single-game ownership file.
const HEAD = 'slate_id,group,kind,entry_type,size_tier,contest_id,contest_name,player_id,name,team,position,captain_salary,flex_salary,captain_pct,flex_pct,total_pct';
const C = [['cash:2', 'cash', '', '2', 1, 'Head to Head'], ['cash:101-1k', 'cash', '', '101-1k', 2, 'Double Up'], ['gpp:s', 'gpp', 'single_entry', '1k-10k', 3, 'Squib (Single Entry)'],
  ['gpp:a', 'gpp', 'multi_entry', '1k-10k', 4, 'Snap (25 Entries Max)'], ['gpp:b', 'gpp', 'multi_entry', '10k-100k', 5, 'Punt (150 Entries Max)']];
const file = (ps) => [HEAD, ...C.flatMap(([g, k, e, t, id, n]) => ps.map((p, i) => [9, g, k, e, t, id, n, i, p.name, p.team, p.pos === 'DST' ? 'D' : p.pos, p.salary * 1.5, p.salary, p.m ?? id, 10, (p.m ?? id) + 10].join(',')))].join('\n');

test('contest ownership uses the contest closest to the build', () => {
  const f = file([{ name: 'A Bee', team: 'CIN', pos: 'QB', salary: 9000 }]);
  assert.deepEqual(['cash', 'single', 'mid', 'mass'].map((g) => { const r = readOwnership(f, g); return [r.contest, r.type, r.recs.length, r.recs[0].own, r.recs[0].mvp]; }),
    [['Double Up', 'showdown', 1, 12, 2], ['Squib (Single Entry)', 'showdown', 1, 13, 3], ['Snap (25 Entries Max)', 'showdown', 1, 14, 4], ['Punt (150 Entries Max)', 'showdown', 1, 15, 5]]);
  assert.equal(readOwnership('Name,Proj,Own\nA Bee,20,5', 'mass'), null);
});
test('a main slate file with empty captain columns is not taken for a single game', () => {
  const ps = [{ name: 'A Bee', team: 'DAL', pos: 'SF', salary: 9000 }], blank = file(ps).split('\n').map((l, i) => { if (!i) return l; const c = l.split(','); c[11] = ''; c[13] = ''; return c.join(','); });
  const total = readOwnership(blank.join('\n'), 'mass'), flex = readOwnership(blank.map((l, i) => (i ? l.replace(/[^,]*$/, '') : l)).join('\n'), 'mass');
  assert.deepEqual([total, flex].map((r) => [r.type, r.recs[0].own, r.recs[0].mvp, r.recs[0].salary]), [['classic', 15, null, 9000], ['classic', 10, null, 9000]]);
  const plain = readOwnership('contest_id,contest_name,name,team,position,salary,ownership_pct\n5,Punt (150 Entries Max),A Bee,DAL,SF/PF,9000,31.5', 'mass');
  assert.deepEqual([plain.type, plain.recs[0].own, plain.recs[0].salary], ['classic', 31.5, 9000]);
});
test('ownership leaves projections alone, matches defenses by team and shows when salaries differ', () => {
  const ps = [{ id: '1', name: 'A Bee Jr.', team: 'CIN', pos: 'QB', salary: 9000, proj: 20 }, { id: '2', name: 'Bengals', team: 'CIN', pos: 'DST', salary: 5000, proj: 7 }, { id: '3', name: 'C Dee', team: 'BAL', pos: 'WR', salary: 4000, proj: 5, own: 3 }];
  const f = readOwnership(file([{ name: 'A Bee', team: 'CIN', pos: 'QB', salary: 9000 }, { name: 'Cincinnati Bengals', team: 'CIN', pos: 'DST', salary: 5100 }]), 'mass');
  const r = applyOwnership(f, ps);
  assert.deepEqual([r.matched, r.priced, r.players.map((p) => [p.proj, p.own, p.mvp])], [2, 1, [[20, 15, 5], [7, 15, 5], [5, 3, undefined]]]);
  assert.deepEqual(importProjections('Name,Proj\nA Bee,25', r.players).players.slice(0, 1).map((p) => [p.proj, p.own, p.mvp]), [[25, 15, 5]]);
  assert.equal(carryOver(r.players, ps, true).players[0].mvp, 5);
});
test('known captain ownership shapes the simulated field', () => {
  const site = siteOf('nfl', 'fd'), raw = sampleSlate('fd', 'showdown'), base = derive(raw, site, 'showdown');
  const star = base.filter((p) => p.proj >= 5).sort((a, b) => a.proj - b.proj)[0];
  const share = (ps) => { const pool = ps.filter((p) => !p.out && p.proj >= 2), f = buildField(pool, site, 'showdown', 1000, rng(3)); return f.filter((l) => pool[l[0]].id === star.id).length / f.length; };
  const had = share(base), now = share(derive(raw.map((p) => { const o = base.find((b) => b.id === p.id).ownV; return { ...p, own: p.id === star.id ? Math.max(60, o) : o, mvp: p.id === star.id ? 50 : 50 / (raw.length - 1) }; }), site, 'showdown'));
  assert.ok(now > 0.3 && now > had + 0.15, `${had} ${now}`);
});
