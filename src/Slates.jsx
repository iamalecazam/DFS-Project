import { useState } from 'react';
import { SPORTS } from './engine/rules.js';
import { easternNow } from './engine/lateswap.js';

const ET = { timeZone: 'America/New_York' };
export const clockOf = (t) => new Date(t).toLocaleTimeString('en-US', { ...ET, hour: 'numeric', minute: '2-digit' });
const dayOf = (t) => new Date(t).toLocaleDateString('en-US', { ...ET, weekday: 'short' });
export const slateName = (x) => `${SPORTS[x.sport].name} ${x.name}, ${dayOf(x.start)} ${clockOf(x.start)}`;

// The FanDuel slates that are ready, soonest first. Single games fold away because there can be a dozen.
export default function Slates({ lists, now, current, open, entered }) {
  const [busy, setBusy] = useState(null), [ask, setAsk] = useState(null);
  const tap = async (x) => {
    if (entered(x) && ask !== x.slate) { setAsk(x.slate); return; }
    setBusy(x.slate); setAsk(null);
    try { await open(x); } finally { setBusy(null); }
  };
  const row = (x) => (
    <button key={x.slate} type="button" disabled={!!busy} aria-current={x.slate === current || undefined} onClick={() => tap(x)}>
      <b>{busy === x.slate ? 'Loading…' : ask === x.slate ? 'Replace the lineups you entered?' : x.name}</b>
      <span>{ask === x.slate ? 'Tap again to load this slate' : `${dayOf(x.start)} ${clockOf(x.start)}${x.type === 'classic' ? `, ${x.games} games` : ''}${x.slate === current ? ', open now' : easternNow(new Date(x.start)) <= now ? ', started' : ''}`}</span>
    </button>);
  const upcoming = (k) => (lists[k] ?? []).filter((x) => easternNow(new Date(x.start)) > now - 6 * 36e5);
  const next = (k) => Math.min(...upcoming(k).map((x) => easternNow(new Date(x.start))).map((t) => (t > now ? t : t + 12 * 36e5)));
  // The sport that plays next comes first, and the other folds away.
  return Object.keys(SPORTS).filter((k) => upcoming(k).length).sort((a, b) => next(a) - next(b)).map((k, i) => {
    const all = upcoming(k), full = all.filter((x) => x.type === 'classic'), single = all.filter((x) => x.type !== 'classic');
    const body = <>{full.map(row)}{!!single.length && <details open={!full.length || single.some((x) => x.slate === current)}><summary>Single games ({single.length})</summary>{single.map(row)}</details>}</>;
    return i ? <details className="slates" key={k}><summary>FanDuel {SPORTS[k].name} ({all.length})</summary>{body}</details> : <section className="slates" key={k}><h3>FanDuel {SPORTS[k].name}</h3>{body}</section>;
  });
}
