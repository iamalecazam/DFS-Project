import { useEffect, useMemo, useRef, useState } from 'react';
import { SPORTS, siteOf, presetsFor, retune } from './engine/rules.js';
import { derive } from './engine/stats.js';
import { sampleSlate } from './engine/sample.js';
import { nameKey, teamKey, importSlate, readUpload, importProjections, readOwnership, applyOwnership, onlyAverages, coversGame, sameSlate, carryOver, withIds, uploadName, exportUpload } from './engine/csv.js';
import { easternNow, hasTime, started, lineupsFromEntries, contestsIn, mostEntries, fillEntries, reviewEntries, usage, whyNoSwaps, listNames, lineupCounts } from './engine/lateswap.js';
import { bookmark } from './bookmarklet.js';
import { applyNews, applyTimes, autoRaises, cuts, raiseBy, isFresh, starBoosts, thisWeek } from './engine/news.js';
import { slateNo, playersFrom, applyFeed, pickOwn, ownFrom } from './engine/feed.js';
import Slates, { slateName, clockOf } from './Slates.jsx';
import { watchNews, watchDoc, getDoc, loadState, saveState, saveCounts, runJob, cancelJob, saveFile } from './lib.js';
import Settings from './Settings.jsx';
import News from './News.jsx';
import Pool from './Pool.jsx';
import Lineups, { Entries } from './Lineups.jsx';
import Exposure from './Exposure.jsx';
import Sim from './Sim.jsx';
import Optimals from './Optimals.jsx';

const TABS = [['players', 'Players'], ['news', 'News'], ['lineups', 'Lineups'], ['exposure', 'Exposure'], ['optimals', 'Optimals'], ['sim', 'Sim']];
const START = { theme: 'dark', sport: 'nfl', siteKey: 'dk', type: 'classic', mode: 'gpp', slates: {}, settings: {}, builds: {}, optimals: {}, tuned: {} };

export function Seg({ label, options, value, onChange }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>)}
    </div>
  );
}

function Count({ value, onChange }) {
  const [t, setT] = useState(null);
  const commit = () => { if (t !== null) { onChange(Math.min(150, Math.max(1, Math.round(+t) || 1))); setT(null); } };
  return <input id="count" type="number" inputMode="numeric" min="1" max="150" aria-label="Number of lineups, up to 150" value={t ?? value} onChange={(e) => setT(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
}

// The older ways to load a slate fold away when slates are ready to tap.
const Fold = ({ on, children }) => (on ? <details><summary>Other ways to load a slate</summary>{children}</details> : children);

export default function App() {
  const [st, setSt] = useState(() => ({ ...START, ...loadState() }));
  const [tab, setTab] = useState('players');
  const [job, setJob] = useState(null); // { name, done, total }
  const [msg, setMsg] = useState(null); // { text, bad }
  const file = useRef(null), dlg = useRef(null), opts = useRef(null), area = useRef(null);
  const [bad, setBad] = useState(''), [copied, setCopied] = useState('');
  const set = (patch) => setSt((o) => ({ ...o, ...(typeof patch === 'function' ? patch(o) : patch) }));

  useEffect(() => { const t = setTimeout(() => saveState(st), 300); return () => clearTimeout(t); }, [st]);
  useEffect(() => { document.documentElement.dataset.look = st.theme; }, [st.theme]);

  const { sport, siteKey, type, mode } = st, site = siteOf(sport, siteKey), nba = sport === 'nba';
  const prefix = (x) => (x === 'nfl' ? '' : `${x}-`); // football keys have no prefix, so slates saved before NBA was added still load
  const slateKey = `${prefix(sport)}${siteKey}-${type}`, buildKey = `${slateKey}-${mode}`;
  const sample = useMemo(() => sampleSlate(siteKey, type, sport), [siteKey, type, sport]);
  const slate = st.slates[slateKey];
  const rulesKey = `${prefix(sport)}${type}-${mode}`, presets = presetsFor(mode, type, sport, st.tuned?.[sport]), first = presets[mode === 'cash' ? 'h2h' : 'mid'];
  const s = { ...first, ...st.settings[rulesKey] }, goal = mode === 'cash' ? 'cash' : Object.keys(presets).find((k) => presets[k].label === s.label) ?? 'mid';
  const raw = useMemo(() => pickOwn(slate?.players ?? sample, goal), [slate?.players, sample, goal]);
  const players = useMemo(() => derive(raw, site, type), [raw, site, type]);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const build = st.builds[buildKey], lineups = build?.lineups ?? [];

  const setS = (patch) => set((o) => ({ settings: { ...o.settings, [rulesKey]: { ...first, ...o.settings[rulesKey], ...patch } } }));
  const usePreset = (label) => setS({ ...Object.values(presets).find((p) => p.label === label), groups: s.groups });
  const preset = Object.values(presets).find((p) => p.label === s.label) ?? first; // the preset these settings started from
  const changed = Object.keys(preset).filter((k) => !['label', 'count', 'seed', 'groups'].includes(k) && String(s[k]) !== String(preset[k])).length;
  const setPlayers = (next) => set((o) => {
    const cur = o.slates[slateKey];
    return { slates: { ...o.slates, [slateKey]: { ...cur, name: cur?.name ?? null, players: next(cur?.players ?? sample) } } };
  });
  const patchPlayer = (id, patch) => setPlayers((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const [feed, setNews] = useState({}), news = feed.sport === sport ? feed : { data: null, state: 'loading' };
  useEffect(() => watchNews(sport, (data, state) => setNews((o) => ({ sport, data: thisWeek(data, sport) ?? (o.sport === sport ? o.data : null), state }))), [sport]);
  useEffect(() => { // only real slates: the sample's players are invented
    if (!slate?.name || !news.data) return;
    const timed = applyTimes(slate.players, news.data.games), next = isFresh(news.data, sport) ? applyNews(timed, news.data.items ?? []) : timed;
    if (next !== slate.players) setPlayers(() => next);
  }, [news.data, slate]);
  // FanDuel slates that are ready to load. A slate from any FanDuel file is matched by its number, then kept up to date while the app is open.
  const [lists, setLists] = useState({});
  useEffect(() => { const off = ['nba', 'nfl'].map((k) => watchDoc(`slates/${k}`, (d) => d && setLists((o) => ({ ...o, [k]: d.list ?? [] })))); return () => off.forEach((f) => f()); }, []);
  // Settings measured on past contests. Kept on the device too, so they hold without a connection.
  useEffect(() => { const off = ['nba', 'nfl'].map((k) => watchDoc(`model/${k}`, (d) => d?.version && set((o) => (o.tuned?.[k]?.version === d.version ? {} : { tuned: { ...o.tuned, [k]: d }, settings: retune(o.settings, k, d) })))); return () => off.forEach((f) => f()); }, []);
  const ready = (n) => Object.values(lists).flat().find((x) => x.slate === n);
  const number = siteKey === 'fd' && slate?.name && !slate.noIds ? slateNo(slate.players) : null, listed = number ? ready(number) : null;
  const [doc, setDoc] = useState(null);
  useEffect(() => (listed ? watchDoc(`slates/${number}`, (d) => d && setDoc(d)) : undefined), [number, !!listed]);
  const fed = !!slate?.asOf && !slate.manual; // projections on this slate come from STAT-API
  useEffect(() => {
    if (!doc || doc.slate !== number || slate.manual || !(Date.parse(doc.asOf) > (Date.parse(slate.asOf) || 0))) return;
    set((o) => { const cur = o.slates[slateKey]; return { slates: { ...o.slates, [slateKey]: { ...cur, asOf: doc.asOf, own: doc.own, players: applyFeed(cur.players, doc, !cur.asOf) } } }; });
  }, [doc, number, slate]);
  const manual = () => set((o) => ({ slates: { ...o.slates, [slateKey]: { ...o.slates[slateKey], manual: true } } }));
  const automatic = () => set((o) => ({ slates: { ...o.slates, [slateKey]: { ...o.slates[slateKey], manual: false, asOf: null } } }));
  const [now, setNow] = useState(easternNow);
  useEffect(() => { const t = setInterval(() => setNow(easternNow()), 30000); return () => clearInterval(t); }, []);
  const canSwap = type === 'classic' && !!slate?.name;
  const live = !!slate?.name && players.some((p) => started(p, now));
  const entered = !!lineups.length && lineups.every((l) => l.entry); // loaded from the site's own entries file
  const contests = entered ? contestsIn(lineups) : [];
  const review = useMemo(() => (entered ? reviewEntries(lineups, byId, now) : null), [entered, lineups, byId, now]);
  const missing = useMemo(() => usage(lineups, byId).filter(([p]) => p.out), [lineups, byId]);
  const gone = missing.filter(([p]) => !(live && started(p, now))), held = missing.filter(([p]) => live && p.live && !hasTime(p)); // held: only locked because the user marked the game
  const hit = lineups.filter((l) => l.ids.some((id) => gone.some(([p]) => p.id === id))).length;
  // How many lineups use each player, for the news alerts. A build is written once it has settled.
  const counts = useMemo(() => (slate?.name && lineups.length ? lineupCounts(lineups, byId, { sport, site: site.name, type, entered }) : null), [slate?.name, lineups, byId]);
  useEffect(() => { if (!counts) return; const t = setTimeout(() => saveCounts(buildKey.startsWith(sport) ? buildKey : `${sport}-${buildKey}`, counts), 1500); return () => clearTimeout(t); }, [counts]);
  const gainers = (ps) => (slate?.name && isFresh(news.data, sport) ? autoRaises(ps, news.data.items ?? [], (p) => started(p, easternNow())) : []);
  const soon = useMemo(() => (canSwap && hit ? gainers(players) : []), [canSwap, !!hit, players, news.data, now]);
  // Healthy players in these lineups who covered for someone now back. The news also covers players the user already dealt with.
  const eased = slate?.name && lineups.length && isFresh(news.data, sport) ? (news.data.items ?? []).filter((it) => !fed || !(Date.parse(it.at) < Date.parse(slate.asOf))).flatMap((it) => cuts(players, it)).filter((c) => !c.used && !c.kept && !started(byId.get(c.id), now))
    .map((c) => ({ ...c, n: lineups.filter((l) => l.ids.includes(c.id)).length })).filter((c) => c.n) : [];
  const stars = slate?.name && nba && !fed && isFresh(news.data, sport) ? starBoosts(players, news.data.items ?? []).filter((b) => !started(byId.get(b.id), now)) : [];
  const alerts = players.filter((p) => p.newsOut && p.out && p.proj >= 5).length + stars.filter((b) => !b.used).length;
  const parked = st.builds[`${buildKey}-entries`]?.lineups ?? []; // entered lineups set aside while building new ones
  const park = () => { setMsg(null); set((o) => ({ builds: { ...o.builds, [`${buildKey}-entries`]: { lineups }, [buildKey]: { lineups: [] } } })); };
  // The entries as the site's file had them, however many swaps have been made since.
  const imported = slate?.entries?.mode === mode ? slate.entries.list : entered ? lineups.map((l) => l.entry) : [];
  const restore = () => {
    const mine = lineupsFromEntries(imported, players, site, type), sent = lineups.some((l) => l.sent);
    setBuild({ lineups: mine });
    setMsg({ text: `These are your ${mine.length} ${site.name} lineups as they were in the file you last imported.${sent ? ` If you have uploaded changes since then, import a new ${siteKey === 'dk' ? 'Edit Entries' : 'CSV Edit'} file instead.` : ''}` });
  };
  const unpark = () => { setMsg(null); set((o) => ({ builds: { ...o.builds, [`${buildKey}-entries`]: { lineups: [] }, [buildKey]: { lineups: parked } } })); };
  const setBuild = (b) => set((o) => ({ builds: { ...o.builds, [buildKey]: b } }));

  const start = async (name, kind, args, done) => {
    setMsg(null); setJob({ name, done: 0, total: 0 });
    try { done(await runJob(kind, { sport, siteKey, type, players, ...args }, ([d, total]) => setJob({ name, done: d, total }))); }
    catch (e) { if (e.message !== 'cancelled') setMsg({ text: e.message, bad: true }); }
    setJob(null);
  };
  const showLineups = (at = 'nav') => {
    setTab('lineups');
    if (window.innerWidth <= 860) setTimeout(() => document.querySelector(at)?.scrollIntoView(), 50); // stacked layout: jump to the results
  };
  const some = Object.values(lists).some((l) => l.some((x) => easternNow(new Date(x.start)) > now - 6 * 36e5));
  const averages = !!slate?.name && !slate.noIds && !slate.asOf && !(listed && !slate.manual) && onlyAverages(slate.players);
  const optimize = () => (entered && players.some((p) => started(p, easternNow())) ? setMsg({ text: canSwap ? 'Games have started, so your entered lineups cannot be rebuilt. Use late swap on the Lineups tab instead.' : 'The game has started, so these entries are locked.', bad: true }) : start('Building lineups', 'optimize', { s: entered ? { ...s, count: mostEntries(lineups) } : s }, (r) => {
    if (entered && r.lineups.length) {
      setBuild({ lineups: fillEntries(lineups, r.lineups) });
      const short = mostEntries(lineups) - r.lineups.length;
      setMsg({ text: `Rebuilt your ${lineups.length} entered lineups. Check the summary below, then download the file.${short > 0 ? ` Your settings only allowed ${r.lineups.length} different lineups, so some repeat within a contest.` : ''}`, bad: short > 0 });
    } else {
      setBuild({ lineups: r.lineups });
      if (r.notes.length) setMsg({ text: r.notes.join(' '), bad: !r.lineups.length });
    }
    if (r.lineups.length) showLineups();
  }));
  // Teammates the news says will gain work are raised first, so the swap can use them. The raises are kept only if the swap changes something.
  const lateSwap = (how, edit = (p) => p) => {
   const up = new Map(gainers(players.map(edit)).map((r) => [r.id, r])), pool = derive(raw.map((p) => { const x = edit(p); return up.has(p.id) ? { ...x, ...raiseBy(up.get(p.id)) } : x; }), site, type);
   return start('Finding swaps', 'swap', { s, lineups, how, now: easternNow(), players: pool }, (r) => {
    const at = new Map(pool.map((p) => [p.id, p])), out = [...new Set(r.lineups.flatMap((l) => l.swap?.out ?? []))].map((id) => at.get(id)).filter((p) => p?.out).map((p) => p.name);
    if (r.changed) setBuild({ lineups: r.lineups, ...(entered ? {} : { before: lineups }) }); // nothing changed: keep what was there, including Undo
    if (r.changed && up.size) setPlayers((ps) => ps.map((p) => (up.has(p.id) ? { ...p, ...raiseBy(up.get(p.id)) } : p)));
    const more = r.changed && up.size ? ` Projections raised first: ${listNames([...up.values()].map((x) => `${x.name} to ${x.to.toFixed(1)}`))}.` : '';
    const stuck = r.stuck ? ` ${r.stuck} could not be fixed under ${site.name}'s rules, so ${r.stuck > 1 ? 'they were' : 'it was'} left alone.` : '';
    const what = how === 'out' && out.length ? `Replaced ${listNames(out)} in ${r.changed} of ${lineups.length} lineups.` : `Changed ${r.changed} of ${lineups.length} lineups.`;
    setMsg({ text: `${r.changed ? `${what} ${entered ? 'Check the summary below, then download the file.' : live ? `Enter the changes on ${site.name} before those games start.` : `If you have already entered these lineups, make the same changes on ${site.name}.`}` : r.stuck ? 'Nothing was changed.' : `Nothing was changed. ${whyNoSwaps(lineups, at, easternNow(), how)}`}${more}${stuck}`, bad: !!r.stuck });
    showLineups();
   });
  };
  const simulate = (contest, size) => start('Simulating', 'simulate', { lineups, contest, size }, (sim) => setBuild({ lineups, sim }));

  const rates = (draws) => start('Solving simulated slates', 'optimals', { s, draws }, (r) => set((o) => ({ optimals: { ...o.optimals, [buildKey]: r } })));
  const without = (o, key) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith(key)));

  // Contest ownership goes onto a slate that is already loaded: the open one if it fits, else any that does. False when the text is something else.
  const takeOwnership = (text) => {
    const one = readOwnership(text, 'mass')?.type; // the file may be for the other slate type, which has its own build settings
    if (!one) return false;
    const set0 = presetsFor(mode, one, sport, st.tuned?.[sport]), label = st.settings[`${prefix(sport)}${one}-${mode}`]?.label;
    const f = readOwnership(text, mode === 'cash' ? 'cash' : Object.keys(set0).find((k) => set0[k].label === label) ?? 'mid');
    const tries = [slateKey, ...Object.keys(st.slates)].filter((k) => st.slates[k]?.name && k.endsWith(`-${f.type}`)).map((k) => ({ k, ...applyOwnership(f, st.slates[k].players) }));
    const hit = tries.find((x) => x.matched >= Math.min(5, f.recs.length) && x.matched >= f.recs.length * 0.6 && x.priced >= x.matched * 0.6);
    if (!hit) throw new Error(tries.some((x) => x.matched >= f.recs.length * 0.6) ? 'These players match your slate but the salaries do not, so this ownership is probably for the other site. Nothing was changed.'
      : `This ownership file is for ${f.type === 'showdown' ? 'a single game' : 'a main slate'} with ${f.recs.slice(0, 3).map((x) => x.name).join(', ')}${f.recs.length > 3 ? ` and ${f.recs.length - 3} more` : ''}. That does not match a ${f.type === 'showdown' ? 'single game' : 'main slate'} you have loaded. If it is the right file, load that player list first. Nothing was changed.`);
    set((o) => ({ ...(hit.k === slateKey ? {} : { sport: hit.k.startsWith('nba-') ? 'nba' : 'nfl', siteKey: hit.k.includes('dk-') ? 'dk' : 'fd', type: f.type }), slates: { ...o.slates, [hit.k]: { ...o.slates[hit.k], players: hit.players } } }));
    setTab('players');
    setMsg({ text: `Added ownership for ${hit.matched} players${f.contest ? ` from ${f.contest}` : ''}. Projections were not changed.${lineups.length ? ' Build again to use it.' : ''}` });
    return true;
  };

  // A finished upload file, from this app or anywhere else. It has no player list, so it goes onto the loaded slate its players belong to.
  const takeUpload = (text) => {
    const f = readUpload(text);
    if (!f) return false;
    const load = (k) => { const nbaKey = k.startsWith('nba-'), x = siteOf(nbaKey ? 'nba' : 'nfl', k.includes('dk-') ? 'dk' : 'fd'), t = k.endsWith('showdown') ? 'showdown' : 'classic'; return lineupsFromEntries(f.entries, derive(st.slates[k].players, x, t), x, t); };
    const hit = [...new Set([slateKey, ...Object.keys(st.slates)])].filter((k) => st.slates[k]?.name && !st.slates[k].noIds).map((k) => ({ k, mine: load(k) })).find((x) => x.mine.length >= f.entries.length / 2);
    if (!hit) { const x = ready(f.entries[0].ids[0].split('-')[0]); throw new Error(`These lineups are for ${x ? slateName(x) : 'a slate that is not loaded'}. ${x ? 'Tap that slate above' : 'Load that slate'} first, then choose this file again. Nothing was changed.`); }
    const { k, mine } = hit, hoop = k.startsWith('nba-'), lines = f.entered ? mine : mine.map(({ entry, ...l }) => l);
    const rk = `${hoop ? 'nba-' : ''}classic-gpp`, big = f.entered && mode === 'gpp' && k.endsWith('classic') && mostEntries(mine) > 25, mass = presetsFor('gpp', 'classic', hoop ? 'nba' : 'nfl', st.tuned?.[hoop ? 'nba' : 'nfl']).mass;
    set((o) => ({
      sport: hoop ? 'nba' : 'nfl', siteKey: k.includes('dk-') ? 'dk' : 'fd', type: k.endsWith('showdown') ? 'showdown' : 'classic',
      builds: { ...o.builds, [`${k}-${mode}`]: { lineups: lines } }, ...(f.entered ? { slates: { ...o.slates, [k]: { ...o.slates[k], entries: { mode, list: f.entries } } } } : {}),
      ...(big && o.settings[rk]?.label !== mass.label ? { settings: { ...o.settings, [rk]: { ...mass, baker: !!o.settings[rk]?.baker } } } : {}),
    }));
    setTab('exposure');
    const short = f.entries.length - mine.length;
    setMsg({ text: `Showing the ${mine.length} lineups in this file.${short ? ` ${short} more could not be read.` : ''} ${f.entered ? `The app now treats them as your live entries, so upload this file to ${k.includes('dk-') ? 'DraftKings' : 'FanDuel'} too if you have not yet.` : ''}`.trim(), bad: short > 0 });
    return true;
  };

  const leftOut = (names) => (names.length ? ` The file leaves out ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}, so ${names.length > 1 ? 'they are' : 'that player is'} now projected at 0.` : '');
  // Returns true once a slate (or fresh projections for the loaded one) is in place.
  const loadSlate = (text, label) => {
    try {
      if (takeOwnership(text) || takeUpload(text)) return true;
      const r = importSlate(text), key = `${prefix(r.sport)}${r.site}-${r.type}`, siteName = siteOf(r.sport, r.site).name, old = st.slates[key];
      if (r.noIds && r.type === 'classic' && type === 'showdown' && slate?.name && r.sport === sport && r.site === siteKey && coversGame(r.players, slate.players)) {
        const m = importProjections(text, slate.players), few = m.matched < slate.players.length / 3;
        const rest = m.players.filter((p) => p.avg > 0 && p.proj === p.avg && !p.out).sort((a, b) => b.proj - a.proj);
        set((o) => ({ slates: { ...o.slates, [slateKey]: { ...o.slates[slateKey], players: m.players, manual: true } } })); setTab('players');
        setMsg({ text: `Updated projections for ${m.matched} players in this single game. Other games on that page were left out.${few ? ' That is a short list, so check that you are logged in to Daily Fantasy Fuel.' : ''}${rest.length ? ` Still on a season average: ${rest.slice(0, 4).map((p) => p.name).join(', ')}${rest.length > 4 ? ` and ${rest.length - 4} more` : ''}.` : ''}${leftOut(m.dropped)}`, bad: few });
        return true;
      }
      const auto = !r.noIds && r.site === 'fd' && !old?.noIds && !old?.manual && !!ready(slateNo(r.players)); // its projections arrive by themselves
      let kept = {}, big = false, info = `Loaded ${r.players.length} ${SPORTS[r.sport].name} players for ${siteName}. `;
      if (r.noIds && old?.name) { // projections for a slate that is already loaded
        const m = importProjections(text, old.players);
        const price = new Map(m.matched ? old.players.map((p) => [`${nameKey(p.name)}|${teamKey(p.team)}`, p.salary]) : []);
        const same = r.players.filter((p) => price.get(`${nameKey(p.name)}|${teamKey(p.team)}`) === p.salary).length; // later in the day a file may list only the games left
        const teams = new Set(r.players.map((p) => teamKey(p.team))), whole = old.players.every((p) => started(p, easternNow()) || teams.has(teamKey(p.team))); // a smaller slate from the same week is a new slate
        if ((!old.noIds && m.matched >= old.players.length / 3) || (whole && same >= r.players.length * 0.8)) {
          const file = new Map(r.players.map((p) => [p.id, p])), had = new Set(old.players.map((p) => p.id));
          if (old.noIds) m.players = [...m.players.map((p) => (file.get(p.id)?.elig ? { ...p, elig: file.get(p.id).elig } : p)), ...r.players.filter((p) => !had.has(p.id))];
          set((o) => ({ sport: r.sport, siteKey: r.site, type: r.type, slates: { ...o.slates, [key]: { ...old, players: m.players, manual: true } } }));
          setTab('players'); setMsg({ text: `Updated projections for ${m.matched} players on your loaded ${siteName} slate.${leftOut(m.dropped)}` });
          return true;
        }
        if (!old.noIds && r.type === 'classic' && r.players.length <= 30) throw new Error(`That page only had ${r.players.length} players, so nothing was changed. Daily Fantasy Fuel shows the full list after you log in. Log in there, reload the projections page, then copy it again.`);
      }
      if (r.noIds) info += `${r.guessed ? 'The site was worked out from the salaries. ' : ''}You can build now and enter lineups by hand. To upload them instead, also import the ${siteName} salary file. Your projections will carry over.${r.sport === 'nba' && !r.players.some((p) => p.elig.length > 1) ? ' Players only have one position each here. If you use the iPhone bookmark, replace its code with the new one from the import window to bring in second positions.' : ''}`;
      else {
        const entries = r.entries ?? [];
        const again = !!old?.name && !old.noIds && sameSlate(old.players, r.players), plain = again && onlyAverages(old.players);
        const c = old?.noIds || again || (entries.length && old?.name) ? carryOver(old.players, r.players, again) : null;
        if (c && c.matched >= r.players.length / 3) {
          r.players = c.players;
          kept = Object.fromEntries(Object.entries(st.builds).filter(([k]) => k.startsWith(key)).map(([k, b]) => [k, { lineups: withIds(b.lineups, c.ids) }]).filter(([, b]) => b.lineups.length));
          const n = Object.values(kept).reduce((a, b) => a + b.lineups.length, 0);
          if (again) info += plain && !auto ? "Projections are still each player's season average, so add your own before you enter a contest." : `This is the slate you already had, so your projections${n ? ` and ${n} lineups` : ''} were kept.`;
          else info += `Projections carried over for ${c.matched} of them.${leftOut(c.dropped)} ${n ? `Your ${n} lineups now have upload IDs, so download them again.` : 'Build your lineups again to get an upload file.'}`;
        }
        else if (!auto) info += "Projections start as each player's season average, so add your own before you enter a contest.";
        if (entries.length) {
          const mine = lineupsFromEntries(entries, derive(r.players, siteOf(r.sport, r.site), r.type), siteOf(r.sport, r.site), r.type);
          kept = { ...kept, [`${key}-${mode}`]: { lineups: mine } };
          big = mode === 'gpp' && r.type === 'classic' && mine.length > 0 && mostEntries(mine) > 25; // a rebuild of this many entries needs the 150-max settings
          info = `Loaded ${mine.length} of your ${entries.length} entered lineups. ${auto ? 'Projections and ownership are from STAT-API.' : c && !plain ? 'Your projections carried over.' : `Projections are only season averages, so import projections before you ${r.type === 'classic' ? 'swap' : 'rebuild'}.`}`;
        }
      }
      if (auto && !r.entries?.length) info += 'Projections and ownership are from STAT-API.';
      const bigKey = `${prefix(r.sport)}classic-gpp`, mass = presetsFor('gpp', 'classic', r.sport, st.tuned?.[r.sport]).mass;
      const toMass = (cur) => (cur?.label === mass.label ? cur : { ...mass, baker: !!cur?.baker });
      const keepFeed = !r.noIds && old?.name && !old.noIds && sameSlate(old.players, r.players) ? { asOf: old.asOf, own: old.own, manual: old.manual } : old?.noIds && !r.noIds ? { manual: true } : {};
      set((o) => ({
        sport: r.sport, siteKey: r.site, type: r.type, slates: { ...o.slates, [key]: { name: label, players: r.players, noIds: r.noIds, ...keepFeed, ...(r.entries?.length ? { entries: { mode, list: r.entries } } : !r.noIds && old?.entries && sameSlate(old.players, r.players) ? { entries: old.entries } : {}) } },
        builds: { ...without(o.builds, key), ...kept }, optimals: without(o.optimals, key),
        settings: ((all) => (big ? { ...all, [bigKey]: toMass(all[bigKey]) } : all))(Object.fromEntries(Object.entries(o.settings).map(([k, v]) => [k, k.startsWith('nba-') === (r.sport === 'nba') ? { ...v, groups: [] } : v]))),
      }));
      setTab(r.entries?.length && kept[`${key}-${mode}`] ? 'lineups' : 'players');
      setMsg({ text: info });
      return true;
    } catch (e) { setBad(e.message); return false; }
  };
  // One tap on a FanDuel slate. Loading the slate that is already open keeps its lineups.
  const openSlate = async (x) => {
    setBad('');
    const d = await getDoc(`slates/${x.slate}`);
    if (!d) { setBad('That slate did not load. Check your connection and try again.'); return; }
    const key = `${prefix(d.sport)}fd-${d.type}`, here = slateNo(st.slates[key]?.players) === d.slate && !st.slates[key].noIds;
    const fresh = here ? null : applyFeed(playersFrom(d), d, true);
    set((o) => ({
      sport: d.sport, siteKey: 'fd', type: d.type,
      ...(here ? { slates: { ...o.slates, [key]: { ...o.slates[key], manual: false, ...(o.slates[key].manual ? { asOf: null } : {}) } } } : {
        slates: { ...o.slates, [key]: { name: slateName(d), players: fresh, noIds: false, asOf: d.asOf, own: d.own } },
        builds: without(o.builds, key), optimals: without(o.optimals, key),
        settings: Object.fromEntries(Object.entries(o.settings).map(([k, v]) => [k, k.startsWith('nba-') === (d.sport === 'nba') ? { ...v, groups: [] } : v])),
      }),
    }));
    setTab('players'); dlg.current.close();
    setMsg({ text: here ? `${slateName(d)} is open. Your lineups were kept.` : `Loaded ${slateName(d)}: ${fresh.length} players with projections and ownership. Press Build lineups when you are ready.` });
  };
  const take = (text, label) => { setBad(''); if (loadSlate(text, label)) { area.current.value = ''; dlg.current.close(); } };
  const resetSample = () => set((o) => {
    const { [slateKey]: _, ...slates } = o.slates;
    return { slates, builds: without(o.builds, slateKey), optimals: without(o.optimals, slateKey) };
  });
  const csv = () => exportUpload(lineups, players, siteKey, site, type);
  // Checked again at the moment of saving, because a game may have started since the page was drawn.
  const blocked = () => {
    if (!entered || !reviewEntries(lineups, byId, easternNow()).moved) return false;
    setNow(easternNow());
    setMsg({ text: `This file changes players whose games have started, so ${site.name} would reject it. Press Back to my ${site.name} lineups, then replace players from there.`, bad: true });
    return true;
  };
  const sent = () => entered && setBuild({ ...build, lineups: lineups.map((l) => ({ ...l, sent: l.slots.map((q) => q.id) })) });
  const download = async () => {
    if (blocked()) return;
    try { await saveFile(uploadName(lineups, `${prefix(sport)}${siteKey}-${mode}`, !slate?.name || slate.noIds), csv()); sent(); } catch (e) { setMsg({ text: e?.message || 'The file was not saved. Use Copy instead.', bad: true }); }
  };
  const copy = async () => {
    if (blocked()) return;
    try { await navigator.clipboard.writeText(csv()); sent(); setMsg({ text: 'Lineups copied as CSV.' }); } catch { setMsg({ text: 'The browser blocked copying. Use Download instead.', bad: true }); }
  };
  const last = (p) => (p.pos === 'DST' ? p.name : p.name.replace(/,? (jr|sr|ii|iii|iv|v)\.?$/i, '').split(' ').slice(1).join(' ') || p.name);
  const lineupsWord = (n) => `${n} lineup${n === 1 ? '' : 's'}`;

  return (
    <>
      <header>
        <h1>Over/Under Street</h1>
        <div className="slate">
          <p>{slate?.name ? <><b>{slate.name}</b>, {raw.length} players{slate.noIds ? ', no upload IDs' : ''}</> : <><b>Sample slate</b>, invented players</>}</p>
          <button type="button" aria-label="Import slate" onClick={() => { setBad(''); dlg.current.showModal(); }}>Import<span className="wide"> slate</span></button>
        </div>
        <button className="look" type="button" aria-label={`${st.theme === 'dark' ? 'Light' : 'Dark'} mode`} onClick={() => set({ theme: st.theme === 'dark' ? 'light' : 'dark' })}><svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6" /><path d="M8 2a6 6 0 0 1 0 12z" /></svg></button>
        <select id="sport" aria-label="Sport" value={sport} onChange={(e) => { setMsg(null); set({ sport: e.target.value }); }} disabled={!!job}>{Object.entries(SPORTS).map(([k, x]) => <option key={k} value={k}>{x.name}</option>)}</select>
      </header>

      <div className="ctl">
        <Seg label="Site" value={siteKey} onChange={(v) => set({ siteKey: v })} options={[['dk', 'DraftKings'], ['fd', 'FanDuel']]} />
        <Seg label="Slate" value={type} onChange={(v) => set({ type: v })} options={[['classic', 'Main slate'], ['showdown', siteKey === 'dk' ? 'Showdown' : 'Single game']]} />
        <Seg label="Contest type" value={mode} onChange={(v) => set({ mode: v })} options={[['cash', 'Cash'], ['gpp', 'GPP']]} />
        <Seg label="Presets" value={s.label} onChange={(v) => usePreset(v)} options={Object.values(presets).map((p) => [p.label, p.label])} />
        {mode === 'gpp' && type === 'classic' && <div className="seg"><button type="button" aria-pressed={!!s.baker} onClick={() => setS({ baker: !s.baker })}>Sharp mode</button></div>}
        <div className="go">
          {job ? (
            <><progress max={job.total || 1} value={job.total ? job.done : undefined} aria-label={job.name} />
              <span role="status">{job.name}{job.total ? `: ${job.done} of ${job.total}` : '…'}</span><button type="button" onClick={cancelJob}>Cancel</button></>
          ) : <>
            <button type="button" onClick={() => opts.current.showModal()}>Settings{changed ? ` (${changed})` : ''}</button>
            {!entered && <Count value={s.count} onChange={(v) => setS({ count: v })} />}
            {entered && live ? <button type="button" className="build" disabled={!canSwap} onClick={() => showLineups(hit ? 'nav' : '.late')}>{canSwap ? 'Go to late swap' : 'Game started'}</button>
              : <button type="button" className="build" onClick={optimize}>{entered ? `Rebuild all ${lineups.length} entries` : s.count === 1 ? 'Build lineup' : 'Build lineups'}</button>}
          </>}
        </div>
      </div>

      <dialog ref={opts} className="sheet" aria-labelledby="opts-h" onClick={(e) => e.target === opts.current && opts.current.close()}>
        <div className="top"><h2 id="opts-h">{mode === 'cash' ? 'Cash' : 'GPP'} settings</h2>
          {changed > 0 && <button type="button" className="quiet" onClick={() => usePreset(preset.label)}>Reset to {preset.label}</button>}
          <button type="button" className="build" onClick={() => opts.current.close()}>Done</button></div>
        <Settings key={buildKey} {...{ tested: st.tuned?.[sport]?.[`${type}-${mode}`]?.[goal] ? st.tuned[sport].basis : null, late: (g) => setPlayers((ps) => { const on = ps.some((p) => p.game === g && p.late); return ps.map((p) => (p.game === g ? { ...p, late: !on } : p)); }), s, setS, mode, type, sport, site, players, byId }} />
      </dialog>

      <dialog ref={dlg} aria-labelledby="slate-h">
        <h2 id="slate-h">{some ? 'Choose a slate' : 'Import a slate'}</h2>
        {bad && <p className="note" role="alert">{bad}</p>}
        {some ? <Slates {...{ lists, now, current: number, open: openSlate, entered: (x) => { const k = `${prefix(x.sport)}fd-${x.type}`, cur = st.slates[k]; return slateNo(cur?.players) !== x.slate && ['gpp', 'cash'].some((m) => st.builds[`${k}-${m}`]?.lineups.some((l) => l.entry)) && cur.players.some((q) => !started(q, now)); } }} />
          : <p>Use an NFL or NBA projections file from <a href={`https://www.dailyfantasyfuel.com/${sport}/projections/`}>Daily Fantasy Fuel</a>, or the player list from a DraftKings or FanDuel contest page. To change lineups you already entered, use the file from Edit Entries on DraftKings or CSV Edit on FanDuel.</p>}
        {some && <h3>Change lineups you already entered</h3>}
        {some && <p>Choose the file from CSV Edit on FanDuel, or an upload file to see its lineups and exposure.</p>}
        <button type="button" className={some ? '' : 'build'} onClick={() => file.current.click()}>{some ? 'Choose CSV Edit file' : 'Choose a CSV file'}</button>
        <input ref={file} id="salary-file" type="file" accept=".csv,.txt,text/csv,text/plain" hidden onChange={async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) take(await f.text(), f.name); }} />
        <Fold on={some}>
        <label htmlFor="slate-text">Or paste the rows here</label>
        <textarea id="slate-text" ref={area} rows="7" placeholder={`Player,Pos,Team,Opp,Salary,Proj,Own\n${SPORTS[sport].sample}`} />
        <details>
          <summary>On an iPhone? Set up a one-tap copy</summary>
          <p>Daily Fantasy Fuel's CSV button does not work on iPhones. This Safari bookmark copies the same players instead. You set it up once.</p>
          <ol>
            <li>Copy the bookmark code. <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(bookmark); setCopied('Copied.'); } catch { setCopied('Copying was blocked. Select all the code below and copy it.'); } }}>Copy code</button> <span role="status">{copied}</span>
              <input id="bm-code" readOnly value={bookmark} aria-label="Bookmark code" onFocus={(e) => e.target.select()} /></li>
            <li>In Safari, open any page, tap Share, then Add Bookmark. Name it Copy slate and save.</li>
            <li>Open your bookmarks, tap Edit, tap Copy slate, and replace its address with the code.</li>
            <li>On Daily Fantasy Fuel, log in (a free account shows every player) and open the projections for your site and slate.</li>
            <li>Open your bookmarks and tap Copy slate, then tap Copy. Come back here and paste above.</li>
          </ol>
        </details>
        <div><button type="button" onClick={() => take(area.current.value, 'Pasted slate')}>Load pasted rows</button>{slate && <button type="button" onClick={() => { resetSample(); dlg.current.close(); }}>Use the sample slate</button>}<button type="button" onClick={() => dlg.current.close()}>Cancel</button></div>
        </Fold>
      </dialog>

      <main>
        <section>
          <nav role="tablist">
            {TABS.map(([k, label]) => <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>{label}{k === 'lineups' && lineups.length ? ` (${lineups.length})` : k === 'news' && alerts ? ` (${alerts})` : ''}</button>)}
          </nav>
          {msg && <p className={msg.bad ? 'msg bad' : 'msg'} role={msg.bad ? 'alert' : 'status'}>{msg.text}<button type="button" aria-label="Dismiss" onClick={() => setMsg(null)}>×</button></p>}
          {tab === 'players' && listed && slate.manual && <p className="msg part"><span>This slate uses projections you imported.</span><button type="button" onClick={automatic}>Use STAT-API</button></p>}
          {tab === 'players' && fed && <p className="fit">Projections from STAT-API, {clockOf(slate.asOf)}. Ownership is for {slate.own?.[ownFrom(slate.own, goal)] ?? 'this contest type'}.</p>}
          {tab === 'players' && some && !slate?.name && <p className="msg part"><span>These are invented players.</span><button type="button" onClick={() => { setBad(''); dlg.current.showModal(); }}>Choose a slate</button></p>}
          {averages && <p className="msg avgs"><span><b>These are season averages, not projections for today.</b> Players with a new role are rated far too low. Import today&apos;s projections before you build.</span><button type="button" onClick={() => { setBad(''); dlg.current.showModal(); }}>Import</button></p>}
          {hit > 0 && <div className="msg bad fix" role="alert"><p>{gone.length === 1 ? <><b>{gone[0][0].name}</b> is {/^D/.test(gone[0][0].status) ? 'doubtful' : 'out'} and is in {hit} of your {lineups.length} lineups.</> : <><b>Out:</b> {gone.map(([p, n]) => `${p.name} (${n})`).join(', ')}</>}</p>
            {!!soon.length && <p className="plain">Also raises {listNames(soon.map((r) => `${r.name} (${r.q.proj.toFixed(1)} to ${r.to.toFixed(1)})`))}, who should gain {nba ? 'minutes' : 'work'}.</p>}
            {canSwap ? <button type="button" className="build" disabled={!!job} onClick={() => lateSwap('out')}>Replace {gone.length === 1 ? last(gone[0][0]) : `${gone.length} players`} in {lineupsWord(hit)}</button>
              : !live && <button type="button" className="build" disabled={!!job} onClick={optimize}>Rebuild without {gone.length === 1 ? last(gone[0][0]) : 'them'}</button>}</div>}
          {held.length > 0 && <p className="msg bad" role="alert">{listNames(held.map(([p]) => p.name))} {held.length > 1 ? 'are' : 'is'} out, but you marked {listNames([...new Set(held.map(([p]) => p.game))])} as started. If that is wrong, tap the game again under Late swap.</p>}
          {eased.map((c) => <p className="msg part" role="alert" key={c.id}><span><b>{c.back} is back,</b> so {c.name} could lose {nba ? 'minutes' : 'work'}. {c.n} of your {lineups.length} lineups use {c.name}.</span>
            {canSwap && <button type="button" disabled={!!job} onClick={() => { const off = { out: true, lock: false }; patchPlayer(c.id, off); lateSwap('out', (p) => (p.id === c.id ? { ...p, ...off } : p)); }}>Swap out</button>}
            <button type="button" onClick={() => patchPlayer(c.id, { kept: c.back })}>Keep</button></p>)}
          {tab === 'lineups' && (entered ? <Entries {...{ lineups, contests, review, site, siteKey, live, single: !canSwap, now, busy: !!job, download, restore: (review.changed > 0 || lineups.length !== imported.length) && restore, park }} />
            : !!parked.length && <p className="msg part"><span>Your {parked.length} entered lineups are set aside. Injury alerts here do not cover them.</span><button type="button" onClick={unpark}>Go back to them</button></p>)}
          {tab === 'news' && <News key={`${slateKey}-${!!slate?.name}`} {...{ sport, news: news.data, state: news.state, players, real: !!slate?.name, patchPlayer, stars }} />}
          {tab === 'players' && <Pool key={slateKey} {...{ sport, players, mode, type, patchPlayer, setPlayers, takeOwnership, manual }} />}
          {!['players', 'news', 'optimals'].includes(tab) && !lineups.length && <p className="empty">No {mode === 'cash' ? 'cash' : 'GPP'} lineups yet. Press Build and they will show up here.</p>}
          {tab === 'lineups' && !!lineups.length && <Lineups {...{ lineups, byId, site, now, late: canSwap ? { players, siteKey, run: lateSwap, mark: (g) => setPlayers((ps) => { const on = ps.some((p) => p.game === g && p.live); return ps.map((p) => (p.game === g ? { ...p, live: !on } : p)); }), busy: !!job, undo: !entered && build.before && (() => { setBuild({ lineups: build.before }); setMsg(null); }) } : null, download, copy, siteKey, entered, noIds: !slate?.name || slate.noIds, sample: !slate?.name, sim: build.sim, remove: (key) => setBuild({ lineups: lineups.filter((l) => l.key !== key) }) }} />}
          {tab === 'exposure' && !!lineups.length && <Exposure {...{ lineups, byId, type, site }} />}
          {tab === 'optimals' && <Optimals {...{ data: st.optimals[buildKey], byId, type, site, busy: !!job, run: rates }} />}
          {tab === 'sim' && !!lineups.length && <Sim key={buildKey} {...{ lineups, byId, mode, type, sim: build.sim, simulate, busy: !!job, keep: (n) => { const best = [...build.sim.lineups].sort((a, b) => b.roi - a.roi).slice(0, n).map((r) => r.key); setBuild({ lineups: best.map((k) => lineups.find((l) => l.key === k)) }); setTab('lineups'); } }} />}
        </section>
      </main>
      <footer>Site rules can change, so check the contest page before you enter. Not affiliated with DraftKings or FanDuel. If gambling stops being fun, call 1-800-GAMBLER (US).</footer>
    </>
  );
}
