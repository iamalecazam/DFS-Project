import test from 'node:test';
import assert from 'node:assert/strict';
import { readUpload, exportUpload, importSlate } from '../src/engine/csv.js';
import { lineupsFromEntries } from '../src/engine/lateswap.js';
import { SITES, PRESETS } from '../src/engine/rules.js';
import { run, slate } from './helpers.js';

const same = (a, b) => assert.deepEqual(a.map((l) => l.slots.map((q) => q.id)), b.map((l) => l.slots.map((q) => q.id)));
const fdIds = () => slate('fd', 'classic').map((p, i) => ({ ...p, id: `900-${1000 + i}` }));

test('an upload file with entry IDs loads back as the same lineups', async () => {
  const players = fdIds(), { lineups } = await run('fd', 'classic', { ...PRESETS.gpp.mid, count: 4 }, players);
  const head = ['entry_id', 'contest_id', 'contest_name', 'entry_fee', ...SITES.fd.classic.slots];
  const entered = lineups.map((l, i) => ({ ...l, entry: { info: [`77${i}`, 'c1', 'A, B & "C"', '0.05'], head, cells: l.slots.map((q) => q.id), ids: l.slots.map(() => '900-1') } }));
  const f = readUpload(exportUpload(entered, players, 'fd', SITES.fd, 'classic'));
  assert.equal(f.entered, true);
  assert.deepEqual(f.entries.map((e) => e.info), entered.map((l) => l.entry.info));
  same(lineupsFromEntries(f.entries, players, SITES.fd), lineups);
});

test('an upload file for new lineups loads back on both sites', async () => {
  const fd = fdIds(), a = await run('fd', 'classic', { ...PRESETS.gpp.mid, count: 3 }, fd), f = readUpload(exportUpload(a.lineups, fd, 'fd', SITES.fd, 'classic'));
  assert.equal(f.entered, false); same(lineupsFromEntries(f.entries, fd, SITES.fd), a.lineups);
  const dk = slate('dk', 'classic').map((p, i) => ({ ...p, id: String(5000 + i) })), b = await run('dk', 'classic', { ...PRESETS.gpp.mid, count: 3 }, dk), g = readUpload(exportUpload(b.lineups, dk, 'dk', SITES.dk, 'classic'));
  same(lineupsFromEntries(g.entries, dk, SITES.dk), b.lineups);
});

test('player lists, projections and other text are not taken for upload files', () => {
  assert.equal(readUpload('Player,Pos,Team,Opp,Salary,Proj\nA B,QB,KC,BUF,8000,20\n'), null);
  assert.equal(readUpload('hello'), null); assert.equal(readUpload(''), null);
  assert.equal(readUpload('entry_id,contest_id,QB,RB,RB,WR,WR,WR,TE,FLEX,DEF,,Id,Position,FPPG,Salary\n1,2,900-1,900-2,900-3,900-4,900-5,900-6,900-7,900-8,900-9,,900-1,QB,20,8000\n'), null, 'a file with the player list loads as a slate');
  assert.throws(() => importSlate('hello'));
});
