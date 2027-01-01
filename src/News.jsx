import { useMemo, useState } from 'react';
import { boosts, cuts, isFresh, raiseBy, raises } from './engine/news.js';
import { nameKey, teamKey } from './engine/csv.js';
import { f1 } from './lib.js';

const LABEL = { OUT: 'Out', DOUBTFUL: 'Doubtful', QUESTIONABLE: 'Questionable', IR: 'IR', SUSPENDED: 'Suspended', PUP: 'PUP', ACTIVE: 'Active', ROLE: 'Role' };
const RANK = ['OUT', 'SUSPENDED', 'DOUBTFUL', 'QUESTIONABLE', 'ROLE', 'ACTIVE', 'IR', 'PUP'];
const when = (t) => { const d = new Date(t); return Number.isNaN(+d) ? '' : d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }); };

export default function News({ sport, news, state, players, real, patchPlayer, stars }) {
  const [all, setAll] = useState(!real), up = useMemo(() => raises(players, news?.items ?? []), [players, news]);
  if (!news) return <p className="empty">{state === 'loading' ? 'Loading player news…' : state === 'none' ? `No ${sport.toUpperCase()} news yet. It appears here after a news check runs.` : 'Player news only loads when the app is open in Claude and you are signed in.'}</p>;
  const on = new Map(players.map((p) => [`${nameKey(p.name)}|${teamKey(p.team)}`, p]));
  const rows = (news.items ?? []).map((it) => ({ it, p: real ? on.get(`${nameKey(it.name ?? '')}|${teamKey(it.team)}`) : null }))
    .filter((r) => all || r.p).sort((a, b) => RANK.indexOf(a.it.status) - RANK.indexOf(b.it.status) || (b.p?.proj ?? 0) - (a.p?.proj ?? 0) || String(b.it.at).localeCompare(String(a.it.at)));
  return (
    <>
      <div className="tools">
        <div className="seg" role="group" aria-label="Which players"><button type="button" aria-pressed={!all} disabled={!real} onClick={() => setAll(false)}>On your slate</button><button type="button" aria-pressed={all} onClick={() => setAll(true)}>All players</button></div>
        <small>Checked {when(news.checkedAt)}{news.week ? `, week ${news.week}` : ''}</small>
      </div>
      {!isFresh(news, sport) && <p className="msg bad">This news is too old, so it is not being applied to your slate.</p>}
      {news.lastWeek && isFresh(news, sport) && <p className="msg bad">This news is from before this week&apos;s games. Players who were out then show as questionable until the next check.</p>}
      {news.summary && <p className="note">{news.summary}</p>}
      {!!stars.length && <div className="news"><div>
        <b className="tag">Stars</b>
        <div><p><b>More work for these stars</b></p>
          {stars.map((b) => (
            <div key={b.id}><p className="gain"><span><b>{b.name}</b> {f1(b.from)} → <b className="up">{f1(b.to)}</b></span>
              <button type="button" onClick={() => patchPlayer(b.id, b.used ? { proj: b.from, boost: null, floor: null, ceil: null } : { proj: b.to, boost: { from: b.from, star: true }, floor: null, ceil: null })}>{b.used ? 'Undo' : 'Raise projection'}</button></p>
              <small>{b.gone.join(' and ')} out</small></div>))}
          <p className="note">Starts from their season average. Skip it if the teammate has been out for several games, since the average already shows it. Rebuild after raising anyone.</p>
        </div></div></div>}
      {!rows.length && <p className="empty">No injury news for players on this slate.</p>}
      <div className="news">{rows.map(({ it, p }) => (
        <div key={`${it.name}|${it.team}`}>
          <b className={`tag ${it.status}`}>{LABEL[it.status] ?? it.status}</b>
          <div>
            <p><b>{it.name}</b> <small>{it.pos}, {it.team}{it.injury ? `, ${it.injury.toLowerCase()}` : ''}</small></p>
            {it.note && <p>{it.note}</p>}
            <small>{when(it.at)}{' · '}{it.source && String(it.url).startsWith('https://') ? <a href={it.url} target="_blank" rel="noreferrer">{it.source}</a> : it.source ?? 'Sleeper'}</small>
            {p && isFresh(news, sport) && boosts(players, it, up).map((b) => (
              <p className="gain" key={b.id}><span><b>{b.name}</b> {f1(b.from)} → <b className="up">{f1(b.to)}</b></span>
                <button type="button" onClick={() => patchPlayer(b.id, b.used ? { proj: b.from, boost: null, floor: null, ceil: null, fixed: true } : raiseBy(b))}>{b.used ? 'Undo' : 'Raise projection'}</button></p>))}
            {p && isFresh(news, sport) && cuts(players, it).map((b) => (
              <p className="gain" key={b.id}><span><b>{b.name}</b> {sport === 'nba' ? 'could lose minutes:' : 'could lose work:'} {f1(b.from)} → <b className="down">{f1(b.to)}</b></span>
                <button type="button" onClick={() => patchPlayer(b.id, b.used ? { proj: b.from, boost: null, floor: null, ceil: null } : { proj: b.to, boost: { from: b.from }, floor: null, ceil: null })}>{b.used ? 'Undo' : 'Lower projection'}</button></p>))}
          </div>
        </div>))}</div>
      <p className="note">Players who are out, doubtful, suspended or on IR are excluded from builds automatically. You can put one back in the player table. Suggested projections are rough estimates of how work shifts, so check them against the news. A late swap raises these teammates by itself; Undo keeps your number. How many of your lineups use each player is saved with this app, where only you can see it, so news alerts can mention it.</p>
    </>
  );
}
