import loadHighs from 'highs';
import { SITES } from '../src/engine/rules.js';
import { derive } from '../src/engine/stats.js';
import { optimize } from '../src/engine/optimizer.js';
import { sampleSlate } from '../src/engine/sample.js';

export const highs = await loadHighs();
export const slate = (k, type, edit = (p) => p) => derive(sampleSlate(k, type).map(edit), SITES[k], type);
export const run = (k, type, s, players = slate(k, type)) => optimize({ highs, site: SITES[k], type, players, s }).then((r) => ({ ...r, players, by: new Map(players.map((p) => [p.id, p])) }));
export const count = (a, f) => a.filter(f).length;

