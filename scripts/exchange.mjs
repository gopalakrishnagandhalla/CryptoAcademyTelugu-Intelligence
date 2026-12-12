// Exchange access for the server jobs: Bitget USDT-M perpetual futures only (see assets/bitget.js).
// get(path) takes the engine's futures paths (/fapi/v1/...) and answers them with Bitget data.
import {createRequire} from 'node:module';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const BG = require(join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'bitget.js'));

export async function getJSON(url, ms = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {signal: ctl.signal, headers: {'user-agent': 'cat-scanner'}});
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok && !(j && j.code)) { const e = new Error(r.status + ' ' + url.replace(/\?.*/, '')); e.status = r.status; throw e; }
    return j;
  } finally { clearTimeout(t); }
}
let gap = 0, last = 0;
export function pace(ms) { gap = ms; }
const paced = async url => {
  if (gap) { const w = last + gap - Date.now(); last = Math.max(Date.now(), last + gap); if (w > 0) await new Promise(r => setTimeout(r, w)); }
  for (let a = 0; ; a++) {
    try { return await getJSON(url); }
    catch (e) { if (a >= 2 || e.status === 403 || e.status === 451) throw e; await new Promise(r => setTimeout(r, 1500 * (a + 1))); }
  }
};
export const bitget = BG.create(paced);
export const get = path => bitget.get(path);
// kept for the callers: there is only one market now
export async function pickMarket() {
  try { await bitget.get('/fapi/v1/ping'); return {market: 'futures', note: ''}; }
  catch (e) { return {market: 'futures', note: `Bitget not reachable from this server: ${e.message}`}; }
}
