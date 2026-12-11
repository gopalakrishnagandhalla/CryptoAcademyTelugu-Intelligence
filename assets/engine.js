/* Crypto Academy Telugu · scanner engine V2
   Runs in the browser (window.CATEngine) and in the server jobs (require).
   Rules, filters, execution model and backtest all live here, so the website, Telegram and the track record agree.
   Execution model: a setup is decided on a closed candle and entered at the NEXT candle's open.
   Trade plan: half closed at 1.5R with the stop moved to entry, the rest at 3R. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CATEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ================= RULE SETTINGS ================= */
const CONF = {
  market: 'futures',  // 'futures' (Binance USD-M perpetuals) or 'spot'
  coins: 40,          // top-volume USDT pairs to scan
  rr: 3,              // final target in R (risk : reward = 1 : 3)
  partial: 1.5,       // partial profit level in R
  partialPct: 0.5,    // share of the position closed at the partial level
  costPct: 0.12,      // assumed fee + slippage per side, % of notional
  minQuoteVolumeUsd: 5000000,
  maxSpreadBps: 25,
  excludedSymbols: ['NVDABUSDT', 'SOXLBUSDT', 'SOXSBUSDT', 'MSTRUSDT', 'GOOGLBUSDT', 'CRCLBUSDT'],
  entryTolR: 0.3,     // a setup is "missed" once price has run this many R past the entry
  wallMinR: 2,        // NO TRADE if a swing level sits closer than this many R before the target
  adxMin: 20,         // trend pullback / rejection need ADX at least this
  fundHigh: 0.0005,   // funding per 8h above this = crowded (0.05%)
  oiJump: 15,         // open interest up more than this % in 24h with crowded funding = extra risk
  newsBeforeMin: 120, // pause 15M / 1H setups this many minutes before high-impact news
  newsAfterMin: 60,
  filters: {structure: false, sweep: false, mtf: false}  // switched on by the deep backtest when they prove useful
};
/* ================================================= */

const STABLE = /^(USDC|FDUSD|TUSD|USDP|DAI|BUSD|EUR|AEUR|USDE|PYUSD|XUSD|USD1|EURI|BFUSD|USDS|GBP|TRY|BRL|PAXG|WBTC|WBETH|BNSOL|XAU|XAG)$/;
const TF = {
  '15m': {label: '15M', f: 20, m: 50, s: 200, hold: 96, htf: '1h', limit: 1000, ms: 9e5},
  '1h': {label: '1H', f: 20, m: 50, s: 200, hold: 72, htf: '4h', limit: 1000, ms: 36e5},
  '4h': {label: '4H', f: 20, m: 50, s: 200, hold: 42, htf: '1d', limit: 500, ms: 144e5},
  '1d': {label: '1D', f: 20, m: 50, s: 200, hold: 30, htf: '1w', limit: 500, ms: 864e5},
  '1w': {label: '1W', f: 10, m: 20, s: 50, hold: 16, htf: null, limit: 500, ms: 6048e5}
};
const TFS = ['15m', '1h', '4h', '1d', '1w'];
const BASE = {'Trend pullback': 50, 'Breakout retest': 50, 'Breakout': 40, 'Trend rejection': 50, 'Breakdown retest': 50, 'Breakdown': 40, 'Oversold bounce': 30, 'Overbought fade': 30};
const TREND = new Set(['Trend pullback', 'Trend rejection', 'Breakout', 'Breakdown', 'Breakout retest', 'Breakdown retest']);
const SWEEPABLE = new Set(['Trend pullback', 'Trend rejection', 'Oversold bounce', 'Overbought fade']);
const PATHS = {
  futures: {tick: '/fapi/v1/ticker/24hr', kl: '/fapi/v1/klines', book: '/fapi/v1/ticker/bookTicker'},
  spot: {tick: '/api/v3/ticker/24hr', kl: '/api/v3/klines', book: '/api/v3/ticker/bookTicker'}
};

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
  const n = raw.length, d = {t: new Array(n), ct: new Array(n), o: new Array(n), h: new Array(n), l: new Array(n), c: new Array(n), v: new Array(n)};
  for (let i = 0; i < n; i++) { const k = raw[i]; d.t[i] = +k[0]; d.o[i] = +k[1]; d.h[i] = +k[2]; d.l[i] = +k[3]; d.c[i] = +k[4]; d.v[i] = +k[5]; d.ct[i] = +k[6]; }
  d.ef = ema(d.c, cfg.f); d.em = ema(d.c, cfg.m); d.es = ema(d.c, cfg.s); d.r = rsi(d.c); d.a = atr(d.h, d.l, d.c); d.mh = macdH(d.c); d.vs = sma(d.v, 20); d.adx = adx(d.h, d.l, d.c);
  d.n = n; d.start = cfg.s + 5;
  /* swing highs / lows: 3 candles each side, so a pivot at j is known at candle j + 3 */
  d.ph = []; d.pl = []; d.phc = new Int32Array(n); d.plc = new Int32Array(n);
  for (let i = 3; i < n - 3; i++) { if (d.h[i] === mx(d.h, i - 3, i + 3)) d.ph.push(i); if (d.l[i] === mn(d.l, i - 3, i + 3)) d.pl.push(i); }
  for (let i = 0, a = 0, b = 0; i < n; i++) { while (a < d.ph.length && d.ph[a] + 3 <= i) a++; while (b < d.pl.length && d.pl[b] + 3 <= i) b++; d.phc[i] = a; d.plc[i] = b; }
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
/* market structure from the last two confirmed swing highs and lows: HH+HL = 1, LH+LL = -1; a CHoCH flips it */
function structure(d, i) {
  const a = d.phc[i], b = d.plc[i];
  if (a < 2 || b < 2) return {st: 0};
  const h1 = d.h[d.ph[a - 1]], h0 = d.h[d.ph[a - 2]], l1 = d.l[d.pl[b - 1]], l0 = d.l[d.pl[b - 2]], c = d.c[i], pc = d.c[i - 1];
  let st = h1 > h0 && l1 > l0 ? 1 : h1 < h0 && l1 < l0 ? -1 : 0;
  const bosUp = c > h1 && pc <= h1, bosDn = c < l1 && pc >= l1, chochUp = st === -1 && c > h1, chochDn = st === 1 && c < l1;
  if (chochUp) st = 1; if (chochDn) st = -1;
  return {st, bosUp, bosDn, chochUp, chochDn, h1, l1};
}
/* liquidity sweep: in the last 5 candles price ran past an older swing low (high) and closed back inside */
function sweep(d, i, dir) {
  if (i < 10) return false;
  if (dir > 0) { const k = d.plc[i - 5]; if (!k) return false; const p = d.l[d.pl[k - 1]]; return mn(d.l, i - 4, i) < p && d.c[i] > p; }
  const k = d.phc[i - 5]; if (!k) return false; const p = d.h[d.ph[k - 1]]; return mx(d.h, i - 4, i) > p && d.c[i] < p;
}
/* breakout (breakdown) 2–10 candles ago that held, now retested */
function retest(d, i, dir) {
  const a = d.a[i];
  for (let b = i - 2; b >= Math.max(21, i - 10); b--) {
    const L = dir > 0 ? mx(d.h, b - 20, b - 1) : mn(d.l, b - 20, b - 1), vr = d.vs[b - 1] > 0 ? d.v[b] / d.vs[b - 1] : 1;
    if ((d.c[b] - L) * dir > 0 && vr >= 1.5) {
      const held = dir > 0 ? mn(d.c, b + 1, i - 1) > L - 0.5 * a : mx(d.c, b + 1, i - 1) < L + 0.5 * a;
      if (!held) return null;
      const touch = dir > 0 ? d.l[i] <= L + 0.3 * a : d.h[i] >= L - 0.3 * a;
      return touch && (d.c[i] - L) * dir > 0 ? L : null;
    }
  }
  return null;
}

/* ---------- setup rules (1 : 3) with all filters ----------
   ctx: {hd: next timeframe up, hd2: two up, bd: BTC, isBTC, f: filters, explain} */
function sig(d, i, ctx) {
  if (i < d.start || i < 21) return null;
  const c = d.c[i], o = d.o[i], a = d.a[i], r = d.r[i], r1 = d.r[i - 1], ef = d.ef[i], em = d.em[i], es = d.es[i], ax = d.adx[i];
  if (!(a > 0) || isNaN(es) || isNaN(r) || isNaN(r1)) return null;
  const vr = d.vs[i - 1] > 0 ? d.v[i] / d.vs[i - 1] : 1;
  const up = em > es && c > es, dn = em < es && c < es;
  const lo3 = mn(d.l, i - 2, i), hi3 = mx(d.h, i - 2, i), lo5 = mn(d.l, i - 5, i), hi5 = mx(d.h, i - 5, i), hh = mx(d.h, i - 20, i - 1), ll = mn(d.l, i - 20, i - 1);
  let s = null, L;
  if (up && lo3 <= ef * 1.003 && c > ef && r >= 40 && r <= 62 && c > o) s = {dir: 1, type: 'Trend pullback', sl: Math.min(lo5 - 0.2 * a, c - a)};
  else if (c > es && c > o && (L = retest(d, i, 1)) != null) s = {dir: 1, type: 'Breakout retest', sl: Math.min(lo3 - 0.2 * a, c - a), lvl: L};
  else if (c > hh && vr >= 1.5 && r < 75 && c > es) s = {dir: 1, type: 'Breakout', sl: Math.min(hh - a, c - 0.8 * a)};
  else if (dn && hi3 >= ef * 0.997 && c < ef && r >= 38 && r <= 60 && c < o) s = {dir: -1, type: 'Trend rejection', sl: Math.max(hi5 + 0.2 * a, c + a)};
  else if (c < es && c < o && (L = retest(d, i, -1)) != null) s = {dir: -1, type: 'Breakdown retest', sl: Math.max(hi3 + 0.2 * a, c + a), lvl: L};
  else if (c < ll && vr >= 1.5 && r > 25 && c < es) s = {dir: -1, type: 'Breakdown', sl: Math.max(ll + a, c + 0.8 * a)};
  else if (r1 < 30 && r >= 30 && c > o) s = {dir: 1, type: 'Oversold bounce', sl: Math.min(lo5 - 0.3 * a, c - a)};
  else if (r1 > 70 && r <= 70 && c < o) s = {dir: -1, type: 'Overbought fade', sl: Math.max(hi5 + 0.3 * a, c + a)};
  if (!s) return null;
  const block = why => ctx.explain ? {blocked: why, dir: s.dir, type: s.type, t: d.ct[i]} : null;
  const R = Math.abs(c - s.sl); if (!(R > 0) || R > 3.5 * a) return block('Stop would be too wide');
  if (s.dir < 0 && c - CONF.rr * R <= 0) return null;
  const trend = TREND.has(s.type), f = ctx.f || CONF.filters, S = structure(d, i), sw = sweep(d, i, s.dir);
  /* filters that block */
  if (s.type.startsWith('Trend') && !(ax >= CONF.adxMin)) return block('Choppy market: ADX ' + (ax || 0).toFixed(0));
  if (!ctx.isBTC && ctx.bd === -s.dir) return block('Against the BTC trend');
  if (f.mtf && trend && !(ctx.hd === s.dir && (ctx.hd2 == null || ctx.hd2 === s.dir))) return block('Higher timeframes not aligned');
  if (f.structure && trend && S.st !== s.dir) return block('Market structure not ' + (s.dir > 0 ? 'bullish' : 'bearish'));
  if (f.sweep && SWEEPABLE.has(s.type) && !sw) return block('No liquidity sweep');
  const tp1 = c + s.dir * CONF.partial * R, tp2 = c + s.dir * CONF.rr * R;
  /* level in the way of the target */
  let wall = null;
  const piv = s.dir > 0 ? d.ph : d.pl, cnt = s.dir > 0 ? d.phc[i] : d.plc[i], arr = s.dir > 0 ? d.h : d.l;
  for (let k = cnt - 1; k >= 0; k--) {
    const j = piv[k]; if (j < i - 150) break;
    const p = arr[j];
    if ((p - c) * s.dir > 0.5 * R && (tp2 - p) * s.dir > 0 && (wall == null || (p - wall) * s.dir < 0)) wall = p;
  }
  const wr = wall != null ? (wall - c) * s.dir / R : null;
  if (wr != null && wr < CONF.wallMinR) return block(`No room for 3R: level at ${wr.toFixed(1)}R`);

  let score = BASE[s.type]; const why = [], warn = [];
  if (trend) why.push(s.dir > 0 ? 'Uptrend: price above the slow EMA' : 'Downtrend: price below the slow EMA');
  if (s.lvl != null) why.push('Broken level retested and held');
  if (ctx.hd === s.dir) { score += 10; why.push('Next timeframe up agrees'); } else if (ctx.hd === -s.dir) { score -= 10; why.push('Against the next timeframe up'); }
  if (ctx.hd2 != null && ctx.hd2 === s.dir && ctx.hd === s.dir) { score += 5; why.push('Two timeframes up agree'); }
  if (!ctx.isBTC && ctx.bd === s.dir) { score += 5; why.push('BTC trend supports this direction'); }
  if (S.st === s.dir) { score += 5; why.push(s.dir > 0 ? 'Structure: higher highs and higher lows' : 'Structure: lower highs and lower lows'); }
  if (s.dir > 0 ? S.bosUp || S.chochUp : S.bosDn || S.chochDn) { score += 5; why.push((s.dir > 0 ? S.chochUp : S.chochDn) ? 'Change of character (CHoCH)' : 'Break of structure (BOS)'); }
  if (sw) { score += 5; why.push('Liquidity sweep before the entry'); }
  if (!isNaN(d.mh[i - 1]) && (d.mh[i] - d.mh[i - 1]) * s.dir > 0) { score += 5; why.push('MACD momentum turning ' + (s.dir > 0 ? 'up' : 'down')); }
  if (vr >= 1.3) { score += 5; why.push('Volume ' + vr.toFixed(1) + '× the 20-candle average'); }
  if (s.type.startsWith('Trend') && ax >= 25) { score += 5; why.push('Strong trend: ADX ' + ax.toFixed(0)); }
  why.push('RSI ' + r.toFixed(0));
  if (wall != null) { score -= 5; warn.push({k: 'wall', v: wall, r: wr}); }
  return {
    i, dir: s.dir, type: s.type, entry: c, sl: s.sl, R, tp1, tp2, score, why, warn, wall,
    atr: a, adx: ax, stopAtrMult: +(R / a).toFixed(3),
    stopMethod: 'Swing structure with ATR buffer',
    conf: {st: S.st, sweep: sw, hd: ctx.hd, hd2: ctx.hd2}, t: d.ct[i]
  };
}

/* ---------- execution ----------
   x: {dir, entry, sl, R, tp1, tp2}. Walk candles k0..k1. Same-candle ambiguity is settled against the trade.
   Returns full (all at 3R) and plan (half at 1.5R, stop to entry) outcomes in R, after costs and funding. */
const costR = (entry, R) => 2 * CONF.costPct / 100 * entry / R;
function fundR(x, t0, t1, fund) {
  if (!fund || !fund.length) return 0; let s = 0;
  for (const f of fund) if (f[0] > t0 && f[0] <= t1) s += f[1];
  return -x.dir * s * x.entry / x.R;     // long pays positive funding
}
function simulate(d, x, k0, k1, opt = {}) {
  const dir = x.dir, E = x.entry, pp = CONF.partialPct, tp1 = x.tp1 ?? E + dir * CONF.partial * x.R;
  let full = null, plan = null, part = false;
  for (let k = k0; k <= k1 && k < d.n; k++) {
    const adv = dir > 0 ? d.l[k] : d.h[k], fav = dir > 0 ? d.h[k] : d.l[k];
    const stop = (adv - x.sl) * dir <= 0, be = (adv - E) * dir <= 0, t1 = (fav - tp1) * dir >= 0, t2 = (fav - x.tp2) * dir >= 0;
    if (!full) { if (stop) full = {res: 'L', k, g: -1}; else if (t2) full = {res: 'W', k, g: CONF.rr}; }
    if (!plan) {
      if (!part) {
        if (stop) plan = {res: 'loss', k, g: -1};
        else if (t1) { part = true; if (be) plan = {res: 'be', k, g: pp * CONF.partial}; else if (t2) plan = {res: 'win', k, g: pp * CONF.partial + (1 - pp) * CONF.rr}; }
      } else if (be) plan = {res: 'be', k, g: pp * CONF.partial};
      else if (t2) plan = {res: 'win', k, g: pp * CONF.partial + (1 - pp) * CONF.rr};
    }
    if (full && plan) break;
  }
  if (opt.expire) {
    const kx = Math.min(k1, d.n - 1), mv = (d.c[kx] - E) * dir / x.R;
    if (!full) full = {res: 'E', k: kx, g: mv};
    if (!plan) plan = part ? {res: 'exp', k: kx, g: pp * CONF.partial + (1 - pp) * mv} : {res: 'exp', k: kx, g: mv};
  }
  const cost = costR(E, x.R), t0 = d.t[k0];
  const fin = o => o && Object.assign(o, {r: +(o.g - cost + fundR(x, t0, d.ct[o.k], opt.fund)).toFixed(3), at: d.ct[o.k]});
  return {full: fin(full), plan: fin(plan), part};
}
/* next-candle-open execution of a signal at i; null if it gapped through the stop or ran away */
function execute(d, s, i) {
  const k0 = i + 1; if (k0 >= d.n) return null;
  const E = d.o[k0], R = (E - s.sl) * s.dir;
  if (!(R > 0) || R > 3.5 * d.a[i] || Math.abs(E - s.entry) > CONF.entryTolR * s.R) return null;
  return {dir: s.dir, entry: E, sl: s.sl, R, tp1: E + s.dir * CONF.partial * R, tp2: E + s.dir * CONF.rr * R, k0};
}
function backtest(d, ctxAt, cfg, opt = {}) {
  const last = d.n - 2, trades = []; let busy = -1;
  for (let i = d.start; i < last; i++) {
    if (i <= busy) continue; const s = sig(d, i, ctxAt(i)); if (!s || s.blocked) continue;
    const x = execute(d, s, i); if (!x) continue;
    if (opt.maxCostR != null && costR(x.entry, x.R) > opt.maxCostR) continue;
    const end = x.k0 + cfg.hold - 1;
    const r = simulate(d, x, x.k0, Math.min(end, last), {expire: end <= last, fund: opt.fund});
    if (!r.full || !r.plan) break;                      // still open at the end of the data
    trades.push({type: s.type, dir: s.dir, t: d.t[x.k0], xt: Math.max(r.full.at, r.plan.at), res: r.full.res, net: r.full.r, pres: r.plan.res, pnet: r.plan.r, score: s.score, conf: s.conf});
    busy = Math.max(r.full.k, r.plan.k);
  }
  return trades;
}
function addStat(b, key, tr) {
  const x = b[key] || (b[key] = {w: 0, l: 0, e: 0, n: 0, net: 0, pnet: 0, gp: 0, gl: 0});
  x[tr.res === 'W' ? 'w' : tr.res === 'L' ? 'l' : 'e']++; x.n++; x.net += tr.net; x.pnet += tr.pnet;
  if (tr.pnet > 0) x.gp += tr.pnet; else x.gl -= tr.pnet;
}

async function pool(items, n, fn) {
  let i = 0; const out = [];
  await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch (e) { out[k] = null; } } }));
  return out;
}
const round = x => +(+x).toPrecision(8);
function makeCtx(D, BTC, tf, isBTC, filters, explain) {
  const cfg = TF[tf], d = D[tf], up = cfg.htf, up2 = up ? TF[up].htf : null;
  const hd = mapDir(d, up ? D[up] : null, false), hd2 = up2 ? mapDir(d, D[up2], false) : null, bd = isBTC || !BTC ? null : mapDir(d, BTC[tf], true);
  return i => ({hd: hd[i], hd2: hd2 ? hd2[i] : null, bd: bd ? bd[i] : 0, isBTC, f: filters, explain});
}
function universe(tick, opts = {}) {
  const now = Date.now();
  const minVolume = opts.minQuoteVolumeUsd ?? CONF.minQuoteVolumeUsd;
  const excluded = new Set((opts.excludedSymbols || CONF.excludedSymbols).map(x => String(x).toUpperCase()));
  return tick.filter(t =>
    /^[A-Z0-9]{2,}USDT$/.test(t.symbol) &&
    !/(UP|DOWN|BULL|BEAR)USDT$/.test(t.symbol) &&
    !STABLE.test(t.symbol.slice(0, -4)) &&
    !excluded.has(t.symbol) &&
    +t.count > 0 &&
    +t.quoteVolume >= minVolume &&
    (!t.closeTime || +t.closeTime > now - 36e5)
  );
}

/* ---------- full market scan ----------
   get(path): JSON for a Binance path. Paths start with /fapi (futures) or /api (spot); the caller picks the host.
   opts: {market, coins, filters, validation, keepData, onProg, concurrency} */
async function scanMarket(get, opts = {}) {
  const market = opts.market || CONF.market, P = PATHS[market], onProg = opts.onProg || (() => {});
  const filters = Object.assign({}, CONF.filters, opts.filters || {});
  const minQuoteVolumeUsd = opts.minQuoteVolumeUsd ?? CONF.minQuoteVolumeUsd;
  const excludedSymbols = opts.excludedSymbols || CONF.excludedSymbols;
  const maxSpreadBps = opts.maxSpreadBps ?? CONF.maxSpreadBps;
  const requireLiveBook = opts.requireLiveBook ?? true;
  const capInput = opts.maxCostR != null ? opts.maxCostR : opts.validation?.maxCostR;
  const maxCostR = capInput != null && Number.isFinite(+capInput) ? +capInput : null;
  const tick = await get(P.tick);
  const prices = {}, chg = {}, tickBySymbol = new Map();
  for (const t of tick) {
    prices[t.symbol] = +t.lastPrice; chg[t.symbol] = +t.priceChangePercent;
    tickBySymbol.set(t.symbol, t);
  }
  let bookRows = [];
  try { const b = await get(P.book); bookRows = Array.isArray(b) ? b : [b]; } catch (e) {}
  const bookBySymbol = new Map(bookRows.filter(Boolean).map(x => [x.symbol, x]));
  const liquidityVerified = bookBySymbol.size > 0;
  let syms = universe(tick, {minQuoteVolumeUsd, excludedSymbols})
    .sort((a, b) => +b.quoteVolume - +a.quoteVolume)
    .slice(0, opts.coins || CONF.coins).map(t => t.symbol);
  syms = ['BTCUSDT', ...syms.filter(s => s !== 'BTCUSDT')];
  const loadCoin = async sym => { const D = {}; for (const tf of ['1w', '1d', '4h', '1h', '15m']) D[tf] = prep(await get(`${P.kl}?symbol=${sym}&interval=${tf}&limit=${TF[tf].limit}`), TF[tf]); return D; };
  const BTC = await loadCoin('BTCUSDT');
  const btc = {};
  for (const tf of TFS) { const d = BTC[tf], k = d.n - 2; btc[tf] = isNaN(d.es[k]) ? 0 : d.c[k] > d.em[k] && d.em[k] > d.es[k] ? 1 : d.c[k] < d.em[k] && d.em[k] < d.es[k] ? -1 : 0; }
  const bd = BTC['1d'], bi = Math.max(0, bd.n - 2);
  const marketRegime = {
    name: bd.c[bi] > bd.em[bi] && bd.em[bi] > bd.es[bi] ? 'bull' :
      bd.c[bi] < bd.em[bi] && bd.em[bi] < bd.es[bi] ? 'bear' : 'sideways',
    adx: Number.isFinite(bd.adx[bi]) ? +bd.adx[bi].toFixed(1) : null,
    candleCloseTime: bd.ct[bi]
  };
  let done = 1, ok = 0; const stats = {}, coinStats = {}, setups = [], blocked = [], data = {};
  onProg(done, syms.length);
  await pool(syms, opts.concurrency || 6, async sym => {
    try {
      const D = sym === 'BTCUSDT' ? BTC : await loadCoin(sym), isBTC = sym === 'BTCUSDT';
      if (opts.keepData) data[sym] = D;
      for (const tf of TFS) {
        const d = D[tf], cfg = TF[tf], ctxAt = makeCtx(D, BTC, tf, isBTC, filters, false), ctxX = makeCtx(D, BTC, tf, isBTC, filters, true);
        for (const tr of backtest(d, ctxAt, cfg, {maxCostR})) { addStat(stats, tf + '|' + tr.type, tr); addStat(coinStats, sym + '|' + tf + '|' + tr.type, tr); }
        for (let i = d.n - 2; i >= Math.max(d.start, d.n - 4); i--) {
          const s = sig(d, i, ctxX(i)); if (!s) continue;
          if (s.blocked) { if (i === d.n - 2) blocked.push({sym, tf, ...s}); continue; }
          const x = execute(d, s, i); if (!x) continue;
          const estimatedCostR = costR(x.entry, x.R);
          if (maxCostR != null && estimatedCostR > maxCostR) {
            if (i === d.n - 2) blocked.push({sym, tf, blocked: 'Estimated trading cost is too high for this stop distance', costR: round(estimatedCostR), maxCostR});
            continue;
          }
          const tickRow = tickBySymbol.get(sym), book = bookBySymbol.get(sym);
          const quoteVolume = +(tickRow?.quoteVolume || 0);
          const bid = +(book?.bidPrice || 0), ask = +(book?.askPrice || 0);
          const spreadBps = bid > 0 && ask >= bid ? ((ask - bid) / ((ask + bid) / 2)) * 10000 : null;
          let liquidityReason = '';
          if (quoteVolume < minQuoteVolumeUsd) liquidityReason = '24h quote volume is below the configured minimum';
          else if (spreadBps == null && requireLiveBook) liquidityReason = 'Live bid/ask spread is unavailable';
          else if (spreadBps != null && spreadBps > maxSpreadBps) liquidityReason = 'Live bid/ask spread is wider than the configured limit';
          const tradeable = !liquidityReason;
          const r = simulate(d, x, x.k0, d.n - 1), p = d.c[d.n - 1], prog = (p - x.entry) * x.dir / x.R;
          let status = r.plan ? ({loss: 'sl', win: 'tp', be: 'be'}[r.plan.res]) : r.part ? 'tp1' : 'active';
          if (status === 'active' && prog > CONF.entryTolR) status = 'missed';
          const k0 = Math.max(0, d.n - 80), candles = [];
          for (let k = k0; k < d.n; k++) candles.push([d.t[k], round(d.o[k]), round(d.h[k]), round(d.l[k]), round(d.c[k])]);
          setups.push({
            ...s, i: undefined, sigClose: round(s.entry), entry: x.entry, R: x.R,
            tp1: x.tp1, tp2: x.tp2, sym, tf, age: d.n - 2 - i, status,
            t0: d.t[x.k0], candles, marketRegime: marketRegime.name,
            costR: round(estimatedCostR), quoteVolume: round(quoteVolume),
            spreadBps: spreadBps == null ? null : round(spreadBps),
            tradeable, liquidityReason, stopAtrMult: round(x.R / s.atr), stopMethod: s.stopMethod
          });
          if (!tradeable && i === d.n - 2) blocked.push({sym, tf, blocked: liquidityReason, spreadBps: spreadBps == null ? null : round(spreadBps), quoteVolume: round(quoteVolume)});
          break;
        }
      }
      ok++;
    } finally { if (sym !== 'BTCUSDT') { done++; onProg(done, syms.length); } }
  });
  if (!ok) throw new Error('no candle data');
  const val = opts.validation && opts.validation.combos;
  for (const s of setups) {
    const cs = coinStats[s.sym + '|' + s.tf + '|' + s.type];
    if (cs && cs.n >= 4) { const avg = cs.pnet / cs.n; if (avg > 0.2) { s.score += 5; s.why.push(`Plan made ${avg.toFixed(2)}R per trade on this coin (${cs.n} trades)`); } else if (avg < -0.2) { s.score -= 10; s.why.push(`Weak on this coin: ${avg.toFixed(2)}R per trade (${cs.n} trades)`); } }
    s.score = Math.max(0, Math.min(100, s.score));
    s.id = s.sym + '|' + s.tf + '|' + s.t;
    if (val) { const v = val[s.tf + '|' + s.type]; s.valid = v ? !!v.on : false; }
    for (const k of ['entry', 'sl', 'R', 'tp1', 'tp2', 'wall', 'atr']) if (s[k] != null) s[k] = round(s[k]);
    if (s.adx != null) s.adx = Math.round(s.adx);
  }
  return {
    t: Date.now(), market, syms, setups, blocked, stats, coins: ok, btc, prices, chg, filters,
    marketRegime, maxCostR,
    liquidity: {verified: liquidityVerified, requireLiveBook, minQuoteVolumeUsd, maxSpreadBps, excludedSymbols: [...excludedSymbols]},
    data: opts.keepData ? data : undefined
  };
}

/* ---------- funding rate + open interest (Binance USD-M futures) ----------
   get(path) as above. Not used to block: a crowded side lowers the score and shows a warning. */
async function applyDerivs(scan, get) {
  const pi = await get('/fapi/v1/premiumIndex'), fund = {};
  for (const x of pi) fund[x.symbol] = +x.lastFundingRate;
  let info = []; try { info = await get('/fapi/v1/fundingInfo'); } catch (e) {}
  const iv = {}; for (const x of info) iv[x.symbol] = +x.fundingIntervalHours;
  const syms = [...new Set(scan.setups.filter(s => s.status === 'active').map(s => s.sym))], oi = {};
  await pool(syms, 4, async sym => { const h = await get(`/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=25`); if (h.length > 1) oi[sym] = (+h[h.length - 1].sumOpenInterest / +h[0].sumOpenInterest - 1) * 100; });
  for (const s of scan.setups) {
    const f = fund[s.sym]; if (f == null) continue;
    const f8 = f * 8 / (iv[s.sym] || 8); s.funding = f; s.oiChg = oi[s.sym] != null ? +oi[s.sym].toFixed(1) : null;
    if (f8 * s.dir > CONF.fundHigh) { s.score -= 10; s.warn.push({k: 'crowd', v: f}); if (s.oiChg != null && s.oiChg > CONF.oiJump) { s.score -= 5; s.warn.push({k: 'oi', v: s.oiChg}); } }
    else if (f8 * s.dir < -CONF.fundHigh) { s.score += 5; s.why.push('Funding favours this side: the crowd is on the other side'); }
    s.score = Math.max(0, Math.min(100, s.score));
  }
  scan.derivs = true; return scan;
}

/* ---------- high-impact news ---------- */
function applyNews(scan, events, now = Date.now()) {
  scan.events = events;
  for (const s of scan.setups) {
    for (const e of events) {
      const dt = (e.time - now) / 6e4;
      if (dt > -CONF.newsAfterMin && dt < CONF.newsBeforeMin) {
        if (s.tf === '15m' || s.tf === '1h') s.paused = {title: e.title, time: e.time};
        else if (s.tf === '4h') s.warn.push({k: 'news', v: e.title, t: e.time});
        break;
      }
    }
  }
  return scan;
}
function parseFF(list) {
  return (list || []).filter(e => e.country === 'USD' && e.impact === 'High').map(e => ({title: 'US ' + e.title, time: Date.parse(e.date), impact: 'High'})).filter(e => isFinite(e.time));
}

/* ---------- follow a published setup (track record, paper trades) ----------
   rec: {dir, entry, sl, R, tp1?, tp2, tf, rec (time it was published)}. Candles from the first one that opens after rec.rec.
   Returns {status, r, rFull, at, part} once something is decided, or {status:'tp1'} while half is booked, or null. */
function resolveRecord(rec, d, now = Date.now()) {
  let j = 0; while (j < d.n && d.t[j] < rec.rec) j++;
  if (j >= d.n) return null;
  const hold = TF[rec.tf].hold, end = j + hold - 1, closedEnd = end <= d.n - 1 && d.ct[end] <= now;
  const x = {dir: rec.dir, entry: rec.entry, sl: rec.sl, R: rec.R, tp1: rec.tp1 ?? rec.entry + rec.dir * CONF.partial * rec.R, tp2: rec.tp2};
  const r = simulate(d, x, j, Math.min(end, d.n - 1), {expire: closedEnd});
  const out = {part: r.part};
  if (r.full) { out.rFull = r.full.r; out.fullRes = r.full.res; }
  if (r.plan) return Object.assign(out, {status: r.plan.res === 'exp' ? 'expired' : r.plan.res, r: r.plan.r, at: r.plan.at});
  return r.part ? Object.assign(out, {status: 'tp1'}) : (r.full ? out : null);
}

/* Incremental 1-minute tracking using fully closed candles. Ambiguous bars resolve adverse-first. */
function resolveIntrabarRecord(rec, raw, now = Date.now()) {
  const startAt = +(rec.rec ?? rec.opened ?? 0);
  if (!(startAt > 0) || !(rec.R > 0) || !Array.isArray(raw)) return {state: rec.monitorState || null, part: false, plan: null, full: null};
  const state = Object.assign({
    part: rec.status === 'tp1' || !!rec.tp1Hit,
    lastCloseAt: +(rec.lastMonitoredAt || 0), lastPrice: null,
    plan: rec.status && !['open', 'tp1'].includes(rec.status) ? {status: rec.status, r: +(rec.r || 0), at: rec.closedAt || null} : null,
    full: rec.rFull != null ? {res: rec.fullRes || 'E', r: +rec.rFull, at: rec.closedAt || null} : null
  }, rec.monitorState || {});
  const dir = rec.dir > 0 ? 1 : -1, entry = +rec.entry, stop = +rec.sl, risk = +rec.R;
  if (!(entry > 0 && stop > 0 && risk > 0)) return {state, part: !!state.part, plan: state.plan, full: state.full};
  const tp1 = +(rec.tp1 ?? entry + dir * CONF.partial * risk);
  const tp2 = +(rec.tp2 ?? entry + dir * CONF.rr * risk);
  const expiresAt = startAt + TF[rec.tf].hold * TF[rec.tf].ms;
  const cost = costR(entry, risk), firstOpen = Math.ceil(startAt / 60000) * 60000;
  for (const k of raw) {
    if (!Array.isArray(k)) continue;
    const openAt = +k[0], high = +k[2], low = +k[3], close = +k[4], closeAt = +k[6];
    if (openAt < firstOpen || closeAt <= state.lastCloseAt || closeAt > now) continue;
    if (![openAt, high, low, close, closeAt].every(Number.isFinite)) continue;
    const stopHit = dir > 0 ? low <= stop : high >= stop;
    const beHit = dir > 0 ? low <= entry : high >= entry;
    const tp1Hit = dir > 0 ? high >= tp1 : low <= tp1;
    const tp2Hit = dir > 0 ? high >= tp2 : low <= tp2;
    if (!state.full) {
      if (stopHit) state.full = {res: 'L', r: +(-1 - cost).toFixed(3), at: closeAt};
      else if (tp2Hit) state.full = {res: 'W', r: +(CONF.rr - cost).toFixed(3), at: closeAt};
    }
    if (!state.plan) {
      if (!state.part) {
        if (stopHit) state.plan = {status: 'loss', r: +(-1 - cost).toFixed(3), at: closeAt};
        else if (!(beHit && (tp1Hit || tp2Hit)) && tp1Hit) {
          state.part = true;
          if (tp2Hit) state.plan = {status: 'win', r: +(CONF.partialPct * CONF.partial + (1 - CONF.partialPct) * CONF.rr - cost).toFixed(3), at: closeAt};
        }
      } else if (beHit) {
        state.plan = {status: 'be', r: +(CONF.partialPct * CONF.partial - cost).toFixed(3), at: closeAt};
      } else if (tp2Hit) {
        state.plan = {status: 'win', r: +(CONF.partialPct * CONF.partial + (1 - CONF.partialPct) * CONF.rr - cost).toFixed(3), at: closeAt};
      }
    }
    state.lastCloseAt = closeAt; state.lastPrice = close;
    if (closeAt >= expiresAt) {
      const moveR = (close - entry) * dir / risk;
      if (!state.full) state.full = {res: 'E', r: +(moveR - cost).toFixed(3), at: closeAt};
      if (!state.plan) {
        const gross = state.part ? CONF.partialPct * CONF.partial + (1 - CONF.partialPct) * moveR : moveR;
        state.plan = {status: 'expired', r: +(gross - cost).toFixed(3), at: closeAt};
      }
    }
    if (state.plan && state.full) break;
  }
  return {state, part: !!state.part, plan: state.plan, full: state.full};
}

return {CONF, TF, TFS, BASE, TREND, STABLE, PATHS, ema, sma, rsi, atr, macdH, adx, prep, mapDir, structure, sweep, retest, sig, execute, simulate, backtest, addStat, costR, makeCtx, universe, scanMarket, applyDerivs, applyNews, parseFF, resolveRecord, resolveIntrabarRecord, pool};
});
