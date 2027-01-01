import { posText, rosterSize } from './engine/rules.js';
import { LOW_OWN, realOwn } from './engine/baker.js';
import { money } from './lib.js';

// Always lists the current value, even when it is not one of the usual choices.
function Pick({ id, label, value, onChange, options, show = String, help }) {
  const all = options.map((o) => (Array.isArray(o) ? o : [o, show(o)]));
  if (!all.some(([v]) => v === value)) all.push([value, show(value)]);
  return (
    <div className="pick">
      <label htmlFor={id}>{label}{help && <small>{help}</small>}</label>
      <select id={id} value={value} onChange={(e) => onChange(+e.target.value)}>{all.sort((a, b) => a[0] - b[0]).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
    </div>
  );
}
const Check = ({ id, label, value, onChange }) => <label className="check" htmlFor={id}><input id={id} type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
const pct = (v) => `${v}%`, limit = (v) => (v ? `${v}%` : 'No limit');

function Groups({ groups, onChange, players, byId }) {
  const label = (p) => `${p.name} (${p.team} ${posText(p)})`;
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

function Baker({ nfl, players, late }) {
  const games = new Map(players.map((p) => [p.game, p])), timed = players.some((p) => p.start > 1e12);
  return (
    <div className="baker"><b>Sharp mode is on</b>
      <ul>{(nfl ? ['At least two receivers with your QB', 'Within 10 points of the best possible projection', `At least three players under ${LOW_OWN}% owned`, 'Less popular than the most popular 5% of lineups', 'No QB in more than about 20% of lineups']
        : ['Projection in the top 20% of the field', `At least one player under ${LOW_OWN}% owned`, realOwn(players) ? 'Less popular than at least 30% of the field' : 'No total ownership limit yet: ownership here is estimated, so import real numbers to turn it on', 'At least three players in later games, for late swap']).map((t) => <li key={t}>{t}</li>)}<li>Questionable players in half your lineups at most</li></ul>
      {!nfl && !timed && <><p>This file has no game times. Tap the games that start later:</p><div className="chips">{[...games.keys()].sort().map((g) => <button key={g} type="button" aria-pressed={!!games.get(g).late} onClick={() => late(g)}>{g.replace('-', ' / ')}</button>)}</div></>}
      <small>From rules Alex Baker has shared publicly. Not made or endorsed by Baker.</small>
    </div>
  );
}

export default function Settings({ tested, late, s, setS, mode, type, sport, site, players, byId }) {
  const cash = mode === 'cash', classic = type === 'classic', nfl = sport === 'nfl', size = rosterSize(site, type);
  const bind = (k) => ({ id: `set-${k}`, value: s[k], onChange: (v) => setS({ [k]: v }) });
  const upTo = (n, none) => Array.from({ length: n + 1 }, (_, i) => [i, i ? String(i) : none]);
  const stacks = nfl && <>
    <Pick {...bind('stack')} label={classic ? 'Receivers with your QB' : 'Receivers with a captain QB'} options={upTo(3, 'No rule')} />
    <Pick {...bind('bring')} label="Opponents in the stack" options={upTo(2, 'No rule')} />
  </>;
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      {tested && <p className="tested">{s.label} settings were tested on past FanDuel contests ({tested}).</p>}
      {s.baker && !cash && classic && <Baker {...{ nfl, players, late }} />}
      {cash
        ? <Pick {...bind('floorW')} label="Play it safe" help="Favors players who rarely bust" options={[[0, 'Off'], [20, 'Light'], [35, 'Medium'], [60, 'Strong']]} show={pct} />
        : <>{stacks}<Pick {...bind('fade')} label="Avoid popular players" options={[[0, 'Off'], [20, 'Light'], [30, 'Medium'], [40, 'Strong']]} show={pct} /></>}
      {s.count > 1 && <Pick {...bind('maxExp')} label="Max exposure per player" options={[20, 25, 30, 35, 40, 50, 60, 70, 80, 100]} show={pct} />}

      <details>
        <summary>Advanced</summary>
        {cash ? stacks : <>
          <Pick {...bind('ceilW')} label="Weight on ceiling" help="Higher chases big games" options={[0, 20, 40, 50, 60, 80, 100]} show={pct} />
          <Pick {...bind('variance')} label="Randomness" help="Varies projections between lineups" options={[0, 20, 40, 60, 80, 100]} show={pct} />
          <Pick {...bind('ownMax')} label="Skip players owned above" options={[0, 15, 20, 25, 30, 40, 50]} show={limit} />
          <Pick {...bind('ownCap')} label="Total ownership limit" options={classic ? (nfl ? [0, 80, 100, 120, 150, 200] : [0, 120, 150, 180, 210, 250]) : [0, 150, 200, 250, 300, 400]} show={limit} />
        </>}
        {s.count > 1 && <Pick {...bind('uniques')} label="Different players between lineups" options={[1, 2, 3, 4, 5].filter((n) => n < size - 1)} />}
        <Pick {...bind('leave')} label="Salary you may leave" options={[0, 300, 500, 700, 1000, 1500, 2000, 3000, 6000]} show={money} />
        <Pick {...bind('minProj')} label="Minimum projection" options={nfl ? [0, 3, 5, 8, 10] : [0, 5, 10, 15, 20]} show={(v) => `${v} pts`} />
        {classic && <>
          <Pick {...bind('maxGame')} label="Most players from one game" options={[[0, 'No limit'], 2, 3, 4, 5, 6]} />
          {nfl && <><Pick {...bind('maxVsDst')} label="Players against your defense" options={[[0, 'None'], [1, 'Up to 1'], [2, 'Up to 2']]} />
          <Check {...bind('second')} label="Require a second game stack" />
          <Check {...bind('oneRbPerTeam')} label="No two RBs from the same team" />
          <fieldset><legend>FLEX can be</legend>{['RB', 'WR', 'TE'].map((p) => <Check key={p} id={`flex-${p}`} label={p} value={s.flex.includes(p)} onChange={(on) => { const f = on ? [...s.flex, p] : s.flex.filter((x) => x !== p); if (f.length) setS({ flex: f }); }} />)}</fieldset></>}
        </>}
        <div className="pick"><span>Player groups</span></div>
        <Groups groups={s.groups} onChange={(groups) => setS({ groups })} {...{ players, byId }} />
        <div className="pick"><label htmlFor="seed">Build version {s.seed}</label><button id="seed" type="button" onClick={() => setS({ seed: s.seed + 1 })}>Shuffle</button></div>
      </details>
    </form>
  );
}
