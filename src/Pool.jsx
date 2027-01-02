import { useMemo, useRef, useState } from 'react';
import { importProjections } from './engine/csv.js';
import { SPORTS, posOf, posText } from './engine/rules.js';
import { workOf } from './engine/feed.js';
import { f1, money, signed } from './lib.js';

const Num = ({ value, label, onSave, placeholder, max }) => (
  <input key={value ?? ''} type="number" inputMode="decimal" step="any" min="0" max={max} aria-label={label} placeholder={placeholder} defaultValue={value ?? ''}
    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    onBlur={(e) => { const v = e.target.value === '' ? null : Math.max(0, Math.min(max ?? 999, +e.target.value)); if (v !== (value ?? null)) onSave(v); }} />
);
const num = (label, title, get, show = f1) => ({ label, title, get, show });
const COL = {
  implied: num('Team total', "Points the betting lines imply for the player's team", (p) => p.implied ?? 0, (v) => (v ? f1(v) : '–')),
  value: num('Value', 'Points per $1,000', (p) => p.value, (v) => v.toFixed(2)),
  floor: num('Floor', '15th percentile score', (p) => p.floorV), ceil: num('Ceiling', '85th percentile score', (p) => p.ceilV),
  min: num('Minutes', 'Expected minutes', (p) => p.use?.[0] ?? 0, (v) => (v ? v.toFixed(0) : '–')), usage: num('Usage', "Share of the team's plays he is expected to finish while on the court", (p) => p.use?.[1] ?? 0, (v) => (v ? `${v.toFixed(0)}%` : '–')),
  dmin: num('Min vs usual', 'Expected minutes, minus his average over his last 10 team games', (p) => (p.use?.[2] == null ? 0 : p.use[0] - p.use[2]), (v) => signed(v)),
  snaps: num('Snaps', "Share of the team's offensive plays he is expected to be on the field for", (p) => p.use?.[0] ?? 0, (v) => (v ? `${v.toFixed(0)}%` : '–')), touches: num('Touches', 'Expected carries plus catches', (p) => p.use?.[1] ?? 0, (v) => (v ? f1(v) : '–')),
  dtch: num('Touches vs usual', 'Expected touches, minus his season average', (p) => (p.use?.[3] == null || p.use[1] == null ? 0 : p.use[1] - p.use[3]), (v) => signed(v)),
  boom: num('Boom', 'Chance of a slate-winning score for the salary (NFL: 4x on DraftKings, 3x on FanDuel. NBA: 6x)', (p) => p.boom, (v) => `${v.toFixed(0)}%`),
  bust: num('Bust', 'Chance of a poor score for the salary (NFL: under 2x on DraftKings, 1.5x on FanDuel. NBA: under 4x)', (p) => p.bust, (v) => `${v.toFixed(0)}%`),
  lev: num('Leverage', 'Deserved ownership based on boom chance, minus projected ownership', (p) => p.lev, (v) => signed(v)),
};
const PAGE = 60;
const BASIS = { proj: 'Projection', l5: 'Last 5 games average', l10: 'Last 10 games average', szn: 'Season average' };

export default function Pool({ sport, players, mode, type, patchPlayer, setPlayers, takeOwnership, manual }) {
  const [pos, setPos] = useState('All'), [q, setQ] = useState(''), [game, setGame] = useState('');
  const [sort, setSort] = useState(['proj', -1]), [all, setAll] = useState(false), [note, setNote] = useState(''), [full, setFull] = useState(false);
  const dlg = useRef(null), area = useRef(null);
  const cash = mode === 'cash', lines = [...(players.some((p) => p.use) ? (sport === 'nba' ? ['min', 'usage', 'dmin'] : ['snaps', 'touches', 'dtch']) : []), ...(players.some((p) => p.implied) ? ['implied'] : [])];
  const extra = full ? [...lines, ...(cash ? ['value', 'floor', 'bust'] : ['value', 'ceil', 'boom', 'lev'])] : cash ? ['value', 'floor'] : ['value'], form = players.some((p) => p.alts);
  const games = useMemo(() => [...new Set(players.map((p) => p.game))], [players]);
  const poss = ['All', ...SPORTS[sport].pos.filter((x) => players.some((p) => posOf(p).includes(x))), ...(type === 'classic' && sport === 'nfl' ? ['FLEX'] : [])];
  const get = { name: (p) => p.name, salary: (p) => p.salary, proj: (p) => p.proj, own: (p) => p.ownV, ...Object.fromEntries(extra.map((k) => [k, COL[k].get])) }[sort[0]] ?? ((p) => p.proj);
  const rows = players
    .filter((p) => (pos === 'All' || (pos === 'FLEX' ? ['RB', 'WR', 'TE'].includes(p.pos) : posOf(p).includes(pos))) && (!game || p.game === game) && `${p.name} ${p.team}`.toLowerCase().includes(q.toLowerCase().trim()))
    .sort((a, b) => { const x = get(a), y = get(b); return (x < y ? -1 : x > y ? 1 : 0) * sort[1]; });
  const th = (k, label, title) => <th aria-sort={sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}><button type="button" title={title} onClick={() => setSort(sort[0] === k ? [k, -sort[1]] : [k, k === 'name' ? 1 : -1])}>{label}{sort[0] === k ? (sort[1] > 0 ? ' ↑' : ' ↓') : ''}</button></th>;
  const apply = (text) => {
    try {
      if (takeOwnership(text)) { dlg.current.close(); area.current.value = ''; setNote(''); return; }
      const r = importProjections(text, players);
      if (!r.matched) throw new Error('No names matched this slate. Check that the file is for the same games.');
      const patch = new Map(r.players.map((p) => [p.id, p])), shown = new Map(players.map((p) => [p.id, p]));
      setPlayers((ps) => ps.map((p) => { const n = patch.get(p.id); return { ...p, proj: n.proj, floor: n.floor, ceil: n.ceil, ...(n.own !== shown.get(p.id).own ? { own: n.own, mvp: n.mvp } : {}) }; }));
      if (r.players.some((p) => p.proj !== shown.get(p.id).proj)) manual();
      setNote(`Updated ${r.matched} players.${r.missed.length ? ` ${r.missed.length} names were not on this slate: ${r.missed.slice(0, 5).join(', ')}${r.missed.length > 5 ? '…' : ''}` : ''}${r.dropped.length ? ` Not in the file, so now projected at 0: ${r.dropped.slice(0, 5).join(', ')}${r.dropped.length > 5 ? '…' : ''}.` : ''}`);
      dlg.current.close(); area.current.value = '';
    } catch (e) { setNote(e.message); }
  };
  const locked = players.filter((p) => p.lock).length, out = players.filter((p) => p.out).length;

  return (
    <>
      <div className="tools">
        <div className="seg wrap" role="group" aria-label="Position">{poss.map((x) => <button key={x} type="button" aria-pressed={pos === x} onClick={() => setPos(x)}>{x}</button>)}</div>
        <input id="search" type="search" placeholder="Search name or team" aria-label="Search players" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" aria-pressed={full} onClick={() => setFull(!full)}>All stats</button>
        <details className="opts"><summary>More</summary><div>
        {games.length > 1 && <select id="game" aria-label="Game" value={game} onChange={(e) => setGame(e.target.value)}><option value="">All games</option>{games.map((g) => <option key={g}>{g}</option>)}</select>}
        <button type="button" onClick={() => { setNote(''); dlg.current.showModal(); }}>Import projections</button>
        {form && <select id="basis" aria-label="Score players by" value="" onChange={(e) => { const k = e.target.value; setPlayers((ps) => ps.map((p) => (p.alts ? { ...p, proj: p.alts[k] ?? 0, floor: null, ceil: null } : p))); setNote(`Projection column now shows ${BASIS[k].toLowerCase()}. This replaced any edits.`); }}><option value="" disabled>Score players by…</option>{Object.entries(BASIS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>}
        </div></details>
        {locked + out > 0 && <button type="button" className="quiet" onClick={() => setPlayers((ps) => ps.map((p) => ({ ...p, lock: false, out: false })))}>Clear {locked} locked, {out} excluded</button>}
      </div>
      {note && <p className="note" role="status">{note}</p>}
      <div className="scroll">
        <table className={full ? "pool full" : "pool"}>
          <thead><tr><th>Use</th>{th('name', 'Player')}{th('salary', 'Salary')}{th('proj', 'Proj')}{extra.map((k) => <Th key={k} render={() => th(k, COL[k].label, COL[k].title)} />)}{!cash && th('own', 'Own %', 'Projected ownership. Gray numbers are estimates.')}{!cash && full && <><th>Min %</th><th>Max %</th></>}</tr></thead>
          <tbody>{(all ? rows : rows.slice(0, PAGE)).map((p) => (
            <tr key={p.id} className={p.out ? 'out' : p.lock ? 'lock' : ''}>
              <td className="use">
                <button type="button" aria-pressed={!!p.lock} aria-label={`Lock ${p.name}`} title="Lock into every lineup" onClick={() => patchPlayer(p.id, { lock: !p.lock, out: false })}><svg viewBox="0 0 16 16"><path d="M5 7V5a3 3 0 0 1 6 0v2M3.5 7h9v6.5h-9z" /></svg></button>
                <button type="button" aria-pressed={!!p.out} aria-label={`Exclude ${p.name}`} title="Exclude from every lineup" onClick={() => patchPlayer(p.id, { out: !p.out, lock: false })}><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
              </td>
              <td className="name"><b>{p.name}</b>{p.status && <em>{p.status}</em>}<span><i className={p.pos}>{posText(p)}</i> {p.team} {p.game.startsWith(`${p.team}@`) ? '@' : 'vs'} {p.opp}</span><Work w={workOf(p, sport)} /></td>
              <td>{money(p.salary)}</td>
              <td><Num label={`Projection for ${p.name}`} value={p.proj} onSave={(v) => patchPlayer(p.id, { proj: v ?? 0, floor: null, ceil: null, boost: null, fixed: true })} /></td>
              {extra.map((k) => <td key={k} className={k === 'lev' ? (p.lev > 2 ? 'up' : p.lev < -2 ? 'down' : '') : k}>{COL[k].show(COL[k].get(p))}</td>)}
              {!cash && <td><Num label={`Ownership for ${p.name}`} max={100} value={p.own} placeholder={f1(p.ownV)} onSave={(v) => patchPlayer(p.id, { own: v, mvp: null })} /></td>}
              {!cash && full && <td><Num label={`Minimum exposure for ${p.name}`} max={100} value={p.minExp} placeholder="0" onSave={(v) => patchPlayer(p.id, { minExp: v })} /></td>}
              {!cash && full && <td><Num label={`Maximum exposure for ${p.name}`} max={100} value={p.maxExp} placeholder="–" onSave={(v) => patchPlayer(p.id, { maxExp: v })} /></td>}
            </tr>))}</tbody>
        </table>
        {!rows.length && <p className="empty">No players match those filters.</p>}
      </div>
      {!all && rows.length > PAGE && <button type="button" className="more" onClick={() => setAll(true)}>Show all {rows.length} players</button>}

      <dialog ref={dlg} aria-labelledby="imp-h">
        <h2 id="imp-h">Import projections</h2>
        <p>The first row needs a <b>Name</b> column and a <b>Proj</b> or <b>Own</b> column. <b>Floor</b>, <b>Ceiling</b> and <b>Team</b> are optional. Most CSV exports work as they are, including the one from <a href={`https://www.dailyfantasyfuel.com/${sport}/projections/`}>Daily Fantasy Fuel</a>.</p>
        <label htmlFor="proj-file">Choose a CSV file</label>
        <input id="proj-file" type="file" accept=".csv,.txt,text/csv" onChange={async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) apply(await f.text()); }} />
        <label htmlFor="proj-text">Or paste rows from a spreadsheet</label>
        <textarea id="proj-text" ref={area} rows="7" placeholder="Name,Proj,Ceiling,Own" />
        {note && <p className="note" role="alert">{note}</p>}
        <div><button type="button" className="build" onClick={() => apply(area.current.value)}>Apply</button><button type="button" onClick={() => dlg.current.close()}>Close</button></div>
      </dialog>
    </>
  );
}
const Th = ({ render }) => render();
const Work = ({ w }) => w.length > 0 && <span className="work">{w.map(([t, d]) => <span key={t}>{t}{d !== 0 && <b className={d > 0 ? 'up' : 'down'} title="Change from his usual"> {signed(d)}</b>}</span>)}</span>;
