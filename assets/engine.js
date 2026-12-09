/* Crypto Academy Telugu · scanner engine
   The same file runs in the browser (window.CATEngine) and in the GitHub Actions backend (require).
   All setup rules, filters and the backtest live here, so the website and the Telegram alerts always agree. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CATEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ================= RULE SETTINGS ================= */
const CONF = {
  coins: 40,          // top-volume USDT pairs to scan
  rr: 3,              // final target in R (risk : reward = 1 : 3)
  partial: 1.5,       // partial profit level in R
  costPct: 0.15,      // fee + slippage per side, % of position (0.10 taker fee + 0.05 slippage)
  adxMin: 20,         // trend pullback / rejection need ADX at least this (no choppy markets)
  fundHigh: 0.0005,   // funding per 8h above this = crowded (0.05%)
  oiJump: 15,         // open interest up more than this % in 24h with crowded funding = extra risk
  newsBeforeMin: 120, // pause 15M / 1H setups this many minutes before high-impact news
  newsAfterMin: 60    // ... and this many minutes after
};
/* ================================================= */

const STABLE = /^(USDC|FDUSD|TUSD|USDP|DAI|BUSD|EUR|AEUR|USDE|PYUSD|XUSD|USD1|EURI|BFUSD|USDS|GBP|TRY|BRL|PAXG|WBTC|WBETH|BNSOL)$/;
const TF = {
  '15m': {label: '15M', f: 20, m: 50, s: 200, hold: 96, htf: '1h', limit: 1000, ms: 9e5},
  '1h': {label: '1H', f: 20, m: 50, s: 200, hold: 72, htf: '4h', limit: 1000, ms: 36e5},
  '4h': {label: '4H', f: 20, m: 50, s: 200, hold: 42, htf: '1d', limit: 500, ms: 144e5},
  '1d': {label: '1D', f: 20, m: 50, s: 200, hold: 30, htf: '1w', limit: 500, ms: 864e5},
  '1w': {label: '1W', f: 10, m: 20, s: 50, hold: 16, htf: null, limit: 500, ms: 6048e5}
};
const TFS = ['15m', '1h', '4h', '1d', '1w'];
const BASE = {'Trend pullback': 50, 'Breakout': 45, 'Trend rejection': 50, 'Breakdown': 45, 'Oversold bounce': 30, 'Overbought fade': 30};

/* ---------- indicators ---------- */
function ema(a, p) { const r = new Array(a.length).fill(NaN), k = 2 / (p + 1); let s = 0; for (let i = 0; i < a.length; i++) { if (i < p) { s += a[i]; if (i === p - 1) r[i] = s / p; } else r[i] = a[i] * k + r[i - 1] * (1 - k); } return r; }
function sma(a, p) { const r = new Array(a.length).fill(NaN); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= p) s -= a[i - p]; if (i >= p - 1) r[i] = s / p; } return r; }
function rsi(c, p = 14) { const r = new Array(c.length).fill(NaN); let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0); if (i <= p) { g += u; l += w; if (i === p) { g /= p; l /= p; r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } else { g = (g * (p - 1) + u) / p; l = (l * (p - 1) + w) / p; r[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); } } return r; }
function atr(h, l, c, p = 14) { const r = new Array(c.length).fill(NaN); let s = 0; for (let i = 1; i < c.length; i++) { const tr = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])); if (i <= p) { s += tr; if (i === p) r[i] = s / p; } else r[i] = (r[i - 1] * (p - 1) + tr) / p; } return r; }
function macdH(c) { const a = ema(c, 12), b = ema(c, 26), m = c.map((_, i) => a[i] - b[i]), st = 25; if (c.length <= st + 9) return c.map(() => NaN); const sg = ema(m.slice(st), 9); return m.map((v, i) => i < st ? NaN : v - sg[i - st]); }
function adx(h, l, c, p = 14) {
  const n = c.length, r = new Array(n).fill(NaN); let tr = 0, pd = 0, md = 0, ax = NaN, cnt = 0, sum = 0;
  for (let i = 1; i < n; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i], pm = up > dn && up > 0 ? up : 0, mm = dn > up && dn > 0 ? dn : 0;
    const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i <= p) { tr += t; pd += pm; md += mm; if (i < p) continue; } else { tr = tr - tr / p + t; pd = pd - pd / p + pm; md = md - md / p + mm; }
    const pdi = tr ? 100 * pd / tr : 0, mdi = tr ? 100 * md / tr : 0, dx = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (isNaN(ax)) { sum += dx; cnt++; if (cnt === p) { ax = sum / p; r[i] = ax; } } else { ax = (ax * (p - 1) + dx) / p; r[i] = ax; }
  }
  return r;
}
const mn = (a, i, j) => { let m = Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.min(m, a[k]); return m; };
const mx = (a, i, j) => { let m = -Infinity; for (let k = Math.max(0, i); k <= j; k++) m = Math.max(m, a[k]); return m; };

function prep(raw, cfg) {
  const d = {t: [], ct: [], o: [], h: [], l: [], c: [], v: []};
  for (const k of raw) { d.t.push(+k[0]); d.o.push(+k[1]); d.h.push(+k[2]); d.l.push(+k[3]); d.c.push(+k[4]); d.v.push(+k[5]); d.ct.push(+k[6]); }
  d.ef = ema(d.c, cfg.f); d.em = ema(d.c, cfg.m); d.es = ema(d.c, cfg.s); d.r = rsi(d.c); d.a = atr(d.h, d.l, d.c); d.mh = macdH(d.c); d.vs = sma(d.v, 20); d.adx = adx(d.h, d.l, d.c);
  d.n = d.c.length; d.start = cfg.s + 5;
  d.ph = []; d.pl = [];                       // swing highs / lows (3 candles each side)
  for (let i = 3; i < d.n - 3; i++) { if (d.h[i] === mx(d.h, i - 3, i + 3)) d.ph.push(i); if (d.l[i] === mn(d.l, i - 3, i + 3)) d.pl.push(i); }
  return d;
}
/* direction of another series (higher timeframe, or BTC) at each candle of d, using only closed candles */
function mapDir(d, H, strict) {
  const out = new Array(d.n).fill(0); if (!H) return out; let j = -1;
  for (let i = 0; i < d.n; i++) {
    while (j + 1 < H.n && H.ct[j + 1] <= d.ct[i]) j++;
    if (j < 0 || isNaN(H.em[j])) continue;
    if (strict) { if (isNaN(H.es[j])) continue; out[i] = H.c[j] > H.em[j] && H.em[j] > H.es[j] ? 1 : H.c[j] < H.em[j] && H.em[j] < H.es[j] ? -1 : 0; }
    else out[i] = H.c[j] > H.em[j] ? 1 : H.c[j] < H.em[j] ? -1 : 0;
  }
  return out;
}

/* ---------- setup rules (1 : 3) with all filters ---------- */
function sig(d, i, ctx) {
  if (i < d.start || i < 21) return null;
  const c = d.c[i], o = d.o[i], a = d.a[i], r = d.r[i], r1 = d.r[i - 1], ef = d.ef[i], em = d.em[i], es = d.es[i], ax = d.adx[i];
  if (!(a > 0) || isNaN(es) || isNaN(r) || isNaN(r1)) return null;
  const vr = d.vs[i - 1] > 0 ? d.v[i] / d.vs[i - 1] : 1;
  const up = em > es && c > es, dn = em < es && c < es;
  const lo3 = mn(d.l, i - 2, i), hi3 = mx(d.h, i - 2, i), lo5 = mn(d.l, i - 5, i), hi5 = mx(d.h, i - 5, i), hh = mx(d.h, i - 20, i - 1), ll = mn(d.l, i - 20, i - 1);
  let s = null;
  if (up && lo3 <= ef * 1.003 && c > ef && r >= 40 && r <= 62 && c > o) s = {dir: 1, type: 'Trend pullback', sl: Math.min(lo5 - 0.2 * a, c - a)};
  else if (c > hh && vr >= 1.5 && r < 75 && c > es) s = {dir: 1, type: 'Breakout', sl: Math.min(hh - a, c - 0.8 * a)};
  else if (dn && hi3 >= ef * 0.997 && c < ef && r >= 38 && r <= 60 && c < o) s = {dir: -1, type: 'Trend rejection', sl: Math.max(hi5 + 0.2 * a, c + a)};
  else if (c < ll && vr >= 1.5 && r > 25 && c < es) s = {dir: -1, type: 'Breakdown', sl: Math.max(ll + a, c + 0.8 * a)};
  else if (r1 < 30 && r > r1 + 2 && c > o) s = {dir: 1, type: 'Oversold bounce', sl: Math.min(lo5 - 0.3 * a, c - a)};
  else if (r1 > 70 && r < r1 - 2 && c < o) s = {dir: -1, type: 'Overbought fade', sl: Math.max(hi5 + 0.3 * a, c + a)};
  if (!s) return null;
  const R = Math.abs(c - s.sl); if (!(R > 0) || R > 3.5 * a) return null;
  if (s.dir < 0 && c - CONF.rr * R <= 0) return null;
  const trendType = s.type.startsWith('Trend');
  /* filter: choppy market */
  if (trendType && !(ax >= CONF.adxMin)) return null;
  /* filter: BTC market regime (altcoins only) */
  if (!ctx.isBTC && ctx.bd === -s.dir) return null;

  let score = BASE[s.type]; const why = [], warn = [];
  if (trendType || s.type === 'Breakout' || s.type === 'Breakdown') why.push(s.dir > 0 ? 'Uptrend: price above the slow EMA' : 'Downtrend: price below the slow EMA');
  if (ctx.hd === s.dir) { score += 15; why.push('Higher timeframe trend agrees'); } else if (ctx.hd === -s.dir) { score -= 10; why.push('Against the higher timeframe trend'); }
  if (!ctx.isBTC && ctx.bd === s.dir) { score += 5; why.push('BTC trend supports this direction'); }
  if (!isNaN(d.mh[i - 1]) && (d.mh[i] - d.mh[i - 1]) * s.dir > 0) { score += 10; why.push('MACD momentum turning ' + (s.dir > 0 ? 'up' : 'down')); }
  if (vr >= 1.3) { score += 10; why.push('Volume ' + vr.toFixed(1) + '× the 20-candle average'); }
  if (trendType && ax >= 25) { score += 5; why.push('Strong trend: ADX ' + ax.toFixed(0)); }
  why.push('RSI ' + r.toFixed(0));
  const tp1 = c + s.dir * CONF.partial * R, tp2 = c + s.dir * CONF.rr * R;
  /* filter: support / resistance in the way */
  let wall = null;
  const piv = s.dir > 0 ? d.ph : d.pl, arr = s.dir > 0 ? d.h : d.l;
  for (let k = piv.length - 1; k >= 0; k--) {
    const j = piv[k]; if (j + 3 > i) continue; if (j < i - 150) break;
    const p = arr[j];
    if ((p - c) * s.dir > 0.5 * R && (tp2 - p) * s.dir > 0 && (wall == null || (p - wall) * s.dir < 0)) wall = p;
  }
  if (wall != null) {
    const wr = (wall - c) * s.dir / R;
    score -= wr < CONF.partial ? 15 : 10;
    warn.push({k: 'wall', v: wall, r: wr});
  }
  return {i, dir: s.dir, type: s.type, entry: c, sl: s.sl, R, tp1, tp2, score, why, warn, wall, adx: ax, t: d.ct[i]};
}
function resolve(d, s, from, to) {
  for (let j = from; j <= to && j < d.n; j++) {
    if (s.dir > 0) { if (d.l[j] <= s.sl) return {res: 'L', j}; if (d.h[j] >= s.tp2) return {res: 'W', j}; }
    else { if (d.h[j] >= s.sl) return {res: 'L', j}; if (d.l[j] <= s.tp2) return {res: 'W', j}; }
  }
  return {res: 'O', j: Math.min(to, d.n - 1)};
}
/* trading cost of a round trip, in R */
const costR = (entry, R) => 2 * CONF.costPct / 100 * entry / R;
function netR(s, res, exitPrice) {
  const c = costR(s.entry, s.R);
  if (res === 'W') return CONF.rr - c;
  if (res === 'L') return -1 - c;
  return (exitPrice - s.entry) * s.dir / s.R - c;
}
function backtest(d, ctxArr, cfg) {
  const last = d.n - 2, trades = []; let busy = -1;
  for (let i = d.start; i < last; i++) {
    if (i <= busy) continue; const s = sig(d, i, ctxArr(i)); if (!s) continue;
    const end = i + cfg.hold, r = resolve(d, s, i + 1, Math.min(end, last));
    if (r.res === 'O' && end > last) break;
    const res = r.res === 'O' ? 'E' : r.res;
    trades.push({type: s.type, res, net: netR(s, res, d.c[r.j])}); busy = r.j;
  }
  return trades;
}
function addStat(b, key, tr) { const x = b[key] || (b[key] = {w: 0, l: 0, e: 0, net: 0, n: 0}); x[tr.res === 'W' ? 'w' : tr.res === 'L' ? 'l' : 'e']++; x.net += tr.net; x.n++; }

async function pool(items, n, fn) {
  let i = 0; const out = [];
  await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = null; } } }));
  return out;
}
const round = x => +(+x).toPrecision(8);

/* ---------- full market scan ----------
   get(path) must return parsed JSON from a Binance spot host (e.g. https://data-api.binance.vision + path) */
async function scanMarket(get, opts = {}) {
  const onProg = opts.onProg || (() => {});
  const tick = await get('/api/v3/ticker/24hr');
  const prices = {}, chg = {};
  for (const t of tick) { prices[t.symbol] = +t.lastPrice; chg[t.symbol] = +t.priceChangePercent; }
  let syms = tick.filter(t => t.symbol.endsWith('USDT') && !/(UP|DOWN|BULL|BEAR)USDT$/.test(t.symbol) && !STABLE.test(t.symbol.slice(0, -4)) && +t.count > 0)
    .sort((a, b) => b.quoteVolume - a.quoteVolume).slice(0, opts.coins || CONF.coins).map(t => t.symbol);
  if (!syms.includes('BTCUSDT')) syms.unshift('BTCUSDT');
  syms = ['BTCUSDT', ...syms.filter(s => s !== 'BTCUSDT')];
  const loadCoin = async sym => { const D = {}; for (const tf of ['1w', '1d', '4h', '1h', '15m']) D[tf] = prep(await get(`/api/v3/klines?symbol=${sym}&interval=${tf}&limit=${TF[tf].limit}`), TF[tf]); return D; };
  const BTC = await loadCoin('BTCUSDT');
  const btc = {}; for (const tf of TFS) { const d = BTC[tf], k = d.n - 2; btc[tf] = isNaN(d.es[k]) ? 0 : d.c[k] > d.em[k] && d.em[k] > d.es[k] ? 1 : d.c[k] < d.em[k] && d.em[k] < d.es[k] ? -1 : 0; }
  let done = 1, ok = 0; const stats = {}, coinStats = {}, setups = [], data = {};
  onProg(done, syms.length);
  await pool(syms, opts.concurrency || 6, async sym => {
    try {
      const D = sym === 'BTCUSDT' ? BTC : await loadCoin(sym);
      if (opts.keepData) data[sym] = D;
      for (const tf of TFS) {
        const d = D[tf], cfg = TF[tf], hd = mapDir(d, cfg.htf ? D[cfg.htf] : null, false), bd = sym === 'BTCUSDT' ? null : mapDir(d, BTC[tf], true);
        const ctxAt = i => ({hd: hd[i], bd: bd ? bd[i] : 0, isBTC: sym === 'BTCUSDT'});
        for (const tr of backtest(d, ctxAt, cfg)) { addStat(stats, tf + '|' + tr.type, tr); addStat(coinStats, sym + '|' + tf + '|' + tr.type, tr); }
        for (let i = d.n - 2; i >= Math.max(d.start, d.n - 4); i--) {
          const s = sig(d, i, ctxAt(i)); if (!s) continue;
          const r = resolve(d, s, i + 1, d.n - 1), k0 = Math.max(0, d.n - 80);
          const candles = []; for (let k = k0; k < d.n; k++) candles.push([d.t[k], round(d.o[k]), round(d.h[k]), round(d.l[k]), round(d.c[k])]);
          setups.push({...s, sym, tf, age: d.n - 2 - i, status: r.res === 'W' ? 'tp' : r.res === 'L' ? 'sl' : 'active', candles, i: undefined});
          break;
        }
      }
      ok++;
    } finally { if (sym !== 'BTCUSDT') { done++; onProg(done, syms.length); } }
  });
  if (!ok) throw new Error('no candle data');
  for (const s of setups) {
    const cs = coinStats[s.sym + '|' + s.tf + '|' + s.type];
    if (cs && cs.w + cs.l >= 4) { const wr = cs.w / (cs.w + cs.l); if (wr >= 0.4) { s.score += 10; s.why.push(`Hit 1:3 target ${cs.w} of ${cs.w + cs.l} times on this coin`); } else if (wr < 0.2) { s.score -= 10; s.why.push(`Weak on this coin: ${cs.w} of ${cs.w + cs.l} hit target`); } }
    s.score = Math.max(0, Math.min(100, s.score));
    s.id = s.sym + '|' + s.tf + '|' + s.t;
    for (const k of ['entry', 'sl', 'R', 'tp1', 'tp2', 'wall']) if (s[k] != null) s[k] = round(s[k]);
    if (s.adx != null) s.adx = Math.round(s.adx);
  }
  return {t: Date.now(), syms, setups, stats, coins: ok, btc, prices, chg, data: opts.keepData ? data : undefined};
}

/* ---------- funding rate + open interest (Binance futures) ----------
   fget(path) returns JSON from https://fapi.binance.com + path. Not in the backtest: there is no free history. */
async function applyDerivs(scan, fget) {
  const pi = await fget('/fapi/v1/premiumIndex'), fund = {};
  for (const x of pi) fund[x.symbol] = +x.lastFundingRate;
  let info = []; try { info = await fget('/fapi/v1/fundingInfo'); } catch (e) {}
  const iv = {}; for (const x of info) iv[x.symbol] = +x.fundingIntervalHours;
  const syms = [...new Set(scan.setups.filter(s => s.status === 'active').map(s => s.sym))], oi = {};
  await pool(syms, 4, async sym => { const h = await fget(`/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=25`); if (h.length > 1) oi[sym] = (+h[h.length - 1].sumOpenInterest / +h[0].sumOpenInterest - 1) * 100; });
  for (const s of scan.setups) {
    const f = fund[s.sym]; if (f == null) continue;
    const f8 = f * 8 / (iv[s.sym] || 8); s.funding = f; s.oiChg = oi[s.sym] != null ? +oi[s.sym].toFixed(1) : null;
    const crowded = f8 * s.dir > CONF.fundHigh;      // our side is the crowded side
    if (crowded) { s.score -= 10; s.warn.push({k: 'crowd', v: f}); if (s.oiChg != null && s.oiChg > CONF.oiJump) { s.score -= 5; s.warn.push({k: 'oi', v: s.oiChg}); } }
    else if (f8 * s.dir < -CONF.fundHigh) { s.score += 5; s.why.push('Funding favours this side: the crowd is on the other side'); }
    s.score = Math.max(0, Math.min(100, s.score));
  }
  scan.derivs = true; return scan;
}

/* ---------- high-impact news ----------
   events: [{title, time (ms), impact}] */
function applyNews(scan, events, now = Date.now()) {
  scan.events = events;
  for (const s of scan.setups) {
    for (const e of events) {
      const dt = (e.time - now) / 6e4;
      if (dt > -CONF.newsAfterMin && dt < CONF.newsBeforeMin) {
        if (s.tf === '15m' || s.tf === '1h') { s.paused = {title: e.title, time: e.time}; }
        else if (s.tf === '4h') s.warn.push({k: 'news', v: e.title, t: e.time});
        break;
      }
    }
  }
  return scan;
}
function parseFF(list) {     // ForexFactory weekly calendar JSON -> events
  return (list || []).filter(e => e.country === 'USD' && e.impact === 'High').map(e => ({title: 'US ' + e.title, time: Date.parse(e.date), impact: 'High'})).filter(e => isFinite(e.time));
}

/* ---------- live record: resolve a published setup with candles after its signal ---------- */
function resolveRecord(rec, d, now = Date.now()) {
  let j = 0; while (j < d.n && d.ct[j] <= rec.t) j++;
  if (j >= d.n) return null;
  const hold = TF[rec.tf].hold, end = Math.min(j + hold - 1, d.n - 1);
  for (let k = j; k <= end; k++) {
    const closed = d.ct[k] <= now;
    if (rec.dir > 0) { if (d.l[k] <= rec.sl) return {status: 'loss', at: d.t[k], r: +netR(rec, 'L').toFixed(2)}; if (d.h[k] >= rec.tp2) return {status: 'win', at: d.t[k], r: +netR(rec, 'W').toFixed(2)}; }
    else { if (d.h[k] >= rec.sl) return {status: 'loss', at: d.t[k], r: +netR(rec, 'L').toFixed(2)}; if (d.l[k] <= rec.tp2) return {status: 'win', at: d.t[k], r: +netR(rec, 'W').toFixed(2)}; }
    if (!closed) break;
  }
  if (j + hold - 1 <= d.n - 1 && d.ct[j + hold - 1] <= now) return {status: 'expired', at: d.ct[j + hold - 1], r: +netR(rec, 'E', d.c[j + hold - 1]).toFixed(2)};
  return null;
}

return {CONF, TF, TFS, BASE, STABLE, ema, sma, rsi, atr, macdH, adx, prep, mapDir, sig, resolve, backtest, costR, netR, scanMarket, applyDerivs, applyNews, parseFF, resolveRecord, pool};
});
