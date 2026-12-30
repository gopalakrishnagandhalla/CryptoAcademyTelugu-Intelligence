/* Crypto Academy Telugu · Market analysis module (market structure, liquidity, FVG, order blocks, trend, regime)
   Runs in the browser (window.CATAnalysis, needs engine.js first) and in Node (require, pass the engine in).

   Every function works on CLOSED candles only and never looks ahead:
   - a swing at candle i is only "known" at candle i + k (confirmedAt), and later logic only uses swings
     whose confirmedAt is at or before the candle being evaluated.
   - breaks (BOS / CHoCH) need a candle CLOSE beyond the level, not a wick.
   Candle input: rows [openTime, open, high, low, close, volume, ...] oldest first (Bitget / Binance kline layout).
   Everything here describes price. Nothing here knows real exchange orders: liquidity zones are INFERRED from
   swing highs / lows, not read from any order book. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.CATAnalysis = factory(root.CATEngine);
})(typeof self !== 'undefined' ? self : this, function (E) {
'use strict';

/* ---------- documented parameters (also shown on the Market page) ---------- */
const PARAMS = {
  swingK: 3,          // candles on EACH side that a swing high/low must beat (higher = fewer, bigger swings)
  equalTolPct: 0.10,  // two swing highs (or lows) within 0.10% of each other count as "equal" (resting liquidity)
  obLookback: 10,     // order block: last opposite-colour candle within 10 candles before the break candle
  fvgMinPct: 0.05,    // ignore gaps smaller than 0.05% of price
  volHigh: 1.5, volLow: 0.7,   // volume vs its 20-candle average
  adxTrend: 20, adxStrong: 30  // ADX levels for "trending" and "strong trend"
};

const cols = rows => {
  const n = rows.length, d = {n, t: new Array(n), o: new Array(n), h: new Array(n), l: new Array(n), c: new Array(n), v: new Array(n)};
  for (let i = 0; i < n; i++) { const r = rows[i]; d.t[i] = +r[0]; d.o[i] = +r[1]; d.h[i] = +r[2]; d.l[i] = +r[3]; d.c[i] = +r[4]; d.v[i] = +r[5] || 0; }
  return d;
};
const last = a => { for (let i = a.length - 1; i >= 0; i--) if (Number.isFinite(a[i])) return a[i]; return NaN; };

/* ---------- swings ----------
   Swing high at i: high[i] is the highest high of candles i-k .. i+k (the signal engine's rule), and strictly
   higher than the k candles on its left, so equal tops count once.
   It becomes known at candle i + k, the moment the k-th candle on its right has closed. */
function swings(d, k = PARAMS.swingK) {
  const out = [];
  for (let i = k; i < d.n - k; i++) {
    let hi = true, lo = true;
    // ties: the FIRST of two equal highs (lows) is the swing, so a flat top is not counted twice
    for (let j = i - k; j < i; j++) { if (d.h[j] >= d.h[i]) hi = false; if (d.l[j] <= d.l[i]) lo = false; }
    for (let j = i + 1; j <= i + k; j++) { if (d.h[j] > d.h[i]) hi = false; if (d.l[j] < d.l[i]) lo = false; }
    if (hi) out.push({i, t: d.t[i], type: 'H', price: d.h[i], confirmedAt: i + k});
    if (lo) out.push({i, t: d.t[i], type: 'L', price: d.l[i], confirmedAt: i + k});
  }
  return out;
}

/* ---------- market structure ----------
   Labels each swing against the previous swing of the same type: HH / LH for highs, HL / LL for lows.
   Walks the candles in time order; at candle i only swings with confirmedAt <= i exist.
   Break of structure: a candle CLOSES above the latest confirmed swing high (bullish) or below the latest
   confirmed swing low (bearish). It is a BOS when it continues the current trend and a CHoCH (change of
   character) when it reverses it. Each swing level can be broken only once.
   buffer(i): optional extra distance in price the close must clear (used by smc.js). `was` = the trend before the break,
   `label` = the label of the broken swing (HH / LH / HL / LL). */
function structure(d, k = PARAMS.swingK, buffer = null) {
  const sw = swings(d, k), labeled = [], events = [];
  let ph = null, pl = null, hiLvl = null, loLvl = null, trend = 0, s = 0;
  const byConfirm = sw.slice().sort((a, b) => a.confirmedAt - b.confirmedAt || a.i - b.i);
  for (let i = 0; i < d.n; i++) {
    while (s < byConfirm.length && byConfirm[s].confirmedAt <= i) {
      const x = Object.assign({}, byConfirm[s++]);
      if (x.type === 'H') { x.label = ph == null ? 'H' : x.price > ph.price ? 'HH' : 'LH'; ph = x; hiLvl = {price: x.price, i: x.i, label: x.label, used: false}; }
      else { x.label = pl == null ? 'L' : x.price > pl.price ? 'HL' : 'LL'; pl = x; loLvl = {price: x.price, i: x.i, label: x.label, used: false}; }
      labeled.push(x);
    }
    const b = buffer ? buffer(i) || 0 : 0;
    if (hiLvl && !hiLvl.used && i > hiLvl.i && d.c[i] > hiLvl.price + b) {
      events.push({i, t: d.t[i], type: trend < 0 ? 'CHoCH' : 'BOS', dir: 1, level: hiLvl.price, swingIndex: hiLvl.i, was: trend, label: hiLvl.label});
      hiLvl.used = true; trend = 1;
    }
    if (loLvl && !loLvl.used && i > loLvl.i && d.c[i] < loLvl.price - b) {
      events.push({i, t: d.t[i], type: trend > 0 ? 'CHoCH' : 'BOS', dir: -1, level: loLvl.price, swingIndex: loLvl.i, was: trend, label: loLvl.label});
      loLvl.used = true; trend = -1;
    }
  }
  const hs = labeled.filter(x => x.type === 'H'), ls = labeled.filter(x => x.type === 'L');
  return {swings: labeled, events, trend, lastHigh: hs[hs.length - 1] || null, lastLow: ls[ls.length - 1] || null,
    resistance: hs.slice(-3).map(x => x.price), support: ls.slice(-3).map(x => x.price)};
}

/* ---------- fair value gaps ----------
   Bullish FVG at candle i: high of candle i-2 < low of candle i; the gap is [high(i-2), low(i)].
   Bearish FVG at candle i: low of candle i-2 > high of candle i; the gap is [high(i), low(i-2)].
   Fill: how far later candles traded back into the gap (0 = untouched, 1 = fully filled = mitigated). */
function fvgs(d, minPct = PARAMS.fvgMinPct) {
  const out = [];
  for (let i = 2; i < d.n; i++) {
    let g = null;
    if (d.h[i - 2] < d.l[i]) g = {dir: 1, bottom: d.h[i - 2], top: d.l[i]};
    else if (d.l[i - 2] > d.h[i]) g = {dir: -1, bottom: d.h[i], top: d.l[i - 2]};
    if (!g || (g.top - g.bottom) / d.c[i] * 100 < minPct) continue;
    let fill = 0;
    for (let j = i + 1; j < d.n; j++) {
      const into = g.dir > 0 ? (g.top - d.l[j]) / (g.top - g.bottom) : (d.h[j] - g.bottom) / (g.top - g.bottom);
      fill = Math.max(fill, Math.min(1, Math.max(0, into)));
      if (fill >= 1) break;
    }
    out.push(Object.assign(g, {i, t: d.t[i], sizePct: (g.top - g.bottom) / d.c[i] * 100, fill, mitigated: fill >= 1}));
  }
  return out;
}

/* ---------- order blocks ----------
   For every BOS / CHoCH, the order block is the last opposite-colour candle (down-close before a bullish
   break, up-close before a bearish break) among the obLookback candles before the break candle.
   Zone = that candle's low..high. Mitigated: a later candle traded back into the zone.
   Invalidated: a later candle CLOSED through the far side of the zone. */
function orderBlocks(d, events, look = PARAMS.obLookback) {
  const out = [];
  for (const ev of events) {
    let j = -1;
    for (let q = ev.i - 1; q >= Math.max(0, ev.i - look); q--) { if (ev.dir > 0 ? d.c[q] < d.o[q] : d.c[q] > d.o[q]) { j = q; break; } }
    if (j < 0) continue;
    const z = {dir: ev.dir, i: j, t: d.t[j], top: d.h[j], bottom: d.l[j], breakAt: ev.i, from: ev.type, mitigated: false, invalid: false};
    for (let q = ev.i + 1; q < d.n; q++) {
      if (ev.dir > 0) { if (d.l[q] <= z.top) z.mitigated = true; if (d.c[q] < z.bottom) { z.invalid = true; break; } }
      else { if (d.h[q] >= z.bottom) z.mitigated = true; if (d.c[q] > z.top) { z.invalid = true; break; } }
    }
    out.push(z);
  }
  return out;
}

/* ---------- inferred liquidity ----------
   Equal highs / lows: two confirmed swings of the same type within equalTolPct of each other.
   Status of a level after it formed: "untouched"; "swept" = a candle wicked beyond it but CLOSED back inside;
   "taken" = a candle closed beyond it. */
function levelStatus(d, price, side, from) {
  let st = 'untouched', at = null;
  for (let q = from + 1; q < d.n; q++) {
    if (side > 0) { if (d.c[q] > price) return {status: 'taken', at: d.t[q]}; if (d.h[q] > price && st === 'untouched') { st = 'swept'; at = d.t[q]; } }
    else { if (d.c[q] < price) return {status: 'taken', at: d.t[q]}; if (d.l[q] < price && st === 'untouched') { st = 'swept'; at = d.t[q]; } }
  }
  return {status: st, at};
}
function equalLevels(d, sw, tolPct = PARAMS.equalTolPct) {
  const out = [];
  for (const type of ['H', 'L']) {
    const s = sw.filter(x => x.type === type);
    for (let a = 0; a < s.length; a++) for (let b = a + 1; b < s.length; b++) {
      const p1 = s[a].price, p2 = s[b].price;
      if (Math.abs(p1 - p2) / p1 * 100 > tolPct) continue;
      const price = type === 'H' ? Math.max(p1, p2) : Math.min(p1, p2), side = type === 'H' ? 1 : -1;
      out.push(Object.assign({kind: type === 'H' ? 'Equal highs' : 'Equal lows', side, price, t: s[b].t, i: s[b].i}, levelStatus(d, price, side, s[b].confirmedAt)));
    }
  }
  return out;
}
/* previous day / week high and low: from the last CLOSED daily and weekly candles */
function periodLevels(daily, weekly) {
  const out = [];
  const add = (D, name) => {
    if (!D || D.n < 2) return;
    const i = D.n - 1;   // caller passes closed candles only, so the last row is the previous full period
    const end = D.t[i] + (D.t[i] - D.t[i - 1]);   // the period's close time
    out.push({kind: 'Previous ' + name + ' high', side: 1, price: D.h[i], t: D.t[i], end});
    out.push({kind: 'Previous ' + name + ' low', side: -1, price: D.l[i], t: D.t[i], end});
  };
  add(daily, 'day'); add(weekly, 'week');
  return out;
}

/* ---------- trend summary of one timeframe ----------
   EMA alignment: close > EMA20 > EMA50 > EMA200 = bullish stack (5 points), the mirror = bearish stack.
   Strength uses ADX: below adxTrend = ranging, above adxStrong = strong. MACD and RSI are shown as momentum
   readings only; they do not change the trend label (they are correlated with it, so counting them again
   would double-count). */
function trend(d) {
  const e20 = E.ema(d.c, 20), e50 = E.ema(d.c, 50), e200 = E.ema(d.c, 200), r = E.rsi(d.c), a = E.atr(d.h, d.l, d.c), m = E.macdH(d.c), x = E.adx(d.h, d.l, d.c), vs = E.sma(d.v, 20);
  const c = d.c[d.n - 1], f = last(e20), mid = last(e50), slow = last(e200), adxV = last(x);
  let stack = 0;
  if (Number.isFinite(slow)) { stack = (c > f) + (f > mid) + (mid > slow) + (c > slow) - (c < f) - (f < mid) - (mid < slow) - (c < slow); }
  else if (Number.isFinite(mid)) stack = 2 * ((c > f) + (f > mid) - (c < f) - (f < mid));
  const dir = stack >= 3 ? 1 : stack <= -3 ? -1 : 0;
  const strength = !Number.isFinite(adxV) ? 'n/a' : adxV >= PARAMS.adxStrong ? 'strong' : adxV >= PARAMS.adxTrend ? 'trending' : 'ranging';
  const vRatio = d.v[d.n - 1] / last(vs);
  return {dir, stack, label: dir > 0 ? (stack === 4 ? 'Bullish (full EMA stack)' : 'Bullish') : dir < 0 ? (stack === -4 ? 'Bearish (full EMA stack)' : 'Bearish') : 'Mixed',
    close: c, ema20: f, ema50: mid, ema200: slow, rsi: last(r), macdH: last(m), adx: adxV, strength,
    atrPct: last(a) / c * 100, volRatio: vRatio, volume: !Number.isFinite(vRatio) ? 'n/a' : vRatio >= PARAMS.volHigh ? 'high' : vRatio <= PARAMS.volLow ? 'low' : 'normal'};
}

/* ---------- market regime (documented, deterministic) ----------
   Inputs: BTC daily trend (trend()), market breadth (share of coins up over 24h) and BTC daily ATR% history.
   Score, one point each, +1 bullish / -1 bearish:
     1. BTC daily close above / below EMA200
     2. BTC EMA50 above / below EMA200
     3. Breadth: 60%+ of coins up = +1, 40% or fewer = -1
   Score +3 with ADX >= adxStrong = Strong bullish; +2..+3 = Bullish; -2..-3 = Bearish (Strong at -3 with strong ADX);
   anything else = Neutral.
   Volatility: today's BTC ATR% against the median of the last 90 daily ATR% values:
     above 1.5x = High volatility, below 0.7x = Low volatility, otherwise Normal. */
function regime(btcDaily, breadthUpPct) {
  const tr = trend(btcDaily), f = [];
  const p1 = !Number.isFinite(tr.ema200) ? 0 : tr.close > tr.ema200 ? 1 : -1;
  const p2 = !Number.isFinite(tr.ema200) ? 0 : tr.ema50 > tr.ema200 ? 1 : -1;
  const p3 = breadthUpPct == null ? 0 : breadthUpPct >= 60 ? 1 : breadthUpPct <= 40 ? -1 : 0;
  f.push({name: 'BTC daily close vs EMA200', value: Number.isFinite(tr.ema200) ? ((tr.close / tr.ema200 - 1) * 100).toFixed(1) + '%' : 'n/a', effect: p1});
  f.push({name: 'BTC EMA50 vs EMA200', value: Number.isFinite(tr.ema200) ? ((tr.ema50 / tr.ema200 - 1) * 100).toFixed(1) + '%' : 'n/a', effect: p2});
  f.push({name: 'Breadth: coins up in 24h', value: breadthUpPct == null ? 'n/a' : breadthUpPct.toFixed(0) + '%', effect: p3});
  const score = p1 + p2 + p3, strong = Number.isFinite(tr.adx) && tr.adx >= PARAMS.adxStrong;
  f.push({name: 'BTC daily ADX (trend strength)', value: Number.isFinite(tr.adx) ? tr.adx.toFixed(1) : 'n/a', effect: 0});
  const label = score === 3 && strong ? 'Strong bullish' : score >= 2 ? 'Bullish' : score === -3 && strong ? 'Strong bearish' : score <= -2 ? 'Bearish' : 'Neutral';
  const a = E.atr(btcDaily.h, btcDaily.l, btcDaily.c), pct = a.map((v, i) => v / btcDaily.c[i] * 100).filter(Number.isFinite);
  const hist = pct.slice(-91, -1).slice().sort((x, y) => x - y), med = hist.length ? hist[Math.floor(hist.length / 2)] : NaN, now = pct[pct.length - 1];
  const vr = now / med, vol = !Number.isFinite(vr) ? 'n/a' : vr > 1.5 ? 'High volatility' : vr < 0.7 ? 'Low volatility' : 'Normal volatility';
  f.push({name: 'BTC ATR% vs its 90-day median', value: Number.isFinite(vr) ? vr.toFixed(2) + 'x' : 'n/a', effect: 0});
  return {label, score, strong, volatility: vol, factors: f, trend: tr};
}

/* ---------- market breadth from a 24h ticker list ---------- */
function breadth(tickers, minVol = 1e5) {
  const rows = tickers.filter(x => +x.quoteVolume >= minVol && Number.isFinite(+x.priceChangePercent)).map(x => ({sym: x.symbol, chg: +x.priceChangePercent, vol: +x.quoteVolume, price: +x.lastPrice}));
  const up = rows.filter(x => x.chg > 0).length, down = rows.filter(x => x.chg < 0).length;
  const by = (f, dirn) => rows.slice().sort((a, b) => dirn * (f(a) - f(b))).slice(0, 5);
  return {n: rows.length, up, down, flat: rows.length - up - down, upPct: rows.length ? up / rows.length * 100 : null,
    gainers: by(x => x.chg, -1), losers: by(x => x.chg, 1), volume: by(x => x.vol, -1)};
}

/* ---------- full analysis of one coin / timeframe ---------- */
function analyze(rows, opts = {}) {
  const d = cols(rows), k = opts.k || PARAMS.swingK, st = structure(d, k), price = d.c[d.n - 1];
  const fv = fvgs(d).filter(g => !g.mitigated).slice(-6);
  const ob = orderBlocks(d, st.events).filter(z => !z.invalid).slice(-4);
  const liq = equalLevels(d, st.swings).filter(x => x.status !== 'taken').slice(-6)
    .concat(periodLevels(opts.daily ? cols(opts.daily) : null, opts.weekly ? cols(opts.weekly) : null).map(x => Object.assign(x, levelStatusAfter(d, x))));
  for (const x of liq) x.distPct = (x.price / price - 1) * 100;
  return {d, price, trend: trend(d), structure: st, fvgs: fv, orderBlocks: ob, liquidity: liq};
}
// a previous-period level is checked against the candles that came after that period ended
function levelStatusAfter(d, x) {
  let from = -1; for (let q = 0; q < d.n; q++) if (d.t[q] >= x.end) { from = q - 1; break; }
  return from < 0 ? {status: 'untouched', at: null} : levelStatus(d, x.price, x.side, from);
}

/* ---------- trade statistics (one formula for the daily backtest, the Lab page and their tests) ----------
   tr: [{xt exit time, res 'W'|'L'|'E' (all at 3R), net, pres 'win'|'be'|'loss'|'exp' (half at 1R plan), pnet}]
   avgR / totalR / pf / maxDD use the plan result after costs; hit3R uses wins / (wins + losses) of the all-at-3R
   version, with a Wilson 95% interval; avgRci is a normal 95% interval on the mean. */
function btStats(tr) {
  const n = tr.length; if (!n) return {n: 0};
  let pos = 0, sw = 0, nw = 0, sl = 0, nl = 0, dsq = 0, wrun = 0, wbest = 0, gsum = 0, gknown = 0, w = 0, l = 0, pw = 0, be = 0, pl = 0, sum = 0, sumF = 0, sq = 0, gp = 0, gl = 0, run = 0, worst = 0, cum = 0, peak = 0, dd = 0;
  for (const t of [...tr].sort((a, b) => a.xt - b.xt)) {
    if (t.res === 'W') w++; else if (t.res === 'L') l++;
    if (t.pres === 'win') pw++; else if (t.pres === 'be') be++; else if (t.pres === 'loss') pl++;
    if (t.pnet > 0) { pos++; sw += t.pnet; nw++; wrun++; wbest = Math.max(wbest, wrun); } else { wrun = 0; if (t.pnet < 0) { sl -= t.pnet; nl++; } }
    if (t.pnet < 0) dsq += t.pnet * t.pnet;
    if (Number.isFinite(t.cost)) { gsum += t.pnet + t.cost; gknown++; }
    sum += t.pnet; sumF += t.net; sq += t.pnet * t.pnet; if (t.pnet > 0) gp += t.pnet; else gl -= t.pnet;
    run = t.pres === 'loss' ? run + 1 : 0; worst = Math.max(worst, run);
    cum += t.pnet; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum);
  }
  const avg = sum / n, sd = Math.sqrt(Math.max(0, sq / n - avg * avg)), ci = 1.96 * sd / Math.sqrt(n);
  const p = w + l ? w / (w + l) : 0, z = 1.96, m = w + l, wil = m ? [(p + z * z / (2 * m) - z * Math.sqrt(p * (1 - p) / m + z * z / (4 * m * m))) / (1 + z * z / m), (p + z * z / (2 * m) + z * Math.sqrt(p * (1 - p) / m + z * z / (4 * m * m))) / (1 + z * z / m)] : [0, 0];
  const f2 = x => +x.toFixed(2), f3 = x => +x.toFixed(3);
  // posRate: share of trades that ended with a profit after costs (the plain "win rate")
  // per-trade Sharpe (mean / standard deviation) and Sortino (mean / downside deviation); not annualised
  const extra = {avgWin: nw ? f3(sw / nw) : 0, avgLoss: nl ? f3(sl / nl) : 0, maxWinRun: wbest, sharpe: sd ? f3(avg / sd) : null, sortino: dsq ? f3(avg / Math.sqrt(dsq / n)) : null,
    recovery: dd ? f2(sum / dd) : null, grossAvgR: gknown === n ? f3(gsum / n) : null};
  return {n, ...extra, posRate: f3(pos / n), hit3R: f3(p), hit3Rci: wil.map(f3), planWin: f3(pw / n), planBE: f3(be / n), planLoss: f3(pl / n), avgR: f3(avg), avgRci: [f3(avg - ci), f3(avg + ci)], avgFullR: f3(sumF / n), totalR: f2(sum), pf: gl ? f2(gp / gl) : null, maxDD: f2(dd), maxLossRun: worst};
}
/* equity and drawdown series (cumulative plan R in exit order) */
function equityCurve(tr) {
  let cum = 0, peak = 0; const out = [];
  for (const t of [...tr].sort((a, b) => a.xt - b.xt)) { cum += t.pnet; peak = Math.max(peak, cum); out.push([t.xt, +cum.toFixed(3), +(cum - peak).toFixed(3)]); }
  return out;
}
/* journal statistics on net R: rows [{r, t}] (t = trade time, used for ordering) */
function rStats(rows) {
  const n = rows.length; if (!n) return {n: 0};
  let wins = 0, losses = 0, sw = 0, sl = 0, sum = 0, cum = 0, peak = 0, dd = 0, run = 0, worst = 0;
  for (const x of [...rows].sort((a, b) => (a.t || 0) - (b.t || 0))) {
    const r = +x.r || 0; sum += r;
    if (r > 0) { wins++; sw += r; run = 0; } else if (r < 0) { losses++; sl -= r; run++; worst = Math.max(worst, run); } else run = 0;
    cum += r; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum);
  }
  const winRate = wins / n, avgWin = wins ? sw / wins : 0, avgLoss = losses ? sl / losses : 0;
  return {n, wins, losses, winRate, avgWin, avgLoss, expectancy: sum / n, totalR: sum, pf: sl ? sw / sl : (sw > 0 ? Infinity : null), maxDD: dd, maxLossRun: worst,
    // win rate needed to break even with these average win / loss sizes
    breakEvenWinRate: avgWin + avgLoss > 0 ? avgLoss / (avgWin + avgLoss) : null};
}

return {PARAMS, btStats, equityCurve, rStats, cols, swings, structure, fvgs, orderBlocks, equalLevels, periodLevels, levelStatus, trend, regime, breadth, analyze};
});
