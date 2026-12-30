/* Crypto Academy Telugu · scanner engine V3 (Bitget USDT-M futures)
   Runs in the browser (window.CATEngine) and in the server jobs (require).
   Rules, filters, execution model and backtest all live here, so the website, Telegram and the track record agree.
   Execution model: a setup is decided on a closed candle and entered at the NEXT candle's open.
   Strategy (chosen by an in-sample / out-of-sample backtest on Bitget futures data, see SETUP-GUIDE):
   trend breakout only. Close beyond the 30-candle high (low), on the right side of the 200 EMA,
   with the next timeframe up and the BTC daily trend (200 EMA) pointing the same way,
   and market sentiment (Crypto Fear & Greed index) not stretched: no long breakouts once the
   index is 55+ (greed), no short breakdowns below 20 (extreme fear, late shorts get squeezed).
   Stop 2.5 × ATR (2 until V3.4). Trade plan: half closed at 1R with the stop moved to entry, the rest at the next swing level
   (2R to 5R; fewer than 2R of room = no trade). Chosen by the walk-forward research of December 2026.
   15M / 1H / 1W and the old pullback / reversal rules lost money after costs, so they are not traded. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CATEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

/* ================= RULE SETTINGS ================= */
const CONF = {
  market: 'futures',  // Bitget USDT-M perpetual futures (the only market used)
  coins: 40,          // top-volume USDT pairs to scan
  rr: 3,              // fixed final target in R: used only for older records and the research comparison
  minRoomR: 2,        // final target = the next older swing level the trade must get through (0.1R before it);
  maxTargetR: 5,      //   no trade if that leaves less than 2R, capped at 5R, 5R when no swing level is in reach
  swingLook: 300,     //   swing levels from the last 300 candles count
  partial: 1,         // partial profit level in R (stop goes to entry once it is hit)
  partialPct: 0.5,    // share of the position closed at the partial level
  stopAtr: 2.5,       // stop distance in ATR(14); 2.5 beat 2 in every walk-forward run (V3.4, 13 Dec 2026)
  brkLen: 30,         // breakout of the highest high / lowest low of this many candles
  fngLongMax: 55,     // longs only while Fear & Greed is below this (previous day's value)
  fngShortMin: 20,    // shorts only while Fear & Greed is at least this
  costPct: 0.1,       // assumed fee + slippage per side, % of notional (Bitget taker 0.06% + slippage)
  minQuoteVolumeUsd: 2000000,  // Bitget 24h volume is lower than Binance; the spread check still applies
  maxSpreadBps: 25,
  maxSlipBps: 15,     // gate: a $2,000 market order may move the price at most 0.15% (order book snapshot)
  minDepthUsd: 50000, // gate evidence: at least $50k on each side within 1% of the price
  excludedSymbols: ['NVDABUSDT', 'SOXLBUSDT', 'SOXSBUSDT', 'MSTRUSDT', 'GOOGLBUSDT', 'CRCLBUSDT'],
  maxCostR: 0.35,     // skip a setup when fees + slippage would eat more than this many R (tiny stops, stablecoins)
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
  '4h': {label: '4H', f: 20, m: 50, s: 200, hold: 60, htf: '1d', limit: 500, ms: 144e5},
  '1d': {label: '1D', f: 20, m: 50, s: 200, hold: 40, htf: '1w', limit: 500, ms: 864e5},
  '1w': {label: '1W', f: 10, m: 20, s: 50, hold: 20, htf: null, limit: 120, ms: 6048e5}
};
// Traded timeframes. 1W is loaded only as the trend filter for 1D (LOAD_TFS);
// 15M / 1H / 1W stay in TF so older track-record entries can still be followed.
const TFS = ['4h', '1d'];
const LOAD_TFS = ['1w', '1d', '4h'];
const BASE = {'Breakout': 50, 'Breakdown': 50};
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
function adx(h, l, c, p = 14, di = null) {   // di: optional {plus: [], minus: []}, filled with +DI / -DI
  const n = c.length, r = new Array(n).fill(NaN); let tr = 0, pd = 0, md = 0, ax = NaN, cnt = 0, sum = 0;
  for (let i = 1; i < n; i++) {
    const up = h[i] - h[i - 1], dn = l[i - 1] - l[i], pm = up > dn && up > 0 ? up : 0, mm = dn > up && dn > 0 ? dn : 0;
    const t = Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    if (i <= p) { tr += t; pd += pm; md += mm; if (i < p) continue; } else { tr = tr - tr / p + t; pd = pd - pd / p + pm; md = md - md / p + mm; }
    const pdi = tr ? 100 * pd / tr : 0, mdi = tr ? 100 * md / tr : 0, dx = pdi + mdi ? 100 * Math.abs(pdi - mdi) / (pdi + mdi) : 0;
    if (di) { di.plus[i] = pdi; di.minus[i] = mdi; }
    if (isNaN(ax)) { sum += dx; cnt++; if (cnt === p) { ax = sum / p; r[i] = ax; } } else { ax = (ax * (p - 1) + dx) / p; r[i] = ax; }
  }
  return r;
}
/* position size so that the loss at the stop, round-trip fees and slippage included, equals the planned risk.
   r = {acct, pct, lev}; feePct = fee + slippage per side in % of notional (the same costPct the backtest uses).
   Leverage never changes the price risk: it only lowers the margin. If the account cannot carry the size at the
   leverage cap, the size is capped and the real risk is lower than planned (capped = true). */
function sizePosition(r, entry, sl, feePct = CONF.costPct, rr = CONF.rr) {
  const want = r.acct * r.pct / 100, stopPct = Math.abs(entry - sl) / entry, costPct = 2 * feePct / 100;
  let size = want / (stopPct + costPct); const maxSize = r.acct * r.lev, capped = size > maxSize; if (capped) size = maxSize;
  const lev = Math.max(1, Math.min(r.lev, Math.ceil(size / r.acct))), fees = size * costPct, risk = size * stopPct + fees;
  const atR = m => size * stopPct * m - fees;   // net result if the whole position exits at m R
  return {want, risk, size, qty: size / entry, lev, margin: size / lev, stopPct, fees, feeR: fees / (size * stopPct), capped,
    profit: atR(rr), plan: atR(CONF.partialPct * CONF.partial + (1 - CONF.partialPct) * rr), atR, rr,
    // rough isolated-margin check only: the exact liquidation price needs Bitget's maintenance margin tiers
    liqWarn: lev > 1 && stopPct > (1 / lev - 0.005) * 0.8};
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

/* final target in R for a trade from c with risk R: the nearest older confirmed swing high (long) / low (short)
   beyond 1.2R, 0.1R before it, capped at maxTargetR; maxTargetR when no swing of the last swingLook candles is
   in the way. Swings are confirmed 3 candles after they form, so nothing here looks ahead. */
function swingTarget(d, i, dir, c, R) {
  const piv = dir > 0 ? d.ph : d.pl, cnt = dir > 0 ? d.phc[i] : d.plc[i], arr = dir > 0 ? d.h : d.l;
  let best = null;
  for (let k = cnt - 1; k >= 0; k--) { const j = piv[k]; if (j < i - CONF.swingLook) break; const r = (arr[j] - c) * dir / R; if (r >= 1.2 && (best == null || r < best)) best = r; }
  return best == null ? CONF.maxTargetR : Math.min(CONF.maxTargetR, best - 0.1);
}

/* ---------- setup rule with all filters ----------
   ctx.fixedR: research only, the earlier fixed 3R target without the room check
   ctx: {hd: next timeframe up, hd2: two up, bd: BTC same timeframe, reg: BTC daily vs its 200 EMA, isBTC, f: filters, explain} */
function sig(d, i, ctx) {
  const n = CONF.brkLen;
  if (i < d.start || i < n + 1) return null;
  const c = d.c[i], a = d.a[i], r = d.r[i], es = d.es[i], ax = d.adx[i];
  if (!(a > 0) || isNaN(es) || isNaN(r)) return null;
  const vr = d.vs[i - 1] > 0 ? d.v[i] / d.vs[i - 1] : 1;
  const hh = mx(d.h, i - n, i - 1), ll = mn(d.l, i - n, i - 1);
  let s = null;
  if (c > hh && c > es) s = {dir: 1, type: 'Breakout', lvl: hh};
  else if (c < ll && c < es) s = {dir: -1, type: 'Breakdown', lvl: ll};
  if (!s) return null;
  s.sl = c - s.dir * CONF.stopAtr * a;
  const block = why => ctx.explain ? {blocked: why, dir: s.dir, type: s.type, t: d.ct[i]} : null;
  const R = Math.abs(c - s.sl);
  const S = structure(d, i);
  /* filters that block */
  if (ctx.hd != null && ctx.htf && ctx.hd !== s.dir) return block('Next timeframe up is not ' + (s.dir > 0 ? 'bullish' : 'bearish'));
  if (ctx.reg != null && ctx.reg !== s.dir) return block('BTC daily trend (200 EMA) is ' + (ctx.reg > 0 ? 'up' : ctx.reg < 0 ? 'down' : 'unclear'));
  if (ctx.fng != null && s.dir > 0 && ctx.fng >= CONF.fngLongMax) return block(`Sentiment: Fear & Greed ${ctx.fng} (greed), long breakouts fail here`);
  if (ctx.fng != null && s.dir < 0 && ctx.fng < CONF.fngShortMin) return block(`Sentiment: Fear & Greed ${ctx.fng} (extreme fear), late shorts get squeezed`);
  const tpR = ctx.fixedR ? CONF.rr : +swingTarget(d, i, s.dir, c, R).toFixed(2);
  if (tpR < CONF.minRoomR) return block(`Not enough room: the next swing level is only ${tpR.toFixed(1)}R away (needs ${CONF.minRoomR}R)`);
  if (s.dir < 0 && c - tpR * R <= 0) return null;
  const tp1 = c + s.dir * CONF.partial * R, tp2 = c + s.dir * tpR * R;
  /* nearest older swing level before the target: shown as a warning only */
  let wall = null;
  const piv = s.dir > 0 ? d.ph : d.pl, cnt = s.dir > 0 ? d.phc[i] : d.plc[i], arr = s.dir > 0 ? d.h : d.l;
  for (let k = cnt - 1; k >= 0; k--) {
    const j = piv[k]; if (j < i - 150) break;
    const p = arr[j];
    if ((p - c) * s.dir > 0.5 * R && (tp2 - p) * s.dir > 0 && (wall == null || (p - wall) * s.dir < 0)) wall = p;
  }
  const wr = wall != null ? (wall - c) * s.dir / R : null;

  // parts: every point the score gets or loses, so the site can show the breakdown (the total is unchanged)
  let score = BASE[s.type]; const why = [], warn = [], parts = [{k: 'base', v: BASE[s.type]}];
  const pt = (k, v) => { score += v; parts.push({k, v}); };
  why.push(`Closed ${s.dir > 0 ? 'above the ' + n + '-candle high' : 'below the ' + n + '-candle low'}`);
  why.push(s.dir > 0 ? 'Uptrend: price above the 200 EMA' : 'Downtrend: price below the 200 EMA');
  if (ctx.htf && ctx.hd === s.dir) { pt('htf', 10); why.push('Next timeframe up agrees'); }
  if (ctx.reg === s.dir) why.push('BTC daily trend agrees');
  if (ctx.fng != null) why.push(`Sentiment OK: Fear & Greed ${ctx.fng}`);
  if (ctx.hd2 != null && ctx.hd2 === s.dir && ctx.hd === s.dir) { pt('htf2', 5); why.push('Two timeframes up agree'); }
  if (!ctx.isBTC && ctx.bd === s.dir) { pt('btc', 5); why.push('BTC trend on this timeframe agrees'); }
  if (S.st === s.dir) { pt('structure', 5); why.push(s.dir > 0 ? 'Structure: higher highs and higher lows' : 'Structure: lower highs and lower lows'); }
  if (ax >= 25) { pt('adx', 10); why.push('Strong trend: ADX ' + ax.toFixed(0)); }
  else if (ax < 18) { pt('adxWeak', -5); warn.push({k: 'adx', v: Math.round(ax || 0)}); }
  if (vr >= 1.2) { pt('volume', 5); why.push('Volume ' + vr.toFixed(1) + '× the 20-candle average'); }
  why.push('RSI ' + r.toFixed(0));
  if (!ctx.fixedR) why.push(tpR >= CONF.maxTargetR ? `Target ${tpR}R: no swing level in the way` : `Target ${tpR}R: just before the next swing level`);
  if (wall != null && wr < 2) { pt('wall', -5); warn.push({k: 'wall', v: wall, r: wr}); }
  return {
    i, dir: s.dir, type: s.type, entry: c, sl: s.sl, R, tp1, tp2, tpR, score, parts, why, warn, wall, lvl: s.lvl,
    atr: a, adx: ax, stopAtrMult: +(R / a).toFixed(3),
    stopMethod: CONF.stopAtr + ' × ATR(14) from the entry',
    conf: {st: S.st, hd: ctx.hd, hd2: ctx.hd2, reg: ctx.reg, fng: ctx.fng}, t: d.ct[i]
  };
}

/* ---------- market mood (deterministic; every factor is shown on the site) ----------
   rows: this run's scanner rows (with chg, oiUsd, oiChg24, funding); btc: {'1d': ±1/0, '4h': ±1/0}.
   BTC 1D trend ±2 · BTC 4H trend ±1 · breadth (60%+ of coins up +1, 40% or less −1) · open interest of the 40
   largest markets up 3%+ with BTC up +1 / with BTC down −1 (needs 20+ markets with OI history) · OI-weighted funding
   above +0.05% per 8h −1 or below −0.03% +1 (squeeze risk). Bullish at +2 or more, Bearish at −2 or less. */
function marketMood(rows, btc, at = Date.now()) {
  const big = rows.filter(r => r.oiUsd).sort((a, b) => b.oiUsd - a.oiUsd).slice(0, 40), btcR = rows.find(r => r.sym === 'BTCUSDT');
  const f = [], b1 = (btc && btc['1d']) || 0, b4 = (btc && btc['4h']) || 0;
  f.push({k: 'btc1d', v: b1, w: 2 * b1});
  f.push({k: 'btc4h', v: b4, w: b4});
  const up = rows.length ? rows.filter(r => r.chg > 0).length / rows.length * 100 : null;
  f.push({k: 'breadth', v: up == null ? null : +up.toFixed(0), w: up == null ? 0 : up >= 60 ? 1 : up <= 40 ? -1 : 0});
  const withOi = big.filter(r => r.oiChg24 != null), oiNow = withOi.reduce((a, r) => a + r.oiUsd, 0), oiOld = withOi.reduce((a, r) => a + r.oiUsd / (1 + r.oiChg24 / 100), 0);
  const oiChg = withOi.length >= 20 && oiOld > 0 ? (oiNow / oiOld - 1) * 100 : null, btcChg = btcR ? btcR.chg : null;
  f.push({k: 'oi', v: oiChg == null ? null : +oiChg.toFixed(1), w: oiChg == null || btcChg == null || oiChg < 3 ? 0 : btcChg > 0 ? 1 : -1});
  const fw = big.filter(r => (r.funding8 ?? r.funding) != null), wsum = fw.reduce((a, r) => a + r.oiUsd, 0);
  const fAvg = wsum ? fw.reduce((a, r) => a + (r.funding8 ?? r.funding) * r.oiUsd, 0) / wsum : null;
  f.push({k: 'funding', v: fAvg == null ? null : +(fAvg * 100).toFixed(4), w: fAvg == null ? 0 : fAvg > 0.0005 ? -1 : fAvg < -0.0003 ? 1 : 0});
  const score = f.reduce((a, x) => a + x.w, 0);
  return {score, max: 6, label: score >= 2 ? 'bullish' : score <= -2 ? 'bearish' : 'neutral', factors: f, at};
}

/* ---------- order book: depth, imbalance and the slippage of a market order (one snapshot) ----------
   book: {bids: [[price, size]], asks: [[price, size]]} best first. Sizes are in coins; values in USDT.
   slip(usd, side): average fill vs the mid price, in basis points, for a market order of that value. null when
   the visible book is too thin to fill it (never guessed). */
function bookStats(book, sizes = [2000, 25000]) {
  const bids = (book && book.bids) || [], asks = (book && book.asks) || [];
  if (!bids.length || !asks.length) return null;
  const mid = (bids[0][0] + asks[0][0]) / 2, within = (lv, pct, side) => lv.reduce((s, [p, q]) => Math.abs(p - mid) / mid * 100 <= pct ? s + p * q : s, 0);
  const slip = (usd, lv) => { let left = usd, cost = 0, qty = 0; for (const [p, q] of lv) { const v = Math.min(left, p * q); cost += v; qty += v / p; left -= v; if (left <= 1e-9) break; } return left > 1e-6 ? null : Math.abs(cost / qty - mid) / mid * 1e4; };
  const b1 = within(bids, 1), a1 = within(asks, 1), b05 = within(bids, 0.5), a05 = within(asks, 0.5);
  const out = {mid, spreadBps: (asks[0][0] - bids[0][0]) / mid * 1e4, bid1: b1, ask1: a1, bid05: b05, ask05: a05, imbalance: b1 + a1 > 0 ? (b1 - a1) / (b1 + a1) : null};
  for (const s of sizes) { out['buy' + s] = slip(s, asks); out['sell' + s] = slip(s, bids); }
  return out;
}

/* ---------- Intelligence Gate: every check of the live rule for a breakout candle, without stopping early ----------
   sig() stops at the first filter that fails; this lists all of them, so the site can show exactly why a candidate
   was approved or rejected. Mandatory checks are the live rule's blocking filters (a failure rejects); optional
   checks are the evidence that only moves the score. It does not change any decision: tests check that it agrees
   with sig() on every candle. extra: {spreadBps, quoteVolume, minQuoteVolumeUsd, maxSpreadBps, maxCostR, now, priceAt}
   Layers: A trend · B structure · C liquidity · D volume & momentum · E derivatives (added later) · F risk · G data */
function gateCheck(d, i, ctx, extra = {}) {
  const n = CONF.brkLen;
  if (i < d.start || i < n + 1) return null;
  const c = d.c[i], a = d.a[i], es = d.es[i];
  if (!(a > 0) || isNaN(es) || isNaN(d.r[i])) return null;
  const hh = mx(d.h, i - n, i - 1), ll = mn(d.l, i - n, i - 1);
  const dir = c > hh && c > es ? 1 : c < ll && c < es ? -1 : 0;
  if (!dir) return null;
  const R = CONF.stopAtr * a, sl = c - dir * R, S = structure(d, i), ax = d.adx[i];
  const vr = d.vs[i - 1] > 0 ? d.v[i] / d.vs[i - 1] : 1, tpR = +swingTarget(d, i, dir, c, R).toFixed(2), costRv = costR(c, R);
  const ck = [];
  // pass: true = passed, false = failed, null = the data needed is unavailable (never counted as a pass)
  const add = (layer, key, mandatory, pass, value) => ck.push({layer, key, mandatory, pass: pass == null ? null : !!pass, value});
  const fin = x => Number.isFinite(x);
  /* A · trend */
  add('A', 'ema200', true, true, (dir > 0 ? 'above' : 'below') + ' EMA200');
  add('A', 'htf', true, !(ctx.hd != null && ctx.htf) || ctx.hd === dir, ctx.htf ? (ctx.hd > 0 ? 'up' : ctx.hd < 0 ? 'down' : 'flat') : 'n/a');
  add('A', 'btc', true, ctx.reg == null || ctx.reg === dir, ctx.reg == null ? 'n/a' : ctx.reg > 0 ? 'up' : ctx.reg < 0 ? 'down' : 'unclear');
  add('A', 'fng', true, ctx.fng == null ? (extra.fngRequired ? null : true) : (dir > 0 ? ctx.fng < CONF.fngLongMax : ctx.fng >= CONF.fngShortMin), ctx.fng == null ? 'n/a' : ctx.fng);
  add('A', 'ema50', false, fin(d.em[i]) ? (d.em[i] - es) * dir > 0 : null, fin(d.em[i]) ? ((d.em[i] / es - 1) * 100).toFixed(1) + '%' : 'n/a');
  /* B · structure (confirmed swings only: a swing counts 3 candles after it forms) */
  add('B', 'structure', false, S.st === dir, S.st > 0 ? 'HH/HL' : S.st < 0 ? 'LH/LL' : 'mixed');
  const swing = dir > 0 ? S.h1 : S.l1;
  add('B', 'bos', false, swing != null ? (c - swing) * dir > 0 : null, swing == null ? 'n/a' : ((dir > 0 ? S.chochUp : S.chochDn) ? 'CHoCH ' : 'BOS ') + round(swing));
  add('B', 'sweep', false, sweep(d, i, dir), sweep(d, i, dir) ? 'swept' : 'none');
  /* C · liquidity */
  if (extra.quoteVolume != null) add('C', 'volume24h', true, extra.quoteVolume >= (extra.minQuoteVolumeUsd ?? CONF.minQuoteVolumeUsd), Math.round(extra.quoteVolume));
  add('C', 'spread', true, extra.spreadBps == null ? null : extra.spreadBps <= (extra.maxSpreadBps ?? CONF.maxSpreadBps), extra.spreadBps == null ? 'n/a' : +extra.spreadBps.toFixed(1));
  if ('book' in extra) {
    const b = extra.book, slip = b ? b[(dir > 0 ? 'buy' : 'sell') + 2000] : null;
    add('C', 'slippage', true, b ? slip != null && slip <= CONF.maxSlipBps : null, b ? (slip == null ? 'book too thin' : +slip.toFixed(1)) : 'n/a');
    add('C', 'depth', false, b ? Math.min(b.bid1, b.ask1) >= CONF.minDepthUsd : null, b ? Math.round(Math.min(b.bid1, b.ask1)) : 'n/a');
    add('C', 'imbalance', false, b && b.imbalance != null ? b.imbalance * dir > -0.5 : null, b && b.imbalance != null ? +b.imbalance.toFixed(2) : 'n/a');
  }
  /* D · volume and momentum */
  add('D', 'relVolume', false, vr >= 1.2, +vr.toFixed(2));
  add('D', 'adx', false, fin(ax) ? ax >= 25 : null, fin(ax) ? Math.round(ax) : 'n/a');
  add('D', 'rsi', false, dir > 0 ? d.r[i] <= 80 : d.r[i] >= 20, Math.round(d.r[i]));
  add('D', 'macd', false, fin(d.mh[i]) ? d.mh[i] * dir > 0 : null, fin(d.mh[i]) ? (d.mh[i] > 0 ? 'rising' : 'falling') : 'n/a');
  // divergence: price beyond the last confirmed swing but RSI weaker than it was at that swing
  const piv = dir > 0 ? d.ph : d.pl, cnt = dir > 0 ? d.phc[i] : d.plc[i], js = cnt > 0 ? piv[cnt - 1] : -1;
  const div = js >= 0 && fin(d.r[js]) ? ((dir > 0 ? d.h[i] > d.h[js] : d.l[i] < d.l[js]) && (d.r[i] - d.r[js]) * dir < -2) : null;
  add('D', 'divergence', false, div == null ? null : !div, div == null ? 'n/a' : div ? 'yes' : 'no');
  /* F · risk and execution */
  add('F', 'atrStop', true, R > 0, round(sl));
  add('F', 'room', true, tpR >= CONF.minRoomR, tpR);
  add('F', 'cost', true, extra.maxCostR == null || costRv <= extra.maxCostR, +costRv.toFixed(3));
  if (dir < 0) add('F', 'priceFloor', true, c - tpR * R > 0, null);
  add('F', 'netRR', false, (tpR - costRv) / (1 + costRv) >= 1.5, +((tpR - costRv) / (1 + costRv)).toFixed(2));
  const opp = dir > 0 ? S.l1 : S.h1;
  add('F', 'stopSwing', false, opp != null ? (opp - sl) * dir > 0 : null, opp == null ? 'n/a' : round(opp));
  /* G · data quality: closed candle, no gaps or duplicates, consistent times, indicators present, fresh price */
  const ms = d.n > 1 ? d.t[1] - d.t[0] : 0; let gaps = 0, dups = 0, badT = 0;
  for (let k = Math.max(1, i - 60); k <= i; k++) { const df = d.t[k] - d.t[k - 1]; if (df === 0) dups++; else if (df !== ms) gaps++; if (d.ct[k] && d.ct[k] !== d.t[k] + ms - 1 && ms < 6048e5) badT++; }
  add('G', 'closed', true, extra.now == null || d.ct[i] < extra.now, null);
  add('G', 'gaps', true, gaps === 0, gaps);
  add('G', 'duplicates', true, dups === 0, dups);
  add('G', 'timestamps', true, badT === 0, badT);
  const ind = [d.em[i], es, a, d.r[i], ax].filter(x => !fin(x)).length;
  add('G', 'indicators', true, ind === 0, ind);
  if (extra.now != null && 'priceAt' in extra) add('G', 'freshPrice', true, extra.priceAt ? extra.now - extra.priceAt < 5 * 60000 : null, extra.priceAt ? Math.round((extra.now - extra.priceAt) / 1000) : 'n/a');
  const failed = ck.filter(x => x.mandatory && x.pass === false), missing = ck.filter(x => x.mandatory && x.pass == null);
  return {dir, type: dir > 0 ? 'Breakout' : 'Breakdown', t: d.ct[i], entry: c, R, sl, tpR, checks: ck,
    mandatoryPass: !failed.length && !missing.length, failed: failed.map(x => x.key), unavailable: missing.map(x => x.key),
    optionalPass: ck.filter(x => !x.mandatory && x.pass).length, optionalTotal: ck.filter(x => !x.mandatory && x.pass != null).length};
}

/* ---------- execution ----------
   x: {dir, entry, sl, R, tp1, tp2}. Walk candles k0..k1. Same-candle ambiguity is settled against the trade.
   Returns full (all at TP2) and plan (half at TP1, stop to entry) outcomes in R, after costs and funding. */
const costR = (entry, R) => 2 * CONF.costPct / 100 * entry / R;
function fundR(x, t0, t1, fund) {
  if (!fund || !fund.length) return 0; let s = 0;
  for (const f of fund) if (f[0] > t0 && f[0] <= t1) s += f[1];
  return -x.dir * s * x.entry / x.R;     // long pays positive funding
}
function simulate(d, x, k0, k1, opt = {}) {
  const dir = x.dir, E = x.entry, pp = CONF.partialPct, tp1 = x.tp1 ?? E + dir * CONF.partial * x.R;
  const P1 = (tp1 - E) * dir / x.R, RR = (x.tp2 - E) * dir / x.R;   // levels in R (older records used 1.5R)
  let full = null, plan = null, part = false;
  for (let k = k0; k <= k1 && k < d.n; k++) {
    const adv = dir > 0 ? d.l[k] : d.h[k], fav = dir > 0 ? d.h[k] : d.l[k];
    const stop = (adv - x.sl) * dir <= 0, be = (adv - E) * dir <= 0, t1 = (fav - tp1) * dir >= 0, t2 = (fav - x.tp2) * dir >= 0;
    if (!full) { if (stop) full = {res: 'L', k, g: -1}; else if (t2) full = {res: 'W', k, g: RR}; }
    if (!plan) {
      if (!part) {
        if (stop) plan = {res: 'loss', k, g: -1};
        else if (t1) { part = true; if (be) plan = {res: 'be', k, g: pp * P1}; else if (t2) plan = {res: 'win', k, g: pp * P1 + (1 - pp) * RR}; }
      } else if (be) plan = {res: 'be', k, g: pp * P1};
      else if (t2) plan = {res: 'win', k, g: pp * P1 + (1 - pp) * RR};
    }
    if (full && plan) break;
  }
  if (opt.expire) {
    const kx = Math.min(k1, d.n - 1), mv = (d.c[kx] - E) * dir / x.R;
    if (!full) full = {res: 'E', k: kx, g: mv};
    if (!plan) plan = part ? {res: 'exp', k: kx, g: pp * P1 + (1 - pp) * mv} : {res: 'exp', k: kx, g: mv};
  }
  const cost = costR(E, x.R), t0 = d.t[k0];
  const fin = o => o && Object.assign(o, {r: +(o.g - cost + fundR(x, t0, d.ct[o.k], opt.fund)).toFixed(3), at: d.ct[o.k]});
  return {full: fin(full), plan: fin(plan), part};
}
/* next-candle-open execution of a signal at i; null if it gapped through the stop or ran away */
function execute(d, s, i) {
  const k0 = i + 1; if (k0 >= d.n) return null;
  const E = d.o[k0], R = (E - s.sl) * s.dir;
  if (!(R > 0) || R > 4 * d.a[i] || Math.abs(E - s.entry) > CONF.entryTolR * s.R) return null;
  const rr = s.tpR > 0 ? s.tpR : CONF.rr;   // the signal's target in R, applied to the risk at the real entry
  return {dir: s.dir, entry: E, sl: s.sl, R, tp1: E + s.dir * CONF.partial * R, tp2: E + s.dir * rr * R, k0};
}
/* opt.sig: another signal rule with the same output shape (research strategies in scripts/research.mjs);
   it goes through the same execution, costs, funding and exits, so results compare like for like */
function backtest(d, ctxAt, cfg, opt = {}) {
  const last = d.n - 2, trades = [], rule = opt.sig || sig; let busy = -1;
  for (let i = d.start; i < last; i++) {
    if (i <= busy) continue; const s = rule(d, i, ctxAt(i)); if (!s || s.blocked) continue;
    const x = execute(d, s, i); if (!x) continue;
    if (opt.maxCostR != null && costR(x.entry, x.R) > opt.maxCostR) continue;
    const end = x.k0 + cfg.hold - 1;
    const r = simulate(d, x, x.k0, Math.min(end, last), {expire: end <= last, fund: opt.fund});
    if (!r.full || !r.plan) break;                      // still open at the end of the data
    trades.push({type: s.type, dir: s.dir, t: d.t[x.k0], xt: Math.max(r.full.at, r.plan.at), res: r.full.res, net: r.full.r, pres: r.plan.res, pnet: r.plan.r, score: s.score, conf: s.conf, cost: +costR(x.entry, x.R).toFixed(4), rr: +((x.tp2 - x.entry) * x.dir / x.R).toFixed(2)});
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
/* BTC daily close against its 200 EMA at each candle of d (closed daily candles only) */
function regime(d, B) {
  const out = new Array(d.n).fill(0); if (!B) return out; let j = -1;
  for (let i = 0; i < d.n; i++) {
    while (j + 1 < B.n && B.ct[j + 1] <= d.ct[i]) j++;
    if (j >= 0 && !isNaN(B.es[j])) out[i] = B.c[j] > B.es[j] ? 1 : -1;
  }
  return out;
}
/* Fear & Greed history [[dayStartMs, value], ...] -> value known at time t (the previous UTC day's reading) */
function fngLookup(rows) {
  if (!rows || !rows.length) return null;
  const m = new Map(rows.map(r => [+r[0], +r[1]]));
  return t => { const day = Math.floor(t / 864e5) * 864e5; for (let k = 1; k <= 3; k++) { const v = m.get(day - k * 864e5); if (v != null) return v; } return null; };
}
/* alternative.me response -> [[dayStartMs, value], ...] oldest first */
const FNG_URL = 'https://api.alternative.me/fng/?limit=1200&format=json';
function parseFng(j) {
  return ((j && j.data) || []).map(x => [+x.timestamp * 1000, +x.value]).filter(r => isFinite(r[0]) && isFinite(r[1])).sort((a, b) => a[0] - b[0]);
}
function makeCtx(D, BTC, tf, isBTC, filters, explain, fngAt) {
  const cfg = TF[tf], d = D[tf], up = cfg.htf, up2 = up ? TF[up].htf : null;
  const hd = mapDir(d, up ? D[up] : null, false), hd2 = up2 ? mapDir(d, D[up2], false) : null, bd = isBTC || !BTC ? null : mapDir(d, BTC[tf], true);
  const B1 = (BTC || D)['1d'], reg = tf === '1w' ? null : regime(d, B1);
  return i => ({hd: hd[i], hd2: hd2 ? hd2[i] : null, bd: bd ? bd[i] : 0, reg: reg ? reg[i] : null, fng: fngAt ? fngAt(d.ct[i] + 1) : null, htf: !!up, isBTC, f: filters, explain});
}
function universe(tick, opts = {}) {
  const now = Date.now();
  const minVolume = opts.minQuoteVolumeUsd ?? CONF.minQuoteVolumeUsd;
  const excluded = new Set((opts.excludedSymbols || CONF.excludedSymbols).map(x => String(x).toUpperCase()));
  return tick.filter(t =>
    /^[A-Z0-9]{2,}USDT$/.test(t.symbol) &&
    !/(UP|DOWN|BULL|BEAR)USDT$/.test(t.symbol) &&
    !STABLE.test(t.symbol.slice(0, -4)) &&
    !/^USD|USD$/.test(t.symbol.slice(0, -4)) &&          // dollar-pegged tokens (RWUSD, USDG...) barely move
    !excluded.has(t.symbol) &&
    (!opts.allow || opts.allow(t.symbol)) &&
    +t.count > 0 &&
    +t.quoteVolume >= minVolume &&
    (!t.closeTime || +t.closeTime > now - 36e5)
  );
}

/* ---------- full market scan ----------
   get(path): JSON for a futures path (/fapi/...), answered from Bitget USDT-M futures by assets/bitget.js.
   opts: {market, coins, extraSyms, filters, validation, keepData, onProg, concurrency, with1h, onCoin}
   with1h: also load 1H candles · onCoin(sym, D): called with each coin's prepared candles {tf: d} (the last candle is
   still forming); information only, it cannot change or stop the scan
   coins: how many of the most traded contracts to scan; extraSyms: always scanned too (open setups) */
async function scanMarket(get, opts = {}) {
  const market = opts.market || CONF.market, P = PATHS[market], onProg = opts.onProg || (() => {});
  const filters = Object.assign({}, CONF.filters, opts.filters || {});
  const fngAt = fngLookup(opts.fng);   // without it the sentiment filter is skipped (and the scan says so)
  const minQuoteVolumeUsd = opts.minQuoteVolumeUsd ?? CONF.minQuoteVolumeUsd;
  const excludedSymbols = opts.excludedSymbols || CONF.excludedSymbols;
  const maxSpreadBps = opts.maxSpreadBps ?? CONF.maxSpreadBps;
  const requireLiveBook = opts.requireLiveBook ?? true;
  const capInput = opts.maxCostR != null ? opts.maxCostR : opts.validation?.maxCostR;
  const maxCostR = capInput != null && Number.isFinite(+capInput) ? +capInput : CONF.maxCostR;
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
  let syms = universe(tick, {minQuoteVolumeUsd, excludedSymbols, allow: opts.allow})
    .sort((a, b) => +b.quoteVolume - +a.quoteVolume)
    .slice(0, opts.coins || CONF.coins).map(t => t.symbol);
  for (const s of opts.extraSyms || []) if (tickBySymbol.has(s) && !syms.includes(s)) syms.push(s);
  syms = ['BTCUSDT', ...syms.filter(s => s !== 'BTCUSDT')];
  // the opportunity track and the scanner readings need 1H candles (400 are enough for the 200 EMA); only the server asks for them
  const loadTfs = opts.opportunity || opts.with1h ? [...LOAD_TFS, '1h'] : LOAD_TFS;
  const loadCoin = async sym => { const D = {}; for (const tf of loadTfs) { try { D[tf] = prep(await get(`${P.kl}?symbol=${sym}&interval=${tf}&limit=${tf === '1h' ? 400 : TF[tf].limit}`), TF[tf]); } catch (e) { if (tf !== '1h') throw e; } } return D; };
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
  let done = 1, ok = 0; const stats = {}, coinStats = {}, setups = [], blocked = [], data = {}, candidates = [], rows = [];
  const now = Date.now();
  onProg(done, syms.length);
  await pool(syms, opts.concurrency || 6, async sym => {
    try {
      const D = sym === 'BTCUSDT' ? BTC : await loadCoin(sym), isBTC = sym === 'BTCUSDT';
      if (opts.keepData) data[sym] = D;
      if (opts.onCoin) { try { opts.onCoin(sym, D); } catch (e) {} }
      /* scanner row: closed-candle readings per coin (4H primary, 1D trend), plus liquidity from the ticker / book */
      {
        const tk = tickBySymbol.get(sym), bk = bookBySymbol.get(sym), bid = +(bk?.bidPrice || 0), ask = +(bk?.askPrice || 0);
        const h = D['4h'], k = h.n - 2, dd = D['1d'], kd = dd.n - 2;
        const tr = (x, j) => isNaN(x.es[j]) ? 0 : x.c[j] > x.em[j] && x.em[j] > x.es[j] ? 1 : x.c[j] < x.em[j] && x.em[j] < x.es[j] ? -1 : 0;
        rows.push({sym, price: round(+tk?.lastPrice || h.c[h.n - 1]), chg: +(+tk?.priceChangePercent || 0).toFixed(2), vol: Math.round(+tk?.quoteVolume || 0),
          spreadBps: bid > 0 && ask >= bid ? +(((ask - bid) / ((ask + bid) / 2)) * 1e4).toFixed(1) : null,
          t4h: tr(h, k), t1d: tr(dd, kd), rsi: Number.isFinite(h.r[k]) ? Math.round(h.r[k]) : null, adx: Number.isFinite(h.adx[k]) ? Math.round(h.adx[k]) : null,
          atrPct: h.a[k] > 0 ? +(h.a[k] / h.c[k] * 100).toFixed(2) : null, setup: null,
          oiUsd: +tk?.openInterest > 0 ? Math.round(+tk.openInterest * (+tk.lastPrice || h.c[h.n - 1])) : null,
          // distance of the last 4H close to the 30-candle high / low, in ATRs (0 = at the level), and how tight
          // volatility is: share of the last 120 candles with a lower ATR% (low = squeezed)
          dHi: h.a[k] > 0 ? +((mx(h.h, k - CONF.brkLen, k - 1) - h.c[k]) / h.a[k]).toFixed(2) : null,
          dLo: h.a[k] > 0 ? +((h.c[k] - mn(h.l, k - CONF.brkLen, k - 1)) / h.a[k]).toFixed(2) : null,
          atrPctile: (() => { if (!(h.a[k] > 0) || k < 130) return null; const now0 = h.a[k] / h.c[k]; let below = 0; for (let q = k - 120; q < k; q++) if (h.a[q] / h.c[q] < now0) below++; return Math.round(below / 120 * 100); })()});
      }
      for (const tf of TFS) {
        const d = D[tf], cfg = TF[tf], ctxAt = makeCtx(D, BTC, tf, isBTC, filters, false, fngAt), ctxX = makeCtx(D, BTC, tf, isBTC, filters, true, fngAt);
        // the gate's inputs for this coin; the order book is read only when there is something to check
        const tk = tickBySymbol.get(sym), bk = bookBySymbol.get(sym), bid = +(bk?.bidPrice || 0), ask = +(bk?.askPrice || 0);
        const gx = {quoteVolume: +(tk?.quoteVolume || 0), spreadBps: bid > 0 && ask >= bid ? ((ask - bid) / ((ask + bid) / 2)) * 1e4 : null,
          minQuoteVolumeUsd, maxSpreadBps, maxCostR, now, priceAt: +(tk?.closeTime || 0) || null, fngRequired: !!opts.requireSentiment};
        const withBook = async () => { if (!('book' in gx)) { let b = null; try { b = bookStats(await get('/fapi/v1/depth?symbol=' + sym)); } catch (e) {} gx.book = b; } return gx; };
        if (gateCheck(d, d.n - 2, ctxX(d.n - 2), gx)) {
          const g = gateCheck(d, d.n - 2, ctxX(d.n - 2), await withBook());
          candidates.push(Object.assign({sym, tf}, g, {entry: round(g.entry), R: round(g.R), sl: round(g.sl), book: gx.book ? {bid1: Math.round(gx.book.bid1), ask1: Math.round(gx.book.ask1), imbalance: gx.book.imbalance == null ? null : +gx.book.imbalance.toFixed(3), buy2000: gx.book.buy2000 == null ? null : +gx.book.buy2000.toFixed(1), sell2000: gx.book.sell2000 == null ? null : +gx.book.sell2000.toFixed(1)} : null}));
        }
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
          const sg = gateCheck(d, i, ctxX(i), await withBook());
          setups.push({
            ...s, i: undefined, gate: sg ? {checks: sg.checks, failed: sg.failed, unavailable: sg.unavailable, optionalPass: sg.optionalPass, optionalTotal: sg.optionalTotal, tpR: sg.tpR, t: sg.t, sl: round(sg.sl)} : null,
            sigClose: round(s.entry), entry: x.entry, R: x.R,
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
      /* 🟡 opportunity track (opts.opportunity): extra, lower-confidence setups used only to fill quiet days.
         1H: the V3 breakout on 1H with the 4H and 1D trend agreeing and ADX 25+.
         Fear shorts: V3 breakdowns on 4H / 1D while Fear & Greed is below 20 (the core rule skips them).
         Backtest (Dec 2026): both about 0R per trade or slightly negative; they are labelled and tracked apart. */
      if (opts.opportunity) {
        const tk = tickBySymbol.get(sym), bk = bookBySymbol.get(sym), bid = +(bk?.bidPrice || 0), ask = +(bk?.askPrice || 0);
        const spreadBps = bid > 0 && ask >= bid ? ((ask - bid) / ((ask + bid) / 2)) * 10000 : null, quoteVolume = +(tk?.quoteVolume || 0);
        const ogx = {quoteVolume, spreadBps, minQuoteVolumeUsd, maxSpreadBps, maxCostR, now, priceAt: +(tk?.closeTime || 0) || null};
        const oppTry = async (tf, d, cx, rule, oppRule, gateCtx) => {
          for (let i = d.n - 2; i >= Math.max(d.start, d.n - 3); i--) {
            const ctx = cx(i), s = rule(ctx, i); if (!s || s.blocked) continue;
            if (setups.some(x => x.sym === sym && x.tf === tf && x.t === s.t)) break;
            const x = execute(d, s, i); if (!x) continue;
            const estimatedCostR = costR(x.entry, x.R); if (maxCostR != null && estimatedCostR > maxCostR) continue;
            if (quoteVolume < minQuoteVolumeUsd || spreadBps == null || spreadBps > maxSpreadBps) continue;
            const r = simulate(d, x, x.k0, d.n - 1), p = d.c[d.n - 1], prog = (p - x.entry) * x.dir / x.R;
            let status = r.plan ? ({loss: 'sl', win: 'tp', be: 'be'}[r.plan.res]) : r.part ? 'tp1' : 'active';
            if (status === 'active' && prog > CONF.entryTolR) status = 'missed';
            if (!('book' in ogx)) { let b = null; try { b = bookStats(await get('/fapi/v1/depth?symbol=' + sym)); } catch (e) {} ogx.book = b; }
            const sg = gateCheck(d, i, gateCtx(ctx), ogx);
            const k0 = Math.max(0, d.n - 80), candles = [];
            for (let k = k0; k < d.n; k++) candles.push([d.t[k], round(d.o[k]), round(d.h[k]), round(d.l[k]), round(d.c[k])]);
            setups.push({
              ...s, i: undefined, track: 'opp', oppRule, gate: sg ? {checks: sg.checks, failed: sg.failed, unavailable: sg.unavailable, optionalPass: sg.optionalPass, optionalTotal: sg.optionalTotal, tpR: sg.tpR, t: sg.t, sl: round(sg.sl)} : null,
              sigClose: round(s.entry), entry: x.entry, R: x.R, tp1: x.tp1, tp2: x.tp2, sym, tf, age: d.n - 2 - i, status,
              t0: d.t[x.k0], candles, marketRegime: marketRegime.name, costR: round(estimatedCostR), quoteVolume: round(quoteVolume),
              spreadBps: round(spreadBps), tradeable: true, liquidityReason: '', stopAtrMult: round(x.R / s.atr), stopMethod: s.stopMethod
            });
            break;
          }
        };
        const d1 = D['1h'];
        if (d1 && D['4h'] && d1.n > TF['1h'].s + 10) {
          const cx = makeCtx(D, BTC, '1h', isBTC, filters, true, fngAt);
          await oppTry('1h', d1, cx, (ctx, i) => ctx.hd2 == null || ctx.hd2 !== ctx.hd || !(d1.adx[i] >= 25) ? null : sig(d1, i, ctx), '1h-strict', c => c);
        }
        for (const tf of TFS) {
          const d = D[tf], cx = makeCtx(D, BTC, tf, isBTC, filters, true, fngAt);
          await oppTry(tf, d, cx, (ctx, i) => { if (ctx.fng == null || ctx.fng >= CONF.fngShortMin) return null; const s0 = sig(d, i, Object.assign({}, ctx, {fng: null})); return s0 && !s0.blocked && s0.dir < 0 ? s0 : null; }, 'fear-short', c => Object.assign({}, c, {fng: null}));
        }
      }
      ok++;
    } finally { if (sym !== 'BTCUSDT') { done++; onProg(done, syms.length); } }
  });
  if (!ok) throw new Error('no candle data');
  const val = opts.validation && opts.validation.combos;
  const minScore = opts.minScore ?? 60;
  for (const s of setups) {
    const cs = coinStats[s.sym + '|' + s.tf + '|' + s.type];
    if (cs && cs.n >= 4) { const avg = cs.pnet / cs.n; if (avg > 0.2) { s.score += 5; s.parts && s.parts.push({k: 'coinHist', v: 5}); s.why.push(`Plan made ${avg.toFixed(2)}R per trade on this coin (${cs.n} trades)`); } else if (avg < -0.2) { s.score -= 10; s.parts && s.parts.push({k: 'coinWeak', v: -10}); s.why.push(`Weak on this coin: ${avg.toFixed(2)}R per trade (${cs.n} trades)`); } }
    s.score = Math.max(0, Math.min(100, s.score));
    s.id = s.sym + '|' + s.tf + '|' + s.t;
    if (val) { const v = val[s.tf + '|' + s.type]; s.valid = v ? !!v.on : false; }
    for (const k of ['entry', 'sl', 'R', 'tp1', 'tp2', 'wall', 'atr']) if (s[k] != null) s[k] = round(s[k]);
    if (s.adx != null) s.adx = Math.round(s.adx);
  }
  /* gate verdict per candidate on the last closed candle:
     REJECTED = a mandatory check failed (or execution / walk-forward validation said no);
     CONDITIONAL = every mandatory check passed but the score is below the publishing threshold;
     APPROVED = it would be published to the record and Telegram */
  // setups from earlier candles (age 1-2) are judged too: their entry window may still be open, or it has passed
  for (const s of setups) if (s.track !== 'opp' && s.age >= 1 && s.gate && !candidates.some(g => g.sym === s.sym && g.tf === s.tf && g.t === s.t))
    candidates.push(Object.assign({sym: s.sym, tf: s.tf, dir: s.dir, type: s.type, entry: s.sigClose, R: s.R, age: s.age}, s.gate, {failed: [...s.gate.failed], unavailable: [...s.gate.unavailable]}));
  const decide = g => {
    const s = setups.find(x => x.sym === g.sym && x.tf === g.tf && x.t === g.t && x.track !== 'opp');
    const v = val ? val[g.tf + '|' + g.type] : null;
    if (val && !g.checks.some(x => x.key === 'validated')) g.checks.push({layer: 'F', key: 'validated', mandatory: true, pass: !!(v && v.on), value: v && v.oos ? v.oos.avgR : null});
    if (val && !(v && v.on) && !g.failed.includes('validated')) g.failed.push('validated');
    if (s) { g.score = s.score; g.id = s.id; g.status = s.status; }
    if (g.failed.length) return 'REJECTED';
    if (g.unavailable && g.unavailable.length) return 'WAITING';            // a mandatory input is missing: never approved on a guess
    if (!s) { g.failed.push('execution'); return 'REJECTED'; }
    if (s.tradeable === false) { g.failed.push('liquidity'); return 'REJECTED'; }
    if (s.status !== 'active') return 'EXPIRED';                            // entry window passed or the trade already moved
    return s.score >= minScore ? 'APPROVED' : 'CONDITIONAL';
  };
  for (const g of candidates) {
    g.verdict = decide(g); g.mandatoryPass = g.verdict === 'APPROVED' || g.verdict === 'CONDITIONAL' || g.verdict === 'EXPIRED';
    const s = setups.find(x => x.sym === g.sym && x.tf === g.tf && x.t === g.t && x.track !== 'opp'); if (s) s.verdict = g.verdict;
    const row = rows.find(r => r.sym === g.sym); if (row && (!row.setup || g.verdict === 'APPROVED')) row.setup = {tf: g.tf, dir: g.dir, verdict: g.verdict, rr: g.tpR};
  }
  // opportunity setups get their own verdict from their gate checks (the validation and sentiment checks are what
  // this track deliberately does without; everything else, liquidity, slippage, room and data quality, still applies)
  for (const s of setups) if (s.track === 'opp') {
    const g = s.gate; s.valid = false;
    s.verdict = !g ? 'WAITING' : g.failed.length ? 'REJECTED' : g.unavailable.length ? 'WAITING' : s.status === 'active' ? 'APPROVED' : 'EXPIRED';
  }
  return {
    t: Date.now(), market, syms, setups, blocked, candidates, rows, stats, coins: ok, btc, prices, chg, filters, minScore,
    sentiment: opts.fng && opts.fng.length ? {fng: +opts.fng[opts.fng.length - 1][1], at: +opts.fng[opts.fng.length - 1][0], used: fngAt(Date.now()), longMax: CONF.fngLongMax, shortMin: CONF.fngShortMin} : null,
    marketRegime, maxCostR,
    liquidity: {verified: liquidityVerified, requireLiveBook, minQuoteVolumeUsd, maxSpreadBps, excludedSymbols: [...excludedSymbols]},
    data: opts.keepData ? data : undefined
  };
}

/* ---------- funding rate + open interest (Bitget USDT-M futures) ----------
   get(path) as above. Not used to block: a crowded side lowers the score and shows a warning. */
async function applyDerivs(scan, get) {
  const pi = await get('/fapi/v1/premiumIndex'), fund = {};
  for (const x of pi) fund[x.symbol] = +x.lastFundingRate;
  let info = []; try { info = await get('/fapi/v1/fundingInfo'); } catch (e) {}
  const iv = {}; for (const x of info) iv[x.symbol] = +x.fundingIntervalHours;
  for (const r of scan.rows || []) { const f = fund[r.sym]; r.funding = f == null ? null : f; r.fundH = iv[r.sym] || 8; r.funding8 = f == null ? null : f * 8 / (iv[r.sym] || 8); }
  for (const g of scan.candidates || []) {
    if (g.checks.some(x => x.key === 'funding')) continue;   // carried from an earlier run: already checked
    const f = fund[g.sym]; if (f == null) { g.checks.push({layer: 'E', key: 'funding', mandatory: false, pass: null, value: 'n/a'}); continue; }
    const f8 = f * 8 / (iv[g.sym] || 8);
    g.checks.push({layer: 'E', key: 'funding', mandatory: false, pass: !(f8 * g.dir > CONF.fundHigh), value: f}); g.optionalTotal++; if (!(f8 * g.dir > CONF.fundHigh)) g.optionalPass++;
  }
  const syms = [...new Set(scan.setups.filter(s => s.status === 'active').map(s => s.sym))], oi = {};
  await pool(syms, 4, async sym => { const h = await get(`/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=25`); if (h && h.length > 1) oi[sym] = (+h[h.length - 1].sumOpenInterest / +h[0].sumOpenInterest - 1) * 100; });
  for (const s of scan.setups) {
    const f = fund[s.sym]; if (f == null) continue;
    const f8 = f * 8 / (iv[s.sym] || 8); s.funding = f; s.oiChg = oi[s.sym] != null ? +oi[s.sym].toFixed(1) : null;
    if (f8 * s.dir > CONF.fundHigh) { s.score -= 10; s.parts && s.parts.push({k: 'crowd', v: -10}); s.warn.push({k: 'crowd', v: f}); if (s.oiChg != null && s.oiChg > CONF.oiJump) { s.score -= 5; s.parts && s.parts.push({k: 'oiJump', v: -5}); s.warn.push({k: 'oi', v: s.oiChg}); } }
    else if (f8 * s.dir < -CONF.fundHigh) { s.score += 5; s.parts && s.parts.push({k: 'fundFavour', v: 5}); s.why.push('Funding favours this side: the crowd is on the other side'); }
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

/* ---------- track record groups and statistics (one formula for every page) ----------
   core: the V3 rule on Bitget futures · opp: the labelled opportunity track · old: everything before the switch */
const V3_START = 1797067139000;   // 12 Dec 2026, commit 4c4a5ac
const recordGroup = r => r.rec < V3_START ? 'old' : r.track === 'opp' ? 'opp' : 'core';
const isRunning = r => r.status === 'open' || r.status === 'tp1';
/* plan results in closing order. A win is any trade closed above 0R after costs; void trades have no result. */
function recordStats(records) {
  const rs = records.filter(r => r.r != null && !isRunning(r) && r.status !== 'void').sort((a, b) => (a.closedAt || a.rec) - (b.closedAt || b.rec));
  let gp = 0, gl = 0, cum = 0, peak = 0, dd = 0, run = 0, worst = 0, wins = 0;
  for (const r of rs) {
    if (r.r > 0) { gp += r.r; wins++; } else gl -= r.r;
    cum += r.r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum);
    run = r.status === 'loss' ? run + 1 : 0; worst = Math.max(worst, run);
  }
  return {n: rs.length, open: records.filter(isRunning).length, win: rs.length ? wins / rs.length : null, avg: rs.length ? cum / rs.length : null, tot: cum, pf: gl ? gp / gl : null, dd, worst};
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
  const P1 = (tp1 - entry) * dir / risk, RR = (tp2 - entry) * dir / risk;   // levels in R (older records used 1.5R)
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
      else if (tp2Hit) state.full = {res: 'W', r: +(RR - cost).toFixed(3), at: closeAt};
    }
    if (!state.plan) {
      if (!state.part) {
        if (stopHit) state.plan = {status: 'loss', r: +(-1 - cost).toFixed(3), at: closeAt};
        else if (!(beHit && (tp1Hit || tp2Hit)) && tp1Hit) {
          state.part = true;
          if (tp2Hit) state.plan = {status: 'win', r: +(CONF.partialPct * P1 + (1 - CONF.partialPct) * RR - cost).toFixed(3), at: closeAt};
        }
      } else if (beHit) {
        state.plan = {status: 'be', r: +(CONF.partialPct * P1 - cost).toFixed(3), at: closeAt};
      } else if (tp2Hit) {
        state.plan = {status: 'win', r: +(CONF.partialPct * P1 + (1 - CONF.partialPct) * RR - cost).toFixed(3), at: closeAt};
      }
    }
    state.lastCloseAt = closeAt; state.lastPrice = close;
    if (closeAt >= expiresAt) {
      const moveR = (close - entry) * dir / risk;
      if (!state.full) state.full = {res: 'E', r: +(moveR - cost).toFixed(3), at: closeAt};
      if (!state.plan) {
        const gross = state.part ? CONF.partialPct * P1 + (1 - CONF.partialPct) * moveR : moveR;
        state.plan = {status: 'expired', r: +(gross - cost).toFixed(3), at: closeAt};
      }
    }
    if (state.plan && state.full) break;
  }
  return {state, part: !!state.part, plan: state.plan, full: state.full};
}

return {CONF, TF, TFS, LOAD_TFS, BASE, TREND, STABLE, PATHS, ema, sma, rsi, atr, macdH, adx, sizePosition, swingTarget, gateCheck, bookStats, marketMood, prep, mapDir, regime, fngLookup, parseFng, FNG_URL, structure, sweep, retest, sig, execute, simulate, backtest, addStat, costR, makeCtx, universe, scanMarket, applyDerivs, applyNews, parseFF, resolveRecord, resolveIntrabarRecord, V3_START, recordGroup, recordStats, pool};
});
