// A made-up slate so the app works before a file is imported. Players, salaries and lines are invented.
import { rng } from './stats.js';
const FIRST = 'Darnell,Marcus,Tyrese,Caleb,Jalen,Owen,Devin,Isaiah,Cole,Andre,Malik,Trent,Kobe,Elijah,Grant,Rashad,Nico,Hayes,Quincy,Dante,Emmett,Silas,Terrell,Brody,Xavier,Miles,Reggie,Tate,Omar,Wes'.split(',');
const LAST = 'Whitlock,Okafor,Brannigan,Tolliver,Mercer,Vance,Holloway,Ruiz,Pettway,Kessler,Dupree,Langford,Achebe,Sutter,Marlowe,Crowder,Yates,Fontaine,Beckwith,Sorrell,Nwosu,Haggerty,Pruitt,Delacroix,Stamps,Winslow,Tafoya,Ricks,Eubanks,Gallo,Hartsfield,Moseley,Quarles,Ingersoll,Bohannon,Salter,Trujillo'.split(',');
const GAMES = [['BUF', 'KC', 51.5, -2.5, 25], ['DET', 'DAL', 50, 3, 16], ['CIN', 'BAL', 48.5, -3, 13], ['PHI', 'SF', 46.5, -1, 25], ['HOU', 'IND', 44, 4.5, 13], ['MIA', 'NYJ', 41, -3.5, 13], ['GB', 'CHI', 43.5, 1.5, 13], ['TB', 'ATL', 47, -2, 13]];
const DEPTH = [['QB', 18.6, 0], ['RB', 15.2, 3], ['RB', 7.6, 1.7], ['RB', 2.6, 0.8], ['WR', 15.8, 5.6], ['WR', 11.6, 4.1], ['WR', 7.8, 2.8], ['WR', 3.6, 1.3], ['TE', 9.4, 3.7], ['TE', 3.4, 1.4], ['DST', 7, 0], ['K', 8, 0]];

export function sampleSlate(siteKey, type) {
  const r = rng(2026), out = [], names = new Set(), dk = siteKey === 'dk';
  GAMES.forEach(([away, home, total, spread, hour], g) => {
    [[away, home, (total + spread) / 2], [home, away, (total - spread) / 2]].forEach(([team, opp, implied]) => {
      DEPTH.forEach(([pos, pts, rec], d) => {
        let name;
        do name = `${FIRST[(r() * FIRST.length) | 0]} ${LAST[(r() * LAST.length) | 0]}`; while (names.has(name));
        names.add(name);
        const swing = 0.82 + r() * 0.36, noise = r(), env = pos === 'DST' ? 1 + (22 - (total - implied)) * 0.03 : (implied / 23) ** 0.7;
        const full = pts * swing * env, proj = Math.round((dk ? full : full - (rec / 2) * swing) * 10) / 10;
        const price = full * (0.85 + noise * 0.3); // salaries lag the projection, which creates value plays
        let salary;
        if (type === 'showdown') salary = dk ? Math.max(400, price * 540) : Math.max(4000, 3000 + price * 560);
        else if (dk) salary = { QB: 2300 + price * 225, RB: 2600 + price * 285, WR: 2200 + price * 320, TE: 1800 + price * 330, DST: 1700 + price * 200 }[pos];
        else salary = { QB: 3600 + price * 235, RB: 3700 + price * 310, WR: 3900 + price * 300, TE: 3500 + price * 270, DST: 2600 + price * 220 }[pos];
        if ((type === 'classic' && pos === 'K') || (type === 'showdown' && g)) return;
        const id = String((dk ? 41000000 : 120000) + g * 100 + (team === home ? 50 : 0) + d);
        out.push({
          id: dk ? id : `sample-${id}`, cptId: String(42000000 + +id), name: pos === 'DST' ? `${team} Defense` : name, pos, team, opp, game: `${away}@${home}`,
          total, implied, start: hour, salary: Math.round(salary / 100) * 100, proj,
        });
      });
    });
  });
  return out;
}
