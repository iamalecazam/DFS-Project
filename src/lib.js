import EngineWorker from './worker.js?worker&inline';

const KEY = 'dfs-experience-v1'; // the app's old name, kept so saved slates and lineups still load
// The 25-max preset used to be 20-max, so settings saved under the old name move over.
const upgrade = ({ settings, ...o }) => ({ ...o, ...(settings ? { settings: Object.fromEntries(Object.entries(settings).map(([k, v]) => [k, v.label === '20-max' ? { ...v, label: '25-max', count: v.count === 20 ? 25 : v.count } : v])) } : {}) });
// The app used to start with made-up players. Edits to them were saved as a slate without a name, so those go, along with any lineups built from them.
const realOnly = (o) => {
  const slates = Object.fromEntries(Object.entries(o.slates ?? {}).filter(([, x]) => x?.name)), has = (k) => Object.keys(slates).some((x) => k.startsWith(`${x}-`));
  const keep = (x) => Object.fromEntries(Object.entries(x ?? {}).filter(([k]) => has(k)));
  return { ...o, slates, builds: keep(o.builds), optimals: keep(o.optimals) };
};
export const loadState = () => { try { return realOnly(upgrade(JSON.parse(localStorage.getItem(KEY)) ?? {})); } catch { return {}; } };
export const saveState = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full: carry on without saving */ } };

// Follows a document the scheduled checks write. Reports (data, state), where state explains a missing document.
export function watchDoc(path, report) {
  let stop = null, dead = false;
  if (!window.claude?.use) { report(null, 'off'); return () => {}; }
  const late = setTimeout(() => report(null, 'off'), 10000);
  window.claude.use('db').then((db) => {
    if (dead) return;
    if (!db) { clearTimeout(late); report(null, 'off'); return; }
    stop = db.doc(path).onSnapshot((s) => {
      if (!s.exists && s.metadata.fromCache) return;
      clearTimeout(late); report(s.exists ? s.data() : null, 'none');
    }, () => { clearTimeout(late); report(null, 'off'); });
  });
  return () => { dead = true; clearTimeout(late); stop?.(); };
}
export const watchNews = (sport, report) => watchDoc(sport === 'nba' ? 'news/nba' : 'news/latest', report);
export const getDoc = (path) => new Promise((done) => { const stop = watchDoc(path, (data) => { done(data); setTimeout(() => stop()); }); });

// Saves how many lineups use each player next to the news, for the monitor to read. Written only when it has changed. Nothing depends on it, so failures are ignored.
const SAVED = 'dfs-lineup-counts';
export async function saveCounts(id, counts) {
  const text = JSON.stringify(counts);
  try {
    const last = JSON.parse(localStorage.getItem(SAVED)) ?? {};
    if (last[id] === text || !window.claude?.use) return;
    const db = await window.claude.use('db');
    if (!db) return;
    await db.doc(`lineups/${id}`).set({ ...counts, savedAt: new Date().toISOString() });
    localStorage.setItem(SAVED, JSON.stringify({ ...last, [id]: text }));
  } catch { /* signed out, offline or refused */ }
}

let worker = null, rejectJob = null;
export function runJob(job, args, onProgress) {
  worker ??= new EngineWorker();
  return new Promise((resolve, reject) => {
    rejectJob = reject;
    worker.onmessage = ({ data }) => {
      if (data.progress) onProgress(data.progress);
      else if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (e) => { worker = null; reject(new Error(e.message || 'The solver could not start in this browser.')); };
    worker.postMessage({ job, args });
  });
}
export function cancelJob() { worker?.terminate(); worker = null; rejectJob?.(new Error('cancelled')); }

export async function saveFile(filename, data) {
  if (window.claude?.use) { // hosted as a Claude artifact, where plain downloads are blocked
    const d = await window.claude.use('downloads');
    if (!d) throw new Error('Downloads are not available here. Use Copy instead.');
    return d.save({ filename, data });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' }));
  a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
export const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '0.0');
export const signed = (n, d = 0) => {
  const v = Math.abs(n).toFixed(d);
  return +v === 0 ? v : `${n > 0 ? '+' : '−'}${v}`;
};
