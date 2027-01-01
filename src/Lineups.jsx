import { useState } from 'react';
import { CAPTAIN_X, captainSalary } from './engine/rules.js';
import { clock, hasTime, started } from './engine/lateswap.js';
import { f1, money, signed } from './lib.js';

const SORT = { order: ['Build order', () => 0], proj: ['Projection', (l) => -l.proj], ceil: ['Ceiling', (l) => -l.ceil], floor: ['Floor', (l) => -l.floor], own: ['Lowest ownership', (l) => l.own], roi: ['Simulated ROI', (l, r) => -(r?.roi ?? 0)] };

const ago = (g) => g.replace('-', ' / ');
function LateSwap({ players, siteKey, mark, run, busy, undo, now }) {
  const [how, setHow] = useState('out');
  const games = new Map(players.map((p) => [p.game, p])), all = [...games.values()], on = all.filter((p) => started(p, now)).length;
  const blank = all.filter((p) => !hasTime(p) && !(p.live && all.some((x) => hasTime(x) && !x.newsTime))).map((p) => p.game).sort(), next = Math.min(...all.filter((p) => hasTime(p) && !started(p, now)).map((p) => p.start));
  const over = on === games.size, many = on > 1, later = Number.isFinite(next) ? `The next one starts at ${clock(next, now)}.` : '';
  const status = over ? 'Every game has started, so late swap is closed.'
    : [on ? `${on} of ${games.size} games ${many ? 'have' : 'has'} started, and players in ${many ? 'those games' : 'that game'} stay in place.` : blank.length ? '' : 'No game has started yet.', later].filter(Boolean).join(' ');
  return (
    <details className="late" open={on > 0 || !!undo}><summary>Late swap</summary><div>
      {status && <p>{status}</p>}
      {!!blank.length && <><p className="ask">{blank.length === games.size ? 'The start times are not known yet.' : 'These games have no start time.'} Tap a game only if it has started.{siteKey === 'fd' ? ' FanDuel only allows late swap in contests marked for it.' : ''}</p>
        <div className="chips">{blank.map((g) => <button key={g} type="button" aria-pressed={!!games.get(g).live} onClick={() => mark(g)}>{ago(g)}</button>)}</div></>}
      {!over && <><select aria-label="What to swap" value={how} onChange={(e) => setHow(e.target.value)}><option value="out">Only replace players who are out</option><option value="all">Improve every open spot</option></select>
        <button type="button" disabled={busy} onClick={() => run(how)}>Find swaps</button></>}
      {undo && <button type="button" className="quiet" onClick={undo}>Undo</button>}
    </div></details>
  );
}

// Entered lineups: what has changed since the site's file was loaded, whether it can be uploaded, and by when.
export function Entries({ lineups, contests, review, site, siteKey, live, single, now, busy, download, restore, park }) {
  const n = lineups.length, page = siteKey === 'dk' ? 'Edit Entries' : 'CSV Edit', c = review.changed;
  return (
    <div className="msg contests"><p>{c ? `${c} of your ${n} ${site.name} entries ${c === 1 ? 'has' : 'have'} changes` : `Your ${n} ${site.name} entries, with no changes`}</p>
      <ul>{contests.map((x) => <li key={x.id}><span>{x.name || 'Unnamed contest'}</span><b>{review.contests[x.id] ? `${review.contests[x.id]} of ${x.n} changed` : `${x.n} ${x.n === 1 ? 'entry' : 'entries'}`}</b></li>)}</ul>
      {review.moved ? <p className="down">{review.moved} {review.moved === 1 ? 'entry changes' : 'entries change'} a player whose game has started. {site.name} would reject this file, so it cannot be downloaded.</p>
        : c > 0 && <ul className="checks"><li>{c < n ? `The other ${n - c} are the same.` : 'Every entry changed.'}</li><li>No locked players moved.</li>
          <li>{!review.pending ? 'You have already downloaded these changes.' : <b>Upload the file under {page} {review.deadline && !review.unsure ? `by ${clock(review.deadline, now)}.` : `before the first ${single ? 'game' : 'changed game'} starts.`}</b>}</li>
          {review.unsure && !single && <li>Some of these games have no known start time. Check that none has started.</li>}</ul>}
      {live && !c && <p className="plain">{single ? 'The game has started, so these entries are locked.' : 'Players in games that have started are locked.'}</p>}
      <div className="acts">
        {c > 0 && !review.moved && <button type="button" className="build" disabled={busy} onClick={download}>Download upload file</button>}
        {restore && <button type="button" disabled={busy} onClick={restore}>Back to my {site.name} lineups</button>}
        <button type="button" className="quiet" disabled={busy} onClick={park}>Build new ones instead</button>
      </div>
      <small>Is a contest missing? Changes here will not reach it. Download a new {page} file from {site.name} and import it again.</small></div>
  );
}

// The status codes the salary files, projections and news use, worst first.
const HEALTH = [['Out', ['O', 'OUT', 'IR', 'PUP', 'SUSP', 'SUS', 'NA', 'NFI']], ['Doubtful', ['D', 'DOUBTFUL']], ['Questionable', ['Q', 'QUESTIONABLE', 'GTD', 'DTD']]];
const health = (p) => (p?.status ? HEALTH.find(([, codes]) => codes.includes(p.status))?.[0] ?? 'Other' : null);

function Health({ lineups, byId, pick, setPick }) {
  const n = new Map();
  lineups.forEach((l) => l.ids.forEach((id) => { if (byId.get(id)?.status) n.set(id, (n.get(id) ?? 0) + 1); }));
  const groups = [...HEALTH.map(([k]) => k), 'Other'].map((k) => [k, [...n].filter(([id]) => health(byId.get(id)) === k).sort((a, b) => b[1] - a[1])]).filter(([, ps]) => ps.length);
  if (!groups.length) return <p className="note">No player in these lineups has an injury status right now.</p>;
  return (
    <details className="health" open><summary>Injury statuses in your lineups</summary>
      {groups.map(([k, ps]) => <div key={k}><b className={`tag ${k}`}>{k}</b><div className="chips">{ps.map(([id, c]) => <button key={id} type="button" aria-pressed={pick === id} onClick={() => setPick(pick === id ? null : id)}>{byId.get(id).name} <small>{c}</small></button>)}</div></div>)}
      <small>The number is how many lineups the player is in. Tap a name to see only those lineups.</small>
    </details>
  );
}

export default function Lineups({ lineups, byId, site, download, copy, sim, remove, noIds, sample, siteKey, late, entered, now }) {
  const [sort, setSort] = useState('order');
  const res = new Map(sim?.lineups.map((r) => [r.key, r]));
  const key = SORT[sort][1];
  const [chosen, setPick] = useState(null), pick = byId.get(chosen)?.status && lineups.some((l) => l.ids.includes(chosen)) ? chosen : null;
  const list = lineups.map((l, i) => ({ l, i, r: res.get(l.key) })).sort((a, b) => (sort === 'order' ? !!b.l.swap - !!a.l.swap : 0) || key(a.l, a.r) - key(b.l, b.r) || a.i - b.i);
  return (
    <>
      <div className="tools">
        <select id="lsort" aria-label="Sort lineups by" value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORT).filter(([k]) => k !== 'roi' || sim).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select>
        <span className="grow" />
        <button type="button" onClick={copy}>Copy</button>
        {!entered && <button type="button" onClick={download}>{noIds ? 'Download names' : 'Download upload file'}</button>}
      </div>
      {late && <LateSwap {...late} now={now} />}
      {noIds && <details className="msg bad"><summary>{site.name} will not accept this file yet</summary><p>{sample ? 'These lineups use the made-up sample players. Import a real slate first.' : `The lineups have names but no ${site.name} player IDs. Get the player list ${siteKey === 'fd' ? 'or the CSV template from the contest’s CSV Upload page' : 'from the contest page (Export to CSV)'}, then load it with Import slate. The IDs are added to the lineups below.`}</p></details>}
      <Health {...{ lineups, byId, pick, setPick }} />
      {pick && <p className="msg">Showing only lineups with {byId.get(pick).name}.<button type="button" className="quiet" onClick={() => setPick(null)}>Show all</button></p>}
      <div className="cards">{list.filter(({ l }) => !pick || l.ids.includes(pick)).map(({ l, i, r }) => (
        <article key={l.key}>
          <h3><span>Lineup {i + 1}</span><small>{l.stack}</small><button type="button" className="quiet" aria-label={`Delete lineup ${i + 1}`} onClick={() => remove(l.key)}>×</button></h3>
          {l.entry && <p className="swap">{l.entry.info[(l.entry.head ?? []).findIndex((c) => /^contest[ _]?name$/i.test(c))] ?? l.entry.info[1]}</p>}
          {l.swap && <p className="swap">Out: {l.swap.out.map((id) => byId.get(id)?.name).join(', ')}<br /><b className="up">In: {l.swap.in.map((id) => byId.get(id)?.name).join(', ')}</b></p>}
          {l.fit && <p className="fit">Projection beats {l.fit.proj.toFixed(0)}% of the field. Less popular than {l.fit.own.toFixed(0)}%. {l.fit.lows} low-owned{l.fit.late == null ? '' : `, ${l.fit.late} in later games`}.</p>}
          <table><tbody>{l.slots.map((q, k) => {
            const p = byId.get(q.id), cap = q.slot === 'CPT' || q.slot === 'MVP';
            return <tr key={q.id} className={l.swap?.in.includes(q.id) ? 'new' : ''}><td className={`slot ${q.slot}`}>{q.slot}</td><td className="name">{p?.name}<span>{p?.team}</span>{p?.status && <b className={`tag ${health(p)}`} title={health(p) === 'Other' ? p.status : health(p)}>{p.status}</b>}{late && p && started(p, now) && <span>started</span>}</td><td>{money(p ? (cap ? captainSalary(p.salary) : p.salary) : 0)}</td><td>{f1((p?.proj ?? 0) * (cap ? CAPTAIN_X : 1))}</td></tr>;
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
