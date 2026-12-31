import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, presetsFor, slotTakes } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { optimize } from '../src/engine/optimizer.js';
import { sampleSlate } from '../src/engine/sample.js';
import { lateSwap, easternNow, started, lineupsFromEntries, contestsIn } from '../src/engine/lateswap.js';
import { importSlate, exportUpload, carryOver } from '../src/engine/csv.js';
import { highs, count } from './helpers.js';

const site = siteOf('nba', 'dk'), day = Date.UTC(2026, 11, 26), s = presetsFor('gpp', 'classic', 'nba').mid;
const at = (h) => day + h * 3600e3, now = at(24);
const base = sampleSlate('dk', 'classic', 'nba').map((p) => ({ ...p, start: at(p.start) }));
const ready = (edit = (p) => p) => derive(base.map(edit), site, 'classic');
const built = await optimize({ highs, site, type: 'classic', players: ready(), s });
const swap = (players, how, lineups = built.lineups, at2 = now) => lateSwap({ highs, site, type: 'classic', players, s, lineups, how, now: at2 });

function legal(before, after, by) {
  const ps = after.slots.map((q) => by.get(q.id));
  assert.equal(new Set(after.ids).size, 8);
  assert.deepEqual(after.slots.map((q) => q.slot), site.classic.slots);
  after.slots.forEach((q, i) => assert.ok(ps[i].elig.some((x) => slotTakes(q.slot).includes(x))));
  assert.ok(ps.reduce((a, p) => a + p.salary, 0) <= site.cap);
  assert.ok(new Set(ps.map((p) => p.game)).size >= 2);
  before.slots.forEach((q, i) => {
    if (started(by.get(q.id), now)) assert.equal(after.slots[i].id, q.id); // locked in the same slot
    else assert.ok(!started(ps[i], now)); // and open slots never take a player who has started
  });
}

test('late swap keeps started players in place and only adds players who have not started', async () => {
  const late = built.lineups.flatMap((l) => l.ids).map((id) => base.find((p) => p.id === id)).filter((p) => p.start > now);
  const star = late.sort((a, b) => b.proj - a.proj)[0].id, players = ready((p) => (p.id === star ? { ...p, out: true } : p)), by = new Map(players.map((p) => [p.id, p]));
  for (const how of ['all', 'out']) {
    const r = await swap(players, how);
    assert.equal(r.lineups.length, 25);
    assert.equal(r.stuck, 0);
    r.lineups.forEach((l, i) => { legal(built.lineups[i], l, by); assert.ok(!l.ids.includes(star)); });
    if (how === 'out') r.lineups.forEach((l, i) => { if (!built.lineups[i].ids.includes(star)) assert.deepEqual(l.slots, built.lineups[i].slots); });
    assert.ok(r.changed >= count(built.lineups, (l) => l.ids.includes(star)));
  }
});

test('a player ruled out after tip-off stays, and nothing changes once every game has started', async () => {
  const gone = built.lineups[0].ids.find((id) => base.find((p) => p.id === id).start <= now);
  const players = ready((p) => (p.id === gone ? { ...p, out: true } : p));
  const r = await swap(players, 'all');
  assert.ok(r.lineups[0].ids.includes(gone));
  const end = await swap(players, 'all', built.lineups, at(30));
  assert.deepEqual([end.changed, end.locked], [0, 25]);
});

test('late swap picks the best possible replacement', async () => {
  const cash = { ...presetsFor('cash', 'classic', 'nba').h2h, floorW: 0, minProj: 0 }, players = ready(), by = new Map(players.map((p) => [p.id, p]));
  const l = built.lineups.find((x) => count(x.ids, (id) => by.get(id).start > now) >= 1), open = l.slots.filter((q) => by.get(q.id).start > now), out = open[0].id;
  const after = players.map((p) => (p.id === out ? { ...p, out: true } : p));
  const r = await lateSwap({ highs, site, type: 'classic', players: after, s: cash, lineups: [l], how: 'out', now });
  const room = site.cap - l.ids.filter((id) => id !== out).reduce((a, id) => a + by.get(id).salary, 0), rest = l.ids.filter((id) => id !== out).map((id) => by.get(id));
  // With every other player kept, the open slots can be rearranged, so check each candidate against every arrangement.
  const fits = (ps, slots) => !slots.length || ps.some((p, i) => p.elig.some((x) => slotTakes(slots[0]).includes(x)) && fits(ps.filter((_, k) => k !== i), slots.slice(1)));
  const stay = open.slice(1).map((q) => by.get(q.id));
  const ok = after.filter((p) => !p.out && p.start > now && !l.ids.includes(p.id) && p.salary <= room && fits([p, ...stay], open.map((q) => q.slot)) && count(rest, (x) => x.team === p.team) < 7 && count(rest, (x) => x.game === p.game) < 7);
  assert.equal(by.get(r.lineups[0].swap.in[0]).proj, Math.max(...ok.map((p) => p.proj)));
});

test('Eastern time is used, in winter and summer', () => {
  assert.equal(easternNow(new Date('2026-12-27T00:30:00Z')), Date.UTC(2026, 11, 26, 19, 30));
  assert.equal(easternNow(new Date('2026-07-01T04:10:00Z')), Date.UTC(2026, 6, 1, 0, 10));
});

test('a DraftKings entries file round-trips with its entry IDs and locked players', async () => {
  const l = built.lineups[0], by = new Map(base.map((p) => [p.id, p])), isLive = (p) => p.start <= now;
  const time = (t) => { const d = new Date(t), h = d.getUTCHours(); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()} ${String(h % 12 || 12).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}${h < 12 ? 'AM' : 'PM'} ET`; };
  const cell = (id) => `${by.get(id).name} (${id})${isLive(by.get(id)) ? ' (LOCKED)' : ''}`, pad = Array(14).fill('');
  const rows = [['Entry ID', 'Contest Name', 'Contest ID', 'Entry Fee', ...site.classic.slots, '', 'Instructions'],
    ['4500001', '"NBA $5K Shot, Single Entry"', '77001', '$5', ...l.slots.map((q) => cell(q.id)), '', '1. Edit'], ['4500002', 'NBA $2K', '77002', '$1', ...l.slots.map((q) => cell(q.id))],
    ['4500003', 'Empty', '77003', '$1', ...Array(8).fill('')], [],
    [...pad, 'Position', 'Name + ID', 'Name', 'ID', 'Roster Position', 'Salary', 'Game Info', 'TeamAbbrev', 'AvgPointsPerGame'],
    ...base.map((p) => [...pad, p.elig.join('/'), `${p.name} (${p.id})`, p.name, p.id, `${p.elig.join('/')}/UTIL`, p.salary, isLive(p) ? 'In Progress' : `${p.game} ${time(p.start)}`, p.team, '20'])];
  const f = importSlate(rows.map((r) => r.join(',')).join('\n'));
  assert.deepEqual([f.sport, f.type, f.players.length, f.entries.length], ['nba', 'classic', base.length, 2]);
  assert.ok(f.players.filter((p) => started(p, now)).length === count(base, isLive));
  const kept = carryOver(base, f.players).players;
  assert.equal(kept[0].game, base[0].game); // the matchup survives DraftKings dropping it
  const mine = lineupsFromEntries(f.entries, derive(kept, site, 'classic'), site);
  assert.deepEqual(mine[0].slots, l.slots);
  assert.notEqual(mine[0].key, mine[1].key);
  const victim = l.ids.find((id) => !isLive(by.get(id))), players = derive(kept.map((p) => (p.id === victim ? { ...p, out: true } : p)), site, 'classic');
  const r = await lateSwap({ highs, site, type: 'classic', players, s, lineups: mine, how: 'out', now });
  const [head, one, two] = exportUpload(r.lineups, players, 'dk', site, 'classic').split('\n');
  assert.equal(head, 'Entry ID,Contest Name,Contest ID,Entry Fee,PG,SG,SF,PF,C,G,F,UTIL');
  assert.ok(one.startsWith('4500001,"NBA $5K Shot, Single Entry",77001,$5,') && two.startsWith('4500002,'));
  assert.equal((one.match(/\(LOCKED\)/g) ?? []).length, count(l.ids, (id) => isLive(by.get(id))));
  assert.ok(!one.includes(`(${victim})`));
});

test('entered lineups are counted by contest, even when two contests share a name', () => {
  const head = ['entry_id', 'contest_id', 'contest_name', 'entry_fee'], e = (id, c, name) => ({ entry: { head, info: [id, c, name, '0.05'] } });
  assert.deepEqual(contestsIn([e('1', 'a', 'Piggy'), e('2', 'b', 'Fadeaway'), e('3', 'a', 'Piggy'), e('4', 'c', 'Piggy')]), [{ id: 'a', name: 'Piggy', n: 2 }, { id: 'b', name: 'Fadeaway', n: 1 }, { id: 'c', name: 'Piggy', n: 1 }]);
});
