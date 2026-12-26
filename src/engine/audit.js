// Checks a finished lineup against the rules without trusting the solver.
// The idea comes from validateLineup in github.com/nothans/dfs-optimizer.
import { captainSalary, posOf, slotTakes } from './rules.js';

export function auditLineup(lineup, byId, site, type, s) {
  const bad = [], ps = lineup.slots.map((q) => byId.get(q.id));
  const size = type === 'showdown' ? site.showdown.size : site.classic.slots.length;
  if (ps.some((p) => !p)) return ['a player is missing from the pool'];
  if (ps.length !== size || new Set(ps.map((p) => p.id)).size !== size) bad.push(`needs ${size} different players`);
  const salary = ps.reduce((a, p, i) => a + (type === 'showdown' && !i ? captainSalary(p.salary) : p.salary), 0);
  if (salary > site.cap) bad.push(`salary ${salary} is over the cap`);
  if (salary < site.cap - s.leave) bad.push(`salary ${salary} is under your minimum`);
  const most = (key) => { const n = {}; ps.forEach((p) => { n[p[key]] = (n[p[key]] ?? 0) + 1; }); return Math.max(...Object.values(n)); };
  if (ps.some((p) => p.out)) bad.push('uses an excluded player');
  if (new Set(ps.map((p) => p.team)).size < 2) bad.push('needs players from both teams');
  if (type === 'classic') {
    lineup.slots.forEach((q, i) => {
      const ok = site.sport === 'nba' ? posOf(ps[i]).some((x) => slotTakes(q.slot).includes(x)) : q.slot === 'FLEX' ? s.flex.includes(ps[i].pos) : ps[i].pos === (q.slot === 'DEF' ? 'DST' : q.slot);
      if (!ok) bad.push(`${ps[i].name} cannot play ${q.slot}`);
    });
    if (most('team') > site.classic.maxPerTeam) bad.push(`more than ${site.classic.maxPerTeam} from one team`);
    if (most('game') > Math.min(site.classic.maxPerGame, s.maxGame || 9)) bad.push('too many from one game');
  }
  return bad;
}
