// Applies player news (written by a scheduled monitor) to a slate, and works out who picks up the lost work.
import { OUT, gameKey, nameKey, teamKey } from './csv.js';
import { easternNow, hasTime } from './lateswap.js';

const CODE = { OUT: 'O', DOUBTFUL: 'D', QUESTIONABLE: 'Q', IR: 'IR', SUSPENDED: 'SUSP', PUP: 'PUP', ACTIVE: '' };
export const MAX_AGE = { nfl: 3 * 864e5, nba: 0.75 * 864e5 }; // older news could be about last week's games, or last night's
export const isFresh = (news, sport = 'nfl', now = Date.now()) => !!news && now - Date.parse(news.checkedAt) < MAX_AGE[sport];
const find = (players, name, team) => players.find((p) => nameKey(p.name) === nameKey(name ?? '') && teamKey(p.team) === teamKey(team));

// An NFL week ends early Tuesday. Someone ruled out before then missed last week's game, which says little about the next one,
// so they count as questionable until a newer check. Long-term statuses such as IR carry over.
export function thisWeek(news, sport = 'nfl', now = Date.now()) {
  if (!news || sport !== 'nfl') return news;
  const day = new Date(now - 36e6), tuesday = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate() - ((day.getUTCDay() + 5) % 7)) + 36e6; // 10:00 UTC
  if (Date.parse(news.checkedAt) >= tuesday) return news;
  return { ...news, lastWeek: true, items: (news.items ?? []).map((it) => (it.status === 'OUT' || it.status === 'DOUBTFUL'
    ? { ...it, status: 'QUESTIONABLE', note: `${it.status === 'OUT' ? 'Out' : 'Doubtful'} as of last week's news, so check for an update. ${it.note ?? ''}`.trim() } : it)) };
}

// FanDuel and Daily Fantasy Fuel files have no start times, so they come from the news checks: [{ away, home, start }], start in UTC.
// A start time never goes stale, but a game from an earlier day is not this slate's game. A file's own times are kept.
const HALF_DAY = 432e5;
export function applyTimes(players, games, now = Date.now()) {
  const at = new Map();
  for (const g of games ?? []) {
    const t = Date.parse(g.start), k = gameKey(g.away, g.home);
    if (t > now - HALF_DAY && !(at.get(k) <= t)) at.set(k, t);
  }
  let changed = false;
  const next = players.map((p) => {
    const t = at.get(gameKey(p.team, p.opp));
    if (!t || (hasTime(p) && !p.newsTime)) return p;
    const start = easternNow(new Date(t));
    if ((hasTime(p) && Math.abs(start - p.start) > HALF_DAY) || (p.start === start && !p.live)) return p; // the same teams' next meeting, or nothing new
    changed = true;
    return { ...p, start, newsTime: true, live: false }; // a known time replaces a game marked by hand
  });
  return changed ? next : players;
}

const MAYBE = new Set(['Q', 'QUESTIONABLE', 'GTD', 'DTD']);
// Each status change is applied once, so a player the user puts back in stays in until their status changes again.
export function applyNews(players, items) {
  const patch = new Map();
  for (const it of items) {
    const code = CODE[it.status], p = code === undefined ? null : find(players, it.name, it.team);
    if (!p) continue;
    if (p.news === code) {
      if (!code && !p.out && MAYBE.has(p.status)) patch.set(p.id, { status: '' }); // a file loaded since then still had them questionable
      continue;
    }
    const out = OUT.has(code), was = OUT.has(p.news);
    patch.set(p.id, { news: code, status: code, ...(out ? { out: true, lock: false, newsOut: !p.out || !!p.newsOut } : was ? { out: false, newsOut: false } : {}) });
  }
  // Checks only list players with news, so someone the news took out who is no longer on the list is healthy again.
  if (items.length) for (const p of players) if (p.newsOut && OUT.has(p.news) && !items.some((it) => it.name && teamKey(it.team) === teamKey(p.team) && nameKey(it.name) === nameKey(p.name))) {
    const status = p.listed ?? '';
    patch.set(p.id, { news: '', status, out: OUT.has(status), newsOut: false });
  }
  const next = patch.size ? players.map((p) => (patch.has(p.id) ? { ...p, ...patch.get(p.id) } : p)) : players;
  if (!next.some((p) => p.boost?.for)) return next;
  const gone = new Set(next.filter((p) => p.out).map((p) => p.id)); // someone covered for is back, so the raise goes away
  return next.some((p) => p.boost?.for?.some((id) => !gone.has(id))) ? next.map((p) => (p.boost?.for?.some((id) => !gone.has(id)) ? { ...p, proj: p.boost.from, boost: null, floor: null, ceil: null } : p)) : next;
}

// How much of a missing player's projection moves to the first and second teammate the news names. A backup QB is set to 75% of the starter.
// Checked against 2026 box scores. Basketball (175 games with one regular newly out): a replacement who averaged under 12 gained 24% of the
// missing player's average, and regulars 12%; with more than one player out, each gained about twice that. Football samples are small
// (about 20 games a position): QB 71%, RB 43% and 28%, WR 13% and nothing. TE is a rule of thumb.
const SHARE = { RB: [0.55, 0.15], TE: [0.5, 0], WR: [0.15, 0.05] }, hoopsShare = (from, i) => (from < 12 ? 0.25 : 0.12) / (i ? 2 : 1);
// Everyone who should gain work from players the news took out, adding up when a teammate covers for more than one.
export function raises(players, items) {
  const all = new Map(), on = new Map(players.map((p) => [`${nameKey(p.name)}|${teamKey(p.team)}`, p])), find = (name, team) => on.get(`${nameKey(name ?? '')}|${teamKey(team)}`);
  for (const item of items) {
    const p = find(item.name, item.team);
    if (!p?.newsOut || !p.out || p.proj < 5) continue; // already out in the projections file means it was accounted for there
    (item.next ?? []).slice(0, 2).forEach((name, i) => {
      const q = find(name, item.team);
      if (!q || q.out || q.id === p.id) return;
      const from = q.boost?.from ?? q.proj, r = all.get(q.id) ?? { q, from, add: 0, most: 0, gone: [] };
      if (r.gone.includes(p)) return;
      r.add += p.pos === 'QB' ? (i ? 0 : Math.max(0, p.proj * 0.75 - from)) : p.proj * (p.elig ? hoopsShare(from, i) : SHARE[p.pos]?.[i] ?? 0);
      r.most = Math.max(r.most, p.proj * 0.9); r.gone.push(p); all.set(q.id, r);
    });
  }
  return [...all.values()].map(({ q, from, add, most, gone }) => ({ q, id: q.id, name: q.name, from, to: +Math.min(most, from + add).toFixed(1), gone })).filter((r) => r.to - r.from >= 1);
}
export const raiseBy = (r) => ({ proj: r.to, boost: { from: r.from, ...(r.gone ? { for: r.gone.map((p) => p.id ?? p) } : {}) }, floor: null, ceil: null, fixed: false });
// The suggestions shown under one missing player. `up` is raises() for the whole list, so a teammate shows the same total everywhere.
export function boosts(players, item, up = raises(players, [item])) {
  const p = find(players, item.name, item.team);
  return up.filter((r) => r.gone.includes(p)).map(({ q, id, name, from, to, gone }) => ({ id, name, from, to: q.boost && q.proj > from ? q.proj : to, used: !!q.boost, gone: gone.map((x) => x.id) }));
}
// The raises a late swap makes by itself. Projections the user typed or put back (`fixed`), lowered ones and locked players are left alone.
export const autoRaises = (players, items, locked = () => false) => raises(players, items).filter((r) => !r.q.fixed && !locked(r.q) && !(r.q.boost && r.q.proj < r.from) && r.to - r.q.proj >= 1);

// The other direction: a player who is back takes work from the ones who covered (`loses` in the news).
// `kept` holds the returning player's name once the user has decided to leave the covering player in. Shares are rules of thumb.
const BACK = { RB: [0.55, 0.15], TE: [0.5, 0], WR: [0.25, 0.2] }, HOOPS_BACK = [0.25, 0.15];
export function cuts(players, item) {
  const p = item.status === 'ACTIVE' ? find(players, item.name, item.team) : null;
  if (!p || p.out) return [];
  return (item.loses ?? []).slice(0, 2).flatMap((name, i) => {
    const q = find(players, name, item.team);
    if (!q || q.out || q.id === p.id) return [];
    const from = q.boost?.from ?? q.proj;
    const to = +(p.pos === 'QB' ? 0 : Math.max(from * 0.4, from - p.proj * ((p.elig ? HOOPS_BACK : BACK[p.pos])?.[i] ?? 0))).toFixed(1);
    return from >= 5 && from - to >= 1 ? [{ id: q.id, name: q.name, back: p.name, from, to, used: !!q.boost && q.proj < from, kept: q.kept === p.name }] : [];
  });
}

// NBA stars shoot more when another star sits. Projections can lag this, so it starts from the season average and only
// suggests a raise when the projection is below the result. Rules of thumb, not fitted to data: each of the two best
// teammates left gains 8% of what the missing stars average, up to 15% of their own average.
const STAR = 30, GAIN = 0.08, MOST = 0.15, RECENT = 4 * 864e5;
const usual = (p) => p.avg || p.alts?.szn || 0;
export function starBoosts(players, items, now = Date.now()) {
  const teams = new Map();
  for (const it of items) {
    if (!OUT.has(CODE[it.status]) || !(now - Date.parse(it.at) < RECENT)) continue; // out for longer: teammates' averages already show it
    const p = find(players, it.name, it.team);
    if (p?.elig && p.out && usual(p) >= STAR) { const k = teamKey(p.team); if (!teams.get(k)?.includes(p)) teams.set(k, [...(teams.get(k) ?? []), p]); }
  }
  return [...teams].flatMap(([team, gone]) => players.filter((p) => teamKey(p.team) === team && !p.out && usual(p) >= 25).sort((a, b) => usual(b) - usual(a)).slice(0, 2).flatMap((q) => {
    const used = !!q.boost?.star;
    if (q.boost && !used) return [];
    const from = used ? q.boost.from : q.proj, avg = usual(q);
    const to = +(avg + Math.min(avg * MOST, GAIN * gone.reduce((a, p) => a + usual(p), 0))).toFixed(1);
    return from >= avg * 0.9 && to - from >= 1.5 ? [{ id: q.id, name: q.name, gone: gone.map((p) => p.name), from, to, used }] : []; // projected below their average usually means limited minutes
  }));
}
