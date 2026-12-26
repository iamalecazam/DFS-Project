import { useState } from 'react';
import { CAPTAIN_X, captainSalary } from './engine/rules.js';
import { f1, money, signed } from './lib.js';

const SORT = { order: ['Build order', () => 0], proj: ['Projection', (l) => -l.proj], ceil: ['Ceiling', (l) => -l.ceil], floor: ['Floor', (l) => -l.floor], own: ['Lowest ownership', (l) => l.own], roi: ['Simulated ROI', (l, r) => -(r?.roi ?? 0)] };

export default function Lineups({ lineups, byId, site, download, copy, sim, remove, noIds, sample, siteKey }) {
  const [sort, setSort] = useState('order');
  const res = new Map(sim?.lineups.map((r) => [r.key, r]));
  const key = SORT[sort][1];
  const list = lineups.map((l, i) => ({ l, i, r: res.get(l.key) })).sort((a, b) => key(a.l, a.r) - key(b.l, b.r) || a.i - b.i);
  return (
    <>
      <div className="tools">
        <label htmlFor="lsort">Sort by</label>
        <select id="lsort" value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORT).filter(([k]) => k !== 'roi' || sim).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <span className="grow" />
        <button type="button" onClick={copy}>Copy CSV</button>
        <button type="button" onClick={download}>{noIds ? 'Download names only' : `Download ${site.name} upload file`}</button>
      </div>
      {noIds && <div className="msg bad"><p><b>{site.name} will reject these lineups as a file.</b> {sample ? 'They use the made-up sample players. Import a real slate first.' : `They have names but no ${site.name} player IDs. Get the player list ${siteKey === 'fd' ? 'or the CSV template from the contest’s CSV Upload page' : 'from the contest page (Export to CSV)'}, then load it with Import slate. The IDs are added to the lineups below.`}</p></div>}
      <div className="cards">{list.map(({ l, i, r }) => (
        <article key={l.key}>
          <h3><span>Lineup {i + 1}</span><small>{l.stack}</small><button type="button" className="quiet" aria-label={`Delete lineup ${i + 1}`} onClick={() => remove(l.key)}>×</button></h3>
          <table><tbody>{l.slots.map((q, k) => {
            const p = byId.get(q.id), cap = q.slot === 'CPT' || q.slot === 'MVP';
            return <tr key={q.id}><td className={`slot ${q.slot}`}>{q.slot}</td><td className="name">{p?.name}<span>{p?.team}</span></td><td>{money(p ? (cap ? captainSalary(p.salary) : p.salary) : 0)}</td><td>{f1((p?.proj ?? 0) * (cap ? CAPTAIN_X : 1))}</td></tr>;
          })}</tbody></table>
          <dl>
            <div><dt>Projection</dt><dd>{f1(l.proj)}</dd></div><div><dt>Salary</dt><dd>{money(l.salary)}</dd></div>
            <div><dt>Ownership</dt><dd>{l.own.toFixed(0)}%</dd></div>
            {r && <div><dt>Sim ROI</dt><dd className={r.roi >= 0 ? 'up' : 'down'}>{signed(r.roi)}%</dd></div>}
          </dl>
        </article>))}</div>
    </>
  );
}
