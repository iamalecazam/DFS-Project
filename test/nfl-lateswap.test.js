import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, presetsFor, slotTakes } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { sampleSlate } from '../src/engine/sample.js';
import { lateSwap, started, lineupsFromEntries, mostEntries, fillEntries } from '../src/engine/lateswap.js';
import { importSlate, exportUpload, onlyAverages } from '../src/engine/csv.js';
import { highs, run, count } from './helpers.js';

const s = presetsFor('gpp', 'classic').mid, LATE = ['BUF@KC', 'PHI@SF', 'DET@DAL', 'GB@CHI'];
const isPass = (p) => ['WR', 'TE'].includes(p.pos), isSkill = (p) => isPass(p) || p.pos === 'RB';

for (const k of ['dk', 'fd']) {
  const site = SITES[k], slate = (edit = (p) => p) => derive(sampleSlate(k, 'classic').map((p) => ({ ...p, start: 0, live: !LATE.includes(p.game) })).map(edit), site, 'classic');
  const { lineups } = await run(k, 'classic', s, slate());
  const swap = (players, how) => lateSwap({ highs, site, type: 'classic', players, s, lineups, how, now: 0 });
  test(`${k} NFL late swap is legal, keeps started players and keeps open stacks`, async () => {
    const at = new Map(slate().map((p) => [p.id, p])), star = lineups.flatMap((l) => l.ids).map((id) => at.get(id)).filter((p) => !p.live && p.pos === 'WR').sort((a, b) => b.proj - a.proj)[0].id;
    const players = slate((p) => (p.id === star ? { ...p, out: true } : p)), by = new Map(players.map((p) => [p.id, p]));
    for (const how of ['all', 'out']) {
      const r = await swap(players, how);
      assert.equal(r.stuck, 0); assert.ok(r.changed > 0);
      r.lineups.forEach((l, n) => {
        const ps = l.slots.map((q) => by.get(q.id));
        assert.ok(!l.ids.includes(star)); assert.equal(new Set(l.ids).size, 9);
        assert.deepEqual(l.slots.map((q) => q.slot), site.classic.slots);
        l.slots.forEach((q, i) => {
          assert.ok(slotTakes(q.slot).includes(ps[i].pos), `${ps[i].pos} in ${q.slot}`);
          const was = lineups[n].slots[i].id;
          if (by.get(was).live) assert.equal(q.id, was); else assert.ok(!ps[i].live);
        });
        assert.ok(ps.reduce((a, p) => a + p.salary, 0) <= site.cap);
        ps.forEach((p) => assert.ok(count(ps, (x) => x.team === p.team) <= site.classic.maxPerTeam));
        if (how === 'out' && !lineups[n].ids.includes(star)) assert.deepEqual(l.slots, lineups[n].slots);
        if (how === 'all' && !ps[0].live) {
          assert.ok(count(ps, (p) => p.team === ps[0].team && isPass(p)) >= s.stack && count(ps, (p) => p.team === ps[0].opp && isSkill(p)) >= s.bring);
        }
      });
    }
  });
  test(`${k} NFL late swap finds the best possible replacement`, async () => {
    const flat = { ...s, fade: 0, ceilW: 0, minProj: 0 }, players = slate(), at = new Map(players.map((p) => [p.id, p]));
    const l = lineups.find((x) => x.slots.some((q) => q.slot === 'DST' || q.slot === 'DEF' ? !at.get(q.id).live : false)) ?? lineups[0];
    const d = l.slots[8].id; if (at.get(d).live) return;
    const after = players.map((p) => (p.id === d ? { ...p, out: true } : p)), rest = l.ids.filter((id) => id !== d).map((id) => at.get(id));
    const r = await lateSwap({ highs, site, type: 'classic', players: after, s: flat, lineups: [l], how: 'out', now: 0 });
    const room = site.cap - rest.reduce((a, p) => a + p.salary, 0);
    const legal = after.filter((p) => p.pos === 'DST' && !p.live && !p.out && p.salary <= room && count(rest, (x) => x.team === p.team) < site.classic.maxPerTeam);
    const calm = legal.filter((p) => !rest.some((x) => x.team === p.opp)), best = (calm.length ? calm : legal).sort((a, b) => b.proj - a.proj)[0];
    if (best) assert.equal(at.get(r.lineups[0].slots[8].id).proj, best.proj);
    else assert.equal(r.stuck + r.changed, 1);
  });
}

test('an NFL DraftKings entries file loads, swaps and saves with entry IDs', async () => {
  const site = SITES.dk, base = sampleSlate('dk', 'classic'), { lineups } = await run('dk', 'classic', { ...s, count: 3 }), pad = Array(15).fill('');
  const hour = (p) => (LATE.includes(p.game) ? '04:25PM' : '01:00PM'), by = new Map(base.map((p) => [p.id, p]));
  const rows = [['Entry ID', 'Contest Name', 'Contest ID', 'Entry Fee', ...site.classic.slots, '', 'Instructions'],
    ...lineups.map((l, i) => [String(5000 + i), 'NFL $3K', '9', '$3', ...l.slots.map((q) => `${by.get(q.id).name} (${q.id})${LATE.includes(by.get(q.id).game) ? '' : ' (LOCKED)'}`)]), [],
    [...pad, 'Position', 'Name + ID', 'Name', 'ID', 'Roster Position', 'Salary', 'Game Info', 'TeamAbbrev', 'AvgPointsPerGame'],
    ...base.map((p) => [...pad, p.pos, `${p.name} (${p.id})`, p.name, p.id, p.pos, p.salary, `${p.game} 12/27/2026 ${hour(p)} ET`, p.team, p.proj])];
  const f = importSlate(rows.map((r) => r.join(',')).join('\n')), now = Date.UTC(2026, 11, 27, 15, 10);
  assert.deepEqual([f.sport, f.site, f.type, f.entries.length], ['nfl', 'dk', 'classic', 3]);
  const mine = lineupsFromEntries(f.entries, derive(f.players, site, 'classic'), site), victim = mine[0].slots.map((q) => by.get(q.id)).find((p) => LATE.includes(p.game));
  const players = derive(f.players.map((p) => (p.id === victim.id ? { ...p, out: true } : p)), site, 'classic');
  assert.equal(players.filter((p) => started(p, now)).length, count(base, (p) => !LATE.includes(p.game)));
  const r = await lateSwap({ highs, site, type: 'classic', players, s, lineups: mine, how: 'out', now });
  const [head, one] = exportUpload(r.lineups, players, 'dk', site, 'classic').split('\n');
  assert.equal(head, 'Entry ID,Contest Name,Contest ID,Entry Fee,QB,RB,RB,WR,WR,WR,TE,FLEX,DST');
  assert.ok(one.startsWith('5000,NFL $3K,9,$3,') && !one.includes(`(${victim.id})`));
});

for (const style of ['ID:Name', 'ID']) test(`a FanDuel CSV Edit file (${style}) loads two contests, replaces an out player and saves with entry IDs`, async () => {
  const site = SITES.fd, base = sampleSlate('fd', 'classic').map((p, i) => ({ ...p, id: `138337-${1000 + i}` })), by = new Map(base.map((p) => [p.id, p]));
  const { lineups } = await run('fd', 'classic', { ...s, count: 8 }, derive(base, site, 'classic')), cell = (id) => (style === 'ID' ? id : `${id}:${by.get(id).name}`), pad = Array(14).fill('');
  const list = [['Player ID + Player Name', 'Id', 'Position', 'First Name', 'Nickname', 'Last Name', 'FPPG', 'Played', 'Salary', 'Game', 'Team', 'Opponent', 'Injury Indicator', 'Injury Details'],
    ...base.map((p) => [`${p.id}:${p.name}`, p.id, p.pos, '', p.name, '', p.proj, 9, p.salary, p.game, p.team, p.opp, '', ''])];
  const mine = [['entry_id', 'contest_id', 'contest_name', ...site.classic.slots, '', 'Instructions'],
    ...['111', '222'].flatMap((c) => lineups.map((l, i) => [`${c}${i}`, `138337-${c}`, c === '111' ? '"$30K, Pooch Punt"' : '$0.25 Shot', ...l.slots.map((q) => cell(q.id)), '', '']))];
  const rows = Array.from({ length: Math.max(mine.length, list.length) }, (_, i) => [...(mine[i] ?? pad), ...(list[i] ?? [])]);
  const f = importSlate(rows.map((r) => r.join(',')).join('\r\n'));
  assert.deepEqual([f.sport, f.site, f.type, f.players.length, f.entries.length], ['nfl', 'fd', 'classic', base.length, 16]);
  const got = lineupsFromEntries(f.entries, derive(f.players, site, 'classic'), site), victim = lineups[0].slots[1].id;
  const players = derive(base.map((p) => (p.id === victim ? { ...p, out: true } : p)), site, 'classic');
  const r = await lateSwap({ highs, site, type: 'classic', players, s, lineups: got, how: 'out', now: 0 });
  const hit = count(got, (l) => l.ids.includes(victim));
  assert.ok(hit >= 2); assert.deepEqual([r.changed, r.stuck], [hit, 0]);
  const out = exportUpload(r.lineups, players, 'fd', site, 'classic').trim().split('\n');
  assert.equal(out[0], 'entry_id,contest_id,contest_name,QB,RB,RB,WR,WR,WR,TE,FLEX,DEF');
  assert.equal(out.length, 17); assert.ok(!out.join().includes(victim));
  got.forEach((l, i) => { if (!l.ids.includes(victim)) assert.equal(out[i + 1], [...mine[i + 1].slice(0, 12)].join(',')); });
  assert.ok(out[1].startsWith('1110,138337-111,"$30K, Pooch Punt",'));
});

test('a new build fills existing entries from the top of each contest', () => {
  const head = ['entry_id', 'contest_id', 'contest_name'], e = (id, c) => ({ entry: { info: [id, c, 'x'], head, cells: [], ids: [] } });
  const built = ['a', 'b', 'c'].map((id) => ({ ids: [id], slots: [{ slot: 'QB', id }], key: id })), mine = [e('1', 'A'), e('2', 'B'), e('3', 'A'), e('4', 'A'), e('5', 'B')];
  assert.equal(mostEntries(mine), 3);
  const r = fillEntries(mine, built);
  assert.deepEqual(r.map((l) => [l.entry.info[0], l.ids[0]]), [['1', 'a'], ['2', 'a'], ['3', 'b'], ['4', 'c'], ['5', 'b']]);
  assert.equal(new Set(r.map((l) => l.key)).size, 5);
});

test('season averages are told apart from projections', () => {
  const file = [{ avg: 10, proj: 10 }, { avg: 7.5, proj: 7.5 }, { avg: 0, proj: 0 }];
  assert.equal(onlyAverages(file), true);
  assert.equal(onlyAverages(file.map((p) => ({ ...p, proj: p.proj + 2 }))), false);
  assert.equal(onlyAverages([{ proj: 7.5 }]), true); // saved by an older version
  assert.equal(onlyAverages([{ proj: 7.5, alts: {} }]), false);
});

for (const k of ['fd', 'dk']) test(`${k} single-game entries load, rebuild without an out player and save with entry IDs`, async () => {
  const site = SITES[k], one = presetsFor('gpp', 'showdown').mid, dk = k === 'dk', pad = Array(12).fill('');
  const base = sampleSlate(k, 'showdown').map((p, i) => ({ ...p, id: dk ? `${1000 + i}` : `140001-${1000 + i}`, cptId: dk ? `${5000 + i}` : undefined })), by = new Map(base.map((p) => [p.id, p]));
  const game = [...new Set(base.map((p) => p.team))].join('@');
  const { lineups } = await run(k, 'showdown', { ...one, count: 6 }, derive(base, site, 'showdown'));
  const cell = (q, i) => (dk ? `${by.get(q.id).name} (${i ? q.id : by.get(q.id).cptId})` : q.id);
  const slots = dk ? ['CPT', ...Array(5).fill('FLEX')] : ['MVP - 1.5X Points', ...Array(5).fill('AnyFLEX')], info = dk ? ['Entry ID', 'Contest Name', 'Contest ID', 'Entry Fee'] : ['entry_id', 'contest_id', 'contest_name', 'entry_fee'];
  const mine = [[...info, ...slots, '', 'Instructions'], ...lineups.map((l, i) => [`${7000 + i}`, dk ? 'MNF' : '140001-9', dk ? '9' : 'MNF', '0.05', ...l.slots.map(cell), '', ''])];
  const list = dk ? [['Position', 'Name + ID', 'Name', 'ID', 'Roster Position', 'Salary', 'Game Info', 'TeamAbbrev', 'AvgPointsPerGame'], ...base.flatMap((p) => [[p.pos, '', p.name, p.cptId, 'CPT', p.salary * 1.5], [p.pos, '', p.name, p.id, 'FLEX', p.salary]].map((r) => [...r, `${game} 12/28/2026 08:15PM ET`, p.team, p.proj]))]
    : [['Player ID + Player Name', 'Id', 'Position', 'First Name', 'Nickname', 'Last Name', 'FPPG', 'Played', 'Salary', 'Game', 'Team', 'Opponent', 'Injury Indicator', 'Injury Details', 'Tier', '', '', 'Roster Position'], ...base.map((p) => ['', p.id, p.pos, '', p.name, '', p.proj, 9, p.salary, game, p.team, p.opp, '', '', '', '', '', 'MVP - 1.5X Points/AnyFLEX'])];
  const f = importSlate(Array.from({ length: Math.max(mine.length, list.length) }, (_, i) => [...(mine[i] ?? pad), ...(list[i] ?? [])].join(',')).join('\n'));
  assert.deepEqual([f.site, f.type, f.players.length, f.entries.length], [k, 'showdown', base.length, 6]);
  const got = lineupsFromEntries(f.entries, derive(f.players, site, 'showdown'), site, 'showdown');
  assert.deepEqual(got.map((l) => [l.salary, l.slots]), lineups.map((l) => [l.salary, l.slots]));
  const head = mine[0].slice(0, 10).join(','), same = exportUpload(got, f.players, k, site, 'showdown').trim().split('\n');
  assert.deepEqual(same, mine.map((r) => r.slice(0, 10).join(','))); // untouched entries go back exactly as they came
  const victim = got[0].slots[0].id, players = derive(f.players.map((p) => (p.id === victim ? { ...p, out: true } : p)), site, 'showdown');
  const built = await run(k, 'showdown', { ...one, count: mostEntries(got) }, players), next = fillEntries(got, built.lineups);
  const out = exportUpload(next, players, k, site, 'showdown').trim().split('\n');
  assert.equal(out[0], head); assert.equal(out.length, 7);
  next.forEach((l, i) => {
    assert.ok(!l.ids.includes(victim)); assert.ok(out[i + 1].startsWith(`${7000 + i},`));
    const p = by.get(l.slots[0].id); assert.ok(out[i + 1].split(',')[4].includes(dk ? `(${p.cptId})` : p.id));
  });
});
