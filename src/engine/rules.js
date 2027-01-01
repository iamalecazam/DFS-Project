// Site and slate rules. Everything site-specific lives here.
export const SITES = {
  dk: {
    name: 'DraftKings', short: 'DK', cap: 50000, boomX: 4, bustX: 2,
    // At most 8 players from one game = "players from at least 2 games".
    classic: { maxPerTeam: 8, maxPerGame: 8, dst: 'DST', slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'FLEX', 'DST'] },
    showdown: { captain: 'CPT', flex: 'FLEX', size: 6 },
  },
  fd: {
    name: 'FanDuel', short: 'FD', cap: 60000, boomX: 3, bustX: 1.5,
    // At most 4 per team also guarantees 3 different teams in a 9-man lineup.
    classic: { maxPerTeam: 4, maxPerGame: 9, dst: 'DEF', slots: ['QB', 'RB', 'RB', 'WR', 'WR', 'WR', 'TE', 'FLEX', 'DEF'] },
    showdown: { captain: 'MVP', flex: 'FLEX', size: 6 },
  },
};
// FanDuel dropped its PG, PG, SG, SG, SF, SF, PF, PF, C roster at the start of the 2026-27 season.
const NBA = {
  dk: {
    ...SITES.dk, sport: 'nba', boomX: 6, bustX: 4,
    classic: { maxPerTeam: 7, maxPerGame: 7, slots: ['PG', 'SG', 'SF', 'PF', 'C', 'G', 'F', 'UTIL'] },
    showdown: { captain: 'CPT', flex: 'UTIL', size: 6 },
  },
  fd: {
    ...SITES.fd, sport: 'nba', boomX: 6, bustX: 4,
    classic: { maxPerTeam: 4, maxPerGame: 9, slots: ['PG', 'SG', 'SF', 'PF', 'C', 'G/F', 'F/C', 'UTIL', 'UTIL'] },
    showdown: { captain: 'MVP', flex: 'UTIL', size: 6 },
  },
};
export const SPORTS = {
  nfl: { name: 'NFL', sites: SITES, pos: ['QB', 'RB', 'WR', 'TE', 'K', 'DST'], sample: 'Grant Kessler,QB,HOU,IND,6900,21.8,13' },
  nba: { name: 'NBA', sites: NBA, pos: ['PG', 'SG', 'SF', 'PF', 'C'], sample: 'Grant Kessler,PG/SG,HOU,IND,6900,34.8,13' },
};
export const siteOf = (sport, siteKey) => (SPORTS[sport] ?? SPORTS.nfl).sites[siteKey];
export const rosterSize = (site, type) => (type === 'showdown' ? site.showdown.size : site.classic.slots.length);
export const posOf = (p) => p.elig ?? [p.pos]; // basketball players can fit several positions
export const posText = (p) => posOf(p).join('/');

export const CLASSIC_POS = ['QB', 'RB', 'WR', 'TE', 'DST'];
export const FLEX_POS = ['RB', 'WR', 'TE'];
// Which positions each roster slot takes.
const HOOPS = SPORTS.nba.pos;
const TAKES = { G: ['PG', 'SG'], F: ['SF', 'PF'], 'G/F': ['PG', 'SG', 'SF', 'PF'], 'F/C': ['SF', 'PF', 'C'], UTIL: HOOPS, FLEX: FLEX_POS, DEF: ['DST'] };
export const slotTakes = (slot) => TAKES[slot] ?? [slot];
// A group of players fits the slots exactly when, for every set of positions, the players who can only
// play those positions are no more than the slots that take one of them (Hall's theorem).
export const slotLimits = (slots, all = HOOPS) => Array.from({ length: 2 ** all.length - 2 }, (_, k) => all.filter((_, i) => ((k + 1) >> i) & 1))
  .map((set) => ({ set, max: slots.filter((x) => slotTakes(x).some((q) => set.includes(q))).length })).filter((r) => r.max < slots.length);
export const onlyIn = (p, set) => posOf(p).every((q) => set.includes(q));

export const CAPTAIN_X = 1.5; // applies to both points and salary, on both sites
export const BASE = { QB: 1, RB: 2, WR: 3, TE: 1, DST: 1 };
export const captainSalary = (s) => Math.round((s * CAPTAIN_X) / 100) * 100;

const common = { flex: ['RB', 'WR', 'TE'], groups: [], maxVsDst: 0, maxGame: 0, ownMax: 0, oneRbPerTeam: true, minProj: 3, seed: 1 };
export const PRESETS = {
  cash: {
    h2h: { label: 'Cash core', ...common, count: 1, floorW: 35, ceilW: 0, variance: 0, fade: 0, stack: 0, bring: 0, second: false, leave: 500, uniques: 1, maxExp: 100, ownCap: 0, minProj: 5 },
    spread: { label: '3 cash lineups', ...common, count: 3, floorW: 35, ceilW: 0, variance: 0, fade: 0, stack: 0, bring: 0, second: false, leave: 700, uniques: 2, maxExp: 100, ownCap: 0, minProj: 5 },
  },
  gpp: {
    single: { label: 'Single entry', ...common, count: 1, floorW: 0, ceilW: 40, variance: 0, fade: 20, stack: 1, bring: 1, second: false, leave: 1000, uniques: 1, maxExp: 100, ownCap: 0 },
    mid: { label: '25-max', ...common, count: 25, floorW: 0, ceilW: 40, variance: 40, fade: 30, stack: 2, bring: 1, second: false, leave: 1500, uniques: 2, maxExp: 50, ownCap: 0 },
    mass: { label: '150-max', ...common, count: 150, floorW: 0, ceilW: 50, variance: 60, fade: 40, stack: 2, bring: 1, second: false, leave: 2000, uniques: 3, maxExp: 35, ownCap: 0 },
  },
};
// One game has far fewer good lineups, so showdown needs looser limits than a full slate.
const SHOWDOWN = { cash: { stack: 0, bring: 0, uniques: 1, leave: 2000 }, gpp: { stack: 1, bring: 0, uniques: 1, leave: 6000, maxExp: 70, second: false } };
// Basketball scores vary less and stacking matters less. Higher totals need a bigger ownership penalty (fadeX) to have the same pull.
const hoops = { stack: 0, bring: 0, oneRbPerTeam: false, minProj: 10, fadeX: 2.2 };
const NBA_PRESETS = {
  cash: { h2h: { ...hoops, leave: 300 }, spread: { ...hoops, leave: 400 } },
  gpp: { single: { ...hoops, leave: 500 }, mid: { ...hoops, leave: 700 }, mass: { ...hoops, leave: 1000, uniques: 2, maxExp: 45 } },
};
// `tuned` holds settings measured on past contests, as { 'classic-gpp': { mass: { ... } } }. They live in the app's private database, not in this code.
export const presetsFor = (mode, type, sport = 'nfl', tuned = null) => Object.fromEntries(Object.entries(PRESETS[mode]).map(([k, p]) => {
  const nba = sport === 'nba', base = nba ? { ...p, ...NBA_PRESETS[mode][k] } : p;
  const set = type === 'classic' ? base : { ...base, ...SHOWDOWN[mode], ...(p.count === 1 ? { maxExp: 100 } : {}), ...(nba ? { stack: 0, minProj: 5 } : {}) };
  return [k, { ...set, ...pickTuned(set, tuned?.[`${type}-${mode}`]?.[k]) }];
}));
// Only numbers and switches for settings the preset already has; anything else is ignored.
const FIXED = ['label', 'count', 'seed', 'groups', 'flex'];
const pickTuned = (set, t) => Object.fromEntries(Object.entries(t ?? {}).filter(([k, v]) => k in set && !FIXED.includes(k) && typeof v === typeof set[k] && (typeof v !== 'number' || Number.isFinite(v))));
// New measured settings replace the ones saved on this device, once per version. Lineup counts, groups and Sharp mode stay.
export const retune = (settings, sport, tuned) => Object.fromEntries(Object.entries(settings).map(([key, cur]) => {
  const [type, mode] = key.replace(/^nba-/, '').split('-');
  if (key.startsWith('nba-') !== (sport === 'nba') || !PRESETS[mode]) return [key, cur];
  const k = Object.keys(PRESETS[mode]).find((x) => PRESETS[mode][x].label === cur.label), t = k && tuned?.[`${type}-${mode}`]?.[k];
  return [key, t ? { ...cur, ...pickTuned(presetsFor(mode, type, sport)[k], t) } : cur];
}));
