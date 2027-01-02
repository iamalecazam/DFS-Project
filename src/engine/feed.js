// Slates from STAT-API. A scheduled check saves them in the app's own private database, one document per FanDuel slate.
// Each player is [id, name, positions, team, salary, injury status, injury, season average, projection, floor, ceiling, ...ownership],
// with one ownership number per contest in `own` (two in a single game: total and MVP). `use` holds each player's expected work by ID:
// [minutes, usage, usual minutes, usual usage] in basketball, [snap share, touches, nothing, usual touches] in football.
import { OUT, teamKey } from './csv.js';
import { SPORTS } from './rules.js';
import { applyTimes } from './news.js';
import { easternNow, started } from './lateswap.js';

// FanDuel starts every player ID with the slate's number, so any FanDuel file shows which slate it belongs to.
export const slateNo = (players) => /^(\d+)-\d+$/.exec(players?.[0]?.id ?? '')?.[1] ?? null;
const plain = (name) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // FanDuel's own files leave accents out

export function playersFrom(doc) {
  const against = new Map(doc.games.flatMap((g) => { const game = `${teamKey(g.away)}@${teamKey(g.home)}`; return [[g.away, { game, opp: teamKey(g.home) }], [g.home, { game, opp: teamKey(g.away) }]]; }));
  return doc.players.flatMap(([id, name, positions, team, salary, , , avg]) => {
    const all = positions.toUpperCase().split('/'), pos = ['D', 'DEF', 'DST'].includes(all[0]) ? 'DST' : all[0] === 'FB' ? 'RB' : all[0];
    if (!SPORTS[doc.sport].pos.includes(pos) || !against.has(team)) return [];
    return [{ id, name: plain(name), pos, ...(doc.sport === 'nba' ? { elig: all.filter((x) => SPORTS.nba.pos.includes(x)) } : {}), team: teamKey(team), ...against.get(team), start: 0, salary, proj: 0, avg: avg ?? 0, status: '', listed: '', out: false }];
  });
}

// Brings a slate up to date. Projections the user typed stay, and so do players whose games have started, except on the first load.
// An injury status is applied once, when it changes, so a player the user puts back in stays in.
export function applyFeed(players, doc, first = false, now = easternNow()) {
  const at = new Map(doc.players.map((r) => [r[0], r])), goals = Object.keys(doc.own), missing = new Set();
  const implied = (team) => doc.teams?.[team]?.[0], foe = new Map(doc.games.flatMap((g) => [[g.away, g.home], [g.home, g.away]]));
  // Out in the news, while these projections still expect them to play.
  players.forEach((p) => { if (p.out && OUT.has(p.news) && !OUT.has(at.get(p.id)?.[5])) missing.add(p.id); });
  return applyTimes(players, doc.games).map((p) => {
    const r = at.get(p.id);
    if (!r || (!first && started(p, now))) return p;
    const [, , , team, , code, , avg, proj, floor, ceil, ...own] = r, v = { avg: avg ?? p.avg, feed: code, use: doc.use?.[p.id] };
    if (implied(team)) Object.assign(v, { implied: implied(team), total: doc.teams[team][1] ?? +(implied(team) + (implied(foe.get(team)) ?? implied(team))).toFixed(1) });
    if (code !== (p.feed ?? '') || first) {
      if (OUT.has(code)) Object.assign(v, { status: code, out: true, lock: false, newsOut: false });
      else if (OUT.has(p.feed) && !OUT.has(p.news)) Object.assign(v, { status: code || p.news || '', out: false });
      else if (code && !p.news && !OUT.has(p.status)) v.status = code;
    }
    if (!p.fixed && !p.boost?.for?.some((id) => missing.has(id))) Object.assign(v, { proj, floor, ceil, boost: null, alts: undefined });
    v.owns = Object.fromEntries(goals.map((k, i) => [k, own[i] ?? (doc.type === 'showdown' ? [0, 0] : 0)]));
    if (first) Object.assign(v, { own: null, mvp: null });
    return { ...p, ...v };
  });
}

// Ownership for the kind of contest being built: cash, single, mid or mass. Small slates lack some kinds, so the nearest one is used.
// A number the user typed or imported comes first.
const NEAR = { cash: ['cash', 'single', 'mid', 'mass'], single: ['single', 'mid', 'mass', 'cash'], mid: ['mid', 'mass', 'single', 'cash'], mass: ['mass', 'mid', 'single', 'cash'] };
export const ownFrom = (owns, goal) => NEAR[goal].find((k) => owns?.[k] !== undefined);
export function pickOwn(players, goal) {
  const k = ownFrom(players.find((p) => p.owns)?.owns, goal);
  return k ? players.map((p) => {
    const v = p.own == null ? p.owns?.[k] : undefined;
    return v === undefined ? p : Array.isArray(v) ? { ...p, own: v[0], mvp: v[1] } : { ...p, own: v };
  }) : players;
}

// A player's expected work, as [text, change from his usual] pairs. Small changes read 0. Quarterbacks' snaps say nothing, so they have none.
export function workOf(p, sport) {
  const [a, b, usualA, usualB] = p.use ?? [], nba = sport === 'nba';
  if (a == null || (!nba && b == null) || !(p.proj > 0)) return [];
  const gap = (now, usual, big) => (now == null || usual == null || Math.abs(now - usual) < big ? 0 : Math.round(now - usual));
  return nba ? [[`${Math.round(a)} min`, gap(a, usualA, 5)], ...(b == null ? [] : [[`${Math.round(b)}% usage`, gap(b, usualB, 5)]])]
    : [[`${Math.round(a)}% snaps`, 0], [`${Math.round(b)} touches`, gap(b, usualB, 4)]];
}
