/* Crypto Academy Telugu · SMC engine (15M execution, 1H context, 4H direction)
   Browser: window.CATSmc (needs engine.js and analysis.js first). Node: require(...)(E, A).

   One engine for the live scan, the website and the backtest: run() walks the closed 15M candles once, in time order,
   and is the only place where setups are created, confirmed or rejected.
   No look-ahead: a swing exists from the close of its last right-side candle, a 1H / 4H reading from the close of that
   candle, a fair value gap from the close of its third candle. A confirmed setup is entered at the NEXT 15M open.
   Indicators come from engine.js, swings and breaks of structure from analysis.js.
   Liquidity levels are INFERRED from past highs and lows; no real stop orders are observed.

   Analysis only. Nothing here can place an order. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.CATSmc = factory(root.CATEngine, root.CATAnalysis);
})(typeof self !== 'undefined' ? self : this, function (E, A) {
'use strict';

const SAFETY = Object.freeze({signal_approved: false, execution_enabled: false, automatic_order_execution: 'disabled'});
const M15 = 9e5, H1 = 36e5, H4 = 144e5, DAY = 864e5;

/* ---------- starting parameters (engineering choices, not proven optima) ---------- */
const CONF = {
  // swings: left = right = k candles. Internal structure uses k, external swings kExt
  k: 3, kExt: 10,
  breakAtr: 0.05,            // a break of structure must close this many ATR beyond the swing
  // liquidity
  eqAtr: 0.10,               // equal highs / lows: within 0.10 ATR (never less than 2 ticks)
  levelMaxAge: 672,          // 15M candles a swing level stays usable (7 days)
  sweepAtr: 0.05,            // the wick must go at least this far beyond the level
  sweepKinds: ['PW', 'PD', 'EQ', 'H1', 'EXT'],   // previous week / day, equal, 1H swing, external 15M swing
  // displacement
  dispBody: 1.2, dispRange: 1.0, dispClose: 0.7, dispLook: 20, dispLeg: 3,
  // zones
  fvgAtr: 0.15, obLook: 10,
  // sequence limits in 15M candles
  mssWait: 24, retestWait: 48, confirmWait: 6, nearAtr: 0.10,
  // confirmations
  rsiLong: 45, rsiShort: 55, rvolMin: 1.0, rvolStrong: 1.2,
  // candle shapes
  wickBody: 2, wickShare: 0.5, bodyShare: 0.6,
  // entry, stop, targets
  chaseAtr: 0.3, stopAtr: 0.15, minStopTicks: 10, minStopPct: 0, maxStopPct: 4, maxStopAtr: 6,
  pullTargets: true,          // targets stop in front of a strong opposing level
  targets: [1, 2, 3], alloc: [0.2, 0.3, 0.5], strongKinds: ['PW', 'PD', 'EQ'], frontR: 0.05, beAfterTp1: true, hold: 288,
  // net reward : risk. 'weighted' = all targets with their allocation; 'final' = the last target only
  minNetRR: 2, rrBasis: 'weighted', maxCostR: E.CONF.maxCostR,
  // costs in % of notional. Taker fills pay fee + half the spread + slippage; targets are limit orders (maker)
  takerPct: 0.06, makerPct: 0.02, spreadPct: 0.01, slipPct: 0.03, fundEstPct: 0.01,
  adxTrend: A.PARAMS.adxTrend, volHigh: 1.8, volLow: 0.6,
  minScore: 75,
  weights: {htf: 15, sweep: 20, mss: 20, displacement: 10, zone: 15, pd: 10, rvol: 5, rsi: 5},
  // parts that can be switched off for the model comparison and the ablation test
  use: {htf: true, ctx: true, sweep: true, mss: true, displacement: true, fvg: true, ob: true, pd: true, rvol: true, rsi: true, candle: true, rr: true,
    btc: false,                                  // BTC's own 4H direction must agree
    macd: false, vwap: false, bb: false}   // optional modules, off: each is measured on its own in the ablation test
};
const RISK = {riskPct: 0.5, maxRiskPct: 1, maxOpen: 3, maxSameDir: 2, dailyLossR: 3, maxLev: 5, mmr: 0.01};
/* deep-merged settings: conf({use: {htf: false}}) */
function conf(o = {}) { return Object.assign({}, CONF, o, {use: Object.assign({}, CONF.use, o.use), weights: Object.assign({}, CONF.weights, o.weights)}); }

/* the rules used for live signals (docs/strategy/SMC15.md): equal highs / lows swept, BTC's 4H direction agrees,
   structure break with displacement, zone retest, 15M candle; stop of at least 1%; half closed at 1R, half at 2R */
const LIVE_SET = {sweepKinds: ['EQ'], minStopPct: 1, targets: [1, 2], alloc: [0.5, 0.5], pullTargets: false, minScore: 0,
  use: {btc: true, htf: false, ctx: false, pd: false, rsi: false, rvol: false, rr: false}};
const live = (o = {}) => conf(Object.assign({}, LIVE_SET, o, {use: Object.assign({}, LIVE_SET.use, o.use)}));

/* ---------- data checks: any problem means NO_TRADE, nothing is repaired or filled in ---------- */
function validate(rows, ms, opt = {}) {
  const bad = [];
  if (!Array.isArray(rows) || rows.length < (opt.min || 1)) return [{code: 'TOO_FEW', n: rows ? rows.length : 0}];
  let gaps = 0, dup = 0, ohlc = 0, vol = 0, step = 0;
  for (let i = 0; i < rows.length; i++) {
    const [t, o, h, l, c, v] = rows[i].map(Number);
    if (![t, o, h, l, c].every(Number.isFinite) || !(l > 0) || h < Math.max(o, c, l) || l > Math.min(o, c)) ohlc++;
    if (!Number.isFinite(v) || v < 0) vol++;
    if (t % ms) step++;
    if (i) { const dt = t - +rows[i - 1][0]; if (dt <= 0) dup++; else if (dt > ms) gaps++; }
  }
  if (ohlc) bad.push({code: 'OHLC', n: ohlc}); if (vol) bad.push({code: 'VOLUME', n: vol}); if (step) bad.push({code: 'TIMESTAMP', n: step});
  if (dup) bad.push({code: 'DUPLICATE', n: dup}); if (gaps) bad.push({code: 'GAP', n: gaps});
  if (opt.now != null) { const end = +rows[rows.length - 1][0] + ms; if (end > opt.now) bad.push({code: 'NOT_CLOSED', n: 1}); else if (opt.now - end > 2 * ms) bad.push({code: 'STALE', n: Math.floor((opt.now - end) / ms)}); }
  return bad;
}
const closedRows = (rows, ms, now) => rows.filter(r => +r[0] + ms <= now);

/* bigger candles from smaller ones; only complete buckets are returned */
function aggregate(rows, ms, base = M15, offset = 0) {
  const out = [], need = ms / base; let cur = null, n = 0;
  for (const r of rows) {
    const b = Math.floor((+r[0] - offset) / ms) * ms + offset;
    if (!cur || cur[0] !== b) { if (cur && n === need) out.push(cur); cur = [b, +r[1], +r[2], +r[3], +r[4], +r[5]]; n = 1; }
    else { cur[2] = Math.max(cur[2], +r[2]); cur[3] = Math.min(cur[3], +r[3]); cur[4] = +r[4]; cur[5] += +r[5]; n++; }
  }
  if (cur && n === need) out.push(cur);
  return out;
}

const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 : NaN; };
function indicators(rows, ms) {
  const d = A.cols(rows); d.ms = ms; d.ct = d.t.map(t => t + ms - 1);
  d.e20 = E.ema(d.c, 20); d.e50 = E.ema(d.c, 50); d.e200 = E.ema(d.c, 200); d.r = E.rsi(d.c); d.a = E.atr(d.h, d.l, d.c); d.di = {plus: [], minus: []}; d.adx = E.adx(d.h, d.l, d.c, 14, d.di);
  const vs = E.sma(d.v, 20); d.rv = d.v.map((v, i) => i && vs[i - 1] > 0 ? v / vs[i - 1] : NaN);   // current candle vs the 20 before it
  return d;
}
/* optional modules: MACD(12,26,9) histogram, VWAP since 00:00 UTC, Bollinger(20,2). Each returns the side it supports */
function optional(d) {
  if (d.opt) return d.opt;
  const mh = E.macdH(d.c), mid = E.sma(d.c, 20), vw = []; let day = null, pv = 0, v = 0;
  for (let i = 0; i < d.n; i++) { const q = Math.floor(d.t[i] / DAY); if (q !== day) { day = q; pv = v = 0; } pv += (d.h[i] + d.l[i] + d.c[i]) / 3 * d.v[i]; v += d.v[i]; vw.push(v > 0 ? pv / v : NaN); }
  const band = i => { if (!(mid[i] > 0)) return null; let s = 0; for (let q = i - 19; q <= i; q++) s += (d.c[q] - mid[i]) ** 2; const sd = Math.sqrt(s / 20); return {mid: mid[i], upper: mid[i] + 2 * sd, lower: mid[i] - 2 * sd}; };
  return d.opt = {mh, vw, band, macd: i => Math.sign(mh[i]) || 0, vwap: i => Math.sign(d.c[i] - vw[i]) || 0, bb: i => Math.sign(d.c[i] - mid[i]) || 0};
}
/* inducement: after the break, an internal swing formed between price and the zone and was taken out before the zone was
   reached. Supporting evidence only: it is shown, never scored and never required */
function inducement(d, s, i, zone) {
  const dir = s.dir, sw = d.st.swings, edge = dir > 0 ? zone.top : zone.bottom; let a = 0, b = sw.length; while (a < b) { const m = (a + b) >> 1; if (sw[m].confirmedAt < i) a = m + 1; else b = m; }
  for (let q = a - 1; q >= 0 && sw[q].i > s.i1; q--) if (sw[q].type === (dir > 0 ? 'L' : 'H') && (sw[q].price - edge) * dir > 0) for (let k = sw[q].confirmedAt + 1; k <= i; k++) if (((dir > 0 ? d.l[k] : d.h[k]) - sw[q].price) * dir < 0) return {price: sw[q].price, t: d.t[sw[q].i]};
  return null;
}
/* trend after every candle, from the break events */
function trendSeries(n, events) { const r = new Int8Array(n); let e = 0, t = 0; for (let i = 0; i < n; i++) { while (e < events.length && events[e].i <= i) t = events[e++].dir; r[i] = t; } return r; }
/* index of the last candle of H that had closed when candle i of d closed */
function mapClosed(d, H) { const r = new Int32Array(d.n).fill(-1); for (let i = 0, j = -1; i < d.n; i++) { while (j + 1 < H.n && H.ct[j + 1] <= d.ct[i]) j++; r[i] = j; } return r; }

/* ---------- futures leverage from the stop, never from the wanted profit ----------
   Highest whole leverage (up to cap) at which an isolated position is liquidated at least `room` times as far away as the
   stop. mmr: maintenance margin rate as a fraction. Leverage changes the margin, not the loss at the stop. */
function leverage(entry, sl, o = {}) {
  const {mmr = RISK.mmr, cap = RISK.maxLev, room = 2} = o, dir = sl < entry ? 1 : -1, stop = Math.abs(entry - sl) / entry;
  const liq = L => dir > 0 ? entry * (1 - 1 / L) / (1 - mmr) : entry * (1 + 1 / L) / (1 + mmr);
  let L = Math.max(1, Math.floor(cap)); while (L > 1 && Math.abs(liq(L) - entry) / entry < room * stop) L--;
  return {lev: L, liq: liq(L), stopPct: stop * 100, liqPct: Math.abs(liq(L) - entry) / entry * 100, marginLossPct: stop * L * 100};
}

/* ---------- candle shapes on closed candles (dir 1 bullish, -1 bearish) ---------- */
function pattern(d, i, dir, C = CONF) {
  if (i < 2) return null;
  const o = d.o[i], c = d.c[i], h = d.h[i], l = d.l[i], rg = h - l; if (!(rg > 0)) return null;
  const body = Math.abs(c - o), po = d.o[i - 1], pc = d.c[i - 1], pb = Math.abs(pc - po), up = (c - o) * dir > 0;
  const wick = dir > 0 ? Math.min(o, c) - l : h - Math.max(o, c), other = dir > 0 ? h - Math.max(o, c) : Math.min(o, c) - l, pos = dir > 0 ? (c - l) / rg : (h - c) / rg;
  if (up && (pc - po) * dir < 0 && pb > 0 && (c - po) * dir >= 0 && (o - pc) * dir <= 0 && body > pb) return dir > 0 ? 'Bullish engulfing' : 'Bearish engulfing';
  const a = 2, ao = d.o[i - a], ac = d.c[i - a], ab = Math.abs(ac - ao), ar = d.h[i - a] - d.l[i - a];
  if (up && (ac - ao) * dir < 0 && ar > 0 && ab / ar >= 0.5 && pb <= 0.4 * ab && (c - (ao + ac) / 2) * dir > 0) return dir > 0 ? 'Morning star' : 'Evening star';
  if (body > 0 && wick >= C.wickBody * body && other <= body && pos >= 0.6) return dir > 0 ? 'Hammer' : 'Shooting star';
  if (wick / rg >= C.wickShare && pos >= 0.6) return dir > 0 ? 'Bullish rejection' : 'Bearish rejection';
  if (up && body / rg >= C.bodyShare && pos >= C.dispClose) return dir > 0 ? 'Bullish momentum close' : 'Bearish momentum close';
  return null;
}

/* ---------- displacement: large body vs the median of the 20 before, enough range vs ATR, close near the extreme ---------- */
function displacement(d, i, C = CONF) {
  if (i < C.dispLook || !(d.a[i - 1] > 0)) return null;
  const b = d.c[i] - d.o[i], dir = b > 0 ? 1 : b < 0 ? -1 : 0, rg = d.h[i] - d.l[i]; if (!dir || !(rg > 0)) return null;
  const bodies = []; for (let q = i - C.dispLook; q < i; q++) bodies.push(Math.abs(d.c[q] - d.o[q]));
  const m = median(bodies), rel = m > 0 ? Math.abs(b) / m : Infinity, atrX = rg / d.a[i - 1], pos = dir > 0 ? (d.c[i] - d.l[i]) / rg : (d.h[i] - d.c[i]) / rg;
  return rel > C.dispBody && atrX >= C.dispRange && pos >= C.dispClose ? {i, dir, body: Math.abs(b), range: rg, rel, atrX} : null;
}

/* ---------- 4H direction and market regime at 4H candle j ---------- */
function htfBias(F, j) {
  if (j < 0 || !Number.isFinite(F.e200[j])) return 0;
  const up = F.c[j] > F.e50[j] && F.e50[j] > F.e200[j], dn = F.c[j] < F.e50[j] && F.e50[j] < F.e200[j];
  return up && F.tr[j] > 0 ? 1 : dn && F.tr[j] < 0 ? -1 : 0;
}
function ctxDir(H, j) { return j < 0 || !Number.isFinite(H.e50[j]) ? 0 : H.e20[j] > H.e50[j] ? 1 : H.e20[j] < H.e50[j] ? -1 : 0; }
function marketRegime(F, j, C = CONF) {
  if (j < 0 || !Number.isFinite(F.e200[j]) || !Number.isFinite(F.adx[j]) || !(F.vr[j] > 0)) return 'UNKNOWN';
  if (F.vr[j] >= C.volHigh) return 'HIGH_VOLATILITY'; if (F.vr[j] <= C.volLow) return 'LOW_VOLATILITY';
  const b = htfBias(F, j); if (F.adx[j] < C.adxTrend) return 'RANGING';
  return b > 0 ? 'TRENDING_BULLISH' : b < 0 ? 'TRENDING_BEARISH' : 'MIXED';
}

/* ---------- everything that is known per candle, computed once per coin ----------
   btc: the prepare() result of BTC, for its 4H direction (use.btc); left out for BTC itself
   rows: closed candles {m15, h1, h4}; h1 / h4 may be left out and are then built from the 15M candles */
function prepare(rows, C = CONF, tick = 0, btc = null) {
  const d = indicators(rows.m15, M15), H = indicators(rows.h1 || aggregate(rows.m15, H1), H1), F = indicators(rows.h4 || aggregate(rows.m15, H4), H4);
  for (const x of [H, F]) { x.st = A.structure(x, C.k, i => C.breakAtr * x.a[i]); x.tr = trendSeries(x.n, x.st.events); }
  const ap = F.a.map((a, i) => a / F.c[i]);   // ATR% against its median of the last 90 4H candles
  F.vr = ap.map((v, i) => i >= 104 ? v / median(ap.slice(i - 90, i)) : NaN);
  d.st = A.structure(d, C.k, i => C.breakAtr * d.a[i]); d.tr = trendSeries(d.n, d.st.events); d.ev = new Map(); for (const e of d.st.events) d.ev.set(e.i + (e.dir > 0 ? 0.5 : 0), e);
  d.ext = A.swings(d, C.kExt); d.ih = mapClosed(d, H); d.if = mapClosed(d, F); d.disp = d.c.map((_, i) => displacement(d, i, C));
  d.levels = liquidity(d, H, C, tick);
  const P = {d, H, F, tick}, B = btc || P; P.btc = i => { const x = B.F, t = d.ct[i]; let lo = 0, hi = x.n - 1, j = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (x.ct[m] <= t) { j = m; lo = m + 1; } else hi = m - 1; } return htfBias(x, j); };
  return P;
}

/* ---------- liquidity levels with the candle from which each one is known ---------- */
function liquidity(d, H, C, tick) {
  const out = [], at = t => { let lo = 0, hi = d.n; while (lo < hi) { const m = (lo + hi) >> 1; if (d.ct[m] < t) lo = m + 1; else hi = m; } return lo; };   // first 15M candle closing at or after t
  const add = (kind, type, price, t, from, touches = 1) => out.push({kind, side: type === 'H' ? 1 : -1, price, t, from, touches, status: 'untouched'});
  for (const s of d.ext) add('EXT', s.type, s.price, s.t, s.confirmedAt);
  for (const s of A.swings(H, C.k)) add('H1', s.type, s.price, s.t, at(H.ct[s.confirmedAt]));
  const sw = d.st.swings;
  for (const type of ['H', 'L']) {
    const l = sw.filter(x => x.type === type);
    for (let b = 1; b < l.length; b++) {
      const x = l[b], tol = Math.max(C.eqAtr * d.a[x.confirmedAt], 2 * tick), eq = [];
      for (let a = b - 1; a >= 0 && x.i - l[a].i <= 192; a--) if (Math.abs(l[a].price - x.price) <= tol) eq.push(l[a]);
      if (eq.length) { const p = [x, ...eq].map(q => q.price); add('EQ', type, type === 'H' ? Math.max(...p) : Math.min(...p), x.t, x.confirmedAt, p.length); }
    }
  }
  const rows = d.t.map((t, i) => [t, d.o[i], d.h[i], d.l[i], d.c[i], d.v[i]]);
  for (const [kind, ms, off] of [['PD', DAY, 0], ['PW', 7 * DAY, 4 * DAY]]) for (const r of aggregate(rows, ms, M15, off)) { const from = at(r[0] + ms - 1); add(kind, 'H', r[2], r[0], from); add(kind, 'L', r[3], r[0], from); }
  return out.sort((a, b) => a.from - b.from);
}

/* ---------- fair value gap ending at candle i (known when candle i has closed) ---------- */
function gapAt(d, i, dir, C = CONF) {
  if (i < 2 || !(d.a[i] > 0)) return null;
  const bottom = dir > 0 ? d.h[i - 2] : d.h[i], top = dir > 0 ? d.l[i] : d.l[i - 2];
  return top - bottom >= C.fvgAtr * d.a[i] && top > bottom ? {kind: 'FVG', dir, top, bottom, i, t: d.t[i - 1], known: i, fill: 0, status: 'FRESH'} : null;
}
/* last opposite candle before the displacement candle: low..open (bullish), open..high (bearish) */
function orderBlock(d, di, dir, known, C = CONF) {
  for (let q = di - 1; q >= Math.max(0, di - C.obLook); q--) if ((d.c[q] - d.o[q]) * dir < 0)
    return {kind: 'OB', dir, top: dir > 0 ? d.o[q] : d.h[q], bottom: dir > 0 ? d.l[q] : d.o[q], i: q, t: d.t[q], known, fill: 0, status: 'FRESH'};
  return null;
}

/* ---------- 1H dealing range: last confirmed swing high and low known at 1H candle j ---------- */
function rangeAt(H, j) {
  let hi = null, lo = null; const s = H.st.swings;
  let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m].confirmedAt <= j) a = m + 1; else b = m; }
  for (let q = a - 1; q >= 0 && !(hi && lo); q--) { if (s[q].type === 'H') hi = hi || s[q]; else lo = lo || s[q]; }
  return hi && lo && hi.price > lo.price ? {high: hi.price, low: lo.price, eq: (hi.price + lo.price) / 2, tHigh: hi.t, tLow: lo.t} : null;
}

/* ---------- costs (estimates) in % of notional ---------- */
const takerCost = (C, f = 1, s = 1) => (C.takerPct * f + (C.spreadPct / 2 + C.slipPct) * s) / 100, makerCost = (C, f = 1) => C.makerPct * f / 100;
/* net result per unit of price risk. legs: [[R multiple, share], ...] */
function netRR(entry, sl, legs, C = CONF, basis = C.rrBasis) {
  const R = Math.abs(entry - sl), tk = takerCost(C), mk = makerCost(C), use = basis === 'final' ? [[legs[legs.length - 1][0], 1]] : legs;
  const gross = use.reduce((a, [r, w]) => a + r * w, 0), win = use.reduce((a, [r, w]) => a + w * (r - (entry * tk + entry * mk) / R), 0), loss = 1 + 2 * entry * tk / R;
  return {gross, netProfitR: win, netLossR: loss, net: win / loss, costWinR: gross - win, costLossR: loss - 1};
}
/* target ladder: 1R / 2R / 3R, pulled in front of a strong opposing level that stands before a target */
function ladder(entry, R, dir, walls, C = CONF) {
  const w = walls.map(x => (x.price - entry) * dir / R).filter(r => r > 0).sort((a, b) => a - b)[0], legs = [];
  let wall = null;
  for (let q = 0; q < C.targets.length; q++) {
    let r = C.targets[q]; if (w != null && r > w - C.frontR) { r = w - C.frontR; wall = w; }
    const last = legs[legs.length - 1]; if (last && r - last[0] < 0.25) last[1] += C.alloc[q]; else legs.push([r, C.alloc[q]]);
  }
  return {legs, wall};
}

/* ---------- the walk ----------
   One setup per direction at a time. Stages: LIQUIDITY_SWEPT → MSS_CONFIRMED → WAITING_FOR_RETEST → CONFIRMED →
   ENTRY_TRIGGERED, or INVALIDATED / EXPIRED / CANCELLED / NO_TRADE with the reason. Every change is logged with its time.
   Returns {setups, rejects, live}: live = the open setup of each direction and the levels still standing at the end. */
function run(P, C = CONF, opt = {}) {
  const {d, H, F} = P, U = C.use, from = Math.max(opt.from || 0, 60), out = [], rejects = {}, act = {1: null, '-1': null}, L = P.d.levels;
  const lv = {1: [], '-1': []}, seen = new Set(); let li = 0; const sweeps = [];
  const log = (s, status, i, reason = null, extra) => { s.status = status; s.log.push(Object.assign({status, t: d.ct[i], reason}, extra)); };
  const end = (s, status, i, reason) => { log(s, status, i, reason); rejects[reason] = (rejects[reason] || 0) + 1; s.done = true; act[s.dir] = null; if (opt.keepAll) out.push(s); };
  for (let i = 0; i < d.n; i++) {
    const atr = d.a[i];
    /* 1. levels: a level is tested only by candles after the one that made it known */
    const swept = {1: [], '-1': []};
    for (const side of [1, -1]) {
      const list = lv[side]; let w = 0;
      for (let q = 0; q < list.length; q++) {
        const x = list[q], ext = side > 0 ? d.h[i] : d.l[i];
        if ((d.c[i] - x.price) * side > 0) { x.status = 'taken'; x.at = d.ct[i]; continue; }
        if (x.kind !== 'PD' && x.kind !== 'PW' && i - x.from > C.levelMaxAge) continue;
        if ((ext - x.price) * side > 0 && atr > 0) {
          if ((ext - x.price) * side >= Math.max(C.sweepAtr * atr, P.tick) && d.c[i] !== x.price) { x.status = 'swept'; x.at = d.ct[i]; swept[side].push(x); continue; }
          x.touches++;
        }
        list[w++] = x;
      }
      list.length = w;
    }
    while (li < L.length && L[li].from <= i) { const x = Object.assign({}, L[li++]); if (x.kind === 'PD' || x.kind === 'PW') { const list = lv[x.side], q = list.findIndex(y => y.kind === x.kind); if (q >= 0) list.splice(q, 1); } lv[x.side].push(x); }
    if (i < from || !(atr > 0)) continue;
    const jf = d.if[i], jh = d.ih[i], bias = htfBias(F, jf);

    for (const dir of [1, -1]) {
      let s = act[dir];
      const hit = swept[-dir].filter(x => C.sweepKinds.includes(x.kind)).sort((a, b) => C.sweepKinds.indexOf(a.kind) - C.sweepKinds.indexOf(b.kind));
      if (hit.length && opt.sweeps) sweeps.push({t: d.ct[i], dir, level: hit[0].price, kind: hit[0].kind, extreme: dir > 0 ? d.l[i] : d.h[i], reclaim: d.c[i]});
      /* 2. a sweep opens a setup (or replaces one that has no structure break yet) */
      const ev = d.ev.get(i + (dir > 0 ? 0.5 : 0)), dp = d.disp[i];
      const start = U.sweep ? hit.length > 0 : U.mss ? !!ev : !!(dp && dp.dir === dir);
      if (start && (!s || s.stage === 1) && (!U.htf || bias === dir)) {
        const x = hit[0]; if (s) end(s, 'CANCELLED', i, 'newer_sweep');
        let ext = dir > 0 ? d.l[i] : d.h[i];
        if (!U.sweep) for (let q = Math.max(0, i - C.mssWait); q < i; q++) ext = dir > 0 ? Math.min(ext, d.l[q]) : Math.max(ext, d.h[q]);
        s = act[dir] = {dir, stage: 1, i0: i, t0: d.ct[i], level: x ? x.price : null, levelKind: x ? x.kind : null, levelT: x ? x.t : null, touches: x ? x.touches : 0, sweepHigh: d.h[i], sweepLow: d.l[i], reclaim: d.c[i], ext, zones: [], log: [], trBefore: d.tr[i - 1]};
        log(s, 'LIQUIDITY_SWEPT', i, U.sweep ? 'sweep' : 'no_sweep_variant');
      }
      if (!s) continue;
      /* 3. the setup dies when a candle closes beyond the sweep extreme; a deeper wick moves the extreme */
      if (i > s.i0) {
        if ((d.c[i] - s.ext) * dir < 0) { end(s, 'INVALIDATED', i, 'closed_beyond_sweep'); continue; }
        s.ext = dir > 0 ? Math.min(s.ext, d.l[i]) : Math.max(s.ext, d.h[i]);
      }
      /* 4. structure break with displacement */
      if (s.stage === 1) {
        if (i - s.i0 > C.mssWait) { end(s, 'EXPIRED', i, 'no_mss'); continue; }
        let dq = null; for (let q = i; q >= Math.max(s.i0 - (U.sweep ? 0 : C.dispLeg), i - C.dispLeg); q--) if (d.disp[q] && d.disp[q].dir === dir) { dq = d.disp[q]; break; }
        const broke = U.mss ? ev : dq || !U.displacement;
        if (!broke) continue;
        if (U.displacement && !dq) { rejects.break_without_displacement = (rejects.break_without_displacement || 0) + 1; continue; }
        s.stage = 2; s.i1 = i; s.disp = dq; const di = dq ? dq.i : i; s.di = di;
        const e = U.mss ? ev : null; s.brk = e ? {level: e.level, t: d.ct[i], bos: e.was !== -dir, choch: e.was === -dir && e.label === (dir > 0 ? 'LH' : 'HL'), mss: e.was === -dir && !!dq} : null;
        log(s, 'MSS_CONFIRMED', i, s.brk ? s.brk.mss ? 'mss' : 'bos' : 'no_break_variant');
        if (U.fvg) for (let q = Math.max(s.i0, di - 1, 2); q <= i; q++) { const g = gapAt(d, q, dir, C); if (g) s.zones.push(g); }
        if (U.ob) { const z = orderBlock(d, di, dir, i, C); if (z) s.zones.push(z); }
        if (s.zones.length) log(s, 'WAITING_FOR_RETEST', i, 'zone');
        continue;
      }
      /* 5. the gap whose third candle closes right after the break belongs to the same move */
      const age = i - s.i1, old = s.zones.length;
      if (U.fvg && age === 1) { const g = gapAt(d, i, dir, C); if (g) { if (!old) log(s, 'WAITING_FOR_RETEST', i, 'zone'); s.zones.push(g); } }
      if (!s.zones.length) { if (age >= 1) end(s, 'NO_TRADE', i, 'no_zone'); continue; }
      if (age > C.retestWait) { end(s, 'EXPIRED', i, 'no_retest'); continue; }
      /* 6. retest of a fresh zone, then a confirmation candle within confirmWait candles of the first touch */
      const near = C.nearAtr * atr, live = [];
      for (const z of s.zones) {
        if (z.status === 'INVALIDATED' || z.status === 'SPENT' || z.known >= i) continue;
        const edge = dir > 0 ? z.top : z.bottom, far = dir > 0 ? z.bottom : z.top, adv = dir > 0 ? d.l[i] : d.h[i];
        z.fill = Math.max(z.fill, Math.min(1, Math.max(0, (edge - adv) * dir / (z.top - z.bottom || 1))));
        if ((d.c[i] - far) * dir < 0) { z.status = 'INVALIDATED'; continue; }
        if (z.fill > 0) z.status = z.fill >= 1 ? 'FULL' : 'PARTIAL';
        if ((adv - edge) * dir <= near && z.first == null) { z.first = i; z.firstT = d.ct[i]; }
        if (z.first != null) { if (i - z.first > C.confirmWait) { z.status = 'SPENT'; continue; } if ((adv - edge) * dir <= near) live.push(z); }
      }
      if (s.zones.every(z => z.status === 'INVALIDATED' || z.status === 'SPENT') && age > 1) { end(s, 'INVALIDATED', i, 'zones_used'); continue; }
      if (!live.length) continue;
      const pat = pattern(d, i, dir, C); if (U.candle ? !pat : (d.c[i] - d.o[i]) * dir <= 0) { s.last = 'no_candle'; continue; }
      const res = evaluate(P, s, i, live, pat, bias, lv, C);
      if (res.fail) { s.last = res.fail; rejects[res.fail] = (rejects[res.fail] || 0) + 1; continue; }
      /* 7. confirmed: entered at the next open unless that open ran away or is already past the stop */
      Object.assign(s, res, {stage: 5, i2: i, tc: d.ct[i], pattern: pat}); log(s, 'CONFIRMED', i, pat || 'close');
      act[dir] = null; s.done = true; out.push(s);
      if (i + 1 < d.n) {
        const e = d.o[i + 1], move = (e - d.c[i]) * dir;
        if (move > C.chaseAtr * atr) { log(s, 'CANCELLED', i + 1, 'chase'); s.log[s.log.length - 1].t = d.t[i + 1]; rejects.chase = (rejects.chase || 0) + 1; }
        else if ((e - s.sl) * dir <= 0) { log(s, 'CANCELLED', i + 1, 'gap_through_stop'); s.log[s.log.length - 1].t = d.t[i + 1]; }
        else { s.entry = e; s.k0 = i + 1; s.R = Math.abs(e - s.sl); s.tps = s.legs.map(([r, w]) => [s.plan + dir * r * s.planR, w]); log(s, 'ENTRY_TRIGGERED', i + 1, 'next_open'); s.log[s.log.length - 1].t = d.t[i + 1]; }
      }
    }
  }
  return {setups: out, rejects, live: act, levels: lv, sweeps};
}

/* all checks of a setup on its confirmation candle; returns {fail} or the finished plan */
function evaluate(P, s, i, live, pat, bias, lv, C) {
  const {d, H, F, tick} = P, U = C.use, dir = s.dir, atr = d.a[i], jf = d.if[i], jh = d.ih[i];
  if (U.htf && bias !== dir) return {fail: 'htf_conflict'};
  if (U.ctx && (ctxDir(H, jh) !== dir || H.tr[jh] === -dir)) return {fail: 'h1_conflict'};
  if (U.btc && P.btc(i) !== dir) return {fail: 'btc_conflict'};
  const rsiOk = dir > 0 ? d.r[i] > d.r[i - 1] && d.r[i] >= C.rsiLong : d.r[i] < d.r[i - 1] && d.r[i] <= C.rsiShort;
  if (U.rsi && !rsiOk) return {fail: 'rsi'};
  const rv = d.rv[i], rvD = Math.max(d.rv[s.di] || 0, d.rv[s.i1] || 0), rvolOk = rv >= C.rvolMin || rvD >= C.rvolStrong;
  if (U.rvol && !rvolOk) return {fail: 'rvol'};
  for (const k of ['macd', 'vwap', 'bb']) if (U[k] && optional(d)[k](i) !== dir) return {fail: k};
  const ob = live.find(z => z.kind === 'OB') || null, fvg = live.find(z => z.kind === 'FVG') || null, plan = d.c[i];
  const base = [s.ext, ...live.map(z => dir > 0 ? z.bottom : z.top)].reduce((a, b) => dir > 0 ? Math.min(a, b) : Math.max(a, b));
  const buf = Math.max(C.stopAtr * atr, 2 * tick), sl = base - dir * buf, planR = (plan - sl) * dir;
  const stopPct = planR / plan * 100;
  if (!(planR > 0) || (tick && planR < C.minStopTicks * tick) || stopPct < C.minStopPct) return {fail: 'stop_too_small'};
  if (stopPct > C.maxStopPct || planR > C.maxStopAtr * atr) return {fail: 'stop_too_wide'};
  const walls = lv[dir].filter(x => C.strongKinds.includes(x.kind)), T = ladder(plan, planR, dir, walls, C);
  if (T.legs[0][0] < 0.9) return {fail: 'target_blocked'};
  if (!C.pullTargets) { T.legs = C.targets.map((r, q) => [r, C.alloc[q]]); T.wall = null; }
  const rr = netRR(plan, sl, T.legs, C);
  if (U.rr && rr.costLossR > C.maxCostR) return {fail: 'cost_too_high'};
  if (U.rr && rr.net < C.minNetRR) return {fail: 'net_rr'};
  const rg = rangeAt(H, jh), pos = rg ? (plan - rg.low) / (rg.high - rg.low) : null, pdOk = pos != null && (dir > 0 ? pos < 0.5 : pos > 0.5);
  /* score: a ranking of how complete the setup is, never a win probability */
  const W = C.weights, sc = {};
  if (U.htf) sc.htf = F.adx[jf] >= C.adxTrend ? W.htf : W.htf * 2 / 3;
  if (U.sweep) sc.sweep = C.strongKinds.includes(s.levelKind) ? W.sweep : W.sweep * 0.8;
  if (U.mss) sc.mss = s.brk && s.brk.mss ? W.mss : W.mss * 0.75;
  if (U.displacement) sc.displacement = s.disp && s.disp.rel >= 1.5 * C.dispBody ? W.displacement : W.displacement * 0.8;
  sc.zone = ob && fvg ? W.zone : W.zone * 0.8;
  if (U.pd) sc.pd = pdOk ? W.pd : 0;
  if (U.rvol) sc.rvol = rv >= C.rvolStrong || rvD >= C.rvolStrong ? W.rvol : W.rvol * 0.6;
  if (U.rsi) sc.rsi = (dir > 0 ? Math.min(d.r[i - 1], d.r[i - 2]) < 50 : Math.max(d.r[i - 1], d.r[i - 2]) > 50) ? W.rsi : W.rsi * 0.6;
  const max = Object.keys(sc).reduce((a, k) => a + W[k], 0), score = Math.round(Object.values(sc).reduce((a, b) => a + b, 0) / max * 100);
  if (score < C.minScore) return {fail: 'score'};
  return {ind: inducement(d, s, i, ob || fvg), plan, sl, planR, buf, stopPct, legs: T.legs, wall: T.wall, rr, ob, fvg, range: rg, pos, pdOk, score, parts: sc, regime: marketRegime(F, jf, C), rsi: d.r[i], rvol: rv, rvolMove: rvD, atr, zoneTop: Math.max(...live.map(z => z.top)), zoneBottom: Math.min(...live.map(z => z.bottom))};
}

/* ---------- exits: one simulation for the backtest and for following live paper trades ----------
   Stop first whenever a candle touches both the stop and a target. After TP1 fills, the stop can move to break-even
   including fees; on the TP1 candle itself the order is unknown, so a touch of break-even counts as hit.
   Returns fills [[price, share, 'maker'|'taker'], ...]; done = false while the trade is still open. */
function simulate(d, s, C = CONF) {
  const {dir, entry, k0, R} = s, tk = takerCost(C), mk = makerCost(C), be = entry * (1 + dir * 2 * tk), fills = [], ev = [];
  let left = 1, stop = s.sl, q = 0, moved = false, k = k0;
  const T = s.tps, last = Math.min(d.n - 1, k0 + C.hold - 1);
  for (; k <= last; k++) {
    const adv = dir > 0 ? d.l[k] : d.h[k], fav = dir > 0 ? d.h[k] : d.l[k];
    const out = (px, name) => { fills.push([px, left, 'taker']); ev.push([name, d.ct[k]]); left = 0; };
    if ((adv - stop) * dir <= 0) { const o = d.o[k]; out(k > k0 && (o - stop) * dir < 0 ? o : stop, moved ? 'STOP_BE' : 'STOP_LOSS_HIT'); break; }   // a gap through the stop fills at the open
    while (q < T.length && (fav - T[q][0]) * dir > 0) { fills.push([T[q][0], T[q][1], 'maker']); left -= T[q][1]; ev.push(['TP' + (q + 1) + '_HIT', d.ct[k]]); q++; }
    if (left < 1e-9) { left = 0; break; }
    if (q && C.beAfterTp1 && !moved) { moved = true; stop = be; if ((adv - stop) * dir <= 0) { out(stop, 'STOP_BE'); break; } }
  }
  let done = left < 1e-9;
  if (!done && last === k0 + C.hold - 1) { fills.push([d.c[last], left, 'taker']); ev.push(['EXPIRED', d.ct[last]]); done = true; k = last; }
  return {done, fills, events: ev, tpHit: q, k: Math.min(k, d.n - 1), xt: d.ct[Math.min(k, d.n - 1)], left, stop};
}
/* result in R after costs. fund: [[time, rate], ...]; f, x = multipliers for the stress test */
function settle(s, sim, C = CONF, fund = null, f = 1, x = 1) {
  const {dir, entry, R} = s, tk0 = C.takerPct * f / 100, slip = (C.spreadPct / 2 + C.slipPct) * x / 100;
  let gross = 0, fee = entry * tk0, sl = entry * slip;
  for (const [px, w, kind] of sim.fills) { gross += (px - entry) * dir * w; if (kind === 'taker') { fee += px * w * tk0; sl += px * w * slip; } else fee += px * w * C.makerPct * f / 100; }
  /* funding: Bitget publishes about 90 days. Before the first published rate an estimate is charged to both sides */
  let fr = 0; if (fund) { const known = fund.length ? fund[0][0] : Infinity, hrs8 = 288e5; if (s.tEntry < known) fr -= Math.max(0, Math.floor(Math.min(sim.xt, known - 1) / hrs8) - Math.floor(s.tEntry / hrs8)) * C.fundEstPct / 100 * entry; let lo = 0, hi = fund.length; const t0 = s.tEntry; while (lo < hi) { const m = (lo + hi) >> 1; if (fund[m][0] <= t0) lo = m + 1; else hi = m; } for (; lo < fund.length && fund[lo][0] <= sim.xt; lo++) fr -= dir * fund[lo][1] * entry; }
  return {gross: gross / R, fee: fee / R, slip: sl / R, fund: fr / R, net: (gross - fee - sl + fr) / R};
}

/* confirmed setups -> trades. One open trade per coin; a setup that confirms while a trade is open is skipped */
function trades(P, res, C = CONF, fund = null) {
  const out = []; let busy = -1;
  for (const s of res.setups) {
    if (s.entry == null || s.k0 <= busy) continue;
    s.tEntry = P.d.t[s.k0]; const sim = simulate(P.d, s, C); if (!sim.done) { busy = P.d.n; continue; }
    busy = sim.k; out.push(tradeRow(s, sim, C, fund));
  }
  return out;
}
function tradeRow(s, sim, C, fund) {
  const n = settle(s, sim, C, fund), st = settle(s, sim, C, fund, 1.5, 2);
  return {t: s.tEntry, xt: sim.xt, dir: s.dir, regime: s.regime, score: s.score, stopPct: s.R / s.entry * 100, rr: s.rr ? s.rr.net : null, tp: sim.tpHit, end: sim.events[sim.events.length - 1][0], gross: n.gross, fee: n.fee, slip: n.slip, fund: n.fund, net: n.net, stress: st.net};
}

/* ---------- model A: indicators only, same costs, exits and targets ---------- */
function baseline(P, C = CONF, opt = {}) {
  const {d, H, F} = P, out = [];
  for (let i = Math.max(opt.from || 0, 60); i < d.n - 1; i++) {
    const jf = d.if[i], jh = d.ih[i], up = jf >= 0 && Number.isFinite(F.e200[jf]) ? F.c[jf] > F.e50[jf] && F.e50[jf] > F.e200[jf] ? 1 : F.c[jf] < F.e50[jf] && F.e50[jf] < F.e200[jf] ? -1 : 0 : 0;
    if (!up || ctxDir(H, jh) !== up) continue;
    if (!((d.r[i] - 50) * up > 0 && (d.r[i - 1] - 50) * up <= 0) || !(d.rv[i] >= C.rvolStrong)) continue;
    const plan = d.c[i], sl = plan - up * 2 * d.a[i], R = Math.abs(plan - sl), legs = C.targets.map((r, q) => [r, C.alloc[q]]), rr = netRR(plan, sl, legs, C);
    if (C.use.rr && (rr.costLossR > C.maxCostR || rr.net < C.minNetRR)) continue;
    const e = d.o[i + 1]; if ((e - plan) * up > C.chaseAtr * d.a[i] || (e - sl) * up <= 0) continue;
    out.push({dir: up, plan, sl, planR: R, rr, legs, entry: e, k0: i + 1, R: Math.abs(e - sl), tps: legs.map(([r, w]) => [plan + up * r * R, w]), regime: marketRegime(F, jf, C), score: null});
  }
  return {setups: out, rejects: {}};
}
const MODELS = {
  A: {label: 'Indicators only'},
  B: {label: 'SMC only', use: {htf: false, ctx: false, rvol: false, rsi: false}},
  C: {label: 'Hybrid', use: {}},
  D: Object.assign({label: 'Live rules'}, LIVE_SET)
};

/* ---------- results ---------- */
function stats(tr, key = 'net') {
  const n = tr.length; if (!n) return {n: 0};
  const s = [...tr].sort((a, b) => a.xt - b.xt), v = s.map(x => x[key]), W = v.filter(x => x > 0), Ls = v.filter(x => x <= 0), sum = a => a.reduce((x, y) => x + y, 0);
  const mean = sum(v) / n, sd = n > 1 ? Math.sqrt(sum(v.map(x => (x - mean) ** 2)) / (n - 1)) : 0, dn = Math.sqrt(sum(v.map(x => x < 0 ? x * x : 0)) / n);
  let cum = 0, pk = 0, dd = 0, w = 0, l = 0, mw = 0, ml = 0; for (const x of v) { cum += x; pk = Math.max(pk, cum); dd = Math.max(dd, pk - cum); if (x > 0) { w++; l = 0; } else { l++; w = 0; } mw = Math.max(mw, w); ml = Math.max(ml, l); }
  const p = W.length / n, z = 1.96, wc = (p + z * z / (2 * n)) / (1 + z * z / n), wh = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n), g = -sum(Ls), r = x => x == null || !Number.isFinite(x) ? null : +x.toFixed(3);
  const aw = W.length ? sum(W) / W.length : 0, al = Ls.length ? g / Ls.length : 0;
  return {n, wins: W.length, losses: Ls.length, winRate: r(p), winCI: [r(wc - wh), r(wc + wh)], avgWin: r(aw), avgLoss: r(al), avgRR: al ? r(aw / al) : null, exp: r(mean), expCI: [r(mean - z * sd / Math.sqrt(n)), r(mean + z * sd / Math.sqrt(n))],
    pf: g > 0 ? r(sum(W) / g) : null, maxDD: r(dd), sharpe: sd ? r(mean / sd) : null, sortino: dn ? r(mean / dn) : null, maxWins: mw, maxLosses: ml, total: r(cum), returnOnRisk: r(mean * 100),
    gross: r(sum(s.map(x => x.gross))), fees: r(sum(s.map(x => x.fee))), slippage: r(sum(s.map(x => x.slip))), funding: r(sum(s.map(x => x.fund)))};
}
/* account limits for one more trade. open: open trades, lost: today's closed result in R */
const allowed = (open, lost, dir, R = RISK) => open.length < R.maxOpen && open.filter(o => o.dir === dir).length < R.maxSameDir && lost > -R.dailyLossR;
/* the same trades under account limits: open trades, open trades in one direction (coins move together), daily loss */
function portfolio(tr, R = RISK) {
  const out = []; let open = [], day = null, lost = 0; const closed = [];
  for (const x of [...tr].sort((a, b) => a.t - b.t || (b.score || 0) - (a.score || 0) || (a.sym < b.sym ? -1 : 1))) {
    const dd = Math.floor(x.t / DAY); if (dd !== day) { day = dd; }
    open = open.filter(o => o.xt > x.t);
    lost = out.filter(o => o.xt <= x.t && Math.floor(o.xt / DAY) === day).reduce((a, o) => a + o.net, 0);
    if (!allowed(open, lost, x.dir, R)) continue;
    out.push(x); open.push(x);
  }
  return out;
}

/* ---------- structured signal of one coin at the last closed 15M candle ---------- */
const sig = (x, tick) => x == null || !Number.isFinite(x) ? null : tick ? +(Math.round(x / tick) * tick).toPrecision(12) : +x.toPrecision(8);
const iso = t => t == null ? null : new Date(t).toISOString();
function signalOf(sym, s, P, C = CONF, meta = {}) {
  const {d, H, F, tick} = P, i = s.i2, dir = s.dir, z = x => x && {detected: true, upper: sig(x.top, tick), lower: sig(x.bottom, tick), midpoint: sig((x.top + x.bottom) / 2, tick), formed: iso(x.t), mitigation_percent: Math.round(x.fill * 100), mitigation_status: x.status};
  const V = C.use, tps = s.tps || s.legs.map(([r, w]) => [s.plan + dir * r * s.planR, w]), tp = {}; tps.forEach(([p, w], q) => { tp['tp' + (q + 1)] = {price: sig(p, tick), r_multiple: +s.legs[q][0].toFixed(2), allocation_percent: Math.round(w * 100)}; });
  return {signal_id: `${sym}|SMC15|${dir > 0 ? 'L' : 'S'}|${s.t0}|${s.brk ? s.brk.t : s.i1}`, asset: sym, exchange: 'Bitget', market_type: 'USDT-M perpetual futures', timeframe: '15m', higher_timeframe_bias: ['BEARISH', 'NEUTRAL', 'BULLISH'][htfBias(F, d.if[i]) + 1],
    side: dir > 0 ? 'LONG' : 'SHORT', status: s.status, setup_quality_score: s.score, score_is_win_probability: false, score_parts: s.parts, market_regime: s.regime, analysis_timestamp: iso(meta.now || d.ct[d.n - 1] + 1), confirmation_candle_timestamp: iso(s.tc + 1),
    market_structure: {structure_state: d.tr[i] > 0 ? 'BULLISH' : d.tr[i] < 0 ? 'BEARISH' : 'UNKNOWN', bos: !!(s.brk && s.brk.bos), choch: !!(s.brk && s.brk.choch), mss: !!(s.brk && s.brk.mss), broken_level: s.brk ? sig(s.brk.level, tick) : null, time: s.brk ? iso(s.brk.t + 1) : null},
    liquidity: {type: dir > 0 ? 'SSL' : 'BSL', source: s.levelKind, swept_level: sig(s.level, tick), sweep_low: sig(s.sweepLow, tick), sweep_high: sig(s.sweepHigh, tick), reclaimed: true, time: iso(s.t0 + 1)},
    fair_value_gap: z(s.fvg) || {detected: false}, order_block: z(s.ob) || {detected: false},
    inducement: s.ind ? {detected: true, level: sig(s.ind.price, tick), time: iso(s.ind.t)} : {detected: false},
    premium_discount: s.range ? {range_high: sig(s.range.high, tick), range_low: sig(s.range.low, tick), equilibrium: sig(s.range.eq, tick), position_percent: Math.round(s.pos * 100), favourable: s.pdOk} : null,
    indicators: {ema20: sig(d.e20[i]), ema50: sig(d.e50[i]), ema200: sig(d.e200[i]), rsi14: +d.r[i].toFixed(1), adx14: +d.adx[i].toFixed(1), plus_di: +d.di.plus[i].toFixed(1), minus_di: +d.di.minus[i].toFixed(1), relative_volume: +d.rv[i].toFixed(2), atr14: sig(d.a[i])}, candle: s.pattern,
    entry: {entry_zone_low: sig(s.zoneBottom, tick), entry_zone_high: sig(s.zoneTop, tick), expected_entry_price: sig(s.entry ?? s.plan, tick), max_entry_price: sig(s.plan + dir * C.chaseAtr * s.atr, tick), entry_method: 'NEXT_15M_CANDLE_OPEN'},
    stop_loss: {price: sig(s.sl, tick), structural_reference: dir > 0 ? 'SWEEP_LOW' : 'SWEEP_HIGH', atr_buffer: sig(s.buf), risk_distance: sig(s.planR), risk_percent: +s.stopPct.toFixed(2)}, take_profits: tp,
    risk: {gross_rr: +s.rr.gross.toFixed(2), net_rr: +s.rr.net.toFixed(2), net_rr_basis: C.rrBasis, risk_amount: null, position_size: null, estimated_fees_r: +((C.takerPct * 2 / 100) * s.plan / s.planR).toFixed(3), estimated_slippage_r: +(2 * (C.spreadPct / 2 + C.slipPct) / 100 * s.plan / s.planR).toFixed(3), funding_cost: null, costs_are_estimates: true},
    validation: {data_quality_passed: true, htf_alignment_passed: !!V.htf, liquidity_sweep_passed: !!V.sweep, structure_confirmation_passed: !!V.mss, displacement_passed: !!V.displacement, fvg_or_ob_passed: true, retest_passed: true, candle_confirmation_passed: !!s.pattern, volume_confirmation_passed: !!V.rvol, rsi_confirmation_passed: !!V.rsi, risk_validation_passed: true, net_rr_passed: !!V.rr},
    leverage: (l => ({max: l.lev, liquidation_price: sig(l.liq, tick), margin_loss_at_stop_percent: Math.round(l.marginLossPct), mode: 'isolated'}))(leverage(s.entry ?? s.plan, s.sl)),
    btc_direction: P.btc ? P.btc(i) : null,
    invalidation_price: sig(s.sl, tick), expiry_timestamp: iso(s.tc + 1 + M15), history: s.log.map(x => ({status: x.status, time: iso(x.t), reason: x.reason})),
    optional_indicators: {macd_histogram: sig(optional(d).mh[i]), vwap_utc_day: sig(optional(d).vw[i]), bollinger: (b => b && {upper: sig(b.upper), middle: sig(b.mid), lower: sig(b.lower)})(optional(d).band(i)), used_in_decision: ['macd', 'vwap', 'bb'].filter(k => V[k])},
    reasons: [s.levelKind, s.brk && (s.brk.mss ? 'MSS' : 'BOS'), s.fvg && 'FVG', s.ob && 'OB', s.pattern].filter(Boolean), warnings: [!C.use.pd || s.pdOk ? null : 'not_in_favourable_half', s.wall ? 'targets_limited_by_liquidity' : null].filter(Boolean), safety: SAFETY};
}

/* the text posted for a signal (Telegram, and the copy button for X). bt: stats of the live rules, or null */
const px = x => x == null ? '-' : String(+(+x).toPrecision(6));
const WHY = {EQ: 'equal highs / lows swept', PD: 'previous day level swept', PW: 'previous week level swept', H1: '1H swing swept', EXT: '15M swing swept', MSS: 'structure shift (MSS)', BOS: 'break of structure (BOS)', FVG: 'fair value gap retest', OB: 'order block retest'};
function postText(g, short = false, bt = null) {
  const up = g.side === 'LONG', c = g.asset.replace(/USDT$/, ''), tp = Object.values(g.take_profits), why = g.reasons.map(r => WHY[r]).filter(Boolean);
  const head = `${up ? '🟢' : '🔴'} #${c} 15m · ${g.side} (paper signal)`, plan = `🎯 Entry: ${px(g.entry.expected_entry_price)}\n${tp.map((p, i) => `✅ TP${i + 1}: ${px(p.price)} (${p.r_multiple}R, close ${p.allocation_percent}%)`).join('\n')}\n🛑 Stop: ${px(g.stop_loss.price)} (${g.stop_loss.risk_percent}%)`;
  if (short) return `${head}\n\n${plan}\n⚖️ Max ${g.leverage.max}x isolated\n\nUnproven rules. Educational, not financial advice.`;
  return `${head}\n\n🔍 What happened\n${why.map(w => '• ' + w).join('\n')}\n• BTC 4H direction agrees\n\n${plan}\nDo not enter ${up ? 'above' : 'below'} ${px(g.entry.max_entry_price)}. After TP1 move the stop to entry.\n\n⚖️ Risk\n• Risk ${RISK.riskPct}% of the account, never more than ${RISK.maxRiskPct}%\n• Leverage at most ${g.leverage.max}x isolated (liquidation near ${px(g.leverage.liquidation_price)})\n\n` +
    (bt && bt.n ? `📊 Backtest: ${bt.n} trades, ${Math.round(bt.winRate * 100)}% closed in profit, ${bt.exp > 0 ? '+' : ''}${bt.exp.toFixed(2)}R per trade after costs. Not proven profitable.\n` : '📊 These rules are not proven profitable.\n') + `Educational only, not financial advice.`;
}

/* ---------- paper record: a signal as published, followed on 1M candles with the same exits as the backtest ----------
   price = what the server saw when it published. null when that price is already past the stop, the chase limit or TP1 */
function paperOf(g, price, now, C = CONF) {
  const dir = g.side === 'LONG' ? 1 : -1, sl = g.stop_loss.price, R = (price - sl) * dir, tps = Object.values(g.take_profits).map(x => [x.price, x.allocation_percent / 100]);
  if (!(price > 0) || !(R > 0) || (price - g.entry.max_entry_price) * dir > 0 || (tps[0][0] - price) * dir <= 0) return null;
  return {id: g.signal_id, sym: g.asset, dir, rec: now, conf: Date.parse(g.confirmation_candle_timestamp), entry: price, sl, R, tps, score: g.setup_quality_score, regime: g.market_regime, netRR: g.risk.net_rr, status: 'ENTRY_TRIGGERED', log: [{status: 'CONFIRMED', t: Date.parse(g.confirmation_candle_timestamp)}, {status: 'ENTRY_TRIGGERED', t: now, reason: 'published_price'}]};
}
/* rows1m: closed 1M candles that start after the record was made */
function follow(rec, rows1m, C = CONF) {
  if (!rows1m.length) return rec;
  const d = A.cols(rows1m); d.ct = d.t.map(t => t + 6e4 - 1);
  const s = {dir: rec.dir, entry: rec.entry, sl: rec.sl, R: rec.R, tps: rec.tps, k0: 0, tEntry: rec.rec}, sim = simulate(d, s, Object.assign({}, C, {hold: C.hold * 15}));
  const log = rec.log.slice(0, 2).concat(sim.events.map(([e, t]) => e === 'STOP_BE' ? {status: 'STOP_LOSS_HIT', t, reason: 'break_even'} : {status: e, t}));
  const out = Object.assign({}, rec, {log, status: log[log.length - 1].status, seen: d.ct[d.n - 1]});
  if (sim.done) { const n = settle(s, sim, C, []); Object.assign(out, {closed: sim.xt, gross: +n.gross.toFixed(3), net: +n.net.toFixed(3), fee: +n.fee.toFixed(3), slip: +n.slip.toFixed(3), fund: +n.fund.toFixed(3)}); }
  return out;
}

/* result of an open paper trade at a price, in R before costs: what the targets already locked in plus the open rest */
function openR(rec, price) {
  let left = 1, r = 0; rec.tps.forEach(([p, w], q) => { if (rec.log.some(x => x.status === `TP${q + 1}_HIT`)) { r += (p - rec.entry) * rec.dir / rec.R * w; left -= w; } });
  return r + (price - rec.entry) * rec.dir / rec.R * left;
}

/* everything the page shows for one coin. raw = {m15, h1, h4} as loaded (the last candle may still be forming) */
function snapshot(sym, raw, opt = {}) {
  const now = opt.now || Date.now(), C = opt.C || CONF, tick = opt.tick || 0, rows = {m15: closedRows(raw.m15, M15, now), h1: closedRows(raw.h1, H1, now), h4: closedRows(raw.h4, H4, now)};
  const q = [['15M', validate(rows.m15, M15, {min: 300, now})], ['1H', validate(rows.h1, H1, {min: 100, now})], ['4H', validate(rows.h4, H4, {min: 260, now})]].flatMap(([tf, b]) => b.map(x => Object.assign({tf}, x)));
  const head = {sym, t: now, tick, price: opt.price ?? null};
  if (q.length) return Object.assign(head, {status: 'NO_TRADE', reason: 'DATA_QUALITY_FAILURE', quality: q, reasons: ['data_quality']});
  const P = prepare(rows, C, tick, opt.btc || null), {d, H, F} = P, n = d.n - 1, res = run(P, C, {sweeps: true, keepAll: true}), jf = d.if[n], jh = d.ih[n], bias = htfBias(F, jf), px = d.c[n], S = x => sig(x, tick);
  const conf = res.setups.filter(s => s.tc != null), cur = conf[conf.length - 1], fresh = cur && n - cur.i2 <= 1 && !cur.log.some(x => x.status === 'CANCELLED') ? cur : null;
  const act = [res.live[1], res.live[-1]].filter(Boolean).sort((a, b) => b.stage - a.stage || b.i0 - a.i0)[0] || null;
  const why = [];
  if (!fresh) {
    const bd = C.use.btc ? P.btc(n) : null;
    if (C.use.btc) { if (!bd) why.push('btc_neutral'); else if (act && act.dir !== bd) why.push('btc_conflict'); }
    if (!C.use.htf) ; else if (!bias) why.push('htf_neutral');
    else if (ctxDir(H, jh) !== bias || H.tr[jh] === -bias) why.push('h1_conflict');
    if (!act) why.push('no_sweep'); else if (act.stage === 1) why.push('no_mss'); else why.push(act.last || 'no_retest');
    const last = res.setups[res.setups.length - 1]; if (last && last.done && !act && d.ct[n] - last.log[last.log.length - 1].t < DAY) why.push('last:' + last.log[last.log.length - 1].reason);
  }
  const status = fresh ? fresh.status : act ? act.status : (C.use.btc ? P.btc(n) : bias) ? 'SCANNING' : 'NO_TRADE';
  const flip = x => { const k = x.tr[x.n - 1], s = x.st.swings.filter(q => q.type === (k > 0 ? 'L' : 'H')).pop(); return k && s ? {dir: -k, price: S(s.price)} : null; };
  const zone = z => ({kind: z.kind, dir: z.dir, top: S(z.top), bottom: S(z.bottom), t: z.t, status: z.status || (z.invalid ? 'INVALIDATED' : z.mitigated ? 'PARTIAL' : 'FRESH'), fill: z.fill == null ? null : Math.round(z.fill * 100)});
  const gaps = []; for (let i = Math.max(2, d.n - 300); i < d.n; i++) for (const dir of [1, -1]) { const g = gapAt(d, i, dir, C); if (!g) continue; for (let k = i + 1; k < d.n; k++) { g.fill = Math.max(g.fill, Math.min(1, Math.max(0, dir > 0 ? (g.top - d.l[k]) / (g.top - g.bottom) : (d.h[k] - g.bottom) / (g.top - g.bottom)))); if (dir > 0 ? d.c[k] < g.bottom : d.c[k] > g.top) { g.status = 'INVALIDATED'; break; } } if (g.status !== 'INVALIDATED' && g.fill < 1) { g.status = g.fill > 0 ? 'PARTIAL' : 'FRESH'; gaps.push(g); } }
  const evs = d.st.events.slice(-60), obs = evs.map(e => { let di = -1; for (let q = e.i; q >= e.i - C.dispLeg; q--) if (d.disp[q] && d.disp[q].dir === e.dir) { di = q; break; } if (di < 0) return null; const z = orderBlock(d, di, e.dir, e.i, C); if (!z) return null;
    for (let k = e.i + 1; k < d.n; k++) { if (z.dir > 0 ? d.l[k] <= z.top : d.h[k] >= z.bottom) { z.status = 'PARTIAL'; } if (z.dir > 0 ? d.c[k] < z.bottom : d.c[k] > z.top) { z.status = 'INVALIDATED'; break; } } return z.status === 'INVALIDATED' ? null : z; }).filter(Boolean);
  const LV = side => res.levels[side].filter(x => C.sweepKinds.includes(x.kind)).sort((a, b) => (a.price - b.price) * side).filter((x, i, a) => !i || x.price !== a[i - 1].price).slice(0, 5).map(x => ({kind: x.kind, price: S(x.price), t: x.t, touches: x.touches}));
  const rg = rangeAt(H, jh), le = d.st.events[d.st.events.length - 1], ld = d.disp.slice(-96).filter(Boolean).pop(), hh = H.n - 1;
  return Object.assign(head, {btcDir: P.btc(n), flip15: flip(d), flip1h: flip(H), flip4h: flip(F), ct: d.ct[n], close: S(px), status, reasons: why, trend4h: bias, structure4h: F.tr[jf], ema4h: F.e50[jf] > F.e200[jf] ? 1 : -1, trend1h: ctxDir(H, jh), structure1h: H.tr[jh], structure15: d.tr[n], regime: marketRegime(F, jf, C),
    rsiDir: Math.sign(d.r[n] - d.r[n - 1]), rsiZone: d.r[n] >= 70 ? 'over' : d.r[n] <= 30 ? 'under' : 'mid', di: [+d.di.plus[n].toFixed(1), +d.di.minus[n].toFixed(1)],
    sr4h: {res: F.st.resistance.filter(p => p > px).sort((a, b) => a - b).slice(0, 3).map(S), sup: F.st.support.filter(p => p < px).sort((a, b) => b - a).slice(0, 3).map(S)},
    h1zones: [...A.fvgs(H).filter(g => !g.mitigated && !(g.dir > 0 ? H.l.slice(g.i + 1).some((_, q) => H.c[g.i + 1 + q] < g.bottom) : H.h.slice(g.i + 1).some((_, q) => H.c[g.i + 1 + q] > g.top))).slice(-3).map(g => zone(Object.assign({kind: 'FVG', status: g.fill > 0 ? 'PARTIAL' : 'FRESH'}, g))), ...A.orderBlocks(H, H.st.events).filter(z => !z.invalid).slice(-3).map(z => zone(Object.assign({kind: 'OB'}, z)))].reverse(),
    rsi: +d.r[n].toFixed(1), adx: +d.adx[n].toFixed(1), adx4h: +F.adx[jf].toFixed(1), rvol: +d.rv[n].toFixed(2), atrPct: +(d.a[n] / px * 100).toFixed(3),
    swings: d.st.swings.slice(-6).map(x => ({type: x.label, price: S(x.price), t: x.t})), event: le ? {type: le.type === 'CHoCH' ? 'CHoCH' : 'BOS', dir: le.dir, level: S(le.level), t: le.t + M15} : null, disp: ld ? {dir: ld.dir, rel: +ld.rel.toFixed(1), atrX: +ld.atrX.toFixed(1), t: d.t[ld.i] + M15} : null,
    prevHour: {high: S(H.h[hh]), low: S(H.l[hh])}, bsl: LV(1), ssl: LV(-1), sweeps: res.sweeps.slice(-4).map(x => Object.assign({}, x, {level: S(x.level), extreme: S(x.extreme), reclaim: S(x.reclaim)})).reverse(),
    fvgs: gaps.slice(-6).reverse().map(zone), obs: obs.slice(-4).reverse().map(zone), range: rg ? {high: S(rg.high), low: S(rg.low), eq: S(rg.eq), pos: Math.round((px - rg.low) / (rg.high - rg.low) * 100)} : null,
    setup: act ? {dir: act.dir, stage: act.status, since: act.t0 + 1, level: S(act.level), kind: act.levelKind, extreme: S(act.ext), zones: act.zones.map(zone), log: act.log} : null,
    signal: fresh ? signalOf(sym, fresh, P, C, {now}) : null, safety: SAFETY});
}

return {openR, live, allowed, postText, leverage, optional, inducement, CONF, RISK, SAFETY, MODELS, M15, H1, H4, conf, validate, closedRows, aggregate, indicators, prepare, trendSeries, mapClosed, pattern, displacement, htfBias, ctxDir, marketRegime, liquidity, gapAt, orderBlock, rangeAt, takerCost, makerCost, netRR, ladder, run, evaluate, simulate, settle, trades, tradeRow, baseline, stats, portfolio, signalOf, paperOf, follow, snapshot};
});
