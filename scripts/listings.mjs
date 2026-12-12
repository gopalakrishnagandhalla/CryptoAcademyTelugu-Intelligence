// Which major exchanges list each coin (public market-data endpoints only, no keys).
// Used by the research backtest to test "coins listed on most exchanges" and by the scan to show the count.
// An exchange that does not answer (geo-blocks: Binance futures, Bybit and KuCoin refuse some regions) is reported
// as unavailable and simply not counted; nothing is guessed.
const SOURCES = {
  // Binance futures (fapi) is geo-blocked from many networks; the public spot data mirror is not
  Binance: ['https://data-api.binance.vision/api/v3/ticker/price', j => j.filter(x => /USDT$/.test(x.symbol)).map(x => x.symbol.slice(0, -4))],
  OKX: ['https://www.okx.com/api/v5/public/instruments?instType=SWAP', j => j.data.filter(x => x.settleCcy === 'USDT' && x.state === 'live').map(x => x.ctValCcy || x.instId.split('-')[0])],
  Gate: ['https://api.gateio.ws/api/v4/futures/usdt/contracts', j => j.filter(x => !x.in_delisting).map(x => x.name.split('_')[0])],
  MEXC: ['https://contract.mexc.com/api/v1/contract/detail', j => j.data.filter(x => x.quoteCoin === 'USDT' && x.state === 0).map(x => x.baseCoin)],
  Bybit: ['https://api.bybit.com/v5/market/instruments-info?category=linear&limit=1000', j => j.result.list.filter(x => x.quoteCoin === 'USDT' && x.status === 'Trading').map(x => x.baseCoin)],
  KuCoin: ['https://api-futures.kucoin.com/api/v1/contracts/active', j => j.data.filter(x => x.quoteCurrency === 'USDT').map(x => x.baseCurrency === 'XBT' ? 'BTC' : x.baseCurrency)]
};
// 1000PEPE, 1000000MOG, PEPE1000 … → PEPE, so the same coin matches across exchanges
export const norm = b => String(b).toUpperCase().replace(/^(1000000|100000|10000|1000|100)(?=[A-Z])/, '').replace(/(1000000|10000|1000)$/, '');

export async function listings(timeoutMs = 20000) {
  const sets = {}, status = {};
  await Promise.all(Object.entries(SOURCES).map(async ([name, [url, pick]]) => {
    try {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeoutMs);
      const r = await fetch(url, {signal: ctl.signal}); clearTimeout(tm);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const list = pick(await r.json());
      if (!Array.isArray(list) || list.length < 50) throw new Error('unexpected answer');
      sets[name] = new Set(list.map(norm)); status[name] = list.length;
    } catch (e) { status[name] = 'unavailable: ' + (e.message || e); }
  }));
  // count includes Bitget itself (every scanned coin is on Bitget)
  const count = base => 1 + Object.values(sets).filter(s => s.has(norm(base))).length;
  return {status, answered: Object.keys(sets).length, count};
}
