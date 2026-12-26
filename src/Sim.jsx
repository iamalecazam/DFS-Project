import { useState } from 'react';
import { CONTESTS } from './engine/contest.js';
import { f1, signed } from './lib.js';

const COLS = [['p10', '10th pct', f1], ['p50', 'Median', f1], ['p90', '90th pct', f1], ['cash', 'Cash', (v) => `${v.toFixed(0)}%`], ['top', 'Top 1%', (v) => `${v.toFixed(1)}%`], ['win', 'Win', (v) => `${v.toFixed(2)}%`], ['roi', 'ROI', (v) => `${signed(v)}%`]];

export default function Sim({ lineups, byId, mode, type, sim, simulate, busy, keep }) {
  const kinds = Object.entries(CONTESTS).filter(([, c]) => c.mode === mode);
  const [kind, setKind] = useState(sim?.contest ?? (mode === 'cash' ? 'double' : 'mid'));
  const [size, setSize] = useState(sim?.size ?? CONTESTS[kind].size);
  const [sort, setSort] = useState('roi'), [n, setN] = useState('');
  const c = CONTESTS[kind], h2h = kind === 'h2h', min = lineups.length + 2;
  const cols = COLS.filter(([k]) => mode === 'gpp' || !['top', 'win'].includes(k));
  const at = new Map(lineups.map((l, i) => [l.key, [l, i]]));
  const rows = sim ? sim.lineups.filter((r) => at.has(r.key)).sort((a, b) => b[sort] - a[sort]) : [];
  const keepN = Math.min(lineups.length, Math.max(1, Math.round(+n) || Math.ceil(lineups.length / 3)));
  return (
    <>
      <div className="tools">
        <label htmlFor="contest">Contest</label>
        <select id="contest" value={kind} onChange={(e) => { setKind(e.target.value); setSize(CONTESTS[e.target.value].size); }}>{kinds.map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select>
        {!h2h && <><label htmlFor="entries">Entries</label><input id="entries" type="number" min={min} max="10000" value={size} onChange={(e) => setSize(e.target.value)} /></>}
        <button type="button" className="build" disabled={busy} onClick={() => { const v = h2h ? 2 : Math.min(10000, Math.max(min, Math.round(+size) || c.size)); setSize(v); simulate(kind, v); }}>Run 2,000 sims</button>
      </div>
      <p className="note">Plays the slate 2,000 times against a field drawn from projected ownership. It treats your projections as correct, so real results will be lower. Use ROI to compare lineups, not to forecast profit. {c.flat ? `Pays ${c.flat}x to the top ${Math.round(c.paid * 100)}%.` : `Pays the top ${Math.round(c.paid * 100)}%, ${Math.round(c.first * 100)}% of prizes to first, after ${Math.round(c.rake * 100)}% rake.`}</p>
      {!!rows.length && <>
        <dl className="big">
          <div><dt>ROI, all entries</dt><dd className={sim.roi >= 0 ? 'up' : 'down'}>{signed(sim.roi)}%</dd></div>
          <div><dt>Chance of a profitable slate</dt><dd>{sim.profit.toFixed(0)}%</dd></div>
          <div><dt>{sim.contest === 'h2h' ? 'Median opponent score' : 'Average cash line'}</dt><dd>{f1(sim.cashLine)}</dd></div>
        </dl>
        {lineups.length > 1 && <div className="tools"><label htmlFor="keep">Keep the best by ROI</label><input id="keep" type="number" min="1" max={lineups.length} placeholder={keepN} value={n} onChange={(e) => setN(e.target.value)} /><button type="button" onClick={() => keep(keepN)}>Keep {keepN}, drop {lineups.length - keepN}</button></div>}
        <div className="scroll"><table>
          <thead><tr><th className="name">Lineup</th>{cols.map(([k, t]) => <th key={k} aria-sort={sort === k ? 'descending' : undefined}><button type="button" onClick={() => setSort(k)}>{t}{sort === k ? ' ↓' : ''}</button></th>)}</tr></thead>
          <tbody>{rows.map((r) => { const [l, i] = at.get(r.key), lead = byId.get(l.slots[0].id); return <tr key={r.key}><td className="name"><b>{i + 1}. {lead?.name}</b><span>{l.stack}</span></td>{cols.map(([k, , show]) => <td key={k} className={k === 'roi' ? (r.roi >= 0 ? 'up' : 'down') : ''}>{show(r[k])}</td>)}</tr>; })}</tbody>
        </table></div>
      </>}
    </>
  );
}
