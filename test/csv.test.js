import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES } from '../src/engine/rules.js';
import { importSalaries, importProjections, exportUpload } from '../src/engine/csv.js';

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
  assert.throws(() => importSalaries('a,b\n1,2'), /not a DraftKings/);
});
