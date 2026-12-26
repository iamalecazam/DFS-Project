import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, presetsFor, posOf, slotTakes, captainSalary } from '../src/engine/rules.js';
import { derive, rng } from '../src/engine/stats.js';
import { optimize, optimalRates } from '../src/engine/optimizer.js';
import { auditLineup } from '../src/engine/audit.js';
import { simulate, buildField } from '../src/engine/contest.js';
import { sampleSlate } from '../src/engine/sample.js';
import { importSlate, exportUpload, carryOver } from '../src/engine/csv.js';
import { applyNews, boosts, isFresh } from '../src/engine/news.js';
import { highs, count } from './helpers.js';

const slate = (k, type) => derive(sampleSlate(k, type, 'nba'), siteOf('nba', k), type);
const run = async (k, type, s, players = slate(k, type)) => ({ ...(await optimize({ highs, site: siteOf('nba', k), type, players, s })), players, by: new Map(players.map((p) => [p.id, p])) });
// Plain backtracking, independent of the solver's position rules.
const fits = (ps, slots, i = 0, used = 0) => i === slots.length || ps.some((p, k) => !((used >> k) & 1) && posOf(p).some((q) => slotTakes(slots[i]).includes(q)) && fits(ps, slots, i + 1, used | (1 << k)));

for (const k of ['dk', 'fd']) {
  const site = siteOf('nba', k), slots = site.classic.slots;
  for (const [mode, name] of [['cash', 'spread'], ['gpp', 'mid']]) {
    test(`${k} NBA ${mode} lineups are legal and follow the rules`, async () => {
      const s = presetsFor(mode, 'classic', 'nba')[name], { lineups, notes, by } = await run(k, 'classic', s);
      assert.equal(lineups.length, s.count, notes.join());
      for (const l of lineups) {
        const ps = l.slots.map((q) => by.get(q.id));
        assert.deepEqual(l.slots.map((q) => q.slot), slots);
        assert.equal(new Set(l.ids).size, slots.length);
        l.slots.forEach((q, i) => assert.ok(ps[i].elig.some((x) => slotTakes(q.slot).includes(x)), `${ps[i].elig} in ${q.slot}`));
        assert.equal(l.salary, ps.reduce((a, p) => a + p.salary, 0));
        assert.ok(l.salary <= site.cap && l.salary >= site.cap - s.leave);
        for (const p of ps) assert.ok(count(ps, (x) => x.team === p.team) <= site.classic.maxPerTeam);
        assert.ok(new Set(ps.map((p) => p.game)).size >= 2);
        assert.deepEqual(auditLineup(l, by, site, 'classic', s), []);
      }
      lineups.forEach((a, i) => lineups.slice(i + 1).forEach((b) => assert.ok(count(a.ids, (x) => b.ids.includes(x)) <= slots.length - s.uniques)));
      if (s.count > 1) for (const id of by.keys()) assert.ok(count(lineups, (l) => l.ids.includes(id)) <= Math.floor((s.count * s.maxExp) / 100));
    });
  }
  test(`${k} NBA solver finds the true best lineup on a small pool`, async () => {
    const all = slate(k, 'classic'), players = all.filter((_, i) => i % 7 === 0).slice(0, 17);
    const s = { ...presetsFor('cash', 'classic', 'nba').h2h, floorW: 0, leave: site.cap, minProj: 0 };
    let best = 0;
    for (let m = 0; m < 1 << players.length; m++) {
      let n = 0; for (let x = m; x; x &= x - 1) n++;
      if (n !== slots.length) continue;
      const ps = players.filter((_, i) => (m >> i) & 1), v = ps.reduce((a, p) => a + p.proj, 0);
      if (v <= best || ps.reduce((a, p) => a + p.salary, 0) > site.cap || new Set(ps.map((p) => p.game)).size < 2) continue;
      if (ps.some((p) => count(ps, (x) => x.team === p.team) > site.classic.maxPerTeam) || !fits(ps, slots)) continue;
      best = v;
    }
    const { lineups } = await run(k, 'classic', s, players);
    assert.ok(best > 0 && Math.abs(lineups[0].proj - best) < 0.1, `${lineups[0]?.proj} vs ${best}`);
  });
  test(`${k} NBA single-game lineups are legal`, async () => {
    const { lineups, by, notes } = await run(k, 'showdown', presetsFor('gpp', 'showdown', 'nba').mid);
    assert.equal(lineups.length, 20, notes.join());
    for (const l of lineups) {
      const ps = l.slots.map((q) => by.get(q.id));
      assert.equal(new Set(l.ids).size, 6);
      assert.equal(l.slots[1].slot, 'UTIL');
      assert.equal(l.salary, ps.reduce((a, p, i) => a + (i ? p.salary : captainSalary(p.salary)), 0));
      assert.ok(l.salary <= site.cap && new Set(ps.map((p) => p.team)).size === 2);
    }
  });
  test(`${k} NBA field is legal and an average entry loses the rake`, () => {
    const players = slate(k, 'classic'), pool = players.filter((p) => p.proj >= 2);
    assert.ok(Math.abs(players.reduce((a, p) => a + p.ownV, 0) - slots.length * 100) < 1);
    const f = buildField(pool, site, 'classic', 300, rng(99));
    assert.equal(f.length, 300);
    f.forEach((l) => { const ps = l.map((i) => pool[i]); assert.ok(fits(ps, slots) && new Set(l).size === slots.length && ps.reduce((a, p) => a + p.salary, 0) <= site.cap); });
    const lineups = f.map((l, i) => ({ key: String(i), ids: l.map((j) => pool[j].id), slots: l.map((j) => ({ id: pool[j].id })) }));
    const r = simulate({ site, type: 'classic', players, lineups, contest: 'double', size: 1000, sims: 1000 });
    assert.ok(Math.abs(r.roi + 10) < 6, `roi ${r.roi}`);
  });
}

test('no legal swap would move a later tip-off to a more flexible slot', async () => {
  const { lineups, by } = await run('dk', 'classic', presetsFor('gpp', 'classic', 'nba').mid);
  const can = (p, slot) => p.elig.some((q) => slotTakes(slot).includes(q));
  for (const l of lineups) for (const a of l.slots) for (const b of l.slots) {
    const x = by.get(a.id), y = by.get(b.id);
    if (slotTakes(a.slot).length > slotTakes(b.slot).length && y.start > x.start) assert.ok(!(can(x, b.slot) && can(y, a.slot)), `${y.name} could take ${a.slot}`);
  }
});

test('NBA optimal rates add up to a full roster', async () => {
  const r = await optimalRates({ highs, site: siteOf('nba', 'fd'), type: 'classic', players: slate('fd', 'classic'), s: presetsFor('gpp', 'classic', 'nba').mid, draws: 10 });
  assert.ok(Math.abs(r.rows.reduce((a, x) => a + x.rate, 0) - 900) < 0.01);
});

test('NBA files are recognised, keep every position, and gain upload IDs', () => {
  const head = 'first_name,last_name,position,injury_status,team,opp,over_under,salary,ppg_projection,ownership_projection,site';
  const rows = ['Devin,Booker,SG,,PHO,DAL,222.5,8500,42.7,,draftkings', 'Cooper,Flagg,PG/SF,,DAL,PHO,222.5,11500,56.7,,draftkings', 'Nikola,Vucevic,C/C,O,CHI,NO,230,7000,0,,draftkings', 'Josh,Giddey,PG,,CHI,NO,230,8000,40,,draftkings'];
  const a = importSlate([head, ...rows].join('\n'));
  assert.deepEqual([a.sport, a.site, a.type, a.noIds], ['nba', 'dk', 'classic', true]);
  assert.deepEqual(a.players.map((p) => p.elig), [['SG'], ['PG', 'SF'], ['C'], ['PG']]);
  assert.equal(a.players[2].out, true);
  const dk = 'Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev,AvgPointsPerGame\n'
    + 'SG,Devin Booker (11),Devin Booker,11,SG/G/UTIL,8500,PHX@DAL 12/26/2026 08:30PM ET,PHX,40\nPG/SF,Cooper Flagg (12),Cooper Flagg,12,PG/SF/G/F/UTIL,11500,PHX@DAL 12/26/2026 08:30PM ET,DAL,53\nPG,Josh Giddey (13),Josh Giddey,13,PG/G/UTIL,8000,CHI@NOP 12/26/2026 07:00PM ET,CHI,39';
  const b = importSlate(dk), c = carryOver(a.players, b.players);
  assert.deepEqual([b.sport, b.site, c.matched], ['nba', 'dk', 3]);
  assert.equal(c.players[0].proj, 42.7);
  const fd = 'Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator,Injury Details,Tier,Roster Position\n'
    + '9-1,PG/SG,Devin,Devin Booker,Booker,40,20,8400,PHO@DAL,PHO,DAL,,,,PG/SG/UTIL\n9-2,C,A,Al Horford,H,20,9,4000,BOS@NY,BOS,NY,O,Knee,,C/UTIL';
  const f = importSlate(fd);
  assert.deepEqual([f.sport, f.site, f.type, f.players[0].elig.join(), f.players[1].out], ['nba', 'fd', 'classic', 'PG,SG', true]);
});

test('NBA upload files use the current roster columns', async () => {
  const { lineups, players } = await run('fd', 'classic', presetsFor('gpp', 'classic', 'nba').single);
  const [head, row] = exportUpload(lineups, players, 'fd', siteOf('nba', 'fd'), 'classic').split('\n');
  assert.equal(head, 'PG,SG,SF,PF,C,G/F,F/C,UTIL,UTIL');
  assert.equal(row.split(',').length, 9);
});

test('NBA news excludes a player, suggests who gains, and goes stale overnight', () => {
  const ps = slate('dk', 'classic'), [a, , , , , b, c] = ps, item = { name: a.name, team: a.team, status: 'OUT', next: [b.name, c.name] };
  const after = applyNews(ps, [item]), up = boosts(after, item);
  assert.equal(after[0].out, true);
  assert.ok(up.length === 2 && up[0].to > b.proj && up[0].to - b.proj > up[1].to - c.proj);
  const now = Date.parse('2026-12-27T12:00:00Z'), news = { checkedAt: '2026-12-26T16:00:00Z' };
  assert.deepEqual([isFresh(news, 'nba', now), isFresh(news, 'nfl', now)], [false, true]);
});
