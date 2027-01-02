// Reads DraftKings / FanDuel salary files and projection files; writes upload files.
import { SPORTS } from './rules.js';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const t = text.replace(/^\ufeff/, '');
  const sep = !t.split('\n', 1)[0].includes(',') && t.split('\n', 1)[0].includes('\t') ? '\t' : ',';
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}
const toNum = (v) => { const x = parseFloat(String(v ?? '').replace(/[$,%]/g, '')); return Number.isFinite(x) ? x : null; };
const DEF = new Set(['DST', 'DEF', 'D']);
const posOf = (v) => { const p = v.toUpperCase().split('/')[0]; return DEF.has(p) ? 'DST' : p; };
// Every basketball position a player can fill, such as "PG/SG". Empty for other sports.
const eligOf = (v) => [...new Set(v.toUpperCase().split(/[/,\s]+/))].filter((x) => SPORTS.nba.pos.includes(x));
const isHoops = (list) => list.filter((p) => p.elig.length).length > list.length / 2;
// Keeps the players who belong to the file's sport. Only basketball players carry `elig`.
const forSport = (list, nba) => list.flatMap(({ elig, ...p }) => (nba ? (elig.length ? [{ ...p, pos: elig[0], elig }] : []) : SPORTS.nfl.pos.includes(p.pos) ? [p] : []));
export const OUT = new Set(['O', 'IR', 'D', 'OUT', 'PUP', 'NFI', 'SUSP', 'NA']);

function startOf(info) { // "KC@BUF 09/13/2026 01:00PM ET"
  const m = info.match(/(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)(AM|PM)/);
  return m ? Date.UTC(+m[3], m[1] - 1, +m[2], (+m[4] % 12) + (m[6] === 'PM' ? 12 : 0), +m[5]) : 0;
}

// The entries files (DraftKings' Edit Entries, FanDuel's CSV Edit) have your lineups on the left and the player list on the right.
// DraftKings writes "Name (ID)", plus "(LOCKED)" once a game has started. FanDuel writes "ID:Name" or just the ID.
const SLOT = /^((?:MVP|CPT)\b.*|ANY ?FLEX|QB|RB|WR|TE|FLEX|DST|DEF|D|PG|SG|SF|PF|C|G|F|UTIL|G\/F|F\/C|PG\/SG|SF\/PF)$/i;
const cellId = (c) => c.match(/\((\d+)\)/)?.[1] ?? c.trim().match(/^\d+-\d+/)?.[0] ?? '';
function readEntries(rows) {
  const h = rows.findIndex((r) => r.some((c) => /^entry[ _]?id$/i.test(c.trim())));
  if (h < 0) return [];
  const head = rows[h].map((c) => c.trim()), at = head.findIndex((c) => /^entry[ _]?id$/i.test(c)), from = head.findIndex((c, i) => i > at && SLOT.test(c));
  if (from < 0) return [];
  let to = from;
  while (to < head.length && SLOT.test(head[to])) to++;
  return rows.slice(h + 1).filter((r) => /^\d[\d-]*$/.test((r[at] ?? '').trim())).map((r) => {
    const cells = r.slice(from, to);
    return { info: r.slice(0, from), head: head.slice(0, to), cells, ids: cells.map(cellId) };
  }).filter((e) => e.ids.length && e.ids.every(Boolean));
}

// A file made for uploading: lineups only, with no player list. Null when the text is something else.
export function readUpload(text) {
  const rows = parseCsv(text), head = (rows[0] ?? []).map((c) => c.trim());
  if (rows.some((r) => r.includes('Salary'))) return null;
  const entries = readEntries(rows);
  if (entries.length) return { entries, entered: true };
  if (head.length < 5 || !head.every((c) => SLOT.test(c))) return null;
  const plain = rows.slice(1).map((cells) => ({ info: [], head, cells, ids: cells.map(cellId) })).filter((e) => e.ids.length === head.length && e.ids.every(Boolean));
  return plain.length ? { entries: plain, entered: false } : null;
}

export function importSalaries(text) {
  const rows = parseCsv(text);
  // DraftKings' lineup template keeps the player list to the right of blank columns, so find the header anywhere.
  const h = rows.findIndex((r) => r.includes('Salary') && (r.includes('Name + ID') || r.includes('FPPG')));
  if (h < 0) throw new Error('This does not look like a slate. It needs a first row with column names, including Player, Pos, Team, Opp, Salary and Proj, or a DraftKings or FanDuel player list.');
  const head = rows[h], site = head.includes('FPPG') ? 'fd' : 'dk';
  const recs = rows.slice(h + 1).map((r) => (k) => { const i = head.indexOf(k); return i < 0 ? '' : r[i] ?? ''; });
  const players = new Map(); let type = 'classic';
  for (const g of recs) {
    const salary = toNum(g('Salary'));
    if (!salary) continue;
    if (site === 'dk') {
      const slot = g('Roster Position'), info = g('Game Info'), matchup = info.split(' ')[0], teams = matchup.includes('@') ? matchup.split('@') : [];
      const team = g('TeamAbbrev'), key = `${g('Name')}|${team}|${g('Position')}`;
      if (/CPT/.test(slot)) { type = 'showdown'; players.set(key, { ...players.get(key), cptId: g('ID') }); continue; }
      players.set(key, {
        ...players.get(key), id: g('ID'), name: g('Name'), pos: posOf(g('Position')), elig: eligOf(g('Position')), team,
        opp: teams.find((x) => x !== team) ?? '', game: teams.length ? matchup : team, start: startOf(info), ...(/in progress|final/i.test(info) ? { live: true } : {}), salary, proj: toNum(g('AvgPointsPerGame')) ?? 0, avg: toNum(g('AvgPointsPerGame')) ?? 0, listed: '',
      });
    } else {
      const status = g('Injury Indicator').toUpperCase(), pos = posOf(g('Position'));
      if (/MVP/i.test(g('Roster Position'))) type = 'showdown';
      players.set(g('Id') || g('ID'), {
        id: g('Id') || g('ID'), name: g('Nickname') || `${g('First Name')} ${g('Last Name')}`.trim(), pos, elig: eligOf(g('Position')),
        team: g('Team'), opp: g('Opponent'), game: g('Game'), start: 0, salary, proj: toNum(g('FPPG')) ?? 0, avg: toNum(g('FPPG')) ?? 0, status, listed: status, out: OUT.has(status),
      });
    }
  }
  const list = [...players.values()].filter((p) => p.id);
  if (site === 'fd' && new Set(list.map((p) => p.game)).size === 1) type = 'showdown';
  if (!list.length) throw new Error('The file has the right columns but no players.');
  list.forEach((p) => { if (p.pos === 'FB') p.pos = 'RB'; });
  const nba = isHoops(list), known = forSport(list, nba);
  if (known.length < list.length / 2) throw new Error('This looks like another sport. Only NFL and NBA slates are supported.');
  return { sport: nba ? 'nba' : 'nfl', site, type, players: known, entries: readEntries(rows) };
}

export const nameKey = (n) => n.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv|v)$/, '').replace(/ /g, '');
const TEAM = { JAC: 'JAX', LA: 'LAR', WSH: 'WAS', ARZ: 'ARI', BLT: 'BAL', CLV: 'CLE', HST: 'HOU', LVR: 'LV', GBP: 'GB', KCC: 'KC', NEP: 'NE', NOS: 'NO', SFO: 'SF', TBB: 'TB',
  PHX: 'PHO', NYK: 'NY', GSW: 'GS', SAS: 'SA', NOP: 'NO', UTAH: 'UTA', BRK: 'BKN', CHO: 'CHA' };
export const teamKey = (t) => { const x = (t ?? '').toUpperCase().replace(/^VS\.? /, '').replace(/[^A-Z]/g, ''); return TEAM[x] ?? x; };
// Files write the same matchup as BKN@SAC, BKN-SAC or two columns, so games are compared by their two teams.
export const gameKey = (a, b) => [teamKey(a), teamKey(b)].sort().join('-');
const COLS = {
  id: ['id', 'playerid', 'dkid', 'fdid'], name: ['name', 'player', 'playername', 'nickname'], first: ['firstname'], last: ['lastname'],
  team: ['team', 'tm', 'teamabbrev'], opp: ['opp', 'opponent'], pos: ['position', 'pos'], salary: ['salary'], site: ['site'], status: ['injurystatus', 'injury', 'status', 'inj'],
  proj: ['ppgprojection', 'proj', 'projection', 'projectedpoints', 'projpts', 'fpts', 'points', 'median', 'projectedfpts', 'avg'],
  floor: ['floor'], ceil: ['ceil', 'ceiling'], own: ['ownershipprojection', 'own', 'ownership', 'projown', 'projectedownership', 'pown', 'ownershipproj'],
  spread: ['spread'], total: ['overunder', 'total'], implied: ['impliedteamscore', 'impliedtotal'], l5: ['lfppgavg5'], l10: ['lfppgavg10'], szn: ['sznfppgavg'],
};
// "L5_fppg_avg" and "L10_fppg_avg" differ only by a digit, so digits move to the end of the key.
const colKey = (c) => { const x = c.toLowerCase(); return x.replace(/[^a-z]/g, '') + x.replace(/\D/g, ''); };

function readProjections(text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('The projections are empty.');
  const head = rows[0].map(colKey), at = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1]));
  if ((at.name < 0 && at.id < 0 && at.last < 0) || (at.proj < 0 && at.own < 0)) throw new Error('The first row needs a Name column and a Proj or Own column. Floor, Ceiling and Team are optional.');
  const recs = rows.slice(1).map((r) => {
    const g = (k) => (at[k] < 0 ? '' : r[at[k]] ?? ''), n = (k) => toNum(g(k));
    return {
      site: g('site').toLowerCase(), id: g('id'), name: g('name') || `${g('first')} ${g('last')}`.trim(), team: teamKey(g('team')), opp: teamKey(g('opp')), pos: posOf(g('pos')), elig: eligOf(g('pos')),
      status: at.status < 0 ? null : g('status').toUpperCase(), salary: n('salary'), proj: n('proj'), floor: n('floor'), ceil: n('ceil'), own: n('own'),
      total: n('total'), spread: n('spread'), implied: n('implied'), alts: { proj: n('proj'), l5: n('l5'), l10: n('l10'), szn: n('szn') },
    };
  });
  const own = recs.map((r) => r.own).filter((x) => x != null), top = Math.max(0, ...own);
  if (!top) recs.forEach((r) => { r.own = null; }); // not published yet, so estimate it instead of assuming 0%
  else if (own.length > 3 && top <= 1) recs.forEach((r) => { if (r.own != null) r.own *= 100; }); // 0.18 means 18%
  return { recs, full: ['salary', 'team', 'opp', 'pos', 'proj'].every((k) => at[k] >= 0), form: at.l5 >= 0 || at.szn >= 0 };
}
const extras = (r, form) => ({
  ...(r.total != null ? { total: r.total } : {}), ...(r.implied != null ? { implied: r.implied } : {}),
  ...(r.status != null ? { status: r.status } : {}), ...(OUT.has(r.status) ? { out: true, lock: false } : {}), ...(form ? { alts: r.alts } : {}),
});

function matcher(players) {
  const byId = new Map(players.map((p) => [p.id, p])), byName = new Map(), dst = new Map();
  players.forEach((p) => {
    const k = nameKey(p.name); byName.set(k, [...(byName.get(k) ?? []), p]);
    if (p.pos === 'DST') dst.set(teamKey(p.team), p); // sites name defenses differently, so match them by team
  });
  return (r) => {
    if (r.pos === 'DST' && dst.has(r.team)) return dst.get(r.team);
    const hits = byName.get(nameKey(r.name)) ?? [];
    return byId.get(r.id) ?? (hits.length > 1 ? hits.find((x) => teamKey(x.team) === r.team && (!r.pos || x.pos === r.pos)) ?? hits.find((x) => teamKey(x.team) === r.team) : hits[0]);
  };
}
// A full projections file goes down to players projected near zero, so anyone it leaves out is not expected to play, and their
// season average would make them look like a bargain. A short file, or one without their team or position, says nothing about them.
function dropUnlisted(players, listed) {
  const deep = new Map(), seen = new Set(), dropped = [];
  for (const p of players) if (listed.has(p.id) && p.proj > 0) { const k = teamKey(p.team); seen.add(p.pos); deep.set(k, [...(deep.get(k) ?? []), p.proj]); }
  const gone = (p) => !listed.has(p.id) && p.avg > 0 && p.proj === p.avg && seen.has(p.pos) && (deep.get(teamKey(p.team)) ?? []).filter((x) => x < p.avg).length >= 3;
  return { players: players.map((p) => { if (!gone(p)) return p; if (!p.out) dropped.push(p.name); return { ...p, proj: 0, floor: null, ceil: null, boost: null }; }), dropped };
}
export function importProjections(text, players) {
  const { recs, form } = readProjections(text), find = matcher(players), patch = new Map(), missed = [];
  for (const r of recs) {
    const p = find(r);
    if (!p) { missed.push(r.name || r.id || r.team); continue; }
    const v = extras(r, form);
    if (OUT.has(p.news)) Object.assign(v, { status: p.news, out: p.out }); // the news monitor knows more than the file
    else if (r.status != null && OUT.has(p.status) && !OUT.has(r.status)) v.out = false; // cleared to play since the last import
    if (r.status === '' && p.listed && !OUT.has(p.listed) && !OUT.has(p.news)) v.status = p.listed; // a blank does not undo the site's own Questionable tag
    for (const k of ['proj', 'floor', 'ceil', 'own']) if (r[k] != null) v[k] = r[k];
    if (v.own != null) v.mvp = null; // it belonged to the ownership being replaced
    if (v.proj != null) { v.floor ??= null; v.ceil ??= null; v.boost = null; if (p.fixed) v.fixed = false; } // old ranges no longer fit a new projection
    patch.set(p.id, v);
  }
  return { matched: patch.size, missed, ...dropUnlisted(players.map((p) => (patch.has(p.id) ? { ...p, ...patch.get(p.id) } : p)), patch) };
}

// Ownership by contest (STAT-API's CSV): one row per player and contest, with captain and flex shares apart in a single game.
// `goal` is cash, single, mid or mass; the closest contest in the file is used.
const OWN_COLS = ['totalpct', 'ownershippct', 'ownpct', 'projectedownershippct', 'projectedownership', 'ownership', 'own', 'pct', 'flexpct'];
const tierTop = (t) => { const x = /([\d.]+)(k?)\+?$/i.exec(t ?? ''); return x ? x[1] * (x[2] ? 1000 : 1) : 0; };
export function readOwnership(text, goal) {
  const rows = parseCsv(text), head = (rows[0] ?? []).map(colKey), at = (...names) => names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const contest = at('contestid'), name = at('name', 'playername', 'player'), own = at(...OWN_COLS);
  if (contest < 0 || name < 0 || own < 0) return null;
  const col = (r, ...names) => names.map((n) => r[head.indexOf(n)]).find((v) => v) ?? '', groups = new Map();
  rows.slice(1).forEach((r) => { const k = col(r, 'contestid'); if (r[name]) groups.set(k, [...(groups.get(k) ?? []), r]); });
  const kind = (r) => (/^cash/.test(col(r, 'kind') || col(r, 'group')) ? 'cash' : 'gpp'), single = (r) => /single/i.test(col(r, 'entrytype') || col(r, 'contestname'));
  const fit = ([r]) => (kind(r) === (goal === 'cash' ? 'cash' : 'gpp') ? 1e9 : 0) + (goal !== 'cash' && single(r) === (goal === 'single') ? 1e8 : 0)
    + (goal === 'mass' && /150 Entries/i.test(col(r, 'contestname')) || goal === 'mid' && /\b2[05] Entries/i.test(col(r, 'contestname')) ? 1e7 : 0) + Math.min(9e6, tierTop(col(r, 'sizetier')));
  const best = [...groups.values()].sort((a, b) => fit(b) - fit(a))[0];
  if (!best) return null;
  const seats = best.some((r) => toNum(col(r, 'captainpct')) > 0); // a full slate may carry the captain columns empty
  return {
    contest: col(best[0], 'contestname'), type: seats ? 'showdown' : 'classic',
    recs: best.map((r) => ({ id: '', name: r[name], team: teamKey(col(r, 'team')), pos: posOf(col(r, 'position', 'pos')), salary: toNum(col(r, 'flexsalary', 'salary')), own: toNum(col(r, ...OWN_COLS)), mvp: seats ? toNum(col(r, 'captainpct')) : null })).filter((r) => r.own != null),
  };
}
// Only ownership changes. `priced` counts salaries that agree, because the other site's file has the same names.
export function applyOwnership(file, players) {
  const find = matcher(players), patch = new Map(); let priced = 0;
  file.recs.forEach((r) => { const p = find(r); if (p && teamKey(p.team) === r.team) { patch.set(p.id, { own: r.own, mvp: r.mvp }); priced += p.salary === r.salary; } });
  return { players: players.map((p) => (patch.has(p.id) ? { ...p, ...patch.get(p.id) } : p)), matched: patch.size, priced };
}

// A projections file with salaries and matchups (such as Daily Fantasy Fuel's) is a whole slate by itself,
// but it carries no player IDs, so its lineups cannot be uploaded.
export function importSlate(text) {
  try { return { ...importSalaries(text), noIds: false }; } catch (e) {
    let f = null;
    try { f = readProjections(text); } catch { throw e; }
    if (!f.full) throw e;
    const nba = isHoops(f.recs), recs = forSport(f.recs.filter((r) => r.salary > 0), nba);
    if (!recs.some((r) => r.proj > 0 && !OUT.has(r.status))) {
      throw new Error('Every player in this file is injured or has no projection. The download only includes rows shown on the page, so clear the filters, pick the full slate, let it load, and download again.');
    }
    // Without a site column, go by price. Basketball starts at $3,500 on FanDuel and $3,000 on DraftKings. In football FanDuel starts at
    // $4,000 ($3,000 for defenses) and DraftKings goes lower.
    const named = { draftkings: 'dk', fanduel: 'fd' }[recs[0].site];
    const site = named ?? (recs.some((r) => r.salary < (nba ? 3500 : r.pos === 'DST' ? 3000 : 4000)) ? 'dk' : 'fd');
    const players = recs.map((r) => ({
      id: `name:${nameKey(r.name)}:${r.team}:${r.pos}`, name: r.pos === 'DST' && nameKey(r.name) === r.team.toLowerCase() ? `${r.team} Defense` : r.name,
      pos: r.pos, ...(nba ? { elig: r.elig } : {}), team: r.team, opp: r.opp, game: [r.team, r.opp].sort().join('-'), start: 0, salary: r.salary, proj: r.proj ?? 0, own: r.own, floor: r.floor, ceil: r.ceil, ...extras(r, f.form),
    }));
    const type = new Set(players.map((p) => p.game)).size === 1 ? 'showdown' : 'classic';
    return { sport: nba ? 'nba' : 'nfl', site, type, players: [...new Map(players.map((p) => [p.id, p])).values()], noIds: true, guessed: !named };
  }
}
const hasMatchup = (p) => /[@-]/.test(p.game);
// Keep projections and edits when the site's own salary file (with IDs) replaces a slate without them.
// `again` means the same slate's file was loaded a second time. The site is often slow to list injuries, so a blank there says nothing new:
// only a change in the site's own list (`listed`) overrides what the projections, the news monitor or the user said.
export const sameSlate = (from, to) => { const had = new Set(from.map((p) => p.id)); return to.filter((p) => had.has(p.id)).length >= to.length * 0.8; };
const health = (o, p, again) => {
  if (!again || o.news != null) return { status: o.status || p.status, out: o.out || p.out };
  const was = OUT.has(o.status), is = OUT.has(p.status), before = o.listed ?? (o.alts ? '' : o.status ?? ''); // slates saved earlier have no `listed`
  if (is) return { status: p.status, out: was ? o.out : true };
  if (was) return OUT.has(before) ? { status: p.status, out: false } : { status: o.status, out: o.out };
  return { status: (p.status ?? '') !== before ? p.status : o.status, out: o.out };
};
export function carryOver(from, to, again = false) {
  const find = matcher(from), ids = new Map(), listed = new Set(); let n = 0;
  const players = to.map((p) => {
    const o = find({ ...p, id: null, team: teamKey(p.team) });
    if (!o) return p;
    n++; listed.add(p.id);
    if (o.salary === p.salary) ids.set(o.id, p.id);
    const { proj, floor, ceil, own, mvp, alts, total, implied, lock, minExp, maxExp, news, newsOut, boost, fixed, kept, late, owns, feed } = o;
    const game = !hasMatchup(p) && o.game ? { game: o.game, opp: o.opp, start: o.start } : {}; // DraftKings drops the matchup once a game starts
    return { ...p, ...game, proj, floor, ceil, own, ...(mvp != null ? { mvp } : {}), alts, total, implied, lock, minExp, maxExp, news, newsOut, boost, ...(fixed ? { fixed } : {}), ...(kept ? { kept } : {}), ...(late ? { late } : {}), ...(owns ? { owns, feed } : {}), ...health(o, p, again) };
  });
  // The same slate loaded again keeps its start times and the games marked as started. Salaries tell it apart from another day's slate.
  const clock = new Map(ids.size >= n * 0.8 ? from.filter((p) => p.start > 1e12 || p.live).map((p) => [gameKey(p.team, p.opp), p]) : []);
  const timed = players.map((p) => {
    const o = p.start > 1e12 || p.live ? null : clock.get(gameKey(p.team, p.opp));
    return o ? { ...p, start: o.start, ...(o.newsTime ? { newsTime: true } : {}), ...(o.live ? { live: true } : {}) } : p;
  });
  return { ...(onlyAverages(from) ? { players: timed, dropped: [] } : dropUnlisted(timed, listed)), matched: n, ids };
}
// Put the site's IDs into lineups that were built without them. Lineups with an unmatched or repriced player are dropped.
export const withIds = (lineups, ids) => lineups.filter((l) => l.ids.every((i) => ids.has(i))).map((l) => {
  const slots = l.slots.map((q) => ({ ...q, id: ids.get(q.id) }));
  return { ...l, slots, ids: l.ids.map((i) => ids.get(i)), key: slots.map((q) => q.id).join('|') };
});

const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const allEntered = (lineups) => lineups.length > 0 && lineups.every((l) => l.entry);
// The word comes first because phones cut long file names short.
export const uploadName = (lineups, base, namesOnly) => `${namesOnly ? '' : allEntered(lineups) ? 'edit-' : 'new-'}${base}-lineups${namesOnly ? '-names-only' : ''}.csv`;
export function exportUpload(lineups, players, siteKey, site, type) {
  const by = new Map(players.map((p) => [p.id, p]));
  const siteId = (q, i) => (type === 'showdown' && !i && siteKey === 'dk' ? by.get(q.id).cptId ?? q.id : q.id); // DraftKings captains have their own ID
  const write = (q, i) => (siteKey === 'dk' ? `${by.get(q.id).name} (${siteId(q, i)})` : `${q.id}:${by.get(q.id).name}`);
  if (allEntered(lineups)) { // edited entries go back with their entry IDs, and locked cells exactly as they came
    const rows = lineups.map((l) => [...l.entry.info, ...l.slots.map((q, i) => (l.entry.ids?.[i] === siteId(q, i) ? l.entry.cells[i] : write(q, i)))]);
    return [lineups[0].entry.head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
  }
  const head = type === 'classic' ? site.classic.slots : [site.showdown.captain, ...Array(5).fill(site.showdown.flex)];
  if (type === 'showdown' && siteKey === 'fd') head.splice(0, 6, 'MVP - 1.5X Points', ...Array(5).fill(site.sport === 'nba' ? 'UTIL' : 'AnyFLEX'));
  const cell = (q, i) => (siteId(q, i).startsWith('name:') ? by.get(q.id).name : write(q, i));
  return [head, ...lineups.map((l) => l.slots.map(cell))].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}

// A projections page often covers several games. True when one of them is the single game that is open.
export const coversGame = (page, slate) => {
  const teams = [...new Set(slate.map((p) => teamKey(p.team)))];
  return teams.length === 2 && page.some((p) => teamKey(p.team) === teams[0] && teamKey(p.opp) === teams[1]);
};

// Salary files only carry each player's season average. True while a slate still runs on those instead of real projections.
export function onlyAverages(players) {
  const known = players.filter((p) => p.avg > 0);
  if (known.length) return known.filter((p) => p.proj === p.avg).length > known.length * 0.8;
  return players.every((p) => !p.alts && p.own == null && p.floor == null && p.ceil == null); // slates saved before averages were kept
}
