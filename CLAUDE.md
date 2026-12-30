# Crypto Academy Telugu Intelligence

Static site on GitHub Pages (deploys from `main`). GitHub Actions scans Bitget USDT-M futures every 5 minutes and
force-pushes JSON to the `data` branch. Read AUDIT.md, IMPROVEMENT-PLAN.md and DEVELOPMENT-REPORT.md for background.

## Rules
- Work on `dev/v4`. Merge or push to `main` only when the owner says "go live".
- Reuse `assets/engine.js`, `assets/analysis.js`, `assets/scanners.js`. One formula, one place.
- Closed candles only, no look-ahead, no sample data on pages. A failed source shows "n/a".
- Never change live signal rules without a backtest and the owner's approval.
- Every page: works at 375px, English + Telugu (`assets/i18n.js`, same keys in both), shows source and update time.
- Original design and text; do not copy other sites. No API keys in the repo or in frontend code.
- When assets change, bump `?v=` in every HTML file and `CACHE` in `sw.js`.

## Tests
`node tests/engine-smoke.mjs && node tests/analysis.mjs && node tests/scanners.mjs && node tests/smc.mjs && node tests/site.mjs`

## V4 status
Done: `assets/scanners.js` (breakouts, sweeps, RSI divergence, volume spikes, 50/200 cross, trend-flip level,
support/resistance, scenario, liquidation estimate, calculator formulas) and `tests/scanners.mjs`.
The scan publishes its readings in `scanners.json`; `coin.html` uses it in the browser.

To do, in this order:
1. **Signals.** DONE 30 Dec 2026. Opportunity track off; `E.recordGroup` / `E.recordStats` are the one formula for
   record groups and results. Set the date of the V4 entry in `data/versions.json` to the go-live day.
2. **Scan output.** DONE. `scanners.json` on the `data` branch: `coins[SYM]["1h"|"4h"|"1d"]` = `tfScan` reading with its
   own close time `ct`, plus `p`, `chg`, `vol`. 1H of the top 100 (any volume above the full-scan floor) is refreshed once
   per hourly close; all coins after each 4H close. `X.mergeReadings` carries older readings and drops stale ones.
3. **`coin.html?symbol=BTC`.** DONE. The chart is `assets/chart.js` (`CATChart.draw`, also used by `market.html`);
   `CAT.coinUrl(sym)` links to the page, `CAT.scanTags(reading)` prints scanner findings.
4. **`scanners.html`.** DONE. Reads `scanners.json`, so it shows "unavailable" until the V4 scan runs from `main`.
   Rule texts take their numbers from `X.P`; `#bo`, `#sw`, `#dv`, `#vol`, `#x`, `#fl` open a tab.
5. **Liquidation estimate.** DONE. `data` branch: `oi-hist.json` (one OI sample per hour in coins, 30 days, seeded from
   `market-hist.json`) and `liqmap.json` (levels, worked out again after every hourly close). Coins: `liquidationMap` in
   `scripts/config.json`. Shown on `coin.html`.
6. **`calculators.html`.** DONE. Tabs `#pos`, `#liq`, `#rr`, `#pnl`; the maintenance margin rate can be read from Bitget
   (`/fapi/v1/leverageBracket` in `assets/bitget.js`). `risk.html` keeps its own form on the same `E.sizePosition`.
7. **Navigation and checks.** DONE. Scanners is in the top menu, Coin analysis and Calculators are under Tools.
   `tests/site.mjs` checks text keys, sitemap, `sw.js` and `?v=` on every page, so a new page must be added to all of them.
8. **Page check.** DONE: 12 pages, 1280px and 375px, both languages, no overflow or script errors. V4 went live on 2026-12-30.
   `risk.html` and `journal.html` are fully translated since V4.1 (`rk.*`, `jr.*`); setup names stay in English and stored
   journal values never change with the language.
Later, needs the owner's keys and cost approval: Telugu AI explanations and a Telegram question bot.

## V5 (live since 30 Dec 2026, website and Telegram)
Active strategy: SMC 15M version 2. Read `docs/strategy/SMC15.md` (rules) and `SMC15-REPORT.md` (results: **loses about 0.04R per trade in the backtest**, paper only).
`assets/smc.js` is the only place for the rules: `M.live()` for the live scan, the pages and model D of `scripts/smc-backtest.mjs`; `M.CONF` is version 1.
All backtest groups have been looked at: judge new ideas only on candles after 30 Dec 2026.
Pages: index (signals), coin, scanners, record, risk, calculators, journal, 404. The old gate, futures, market, lab, tools pages were removed at the owner's request (git history has them).
Live prices: Bitget WebSocket, painted every second (`CAT.follow` adds coins). `index.html` re-checks coins with a waiting zone about 4 s after every 15M close; the paper record and Telegram still come from the 5-minute server scan.
`data` branch: `smc.json`, `smc-hist.json` (paper record), `smc-backtest.json`. `smc.telegram` in `scripts/config.json` posts SMC signals; `strategy.publishBreakout`
switches the old breakout signals back on. Never set `signal_approved` or add order code without the owner.
