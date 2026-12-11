import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const E = require('../assets/engine.js');

assert.equal(E.CONF.rr, 3, 'final target must remain 3R');
assert.equal(E.CONF.partial, 1.5, 'partial target must remain 1.5R');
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
console.log('Engine smoke tests passed.');
