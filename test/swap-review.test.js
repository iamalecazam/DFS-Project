import test from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, presetsFor } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { optimize } from '../src/engine/optimizer.js';
import { sampleSlate } from '../src/engine/sample.js';
import { applyNews, applyTimes } from '../src/engine/news.js';
import { importSlate, importProjections, carryOver, exportUpload } from '../src/engine/csv.js';
import { lateSwap, lineupsFromEntries, fillEntries, reviewEntries, whyNoSwaps, usage, listNames, clock } from '../src/engine/lateswap.js';
import { highs } from './helpers.js';

const site = siteOf('nba', 'fd'), s = { ...presetsFor('gpp', 'classic', 'nba').mid, count: 6 }, base = sampleSlate('fd', 'classic', 'nba').map((p, i) => ({ ...p, id: String(100 + i) })); // upload IDs are numbers
const games = [...new Set(base.map((p) => p.game))], [early] = games;
const day = Date.parse('2026-12-31T23:00:00Z'), now = Date.UTC(2026, 11, 31, 18, 27); // 6:27 PM ET, the first game started at 6:00
const news = games.map((g, i) => ({ away: g.split('@')[0], home: g.split('@')[1], start: new Date(day + i * 36e5).toISOString() }));
const file = (players, lineups) => [['entry_id', 'contest_id', 'contest_name', 'entry_fee', ...site.classic.slots].join(','), ...lineups.map((l, i) => [`90${i}`, `c${i % 2}`, `Contest ${i % 2}`, '0.05', ...l.slots.map((q) => `1-${q.id}`)].join(',')),
  [...Array(14).fill(''), 'Player ID + Player Name', 'Id', 'Position', 'First Name', 'Nickname', 'Last Name', 'FPPG', 'Played', 'Salary', 'Game', 'Team', 'Opponent', 'Injury Indicator'].join(','),
  ...players.map((p) => [...Array(14).fill(''), '', `1-${p.id}`, p.elig.join('/'), '', p.name, '', '20', '9', p.salary, p.game, p.team, p.opp, ''].join(','))].join('\n');
const ready = derive(base.map((p) => ({ ...p, start: 0 })), site, 'classic');
const built = await optimize({ highs, site, type: 'classic', players: ready, s }), other = await optimize({ highs, site, type: 'classic', players: ready, s: { ...s, seed: 99 } });
const text = file(base, built.lineups), first = importSlate(text);
const projected = (ps) => ps.map((p) => ({ ...p, proj: base.find((x) => `1-${x.id}` === p.id).proj }));
const load = (players) => { const ps = derive(players, site, 'classic'); return { ps, by: new Map(ps.map((p) => [p.id, p])), mine: lineupsFromEntries(first.entries, ps, site) }; };
const go = (ps, lineups, how, at = now) => lateSwap({ highs, site, type: 'classic', players: ps, s, lineups, how, now: at });
const timed = applyTimes(projected(first.players), news, day);

test('start times from the news reach files without them, and a known time replaces a marked game', () => {
  const at = (ps, g) => ps.find((p) => p.game === g);
  assert.equal(at(timed, early).start, Date.UTC(2026, 11, 31, 18, 0));
  assert.equal(applyTimes(timed, news, day), timed); // nothing new
  const tapped = applyTimes(first.players.map((p) => (p.game === games[2] ? { ...p, live: true } : p)), news, day); // marked backwards by mistake
  assert.deepEqual([at(tapped, games[2]).live, at(tapped, games[2]).start], [false, Date.UTC(2026, 11, 31, 20, 0)]);
  const dff = first.players.map((p) => ({ ...p, game: [p.team, p.opp].sort().join('-') }));
  assert.ok(applyTimes(dff, news, day).every((p) => p.start > 1e12));
  const own = first.players.map((p) => ({ ...p, start: 2e12 }));
  assert.equal(applyTimes(own, news, day), own); // the file's own times win
  assert.equal(applyTimes(first.players, news, day + 864e5 * 2), first.players); // yesterday's games are not this slate's
  const again = news.map((g) => ({ ...g, start: new Date(Date.parse(g.start) + 864e5).toISOString() }));
  assert.equal(applyTimes(timed, again, day + 864e5), timed); // the same teams meet again tomorrow
  assert.equal(at(applyTimes(first.players, [...again, ...news], day), early).start, Date.UTC(2026, 11, 31, 18, 0));
  assert.equal(at(applyTimes(timed, news.map((g) => ({ ...g, start: new Date(Date.parse(g.start) + 18e5).toISOString() })), day), early).start, Date.UTC(2026, 11, 31, 18, 30)); // delayed
  for (const bad of [undefined, null, [], [{ away: 'X', home: 'Y', start: 'soon' }]]) assert.equal(applyTimes(first.players, bad, day), first.players);
});

test('loading the entries file again keeps start times and marked games', () => {
  const again = carryOver(timed, importSlate(text).players, true).players;
  assert.ok(again.every((p) => p.start > 1e12));
  const marked = carryOver(projected(first.players).map((p) => (p.game === early ? { ...p, live: true } : p)), importSlate(text).players, true).players;
  assert.deepEqual([...new Set(marked.filter((p) => p.live).map((p) => p.game))], [early]);
  const tomorrow = importSlate(text).players.map((p) => ({ ...p, id: `2-${p.id}`, salary: p.salary + 100 }));
  assert.ok(carryOver(timed, tomorrow).players.every((p) => !p.start && !p.live)); // repriced, so it is another slate
});

test('a rebuild after the first tip-off is caught before the download', () => {
  const { by, mine } = load(timed), rebuilt = fillEntries(mine, other.lineups.map((l) => ({ ...l, slots: l.slots.map((q) => ({ ...q, id: `1-${q.id}` })), ids: l.ids.map((id) => `1-${id}`) })));
  const r = reviewEntries(rebuilt, by, now), before = reviewEntries(rebuilt, by, now - 36e5);
  const bad = rebuilt.filter((l, i) => l.slots.some((q, k) => q.id !== mine[i].slots[k].id && [q.id, mine[i].slots[k].id].some((id) => by.get(id).game === early))).length;
  assert.ok(bad > 0); assert.equal(r.moved, bad);
  assert.equal(before.moved, 0); assert.ok(before.changed >= bad); // the same file an hour earlier is fine
  assert.deepEqual([before.deadline, clock(before.deadline, now)].map(String), [String(Date.UTC(2026, 11, 31, 18, 0)), clock(Date.UTC(2026, 11, 31, 18, 0), now)]);
  assert.deepEqual(reviewEntries(mine, by, now), { changed: 0, moved: 0, pending: 0, unsure: false, deadline: null, contests: {} });
});

test('replacing an out player changes only his lineups, and the summary says so', async () => {
  const open = usage(load(timed).mine, load(timed).by).find(([p, n]) => p.game !== early && n < 6)[0];
  const { ps, by, mine } = load(timed.map((p) => (p.id === open.id ? { ...p, out: true } : p))), uses = mine.filter((l) => l.ids.includes(open.id)).length;
  const r = await go(ps, mine), v = reviewEntries(r.lineups, by, now); // "out" is the default
  assert.deepEqual([r.changed, v.changed, v.moved, v.pending], [uses, uses, 0, uses]);
  assert.equal(Object.values(v.contests).reduce((a, b) => a + b, 0), uses);
  assert.ok(v.deadline > now);
  // Once downloaded, the change stays fine after the game starts, but a new change to a locked player does not.
  const late = Date.UTC(2026, 11, 31, 23, 50), sent = r.lineups.map((l) => ({ ...l, sent: l.slots.map((q) => q.id) }));
  assert.equal(reviewEntries(r.lineups, by, late).moved, uses);
  assert.deepEqual([reviewEntries(sent, by, late).moved, reviewEntries(sent, by, late).pending, reviewEntries(sent, by, late).changed], [0, 0, uses]);
  const next = await go(ps, sent, 'out', now + 6e4);
  assert.ok(next.lineups.every((l) => l.sent)); // a second swap remembers the first download
  // A later swap is compared with the last download: the spot it fills may have held a player who is locked by now in the older file.
  const A = (id, start) => ({ id, name: id, start: Date.UTC(2026, 11, 31, start), team: id, opp: 'x' }), three = new Map([A('old', 20), A('mid', 21), A('new', 21), A('gone', 20)].map((p) => [p.id, p]));
  const one = (is, sentId, at) => reviewEntries([{ slots: [{ slot: 'PG', id: is }], ids: [is], entry: { ids: ['old'], info: [], head: [] }, ...(sentId ? { sent: [sentId] } : {}) }], three, Date.UTC(2026, 11, 31, at, 20));
  assert.deepEqual([one('new', 'mid', 20).moved, one('new', null, 20).moved, one('gone', 'mid', 20).moved, one('new', 'gone', 20).moved, one('old', 'mid', 20).moved], [0, 1, 1, 1, 0]);
  // The imported lineups come back however many swaps were made.
  const back = lineupsFromEntries(next.lineups.map((l) => l.entry), ps, site);
  assert.deepEqual(back.map((l) => l.slots), mine.map((l) => l.slots));
  assert.equal(exportUpload(back, ps, 'fd', site, 'classic').split('\n')[1], text.split('\n')[1]);
});

test('a swap that changes nothing says why', () => {
  const { by, mine } = load(timed), [p] = usage(mine, by).find(([x]) => x.game === early), put = (patch) => new Map([...by].map(([id, x]) => [id, id === p.id ? { ...x, ...patch } : x]));
  assert.equal(whyNoSwaps(mine, by, now, 'out'), 'Nobody in these lineups is marked out.');
  assert.equal(whyNoSwaps(mine, put({ status: 'Q' }), now - 36e5, 'out'), `Nobody in these lineups is marked out. Still questionable: ${p.name} (${usage(mine, by).find(([x]) => x.id === p.id)[1]}).`);
  assert.equal(whyNoSwaps(mine, put({ out: true }), now, 'out'), `${p.name} is out, but ${early} is marked as started, so that spot is locked.`);
  assert.match(whyNoSwaps(mine, put({ out: true, start: 0, live: true }), now, 'out'), /tap the game under Late swap/);
  assert.match(whyNoSwaps(mine, by, now, 'all'), /No open spot/);
  assert.match(whyNoSwaps(mine, by, now + 864e5, 'out'), /locked/);
  assert.deepEqual([listNames(['A']), listNames(['A', 'B']), listNames(['A', 'B', 'C']), listNames(['A', 'B', 'C', 'D', 'E'])], ['A', 'A and B', 'A, B and C', 'A, B, C, D and 1 more']);
});

test('active news clears a questionable label that a later file brings back', () => {
  const p = first.players[0], it = [{ name: p.name, team: p.team, status: 'ACTIVE' }], active = applyNews(first.players, it);
  const q = importProjections(`Name,Team,Pos,Proj,Injury\n${p.name},${p.team},${p.elig[0]},30,Q`, active).players;
  assert.equal(q[0].status, 'Q');
  const clear = applyNews(q, it);
  assert.deepEqual([clear[0].status, applyNews(clear, it) === clear], ['', true]);
  const out = q.map((x, i) => (i ? x : { ...x, status: 'O', out: true }));
  assert.equal(applyNews(out, it)[0].out, true); // a file that rules him out still counts
  const off = applyNews(applyNews(first.players, [{ ...it[0], status: 'OUT' }]), [{ name: 'X', team: 'Y', status: 'OUT' }]).map((x, i) => (i ? x : { ...x, status: 'Q' }));
  assert.equal(applyNews(off, [{ name: 'X', team: 'Y', status: 'OUT' }])[0].status, 'Q'); // no active report, so the label stays
});
