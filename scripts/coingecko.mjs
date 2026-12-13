// CoinGecko market data for the futures universe (public API, no key).
// The top coins by market cap are matched to Bitget futures symbols, so every scanned coin carries its
// CoinGecko name, rank and market cap. When two CoinGecko coins share a ticker the larger one is used.
// If CoinGecko does not answer, the scan goes on without it and says so: nothing is guessed.
import {norm} from './listings.mjs';

export async function coingecko(pages = 6, wait = 2500) {
  const out = new Map(); let got = 0, error = null;
  for (let p = 1; p <= pages; p++) {
    try {
      const r = await fetch(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${p}`, {headers: {accept: 'application/json'}});
      if (!r.ok) { error = 'HTTP ' + r.status; break; }
      const rows = await r.json(); if (!Array.isArray(rows) || !rows.length) break;
      for (const c of rows) { const k = norm(c.symbol); if (!out.has(k) && c.market_cap > 0) out.set(k, {id: c.id, name: c.name, rank: c.market_cap_rank, mcap: Math.round(c.market_cap)}); }
      got += rows.length;
    } catch (e) { error = e.message; break; }
    if (p < pages) await new Promise(r => setTimeout(r, wait));   // the free API allows only a few calls a minute
  }
  return {at: Date.now(), coins: got, error, lookup: base => out.get(norm(base)) || null};
}
