/* Crypto Academy Telugu · Bitget USDT-M perpetual futures data
   One adapter for the website (window.CATBitget) and the server jobs (require).
   get(path) answers the exchange paths the engine asks for (/fapi/v1/...) with Bitget data in the
   same shape, so the rules, backtest and track record all run on Bitget futures prices.
   Only crypto perpetuals are used: tokenised stocks, ETFs and metals (isRwa) are left out. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CATBitget = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

// Some networks (e.g. Jio in India) block api.bitget.com / ws.bitget.com at DNS level.
// Bitget's own alternate domains serve the same data, so we fall back to them and remember what worked.
const HOSTS = ['https://api.bitget.com', 'https://capi.bitget.com'], PT = 'USDT-FUTURES';
const WS_URLS = ['wss://ws.bitget.com/v2/ws/public', 'wss://ws.bitgetapi.com/v2/ws/public'];
const mem = {
  get(k) { try { return +(typeof localStorage !== 'undefined' && localStorage.getItem(k)) || 0; } catch (e) { return 0; } },
  set(k, v) { try { if (typeof localStorage !== 'undefined') localStorage.setItem(k, String(v)); } catch (e) {} }
};
let hostIx = mem.get('cat-bg-host') % HOSTS.length, wsIx = mem.get('cat-bg-ws') % WS_URLS.length;
const HOST = HOSTS[0], WS_URL = WS_URLS[0];
const GRAN = {'1m': '1m', '3m': '3m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1H', '4h': '4H', '6h': '6H', '12h': '12H', '1d': '1Dutc', '1w': '1Wutc'};
const MS = {'1m': 6e4, '3m': 18e4, '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '4h': 144e5, '6h': 216e5, '12h': 432e5, '1d': 864e5, '1w': 6048e5};
const WINDOW = 90 * 864e5;                       // Bitget returns at most ~90 days per candle request
const histPerCall = tf => Math.max(1, Math.min(200, Math.floor(WINDOW / MS[tf])));

/* fetchJSON(url) -> parsed JSON (the caller adds timeouts / retries) */
function create(fetchJSON) {
  async function call(path, q = {}) {
    const qs = Object.entries(q).filter(([, v]) => v != null && v !== '').map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
    for (let a = 0, hops = 0; ; a++) {
      let j = null, busy = false;
      const ix = hostIx;
      try { j = await fetchJSON(HOSTS[ix] + path + (qs ? '?' + qs : '')); }
      catch (e) {
        busy = e.status === 429;
        // no answer at all (blocked host, DNS, timeout): try Bitget's other domain once per host
        if (!busy && !e.status && hops < HOSTS.length - 1) { hops++; if (hostIx === ix) { hostIx = (ix + 1) % HOSTS.length; mem.set('cat-bg-host', hostIx); } a--; continue; }
        if (!busy || a >= 4) throw e;
      }
      if (j && j.code === '00000') return j.data;
      busy = busy || (j && (j.code === '429' || /too many/i.test(j.msg || '')));
      if (!busy || a >= 4) { const e = new Error('Bitget ' + (j && (j.msg || j.code) || 'error') + ' ' + path); e.status = j && j.code; throw e; }
      await new Promise(r => setTimeout(r, 600 * (a + 1) + Math.random() * 400));   // rate limited: back off and retry
    }
  }

  /* contracts: which symbols are crypto perpetuals, funding interval */
  let con = null, conAt = 0;
  async function contracts() {
    if (con && Date.now() - conAt < 6 * 36e5) return con;
    const rows = await call('/api/v2/mix/market/contracts', {productType: PT});
    con = new Map(rows.map(c => [c.symbol, {crypto: c.isRwa !== 'YES', live: c.symbolStatus === 'normal', fundH: +c.fundInterval || 8, maxLever: +c.maxLever || null,
      // price step, size step, smallest order and the exchange's own fee rates (in %)
      tick: +(+c.priceEndStep * 10 ** -c.pricePlace).toPrecision(6) || null, step: +c.sizeMultiplier || null, minQty: +c.minTradeNum || null, minUsdt: +c.minTradeUSDT || null, takerPct: +(+c.takerFeeRate * 100).toFixed(4), makerPct: +(+c.makerFeeRate * 100).toFixed(4)}]));
    conAt = Date.now(); return con;
  }
  let tk = null, tkAt = 0;
  async function tickers(maxAge = 2000) {
    if (tk && Date.now() - tkAt < maxAge) return tk;
    const [rows, c] = await Promise.all([call('/api/v2/mix/market/tickers', {productType: PT}), contracts().catch(() => null)]);
    tk = rows.filter(t => { const x = c && c.get(t.symbol); return !x || (x.crypto && x.live); });
    tkAt = Date.now(); return tk;
  }

  const row = (k, tf) => [+k[0], +k[1], +k[2], +k[3], +k[4], +k[5], +k[0] + MS[tf] - 1, +k[6]];
  /* candles like Binance klines: oldest first, the last one may still be forming.
     limit: how many; startTime: from this time forward (backtests); endTime: up to this time. */
  async function candles(sym, tf, limit = 500, startTime = null, endTime = null) {
    const g = GRAN[tf], ms = MS[tf]; if (!g) throw new Error('unsupported interval ' + tf);
    const out = new Map(), add = rows => { for (const k of rows || []) out.set(+k[0], row(k, tf)); };
    if (startTime != null) {                          // forward paging (backtest windows)
      let s = +startTime; const stop = Math.min(endTime != null ? +endTime : Date.now(), Date.now());
      for (let n = 0; n < 400 && out.size < limit && s < stop; n++) {
        const e = Math.min(stop, s + histPerCall(tf) * ms);
        const rows = await call('/api/v2/mix/market/history-candles', {symbol: sym, productType: PT, granularity: g, startTime: s, endTime: e, limit: 200});
        add(rows);
        const last = rows && rows.length ? Math.max(...rows.map(k => +k[0])) : null;
        s = last != null && last + ms > s ? last + ms : e + 1;
      }
      return [...out.values()].sort((a, b) => a[0] - b[0]).slice(0, limit);
    }
    add(await call('/api/v2/mix/market/candles', {symbol: sym, productType: PT, granularity: g, limit: Math.min(limit, 1000), endTime}));
    for (let n = 0; n < 60 && out.size < limit; n++) {   // older history, backwards
      const first = Math.min(...out.keys()); if (!isFinite(first)) break;
      const rows = await call('/api/v2/mix/market/history-candles', {symbol: sym, productType: PT, granularity: g, endTime: first, limit: histPerCall(tf)});
      if (!rows || !rows.length) break;
      const before = out.size; add(rows); if (out.size === before) break;
    }
    const arr = [...out.values()].sort((a, b) => a[0] - b[0]);
    return arr.slice(Math.max(0, arr.length - limit));
  }

  async function fundingHistory(sym, startTime) {
    const out = [];
    for (let p = 1; p <= 30; p++) {
      const rows = await call('/api/v2/mix/market/history-fund-rate', {symbol: sym, productType: PT, pageSize: 100, pageNo: p});
      if (!rows || !rows.length) break;
      for (const x of rows) out.push({symbol: sym, fundingTime: +x.fundingTime, fundingRate: +x.fundingRate});
      if (Math.min(...rows.map(x => +x.fundingTime)) <= startTime) break;
    }
    return out.filter(x => x.fundingTime >= startTime).sort((a, b) => a.fundingTime - b.fundingTime);
  }

  /* answer an engine path (Binance USD-M style) with Bitget futures data */
  async function get(path) {
    const [p, q = ''] = path.split('?'), Q = Object.fromEntries(new URLSearchParams(q));
    if (!p.startsWith('/fapi') && !p.startsWith('/futures')) throw new Error('Only futures data is used (Bitget USDT-M): ' + p);
    switch (p) {
      case '/fapi/v1/ping': await call('/api/v2/public/time'); return {};
      case '/fapi/v1/ticker/24hr': return (await tickers()).map(t => ({
        symbol: t.symbol, lastPrice: t.lastPr, priceChangePercent: String(+t.change24h * 100), quoteVolume: t.usdtVolume || t.quoteVolume,
        count: 1, closeTime: +t.ts, bidPrice: t.bidPr, askPrice: t.askPr, markPrice: t.markPrice, fundingRate: t.fundingRate, openInterest: t.holdingAmount}));
      case '/fapi/v1/ticker/bookTicker': return (await tickers()).map(t => ({symbol: t.symbol, bidPrice: t.bidPr, askPrice: t.askPr}));
      case '/fapi/v1/ticker/price': {
        const rows = (await tickers()).map(t => ({symbol: t.symbol, price: t.lastPr, time: +t.ts}));
        return Q.symbol ? rows.find(r => r.symbol === Q.symbol) : rows;
      }
      case '/fapi/v1/klines': return candles(Q.symbol, Q.interval, +(Q.limit || 500), Q.startTime != null ? +Q.startTime : null, Q.endTime != null ? +Q.endTime : null);
      case '/fapi/v1/premiumIndex': return (await tickers()).map(t => ({symbol: t.symbol, lastFundingRate: t.fundingRate, markPrice: t.markPrice}));
      case '/fapi/v1/fundingInfo': { const c = await contracts(); return [...c.entries()].map(([symbol, x]) => ({symbol, fundingIntervalHours: x.fundH})); }
      case '/fapi/v1/exchangeInfo': { const c = await contracts(); return [...c.entries()].map(([symbol, x]) => Object.assign({symbol}, x)); }
      case '/fapi/v1/fundingRate': return fundingHistory(Q.symbol, +(Q.startTime || 0));
      case '/futures/data/openInterestHist': return [];   // Bitget has no public open-interest history
      // positioning history (Bitget market data, as Bitget reports it): accounts long vs short, and taker buy vs sell volume
      case '/futures/data/globalLongShortAccountRatio': return (await call('/api/v2/mix/market/account-long-short', {symbol: Q.symbol, period: (Q.period || '1h').replace('h', 'H').replace('d', 'D').replace(/^1H$/, '1h'), limit: Q.limit})).map(x => ({timestamp: +x.ts, longAccount: +x.longAccountRatio, shortAccount: +x.shortAccountRatio, longShortRatio: +x.longShortAccountRatio}));
      case '/futures/data/takerlongshortRatio': return (await call('/api/v2/mix/market/taker-buy-sell', {symbol: Q.symbol, period: (Q.period || '1h').replace('h', 'H').replace('d', 'D').replace(/^1H$/, '1h'), limit: Q.limit})).map(x => ({timestamp: +x.ts, buyVol: +x.buyVolume, sellVol: +x.sellVolume, buySellRatio: +x.sellVolume > 0 ? +x.buyVolume / +x.sellVolume : null}));
      // position tiers: maintenance margin rate (mmr) and highest leverage by position value in USDT
      case '/fapi/v1/leverageBracket': return (await call('/api/v2/mix/market/query-position-lever', {symbol: Q.symbol, productType: PT})).map(x => ({from: +x.startUnit, to: +x.endUnit, mmr: +x.keepMarginRate, maxLever: +x.leverage}));
      // order book snapshot (merged levels): [[price, size], ...] best first
      case '/fapi/v1/depth': { const b = await call('/api/v2/mix/market/merge-depth', {symbol: Q.symbol, productType: PT, limit: Q.limit || 'max'}); return {bids: (b.bids || []).map(x => [+x[0], +x[1]]), asks: (b.asks || []).map(x => [+x[0], +x[1]]), T: +b.ts || Date.now()}; }
      default: throw new Error('Unsupported futures path ' + p);
    }
  }
  return {get, tickers, contracts, candles, call};
}

/* live prices over Bitget's public WebSocket. onTick({symbol, price, chg}) */
function stream(WS, symbols, onTick, onState) {
  let ws = null, ping = null, closed = false, tries = 0;
  const open = () => {
    if (closed) return;
    let opened = false;
    const url = WS_URLS[wsIx], sock = (() => { try { return new WS(url); } catch (e) { return null; } })();
    if (!sock) { wsIx = (wsIx + 1) % WS_URLS.length; onState && onState(false); return setTimeout(open, 3000); }
    ws = sock;
    // a blocked host often just hangs: give up after 7 s and try the other domain
    const guard = setTimeout(() => { if (!opened) { try { sock.close(); } catch (e) {} } }, 7000);
    ws.onopen = () => {
      opened = true; clearTimeout(guard); mem.set('cat-bg-ws', wsIx);
      tries = 0; onState && onState(true);
      const args = symbols.map(s => ({instType: PT, channel: 'ticker', instId: s}));
      for (let i = 0; i < args.length; i += 40) ws.send(JSON.stringify({op: 'subscribe', args: args.slice(i, i + 40)}));
      ping = setInterval(() => { try { ws.send('ping'); } catch (e) {} }, 25000);
    };
    ws.onmessage = ev => {
      if (ev.data === 'pong') return;
      try { const m = JSON.parse(ev.data); if (!m.data) return; for (const x of m.data) { const p = +x.lastPr; if (p > 0) onTick({symbol: x.instId, price: p, chg: x.change24h != null ? +x.change24h * 100 : null}); } } catch (e) {}
    };
    ws.onclose = () => {
      clearTimeout(guard); clearInterval(ping); onState && onState(false);
      if (!opened) wsIx = (wsIx + 1) % WS_URLS.length;      // never connected: switch domain
      if (!closed) setTimeout(open, opened ? Math.min(30000, 2000 * ++tries) : Math.min(15000, 1000 * ++tries));
    };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
  };
  open();
  return {close() { closed = true; clearInterval(ping); try { ws && ws.close(); } catch (e) {} }};
}

return {create, stream, HOST, HOSTS, WS_URL, WS_URLS, PT, GRAN, MS, host: () => HOSTS[hostIx]};
});
