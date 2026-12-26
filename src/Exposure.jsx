import { useState } from 'react';
import { SPORTS, posOf, posText } from './engine/rules.js';
import { signed } from './lib.js';

export default function Exposure({ lineups, byId, type, site }) {
  const [pos, setPos] = useState('All');
  const n = lineups.length, use = new Map(), cap = new Map(), stacks = new Map();
  lineups.forEach((l) => {
    l.slots.forEach((q, i) => { use.set(q.id, (use.get(q.id) ?? 0) + 1); if (type === 'showdown' && !i) cap.set(q.id, (cap.get(q.id) ?? 0) + 1); });
    stacks.set(l.stack, (stacks.get(l.stack) ?? 0) + 1);
  });
  const rows = [...use].map(([id, c]) => ({ p: byId.get(id), e: (c / n) * 100, c: ((cap.get(id) ?? 0) / n) * 100 })).filter((r) => r.p).sort((a, b) => b.e - a.e);
  const poss = ['All', ...Object.values(SPORTS).flatMap((x) => x.pos).filter((x) => rows.some((r) => posOf(r.p).includes(x)))];
  const pct = (v) => `${v.toFixed(0)}%`;
  return (
    <>
      <div className="tools">
        <div className="seg wrap" role="group" aria-label="Position">{poss.map((x) => <button key={x} type="button" aria-pressed={pos === x} onClick={() => setPos(x)}>{x}</button>)}</div>
        <p className="key"><i className="bar" /> Your exposure <i className="tick" /> Projected ownership</p>
      </div>
      <div className="expo">{rows.filter((r) => pos === 'All' || posOf(r.p).includes(pos)).map(({ p, e, c }) => (
        <div key={p.id}>
          <span className="name"><b>{p.name}</b><span>{posText(p)}, {p.team}{type === 'showdown' && c ? `, ${site.showdown.captain} ${pct(c)}` : ''}</span></span>
          <span className="track" role="img" aria-label={`${pct(e)} exposure, ${pct(p.ownV)} projected ownership`}><i style={{ width: `${e}%` }} /><u style={{ left: `${Math.min(99.5, p.ownV)}%` }} /></span>
          <b>{pct(e)}</b><span title="Exposure minus ownership">{signed(e - p.ownV)}</span>
        </div>))}</div>
      <h2>{type === 'classic' ? 'Stacks' : 'Team splits'}</h2>
      <div className="expo">{[...stacks].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k, c]) => (
        <div key={k}><span className="name"><b>{k}</b></span><span className="track"><i style={{ width: `${(c / n) * 100}%` }} /></span><b>{pct((c / n) * 100)}</b><span>{c}</span></div>))}</div>
    </>
  );
}
