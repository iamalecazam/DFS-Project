import { useState } from 'react';
import { SPORTS, posOf, posText } from './engine/rules.js';
import { f1, money, signed } from './lib.js';

export default function Optimals({ data, byId, type, site, busy, run }) {
  const [draws, setDraws] = useState(data?.draws ?? 100), [pos, setPos] = useState('All');
  const rows = (data?.rows ?? []).map((r) => ({ ...r, p: byId.get(r.id) })).filter((r) => r.p);
  const poss = ['All', ...Object.values(SPORTS).flatMap((x) => x.pos).filter((x) => rows.some((r) => posOf(r.p).includes(x)))];
  return (
    <>
      <div className="tools">
        <label htmlFor="draws">Simulated slates</label>
        <select id="draws" value={draws} onChange={(e) => setDraws(+e.target.value)}>{[50, 100, 250, 500].map((n) => <option key={n}>{n}</option>)}</select>
        <button type="button" className="build" disabled={busy} onClick={() => run(draws)}>Find optimal rates</button>
      </div>
      <p className="note">Plays out the slate many times and finds the best lineup each time, using your stack and roster rules. Players who are optimal more often than they are owned make good tournament plays. Run it again after you change players or rules.</p>
      {!!rows.length && <>
        <div className="seg wrap" role="group" aria-label="Position">{poss.map((x) => <button key={x} type="button" aria-pressed={pos === x} onClick={() => setPos(x)}>{x}</button>)}</div>
        <div className="scroll"><table>
          <thead><tr><th className="name">Player</th><th>Salary</th><th>Projection</th><th>Optimal</th>{type === 'showdown' && <th>{site.showdown.captain}</th>}<th>Own</th><th>Leverage</th></tr></thead>
          <tbody>{rows.filter((r) => pos === 'All' || posOf(r.p).includes(pos)).map(({ p, rate, cap }) => { const lev = rate - p.ownV; return (
            <tr key={p.id}><td className="name"><b>{p.name}</b><span>{posText(p)}, {p.team} vs {p.opp}</span></td><td>{money(p.salary)}</td><td>{f1(p.proj)}</td><td><b>{rate.toFixed(0)}%</b></td>{type === 'showdown' && <td>{cap.toFixed(0)}%</td>}<td>{p.ownV.toFixed(0)}%</td><td className={lev > 2 ? 'up' : lev < -2 ? 'down' : ''}>{signed(lev)}</td></tr>); })}</tbody>
        </table></div>
        <p className="note">From {data.draws} simulated slates, so small differences are noise: a 20% rate could be off by about {Math.round(196 * Math.sqrt(0.16 / data.draws))} points either way.</p>
      </>}
    </>
  );
}
