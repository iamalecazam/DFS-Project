// Player outcome model: each score is lognormal (never negative, right-skewed),
// and scores move together through shared game, passing and game-script factors.
// Loadings are hand-set to give familiar NFL correlations (QB-WR about .4,
// QB-opposing WR about .1, QB-opposing DST negative). They are not fitted to data.
import { rosterSize } from './rules.js';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function normalFrom(rand) {
  let spare = null;
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    const r = Math.sqrt(-2 * Math.log(1 - rand())), t = 2 * Math.PI * rand();
    spare = r * Math.sin(t);
    return r * Math.cos(t);
  };
}
export function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

const Z85 = 1.0364;
const CV = { QB: 0.36, RB: 0.55, WR: 0.62, TE: 0.68, DST: 0.75, K: 0.5 };
// Log-scale spread. An 85th-percentile ceiling supplied by the user wins over the default.
export function sigmaOf(p) {
  if (p.ceil > p.proj && p.proj > 0) {
    const k = Z85 * Z85 - 2 * Math.log(p.ceil / p.proj);
    return Math.max(0.05, k > 0 ? Z85 - Math.sqrt(k) : Z85);
  }
  const cv = p.elig ? Math.min(0.8, 0.18 + 4.5 / Math.max(1, p.proj)) : CV[p.pos] ?? 0.6; // basketball stars are steadier than bench players
  return Math.sqrt(Math.log(1 + cv ** 2));
}
const quant = (m, s, z) => m * Math.exp(s * z - (s * s) / 2);

const SLOT_SHARE = { QB: 1, RB: 2.4, WR: 3.4, TE: 1.2, DST: 1 };
const zs = (a) => {
  const m = a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length || 1)) || 1;
  return a.map((v) => (v - m) / sd);
};
// Split `total` in proportion to weights with no single share above `max`.
function capShares(w, total, max) {
  const out = w.map(() => 0);
  const open = new Set(w.keys());
  let left = Math.min(total, max * w.length);
  while (open.size && left > 1e-9) {
    const sum = [...open].reduce((a, i) => a + w[i], 0);
    const over = [...open].filter((i) => (w[i] / sum) * left > max);
    if (!over.length) { open.forEach((i) => { out[i] = (w[i] / sum) * left; }); break; }
    over.forEach((i) => { out[i] = max; open.delete(i); left -= max; });
  }
  return out;
}

// Popular players must still fit a real lineup: find how hard to lean towards cheaper
// players so that `spend(tilt)`, the average field lineup's salary, lands on the target.
export function budgetTilt(spend, target) {
  if (spend(0) <= target) return 0;
  let lo = 0, hi = 3;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (spend(m) > target) lo = m; else hi = m; }
  return hi;
}

// Fill in everything derived: floor, ceiling, ownership estimate, value, boom/bust, leverage.
export function derive(players, site, type) {
  const out = players.map((p) => {
    const s = sigmaOf(p), proj = p.proj || 0;
    const per = p.salary / 1000 || 1;
    const above = (x) => (proj > 0 ? 1 - normCdf((Math.log(x / proj) + (s * s) / 2) / s) : 0);
    return {
      ...p, proj, sigma: s, sd: proj * Math.sqrt(Math.exp(s * s) - 1),
      floorV: p.floor > 0 ? p.floor : quant(proj, s, -Z85),
      ceilV: p.ceil > 0 ? p.ceil : quant(proj, s, Z85),
      value: proj / per, boom: above(per * site.boomX) * 100, bust: (1 - above(per * site.bustX)) * 100,
      ownV: 0, lev: 0,
    };
  });
  const nba = site.sport === 'nba', size = rosterSize(site, type);
  const pools = type === 'classic' && !nba
    ? Object.entries(SLOT_SHARE).map(([pos, n]) => [out.filter((p) => p.pos === pos), n])
    : [[out, size]];
  const jobs = pools.map(([grp, n]) => {
    const live = grp.filter((p) => p.proj >= 2 && !p.out);
    const zv = zs(live.map((p) => p.value)), zp = zs(live.map((p) => p.proj));
    const known = live.reduce((a, p) => a + (p.own ?? 0), 0);
    const guess = live.map((p, i) => (p.own == null ? i : -1)).filter((i) => i >= 0);
    const est = (tilt) => capShares(guess.map((i) => Math.exp(1.0 * zv[i] + 0.8 * zp[i] - (tilt * live[i].salary) / 1000)), Math.max(0, n * 100 - known), type === 'classic' ? (nba ? 60 : 45) : 85);
    const paid = live.reduce((a, p) => a + ((p.own ?? 0) / 100) * p.salary, 0);
    return { grp, n, live, guess, est, spend: (t) => paid + est(t).reduce((a, o, k) => a + (o / 100) * live[guess[k]].salary, 0) };
  });
  // The captain slot costs an extra half salary, about 1/12 of a six-man lineup.
  const tilt = budgetTilt((t) => jobs.reduce((a, j) => a + j.spend(t), 0) * (type === 'classic' ? 1 : 13 / 12), site.cap * 0.99);
  for (const { grp, n, live, guess, est } of jobs) {
    const share = est(tilt);
    guess.forEach((i, k) => { live[i].ownV = share[k]; });
    grp.forEach((p) => { if (p.own != null) p.ownV = p.own; });
    const boom = capShares(live.map((p) => p.boom + 0.01), n * 100, 100);
    live.forEach((p, i) => { p.lev = boom[i] - p.ownV; });
  }
  return out;
}

const LOAD = { // [game total, own passing game, opponent passing game, game script]
  QB: [0.4, 0.7, 0, 0], WR: [0.3, 0.4, 0, 0], TE: [0.3, 0.38, 0, 0],
  RB: [0.15, 0, 0, 0.3], DST: [-0.2, 0, -0.45, 0.35], K: [0.15, 0.15, 0, 0.15],
};
const NBA_LOAD = [0.22, 0.1, 0, 0], NBA_COMPETE = 0.15; // basketball teammates are close to independent
const COMPETE = { WR: 1, TE: 1, RB: 0.2 }; // teammates share a fixed number of touches

export function outcomeModel(players, rand) {
  const norm = normalFrom(rand);
  const teams = [...new Set(players.flatMap((p) => [p.team, p.opp]))];
  const games = [...new Set(players.map((p) => p.game))];
  const T = new Map(teams.map((t, i) => [t, i])), G = new Map(games.map((g, i) => [g, i]));
  const share = new Map();
  players.forEach((p, i) => {
    const c = p.elig ? NBA_COMPETE : COMPETE[p.pos];
    if (!c) return;
    const k = p.team + (p.pos === 'RB' ? 'r' : 'p');
    if (!share.has(k)) share.set(k, { c, ids: [] });
    share.get(k).ids.push(i);
  });
  const meta = players.map((p) => {
    const l = p.elig ? NBA_LOAD : LOAD[p.pos] ?? [0, 0, 0, 0];
    return { l, g: G.get(p.game), t: T.get(p.team), o: T.get(p.opp), side: p.team < p.opp ? 1 : -1, r: Math.sqrt(1 - l.reduce((a, b) => a + b * b, 0)) };
  });
  const e = new Float64Array(players.length), z = new Float64Array(players.length);
  // One slate: a correlated standard normal per player.
  const draw = () => {
    const g = games.map(norm), s = games.map(norm), t = teams.map(norm);
    for (let i = 0; i < e.length; i++) e[i] = norm();
    for (const { c, ids } of share.values()) {
      const n = ids.length;
      if (n < 2 || (c === 1 && n < 4)) continue;
      let m = 0;
      for (const i of ids) m += e[i] / n;
      const v = Math.sqrt(1 - (2 * c - c * c) / n);
      for (const i of ids) e[i] = (e[i] - c * m) / v;
    }
    for (let i = 0; i < e.length; i++) {
      const m = meta[i], l = m.l;
      z[i] = l[0] * g[m.g] + l[1] * t[m.t] + l[2] * t[m.o] + l[3] * m.side * s[m.g] + m.r * e[i];
    }
    return z;
  };
  return { draw, points: (i, zi) => (players[i].proj > 0 ? quant(players[i].proj, players[i].sigma, zi) : 0) };
}
