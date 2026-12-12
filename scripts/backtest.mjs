// Crypto Academy Telugu · deep backtest (runs once a day)
// Bitget USDT-M futures candles, next-candle-open entries, the half-at-1R plan, fees + slippage + funding.
// Walk-forward: the older part of the data (in-sample) and the newest part (out-of-sample) are judged separately.
// A rule/timeframe is switched ON only if it made money in BOTH parts; a cost cap only if it improved both.
// Usage: node scripts/backtest.mjs --out <folder>
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {get, getJSON, pace, pickMarket} from './exchange.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const E = require(join(here, '..', 'assets', 'engine.js'));
const CFG = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const BT = Object.assign({months: 12, coins: 40, minCoins: 30, oosShare: 0.33, minOosTrades: 15, minGainR: 0.05}, CFG.backtest || {});
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = arg('--out') || 'out';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const DAY = 864e5;

/* candles needed per timeframe: the test window plus warm-up for the slow EMA */
const SPAN = {'15m': BT.months * 30.5 * DAY, '1h': BT.months * 30.5 * DAY, '4h': Math.max(BT.months, 24) * 30.5 * DAY, '1d': 36 * 30.5 * DAY, '1w': 0};
/* weekly candles (Monday 00:00 UTC) built from daily ones, so 1W covers the whole daily history */
function weekly(rows) {
  const out = [];
  for (const r of rows) {
    const t = +r[0], wk = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY, L = out[out.length - 1];
    if (L && L[0] === wk) { L[2] = Math.max(L[2], +r[2]); L[3] = Math.min(L[3], +r[3]); L[4] = +r[4]; L[5] += +r[5]; }
    else out.push([wk, +r[1], +r[2], +r[3], +r[4], +r[5], wk + 7 * DAY - 1]);
  }
  return out;
}
async function history(P, market, sym, tf) {
  const cfg = E.TF[tf], lim = 1000;
  if (!SPAN[tf]) return get(`${P.kl}?symbol=${sym}&interval=${tf}&limit=${lim}`);
  let start = Date.now() - SPAN[tf] - (cfg.s + 30) * cfg.ms; const out = [];
  for (let n = 0; n < 60; n++) {
    const k = await get(`${P.kl}?symbol=${sym}&interval=${tf}&startTime=${start}&limit=${lim}`);
    if (!k.length) break; out.push(...k); start = +k[k.length - 1][0] + 1;
    if (k.length < lim) break;
  }
  return out;
}
async function fundingHistory(sym) {
  const out = []; let start = Date.now() - (BT.months * 30.5 + 40) * DAY;
  for (let n = 0; n < 6; n++) { const f = await get(`/fapi/v1/fundingRate?symbol=${sym}&startTime=${start}&limit=1000`); if (!f.length) break; for (const x of f) out.push([+x.fundingTime, +x.fundingRate]); start = +f[f.length - 1].fundingTime + 1; if (f.length < 1000) break; }
  return out;
}

/* ---- statistics ---- */
function stats(tr) {
  const n = tr.length; if (!n) return {n: 0};
  let w = 0, l = 0, pw = 0, be = 0, pl = 0, sum = 0, sumF = 0, sq = 0, gp = 0, gl = 0, run = 0, worst = 0, cum = 0, peak = 0, dd = 0;
  for (const t of [...tr].sort((a, b) => a.xt - b.xt)) {
    if (t.res === 'W') w++; else if (t.res === 'L') l++;
    if (t.pres === 'win') pw++; else if (t.pres === 'be') be++; else if (t.pres === 'loss') pl++;
    sum += t.pnet; sumF += t.net; sq += t.pnet * t.pnet; if (t.pnet > 0) gp += t.pnet; else gl -= t.pnet;
    run = t.pres === 'loss' ? run + 1 : 0; worst = Math.max(worst, run);
    cum += t.pnet; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum);
  }
  const avg = sum / n, sd = Math.sqrt(Math.max(0, sq / n - avg * avg)), ci = 1.96 * sd / Math.sqrt(n);
  const p = w + l ? w / (w + l) : 0, z = 1.96, m = w + l, wil = m ? [(p + z * z / (2 * m) - z * Math.sqrt(p * (1 - p) / m + z * z / (4 * m * m))) / (1 + z * z / m), (p + z * z / (2 * m) + z * Math.sqrt(p * (1 - p) / m + z * z / (4 * m * m))) / (1 + z * z / m)] : [0, 0];
  const f2 = x => +x.toFixed(2), f3 = x => +x.toFixed(3);
  return {n, hit3R: f3(p), hit3Rci: wil.map(f3), planWin: f3(pw / n), planBE: f3(be / n), planLoss: f3(pl / n), avgR: f3(avg), avgRci: [f3(avg - ci), f3(avg + ci)], avgFullR: f3(sumF / n), totalR: f2(sum), pf: gl ? f2(gp / gl) : null, maxDD: f2(dd), maxLossRun: worst};
}
const split = (tr, cut) => ({is: tr.filter(t => t.t < cut), oos: tr.filter(t => t.t >= cut)});

async function main() {
  mkdirSync(OUT, {recursive: true});
  const pm = await pickMarket(CFG.market || 'futures'), market = pm.market, P = E.PATHS[market];
  if (pm.note) log(pm.note);
  pace(process.env.CAT_NOPACE ? 0 : market === 'futures' ? 250 : 120);
  const tick = await get(P.tick);
  const syms = ['BTCUSDT', ...E.universe(tick, {
    minQuoteVolumeUsd: CFG.universe?.minQuoteVolumeUsd,
    excludedSymbols: CFG.universe?.excludedSymbols
  }).sort((a, b) => b.quoteVolume - a.quoteVolume).map(t => t.symbol).filter(s => s !== 'BTCUSDT')].slice(0, BT.coins);
  log(`market ${market}, ${syms.length} coins, ${BT.months} months`);

  /* load everything once */
  const DATA = {}, FUND = {}, loadErrors = {};
  for (const [n, sym] of syms.entries()) {
    try {
      const D = {}, raw1d = await history(P, market, sym, '1d');
      if (!raw1d.length) throw new Error('no daily candle history');
      D['1d'] = E.prep(raw1d, E.TF['1d']); D['1w'] = E.prep(weekly(raw1d), E.TF['1w']);
      for (const tf of E.TFS) if (!D[tf]) D[tf] = E.prep(await history(P, market, sym, tf), E.TF[tf]);
      for (const tf of E.TFS) {
        if (!D[tf] || D[tf].n < E.TF[tf].s + 40) throw new Error(`insufficient ${tf} candles (${D[tf]?.n || 0})`);
      }
      // Never treat a failed funding-history request as zero funding cost.
      // A coin is included only when both its price and funding history calls succeed.
      if (market === 'futures') FUND[sym] = await fundingHistory(sym);
      DATA[sym] = D;
    } catch (e) { loadErrors[sym] = e.message; log('skip', sym, e.message); }
    if ((n + 1) % 5 === 0) log(`loaded ${n + 1}/${syms.length}`);
  }
  const loadedCoins = Object.keys(DATA).length;
  if (loadedCoins < Math.min(BT.minCoins, syms.length)) {
    throw new Error(`Only ${loadedCoins}/${syms.length} coins passed data checks; at least ${Math.min(BT.minCoins, syms.length)} are required. No report will be published.`);
  }
  const BTC = DATA.BTCUSDT; if (!BTC) throw new Error('no BTC data after price/funding validation');
  /* BTC daily regime at a time t: bull / bear / sideways */
  const bd = BTC['1d'], regimeAt = t => { let lo = 0, hi = bd.n - 1, j = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (bd.ct[m] <= t) { j = m; lo = m + 1; } else hi = m - 1; } if (j < 0 || isNaN(bd.es[j])) return 'sideways'; return bd.c[j] > bd.es[j] && bd.em[j] > bd.es[j] ? 'bull' : bd.c[j] < bd.es[j] && bd.em[j] < bd.es[j] ? 'bear' : 'sideways'; };

  /* trend context (next timeframe up, BTC, BTC daily regime) once per coin/timeframe */
  let fngRows = [];
  try { fngRows = E.parseFng(await getJSON('https://api.alternative.me/fng/?limit=0&format=json')); }
  catch (e) { throw new Error(`Fear & Greed history unavailable; sentiment-filtered backtest cannot be trusted: ${e.message}`); }
  const requiredFngStart = Date.now() - (BT.months * 30.5 + 3) * DAY;
  if (!fngRows.length || fngRows[0][0] > requiredFngStart) {
    throw new Error('Fear & Greed history does not cover the full configured test window; refusing to publish an incomplete validation.');
  }
  const fngAt = E.fngLookup(fngRows);
  if (!fngAt) throw new Error('Fear & Greed lookup could not be initialized.');
  const CTX = {};
  for (const [sym, D] of Object.entries(DATA)) for (const tf of E.TFS) CTX[sym + tf] = E.makeCtx(D, BTC, tf, sym === 'BTCUSDT', E.CONF.filters, false, fngAt);
  /* window start per timeframe (trades before it are warm-up and ignored) and the walk-forward cut */
  const now = Date.now(), win = {}, cut = {};
  for (const tf of E.TFS) { const d = BTC[tf], first = d.t[Math.min(d.n - 1, d.start)]; win[tf] = SPAN[tf] ? Math.max(first, now - SPAN[tf]) : first; cut[tf] = win[tf] + (now - win[tf]) * (1 - BT.oosShare); }
  function run(maxCostR = null) {
    const all = [];
    for (const [sym, D] of Object.entries(DATA)) for (const tf of E.TFS) {
      for (const t of E.backtest(D[tf], CTX[sym + tf], E.TF[tf], {fund: FUND[sym], maxCostR})) if (t.t >= win[tf]) all.push({...t, sym, tf});
    }
    return all;
  }
  const judge = tr => { const by = {}; for (const tf of E.TFS) { const x = split(tr.filter(t => t.tf === tf), cut[tf]); (by.is = by.is || []).push(...x.is); (by.oos = by.oos || []).push(...x.oos); } return {is: stats(by.is), oos: stats(by.oos)}; };

  /* the trend filters are fixed parts of the rule now (see engine.js), so there is one base run */
  const enabled = {structure: false, sweep: false, mtf: false}, tests = [];
  log('running base…'); const signalFiltered = run();
  const signalJudge = judge(signalFiltered);
  const costCapTests = [];
  let selectedCostR = null, bestCostOos = -Infinity;
  for (const cap of (BT.costRThresholds || [0.15, 0.25, 0.35, 0.5])) {
    log(`testing cost-to-risk cap ${cap}R…`);
    const candidate = run(cap), j = judge(candidate);
    const gainIS = (j.is.avgR || 0) - (signalJudge.is.avgR || 0);
    const gainOOS = (j.oos.avgR || 0) - (signalJudge.oos.avgR || 0);
    const enough = (j.oos.n || 0) >= Math.max(BT.minOosTrades, 0.25 * (signalJudge.oos.n || 0));
    const on = enough && gainIS >= BT.minGainR && gainOOS >= BT.minGainR;
    costCapTests.push({maxCostR:cap,base:signalJudge,with:j,gainIS:+gainIS.toFixed(3),gainOOS:+gainOOS.toFixed(3),on});
    if (on && j.oos.avgR > bestCostOos) { bestCostOos = j.oos.avgR; selectedCostR = cap; }
  }
  const final = run(selectedCostR);

  /* ---- per rule / timeframe ---- */
  const combos = {};
  for (const tf of E.TFS) for (const type of Object.keys(E.BASE)) {
    const tr = final.filter(t => t.tf === tf && t.type === type); if (!tr.length) continue;
    const x = split(tr, cut[tf]), is = stats(x.is), oos = stats(x.oos);
    combos[tf + '|' + type] = {on: (is.avgR || 0) > 0 && (oos.avgR || 0) > 0 && (oos.n || 0) >= BT.minOosTrades, all: stats(tr), is, oos};
  }
  const group = key => { const g = {}; for (const t of final) (g[key(t)] = g[key(t)] || []).push(t); return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, stats(v)])); };
  const coins = Object.entries(group(t => t.sym)).filter(([, s]) => s.n >= 10).sort((a, b) => b[1].avgR - a[1].avgR);
  const valid = final.filter(t => combos[t.tf + '|' + t.type]?.on).sort((a, b) => a.xt - b.xt);
  const eq = []; let cum = 0; const step = Math.max(1, Math.ceil(valid.length / 300));
  valid.forEach((t, i) => { cum += t.pnet; if (i % step === 0 || i === valid.length - 1) eq.push([t.xt, +cum.toFixed(2)]); });
  const months = group(t => new Date(t.xt).toISOString().slice(0, 7));

  const out = {
    t: now, market, note: pm.note, coins: Object.keys(DATA).length, months: BT.months,
    window: Object.fromEntries(E.TFS.map(tf => [tf, {from: win[tf], cut: cut[tf]}])),
    costs: {assumedPerSidePct: E.CONF.costPct, funding: market === 'futures', fundingHistorySymbols: Object.keys(FUND).length, historicalSpreadModeled: false},
    dataQuality: {
      requestedCoins: syms.length,
      loadedCoins,
      minimumCoinsRequired: Math.min(BT.minCoins, syms.length),
      skippedCoins: loadErrors,
      sentimentHistory: {source: 'alternative.me', observations: fngRows.length, from: fngRows[0][0], to: fngRows[fngRows.length - 1][0]},
      fundingHistory: {source: 'Bitget USDT-M', symbolsLoaded: Object.keys(FUND).length, symbolsWithoutRecordedEvents: Object.entries(FUND).filter(([, rows]) => !rows.length).map(([sym]) => sym)}
    },
    universe: {
      minQuoteVolumeUsd: CFG.universe?.minQuoteVolumeUsd ?? E.CONF.minQuoteVolumeUsd,
      excludedSymbols: CFG.universe?.excludedSymbols || E.CONF.excludedSymbols,
      selectionBasis: 'current 24h quote volume; historical universe survivorship bias remains'
    },
    filters: {enabled, tests},
    maxCostR: selectedCostR,
    costSelection: {maxCostR:selectedCostR,tests:costCapTests},
    combos,
    all: stats(final), validOnly: stats(valid),
    byTf: group(t => t.tf), byType: group(t => t.type), byRegime: group(t => regimeAt(t.t)),
    bestCoins: coins.slice(0, 8).map(([k, s]) => ({sym: k, ...s})), worstCoins: coins.slice(-8).reverse().map(([k, s]) => ({sym: k, ...s})),
    byMonth: Object.fromEntries(Object.entries(months).sort()),
    equity: eq
  };
  writeFileSync(join(OUT, 'backtest.json'), JSON.stringify(out));
  log(`data quality: ${loadedCoins}/${syms.length} coins; ${Object.keys(FUND).length} funding histories; ${fngRows.length} Fear & Greed observations`);
  log(`done: ${final.length} trades, ${valid.length} in validated rules, filters ${JSON.stringify(enabled)}`);
}
main().catch(e => { console.error(e); process.exit(1); });
