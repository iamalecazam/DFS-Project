// "Sharp mode": tournament rules Alex Baker has described in public, for main slates.
// Numbers come from Stokastic's write-ups of High Stakes episode 1 (youtu.be/BkhUlIhoHWg), "NFL DFS Strategy: A Quick-Start
// Guide From Awesemo", "How I Won the NFL DFS Millionaire Maker" and the NBA Office Hours article. Links are in the README.
import { buildField } from './contest.js';
import { rng } from './stats.js';

export const LOW_OWN = 10; // "low-owned" means under 10%, the line Baker uses for the Millionaire Maker lineup
export const BAKER = {
  nfl: { stack: 2, lows: 3, near: 10, ownPct: 95, qbExp: 20 }, // 5 of 25 lineups per QB; one low-owned player per two popular ones
  nba: { lows: 1, projPct: 80, ownPct: 70, late: 3 }, // top 20% by projection, less popular than 30% of the field
};
const MAYBE = ['Q', 'QUESTIONABLE', 'GTD', 'DTD'];
// A hard ownership limit on guessed ownership mostly blocks pairs of stars, so NBA only gets one once real numbers are in.
export const realOwn = (players) => players.filter((p) => p.own != null && !p.out).length >= 8;
const lateBonus = 0.25; // points; breaks ties towards players who can still be swapped

// Players in later games: at least half an hour after the first start, or marked by the user when the file has no times.
export function lateIds(players) {
  const timed = players.filter((p) => p.start > 1e12), first = Math.min(...timed.map((p) => p.start));
  return new Set((timed.length ? timed.filter((p) => p.start >= first + 18e5) : players.filter((p) => p.late)).map((p) => p.id));
}

const rank = (sorted, v) => { let n = 0; while (n < sorted.length && sorted[n] < v) n++; return (n / sorted.length) * 100; };

// Works out this slate's limits. `best` is the highest projection any legal lineup can reach.
export function bakerRules({ site, players, pool, n, best }) {
  const nba = site.sport === 'nba', r = BAKER[nba ? 'nba' : 'nfl'];
  const seen = players.filter((p) => !p.out && p.proj >= 2 && p.salary > 0), field = buildField(seen, site, 'classic', 1000, rng(97));
  const col = (f) => field.map((ids) => ids.reduce((a, i) => a + f(seen[i]), 0)).sort((a, b) => a - b), at = (a, q) => a[Math.min(a.length - 1, Math.floor((a.length * q) / 100))];
  const proj = col((p) => p.proj), own = col((p) => p.ownV), late = nba ? lateIds(pool) : new Set(), qbs = pool.filter((p) => p.pos === 'QB').length;
  const cap = (p) => (p.pos === 'QB' ? Math.max(Math.ceil((n * r.qbExp) / 100), Math.ceil(n / Math.max(1, qbs - 1)))
    : MAYBE.includes(p.status) && n > 1 ? Math.ceil(n / 2) : Infinity); // questionable players: build for both outcomes
  return {
    lows: r.lows, late, lateMin: late.size ? r.late : 0, noTimes: nba && !late.size && new Set(pool.map((p) => p.game)).size > 1,
    minProj: field.length ? (nba ? Math.min(at(proj, r.projPct), best) : best - r.near) : 0, maxOwn: field.length && (!nba || realOwn(players)) ? at(own, r.ownPct) : 0,
    bonus: (p) => (late.has(p.id) ? lateBonus : 0), cap,
    grade: (l, byId) => {
      const ps = l.ids.map((id) => byId.get(id));
      return { proj: rank(proj, l.proj), own: 100 - rank(own, l.own), lows: ps.filter((p) => p.ownV < LOW_OWN).length, ...(late.size ? { late: ps.filter((p) => late.has(p.id)).length } : {}) };
    },
  };
}
// If the rules cannot all hold, they are dropped in this order, so projection goes last.
export const BAKER_DROPS = [['late', 'open spots in later games'], ['lows', 'enough low-owned players'], ['maxOwn', 'total ownership below the field’s most popular lineups'], ['minProj', 'a top projection']];
