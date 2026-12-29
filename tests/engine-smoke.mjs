import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const E = require('../assets/engine.js');

assert.equal(E.CONF.rr, 3, 'fixed 3R kept for older records'); assert.equal(E.CONF.minRoomR, 2); assert.equal(E.CONF.maxTargetR, 5);
assert.equal(E.CONF.partial, 1, 'partial target is 1R');
assert.equal(E.CONF.stopAtr, 2.5, 'stop is 2.5 x ATR');
assert.deepEqual(E.TFS, ['4h', '1d'], 'only the timeframes with a backtested edge are traded');
assert.equal(E.CONF.partialPct, 0.5, 'partial close must remain half the position');

const plan = {
  dir: 1, entry: 100, sl: 98, R: 2,
  tp1: 103, tp2: 106
};
const candles = (rows) => ({
  n: rows.length,
  t: rows.map((_, i) => i * 900000),
  ct: rows.map((_, i) => (i + 1) * 900000 - 1),
  h: rows.map(x => x[0]),
  l: rows.map(x => x[1]),
  c: rows.map(x => x[2])
});

// If one candle touches both stop and target, the simulator must assume
// the adverse stop happened first rather than awarding an optimistic win.
const ambiguous = E.simulate(candles([[106, 98, 103]]), plan, 0, 0);
assert.equal(ambiguous.full.res, 'L');
assert.equal(ambiguous.plan.res, 'loss');

// TP1 followed by a return to entry books 0.75R gross for the partial exit.
const partialThenBE = E.simulate(candles([
  [103, 100.5, 102],
  [102, 100, 100.5]
]), plan, 0, 1);
assert.equal(partialThenBE.plan.res, 'be');
assert.equal(partialThenBE.part, true);
assert.ok(Math.abs(partialThenBE.plan.g - 0.75) < 1e-9);

// TP1 and TP2 produce a weighted gross outcome of 2.25R
// (half at 1.5R and half at 3R).
const bothTargets = E.simulate(candles([
  [103, 100.5, 102],
  [106, 100.5, 106]
]), plan, 0, 1);
assert.equal(bothTargets.plan.res, 'win');
assert.ok(Math.abs(bothTargets.plan.g - 2.25) < 1e-9);

// Long and short execution must both use next-candle open and a valid stop distance.
const executionData = {
  n: 2, o: [100, 100.5], h: [102, 102.5], l: [99, 100],
  c: [101, 102], a: [2, 2]
};
const long = E.execute(executionData, {dir: 1, entry: 100, sl: 98, R: 2}, 0);
assert.equal(long.entry, 100.5);
assert.equal(long.R, 2.5);
const short = E.execute({...executionData, o: [100, 99.5]}, {dir: -1, entry: 100, sl: 102, R: 2}, 0);
assert.equal(short.entry, 99.5);
assert.equal(short.R, 2.5);

// An open that ran further than the entry tolerance (0.3R) is not taken.
assert.equal(E.execute({...executionData, o: [100, 101]}, {dir: 1, entry: 100, sl: 98, R: 2}, 0), null);

assert.ok(E.costR(100, 0.1) > E.costR(100, 2));
assert.ok(E.costR(100, 2) > 0);
const universe = E.universe([
  {symbol:'BTCUSDT',count:1000,quoteVolume:100000000,closeTime:Date.now()},
  {symbol:'NVDABUSDT',count:1000,quoteVolume:100000000,closeTime:Date.now()},
  {symbol:'TINYUSDT',count:10,quoteVolume:1000,closeTime:Date.now()},
  {symbol:'USDCUSDT',count:1000,quoteVolume:100000000,closeTime:Date.now()}
]);
assert.deepEqual(universe.map(x=>x.symbol),['BTCUSDT']);
// Dollar-pegged tokens never enter the universe: the old RWUSD records lost up to 16R to fees on a tiny stop.
const cfg = JSON.parse(readFileSync(new URL('../scripts/config.json', import.meta.url)));
for (const min of [cfg.universe.minQuoteVolumeUsd, cfg.universe.fullMinQuoteVolumeUsd]) assert.deepEqual(E.universe(
  ['RWUSDUSDT', 'USDGUSDT', 'ETHUSDT'].map(symbol => ({symbol, count: 1000, quoteVolume: 1e9, closeTime: Date.now()})),
  {minQuoteVolumeUsd: min, excludedSymbols: cfg.universe.excludedSymbols}).map(x => x.symbol), ['ETHUSDT']);
assert.equal(cfg.opportunity.enabled, false, 'the opportunity track stays off without the owner\'s approval');

// Record groups and statistics: hand-calculated, in closing order, running and void trades not counted as results.
const T0 = E.V3_START;
assert.deepEqual([{rec: T0 - 1, track: 'opp'}, {rec: T0}, {rec: T0, track: 'opp'}].map(E.recordGroup), ['old', 'core', 'opp']);
const rs = E.recordStats([{rec: 1, closedAt: 9, status: 'win', r: 2}, {rec: 2, closedAt: 3, status: 'loss', r: -1}, {rec: 3, closedAt: 4, status: 'loss', r: -1},
  {rec: 4, closedAt: 2, status: 'be', r: 0.5}, {rec: 5, status: 'open'}, {rec: 6, status: 'tp1'}, {rec: 7, status: 'void'}]);
assert.deepEqual([rs.n, rs.open, rs.win, rs.tot, rs.dd, rs.worst, rs.pf], [4, 2, 0.5, 0.5, 2, 2, 1.25]);
assert.equal(E.recordStats([]).win, null);
const minute=(time,high,low,close,closeAt)=>[time,100,high,low,close,1,closeAt];
const rec={sym:'BTCUSDT',tf:'15m',dir:1,entry:100,sl:98,R:2,tp1:103,tp2:106,rec:1000,status:'open'};
const intrabarAmbiguous=E.resolveIntrabarRecord(rec,[minute(60000,106,98,103,119999)],120000);
assert.equal(intrabarAmbiguous.plan.status,'loss'); assert.equal(intrabarAmbiguous.full.res,'L');
const tie=E.resolveIntrabarRecord(rec,[minute(60000,103.2,99.9,102,119999)],120000);
assert.equal(tie.part,false);
const partial=E.resolveIntrabarRecord(rec,[minute(60000,103.2,100.2,102,119999)],120000);
assert.equal(partial.part,true);
const be=E.resolveIntrabarRecord({...rec,monitorState:partial.state,lastMonitoredAt:partial.state.lastCloseAt,status:'tp1',tp1Hit:true},[minute(120000,102,99.9,100.1,179999)],180000);
assert.equal(be.plan.status,'be');
assert.ok(Math.abs(be.plan.r-(0.75-E.costR(100,2)))<1e-9);

// Current plan: half at 1R then stop to entry (0.5R gross), or both targets (0.5 x 1R + 0.5 x 3R = 2R).
const plan1 = {dir: 1, entry: 100, sl: 98, R: 2, tp1: 102, tp2: 106};
const newBE = E.simulate(candles([[102.1, 100.5, 101], [101, 99.9, 100]]), plan1, 0, 1);
assert.equal(newBE.plan.res, 'be'); assert.ok(Math.abs(newBE.plan.g - 0.5) < 1e-9);
const newWin = E.simulate(candles([[102.1, 100.5, 101], [106, 101, 105]]), plan1, 0, 1);
assert.equal(newWin.plan.res, 'win'); assert.ok(Math.abs(newWin.plan.g - 2) < 1e-9);
// Older records keep the 1.5R partial they were published with.
assert.ok(Math.abs(bothTargets.plan.g - 2.25) < 1e-9);

// Breakout rule on synthetic candles: a steady uptrend, a flat range, then a close above the range high.
const rows = []; let px = 100;
for (let i = 0; i < 260; i++) { px *= 1.004; rows.push([i * 144e5, px, px * 1.01, px * 0.99, px * 1.001, 1000, (i + 1) * 144e5 - 1]); }
for (let i = 260; i < 300; i++) rows.push([i * 144e5, px, px * 1.01, px * 0.99, px, 1000, (i + 1) * 144e5 - 1]);
rows.push([300 * 144e5, px, px * 1.05, px * 0.995, px * 1.04, 3000, 301 * 144e5 - 1]);
const d = E.prep(rows, E.TF['4h']), last = d.n - 1;
const up = {hd: 1, hd2: 1, bd: 1, reg: 1, htf: true, isBTC: false, explain: true};
const s = E.sig(d, last, up);
assert.equal(s.type, 'Breakout'); assert.equal(s.dir, 1);
assert.ok(Math.abs(s.R - E.CONF.stopAtr * d.a[last]) < 1e-9, 'stop is CONF.stopAtr x ATR from the signal close');
assert.ok(Math.abs(s.tp1 - (s.entry + s.R)) < 1e-9, 'TP1 at 1R');
// new highs, no older swing high in the way: the final target is the 5R cap
assert.equal(s.tpR, E.CONF.maxTargetR); assert.ok(Math.abs(s.tp2 - (s.entry + s.tpR * s.R)) < 1e-9, 'TP2 at the signal target');
const fx3 = E.sig(d, last, {...up, fixedR: true}); assert.ok(Math.abs(fx3.tp2 - (fx3.entry + 3 * fx3.R)) < 1e-9, 'research fixed 3R');
assert.match(E.sig(d, last, {...up, reg: -1}).blocked, /BTC daily trend/);
assert.match(E.sig(d, last, {...up, hd: -1}).blocked, /Next timeframe up/);
assert.equal(E.sig(d, last - 5, up), null, 'no signal inside the range');
// Sentiment: no longs at Fear & Greed 55+, no shorts below 20; unknown sentiment does not block.
assert.match(E.sig(d, last, {...up, fng: 60}).blocked, /greed/);
assert.equal(E.sig(d, last, {...up, fng: 40}).type, 'Breakout');
assert.equal(E.sig(d, last, {...up, fng: null}).type, 'Breakout');
const fngAt = E.fngLookup(E.parseFng({data: [{timestamp: '86400', value: '10'}, {timestamp: '172800', value: '70'}]}));
assert.equal(fngAt(172800000 + 5000), 10, 'uses the previous day, known before the signal');
assert.equal(fngAt(259200000 + 5000), 70);
console.log('Engine smoke tests passed.');
