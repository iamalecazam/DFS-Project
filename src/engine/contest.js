// Contest simulator: draws a field from ownership, plays the slate out many times, pays prizes.
import { CAPTAIN_X, captainSalary, FLEX_POS, rosterSize, slotLimits, onlyIn } from './rules.js';
import { rng, outcomeModel, budgetTilt } from './stats.js';

export const CONTESTS = {
  double: { label: 'Double-up', mode: 'cash', size: 100, paid: 0.45, flat: 2 },
  fifty: { label: '50/50', mode: 'cash', size: 100, paid: 0.5, flat: 1.8 },
  h2h: { label: 'Head-to-head', mode: 'cash', size: 2, paid: 0.5, flat: 1.8 },
  se: { label: 'Single entry GPP', mode: 'gpp', size: 1000, paid: 0.22, first: 0.12, min: 1.8, rake: 0.15 },
  mid: { label: '20-max GPP', mode: 'gpp', size: 3000, paid: 0.22, first: 0.15, min: 1.8, rake: 0.15 },
  mass: { label: 'Large-field GPP', mode: 'gpp', size: 8000, paid: 0.21, first: 0.2, min: 1.6, rake: 0.16 },
};

// Prizes in entry fees, best place first.
export function payouts(c, size) {
  const paid = Math.max(1, Math.floor(size * c.paid));
  if (c.flat) return Array.from({ length: paid }, () => c.flat);
  const pool = size * (1 - c.rake), min = Math.min(c.min, pool / paid), A = Math.max(0, pool * c.first - min);
  const at = (b) => Array.from({ length: paid }, (_, r) => min + A * (r + 1) ** -b);
  let lo = 0, hi = 12;
  for (let i = 0; i < 50; i++) { // prizes shrink as the exponent grows
    const m = (lo + hi) / 2;
    if (at(m).reduce((a, x) => a + x, 0) > pool) lo = m; else hi = m;
  }
  const out = at(hi), scale = pool / out.reduce((a, x) => a + x, 0);
  return out.map((x) => x * scale);
}

function picker(items, weight, rand) {
  const cum = []; let t = 0;
  items.forEach((i) => { t += weight(i); cum.push(t); });
  return () => {
    const r = rand() * t; let lo = 0, hi = cum.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] > r) hi = m; else lo = m + 1; }
    return items[lo];
  };
}

// Field lineups are ownership-weighted, legal, near the cap, and usually stacked.
export function buildField(pool, site, type, count, rand) {
  const all = pool.map((_, i) => i), field = [];
  const of = (pos) => all.filter((i) => pos.includes(pool[i].pos));
  const wt = (i, t) => Math.max(0.05, pool[i].ownV) * Math.exp((-t * pool[i].salary) / 1000);
  const nba = site.sport === 'nba', size = rosterSize(site, type);
  // For each limit on position-locked players, which players count towards it.
  const limits = nba ? slotLimits(site.classic.slots).map(({ set, max }) => ({ max, has: pool.map((p) => onlyIn(p, set)) })) : [];
  const slots = type === 'showdown' ? [[all, 6.5]] : nba ? [[all, size]] : [[of(['QB']), 1], [of(['RB']), 2], [of(['WR']), 3], [of(['TE']), 1], [of(FLEX_POS), 1], [of(['DST']), 1]];
  const tilt = budgetTilt((t) => slots.reduce((a, [g, n]) => a + (n * g.reduce((x, i) => x + wt(i, t) * pool[i].salary, 0)) / (g.reduce((x, i) => x + wt(i, t), 0) || 1), 0), site.cap * 0.985);
  const w = (i) => wt(i, tilt);
  const pick = nba ? {} : Object.fromEntries(['QB', 'RB', 'WR', 'TE', 'DST'].map((q) => [q, picker(of([q]), w, rand)]));
  const flex = nba ? null : picker(of(FLEX_POS), w, rand), split = type === 'showdown' && pool.some((p) => p.mvp > 0); // captain ownership is known
  const share = (i, own) => (w(i) / Math.max(0.05, pool[i].ownV)) * Math.max(0.01, own), any = picker(all, split ? (i) => share(i, pool[i].ownV - (pool[i].mvp ?? 0)) : w, rand);
  const cptW = picker(all, split ? (i) => share(i, pool[i].mvp ?? 0) : (i) => w(i) * Math.max(0.5, pool[i].proj), rand);
  const mates = new Map(of(['QB']).map((q) => {
    const c = all.filter((i) => pool[i].team === pool[q].team && ['WR', 'TE'].includes(pool[i].pos));
    return [q, c.length ? picker(c, w, rand) : null];
  }));
  let tries = 0, floor = 0.97;
  while (field.length < count) {
    if (++tries % 400 === 0) { floor -= 0.02; if (floor < 0.3) break; }
    let ids;
    if (type === 'showdown') {
      ids = [cptW()];
      for (let g = 0; ids.length < 6 && g < 60; g++) { const i = any(); if (!ids.includes(i)) ids.push(i); }
      if (ids.length < 6 || new Set(ids.map((i) => pool[i].team)).size < 2) continue;
    } else if (nba) {
      ids = [];
      const t = {}, gm = {}, used = limits.map(() => 0);
      for (let g = 0; ids.length < size && g < 80; g++) {
        const i = any(), p = pool[i];
        if (ids.includes(i) || t[p.team] >= site.classic.maxPerTeam || gm[p.game] >= site.classic.maxPerGame || limits.some((l, k) => l.has[i] && used[k] >= l.max)) continue;
        ids.push(i); t[p.team] = (t[p.team] ?? 0) + 1; gm[p.game] = (gm[p.game] ?? 0) + 1;
        limits.forEach((l, k) => { used[k] += l.has[i]; });
      }
      if (ids.length < size) continue;
    } else {
      const q = pick.QB(), need = { RB: 2, WR: 3, TE: 1 };
      ids = [q];
      const mate = rand() < 0.75 && mates.get(q)?.();
      if (mate) { ids.push(mate); need[pool[mate].pos]--; }
      for (const pos of ['RB', 'WR', 'TE']) for (let k = 0, g = 0; k < need[pos] && g < 60; g++) { const i = pick[pos](); if (!ids.includes(i)) { ids.push(i); k++; } }
      for (let g = 0; ids.length < 8 && g < 60; g++) { const i = flex(); if (!ids.includes(i)) ids.push(i); }
      ids.push(pick.DST());
      if (ids.length !== 9) continue;
      const t = {}, gm = {};
      ids.forEach((i) => { t[pool[i].team] = (t[pool[i].team] ?? 0) + 1; gm[pool[i].game] = (gm[pool[i].game] ?? 0) + 1; });
      if (Math.max(...Object.values(t)) > site.classic.maxPerTeam || Math.max(...Object.values(gm)) > site.classic.maxPerGame) continue;
    }
    const sal = ids.reduce((a, i, k) => a + (type === 'showdown' && !k ? captainSalary(pool[i].salary) : pool[i].salary), 0);
    if (sal > site.cap || sal < site.cap * floor) continue;
    tries = 0; field.push(ids);
  }
  return field;
}

export function simulate({ site, type, players, lineups, contest, size, sims = 2000, seed = 11, onProgress = () => {} }) {
  const inMine = new Set(lineups.flatMap((l) => l.ids));
  const pool = players.filter((p) => inMine.has(p.id) || (!p.out && p.proj >= 2 && p.salary > 0));
  const at = new Map(pool.map((p, i) => [p.id, i]));
  const rand = rng(seed), cfg = CONTESTS[contest], h2h = contest === 'h2h';
  const n = lineups.length, L = rosterSize(site, type);
  const fieldN = h2h ? 1000 : Math.max(1, size - n); // head-to-head averages over 1,000 opponents
  const total = h2h ? 2 : fieldN + n;
  const field = buildField(pool, site, type, fieldN, rand);
  if (field.length < fieldN) throw new Error('Could not build an opposing field from this player pool. Check that projections and ownership cover enough players.');
  const flat = new Int32Array([...lineups.map((l) => l.slots.map((q) => at.get(q.id))), ...field].flat());
  const pay = payouts(cfg, total), cum = new Float64Array(total + 1);
  for (let i = 0; i < total; i++) cum[i + 1] = cum[i] + (pay[i] ?? 0);
  const model = outcomeModel(pool, rand), pts = new Float64Array(pool.length);
  const topN = Math.max(1, Math.floor(total * 0.01));
  const res = lineups.map((l) => ({ key: l.key, scores: new Float32Array(sims), win: 0, top: 0, cash: 0, won: 0 }));
  const net = new Float32Array(sims), all = new Float32Array(n + fieldN);
  let cashLine = 0;
  const X = type === 'showdown' ? CAPTAIN_X : 1;
  for (let k = 0; k < sims; k++) {
    const z = model.draw();
    for (let i = 0; i < pts.length; i++) pts[i] = model.points(i, z[i]);
    for (let a = 0, o = 0; a < all.length; a++, o += L) {
      let v = pts[flat[o]] * X;
      for (let j = 1; j < L; j++) v += pts[flat[o + j]];
      all[a] = Math.round(v * 100) / 100;
    }
    const sorted = (h2h ? all.slice(n) : all.slice()).sort();
    const M = sorted.length;
    cashLine += h2h ? sorted[M >> 1] : sorted[Math.max(0, M - pay.length)];
    for (let a = 0; a < n; a++) {
      const v = all[a], r = res[a];
      let lo = 0, hi = M; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; }
      const below = lo; hi = M; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] <= v) lo = m + 1; else hi = m; }
      const above = M - lo, ties = lo - below;
      let prize;
      if (h2h) { const p = (below + ties / 2) / M; prize = p * cfg.flat; r.win += p; r.cash += p; } else {
        prize = (cum[above + ties] - cum[above]) / ties; // tied entries split their places' prizes
        if (!above) r.win += 1 / ties;
        if (above < topN) r.top++;
        if (prize > 0) r.cash++;
      }
      r.won += prize; r.scores[k] = v; net[k] += prize;
    }
    if (k % 100 === 99) onProgress(k + 1, sims);
  }
  let profit = 0;
  net.forEach((x) => { if (x > n) profit++; });
  return {
    contest, size: total, sims, entries: n, cashLine: cashLine / sims,
    roi: (net.reduce((a, x) => a + x, 0) / sims / n - 1) * 100, profit: (profit / sims) * 100,
    lineups: res.map((r) => {
      const s = r.scores.sort();
      return {
        key: r.key, p10: s[Math.floor(sims * 0.1)], p50: s[sims >> 1], p90: s[Math.floor(sims * 0.9)],
        win: (r.win / sims) * 100, top: (r.top / sims) * 100, cash: (r.cash / sims) * 100, roi: (r.won / sims - 1) * 100,
      };
    }),
  };
}
