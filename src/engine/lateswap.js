// Late swap: keep everyone whose game has started, and re-solve the open spots with players who have not played yet.
import { CLASSIC_POS, FLEX_POS, rosterSize, slotLimits, onlyIn } from './rules.js';
import { baseScore, eligible, expr, isPass, isSkill, arrangeHoops, summarize } from './optimizer.js';
import { auditLineup } from './audit.js';

// A game counts as started from its kickoff or tip-off time, or because the user marked it (`live`) when the file has no times.
// DraftKings lists Eastern wall-clock times and the importer stores them as if they were UTC, so "now" is read the same way.
export function easternNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(date).map((x) => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}
export const hasTime = (p) => p.start > 1e12; // 0 until a file or the news gives the time
export const started = (p, now) => !!p.live || (hasTime(p) && p.start <= now);

// "8:00 PM ET", with the weekday when it is not today. Both values are Eastern wall clocks stored as UTC.
export const clock = (t, now) => `${new Date(t).toLocaleString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit', ...(Math.floor(t / 864e5) === Math.floor(now / 864e5) ? {} : { weekday: 'short' }) })} ET`;

const STAY = 0.5; // points a new player must add before a healthy one is swapped out

// One lineup's open spots as an integer program.
function model({ site, s, stacks, pool, scores, slots, keep, spend, floor, mustPlay, blocked, groups, prev }) {
  const rows = [], add = (terms, op, rhs) => {
    const e = expr(terms);
    if (e) rows.push(` r${rows.length}: ${e} ${op} ${rhs}`);
    else if (op === '>=' ? rhs > 0 : op === '<=' ? rhs < 0 : rhs !== 0) rows.push(` r${rows.length}: + 1 x0 >= 2`); // impossible by construction
  };
  const sum = (test) => pool.flatMap((p, i) => (test(p) ? [[1, `x${i}`]] : []));
  const kept = (test) => keep.filter(test).length;
  add(sum(() => true), '=', slots.length);
  slotLimits(slots, site.sport === 'nba' ? undefined : CLASSIC_POS).forEach(({ set, max }) => add(sum((p) => onlyIn(p, set)), '<=', max));
  add(pool.map((p, i) => [p.salary, `x${i}`]), '<=', spend);
  if (floor > 0) add(pool.map((p, i) => [p.salary, `x${i}`]), '>=', floor);
  new Set(pool.map((p) => p.team)).forEach((t) => add(sum((p) => p.team === t), '<=', site.classic.maxPerTeam - kept((p) => p.team === t)));
  new Set(pool.map((p) => p.game)).forEach((g) => add(sum((p) => p.game === g), '<=', site.classic.maxPerGame - kept((p) => p.game === g)));
  if (stacks) { // football: teammates kick off together, so a stack is either all locked or all open
    pool.forEach((q, i) => {
      if (q.pos === 'QB' && s.stack) add([...sum((p) => p.team === q.team && isPass(p)), [-s.stack, `x${i}`]], '>=', 0);
      if (q.pos === 'QB' && s.bring) add([...sum((p) => p.team === q.opp && isSkill(p)), [-s.bring, `x${i}`]], '>=', 0);
      if (q.pos === 'DST') add([...sum((p) => p.team === q.opp && p.pos !== 'DST'), [9 - s.maxVsDst, `x${i}`]], '<=', 9);
    });
    if (s.oneRbPerTeam) new Set(pool.map((p) => p.team)).forEach((t) => add(sum((p) => p.team === t && p.pos === 'RB'), '<=', 1));
    if (s.maxGame) new Set(pool.map((p) => p.game)).forEach((g) => add(sum((p) => p.game === g), '<=', s.maxGame));
    FLEX_POS.filter((q) => !s.flex.includes(q)).forEach((q) => add(sum((p) => p.pos === q), '<=', slots.filter((x) => x === q).length));
  }
  pool.forEach((p, i) => { if (mustPlay.has(p.id)) add([[1, `x${i}`]], '=', 1); else if (blocked.has(p.id)) add([[1, `x${i}`]], '<=', 0); });
  groups.forEach((g) => { const ids = new Set(g.ids), k = kept((p) => ids.has(p.id)); add(sum((p) => ids.has(p.id)), g.op === 'min' ? '>=' : '<=', g.n - k); });
  prev.forEach((ids) => add(sum((p) => ids.has(p.id)), '<=', site.classic.slots.length - 1 - kept((p) => ids.has(p.id))));
  return `Maximize\n obj: ${expr(scores.map((v, i) => [v, `x${i}`])) || '0 x0'}\nSubject To\n${rows.join('\n')}\nBinary\n ${pool.map((_, i) => `x${i}`).join('\n ')}\nEnd\n`;
}

// how: 'out' replaces only players who are out, 'all' re-optimizes every open spot.
export async function lateSwap({ highs, site, type, players, s, lineups, how = 'out', now = easternNow(), onProgress = () => {} }) {
  if (type !== 'classic') throw new Error('Late swap works on main slates only.');
  const byId = new Map(players.map((p) => [p.id, p])), size = rosterSize(site, type);
  const timed = players.some(hasTime); // with times in the file, a player without one is in a game we know nothing about
  const open = (p) => !started(p, now), fresh = eligible(players, s).filter((p) => open(p) && (hasTime(p) || !timed));
  const used = new Map(), done = [], count = { changed: 0, stuck: 0, locked: 0 };
  const most = (p) => Math.max(1, Math.floor((lineups.length * Math.min(p.maxExp ?? 100, s.maxExp)) / 100 + 1e-9));
  for (const [k, l] of lineups.entries()) {
    const at = l.slots.map((q) => byId.get(q.id)), spots = l.slots.filter((_, i) => at[i] && open(at[i]));
    let next = l;
    const now1 = spots.map((q) => byId.get(q.id)), bad = now1.filter((p) => p.out), keep = at.filter((p) => p && !open(p));
    if (at.some((p) => !p)) count.stuck++;
    else if (!spots.length) count.locked++;
    else if (how === 'all' || bad.length) {
      const mine = new Set(now1.filter((p) => !p.out).map((p) => p.id));
      const pool = [...new Map([...fresh, ...now1.filter((p) => !p.out)].map((p) => [p.id, p])).values()];
      const scores = pool.map((p) => baseScore(p, s) + (mine.has(p.id) ? STAY : 0)), spent = keep.reduce((a, p) => a + p.salary, 0);
      const base = { site, s, stacks: false, pool, scores, slots: spots.map((q) => q.slot), keep, spend: site.cap - spent, floor: 0, mustPlay: how === 'out' ? mine : new Set(), blocked: new Set(), groups: [], prev: [] };
      const strict = {
        ...base, stacks: site.sport !== 'nba', floor: how === 'out' ? 0 : site.cap - s.leave - spent, groups: s.groups, prev: done.map((d) => new Set(d.ids)),
        mustPlay: new Set([...base.mustPlay, ...pool.filter((p) => p.lock).map((p) => p.id)]),
        blocked: new Set(pool.filter((p) => !mine.has(p.id) && (used.get(p.id) ?? 0) >= most(p)).map((p) => p.id)),
      };
      const solve = (m) => {
        const r = highs.solve(model(m), { output_flag: false, mip_rel_gap: 0.0001, time_limit: 10 });
        const got = pool.filter((_, i) => (r.Columns?.[`x${i}`]?.Primal ?? 0) > 0.5);
        return r.Status !== 'Infeasible' && got.length === spots.length ? got : null;
      };
      // Your settings first, then only the site's rules, then (for a player who is out) let the other open spots move too.
      const got = pool.length < spots.length ? null : solve(strict) ?? solve({ ...strict, prev: [] }) ?? solve({ ...base, stacks: strict.stacks }) ?? solve(base) ?? solve({ ...base, mustPlay: new Set() });
      if (!got) count.stuck++;
      else {
        const gone = now1.filter((p) => !got.includes(p)), come = got.filter((p) => !now1.includes(p));
        if (come.length) {
          const filled = arrangeHoops(got, base.slots);
          let i = 0;
          const slots = l.slots.map((q, j) => (open(at[j]) ? filled[i++] : q));
          next = { ...summarize([...keep, ...got], site, type, null, slots), ...(l.entry ? { entry: l.entry } : {}), ...(l.sent ? { sent: l.sent } : {}), swap: { out: gone.map((p) => p.id), in: come.map((p) => p.id) } };
          // Players already locked in may since have been ruled out, and the salary floor is only a preference here.
          const view = new Map([...byId].map(([id, p]) => [id, open(p) ? p : { ...p, out: false }]));
          const wrong = auditLineup(next, view, site, type, { ...s, leave: site.cap, maxGame: 0, flex: FLEX_POS });
          if (wrong.length || next.slots.length !== size) throw new Error(`Late swap for lineup ${k + 1} failed its rules check (${wrong.join('; ')}). Nothing was changed.`);
          count.changed++;
        }
      }
    }
    if (next === l) next = { ...l, swap: null };
    next.ids.forEach((id) => used.set(id, (used.get(id) ?? 0) + 1));
    done.push(next); onProgress(k + 1, lineups.length);
  }
  return { lineups: uniqueKeys(done), ...count };
}
// The same players can be entered in several contests, so entries keep separate keys.
export const uniqueKeys = (lineups) => { const seen = new Map(); return lineups.map((l) => { const k = l.slots.map((q) => q.id).join('|'), n = seen.get(k) ?? 0; seen.set(k, n + 1); return { ...l, key: n ? `${k}#${n}` : k }; }); };

// Lineups from an entries file, matched to the players in the same file.
export function lineupsFromEntries(entries, players, site, type = 'classic') {
  const byId = new Map(players.map((p) => [p.id, p])), captains = new Map(players.filter((p) => p.cptId).map((p) => [p.cptId, p])), out = [];
  const one = type === 'showdown', names = one ? [site.showdown.captain, ...Array(site.showdown.size - 1).fill(site.showdown.flex)] : site.classic.slots;
  for (const entry of entries) {
    const ps = entry.ids.map((id, i) => (one && !i && captains.get(id)) || byId.get(id));
    if (ps.length === names.length && ps.every(Boolean)) out.push({ ...summarize(ps, site, type, one ? ps[0] : null, ps.map((p, i) => ({ slot: names[i], id: p.id }))), entry });
  }
  return uniqueKeys(out);
}

// Puts freshly built lineups into entries that already exist. Every contest gets the build from the top.
const contestOf = (e) => e.info[(e.head ?? []).findIndex((c) => /^contest[ _]?id$/i.test(c))] ?? '';
const nameOf = (e) => e.info[(e.head ?? []).findIndex((c) => /^contest[ _]?name$/i.test(c))] ?? e.info[1] ?? '';
export const contestsIn = (lineups) => { const m = new Map(); lineups.forEach(({ entry }) => { const k = contestOf(entry), c = m.get(k) ?? { id: k, name: nameOf(entry), n: 0 }; c.n++; m.set(k, c); }); return [...m.values()]; };
export const mostEntries = (lineups) => { const n = {}; lineups.forEach((l) => { const c = contestOf(l.entry); n[c] = (n[c] ?? 0) + 1; }); return Math.max(...Object.values(n)); };
export function fillEntries(entered, built) {
  const n = {};
  return uniqueKeys(entered.map(({ entry, sent }) => { const c = contestOf(entry), i = n[c] ?? 0; n[c] = i + 1; return { ...built[i % built.length], entry, ...(sent ? { sent } : {}), swap: null }; }));
}

// What uploading these entries would change on the site, compared with the file they came from. `sent` holds the lineup as it was last
// downloaded: a change that was downloaded in time is still fine once its game has started, but a new one is not.
export function reviewEntries(lineups, byId, now) {
  const captains = new Map([...byId.values()].filter((p) => p.cptId).map((p) => [p.cptId, p]));
  const r = { changed: 0, moved: 0, pending: 0, unsure: false, deadline: null, contests: {} };
  for (const l of lineups) {
    const spots = l.slots.map((q, i) => { const was = (!i && captains.get(l.entry.ids[i])) || byId.get(l.entry.ids[i]); return { is: byId.get(q.id), was, last: byId.get(l.sent?.[i]) ?? was }; });
    if (spots.some((x) => x.is !== x.was)) { const c = contestOf(l.entry); r.changed++; r.contests[c] = (r.contests[c] ?? 0) + 1; }
    if (spots.some((x) => x.is !== x.was && x.is !== x.last && [x.is, x.last].some((p) => p && started(p, now)))) r.moved++;
    const fresh = spots.filter((x) => x.is !== x.last).flatMap((x) => [x.is, x.last]).filter((p) => p && !started(p, now));
    if (fresh.length) r.pending++;
    fresh.forEach((p) => { if (hasTime(p)) r.deadline = Math.min(r.deadline ?? Infinity, p.start); else r.unsure = true; });
  }
  return r;
}

export const listNames = (a, most = 4) => (a.length > most ? `${a.slice(0, most).join(', ')} and ${a.length - most} more` : a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : a[0] ?? '');
// Everyone in these lineups, most used first: [[player, lineups]].
export function usage(lineups, byId) {
  const n = new Map();
  lineups.forEach((l) => l.ids.forEach((id) => n.set(id, (n.get(id) ?? 0) + 1)));
  return [...n].map(([id, c]) => [byId.get(id), c]).filter(([p]) => p).sort((a, b) => b[1] - a[1]);
}
// Why a late swap changed nothing, in plain words.
export function whyNoSwaps(lineups, byId, now, how) {
  const used = usage(lineups, byId), open = used.filter(([p]) => !started(p, now));
  if (!open.length) return 'Every game in these lineups has started, so they are locked.';
  if (how === 'all') return `No open spot could be improved by at least ${STAY} points.`;
  const late = used.filter(([p]) => p.out && started(p, now)).map(([p]) => p), maybe = open.filter(([p]) => /^(Q|QUESTIONABLE|GTD|DTD)$/.test(p.status ?? ''));
  const games = [...new Set(late.map((p) => p.game))], tapped = late.some((p) => p.live && !hasTime(p));
  return [
    late.length ? `${listNames(late.map((p) => p.name))} ${late.length > 1 ? 'are' : 'is'} out, but ${listNames(games)} ${games.length > 1 ? 'are' : 'is'} marked as started, so ${late.length > 1 ? 'they are' : 'that spot is'} locked.${tapped ? ' If that is wrong, tap the game under Late swap.' : ''}`
      : 'Nobody in these lineups is marked out.',
    maybe.length ? `Still questionable: ${listNames(maybe.map(([p, c]) => `${p.name} (${c})`))}.` : '',
  ].filter(Boolean).join(' ');
}

// What the news checks read to say "in 52 of your 300 lineups": only how many lineups use each player. Times go out in UTC.
export function lineupCounts(lineups, byId, { sport, site, type, entered }, shift = Math.round((Date.now() - easternNow()) / 9e5) * 9e5) {
  const starts = [...byId.values()].filter(hasTime).map((p) => p.start + shift), utc = (t) => new Date(t).toISOString();
  return {
    sport, site, slate: type === 'showdown' ? 'single game' : 'main slate', entered, total: lineups.length,
    ...(starts.length ? { firstStart: utc(Math.min(...starts)), lastStart: utc(Math.max(...starts)) } : {}),
    players: usage(lineups, byId).map(([p, n]) => ({ name: p.name, team: p.team, n })),
  };
}
