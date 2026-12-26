import loadHighs from 'highs';
import wasm from 'highs/runtime?url&inline';
import { optimize, optimalRates } from './engine/optimizer.js';
import { lateSwap } from './engine/lateswap.js';
import { simulate } from './engine/contest.js';
import { siteOf } from './engine/rules.js';

let highs;
const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
// Start the solver from the bundled bytes: HiGHS would otherwise fetch them, which hosted pages may block.
const instantiateWasm = (imports, done) => { WebAssembly.instantiate(bytes(wasm), imports).then((r) => done(r.instance)); return {}; };

self.onmessage = async ({ data }) => {
  const onProgress = (done, total) => self.postMessage({ progress: [done, total] });
  try {
    const args = { ...data.args, site: siteOf(data.args.sport, data.args.siteKey), onProgress };
    if (data.job !== 'simulate') highs ??= await loadHighs({ instantiateWasm });
    self.postMessage({ result: data.job === 'simulate' ? simulate(args) : await ({ optimize, optimals: optimalRates, swap: lateSwap })[data.job]({ ...args, highs }) });
  } catch (e) {
    self.postMessage({ error: e?.message || String(e) });
  }
};
