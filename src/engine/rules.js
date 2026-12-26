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
export const CAPTAIN_X = 1.5; // applies to both points and salary, on both sites
export const CLASSIC_POS = ['QB', 'RB', 'WR', 'TE', 'DST'];
export const FLEX_POS = ['RB', 'WR', 'TE'];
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
    mid: { label: '20-max', ...common, count: 20, floorW: 0, ceilW: 40, variance: 40, fade: 30, stack: 2, bring: 1, second: false, leave: 1500, uniques: 2, maxExp: 50, ownCap: 0 },
    mass: { label: '150-max', ...common, count: 150, floorW: 0, ceilW: 50, variance: 60, fade: 40, stack: 2, bring: 1, second: false, leave: 2000, uniques: 3, maxExp: 35, ownCap: 0 },
  },
};
// One game has far fewer good lineups, so showdown needs looser limits than a full slate.
const SHOWDOWN = { cash: { stack: 0, bring: 0, uniques: 1, leave: 2000 }, gpp: { stack: 1, bring: 0, uniques: 1, leave: 6000, maxExp: 70, second: false } };
export const presetsFor = (mode, type) => (type === 'classic' ? PRESETS[mode]
  : Object.fromEntries(Object.entries(PRESETS[mode]).map(([k, p]) => [k, { ...p, ...SHOWDOWN[mode], ...(p.count === 1 ? { maxExp: 100 } : {}) }])));
