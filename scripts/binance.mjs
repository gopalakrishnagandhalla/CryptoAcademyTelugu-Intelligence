// Binance access for the server jobs: futures (USD-M) or spot, with host fallback and gentle pacing.
const SPOT = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api1.binance.com'];
const FUT = ['https://fapi.binance.com'];
export async function getJSON(url, ms = 20000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {signal: ctl.signal, headers: {'user-agent': 'cat-scanner'}});
    if (!r.ok) { const e = new Error(r.status + ' ' + url.replace(/\?.*/, '')); e.status = r.status; throw e; }
    return await r.json();
  } finally { clearTimeout(t); }
}
let spotHost = 0, gap = 0, last = 0;
export function pace(ms) { gap = ms; }
// get(path): /fapi/... and /futures/... go to the futures host, /api/... to spot hosts
export async function get(path) {
  if (gap) { const w = last + gap - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); last = Date.now(); }
  if (path.startsWith('/fapi') || path.startsWith('/futures')) {
    for (let a = 0; a < 3; a++) { try { return await getJSON(FUT[0] + path); } catch (e) { if (e.status === 451 || e.status === 403 || a === 2) throw e; await new Promise(r => setTimeout(r, 1500 * (a + 1))); } }
  }
  let err;
  for (let k = 0; k < SPOT.length; k++) { const h = (spotHost + k) % SPOT.length; try { const j = await getJSON(SPOT[h] + path); spotHost = h; return j; } catch (e) { err = e; } }
  throw err;
}
// which market can this machine reach? futures if asked for and reachable, else spot
export async function pickMarket(wanted) {
  if (wanted !== 'futures') return {market: 'spot', note: ''};
  try { await getJSON(FUT[0] + '/fapi/v1/ping'); return {market: 'futures', note: ''}; }
  catch (e) { return {market: 'spot', note: `Binance futures not reachable from this server (${e.message}); using spot data.`}; }
}
