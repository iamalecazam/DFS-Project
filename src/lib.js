import EngineWorker from './worker.js?worker&inline';

const KEY = 'dfs-experience-v1'; // the app's old name, kept so saved slates and lineups still load
export const loadState = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } };
export const saveState = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode or full: carry on without saving */ } };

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
