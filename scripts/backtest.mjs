// Crypto Academy Telugu · deep backtest (runs once a day)
// Bitget USDT-M futures candles, next-candle-open entries, the half-at-1R plan, fees + slippage + funding.
// Walk-forward: the older part of the data (in-sample) and the newest part (out-of-sample) are judged separately.
// A rule/timeframe is switched ON only if it made money in BOTH parts; a cost cap only if it improved both.
// Usage: node scripts/backtest.mjs --out <folder>
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync, mkdirSync, existsSync, statSync} from 'node:fs';
import {join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {get, getJSON, pace, pickMarket} from './exchange.mjs';
import {strategies, RESEARCH_TFS} from './research.mjs';
import {coingecko} from './coingecko.mjs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const E = require(join(here, '..', 'assets', 'engine.js'));
const A = require(join(here, '..', 'assets', 'analysis.js'))(E);
const CFG = JSON.parse(readFileSync(join(here, 'config.json'), 'utf8'));
const BT = Object.assign({months: 12, coins: 40, minCoins: 30, oosShare: 0.33, minOosTrades: 15, minGainR: 0.05}, CFG.backtest || {});
const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = arg('--out') || 'out';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const DAY = 864e5;

/* candles needed per timeframe: the test window plus warm-up for the slow EMA */
const SPAN = {'15m': BT.months * 30.5 * DAY, '1h': BT.months * 30.5 * DAY, '4h': BT.months * 30.5 * DAY, '1d': BT.months * 30.5 * DAY, '1w': 0};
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
/* optional local cache for repeated research runs: BT_CACHE=<folder>, files younger than 20 h are reused.
   The GitHub workflow does not set it, so the published report always uses freshly downloaded data. */
const CACHE = process.env.BT_CACHE;
async function cached(key, fn) {
  if (!CACHE) return fn();
  mkdirSync(CACHE, {recursive: true});
  const f = join(CACHE, key.replace(/[^A-Za-z0-9_.-]/g, '_') + '.json');
  if (existsSync(f) && Date.now() - statSync(f).mtimeMs < 20 * 36e5) return JSON.parse(readFileSync(f, 'utf8'));
  const v = await fn(); writeFileSync(f, JSON.stringify(v)); return v;
}
const history = (P, market, sym, tf) => cached(`k-${market}-${sym}-${tf}-${BT.months}`, () => historyLive(P, market, sym, tf));
async function historyLive(P, market, sym, tf) {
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
const fundingHistory = sym => cached(`f-${sym}-${BT.months}`, () => fundingLive(sym));
async function fundingLive(sym) {
  const out = []; let start = Date.now() - (BT.months * 30.5 + 40) * DAY;
  for (let n = 0; n < 6; n++) { const f = await get(`/fapi/v1/fundingRate?symbol=${sym}&startTime=${start}&limit=1000`); if (!f.length) break; for (const x of f) out.push([+x.fundingTime, +x.fundingRate]); start = +f[f.length - 1].fundingTime + 1; if (f.length < 1000) break; }
  return out;
}

/* ---- statistics: shared with the Lab page (assets/analysis.js) ---- */
const stats = A.btStats;
const split = (tr, cut) => ({is: tr.filter(t => t.t < cut), oos: tr.filter(t => t.t >= cut)});

async function main() {
  mkdirSync(OUT, {recursive: true});
  const pm = await pickMarket(CFG.market || 'futures'), market = pm.market, P = E.PATHS[market];
  if (pm.note) log(pm.note);
  pace(process.env.CAT_NOPACE ? 0 : market === 'futures' ? 250 : 120);
  const tick = await get(P.tick);
  /* same coin rule as the live scan: only coins listed on most of the exchanges that answer */
  /* same coin rule as the live scan: Bitget USDT-M crypto perpetuals that CoinGecko lists (top 1,500 by market
     cap); the most traded of them are tested. Without CoinGecko the run uses volume only and says so. */
  let CG = null;
  try { CG = await coingecko(); log(`coingecko: ${CG.coins} coins`, CG.error || ''); } catch (e) { log('coingecko failed', e.message); }
  const cgOk = CG && CG.coins >= 250, LIST = null, minListed = null;
  const allow = cgOk ? sym => !!CG.lookup(sym.replace(/USDT$/, '')) : null;
  if (!cgOk) log('coingecko unavailable: coin filter skipped in this run');
  const syms = ['BTCUSDT', ...E.universe(tick, {
    minQuoteVolumeUsd: CFG.universe?.minQuoteVolumeUsd,
    excludedSymbols: CFG.universe?.excludedSymbols,
    allow
  }).sort((a, b) => b.quoteVolume - a.quoteVolume).map(t => t.symbol).filter(s => s !== 'BTCUSDT')].slice(0, BT.coins);
  log(`market ${market}, ${syms.length} coins, ${BT.months} months`);

  /* load everything once */
  const DATA = {}, FUND = {}, loadErrors = {}, researchGaps = {};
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
      // research-only timeframes (1H): loaded after the checks above, so a coin without them still counts for the
      // published baseline; research rules just skip it on that timeframe
      for (const tf of RESEARCH_TFS) if (!D[tf]) {
        try { const p = E.prep(await history(P, market, sym, tf), E.TF[tf]); if (p.n >= E.TF[tf].s + 40) D[tf] = p; } catch (e) { researchGaps[sym + ' ' + tf] = e.message; }
      }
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
  for (const [sym, D] of Object.entries(DATA)) for (const tf of new Set([...E.TFS, ...RESEARCH_TFS])) if (D[tf]) CTX[sym + tf] = E.makeCtx(D, BTC, tf, sym === 'BTCUSDT', E.CONF.filters, false, fngAt);
  /* window start per timeframe (trades before it are warm-up and ignored) and the walk-forward cut */
  const now = Date.now(), win = {}, cut = {};
  for (const tf of new Set([...E.TFS, ...RESEARCH_TFS])) { const d = BTC[tf]; if (!d) continue; const first = d.t[Math.min(d.n - 1, d.start)]; win[tf] = SPAN[tf] ? Math.max(first, now - SPAN[tf]) : first; cut[tf] = win[tf] + (now - win[tf]) * (1 - BT.oosShare); }
  function run(maxCostR = null) {
    const all = [];
    for (const [sym, D] of Object.entries(DATA)) for (const tf of E.TFS) {
      for (const t of E.backtest(D[tf], CTX[sym + tf], E.TF[tf], {fund: FUND[sym], maxCostR})) if (t.t >= win[tf]) all.push({...t, sym, tf});
    }
    return all;
  }
  const judge = (tr, tfs = E.TFS) => { const by = {}; for (const tf of tfs) { const x = split(tr.filter(t => t.tf === tf), cut[tf]); (by.is = by.is || []).push(...x.is); (by.oos = by.oos || []).push(...x.oos); } return {is: stats(by.is), oos: stats(by.oos)}; };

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

  /* spread stress: historical bid/ask spreads are not available, so validated trades are re-costed with an extra
     cost per side on top of the assumed 0.1% (cost in R scales with the per-side %) */
  const spreadStress = [0, 0.02, 0.05, 0.1].map(extra => ({extraPerSidePct: extra, ...stats(valid.map(t => ({...t, pnet: t.pnet - t.cost * extra / E.CONF.costPct, net: t.net - t.cost * extra / E.CONF.costPct})))}));

  /* research rules: same data, same execution, same walk-forward split; never used live */
  const research = [];
  for (const st of strategies(E)) {
    log(`research: ${st.id}…`);
    if (st.coin === 'multiListed' && minListed == null) { research.push({id: st.id, name: st.name, rule: st.rule, skipped: 'exchange listing data unavailable'}); continue; }
    const tfs = (st.tfs || E.TFS).filter(tf => win[tf] != null), tr = [], coinsUsed = new Set();
    for (const [sym, D] of Object.entries(DATA)) {
      if (st.coin === 'multiListed' && LIST.count(sym.replace(/USDT$/, '')) < minListed) continue;
      for (const tf of tfs) {
        if (!D[tf] || !CTX[sym + tf]) continue; coinsUsed.add(sym);
        const ctxFn = st.needsBtc ? (base => i => Object.assign({}, base(i), {btcD: BTC[tf], btc1d: BTC['1d']}))(CTX[sym + tf]) : CTX[sym + tf];
        for (const t of E.backtest(D[tf], ctxFn, E.TF[tf], {fund: FUND[sym], maxCostR: selectedCostR, sig: st.sig})) if (t.t >= win[tf]) tr.push({...t, sym, tf});
      }
    }
    const j = judge(tr, tfs), byTfR = {};
    for (const tf of tfs) { const x = split(tr.filter(t => t.tf === tf), cut[tf]); byTfR[tf] = {is: stats(x.is), oos: stats(x.oos)}; }
    const passed = (j.is.avgR || 0) > 0 && (j.oos.avgR || 0) > 0 && (j.oos.n || 0) >= BT.minOosTrades;
    const span = Math.max(1, ...tfs.map(tf => (now - win[tf]) / (30.44 * DAY)));
    research.push({id: st.id, name: st.name, rule: st.rule, tfs, coins: coinsUsed.size, all: stats(tr), is: j.is, oos: j.oos, byTf: byTfR, passed,
      avgTargetR: tr.length ? +(tr.reduce((a, t) => a + (t.rr || E.CONF.rr), 0) / tr.length).toFixed(2) : null,
      byRegime: Object.fromEntries(['bull', 'bear', 'sideways'].map(k => [k, stats(tr.filter(t => regimeAt(t.t) === k))])),
      enoughOos: (j.oos.n || 0) >= 100,
      tradesPerMonth: +(tr.length / span).toFixed(1),
      beatsBaselineOos: passed && (j.oos.avgR || 0) > (signalJudge.oos.avgR || 0)});
  }

  /* every trade of the final run, so the Lab page can filter by coin, timeframe, side and regime */
  const tradeCols = ['sym', 'tf', 'type', 'dir', 't', 'xt', 'res', 'net', 'pres', 'pnet', 'cost', 'score', 'regime', 'valid', 'oos', 'rr'];
  const trades = final.slice().sort((a, b) => a.t - b.t).map(t => [t.sym, t.tf, t.type, t.dir, t.t, t.xt, t.res, t.net, t.pres, t.pnet, t.cost, t.score, regimeAt(t.t), combos[t.tf + '|' + t.type]?.on ? 1 : 0, t.t >= cut[t.tf] ? 1 : 0, t.rr]);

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
      selectionBasis: 'current 24h quote volume; historical universe survivorship bias remains',
      coinFilter: cgOk ? {source: 'CoinGecko top ' + CG.coins + ' by market cap', at: CG.at} : 'unavailable this run'
    },
    filters: {enabled, tests},
    maxCostR: selectedCostR,
    costSelection: {maxCostR:selectedCostR,tests:costCapTests},
    combos,
    all: stats(final), validOnly: stats(valid),
    byTf: group(t => t.tf), byType: group(t => t.type), byRegime: group(t => regimeAt(t.t)),
    bestCoins: coins.slice(0, 8).map(([k, s]) => ({sym: k, ...s})), worstCoins: coins.slice(-8).reverse().map(([k, s]) => ({sym: k, ...s})),
    byMonth: Object.fromEntries(Object.entries(months).sort()),
    equity: eq,
    byCoin: Object.fromEntries(Object.entries(group(t => t.sym)).sort((a, b) => b[1].n - a[1].n)),
    spreadStress,
    research: {note: 'Research rules only. They are not used for live signals; a rule that passes is a candidate for a reviewed engine change.', baseline: signalJudge,
      baselineAll: stats(final), baselineTradesPerMonth: +(final.length / Math.max(1, ...E.TFS.map(tf => (now - win[tf]) / (30.44 * DAY)))).toFixed(1),
      minOosTrades: BT.minOosTrades, rules: research, listings: LIST ? {status: LIST.status, minListed} : null, dataGaps: researchGaps},
    tradeCols, trades
  };
  /* continuous validation: keep each daily run's per-strategy result (last 60 runs) so a rule is judged on many
     runs, not one lucky day. The previous history comes from the published report. */
  let prevHist = [];
  try {
    const repo = process.env.GITHUB_REPOSITORY || 'gopalakrishnagandhalla/CryptoAcademyTelugu-Intelligence';
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/data/backtest.json?t=${now}`);
    if (r.ok) { const p = await r.json(); if (Array.isArray(p?.research?.history)) prevHist = p.research.history; }
  } catch (e) { log('previous research history unavailable:', e.message); }
  const pick = x => x && x.n ? {n: x.n, avgR: x.avgR, pf: x.pf} : {n: 0};
  out.research.history = prevHist.filter(h => h.t < now - 6 * 36e5).concat([{t: now,
    baseline: Object.assign(pick(out.research.baselineAll), {oosAvgR: out.research.baseline.oos.avgR ?? null, oosN: out.research.baseline.oos.n || 0}),
    rules: Object.fromEntries(research.filter(r => !r.skipped).map(r => [r.id, Object.assign(pick(r.all), {oosN: r.oos.n || 0, oosAvgR: r.oos.avgR ?? null, passed: r.passed})]))}]).slice(-60);
  writeFileSync(join(OUT, 'backtest.json'), JSON.stringify(out));
  log(`data quality: ${loadedCoins}/${syms.length} coins; ${Object.keys(FUND).length} funding histories; ${fngRows.length} Fear & Greed observations`);
  log(`done: ${final.length} trades, ${valid.length} in validated rules, filters ${JSON.stringify(enabled)}`);
}
main().catch(e => { console.error(e); process.exit(1); });
