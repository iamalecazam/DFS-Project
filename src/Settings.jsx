import { useState } from 'react';
import { presetsFor } from './engine/rules.js';
import { money } from './lib.js';

function Slide({ id, label, value, onChange, min = 0, max = 100, step = 5, show = (v) => `${v}%`, help }) {
  return (
    <div className="slide">
      <label htmlFor={id}>{label}</label><output>{show(value)}</output>
      <input id={id} type="range" {...{ min, max, step, value }} onChange={(e) => onChange(+e.target.value)} />
      {help && <small>{help}</small>}
    </div>
  );
}
function Pick({ id, label, value, onChange, options }) {
  return <div className="pick"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={(e) => onChange(+e.target.value)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>;
}
const Check = ({ id, label, value, onChange }) => <label className="check" htmlFor={id}><input id={id} type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />{label}</label>;

function Count({ value, onChange }) {
  const [t, setT] = useState(null);
  const commit = () => { if (t !== null) { onChange(Math.min(150, Math.max(1, Math.round(+t) || 1))); setT(null); } };
  return <div className="pick"><label htmlFor="count">Lineups (up to 150)</label><input id="count" type="number" min="1" max="150" value={t ?? value} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} /></div>;
}

function Groups({ groups, onChange, players, byId }) {
  const label = (p) => `${p.name} (${p.team} ${p.pos})`;
  const edit = (i, patch) => onChange(groups.map((g, k) => (k === i ? { ...g, ...patch } : g)));
  const addTo = (i, e) => {
    const p = players.find((x) => label(x) === e.target.value);
    if (p) { edit(i, { ids: [...new Set([...groups[i].ids, p.id])] }); e.target.value = ''; }
  };
  return (
    <>
      <datalist id="all-players">{players.filter((p) => p.proj > 0).map((p) => <option key={p.id} value={label(p)} />)}</datalist>
      {groups.map((g, i) => (
        <div className="group" key={i}>
          <div><span>Use</span>
            <select aria-label="Group rule" value={g.op} onChange={(e) => edit(i, { op: e.target.value })}><option value="max">at most</option><option value="min">at least</option></select>
            <select aria-label="Group size" value={g.n} onChange={(e) => edit(i, { n: +e.target.value })}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select>
            <span>of</span><button type="button" className="quiet" onClick={() => onChange(groups.filter((_, k) => k !== i))}>Remove</button></div>
          <div className="chips">{g.ids.map((id) => <button key={id} type="button" aria-label={`Remove ${byId.get(id)?.name} from group`} onClick={() => edit(i, { ids: g.ids.filter((x) => x !== id) })}>{byId.get(id)?.name ?? 'Not on this slate'} ×</button>)}</div>
          <input aria-label="Add a player to the group" list="all-players" placeholder="Type a player's name" onChange={(e) => addTo(i, e)} />
        </div>
      ))}
      <button type="button" onClick={() => onChange([...groups, { op: 'max', n: 1, ids: [] }])}>Add a group</button>
    </>
  );
}

export default function Settings({ s, setS, mode, type, site, players, byId }) {
  const cash = mode === 'cash', classic = type === 'classic', size = classic ? 9 : 6;
  const bind = (k) => ({ id: `set-${k}`, value: s[k], onChange: (v) => setS({ [k]: v }) });
  const upTo = (n, none) => Array.from({ length: n + 1 }, (_, i) => [i, i ? String(i) : none]);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <div className="presets" role="group" aria-label="Presets">
        {Object.entries(presetsFor(mode, type)).map(([k, p]) => <button key={k} type="button" aria-pressed={s.label === p.label} onClick={() => setS({ ...p, groups: s.groups })}>{p.label}</button>)}
      </div>
      <Count value={s.count} onChange={(v) => setS({ count: v })} />
      {cash
        ? <Slide {...bind('floorW')} label="Weight on floor" help="0% uses the plain projection. Higher favors players who rarely bust." />
        : <>
            <Slide {...bind('ceilW')} label="Weight on ceiling" help="Higher chases big games over steady scoring." />
            <Slide {...bind('variance')} label="Randomness" help="Shifts projections each lineup. Teammates move together." />
            <Slide {...bind('fade')} label="Ownership fade" help="Higher avoids popular players." />
          </>}

      <details open={!cash}>
        <summary>Stacks</summary>
        <Pick {...bind('stack')} label={classic ? 'WR/TE with your QB' : 'WR/TE with a captain QB'} options={upTo(3, 'No rule')} />
        <Pick {...bind('bring')} label="Bring back from opponent" options={upTo(2, 'No rule')} />
        {classic && <Check {...bind('second')} label="Require a second game stack (one from each side)" />}
        {!classic && s.stack > 0 && <small>A WR or TE at captain also needs the QB from the same team.</small>}
      </details>
      <details>
        <summary>Exposure and uniqueness</summary>
        <Slide {...bind('maxExp')} label="Max exposure per player" min={5} help="Set limits for single players in the player table." />
        <Pick {...bind('uniques')} label="Unique players between lineups" options={[1, 2, 3, 4, 5].filter((n) => n < size - 1).map((n) => [n, n])} />
        {classic && <Pick {...bind('maxGame')} label="Most players from one game" options={[[0, 'No limit'], ...[2, 3, 4, 5, 6].map((n) => [n, n])]} />}
        {!cash && <Slide {...bind('ownMax')} label="Skip players owned above" max={60} show={(v) => (v ? `${v}%` : 'Off')} />}
        {!cash && <Slide {...bind('ownCap')} label="Total ownership limit" max={classic ? 250 : 500} show={(v) => (v ? `${v}%` : 'Off')} />}
      </details>
      <details>
        <summary>Roster rules</summary>
        <Slide {...bind('leave')} label="Salary you may leave" max={5000} step={100} show={money} help={`${site.name} cap: ${money(site.cap)}.`} />
        <Slide {...bind('minProj')} label="Minimum projection" max={12} step={0.5} show={(v) => `${v} pts`} />
        {classic && <>
          <Pick {...bind('maxVsDst')} label="Players against your defense" options={[[0, 'None'], [1, 'Up to 1'], [2, 'Up to 2']]} />
          <Check {...bind('oneRbPerTeam')} label="No two RBs from the same team" />
          <fieldset><legend>FLEX can be</legend>{['RB', 'WR', 'TE'].map((p) => <Check key={p} id={`flex-${p}`} label={p} value={s.flex.includes(p)} onChange={(on) => { const f = on ? [...s.flex, p] : s.flex.filter((x) => x !== p); if (f.length) setS({ flex: f }); }} />)}</fieldset>
        </>}
        <div className="pick"><label htmlFor="seed">Build version</label><button id="seed" type="button" onClick={() => setS({ seed: s.seed + 1 })}>{s.seed}, shuffle</button></div>
      </details>
      <details>
        <summary>Player groups{s.groups.length ? ` (${s.groups.length})` : ''}</summary>
        <Groups groups={s.groups} onChange={(groups) => setS({ groups })} {...{ players, byId }} />
      </details>
    </form>
  );
}
