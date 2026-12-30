// Tests for assets/smc.js: hand-made candles for every rule (long and short), real candles for look-ahead and repeatability.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire(import.meta.url);
const E = require('../assets/engine.js'), A = require('../assets/analysis.js')(E), M = require('../assets/smc.js')(E, A);
const C = M.CONF, M15 = M.M15, T0 = Date.UTC(2026, 0, 5);
let n = 0; const test = (name, f) => { try { f(); } catch (e) { e.message = name + ': ' + e.message; if (!process.env.ALL) throw e; console.log('FAIL', e.message.slice(0, 300), (e.stack.match(/smc\.mjs:\d+:\d+/g) || []).slice(0, 2).join(' ')); return; } n++; };
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
const bar = (o, h, l, c, v = 100) => [o, h, l, c, v], rows = b => b.map((x, i) => [T0 + i * M15, ...x]);
const flip = b => b.map(([o, h, l, c, v]) => [200 - o, 200 - l, 200 - h, 200 - c, v]);   // mirror image: every long case is also a short case
const both = f => { f(1, x => x); f(-1, flip); };
const quiet = (k, p = 100) => Array.from({length: k}, (_, i) => bar(p + (i % 2 ? .1 : -.1), p + .5, p - .5, p + (i % 2 ? -.1 : .1)));

/* real 15M candles: BTC and SOL, about 100 days */
const fix = JSON.parse(readFileSync(new URL('./fixtures/smc-15m.json', import.meta.url))), real = Object.entries(fix.coins);
const loose = M.conf({minScore: 0, use: {rr: false, ctx: false, rsi: false, rvol: false, htf: false}});

test('indicators: EMA, RSI, ATR, ADX by independent formulas', () => {
  const r = real[0][1].slice(0, 400), d = M.indicators(r, M15), c = r.map(x => x[4]), h = r.map(x => x[2]), l = r.map(x => x[3]), k = c.length - 1;
  let e = c.slice(0, 20).reduce((a, b) => a + b) / 20; for (let i = 20; i <= k; i++) e += (c[i] - e) * 2 / 21; near(d.e20[k], e, 1e-6);
  let g = 0, w = 0; for (let i = 1; i <= 14; i++) { const x = c[i] - c[i - 1]; if (x > 0) g += x / 14; else w -= x / 14; } for (let i = 15; i <= k; i++) { const x = c[i] - c[i - 1]; g = (g * 13 + Math.max(x, 0)) / 14; w = (w * 13 + Math.max(-x, 0)) / 14; } near(d.r[k], 100 * g / (g + w), 1e-6);
  const tr = i => Math.max(h[i], c[i - 1]) - Math.min(l[i], c[i - 1]); let a = 0; for (let i = 1; i <= 14; i++) a += tr(i) / 14; for (let i = 15; i <= k; i++) a = (a * 13 + tr(i)) / 14; near(d.a[k], a, 1e-6);
  const up = quiet(5).concat(Array.from({length: 80}, (_, i) => bar(100 + i, 101.2 + i, 99.9 + i, 101 + i))), q = M.indicators(rows(up), M15); assert.ok(q.adx[84] > 80, 'one-way market has a high ADX');
});
test('+DI / -DI, VWAP, Bollinger and MACD', () => {
  const d = M.indicators(real[0][1].slice(0, 400), M15), o = M.optional(d), k = 399; assert.ok(d.di.plus[k] >= 0 && d.di.minus[k] >= 0); const up = M.indicators(rows(quiet(5).concat(Array.from({length: 80}, (_, i) => bar(100 + i, 101.2 + i, 99.9 + i, 101 + i)))), M15); assert.ok(up.di.plus[84] > 50 && up.di.minus[84] < 5);
  let pv = 0, v = 0; for (let i = 0; i <= k; i++) if (Math.floor(d.t[i] / 864e5) === Math.floor(d.t[k] / 864e5)) { pv += (d.h[i] + d.l[i] + d.c[i]) / 3 * d.v[i]; v += d.v[i]; } near(o.vw[k], pv / v, 1e-6);
  const c = d.c.slice(k - 19, k + 1), mean = c.reduce((a, b) => a + b) / 20, sd = Math.sqrt(c.reduce((a, b) => a + (b - mean) ** 2, 0) / 20), b = o.band(k); near(b.mid, mean, 1e-6); near(b.upper, mean + 2 * sd, 1e-5); near(o.mh[k], E.macdH(d.c)[k]);
});
test('inducement: an internal swing in front of the zone that was taken first', () => {
  const b = quiet(20, 110); b[10] = bar(110, 110.3, 106, 110); b[16] = bar(110, 110.2, 105.5, 106.5); const d = M.indicators(rows(b), M15); d.st = A.structure(d, 3);
  const f = (i, top) => M.inducement(d, {dir: 1, i1: 5}, i, {top}); near(f(16, 104).price, 106); assert.equal(f(15, 104), null, 'not taken yet'); assert.equal(f(16, 107), null, 'inside the zone');
});
test('relative volume: this candle against the 20 before it, itself not included', () => { const b = quiet(40); b[39][4] = 300; near(M.indicators(rows(b), M15).rv[39], 3); });
test('swing high / low: known only after 3 closed candles on the right', () => {
  const b = quiet(20); b[10] = bar(100, 105, 99.5, 100); b[14] = bar(100, 100.5, 95, 100); const s = A.swings(A.cols(rows(b)), 3).filter(x => x.price === 105 || x.price === 95);
  assert.deepEqual(s.map(x => [x.type, x.i, x.confirmedAt]), [['H', 10, 13], ['L', 14, 17]]);
  assert.equal(A.swings(A.cols(rows(b.slice(0, 13))), 3).filter(x => x.price === 105).length, 0);
});
test('BOS and CHoCH: a close beyond the swing plus the buffer; a wick is not a break', () => both((dir, f) => {
  const b = quiet(12); b[6] = bar(100, 103, 99.5, 100); b[4] = bar(100, 100.5, 98, 100); const mk = last => A.structure(A.cols(rows(f([...b, last]))), 3, () => 0.2).events.filter(e => e.dir === dir);
  assert.equal(mk(bar(100, 104, 99.9, 102.9)).length, 0); assert.equal(mk(bar(100, 104, 99.9, 103.1)).length, 0); const e = mk(bar(100, 104, 99.9, 103.5)); assert.equal(e.length, 1); assert.equal(e[0].type, 'BOS');
  const z = [...b, bar(100, 100.4, 96, 96.2), ...quiet(3, 97), bar(97, 98.5, 96.5, 97), ...quiet(3, 97), bar(97, 99.5, 96.8, 99.3)], ev = A.structure(A.cols(rows(f(z))), 3).events; const last = ev[ev.length - 1];
  assert.equal(last.dir, dir); assert.equal(last.type, 'CHoCH'); assert.equal(last.was, -dir); assert.equal(last.label, dir > 0 ? 'LH' : 'HL');
}));
test('displacement: body, range and close position all needed', () => both((dir, f) => {
  const at = x => { const d = M.indicators(rows(f([...quiet(30), x])), M15); return M.displacement(d, 30); };
  const ok = at(bar(100, 102.1, 99.9, 102)); assert.equal(ok.dir, dir); assert.ok(ok.rel > 1.2 && ok.atrX > 1);
  assert.equal(at(bar(100, 104, 99.9, 102)), null, 'closes in the middle'); assert.equal(at(bar(100, 100.3, 99.95, 100.25)), null, 'range below 1 ATR');
}));
test('fair value gap: only from the third closed candle, exact borders, minimum width', () => both((dir, f) => {
  const b = [...quiet(30), bar(100, 102.2, 100, 102), bar(102, 103, 101.5, 102.8)], d = M.indicators(rows(f(b)), M15), g = M.gapAt(d, 31, dir);
  near(dir > 0 ? g.bottom : 200 - g.top, 100.5); near(dir > 0 ? g.top : 200 - g.bottom, 101.5); assert.equal(M.gapAt(d, 30, dir), null); assert.equal(M.gapAt(d, 31, -dir), null);
  b[31] = bar(102, 103, 100.55, 102.8); assert.equal(M.gapAt(M.indicators(rows(f(b)), M15), 31, dir), null, 'too narrow');
}));
test('order block: last opposite candle before the displacement, low to open (long) / open to high (short)', () => both((dir, f) => {
  const b = [...quiet(30), bar(100, 100.4, 98.8, 99.2), bar(99.2, 102.2, 99.1, 102)], z = M.orderBlock(M.indicators(rows(f(b)), M15), 31, dir, 31);
  near(dir > 0 ? z.bottom : 200 - z.top, 98.8); near(dir > 0 ? z.top : 200 - z.bottom, 100); assert.equal(z.i, 30);
}));
test('candle shapes, long and short', () => both((dir, f) => {
  const p = (...x) => M.pattern(M.indicators(rows(f([...quiet(5), ...x])), M15), 4 + x.length, dir);
  assert.match(p(bar(100, 100.2, 98.9, 99), bar(98.9, 100.6, 98.8, 100.5)), /engulfing/i);
  assert.match(p(bar(100, 100.3, 98, 100.2)), /Hammer|Shooting star/);
  assert.match(p(bar(102, 102.1, 98.9, 99), bar(98.9, 99.2, 98.6, 98.8), bar(98.9, 101.5, 98.8, 101.2)), /star/i);
  assert.match(p(bar(100, 101.7, 99.9, 101.6)), /momentum/); assert.match(p(bar(100.3, 100.4, 98, 100.2)), /rejection|Hammer|Shooting/i); assert.equal(p(bar(100, 100.6, 99.4, 100)), null);
}));
test('liquidity: equal highs and lows, previous day and week, all known only after they formed', () => {
  const P = M.prepare({m15: real[0][1].slice(0, 6000)}), L = P.d.levels, kinds = new Set(L.map(x => x.kind)); for (const k of ['EQ', 'EXT', 'H1', 'PD', 'PW']) assert.ok(kinds.has(k), k);
  for (const x of L) { assert.ok(P.d.ct[x.from] > x.t); if (x.kind === 'PD') { const day = real[0][1].filter(r => r[0] >= x.t && r[0] < x.t + 864e5); near(x.price, x.side > 0 ? Math.max(...day.map(r => r[2])) : Math.min(...day.map(r => r[3]))); assert.ok(P.d.ct[x.from] >= x.t + 864e5 - 1); assert.equal(x.t % 864e5, 0); } if (x.kind === 'PW') assert.equal(new Date(x.t).getUTCDay(), 1); if (x.kind === 'EQ') assert.ok(x.touches >= 2); }
});

/* one complete long setup, hand-made; mirrored for the short one. All parts that need weeks of candles are switched off */
const U = M.conf({minScore: 0, maxStopPct: 20, maxStopAtr: 20, sweepKinds: ['EXT', 'H1', 'EQ', 'PD', 'PW'], use: {htf: false, ctx: false, rsi: false, rvol: false, rr: false}});
const story = () => { const b = quiet(70); b[45] = bar(100, 100.4, 97, 99.8); b[62] = bar(100, 101.4, 99.8, 100);          // swing low 97 = sell-side liquidity, swing high 101.4
  return [...b, bar(100, 100.2, 98, 98.2), bar(98.2, 98.4, 96.4, 97.6), bar(97.6, 97.9, 97.2, 97.4), bar(97.4, 102.3, 97.3, 102.2), bar(102.2, 103, 101, 102.6),   // sweep · red candle · displacement + break · gap
    bar(102.6, 102.7, 101.6, 101.8), bar(101.8, 102.6, 100.2, 102.4), bar(102.4, 103, 102.2, 102.8), ...Array.from({length: 30}, (_, i) => bar(102.8 + i, 104 + i, 102.6 + i, 103.8 + i))]; };
const go = (b, c = U, o) => { const P = M.prepare({m15: rows(b)}, c); return {P, r: M.run(P, c, Object.assign({keepAll: true}, o))}; };
test('full sequence: sweep → displacement → MSS → gap / block → retest → confirmation → next open', () => both((dir, f) => {
  const {P, r} = go(f(story())), s = r.setups.find(x => x.tc && x.dir === dir); assert.ok(s, 'setup confirmed'); assert.deepEqual(s.log.map(x => x.status), ['LIQUIDITY_SWEPT', 'MSS_CONFIRMED', 'WAITING_FOR_RETEST', 'CONFIRMED', 'ENTRY_TRIGGERED']);
  assert.equal(s.i0, 71); assert.equal(s.i1, 73); assert.equal(s.k0, s.i2 + 1); near(s.entry, P.d.o[s.k0]); assert.ok(s.fvg || s.ob); for (let q = 1; q < s.log.length; q++) assert.ok(s.log[q].t >= s.log[q - 1].t);
  const m = x => dir > 0 ? x : 200 - x; near(m(s.ext), 96.4); near(Math.abs(s.sl - s.ext), Math.max(C.stopAtr * P.d.a[s.i2], 0)); assert.ok(m(s.sl) < 96.4, 'stop beyond the sweep');
  near(s.tps[0][0], s.plan + dir * s.planR); near(s.tps[1][0], s.plan + dir * 2 * s.planR);
  assert.equal(r.setups.filter(x => x.tc && x.dir === dir).length, 1, 'one signal per event');
}));
test('missing step = no trade', () => both((dir, f) => {
  const none = (chg, why) => { const b = story(); chg(b); const {r} = go(f(b)); assert.equal(r.setups.filter(x => x.tc && x.dir === dir).length, 0, why); return r; };
  none(b => { b[71] = bar(98.2, 98.4, 97.2, 97.6); b[45] = bar(100, 100.4, 96, 99.8); }, 'no sweep');
  none(b => { b[73] = bar(97.4, 101.6, 97.3, 101); for (let i = 74; i < b.length; i++) b[i] = bar(101, 101.2, 100.5, 100.9); }, 'only a wick through the swing');
  const x = none(b => { b[76] = bar(101.8, 101.9, 95, 95.5); b.length = 77; }, 'close beyond the sweep'); assert.ok(x.rejects.closed_beyond_sweep);
  none(b => { for (let i = 75; i < b.length; i++) b[i] = bar(104, 105, 103.5, 104.5); }, 'no retest');
}));
test('a gap away from the entry cancels the setup, price is not chased', () => both((dir, f) => {
  const b = story(); b[77] = bar(104.5, 105, 104.2, 104.8); const s = go(f(b)).r.setups.find(x => x.tc && x.dir === dir); assert.equal(s.status, 'CANCELLED'); assert.equal(s.entry, undefined);
}));
test('zone mitigation and invalidation are tracked', () => both((dir, f) => {
  const s = go(f(story())).r.setups.find(x => x.tc && x.dir === dir), g = s.zones.find(z => z.kind === 'FVG'); assert.ok(g.fill > 0 && g.fill <= 1); assert.notEqual(g.status, 'FRESH');
}));
test('premium / discount: last confirmed 1H high and low only', () => {
  const P = M.prepare({m15: real[0][1]}); let k = 0; for (let j = 30; j < P.H.n; j += 97) { const g = M.rangeAt(P.H, j); if (!g) continue; k++; for (const [t, p, ty] of [[g.tHigh, g.high, 'H'], [g.tLow, g.low, 'L']]) { const s = P.H.st.swings.find(x => x.t === t && x.type === ty); near(s.price, p); assert.ok(s.confirmedAt <= j); } near(g.eq, (g.high + g.low) / 2); } assert.ok(k > 5);
});
test('4H and 1H readings come from candles that had already closed', () => { const {d, H, F} = M.prepare({m15: real[0][1]}); for (let i = 100; i < d.n; i += 7) { assert.ok(F.ct[d.if[i]] <= d.ct[i]); assert.ok(H.ct[d.ih[i]] <= d.ct[i] && (d.ih[i] + 1 >= H.n || H.ct[d.ih[i] + 1] > d.ct[i])); } });
test('candles built from 15M: only complete buckets', () => { const r = real[0][1].slice(0, 41), h = M.aggregate(r, M.H1); assert.equal(h.length, 10); near(h[0][2], Math.max(...r.slice(0, 4).map(x => x[2]))); near(h[0][4], r[3][4]); assert.equal(M.aggregate(r.filter((_, i) => i !== 5), M.H1).length, 9); });
test('4H direction: EMAs and structure must agree, a conflict is neutral', () => {
  const F = (c, a, b, t) => ({c: [c], e50: [a], e200: [b], tr: [t]}); assert.equal(M.htfBias(F(3, 2, 1, 1), 0), 1); assert.equal(M.htfBias(F(1, 2, 3, -1), 0), -1); assert.equal(M.htfBias(F(3, 2, 1, -1), 0), 0); assert.equal(M.htfBias(F(1, 2, 3, 1), 0), 0); assert.equal(M.htfBias(F(3, 1, 2, 1), 0), 0); assert.equal(M.htfBias(F(3, 2, NaN, 1), 0), 0);
});

test('net reward : risk by hand', () => {
  const c = M.conf({takerPct: .06, makerPct: .02, spreadPct: .02, slipPct: .03}), x = M.netRR(100, 98, [[1, .2], [2, .3], [3, .5]], c);   // taker side 0.10%, maker 0.02%, R = 2
  near(x.gross, 2.3); near(x.netProfitR, 2.3 - .12 / 2); near(x.netLossR, 1 + .2 / 2); near(x.net, 2.24 / 1.1); near(M.netRR(100, 102, [[1, .2], [2, .3], [3, .5]], c).net, x.net); assert.ok(M.netRR(100, 99.5, [[1, .2], [2, .3], [3, .5]], c).net < 2);
});
test('targets stop in front of a strong opposing level', () => { const L = M.ladder(100, 1, 1, [{price: 102.5}]); near(L.legs[2][0], 2.45); near(L.legs.reduce((a, x) => a + x[1], 0), 1); const S2 = M.ladder(100, 1, -1, [{price: 98.6}]); near(S2.legs[S2.legs.length - 1][0], 1.35); assert.equal(M.ladder(100, 1, 1, [{price: 95}]).wall, null); });
const plan = dir => ({dir, entry: 100, sl: 100 - dir * 2, k0: 0, R: 2, tEntry: T0, tps: [[100 + dir * 2, .2], [100 + dir * 4, .3], [100 + dir * 6, .5]]});
const sim = (dir, f, b, c = C) => { const d = M.indicators(rows(f(b)), M15), s = M.simulate(d, plan(dir), c); return [s, M.settle(plan(dir), s, c)]; };
test('exits: targets, stop first, break-even with fees, gap through the stop', () => both((dir, f) => {
  const noBE = M.conf({beAfterTp1: false}); let [s, r] = sim(dir, f, [bar(100, 107, 99.5, 106)], noBE); assert.equal(s.tpHit, 3); near(r.gross, 2.3);
  const tk = .0006, sl = .00035, px = x => dir > 0 ? x : 200 - x; near(r.fee, (100 * tk + (px(102) * .2 + px(104) * .3 + px(106) * .5) * .0002) / 2); near(r.slip, 100 * sl / 2); near(r.net, r.gross - r.fee - r.slip);
  [s, r] = sim(dir, f, [bar(100, 107, 97.9, 106)]); assert.equal(s.tpHit, 0); near(r.gross, -1);                                // both touched: the stop counts
  [s, r] = sim(dir, f, [bar(100, 101, 99, 100.5), bar(100.5, 102.5, 100.4, 102.2), bar(102.2, 102.3, 99, 99.5)]); assert.equal(s.tpHit, 1); near(r.gross, .2 + .8 * .095, 1e-9); assert.ok(r.net > .15 && r.net < r.gross);
  [s, r] = sim(dir, f, [bar(100, 101, 99, 99), bar(96, 97, 95, 96)]); near(r.gross, -2); assert.equal(s.events[0][0], 'STOP_LOSS_HIT');
  [s] = sim(dir, f, [bar(100, 101, 99, 100)]); assert.equal(s.done, false, 'still open');
}));
test('funding: real rates when published, an estimate charged to both sides before that', () => both(dir => { const s = plan(dir), x = {fills: [[100, 1, 'taker']], xt: T0 + 864e5}; near(M.settle(s, x, C, [[T0 - 1, 9], [T0 + 288e5, .001], [T0 + 9e9, 9]]).fund, -dir * .001 * 50); near(M.settle(s, x, C, [[T0 + 9e9, .001]]).fund, -3 * .0001 * 50); }));
test('stress: higher fees and slippage always cost more', () => { const x = {fills: [[102, 1, 'taker']], xt: T0}; const a = M.settle(plan(1), x), b = M.settle(plan(1), x, C, null, 1.5, 2); near(b.fee, a.fee * 1.5); near(b.slip, a.slip * 2); });
test('position size: loss at the stop with costs equals the planned risk (shared formula)', () => { const p = E.sizePosition({acct: 1000, pct: .5, lev: 5}, 100, 98, 0.095); near(p.risk, 5); near(p.size * .02 + p.size * .0019, 5); assert.ok(E.sizePosition({acct: 1000, pct: 1, lev: 1}, 100, 99.9).capped); });

test('bad data is reported, never repaired', () => {
  const r = rows(quiet(300)), code = (f, now) => { const x = r.map(y => y.slice()); f(x); return M.validate(x, M15, {min: 200, now}).map(y => y.code); }, end = T0 + 300 * M15;
  assert.deepEqual(code(() => {}, end), []); assert.deepEqual(code(x => x[9][2] = 1), ['OHLC']); assert.deepEqual(code(x => x[9][4] = NaN), ['OHLC']); assert.deepEqual(code(x => x[9][5] = -1), ['VOLUME']); assert.deepEqual(code(x => x[9] = x[8]), ['DUPLICATE', 'GAP']);
  assert.ok(code(x => x.splice(5, 1)).includes('GAP')); assert.ok(code(x => x[9][0]++).includes('TIMESTAMP')); assert.deepEqual(code(() => {}, end + 9 * M15), ['STALE']); assert.deepEqual(code(() => {}, end - 5), ['NOT_CLOSED']);
  const s = M.snapshot('X', {m15: r.slice(0, 100), h1: [], h4: []}, {now: end}); assert.equal(s.status, 'NO_TRADE'); assert.equal(s.reason, 'DATA_QUALITY_FAILURE'); assert.equal(s.signal, undefined);
});
test('no look-ahead on real candles: a signal is the same with and without the candles after it', () => {
  let k = 0; for (const [, r] of real) { const full = M.run(M.prepare({m15: r}, loose), loose).setups; for (const s of full.slice(0, 12)) { const cut = M.run(M.prepare({m15: r.slice(0, s.i2 + 1)}, loose), loose).setups.pop(); assert.equal(cut.tc, s.tc); near(cut.sl, s.sl); near(cut.plan, s.plan); assert.equal(cut.score, s.score); assert.deepEqual(cut.legs, s.legs); assert.equal(cut.entry, undefined); k++; } } assert.ok(k >= 10, 'enough signals: ' + k);
});
test('the same candles and settings always give the same result; live and backtest use the same walk', () => { const r = real[0][1], f = () => JSON.stringify(M.trades(M.prepare({m15: r}, loose), M.run(M.prepare({m15: r}, loose), loose), loose)); assert.equal(f(), f()); });
test('no event creates two signals', () => { for (const [, r] of real) { const s = M.run(M.prepare({m15: r}, loose), loose).setups, ids = s.map(x => x.dir + '|' + x.t0); assert.equal(new Set(ids).size, ids.length); } });
test('live reading: 1H / 4H candles handed in give the same signal as the backtest, in the full output format', () => {
  const [sym, r] = real[1], h1 = M.aggregate(r, M.H1), h4 = M.aggregate(r, M.H4), all = M.run(M.prepare({m15: r}, loose), loose).setups.filter(x => x.i2 > 5200), s = all[0]; assert.ok(s);
  const now = s.tc + 1, live = M.snapshot(sym, {m15: r, h1, h4}, {now, C: loose, tick: 0.01}), g = live.signal; assert.ok(g); assert.equal(g.status, 'CONFIRMED'); near(g.stop_loss.price, s.sl, .02); assert.equal(g.side, s.dir > 0 ? 'LONG' : 'SHORT');
  for (const k of ['signal_id', 'liquidity', 'fair_value_gap', 'order_block', 'indicators', 'entry', 'stop_loss', 'take_profits', 'risk', 'validation', 'invalidation_price', 'expiry_timestamp', 'market_structure']) assert.ok(g[k] != null, k);
  assert.equal(g.score_is_win_probability, false); assert.equal(g.risk.position_size, null); assert.ok(!JSON.stringify(g).includes('NaN')); const later = M.snapshot(sym, {m15: r, h1, h4}, {now: now + 3 * M15, C: loose}); assert.ok(!later.signal || later.signal.signal_id !== g.signal_id, 'expired signal does not come back');
});
test('paper record: published at the price seen, refused when it ran away, followed on 1M candles like the backtest', () => {
  const g = {signal_id: 'x', asset: 'X', side: 'LONG', confirmation_candle_timestamp: new Date(T0).toISOString(), setup_quality_score: 80, market_regime: 'RANGING', risk: {net_rr: 2}, stop_loss: {price: 98}, entry: {max_entry_price: 100.5}, take_profits: {tp1: {price: 102, allocation_percent: 20}, tp2: {price: 104, allocation_percent: 30}, tp3: {price: 106, allocation_percent: 50}}};
  assert.equal(M.paperOf(g, 100.6, T0), null); assert.equal(M.paperOf(g, 97.9, T0), null); assert.equal(M.paperOf(g, null, T0), null);
  const r = M.paperOf(g, 100, T0), m = b => b.map((x, i) => [T0 + 6e4 * (i + 1), ...x]); near(r.R, 2); let f = M.follow(r, m([bar(100, 100.5, 99.5, 100)])); assert.equal(f.status, 'ENTRY_TRIGGERED'); assert.equal(f.closed, undefined);
  f = M.follow(f, m([bar(100, 102.5, 100.3, 102.4), bar(102.4, 102.5, 102, 102.2)])); assert.equal(f.status, 'TP1_HIT'); assert.equal(f.closed, undefined);
  f = M.follow(f, m([bar(100, 102.5, 100.3, 102.4), bar(102.4, 107, 102, 106.5)])); assert.equal(f.status, 'TP3_HIT'); near(f.gross, 2.3); assert.ok(f.net < 2.3 && f.closed); assert.equal(f.log.length, 5);
  f = M.follow(r, m([bar(100, 100.1, 97, 97.5)])); assert.equal(f.status, 'STOP_LOSS_HIT'); near(f.gross, -1);
});
test('limits on open trades, one direction and the daily loss', () => {
  const t = (i, dir, net = 1, len = 9e6) => ({t: T0 + i, xt: T0 + i + len, dir, net, score: 80, sym: 'S' + i}), R = {maxOpen: 3, maxSameDir: 2, dailyLossR: 3};
  assert.equal(M.portfolio([t(1, 1), t(2, 1), t(3, 1), t(4, -1), t(5, -1)], R).length, 3); assert.equal(M.portfolio([t(1, 1, -2, 1), t(5, 1, -2, 1), t(9, 1, 5, 1)], R).length, 2);
});
test('leverage comes from the stop: capped, and liquidation at least twice as far away as the stop', () => {
  for (const dir of [1, -1]) for (const q of [1, 2, 4, 9, 40]) { const x = M.leverage(100, 100 - dir * q); assert.ok(x.lev >= 1 && x.lev <= M.RISK.maxLev); if (x.lev > 1) { assert.ok(x.liqPct >= 2 * q); assert.ok((100 - dir * q - x.liq) * dir > 0, 'the stop comes before liquidation'); } }
  assert.equal(M.leverage(100, 99).lev, M.RISK.maxLev); assert.equal(M.leverage(100, 80).lev, 2);
});
test('live rules: only equal levels, BTC agreeing, stop of at least 1%, targets 1R / 2R; the walk repeats when later candles are cut', () => {
  const L = M.live(), b = M.prepare({m15: real[0][1]}), P = M.prepare({m15: real[1][1]}, L, 0, b), l = M.run(P, L, {from: 100}).setups;
  assert.ok(l.length > 0); for (const x of l) { assert.equal(x.levelKind, 'EQ'); assert.ok(x.stopPct >= 1 && x.stopPct <= 4); assert.equal(P.btc(x.i2), x.dir); assert.deepEqual(x.legs, [[1, .5], [2, .5]]); }
  const x = l[l.length - 1], n = x.i2 + 1, P2 = M.prepare({m15: real[1][1].slice(0, n)}, L, 0, M.prepare({m15: real[0][1].slice(0, n)})), y = M.run(P2, L, {from: 100}).setups.pop(); assert.deepEqual([y.i2, y.sl, y.plan], [x.i2, x.sl, x.plan]);
  const g = M.signalOf('SOLUSDT', x, P, L), txt = M.postText(g); for (const w of ['paper signal', 'Entry:', 'TP1:', 'TP2:', 'Stop:', 'Leverage at most', 'not proven profitable', 'not financial advice']) assert.ok(txt.includes(w), w);
  assert.ok(M.postText(g, true).length <= 280, 'the short text fits one X post'); assert.ok(!/NaN|undefined|null/.test(txt));
});
test('open result: the first target stays locked in', () => {
  const r = {entry: 100, R: 2, dir: 1, tps: [[102, .5], [104, .5]], log: []}; assert.equal(M.openR(r, 101), .5); assert.equal(M.openR(r, 98), -1);
  r.log.push({status: 'TP1_HIT'}); assert.equal(M.openR(r, 100), .5); assert.equal(M.openR(r, 103), 1.25); assert.equal(M.openR(Object.assign({}, r, {dir: -1, tps: [[98, .5], [96, .5]], log: []}), 99), .5);
});
test('account limits: three open, two in one direction, daily loss', () => {
  const o = d => ({dir: d}); assert.ok(M.allowed([], 0, 1)); assert.ok(!M.allowed([o(1), o(1)], 0, 1)); assert.ok(M.allowed([o(1), o(1)], 0, -1)); assert.ok(!M.allowed([o(1), o(1), o(-1)], 0, -1)); assert.ok(!M.allowed([], -3, 1));
});
test('BTC direction filter uses only closed BTC 4H candles', () => {
  const b = M.prepare({m15: real[0][1]}), P = M.prepare({m15: real[1][1]}, C, 0, b); for (let i = 200; i < P.d.n; i += 501) { let j = -1; while (j + 1 < b.F.n && b.F.ct[j + 1] <= P.d.ct[i]) j++; assert.equal(P.btc(i), M.htfBias(b.F, j)); }
});
test('statistics by hand', () => { const s = M.stats([2, -1, -1, 3].map((net, i) => ({net, xt: i, gross: net, fee: 0, slip: 0, fund: 0}))); near(s.exp, .75); near(s.pf, 2.5); near(s.maxDD, 2); assert.equal(s.maxLosses, 2); near(s.winRate, .5); assert.ok(s.winCI[0] < .5 && s.winCI[1] > .5); });
test('safety: signals only, nothing in the project can place an order', () => {
  assert.deepEqual({...M.SAFETY}, {signal_approved: false, execution_enabled: false, automatic_order_execution: 'disabled'}); assert.ok(Object.isFrozen(M.SAFETY));
  for (const f of ['assets/smc.js', 'assets/bitget.js', 'assets/engine.js', 'assets/core.js', 'scripts/scan.mjs', 'scripts/exchange.mjs']) assert.ok(!/place-order|\/mix\/order|ACCESS-SIGN|ACCESS-KEY/i.test(readFileSync(new URL('../' + f, import.meta.url), 'utf8')), f);
});
console.log('SMC tests passed: ' + n);
