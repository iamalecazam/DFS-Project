import { useState } from 'react';
import { CAPTAIN_X, captainSalary } from './engine/rules.js';
import { hasTime, started } from './engine/lateswap.js';
import { f1, money, signed } from './lib.js';

const SORT = { order: ['Build order', () => 0], proj: ['Projection', (l) => -l.proj], ceil: ['Ceiling', (l) => -l.ceil], floor: ['Floor', (l) => -l.floor], own: ['Lowest ownership', (l) => l.own], roi: ['Simulated ROI', (l, r) => -(r?.roi ?? 0)] };

function LateSwap({ players, siteKey, mark, run, busy, undo, now }) {
  const [how, setHow] = useState('all');
  const games = new Map(players.map((p) => [p.game, p])), on = [...games.values()].filter((p) => started(p, now)).length;
  const timed = [...games.values()].filter(hasTime), first = Math.min(...timed.map((p) => p.start));
  const over = on === games.size, none = !timed.length;
  return (
    <details className="late" open={on > 0 || !!undo}><summary>Late swap</summary><div>
      <p>{none && !over ? `Tap each game that has started. Players in those games stay in place.${siteKey === 'fd' ? ' FanDuel only allows this in contests marked for late swap.' : ''}`
        : over ? 'Every game has started, so late swap is closed.'
          : on ? `${on} of ${games.size} games have started. Players in those games stay in place.`
            : `The first game starts at ${new Date(first).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' })} ET.`}</p>
      {none && <div className="chips">{[...games.keys()].sort().map((g) => <button key={g} type="button" aria-pressed={!!games.get(g).live} onClick={() => mark(g)}>{g.replace('-', ' / ')}</button>)}</div>}
      {!over && <><select aria-label="What to swap" value={how} onChange={(e) => setHow(e.target.value)}><option value="all">Improve every open spot</option><option value="out">Only replace players who are out</option></select>
        <button type="button" disabled={busy} onClick={() => run(how)}>Find swaps</button></>}
      {undo && <button type="button" className="quiet" onClick={undo}>Undo</button>}
    </div></details>
  );
}

export default function Lineups({ lineups, byId, site, download, copy, sim, remove, noIds, sample, siteKey, late, now }) {
  const [sort, setSort] = useState('order');
  const res = new Map(sim?.lineups.map((r) => [r.key, r]));
  const key = SORT[sort][1];
  const list = lineups.map((l, i) => ({ l, i, r: res.get(l.key) })).sort((a, b) => (sort === 'order' ? !!b.l.swap - !!a.l.swap : 0) || key(a.l, a.r) - key(b.l, b.r) || a.i - b.i);
  return (
    <>
      <div className="tools">
        <select id="lsort" aria-label="Sort lineups by" value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORT).filter(([k]) => k !== 'roi' || sim).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <span className="grow" />
        <button type="button" onClick={copy}>Copy</button>
        <button type="button" onClick={download}>{noIds ? 'Download names' : 'Download upload file'}</button>
      </div>
      {late && <LateSwap {...late} now={now} />}
      {noIds && <details className="msg bad"><summary>{site.name} will not accept this file yet</summary><p>{sample ? 'These lineups use the made-up sample players. Import a real slate first.' : `The lineups have names but no ${site.name} player IDs. Get the player list ${siteKey === 'fd' ? 'or the CSV template from the contest’s CSV Upload page' : 'from the contest page (Export to CSV)'}, then load it with Import slate. The IDs are added to the lineups below.`}</p></details>}
      <div className="cards">{list.map(({ l, i, r }) => (
        <article key={l.key}>
          <h3><span>Lineup {i + 1}</span><small>{l.stack}</small><button type="button" className="quiet" aria-label={`Delete lineup ${i + 1}`} onClick={() => remove(l.key)}>×</button></h3>
          {l.entry && <p className="swap">{l.entry.info[1]}</p>}
          {l.swap && <p className="swap">Out: {l.swap.out.map((id) => byId.get(id)?.name).join(', ')}<br /><b className="up">In: {l.swap.in.map((id) => byId.get(id)?.name).join(', ')}</b></p>}
          <table><tbody>{l.slots.map((q, k) => {
            const p = byId.get(q.id), cap = q.slot === 'CPT' || q.slot === 'MVP';
            return <tr key={q.id} className={l.swap?.in.includes(q.id) ? 'new' : ''}><td className={`slot ${q.slot}`}>{q.slot}</td><td className="name">{p?.name}<span>{p?.team}</span>{p?.status && <em>{p.status}</em>}{late && p && started(p, now) && <span>started</span>}</td><td>{money(p ? (cap ? captainSalary(p.salary) : p.salary) : 0)}</td><td>{f1((p?.proj ?? 0) * (cap ? CAPTAIN_X : 1))}</td></tr>;
          })}</tbody></table>
          <dl>
            <div><dt>Projection</dt><dd>{f1(l.proj)}</dd></div><div><dt>Salary</dt><dd>{money(l.salary)}</dd></div>
            <div title="All players' ownership added together. A full slate adds up to 100% per roster spot."><dt>Total own</dt><dd>{l.own.toFixed(0)}% <small>avg {(l.own / l.slots.length).toFixed(0)}%</small></dd></div>
            {r && <div><dt>Sim ROI</dt><dd className={r.roi >= 0 ? 'up' : 'down'}>{signed(r.roi)}%</dd></div>}
          </dl>
        </article>))}</div>
    </>
  );
}
