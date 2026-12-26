// Reads DraftKings / FanDuel salary files and projection files; writes upload files.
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
export const OUT = new Set(['O', 'IR', 'D', 'OUT', 'PUP', 'NFI', 'SUSP', 'NA']);

function startOf(info) { // "KC@BUF 09/13/2026 01:00PM ET"
  const m = info.match(/(\d\d)\/(\d\d)\/(\d{4}) (\d\d):(\d\d)(AM|PM)/);
  return m ? Date.UTC(+m[3], m[1] - 1, +m[2], (+m[4] % 12) + (m[6] === 'PM' ? 12 : 0), +m[5]) : 0;
}

export function importSalaries(text) {
  const rows = parseCsv(text);
  // DraftKings' lineup template keeps the player list to the right of blank columns, so find the header anywhere.
  const h = rows.findIndex((r) => r.includes('Salary') && (r.includes('Name + ID') || r.includes('FPPG')));
  if (h < 0) throw new Error('This is not a DraftKings or FanDuel salary file. Download the player list from the contest page and try again.');
  const head = rows[h], site = head.includes('FPPG') ? 'fd' : 'dk';
  const recs = rows.slice(h + 1).map((r) => (k) => { const i = head.indexOf(k); return i < 0 ? '' : r[i] ?? ''; });
  const players = new Map(); let type = 'classic';
  for (const g of recs) {
    const salary = toNum(g('Salary'));
    if (!salary) continue;
    if (site === 'dk') {
      const slot = g('Roster Position'), info = g('Game Info'), teams = info.split(' ')[0].split('@');
      const team = g('TeamAbbrev'), key = `${g('Name')}|${team}|${g('Position')}`;
      if (/CPT/.test(slot)) { type = 'showdown'; players.set(key, { ...players.get(key), cptId: g('ID') }); continue; }
      players.set(key, {
        ...players.get(key), id: g('ID'), name: g('Name'), pos: posOf(g('Position')), team,
        opp: teams.find((x) => x !== team) ?? '', game: info.split(' ')[0] || team, start: startOf(info), salary, proj: toNum(g('AvgPointsPerGame')) ?? 0,
      });
    } else {
      const status = g('Injury Indicator').toUpperCase(), pos = posOf(g('Position'));
      if (/MVP/i.test(g('Roster Position'))) type = 'showdown';
      players.set(g('Id') || g('ID'), {
        id: g('Id') || g('ID'), name: g('Nickname') || `${g('First Name')} ${g('Last Name')}`.trim(), pos,
        team: g('Team'), opp: g('Opponent'), game: g('Game'), start: 0, salary, proj: toNum(g('FPPG')) ?? 0, status, out: OUT.has(status),
      });
    }
  }
  const list = [...players.values()].filter((p) => p.id);
  if (site === 'fd' && new Set(list.map((p) => p.game)).size === 1) type = 'showdown';
  if (!list.length) throw new Error('The file has the right columns but no players.');
  const known = list.filter((p) => ['QB', 'RB', 'WR', 'TE', 'K', 'DST', 'FB'].includes(p.pos));
  if (known.length < list.length / 2) throw new Error('This looks like another sport. Only NFL slates are supported.');
  known.forEach((p) => { if (p.pos === 'FB') p.pos = 'RB'; });
  return { site, type, players: known };
}

export const nameKey = (n) => n.toLowerCase().normalize('NFD').replace(/[^a-z ]/g, '').replace(/ (jr|sr|ii|iii|iv|v)$/, '').replace(/ /g, '');
const COLS = {
  id: ['id', 'playerid', 'dkid', 'fdid'], name: ['name', 'player', 'playername', 'nickname'], team: ['team', 'tm', 'teamabbrev'],
  proj: ['proj', 'projection', 'projectedpoints', 'projpts', 'fpts', 'points', 'median', 'projectedfpts', 'avg'],
  floor: ['floor'], ceil: ['ceil', 'ceiling'], own: ['own', 'ownership', 'projown', 'projectedownership', 'pown', 'ownershipproj'],
};
export function importProjections(text, players) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error('The projections are empty.');
  const head = rows[0].map((c) => c.toLowerCase().replace(/[^a-z]/g, ''));
  const col = Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, head.findIndex((c) => names.includes(c))]));
  if ((col.name < 0 && col.id < 0) || (col.proj < 0 && col.own < 0)) throw new Error('The first row needs a Name column and a Proj or Own column. Floor, Ceiling and Team are optional.');
  const byId = new Map(players.map((p) => [p.id, p])), byName = new Map();
  players.forEach((p) => { const k = nameKey(p.name); byName.set(k, [...(byName.get(k) ?? []), p]); });
  const patch = new Map(), missed = [];
  for (const r of rows.slice(1)) {
    const name = col.name < 0 ? '' : r[col.name] ?? '', team = col.team < 0 ? '' : (r[col.team] ?? '').toUpperCase();
    const hits = byName.get(nameKey(name)) ?? [];
    const p = byId.get(r[col.id]) ?? (hits.length > 1 ? hits.find((x) => x.team === team) : hits[0]);
    if (!p) { missed.push(name || r[col.id]); continue; }
    const v = {};
    for (const k of ['proj', 'floor', 'ceil', 'own']) { const x = col[k] < 0 ? null : toNum(r[col[k]]); if (x != null) v[k] = x; }
    if (v.proj != null) { v.floor ??= null; v.ceil ??= null; } // old ranges no longer fit a new projection
    patch.set(p.id, v);
  }
  // Ownership written as fractions (0.18) rather than percent (18)
  const own = [...patch.values()].map((v) => v.own).filter((x) => x != null);
  if (own.length > 3 && Math.max(...own) <= 1) patch.forEach((v) => { if (v.own != null) v.own *= 100; });
  return { players: players.map((p) => (patch.has(p.id) ? { ...p, ...patch.get(p.id) } : p)), matched: patch.size, missed };
}

const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function exportUpload(lineups, players, siteKey, site, type) {
  const by = new Map(players.map((p) => [p.id, p]));
  const head = type === 'classic' ? site.classic.slots : [site.showdown.captain, ...Array(5).fill(site.showdown.flex)];
  if (type === 'showdown' && siteKey === 'fd') head.splice(0, 6, 'MVP - 1.5X Points', ...Array(5).fill('AnyFLEX'));
  const cell = (q, i) => {
    const p = by.get(q.id), id = type === 'showdown' && !i && siteKey === 'dk' ? p.cptId ?? p.id : p.id;
    return siteKey === 'dk' ? `${p.name} (${id})` : `${id}:${p.name}`;
  };
  return [head, ...lineups.map((l) => l.slots.map(cell))].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
