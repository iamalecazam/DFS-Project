import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, PRESETS } from '../src/engine/rules.js';
import { readFileSync } from 'node:fs';
import loadHighs from 'highs';
import { importSalaries, importProjections, importSlate, carryOver, coversGame, sameSlate, withIds, uploadName, exportUpload } from '../src/engine/csv.js';
import { derive } from '../src/engine/stats.js';
import { optimize } from '../src/engine/optimizer.js';

test('DraftKings files import (classic and showdown) and export', () => {
  const head = 'Position,Name + ID,Name,ID,Roster Position,Salary,Game Info,TeamAbbrev,AvgPointsPerGame\n';
  const c = importSalaries(`${head}QB,A Bee (1),A Bee,1,QB,7000,KC@BUF 09/13/2026 01:00PM ET,KC,20.5\nDST,Bills  (2),Bills,2,DST,3000,KC@BUF 09/13/2026 01:00PM ET,BUF,7`);
  assert.deepEqual([c.site, c.type, c.players[0].opp, c.players[1].pos], ['dk', 'classic', 'BUF', 'DST']);
  const d = importSalaries(`${head}QB,A Bee (9),A Bee,9,CPT,15000,KC@BUF 09/13/2026 01:00PM ET,KC,20\nQB,A Bee (1),A Bee,1,FLEX,10000,KC@BUF 09/13/2026 01:00PM ET,KC,20`);
  assert.equal(d.type, 'showdown');
  assert.equal(d.players.length, 1);
  assert.deepEqual([d.players[0].id, d.players[0].cptId, d.players[0].salary], ['1', '9', 10000]);
  const csv = exportUpload([{ slots: [{ id: '1' }] }], d.players, 'dk', SITES.dk, 'showdown');
  assert.match(csv, /A Bee \(9\)/);
});

test('FanDuel files import, and projections match on messy names', () => {
  const f = importSalaries('Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator\n12-1,WR,Al,"Al O\'Dee Jr.",Dee,12.1,5,7000,KC@BUF,KC,BUF,\n12-2,D,B,Bills,B,7,5,4000,NYJ@BUF,BUF,NYJ,O');
  assert.deepEqual([f.site, f.type, f.players[1].pos, f.players[1].out], ['fd', 'classic', 'DST', true]);
  const r = importProjections('Player,FPTS,Ceiling,Own%\nAl ODee,15.5,24,18%\nNobody,1,2,3', f.players);
  assert.deepEqual([r.matched, r.missed.length, r.players[0].proj, r.players[0].ceil, r.players[0].own], [1, 1, 15.5, 24, 18]);
  assert.throws(() => importSalaries('a,b\n1,2'), /does not look like a slate/);
});

const read = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
test('a Daily Fantasy Fuel export loads as a full slate', async () => {
  const r = importSlate(read('dff-sample.csv'));
  assert.deepEqual([r.site, r.type, r.noIds, new Set(r.players.map((p) => p.game)).size], ['dk', 'classic', true, 13]);
  const p = r.players.find((x) => x.name === 'Zion Winslow');
  assert.deepEqual([p.team, p.opp, p.salary, p.proj, p.own, p.implied, p.alts.l5, p.alts.l10, p.alts.szn], ['MIN', 'JAX', 7400, 18.8, 0.3, 20.75, 14.7, 22.6, 21.2]);
  assert.ok(r.players.filter((x) => x.status === 'O').every((x) => x.out));
  const players = derive(r.players, SITES.dk, 'classic');
  const { lineups, notes } = await optimize({ highs: await loadHighs(), site: SITES.dk, type: 'classic', players, s: { ...PRESETS.gpp.mid, count: 5 } });
  assert.equal(lineups.length, 5, notes.join());
});

test('a real export with only injured players explains what went wrong', () => {
  assert.throws(() => importSlate(read('dff-all-injured.csv')), /injured or has no projection/);
});

test('projections survive a switch to the site salary file, defenses match by team', () => {
  const dff = importSlate(read('dff-sample.csv')).players;
  const site = [{ id: '1', name: 'Zion Winslow Jr.', pos: 'QB', team: 'MIN' }, { id: '2', name: 'Vikings', pos: 'DST', team: 'MIN' }, { id: '3', name: 'Jaguars', pos: 'DST', team: 'JAC' }];
  const { players, matched } = carryOver(dff, site);
  assert.deepEqual([matched, ...players.map((p) => [p.id, p.proj])], [3, ['1', 18.8], ['2', 8.3], ['3', 6.2]]);
  assert.deepEqual(importProjections(read('dff-sample.csv'), site.map((p) => ({ ...p, proj: 0 }))).players.map((p) => p.proj), [18.8, 8.3, 6.2]);
});

test('unpublished ownership is estimated, not read as zero', () => {
  const p = [{ id: '1', name: 'A Bee', pos: 'QB', team: 'KC', own: 12 }];
  assert.equal(importProjections('Name,Proj,Own\nA Bee,20,0', p).players[0].own, 12);
});

test('a player cleared to play comes back into the pool', () => {
  const p = [{ id: '1', name: 'A Bee', pos: 'QB', team: 'KC', status: 'O', out: true }];
  assert.equal(importProjections('Name,Proj,Injury\nA Bee,20,', p).players[0].out, false);
});

test('rows pasted from a spreadsheet or web table load as a slate', () => {
  const r = importSlate('Player\tPos\tTeam\tOpp\tSalary\tProj\tOwn\nA Bee\tQB\tKC\t@BUF\t$6,900\t21.8\t13%\nC Dee\tWR\tNYJ\tvs MIA\t$3,500\t9.1\t4%');
  assert.deepEqual([r.site, r.type, r.players.map((p) => [p.name, p.opp, p.salary, p.own])], ['dk', 'classic', [['A Bee', 'BUF', 6900, 13], ['C Dee', 'MIA', 3500, 4]]]);
});

test('a site named in the file wins over guessing from salaries', () => {
  const rows = 'Name,Pos,Team,Opp,Salary,Proj,Site\nA Bee,QB,KC,BUF,8000,20,SITE\nC Dee,WR,NYJ,MIA,7000,12,SITE';
  assert.equal(importSlate(rows.replaceAll('SITE', 'draftkings')).site, 'dk');
  assert.equal(importSlate(rows.replaceAll('SITE', 'fanduel')).site, 'fd');
});

test("FanDuel's upload template supplies IDs for lineups that are already built", () => {
  const T = 'entry_id,contest_id,contest_name,QB,RB,,"Instructions",\n1,2,Big GPP,,,,"Player ID + Player Name",Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator,Injury Details,Tier,,,Roster Position\n'
    + ',,,,,,"123-1:A Bee",123-1,QB,A,A Bee,Bee,20,14,8000,KC@BUF,KC,BUF,,,,,,QB\n,,,,,,"123-2:New York Jets",123-2,D,New York,New York Jets,Jets,7,14,4000,NYJ@MIA,NYJ,MIA,,,,,,DEF\n';
  const dff = importSlate('Name,Pos,Team,Opp,Salary,Proj,Site\nA Bee,QB,KC,BUF,8000,22,fanduel\n NYJ,DST,NYJ,MIA,4000,9,fanduel').players;
  const r = importSlate(T);
  assert.deepEqual([r.site, r.type, r.noIds, r.players.length], ['fd', 'classic', false, 2]);
  const c = carryOver(dff, r.players), l = { ids: dff.map((p) => p.id), slots: dff.map((p) => ({ slot: p.pos, id: p.id })) };
  assert.equal(exportUpload(withIds([l], c.ids), c.players, 'fd', SITES.fd, 'classic').split('\n')[1], '123-1:A Bee,123-2:New York Jets');
  assert.equal(withIds([{ ...l, ids: ['gone'] }], c.ids).length, 0);
});

test('loading the same slate again keeps projections and edits, and takes the newer injury list', () => {
  const file = (ids, st = {}) => ['Id,Position,First Name,Nickname,Last Name,FPPG,Played,Salary,Game,Team,Opponent,Injury Indicator', ...['Ann', 'Bob', 'Cal', 'Dee', 'Eve'].map((n, i) => `${ids}-${i},${i ? 'WR' : 'QB'},${n},${n} Lee,Lee,${10 + i},9,${5000 + i * 100},${i % 2 ? 'KC@BUF' : 'SF@DAL'},${i % 2 ? 'KC' : 'SF'},${i % 2 ? 'BUF' : 'DAL'},${st[n] ?? ''}`)].join('\n');
  const load = (...a) => importSlate(file(...a)).players;
  const old = load('1', { Bob: 'O', Cal: 'O' }).map((p) => ({ ...p, proj: p.proj + 5, own: 12, ...(p.name === 'Cal Lee' ? { out: false } : p.name === 'Dee Lee' ? { out: true } : p.name === 'Eve Lee' ? { news: 'O', newsOut: true, status: 'O', out: true } : {}) }));
  const next = load('1', { Ann: 'Q', Cal: 'O' });
  assert.equal(sameSlate(old, next), true);
  assert.equal(sameSlate(old, load('2')), false); // next week's file has new IDs
  const { players } = carryOver(old, next, true);
  assert.deepEqual(players.map((p) => [p.proj, p.own]), old.map((p) => [p.proj, 12]));
  assert.deepEqual(players.map((p) => [p.status, p.out]), [['Q', false], ['', false], ['O', false], ['', true], ['O', true]]); // new tag, cleared, put back by hand, excluded by hand, out by news
});

test('a projections page is matched to the single game that is open', () => {
  const page = [{ team: 'DET', opp: 'NYG' }, { team: 'NYG', opp: 'DET' }, { team: 'CIN', opp: 'BAL' }], game = (a, b) => [{ team: a }, { team: b }, { team: a }];
  assert.equal(coversGame(page, game('NYG', 'DET')), true);
  assert.equal(coversGame(page, game('NYG', 'CIN')), false); // both teams are listed, but not against each other
  assert.equal(coversGame(page, game('JAC', 'DAL')), false);
});

test('the file name says whether it holds new entries or edits', () => {
  assert.equal(uploadName([{}], 'nba-fd-gpp'), 'new-nba-fd-gpp-lineups.csv');
  assert.equal(uploadName([{ entry: {} }], 'nba-fd-gpp'), 'edit-nba-fd-gpp-lineups.csv');
  assert.equal(uploadName([{}], 'fd-gpp', true), 'fd-gpp-lineups-names-only.csv');
});
