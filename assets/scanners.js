/* Crypto Academy Telugu · scanners, coin levels, scenario, liquidation estimate and calculator formulas
   Browser: window.CATScan (needs engine.js and analysis.js first). Node: require(...)(E, A).

   Information only: nothing in this file creates, scores or blocks a trade signal.
   Every scanner reads CLOSED candles only. Swings are used only after they are confirmed (see analysis.js). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.CATScan = factory(root.CATEngine, root.CATAnalysis);
})(typeof self !== 'undefined' ? self : this, function (E, A) {
'use strict';

/* ---------- documented parameters (also written on the Scanners page) ---------- */
const P = {
  recent: 3,          // breakouts and sweeps: found on one of the last 3 closed candles
  look: 150,          // levels come from swings of the last 150 candles
  touchAtr: 0.25,     // two swings within 0.25 ATR of each other are touches of the same level
  minTouches: 2,      // a breakout level needs at least 2 touches
  wickShare: 0.4,     // sweep: the wick beyond the level side is at least 40% of the candle's range
  divRsi: 3,          // divergence: RSI differs by at least 3 points between the two swings
  divFresh: 12,       // ... the second swing is at most 12 candles old
  divSpan: 60,        // ... and the two swings are at most 60 candles apart
  volX: 3,            // volume spike: at least 3x the average of the 20 candles before it
  crossRecent: 5,     // golden / death cross within the last 5 closed candles
  flipNear: 2,        // near flip: the flip level is at most 2% from the current price
  minCandles: 60
};
const LIQ = {
  tiers: [[10, 0.4], [25, 0.3], [50, 0.2], [100, 0.1]],   // assumed leverage mix (leverage, share)
  mmr: 0.005,         // assumed maintenance margin
  days: 30, bucketPct: 0.5, rangePct: 15
};
// candles loaded per timeframe: the same everywhere, so the server's readings and the Coin page agree
const LIMITS = {'1h': 400, '4h': E.TF['4h'].limit, '1d': E.TF['1d'].limit};
const sig6 = x => x == null || !Number.isFinite(x) ? null : +x.toPrecision(7);

/* the part of a candle set that has closed: same arrays, shorter n (analysis.js always loops to d.n) */
function closed(d, now = Date.now()) {
  let n = d.n; while (n > 0 && d.ct[n - 1] > now) n--;
  return Object.assign({}, d, {n});
}
/* candles in Bitget / Binance row layout -> column arrays with close times and the indicators used here */
function load(rows, ms) {
  const d = A.cols(rows); d.ct = d.t.map(x => x + ms - 1);
  d.r = E.rsi(d.c); d.a = E.atr(d.h, d.l, d.c); d.vs = E.sma(d.v, 20);
  return d;
}

/* close that would flip the current trend: the latest confirmed swing low (uptrend) or high (downtrend).
   null while that swing has already been broken and a new one is not confirmed yet. */
function flipLevel(st) {
  if (!st.trend) return null;
  const x = st.trend > 0 ? st.lastLow : st.lastHigh;
  if (!x || st.events.some(e => e.dir === -st.trend && e.swingIndex === x.i)) return null;
  return x.price;
}

/* distance from a price to the flip level of a reading, in % (null while there is no flip level) */
const flipDist = (r, price) => r && r.fl != null && price > 0 ? (r.fl / price - 1) * 100 : null;

/* a close through a level touched at least twice, with no close beyond it between the first touch and the break */
function breakout(v, sw) {
  let best = null;
  for (let i = v.n - 1; i >= Math.max(2, v.n - P.recent); i--) {
    const tol = P.touchAtr * v.a[i]; if (!(tol > 0)) continue;
    for (const dir of [1, -1]) {
      const s = sw.filter(x => x.type === (dir > 0 ? 'H' : 'L') && x.confirmedAt < i && x.i >= i - P.look);
      for (const base of s) {
        const g = s.filter(x => Math.abs(x.price - base.price) <= tol); if (g.length < P.minTouches) continue;
        const level = dir > 0 ? Math.max(...g.map(x => x.price)) : Math.min(...g.map(x => x.price));
        if (!((v.c[i] - level) * dir > 0) || !((v.c[i - 1] - level) * dir <= 0)) continue;
        const first = Math.min(...g.map(x => x.i)); let clean = true;
        for (let q = first + 1; q < i; q++) if ((v.c[q] - level) * dir > 0) { clean = false; break; }
        if (clean && (!best || g.length > best.n)) best = {d: dir, l: sig6(level), n: g.length, age: v.n - 1 - i};
      }
    }
    if (best) return best;
  }
  return null;
}

/* wick through a confirmed swing that had not been traded through before, with the close back inside.
   d is the side the rejection points to: a swept high gives -1, a swept low +1. */
function sweep(v, sw) {
  for (let i = v.n - 1; i >= Math.max(1, v.n - P.recent); i--) {
    const range = v.h[i] - v.l[i]; if (!(range > 0)) continue;
    for (const side of [1, -1]) {
      const wick = side > 0 ? v.h[i] - Math.max(v.o[i], v.c[i]) : Math.min(v.o[i], v.c[i]) - v.l[i];
      if (wick / range < P.wickShare) continue;
      const s = sw.filter(x => x.type === (side > 0 ? 'H' : 'L') && x.confirmedAt < i && x.i >= i - P.look).sort((a, b) => b.i - a.i);
      for (const x of s) {
        const ext = side > 0 ? v.h[i] : v.l[i];
        if (!((ext - x.price) * side > 0) || !((v.c[i] - x.price) * side < 0)) continue;
        let fresh = true;
        for (let q = x.i + 1; q < i; q++) if (((side > 0 ? v.h[q] : v.l[q]) - x.price) * side > 0) { fresh = false; break; }
        if (fresh) return {d: -side, l: sig6(x.price), age: v.n - 1 - i};
      }
    }
  }
  return null;
}

/* regular RSI divergence on the last two confirmed swings of one side */
function divergence(v, sw) {
  let out = null;
  for (const [type, dir] of [['L', 1], ['H', -1]]) {
    const s = sw.filter(x => x.type === type).slice(-2); if (s.length < 2) continue;
    const [a, b] = s, ra = v.r[a.i], rb = v.r[b.i];
    if (!Number.isFinite(ra) || !Number.isFinite(rb) || b.i - a.i > P.divSpan || v.n - 1 - b.i > P.divFresh) continue;
    if ((b.price - a.price) * dir < 0 && (rb - ra) * dir >= P.divRsi && (!out || v.n - 1 - b.i < out.age)) out = {d: dir, r0: Math.round(ra), r1: Math.round(rb), age: v.n - 1 - b.i};
  }
  return out;
}

/* 50-period simple average crossing the 200-period one */
function cross(v) {
  if (v.n < 202 + P.crossRecent) return null;
  const c = v.c.slice(0, v.n), f = E.sma(c, 50), s = E.sma(c, 200);
  for (let i = v.n - 1; i >= v.n - P.crossRecent; i--) {
    if (f[i] > s[i] && f[i - 1] <= s[i - 1]) return {d: 1, age: v.n - 1 - i};
    if (f[i] < s[i] && f[i - 1] >= s[i - 1]) return {d: -1, age: v.n - 1 - i};
  }
  return null;
}

/* one coin, one timeframe -> compact reading (short keys: this is published for every coin) */
function tfScan(d, now = Date.now()) {
  const v = closed(d, now), k = v.n - 1; if (v.n < P.minCandles) return null;
  const st = A.structure(v), sw = st.swings, avg = v.vs[k - 1], out = {
    ct: v.ct[k], p: sig6(v.c[k]), tr: st.trend, fl: sig6(flipLevel(st)),
    r: Number.isFinite(v.r[k]) ? +v.r[k].toFixed(1) : null,
    vx: avg > 0 ? +(v.v[k] / avg).toFixed(1) : null, up: v.c[k] >= v.o[k] ? 1 : -1
  };
  const bo = breakout(v, sw), sp = sweep(v, sw), dv = divergence(v, sw), x = cross(v);
  if (bo) out.bo = bo; if (sp) out.sw = sp; if (dv) out.dv = dv; if (x) out.x = x;
  return out;
}

/* scanner readings of all coins, carried between runs: {sym: {'1h': reading, '4h': …, '1d': …}}.
   The newer reading of each coin and timeframe wins. Every reading keeps its own candle close time (ct); one older
   than 3 candles (6 hours on 1H) is dropped, never shown as current. keep(sym): false for coins no longer traded. */
const TF_MS = {'1h': 36e5, '4h': 144e5, '1d': 864e5};
const maxAge = tf => Math.max(6 * 36e5, 3 * TF_MS[tf]);
function mergeReadings(prev, fresh, now, keep = () => true) {
  const out = {};
  for (const sym of new Set([...Object.keys(prev || {}), ...Object.keys(fresh || {})])) {
    if (!keep(sym)) continue;
    const c = {};
    for (const tf of Object.keys(TF_MS)) {
      const a = prev && prev[sym] && prev[sym][tf], b = fresh && fresh[sym] && fresh[sym][tf], x = b && (!a || b.ct >= a.ct) ? b : a;
      if (x && now - x.ct <= maxAge(tf)) c[tf] = x;
    }
    if (Object.keys(c).length) out[sym] = c;
  }
  return out;
}
/* close time of the last closed candle: a reading with an older ct has missed at least one candle */
const lastClose = (tf, now = Date.now()) => Math.floor(now / TF_MS[tf]) * TF_MS[tf] - 1;

/* nearest swing levels: supports below and resistances above the price, at least minGap % apart */
function levels(v, st, price, n = 4, minGap = 0.3) {
  const pick = (type, side) => {
    const s = st.swings.filter(x => x.i >= v.n - P.look * 2 && (x.price - price) * side > 0).map(x => x.price).sort((a, b) => (a - b) * side), out = [];
    for (const p of s) if (!out.length || Math.abs(p / out[out.length - 1] - 1) * 100 >= minGap) { out.push(p); if (out.length === n) break; }
    return out;
  };
  return {res: pick('H', 1), sup: pick('L', -1)};
}

/* rule-based scenario of one timeframe. Analysis, not a signal: no entry, no size, no stop order.
   state: 'none' no trend yet · 'forming' the flip swing is not confirmed · 'mixed' the higher timeframe disagrees · 'aligned' */
function scenario(st, lv, higherTrend) {
  const flip = flipLevel(st), dir = st.trend;
  if (!dir) return {state: 'none', dir: 0};
  const path = dir > 0 ? lv.res : lv.sup;
  return {state: flip == null ? 'forming' : higherTrend === -dir ? 'mixed' : 'aligned', dir, flip, confirm: path[0] ?? null, next: path.slice(1, 4)};
}

/* ---------- estimated liquidation levels ----------
   Bitget does not publish liquidation orders, so this is a MODEL, never real orders:
   - only a RISE in open interest between two hourly samples counts as new positions, opened at that hour's typical price;
   - every new position has a long and a short side of equal size, split over the assumed leverage mix (LIQ.tiers);
   - a level is removed once a later candle trades through it;
   - when open interest falls, everything still on the map shrinks by the same share.
   hours: closed 1H candles (load() output) · oi: [[time, coins], ...] oldest first */
function liqMap(hours, oi, price, now = Date.now()) {
  const from = now - LIQ.days * 864e5, H = 36e5;
  const byHour = new Map(); for (const [t, q] of oi) if (t >= from && q > 0) byHour.set(Math.floor(t / H) * H, q);
  if (byHour.size < 2 || !(price > 0)) return null;
  const first = Math.min(...byHour.keys()); let prev = null, live = [];
  for (let i = 0; i < hours.n; i++) {
    const t = hours.t[i]; if (t < first) continue;
    live = live.filter(x => x.side > 0 ? hours.l[i] > x.p : hours.h[i] < x.p);
    const q = byHour.get(t); if (q == null) continue;
    if (prev != null) {
      if (q > prev) {
        const add = q - prev, e = (hours.h[i] + hours.l[i] + hours.c[i]) / 3;
        for (const [lev, w] of LIQ.tiers) { live.push({side: 1, p: liqPrice(e, lev, 1, LIQ.mmr), q: add * w}); live.push({side: -1, p: liqPrice(e, lev, -1, LIQ.mmr), q: add * w}); }
      } else if (q < prev) for (const x of live) x.q *= q / prev;
    }
    prev = q;
  }
  const step = price * LIQ.bucketPct / 100, B = new Map();
  for (const x of live) {
    if ((x.p - price) * x.side >= 0) continue;                       // already past the price
    if (Math.abs(x.p / price - 1) * 100 > LIQ.rangePct) continue;
    const k = Math.round((x.p - price) / step); B.set(k, (B.get(k) || 0) + x.q);
  }
  const max = Math.max(0, ...B.values());
  return {days: +((Math.max(...byHour.keys()) - first) / 864e5).toFixed(1), samples: byHour.size,
    rows: [...B].sort((a, b) => a[0] - b[0]).map(([k, q]) => [sig6(price + k * step), k < 0 ? 1 : -1, max ? Math.round(q / max * 100) : 0]).filter(r => r[2] > 0)};
}

/* hourly open-interest history of one coin, [[time, coins], ...] oldest first. One sample per hour: a later sample of
   the same hour replaces the earlier one, so it covers that hour's change. Samples older than LIQ.days are dropped. */
function addOi(list, t, coins) {
  const H = 36e5, h = x => Math.floor(x / H), out = (list || []).filter(x => x[0] >= t - LIQ.days * 864e5 && h(x[0]) < h(t));
  if (coins > 0) out.push([t, sig6(coins)]);
  else { const same = (list || []).filter(x => h(x[0]) === h(t)); out.push(...same); }
  return out;
}

/* ---------- calculator formulas ---------- */
/* isolated margin, no added margin: the price where margin + loss equals the maintenance margin */
function liqPrice(entry, lev, dir, mmr = LIQ.mmr) { return dir > 0 ? entry * (1 - 1 / lev) / (1 - mmr) : entry * (1 + 1 / lev) / (1 + mmr); }
/* size = position value at entry in USDT; feePct per side in % of the value traded on that side */
function pnl(entry, exit, size, lev, dir, feePct) {
  const gross = size * (exit / entry - 1) * dir, fees = size * feePct / 100 + size * exit / entry * feePct / 100, net = gross - fees, margin = size / lev;
  return {gross, fees, net, margin, roe: net / margin * 100, movePct: (exit / entry - 1) * 100};
}
/* targets: [[price, share], ...]; shares are normalised. breakEven: win rate needed if a win earns the blended R and a loss costs 1R, costs included */
function riskReward(entry, stop, targets, feePct) {
  const risk = Math.abs(entry - stop), dir = stop < entry ? 1 : -1, tot = targets.reduce((a, x) => a + x[1], 0);
  if (!(risk > 0) || !(tot > 0)) return null;
  const rs = targets.map(([p, w]) => ({r: (p - entry) * dir / risk, w: w / tot})), gross = rs.reduce((a, x) => a + x.r * x.w, 0), costR = 2 * feePct / 100 * entry / risk;
  const net = gross - costR, loss = 1 + costR;
  return {dir, rs, gross, costR, net, breakEven: net > 0 ? loss / (loss + net) : null};
}

return {P, LIQ, LIMITS, closed, load, flipLevel, flipDist, breakout, sweep, divergence, cross, tfScan, mergeReadings, lastClose, levels, scenario, liqMap, addOi, liqPrice, pnl, riskReward};
});
