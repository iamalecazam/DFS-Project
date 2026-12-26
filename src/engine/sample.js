// A made-up slate so the app works before a file is imported. Players, salaries and lines are invented.
import { rng } from './stats.js';
const FIRST = 'Darnell,Marcus,Tyrese,Caleb,Jalen,Owen,Devin,Isaiah,Cole,Andre,Malik,Trent,Kobe,Elijah,Grant,Rashad,Nico,Hayes,Quincy,Dante,Emmett,Silas,Terrell,Brody,Xavier,Miles,Reggie,Tate,Omar,Wes'.split(',');
const LAST = 'Whitlock,Okafor,Brannigan,Tolliver,Mercer,Vance,Holloway,Ruiz,Pettway,Kessler,Dupree,Langford,Achebe,Sutter,Marlowe,Crowder,Yates,Fontaine,Beckwith,Sorrell,Nwosu,Haggerty,Pruitt,Delacroix,Stamps,Winslow,Tafoya,Ricks,Eubanks,Gallo,Hartsfield,Moseley,Quarles,Ingersoll,Bohannon,Salter,Trujillo'.split(',');
const GAMES = [['BUF', 'KC', 51.5, -2.5, 25], ['DET', 'DAL', 50, 3, 16], ['CIN', 'BAL', 48.5, -3, 13], ['PHI', 'SF', 46.5, -1, 25], ['HOU', 'IND', 44, 4.5, 13], ['MIA', 'NYJ', 41, -3.5, 13], ['GB', 'CHI', 43.5, 1.5, 13], ['TB', 'ATL', 47, -2, 13]];
const DEPTH = [['QB', 18.6, 0], ['RB', 15.2, 3], ['RB', 7.6, 1.7], ['RB', 2.6, 0.8], ['WR', 15.8, 5.6], ['WR', 11.6, 4.1], ['WR', 7.8, 2.8], ['WR', 3.6, 1.3], ['TE', 9.4, 3.7], ['TE', 3.4, 1.4], ['DST', 7, 0], ['K', 8, 0]];

// Basketball: positions and typical points down each team's rotation.
const HOOPS = [['PG', 45], ['SF/PF', 38], ['C', 33], ['SG', 28], ['PF', 24], ['PG/SG', 20], ['PF/C', 17], ['SG/SF', 14], ['SF', 10], ['C', 6]];
const HOOPS_GAMES = [['BOS', 'NY', 224.5, -2.5, 23.5], ['DEN', 'LAL', 231, -1.5, 27], ['OKC', 'DAL', 228, -6, 24.5], ['MIL', 'CLE', 226.5, 3, 24], ['PHO', 'GS', 230.5, 1, 27], ['ORL', 'MIA', 214, -1, 23.5]];
export function sampleHoops(siteKey, type) {
  const r = rng(2027), out = [], names = new Set(), dk = siteKey === 'dk';
  HOOPS_GAMES.forEach(([away, home, total, spread, hour], g) => {
    [[away, home, (total + spread) / 2], [home, away, (total - spread) / 2]].forEach(([team, opp, implied]) => {
      HOOPS.forEach(([, pts], d) => {
        let name;
        do name = `${FIRST[(r() * FIRST.length) | 0]} ${LAST[(r() * LAST.length) | 0]}`; while (names.has(name));
        names.add(name);
        const elig = HOOPS[(d + g * 3 + (team === home ? 5 : 0)) % HOOPS.length][0].split('/'); // different teams lean on different positions
        const proj = Math.round(pts * (0.85 + r() * 0.3) * (implied / 113) * 10) / 10, price = proj * (0.88 + r() * 0.24) * (type === 'classic' ? 200 : dk ? 270 : 325); // single-game prices run higher
        if (type === 'showdown' && g) return;
        const id = String((dk ? 43000000 : 130000) + g * 100 + (team === home ? 50 : 0) + d);
        out.push({
          id: dk ? id : `sample-${id}`, cptId: String(44000000 + +id), name, pos: elig[0], elig, team, opp, game: `${away}@${home}`,
          total, implied, start: hour, salary: Math.round(Math.max(type === 'showdown' ? 1000 : dk ? 3000 : 3500, price) / 100) * 100, proj,
        });
      });
    });
  });
  return out;
}
export function sampleSlate(siteKey, type, sport = 'nfl') {
  if (sport === 'nba') return sampleHoops(siteKey, type);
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
