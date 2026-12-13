// Tests for indicators, market structure, liquidity, FVG, order blocks, regime, breadth and position sizing.
// Hand-derived expected values where possible, plus real Bitget fixtures (tests/fixtures) for no-look-ahead checks.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire(import.meta.url);
const E = require('../assets/engine.js');
const A = require('../assets/analysis.js')(E);
const fx = name => JSON.parse(readFileSync(new URL('./fixtures/' + name, import.meta.url))).rows;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, expected ${b} ± ${tol}`);
let n = 0; const test = (name, f) => { f(); n++; };
const row = (t, o, h, l, c, v = 100) => [t, o, h, l, c, v];
const series = closes => closes.map((c, i) => row(i * 36e5, i ? closes[i - 1] : c, Math.max(c, i ? closes[i - 1] : c) + 0.5, Math.min(c, i ? closes[i - 1] : c) - 0.5, c));

/* ---------- indicators ---------- */
test('EMA of a constant series is the constant; EMA seeds with the SMA', () => {
  const e = E.ema(Array(30).fill(7), 10); near(e[29], 7, 1e-12, 'ema const');
  const v = [1, 2, 3, 4, 5, 6], e3 = E.ema(v, 3);
  near(e3[2], 2, 1e-12, 'seed = SMA(1,2,3)'); near(e3[3], 3, 1e-12, 'ema step 4*0.5+2*0.5'); near(e3[5], 5, 1e-12, 'ema step');
});
test('RSI (Wilder) matches the hand calculation on the classic 15-close example', () => {
  const c = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
  // 14 changes: gains sum 3.34 → avg 0.238571; losses sum 1.40 → avg 0.1; RS 2.385714; RSI 70.4641
  near(E.rsi(c, 14)[14], 70.4641, 0.01, 'rsi');
  assert.equal(E.rsi(Array.from({length: 30}, (_, i) => i), 14)[29], 100, 'only gains → 100');
  near(E.rsi(Array.from({length: 30}, (_, i) => 30 - i), 14)[29], 0, 1e-9, 'only losses → 0');
});
test('ATR of candles with a constant 2-point range and no gaps is 2', () => {
  const rows = Array.from({length: 40}, (_, i) => row(i, 10, 11, 9, 10)), d = A.cols(rows);
  near(E.atr(d.h, d.l, d.c)[39], 2, 1e-12, 'atr');
});
test('MACD histogram is 0 on a flat series and positive in a steady up-move', () => {
  near(E.macdH(Array(80).fill(5))[79], 0, 1e-12, 'flat macd');
  const up = Array.from({length: 80}, (_, i) => 100 * Math.pow(1.01, i));
  assert.ok(E.macdH(up)[79] > 0, 'accelerating up-move → positive histogram');
});
test('ADX is high in a one-way trend and low in a zigzag range', () => {
  const tr = A.cols(series(Array.from({length: 80}, (_, i) => 100 + i * 2)));
  assert.ok(E.adx(tr.h, tr.l, tr.c)[79] > 40, 'trend ADX');
  const zz = A.cols(series(Array.from({length: 120}, (_, i) => 100 + 3 * Math.sin(i * 0.9))));   // oscillating range
  assert.ok(E.adx(zz.h, zz.l, zz.c)[119] < 20, 'range ADX ' + E.adx(zz.h, zz.l, zz.c)[119]);
});

/* ---------- swings and structure ---------- */
const zig = [10, 11, 12, 13, 12, 11, 12, 13, 14, 15, 14, 13, 14, 15, 16, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8];
test('swing points are confirmed k candles later and never inside the last k candles', () => {
  const d = A.cols(series(zig)), s = A.swings(d, 2);
  for (const x of s) { assert.equal(x.confirmedAt, x.i + 2); assert.ok(x.i <= d.n - 3, 'no swing in the last k candles'); }
  assert.deepEqual(s.filter(x => x.type === 'H').map(x => x.i), [3, 9, 15]);
  assert.deepEqual(s.filter(x => x.type === 'L').map(x => x.i), [5, 11]);
});
test('structure labels HH/HL in an up-trend, BOS on the way up, CHoCH on the reversal', () => {
  const st = A.structure(A.cols(series(zig)), 2);
  assert.deepEqual(st.swings.filter(x => x.type === 'H').map(x => x.label), ['H', 'HH', 'HH']);
  assert.deepEqual(st.swings.filter(x => x.type === 'L').map(x => x.label), ['L', 'HL']);
  const ev = st.events.map(e => e.type + (e.dir > 0 ? '+' : '-'));
  assert.deepEqual(ev, ['BOS+', 'BOS+', 'CHoCH-'], 'events ' + ev);
  assert.equal(st.trend, -1);
});
test('no look-ahead: structure on a prefix of real BTC 4H data equals the full run up to that point', () => {
  const rows = fx('btcusdt-4h.json'), full = A.structure(A.cols(rows), 3);
  for (const cut of [150, 250, 330]) {
    const part = A.structure(A.cols(rows.slice(0, cut)), 3);
    const fe = full.events.filter(e => e.i < cut).map(e => `${e.i}${e.type}${e.dir}`), pe = part.events.map(e => `${e.i}${e.type}${e.dir}`);
    assert.deepEqual(pe, fe, 'events up to ' + cut);
    const fs = full.swings.filter(x => x.confirmedAt < cut).map(x => x.i + x.label), ps = part.swings.map(x => x.i + x.label);
    assert.deepEqual(ps, fs, 'swings up to ' + cut);
  }
  assert.ok(full.events.length > 5, 'real data has breaks');
});

/* ---------- FVG, order blocks, liquidity ---------- */
test('bullish FVG boundaries, size and fill percentage', () => {
  const rows = [row(0, 100, 101, 99, 100.5), row(1, 100.5, 106, 100.4, 105.5), row(2, 105.5, 108, 103, 107), row(3, 107, 107.5, 102, 106)];
  const g = A.fvgs(A.cols(rows))[0];
  assert.equal(g.dir, 1); assert.equal(g.bottom, 101); assert.equal(g.top, 103);
  near(g.fill, 0.5, 1e-12, 'candle 3 low 102 fills half of 101..103'); assert.equal(g.mitigated, false);
});
test('order block = last down-close candle before a bullish break; mitigation when price returns', () => {
  const closes = [100, 102, 104, 103, 101, 99, 98, 99, 101, 103, 105, 107, 106, 104, 103];
  const d = A.cols(series(closes)), st = A.structure(d, 2), ob = A.orderBlocks(d, st.events);
  const bull = ob.find(z => z.dir > 0); assert.ok(bull, 'found a bullish order block');
  assert.ok(d.c[bull.i] < d.o[bull.i], 'down-close candle'); assert.ok(bull.i < bull.breakAt);
});
test('equal highs are found within the tolerance and marked swept, then taken', () => {
  const closes = [10, 11, 12, 11, 10, 11, 12.005, 11, 10, 9, 10, 11];
  const d = A.cols(series(closes)), sw = A.swings(d, 2), eq = A.equalLevels(d, sw, 0.1);
  const h = eq.find(x => x.kind === 'Equal highs'); assert.ok(h, 'equal highs');
  assert.equal(h.status, 'untouched');
  const s = A.levelStatus(A.cols([...series(closes), row(99, 11, h.price + 1, 10.9, h.price - 0.2)]), h.price, 1, d.n - 1);
  assert.equal(s.status, 'swept', 'wick above, close below');
  const t = A.levelStatus(A.cols([...series(closes), row(99, 11, h.price + 1, 10.9, h.price + 0.5)]), h.price, 1, d.n - 1);
  assert.equal(t.status, 'taken', 'close above');
});
test('previous day / week levels come from the last closed candle', () => {
  const D = A.cols(fx('btcusdt-1d.json')), W = A.cols(fx('ethusdt-1w.json')), lv = A.periodLevels(D, W);
  assert.equal(lv.find(x => x.kind === 'Previous day high').price, D.h[D.n - 1]);
  assert.equal(lv.find(x => x.kind === 'Previous week low').price, W.l[W.n - 1]);
});

/* ---------- trend, regime, breadth ---------- */
test('trend summary on real BTC daily data returns finite readings and a documented label', () => {
  const tr = A.trend(A.cols(fx('btcusdt-1d.json')));
  for (const k of ['rsi', 'adx', 'atrPct', 'ema200']) assert.ok(Number.isFinite(tr[k]), k);
  assert.ok(['Bullish', 'Bearish', 'Mixed', 'Bullish (full EMA stack)', 'Bearish (full EMA stack)'].includes(tr.label));
  assert.equal(tr.dir, tr.stack >= 3 ? 1 : tr.stack <= -3 ? -1 : 0);
});
test('regime rules: synthetic strong up-trend with broad breadth is bullish, the mirror is bearish', () => {
  const up = A.cols(series(Array.from({length: 260}, (_, i) => 100 + i)));
  assert.match(A.regime(up, 75).label, /bullish/i);
  const dn = A.cols(series(Array.from({length: 260}, (_, i) => 400 - i)));
  assert.match(A.regime(dn, 20).label, /bearish/i);
  assert.equal(A.regime(up, null).factors.length, 5);
});
test('breadth counts advancers, decliners and ignores illiquid rows', () => {
  const b = A.breadth([{symbol: 'A', priceChangePercent: '2', quoteVolume: '5e6', lastPrice: '1'}, {symbol: 'B', priceChangePercent: '-1', quoteVolume: '5e6', lastPrice: '1'}, {symbol: 'C', priceChangePercent: '9', quoteVolume: '10', lastPrice: '1'}]);
  assert.equal(b.n, 2); assert.equal(b.up, 1); assert.equal(b.down, 1); assert.equal(b.upPct, 50); assert.equal(b.gainers[0].sym, 'A');
});

/* ---------- position sizing (used by cards, copy text, paper trades and the risk calculator) ---------- */
test('position size: loss at the stop plus round-trip costs equals the planned risk', () => {
  const k = E.sizePosition({acct: 1000, pct: 1, lev: 10}, 100, 98, 0.1);
  near(k.risk, 10, 1e-9, 'risk $10'); near(k.size, 10 / (0.02 + 0.002), 1e-9, 'size'); near(k.fees, k.size * 0.002, 1e-9, 'fees');
  near(k.qty, k.size / 100, 1e-12, 'qty'); assert.equal(k.lev, 1); assert.equal(k.capped, false);
  near(k.atR(3), k.size * 0.02 * 3 - k.fees, 1e-9, 'net at 3R');
  near(k.plan, k.atR(0.5 * 1 + 0.5 * 3), 1e-9, 'plan = half at 1R, half at 3R');
});
test('leverage cap limits the size, so real risk drops below plan, and leverage never changes price risk', () => {
  const k = E.sizePosition({acct: 1000, pct: 1, lev: 2}, 100, 99.9, 0.1);
  assert.equal(k.capped, true); near(k.size, 2000, 1e-9, 'capped at acct × lev'); assert.ok(k.risk < 10);
  const a = E.sizePosition({acct: 1000, pct: 1, lev: 5}, 100, 95, 0.1), b = E.sizePosition({acct: 1000, pct: 1, lev: 20}, 100, 95, 0.1);
  near(a.risk, b.risk, 1e-9, 'same risk at 5x and 20x'); near(a.size, b.size, 1e-9, 'same size');
});
test('the browser and the backtest use the same per-side cost', () => {
  assert.equal(E.sizePosition({acct: 1000, pct: 1, lev: 5}, 100, 98).fees, E.sizePosition({acct: 1000, pct: 1, lev: 5}, 100, 98, E.CONF.costPct).fees);
});

/* ---------- trade statistics shared by the backtest, the Lab page and the journal ---------- */
test('backtest statistics match a hand calculation', () => {
  const tr = [{xt: 1, res: 'W', net: 3, pres: 'win', pnet: 1}, {xt: 2, res: 'L', net: -1, pres: 'loss', pnet: -1},
    {xt: 3, res: 'W', net: 3, pres: 'win', pnet: 2}, {xt: 4, res: 'L', net: -1.04, pres: 'loss', pnet: -1.04}];
  const s = A.btStats(tr);
  assert.equal(s.n, 4); near(s.avgR, 0.24, 1e-9, 'avg'); near(s.totalR, 0.96, 1e-9, 'total'); near(s.pf, 1.47, 1e-9, 'pf 3 / 2.04');
  near(s.maxDD, 1.04, 1e-9, 'peak 2 → 0.96'); assert.equal(s.maxLossRun, 1);
  near(s.avgWin, 1.5, 1e-9, 'avg win (1+2)/2'); near(s.avgLoss, 1.02, 1e-9, 'avg loss'); assert.equal(s.maxWinRun, 1); near(s.recovery, 0.92, 1e-9, 'recovery 0.96/1.04');
  near(s.sharpe, 0.24 / Math.sqrt((1 + 1 + 4 + 1.0816) / 4 - 0.0576), 1e-3, 'sharpe'); near(s.sortino, 0.24 / Math.sqrt((1 + 1.0816) / 4), 1e-3, 'sortino'); assert.equal(s.grossAvgR, null, 'gross needs costs');
  near(A.btStats(tr.map(t => ({...t, cost: 0.1}))).grossAvgR, 0.34, 1e-9, 'gross = net + cost'); near(s.hit3R, 0.5, 1e-9, 'hit rate'); near(s.planLoss, 0.5, 1e-9, 'plan loss');
  assert.deepEqual(A.btStats([]), {n: 0});
  const eq = A.equityCurve(tr); assert.deepEqual(eq.map(x => x[1]), [1, 0, 2, 0.96]); near(eq[3][2], -1.04, 1e-9, 'drawdown series');
});
test('journal statistics: expectancy, profit factor, drawdown, streak and break-even win rate', () => {
  const s = A.rStats([{r: 2, t: 1}, {r: -1, t: 2}, {r: -1, t: 3}, {r: 0.5, t: 4}]);
  near(s.winRate, 0.5, 1e-12, 'win rate'); near(s.avgWin, 1.25, 1e-12, 'avg win'); near(s.avgLoss, 1, 1e-12, 'avg loss');
  near(s.expectancy, 0.125, 1e-12, 'expectancy'); near(s.pf, 1.25, 1e-12, 'pf'); near(s.maxDD, 2, 1e-12, 'dd'); assert.equal(s.maxLossRun, 2);
  near(s.breakEvenWinRate, 1 / 2.25, 1e-12, 'break-even');
  assert.equal(A.rStats([{r: 1, t: 1}]).pf, Infinity);
});

/* ---------- research strategies use the live execution path and never look ahead ---------- */
const {strategies} = await import('../scripts/research.mjs');
test('research rules return valid trades on real data, with the stop on the loss side, TP1 at 1R and the final target where the rule says', () => {
  const rows = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]), d = E.prep(rows, E.TF['4h']);
  const ctx = () => ({hd: null, hd2: null, bd: 0, reg: null, fng: null, htf: false, isBTC: true, f: E.CONF.filters, explain: false});
  for (const st of strategies(E)) {
    const tr = E.backtest(d, ctx, E.TF['4h'], {sig: st.sig});
    for (const t of tr) { assert.ok(Number.isFinite(t.pnet) && Number.isFinite(t.cost) && t.cost > 0, st.id); assert.ok(t.xt >= t.t, st.id); assert.ok(t.rr >= 2 && t.rr <= 5, st.id + ' recorded target ' + t.rr); }
    for (let i = d.start; i < d.n; i++) {
      const s = st.sig(d, i, ctx()); if (!s) continue;
      assert.ok((s.entry - s.sl) * s.dir > 0, st.id + ' stop side'); const rr = s.tpR > 0 ? s.tpR : 3; assert.ok(rr >= 2 && rr <= 5, st.id + ' target between 2R and 5R'); near(s.tp2, s.entry + s.dir * rr * s.R, 1e-9, st.id + ' tp2'); near(s.tp1, s.entry + s.dir * s.R, 1e-9, st.id + ' tp1');
    }
  }
  // no look-ahead: the sweep rule gives the same answer on a prefix of the data
  const sw = strategies(E).find(x => x.id === 'sweep-reversal'), cut = 330, dp = E.prep(rows.slice(0, cut), E.TF['4h']);
  for (let i = dp.start; i < cut - 1; i++) {
    const a = sw.sig(d, i, ctx()), b = sw.sig(dp, i, ctx());
    assert.equal(!!a, !!b, 'sweep at ' + i); if (a) near(a.sl, b.sl, 1e-9, 'sweep stop at ' + i);
  }
});

test('execution keeps the live 3R target unless a research rule sets its own', () => {
  const rows = Array.from({length: 40}, (_, i) => [i * 36e5, 100, 101, 99, 100, 10, (i + 1) * 36e5 - 1]), d = E.prep(rows, E.TF['1h']);
  const s = {dir: 1, entry: 100, sl: 98, R: 2};
  const live = E.execute(d, s, 30); near(live.tp2, 100 + 3 * live.R, 1e-9, 'live target 3R'); near(live.tp1, 100 + live.R, 1e-9, 'tp1 1R');
  const r = E.execute(d, Object.assign({}, s, {tpR: 4.5}), 30); near(r.tp2, 100 + 4.5 * r.R, 1e-9, 'research target');
  assert.equal(A.btStats([{xt: 1, res: 'L', net: -1, pres: 'loss', pnet: -1}, {xt: 2, res: 'W', net: 3, pres: 'win', pnet: 2}]).posRate, 0.5);
});

test('live target: next swing level beyond 1.2R, 0.1R before it, at most 5R; under 2R the setup is blocked', () => {
  // a swing high at 110 (candle 20, confirmed at 23), then a pullback; entry 100 with R 2 → level at 5R → target 4.9R
  const mk = hs => hs.map((h, i) => [i * 144e5, h - 1, h, h - 2, h - 1, 10, (i + 1) * 144e5 - 1]);
  const hs = Array.from({length: 40}, (_, i) => i === 20 ? 110 : 101);
  const d = E.prep(mk(hs), E.TF['4h']);
  near(E.swingTarget(d, 35, 1, 100, 2), 4.9, 1e-9, 'level at 5R');
  near(E.swingTarget(d, 35, 1, 100, 4), 2.4, 1e-9, 'level at 2.5R');
  near(E.swingTarget(d, 35, 1, 100, 6), 5 / 3 - 0.1, 1e-9, 'level at 1.67R: under 2R, sig() blocks it');
  near(E.swingTarget(d, 35, 1, 100, 1), 5, 1e-9, 'level at 10R: capped at 5R');
  near(E.swingTarget(d, 22, 1, 100, 2), 5, 1e-9, 'swing not yet confirmed at candle 22: not used (no look-ahead)');
  const k = E.sizePosition({acct: 1000, pct: 1, lev: 5}, 100, 98, 0.1, 4);
  near(k.plan, k.atR(0.5 + 0.5 * 4), 1e-9, 'plan uses the trade target'); assert.equal(k.rr, 4);
});

test('Intelligence Gate agrees with the live rule on every candle of real data, for every filter context', () => {
  const rows = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]), d = E.prep(rows, E.TF['4h']);
  const ctxs = [{hd: 1, reg: 1, fng: 30}, {hd: -1, reg: -1, fng: 30}, {hd: 1, reg: -1, fng: 60}, {hd: -1, reg: -1, fng: 10}, {hd: null, reg: null, fng: null}];
  let cands = 0, agreed = 0;
  for (const c0 of ctxs) {
    const ctx = Object.assign({htf: true, isBTC: true, f: E.CONF.filters, explain: true}, c0);
    for (let i = d.start; i < d.n - 1; i++) {
      const g = E.gateCheck(d, i, ctx), s = E.sig(d, i, ctx);
      if (!g) assert.equal(s, null, 'no gate candidate but sig fired, candle ' + i);
      else assert.ok(s || g.failed.includes('priceFloor'), 'gate candidate but sig saw nothing, candle ' + i);
      if (!g) continue; cands++;
      const trendRoom = g.checks.filter(x => x.mandatory && ['A', 'F'].includes(x.layer));
      const pass = trendRoom.every(x => x.pass !== false);
      if (s) { assert.equal(!s.blocked, pass, 'candle ' + i + ' ' + JSON.stringify(g.failed) + ' vs ' + s.blocked); agreed++; }
      if (s && !s.blocked) near(s.tpR, g.tpR, 1e-9, 'same target');
    }
  }
  assert.ok(cands > 20 && agreed === cands, `checked ${cands} candidates`);
});
test('gate data checks: gaps, unclosed candles and illiquid coins are mandatory failures', () => {
  const rows = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]);
  const d = E.prep(rows, E.TF['4h']), ctx = {hd: null, reg: null, fng: null, htf: false};
  let i = d.n - 2; while (i > d.start && !E.gateCheck(d, i, ctx)) i--;
  const ok = E.gateCheck(d, i, ctx, {quoteVolume: 5e6, spreadBps: 2, minQuoteVolumeUsd: 1e6, maxSpreadBps: 25, now: d.ct[i] + 1});
  assert.ok(!ok.failed.includes('gaps') && !ok.failed.includes('closed') && !ok.failed.includes('volume24h'));
  const thin = E.gateCheck(d, i, ctx, {quoteVolume: 1e5, spreadBps: 60, minQuoteVolumeUsd: 1e6, maxSpreadBps: 25, now: d.ct[i] - 1});
  for (const k of ['volume24h', 'spread', 'closed']) assert.ok(thin.failed.includes(k), k);
  const gapRows = rows.slice(); gapRows.splice(i - 5, 1); const dg = E.prep(gapRows, E.TF['4h']);
  const gg = E.gateCheck(dg, i - 1, ctx); if (gg) assert.ok(gg.failed.includes('gaps'), 'missing candle detected');
});

test('order book: depth within 1%, imbalance and market-order slippage match a hand calculation', () => {
  const book = {bids: [[99.9, 10], [99.5, 20], [98, 100]], asks: [[100.1, 10], [100.5, 20], [103, 100]]};
  const b = E.bookStats(book, [1000, 5000]);
  near(b.mid, 100, 1e-12, 'mid'); near(b.spreadBps, 20, 1e-9, 'spread 0.2 / 100');
  near(b.bid1, 99.9 * 10 + 99.5 * 20, 1e-9, 'bids within 1%'); near(b.ask1, 100.1 * 10 + 100.5 * 20, 1e-9, 'asks within 1%');
  near(b.imbalance, (b.bid1 - b.ask1) / (b.bid1 + b.ask1), 1e-12, 'imbalance');
  // $1,000 buy: 1001 available at 100.1 → fills all at 100.1 → 10 bps
  near(b.buy1000, 10, 1e-9, 'buy slippage');
  // $5,000 buy: 1001 at 100.1, 2010 at 100.5, 1989 at 103 → average vs mid
  const q = 1001 / 100.1 + 2010 / 100.5 + 1989 / 103; near(b.buy5000, (5000 / q - 100) / 100 * 1e4, 1e-6, 'walks the book');
  assert.equal(E.bookStats({bids: [[1, 1]], asks: [[1.1, 1]]}, [1000]).buy1000, null, 'too thin: unknown, never guessed');
  assert.equal(E.bookStats({bids: [], asks: []}), null);
});
const gateFixture = () => { const rows = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]), d = E.prep(rows, E.TF['4h']); const ctx = {hd: null, reg: null, fng: null, htf: false}; let i = d.n - 2; while (i > d.start && !E.gateCheck(d, i, ctx)) i--; return {rows, d, ctx, i}; };
test('gate: missing mandatory data is UNAVAILABLE and blocks approval; it is never counted as a pass', () => {
  const {d, ctx, i} = gateFixture();
  const good = {quoteVolume: 5e7, spreadBps: 1, minQuoteVolumeUsd: 1e6, maxSpreadBps: 25, now: d.ct[i] + 1000, priceAt: d.ct[i] + 500, book: {bid1: 1e6, ask1: 1e6, imbalance: 0, buy2000: 1, sell2000: 1}};
  const ok = E.gateCheck(d, i, ctx, good);
  assert.equal(ok.unavailable.length, 0, 'all inputs present: ' + ok.unavailable);
  for (const [name, patch, key] of [['spread', {spreadBps: null}, 'spread'], ['book', {book: null}, 'slippage'], ['price time', {priceAt: null}, 'freshPrice'], ['sentiment', {fngRequired: true}, 'fng']]) {
    const g = E.gateCheck(d, i, ctx, Object.assign({}, good, patch));
    assert.ok(g.unavailable.includes(key), name + ' → unavailable'); assert.equal(g.mandatoryPass, false, name + ' blocks approval');
  }
});
test('gate: failures of each mandatory input reject (stale price, wide spread, thin volume, slippage, unclosed candle)', () => {
  const {d, ctx, i} = gateFixture();
  const base = {quoteVolume: 5e7, spreadBps: 1, minQuoteVolumeUsd: 1e6, maxSpreadBps: 25, now: d.ct[i] + 1000, priceAt: d.ct[i] + 500, book: {bid1: 1e6, ask1: 1e6, imbalance: 0, buy2000: 1, sell2000: 1}};
  const cases = [['freshPrice', {priceAt: d.ct[i] + 1000 - 10 * 60000}], ['spread', {spreadBps: 40}], ['volume24h', {quoteVolume: 1e5}], ['slippage', {book: {bid1: 1e6, ask1: 1e6, imbalance: 0, buy2000: 40, sell2000: 40}}], ['closed', {now: d.ct[i] - 1}]];
  for (const [key, patch] of cases) { const g = E.gateCheck(d, i, ctx, Object.assign({}, base, patch)); assert.ok(g.failed.includes(key), key + ' fails'); assert.equal(g.mandatoryPass, false); }
  const thin = E.gateCheck(d, i, ctx, Object.assign({}, base, {book: {bid1: 1e6, ask1: 1e6, imbalance: 0, buy2000: null, sell2000: null}}));
  assert.ok(thin.failed.includes('slippage'), 'book too thin to fill $2k = fail');
});
test('gate: duplicate candles and inconsistent candle times are caught', () => {
  const {rows, ctx} = gateFixture();
  const dup = rows.slice(); dup.splice(300, 0, rows[299].slice()); const dd = E.prep(dup, E.TF['4h']);
  let i = dd.n - 2; while (i > 305 && !E.gateCheck(dd, i, ctx)) i--;
  const g = E.gateCheck(dd, i, ctx); if (g && i - 60 <= 300) assert.ok(g.failed.includes('duplicates') || g.failed.includes('gaps'), 'duplicate detected');
  const bad = rows.map((r, k) => k === rows.length - 5 ? [r[0], r[1], r[2], r[3], r[4], r[5], r[6] + 1000] : r), db = E.prep(bad, E.TF['4h']);
  let j = db.n - 2; while (j > db.n - 40 && !E.gateCheck(db, j, ctx)) j--;
  const gb = E.gateCheck(db, j, ctx); if (gb && j >= db.n - 5) assert.ok(gb.failed.includes('timestamps'), 'close-time mismatch detected');
});
test('gate property: any mandatory failure or missing input means no approval, over many random inputs (long and short)', () => {
  // real BTC 4H candles (a downtrend: short candidates) and the same candles mirrored (synthetic test data: long candidates)
  const real = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]), K = 2 * Math.max(...real.map(r => r[2]));
  const mirror = real.map(r => [r[0], K - r[1], K - r[3], K - r[2], K - r[4], r[5], r[6]]);
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = a => a[Math.floor(rnd() * a.length)];
  let longs = 0, shorts = 0;
  for (const d of [E.prep(real, E.TF['4h']), E.prep(mirror, E.TF['4h'])]) for (let i = d.start; i < d.n - 1; i++) for (let k = 0; k < 6; k++) {
    const ctx = {hd: pick([1, -1, 0, null]), reg: pick([1, -1, null]), fng: pick([5, 30, 70, null]), htf: rnd() < 0.7};
    const ex = {quoteVolume: pick([1e5, 5e7]), spreadBps: pick([null, 2, 40]), minQuoteVolumeUsd: 1e6, maxSpreadBps: 25, maxCostR: pick([null, 0.35, 0.01]), now: d.ct[i] + pick([-1, 1000]), priceAt: pick([null, d.ct[i], d.ct[i] - 1e6]), fngRequired: rnd() < 0.5,
      book: pick([null, {bid1: 1e6, ask1: 1e6, imbalance: 0, buy2000: 3, sell2000: 3}, {bid1: 1e3, ask1: 1e3, imbalance: -0.9, buy2000: 50, sell2000: 50}])};
    const g = E.gateCheck(d, i, ctx, ex); if (!g) continue;
    if (g.dir > 0) longs++; else shorts++;
    const bad = g.checks.some(x => x.mandatory && x.pass !== true);
    assert.equal(g.mandatoryPass, !bad, 'mandatoryPass must equal "every mandatory check passed"');
    if (ex.spreadBps === null) assert.equal(g.mandatoryPass, false);
  }
  assert.ok(longs > 10 && shorts > 10, `covered ${longs} long and ${shorts} short candidates`);
});

/* integration: a full scan on fixture data with a fake exchange; checks the verdicts the site publishes */
{
  const withCt = (r, ms) => r.map(x => [...x, x[0] + ms - 1]);
  // cut the real candles right after a 4H breakout candle, so the last closed candle is a gate candidate
  const all4 = fx('btcusdt-4h.json'), d4 = E.prep(withCt(all4, 144e5), E.TF['4h']);
  let cutAt = -1; for (let i = d4.n - 3; i > d4.start + 10; i--) if (E.gateCheck(d4, i, {hd: null, reg: null, fng: null, htf: false})) { cutAt = i; break; }
  assert.ok(cutAt > 0, 'fixture has a breakout candle');
  const k4 = all4.slice(0, cutAt + 2), k1 = fx('btcusdt-1d.json').filter(r => r[0] + 864e5 <= k4[k4.length - 1][0]), kw = fx('ethusdt-1w.json');
  const last = k4[k4.length - 1];
  const mk = (bookOk) => async path => {
    const [p, q] = path.split('?'), Q = Object.fromEntries(new URLSearchParams(q || ''));
    if (p === '/fapi/v1/ticker/24hr') return ['BTCUSDT', 'AAAUSDT'].map(s => ({symbol: s, lastPrice: String(last[4]), priceChangePercent: '1', quoteVolume: '50000000', count: 1, closeTime: Date.now() - 1000, openInterest: '1000'}));
    if (p === '/fapi/v1/ticker/bookTicker') return ['BTCUSDT', 'AAAUSDT'].map(s => ({symbol: s, bidPrice: String(last[4] * 0.9999), askPrice: String(last[4] * 1.0001)}));
    if (p === '/fapi/v1/klines') return Q.interval === '4h' ? withCt(k4, 144e5) : Q.interval === '1d' ? withCt(k1, 864e5) : withCt(kw, 6048e5);
    if (p === '/fapi/v1/depth') { if (!bookOk) throw new Error('depth down'); const m = last[4]; return {bids: [[m * 0.9999, 1e3]], asks: [[m * 1.0001, 1e3]]}; }
    throw new Error('unexpected ' + p);
  };
  for (const bookOk of [true, false]) {
    const sc = await E.scanMarket(mk(bookOk), {market: 'futures', coins: 5, minQuoteVolumeUsd: 1e6, requireSentiment: false, minScore: 60});
    for (const g of sc.candidates) {
      const badM = g.checks.some(x => x.mandatory && x.pass !== true);
      if (g.verdict === 'APPROVED' || g.verdict === 'CONDITIONAL') assert.ok(!badM, 'approved with a failing/missing mandatory check: ' + g.sym + ' ' + JSON.stringify(g.failed));
      if (!bookOk && !g.failed.length) assert.equal(g.verdict, 'WAITING', 'order book unavailable → WAITING');
      if (g.failed.length) assert.equal(g.verdict, 'REJECTED');
    }
    for (const s of sc.setups) if (s.verdict === 'APPROVED') assert.ok(s.gate && !s.gate.failed.length && !s.gate.unavailable.length);
    assert.ok(sc.candidates.length >= 1, 'the scan produced gate candidates to check (' + (bookOk ? 'book ok' : 'book down') + ')');
    if (!bookOk) assert.ok(sc.candidates.some(g => (g.unavailable || []).includes('slippage')), 'missing order book is reported as unavailable');
    assert.ok(Array.isArray(sc.rows) && sc.rows.length === 2 && sc.rows[0].oiUsd > 0, 'scanner rows with current OI');
    // the opportunity track must not change anything on the core track
    const so = await E.scanMarket(mk(bookOk), {market: 'futures', coins: 5, minQuoteVolumeUsd: 1e6, requireSentiment: false, minScore: 60, opportunity: true});
    const core = x => x.filter(s => s.track !== 'opp').map(s => s.id + ':' + s.verdict + ':' + s.score).sort();
    assert.deepEqual(core(so.setups), core(sc.setups), 'core setups unchanged');
    assert.deepEqual(so.candidates.map(g => g.sym + g.tf + g.verdict).sort(), sc.candidates.map(g => g.sym + g.tf + g.verdict).sort(), 'core gate verdicts unchanged');
    for (const s of so.setups.filter(s => s.track === 'opp')) {
      assert.ok(['1h-strict', 'fear-short'].includes(s.oppRule)); assert.equal(s.valid, false);
      if (s.verdict === 'APPROVED') assert.ok(s.gate && !s.gate.failed.length && !s.gate.unavailable.length, 'approved opportunity passed its gate');
    }
  }
  n++;
}

test('market mood: each factor and the label follow the published rule', () => {
  const coins = (n, chg, extra = {}) => Array.from({length: n}, (_, i) => Object.assign({sym: 'C' + i + 'USDT', chg, oiUsd: 1e8 - i, oiChg24: null, funding8: 0.0001}, extra));
  let m = E.marketMood(coins(30, 2), {'1d': 1, '4h': 1});
  assert.deepEqual(m.factors.map(f => f.w), [2, 1, 1, 0, 0]); assert.equal(m.score, 4); assert.equal(m.label, 'bullish');
  m = E.marketMood(coins(30, -2), {'1d': -1, '4h': 0}); assert.equal(m.label, 'bearish'); assert.equal(m.score, -3);
  m = E.marketMood(coins(30, 1), {'1d': 0, '4h': 0}); assert.equal(m.label, 'neutral');
  // OI up 10% on 25 markets with BTC up: +1; same with BTC down: -1; fewer than 20 markets with history: no vote
  const oiUp = coins(25, 1, {oiChg24: 10}); oiUp[0].sym = 'BTCUSDT';
  assert.equal(E.marketMood(oiUp, {}).factors.find(f => f.k === 'oi').w, 1);
  assert.equal(E.marketMood(oiUp.map(r => Object.assign({}, r, {chg: -1})), {}).factors.find(f => f.k === 'oi').w, -1);
  assert.equal(E.marketMood(coins(10, 1, {oiChg24: 10}), {}).factors.find(f => f.k === 'oi').v, null);
  // crowded funding is a squeeze risk against the crowd
  assert.equal(E.marketMood(coins(10, 1, {funding8: 0.001}), {}).factors.find(f => f.k === 'funding').w, -1);
  assert.equal(E.marketMood(coins(10, 1, {funding8: -0.0005}), {}).factors.find(f => f.k === 'funding').w, 1);
});

test('score breakdown: the parts add up to the signal score on every live-rule signal of real data', () => {
  const rows = fx('btcusdt-4h.json').map(r => [...r, r[0] + 144e5 - 1]), K = 2 * Math.max(...rows.map(r => r[2]));
  let checked = 0;
  for (const data of [rows, rows.map(r => [r[0], K - r[1], K - r[3], K - r[2], K - r[4], r[5], r[6]])]) {
    const d = E.prep(data, E.TF['4h']);
    for (const ctx of [{hd: 1, hd2: 1, bd: 1, reg: null, fng: null, htf: true}, {hd: -1, hd2: -1, bd: -1, reg: null, fng: null, htf: true}, {hd: null, reg: null, fng: null, htf: false}])
      for (let i = d.start; i < d.n - 1; i++) { const s = E.sig(d, i, ctx); if (!s || s.blocked) continue; checked++; assert.equal(s.parts.reduce((a, p) => a + p.v, 0), s.score, 'parts sum at ' + i); assert.equal(s.parts[0].k, 'base'); }
  }
  assert.ok(checked > 10, 'checked ' + checked + ' signals');
});

console.log(`Analysis tests passed: ${n}`);
