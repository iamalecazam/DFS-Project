// Lineup builder: every lineup is an exact integer program solved by HiGHS.
import { BASE, FLEX_POS, CAPTAIN_X, captainSalary, rosterSize, slotLimits, slotTakes, onlyIn, posOf } from './rules.js';
import { rng, outcomeModel } from './stats.js';
import { auditLineup } from './audit.js';
import { bakerRules, BAKER, BAKER_DROPS, LOW_OWN } from './baker.js';

const num = (v) => { const r = Math.round(v * 1e4) / 1e4; return Object.is(r, -0) ? 0 : r; };
export const expr = (terms) => terms.filter(([c]) => num(c) !== 0)
  .map(([c, v]) => `${c < 0 ? '-' : '+'} ${Math.abs(num(c))} ${v}`).join('\n ');
export const isPass = (p) => p.pos === 'WR' || p.pos === 'TE';
export const isSkill = (p) => isPass(p) || p.pos === 'RB';

export function eligible(players, s) {
  return players.filter((p) => !p.out && p.salary > 0 && (p.lock || (p.proj > 0 && p.proj >= s.minProj && !(s.ownMax > 0 && p.ownV > s.ownMax))));
}
export const baseScore = (p, s) => {
  const f = s.floorW / 100, c = s.ceilW / 100;
  return p.proj * (1 - f - c) + p.floorV * f + p.ceilV * c - (s.fade / 100) * 0.15 * (s.fadeX ?? 1) * p.ownV;
};

// ctx: { site, type, pool, s, scores, prev, blocked:Set, forced:Set, skip:Set }
export function buildModel({ site, type, pool, s, scores, prev = [], blocked = new Set(), forced = new Set(), skip = new Set(), baker = null }) {
  const showdown = type === 'showdown', nba = site.sport === 'nba', size = rosterSize(site, type);
  const ids = pool.map((_, i) => i);
  const rows = [], bins = [], unit = [];
  const add = (terms, op, rhs) => {
    const e = expr(terms);
    if (e) rows.push(` r${rows.length}: ${e} ${op} ${num(rhs)}`);
    else if ((op === '>=' && rhs > 0) || (op === '<=' && rhs < 0) || (op === '=' && rhs !== 0)) rows.push(` r${rows.length}: + 1 x0 >= 2`); // impossible by construction
  };
  // u(i) = "player i is in the lineup in any slot"
  const u = showdown ? (i, k = 1) => [[k, `x${i}`], [k, `c${i}`]] : (i, k = 1) => [[k, `x${i}`]];
  const sum = (test, k = 1) => ids.filter((i) => test(pool[i])).flatMap((i) => u(i, k));
  ids.forEach((i) => { bins.push(`x${i}`); if (showdown) bins.push(`c${i}`); });

  const obj = ids.flatMap((i) => (showdown ? [[scores[i], `x${i}`], [scores[i] * CAPTAIN_X, `c${i}`]] : [[scores[i], `x${i}`]]));
  const pay = ids.flatMap((i) => (showdown ? [[pool[i].salary, `x${i}`], [captainSalary(pool[i].salary), `c${i}`]] : [[pool[i].salary, `x${i}`]]));
  add(pay, '<=', site.cap);
  if (!skip.has('salary') && s.leave < site.cap) add(pay, '>=', site.cap - s.leave);

  const teams = [...new Set(pool.map((p) => p.team))], games = [...new Set(pool.map((p) => p.game))];
  if (showdown) {
    add(ids.map((i) => [1, `c${i}`]), '=', 1);
    add(ids.map((i) => [1, `x${i}`]), '=', site.showdown.size - 1);
    ids.forEach((i) => add(u(i), '<=', 1));
    teams.forEach((t) => add(sum((p) => p.team === t), '>=', 1));
    if (teams.length < 2) add([], '>=', 1);
  } else {
    add(sum(() => true), '=', size);
    if (nba) slotLimits(site.classic.slots).forEach(({ set, max }) => add(sum((p) => onlyIn(p, set)), '<=', max));
    else for (const pos of ['QB', 'RB', 'WR', 'TE', 'DST']) {
      add(sum((p) => p.pos === pos), '>=', BASE[pos]);
      add(sum((p) => p.pos === pos), '<=', BASE[pos] + (FLEX_POS.includes(pos) && s.flex.includes(pos) ? 1 : 0));
    }
    teams.forEach((t) => add(sum((p) => p.team === t), '<=', site.classic.maxPerTeam));
    games.forEach((g) => add(sum((p) => p.game === g), '<=', site.classic.maxPerGame));
    if (s.maxGame && !skip.has('game')) games.forEach((g) => add(sum((p) => p.game === g), '<=', s.maxGame));
    if (!nba && s.oneRbPerTeam && !skip.has('rb')) teams.forEach((t) => add(sum((p) => p.team === t && p.pos === 'RB'), '<=', 1));
    if (!skip.has('dst')) ids.filter((i) => pool[i].pos === 'DST').forEach((d) => {
      add([...sum((p) => p.team === pool[d].opp && p.pos !== 'DST'), [8 - s.maxVsDst, `x${d}`]], '<=', 8);
    });
  }

  if (!skip.has('stack')) {
    ids.filter((i) => pool[i].pos === 'QB').forEach((q) => {
      const { team, opp } = pool[q];
      const key = showdown ? `c${q}` : `x${q}`; // showdown: the rule binds when the QB is captain
      if (s.stack) add([...sum((p) => p.team === team && isPass(p)), [-s.stack, key]], '>=', 0);
      if (s.bring) add([...sum((p) => p.team === opp && isSkill(p)), [-s.bring, key]], '>=', 0);
    });
    if (showdown && s.stack) ids.filter((i) => isPass(pool[i])).forEach((w) => {
      add([...sum((p) => p.team === pool[w].team && p.pos === 'QB'), [-1, `c${w}`]], '>=', 0);
    });
  }
  if (!showdown && s.second && !skip.has('second')) {
    // y = 1 marks a second game with a skill player on each side, away from the QB's game
    const ys = games.map((g, k) => {
      const [a, b] = [...new Set(pool.filter((p) => p.game === g).flatMap((p) => [p.team, p.opp]))], y = `y${k}`;
      unit.push(` 0 <= ${y} <= 1`); // needs no integrality: the player counts it is bounded by are whole
      [a, b].forEach((t) => add([...sum((p) => p.team === t && isSkill(p)), [-1, y]], '>=', 0));
      add([...sum((p) => p.game === g && p.pos === 'QB'), [1, y]], '<=', 1);
      return [1, y];
    });
    add(ys, '>=', 1);
  }
  if (s.ownCap > 0 && !skip.has('own')) add(ids.flatMap((i) => u(i, pool[i].ownV)), '<=', s.ownCap);
  if (baker) {
    if (!skip.has('lows')) add(sum((p) => p.ownV < LOW_OWN), '>=', baker.lows);
    if (baker.lateMin && !skip.has('late')) add(sum((p) => baker.late.has(p.id)), '>=', baker.lateMin);
    if (baker.maxOwn && !skip.has('maxOwn')) add(ids.flatMap((i) => u(i, pool[i].ownV)), '<=', baker.maxOwn);
    if (baker.minProj && !skip.has('minProj')) add(ids.flatMap((i) => u(i, pool[i].proj)), '>=', baker.minProj - 0.01);
  }
  if (!skip.has('groups')) s.groups.forEach((g) => {
    const set = new Set(g.ids);
    add(sum((p) => set.has(p.id)), g.op === 'min' ? '>=' : '<=', g.n);
  });
  ids.forEach((i) => {
    const p = pool[i];
    if (p.lock && !skip.has('lock')) add(u(i), '=', 1);
    else if (blocked.has(p.id)) add(u(i), '<=', 0);
    else if (forced.has(p.id)) add(u(i), '=', 1);
  });
  const at = new Map(pool.map((p, i) => [p.id, i]));
  if (!skip.has('unique')) prev.forEach((l) => add(l.ids.filter((id) => at.has(id)).flatMap((id) => u(at.get(id))), '<=', size - s.uniques));

  return `Maximize\n obj: ${expr(obj) || '0 x0'}\nSubject To\n${rows.join('\n')}\n${unit.length ? `Bounds\n${unit.join('\n')}\n` : ''}Binary\n ${bins.join('\n ')}\nEnd\n`;
}

// Site slot order. FLEX goes to the latest kickoff among eligible extras, for late swap.
export function arrange(picks, site, type, captain) {
  if (type === 'showdown') {
    const rest = picks.filter((p) => p !== captain).sort((a, b) => b.salary - a.salary);
    return [captain, ...rest].map((p, i) => ({ slot: i ? site.showdown.flex : site.showdown.captain, id: p.id }));
  }
  if (site.sport === 'nba') return arrangeHoops(picks, site.classic.slots);
  const by = (pos) => picks.filter((p) => p.pos === pos).sort((a, b) => b.salary - a.salary);
  const extraPos = FLEX_POS.find((pos) => by(pos).length > BASE[pos]);
  const flex = by(extraPos).reduce((a, b) => ((b.start ?? 0) >= (a.start ?? 0) ? b : a));
  const queue = Object.fromEntries(Object.keys(BASE).map((pos) => [pos, by(pos).filter((p) => p !== flex)]));
  return site.classic.slots.map((slot) => ({ slot, id: (slot === 'FLEX' ? flex : queue[slot === 'DEF' ? 'DST' : slot].shift()).id }));
}

// Fill basketball slots so the latest tip-offs sit in the slots that take the most positions, for late swap.
export function arrangeHoops(picks, slots) {
  const ps = [...picks].sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || !!a.late - !!b.late || b.salary - a.salary), n = slots.length;
  const best = Array(1 << n).fill(-1), from = Array(1 << n).fill(-1);
  best[0] = 0;
  for (let m = 0, k; m < 1 << n; m++) { // the first k players fill the slot set m
    if (best[m] < 0) continue;
    k = 0; for (let x = m; x; x &= x - 1) k++;
    if (k < n) slots.forEach((slot, j) => {
      const takes = slotTakes(slot), to = m | (1 << j), v = best[m] + k * takes.length;
      if (to !== m && posOf(ps[k]).some((q) => takes.includes(q)) && v > best[to]) { best[to] = v; from[to] = j; }
    });
  }
  const out = Array(n); let m = (1 << n) - 1;
  if (best[m] < 0) throw new Error('These players do not fit the roster slots.');
  for (let k = n - 1; k >= 0; k--) { const j = from[m]; out[j] = { slot: slots[j], id: ps[k].id }; m ^= 1 << j; }
  return out;
}

const RELAX = [
  ['salary', 'the minimum salary rule'], ['stack', 'QB stack and bring-back rules'], ['second', 'the secondary game stack'],
  ['game', 'the players-per-game limit'], ['own', 'the total ownership limit'], ['groups', 'your player groups'], ['lock', 'your locked players'],
  ['dst', 'the "players against your defense" limit'], ['rb', 'the one-RB-per-team rule'], ['unique', 'the unique players setting'],
];

function solveOnce(highs, ctx) {
  const { pool, type, s } = ctx;
  const r = highs.solve(buildModel(ctx), { output_flag: false, mip_rel_gap: s.variance ? 0.003 : 0.0001, mip_allow_restart: false, time_limit: 10 });
  const col = r.Columns ?? {};
  const on = (v) => (col[v]?.Primal ?? 0) > 0.5;
  const cap = type === 'showdown' ? pool.find((_, i) => on(`c${i}`)) : null;
  const picks = pool.filter((_, i) => on(`x${i}`) || on(`c${i}`));
  // A time-limited solve may stop with no solution, so check the lineup is complete.
  return picks.length === rosterSize(ctx.site, type) && (type !== 'showdown' || cap) && r.Status !== 'Infeasible' ? { picks, cap } : null;
}

// How often is each player in the best lineup? Re-solves the slate under many simulated outcomes.
// The approach follows simulateLineups in github.com/nothans/dfs-optimizer, with correlated scores.
export async function optimalRates({ highs, site, type, players, s, draws = 100, onProgress = () => {} }) {
  const pool = eligible(players, s), model = outcomeModel(pool, rng(s.seed * 104729 + 7));
  const hits = new Map(), caps = new Map();
  for (let k = 0; k < draws; k++) {
    const z = model.draw(), scores = pool.map((_, i) => model.points(i, z[i]));
    const got = solveOnce(highs, { site, type, pool, s: { ...s, variance: 1 }, scores, skip: new Set(['own']) });
    if (!got) throw new Error('No legal lineup fits these rules. Press Build to see which rule to loosen.');
    got.picks.forEach((p) => hits.set(p.id, (hits.get(p.id) ?? 0) + 1));
    if (got.cap) caps.set(got.cap.id, (caps.get(got.cap.id) ?? 0) + 1);
    onProgress(k + 1, draws);
  }
  return { draws, rows: [...hits].map(([id, n]) => ({ id, rate: (n / draws) * 100, cap: ((caps.get(id) ?? 0) / draws) * 100 })).sort((a, b) => b.rate - a.rate) };
}

export async function optimize({ highs, site, type, players, s: chosen, onProgress = () => {} }) {
  const on = !!chosen.baker && type === 'classic', nfl = site.sport !== 'nba', s = on && nfl ? { ...chosen, stack: Math.max(chosen.stack, BAKER.nfl.stack) } : chosen;
  const pool = eligible(players, s);
  const lineups = [], notes = [], byId = new Map(pool.map((p) => [p.id, p]));
  if (pool.length < rosterSize(site, type)) return { lineups, notes: ['Not enough players have projections. Import projections or lower the minimum projection.'] };
  const used = new Map(), n = s.count;
  const model = outcomeModel(pool, rng(s.seed * 7919 + 13));
  const base = pool.map((p) => baseScore(p, s));
  const top = on && solveOnce(highs, { site, type, pool, s: { ...s, variance: 0, leave: site.cap, groups: [] }, scores: pool.map((p) => p.proj), skip: new Set(['lock', 'stack', 'second', 'game', 'own', 'rb', 'dst']) });
  const baker = top ? bakerRules({ site, players, pool, n, best: top.picks.reduce((a, p) => a + p.proj, 0) }) : null, bent = new Map();
  if (baker) pool.forEach((p, i) => { base[i] += baker.bonus(p); });
  const maxOf = (p) => Math.max(1, Math.min(baker ? baker.cap(p) : Infinity, Math.floor((n * Math.min(p.maxExp ?? 100, s.maxExp)) / 100 + 1e-9)));
  const minOf = (p) => Math.min(n, Math.ceil((n * (p.minExp ?? 0)) / 100 - 1e-9));
  const size = rosterSize(site, type);
  const tooClose = (ids, l) => l.ids.filter((id) => ids.has(id)).length > size - s.uniques;
  // Add "differs from lineup N" rows only once a solution breaks them. Same optimum, much smaller models.
  // After a few tries add them all: tight rules can otherwise run through the earlier lineups one by one.
  const solve = (ctx) => {
    const prev = [];
    for (let tries = 1; ; tries++) {
      const got = solveOnce(highs, { site, type, pool, s, ...ctx, prev });
      if (!got || ctx.skip?.has('unique')) return got;
      const ids = new Set(got.picks.map((p) => p.id)), hit = lineups.filter((l) => !prev.includes(l) && tooClose(ids, l));
      if (!hit.length) return got;
      prev.push(...(tries < 4 ? hit : lineups.filter((l) => !prev.includes(l))));
    }
  };

  let drops = 0; // Sharp mode rules already found impossible. Limits only get tighter from one lineup to the next, so they stay dropped.
  for (let k = 0; k < n; k++) {
    const z = model.draw();
    const scores = base.map((b, i) => b + (s.variance / 100) * pool[i].sd * z[i]);
    const blocked = new Set(pool.filter((p) => !p.lock && ((p.maxExp ?? 100) <= 0 || (used.get(p.id) ?? 0) >= Math.max(maxOf(p), minOf(p)))).map((p) => p.id));
    const paced = new Set(), due = new Set();
    pool.forEach((p) => {
      const need = minOf(p) - (used.get(p.id) ?? 0);
      if (need <= 0 || p.lock) return;
      if (need >= n - k) due.add(p.id);
      if ((used.get(p.id) ?? 0) < Math.floor((minOf(p) * (k + 1)) / n)) paced.add(p.id);
    });
    const ctx = { scores, blocked, baker }, all = new Set([...due, ...paced]);
    let got = drops ? null : solve({ ...ctx, forced: all });
    if (!got && baker) for (let d = Math.max(1, drops); !got && d <= BAKER_DROPS.length; d++) {
      ctx.skip = new Set(BAKER_DROPS.slice(0, d).map(([key]) => key));
      got = solve({ ...ctx, forced: all });
      if (got) { bent.set(d, (bent.get(d) ?? 0) + 1); if (!all.size) drops = d; }
    }
    if (!got && paced.size) got = solve({ ...ctx, forced: due });
    if (!got && due.size) got = solve({ ...ctx, forced: new Set() });
    if (!got) {
      const fix = RELAX.filter(([key]) => solve({ ...ctx, skip: new Set([...(ctx.skip ?? []), key]) })).map(([, label]) => label);
      if (solve({ scores })) fix.unshift('maximum exposure');
      notes.push(`${k ? `Stopped after ${k} of ${n} lineups` : 'No legal lineup fits these rules'}. ${fix.length ? `Loosening any one of these would allow more: ${fix.join('; ')}.` : 'Several rules conflict at once. Loosen stacks, locks and minimum salary together.'}`);
      break;
    }
    const { picks, cap } = got;
    picks.forEach((p) => used.set(p.id, (used.get(p.id) ?? 0) + 1));
    const lineup = summarize(picks, site, type, cap), bad = auditLineup(lineup, byId, site, type, s);
    if (bad.length) throw new Error(`Lineup ${k + 1} failed its rules check (${bad.join('; ')}). Nothing was saved.`);
    lineups.push(baker ? { ...lineup, fit: baker.grade(lineup, byId) } : lineup);
    onProgress(k + 1, n);
  }
  if (bent.size) {
    const worst = Math.max(...bent.keys()), total = [...bent.values()].reduce((a, x) => a + x, 0);
    notes.push(`${total} of ${lineups.length} lineups could not meet every Sharp mode rule on this slate, so some go without ${BAKER_DROPS.slice(0, worst).filter(([key]) => (key !== 'late' || baker.lateMin) && (key !== 'maxOwn' || baker.maxOwn)).map(([, label]) => label).join(' or ')}.`);
  }
  if (baker?.noTimes && lineups.length) notes.push('This file has no game times. Open Settings and tap the games that start later, so Sharp mode can keep three spots open for late swap.');
  const short = pool.filter((p) => (used.get(p.id) ?? 0) < minOf(p) && lineups.length === n);
  if (short.length) notes.push(`Minimum exposure not reached for ${short.map((p) => p.name).join(', ')}, because other rules got in the way.`);
  return { lineups, notes };
}

export function summarize(picks, site, type, cap, slots = arrange(picks, site, type, cap)) {
  const x = (p) => (p === cap ? CAPTAIN_X : 1);
  const tot = (f) => picks.reduce((a, p) => a + f(p) * x(p), 0);
  return {
    key: slots.map((q) => q.id).join('|'), slots, ids: picks.map((p) => p.id),
    salary: picks.reduce((a, p) => a + (p === cap ? captainSalary(p.salary) : p.salary), 0),
    proj: tot((p) => p.proj), floor: tot((p) => p.floorV), ceil: tot((p) => p.ceilV),
    own: picks.reduce((a, p) => a + p.ownV, 0), stack: stackLabel(picks, type),
  };
}
function stackLabel(picks, type) {
  const teams = {};
  picks.filter((p) => type === 'showdown' || p.pos !== 'DST').forEach((p) => { teams[p.team] = (teams[p.team] ?? 0) + 1; });
  if (type === 'classic' && picks[0].elig) return Object.entries(teams).filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', ') || 'No teammates';
  if (type === 'showdown') return Object.entries(teams).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(' / ');
  const qb = picks.find((p) => p.pos === 'QB');
  const mates = picks.filter((p) => p.team === qb.team && isSkill(p)).length;
  const back = picks.filter((p) => p.team === qb.opp && isSkill(p)).length;
  return mates || back ? `${qb.team} QB +${mates}${back ? `, ${qb.opp} +${back}` : ''}` : 'No stack';
}
