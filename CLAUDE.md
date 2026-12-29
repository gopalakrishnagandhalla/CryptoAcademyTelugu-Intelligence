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
`node tests/engine-smoke.mjs && node tests/analysis.mjs && node tests/scanners.mjs`

## V4 status
Done: `assets/scanners.js` (breakouts, sweeps, RSI divergence, volume spikes, 50/200 cross, trend-flip level,
support/resistance, scenario, liquidation estimate, calculator formulas) and `tests/scanners.mjs`.
It is not used by any page or by the scan yet.

To do, in this order:
1. **Signals.** The owner approved turning off the opportunity track: set `opportunity.enabled` to false in
   `scripts/config.json`; open opportunity trades must still be followed until they close. On 30 Dec 2026 it had
   27 closed trades, 22 of them losses, about -20R, and the core rule had recorded none since 13 Dec.
   `record.html` opens on the Core tab, which is empty, so those losses are hidden: always show a summary of
   Core, Opportunity and Old system side by side (closed, win rate, average R, total R, max drawdown, open).
   Hide the Opportunity count on `index.html` when it is 0. Add a V4 entry to `data/versions.json`.
   Test that RWUSDUSDT stays out of the universe (its old records lost up to 16R to fees on a tiny stop).
2. **Scan output.** Add an `onCoin(sym, D)` hook and a `with1h` option to `E.scanMarket` (1H candles are loaded only
   for the opportunity track today). `scripts/scan.mjs` then writes `scanners.json` with `tfScan` for 1h, 4h and 1d.
   Quick scans cover about 40 coins: refresh 1H for the rest of the top 100 after each hourly close, and carry
   older readings with their own time.
3. **`coin.html?symbol=BTC`.** Price, funding, OI, 1H/4H/1D table (trend, flip level, RSI), structure chart,
   levels, scenario labelled "analysis, not a signal", and the coin's published signals including losses.
   Move the chart function out of `market.html` into a shared file.
4. **`scanners.html`.** RSI heatmap (top 100) and one tab per scanner, each with its rule written on the page.
5. **Liquidation estimate.** Store hourly OI for 30 days for about 12 major coins (new file on the `data` branch,
   seeded from `market-hist.json`, which keeps 26 hours), publish `liqMap`, label it "Estimate, not real orders".
6. **`calculators.html`.** Position size (`sizePosition`), liquidation price, risk/reward, futures PnL.
7. Add new pages to the navigation, `sitemap.xml`, `sw.js` and the checks in `.github/workflows/quality.yml`.
   `risk.html` still says coins must be listed on several exchanges; V3.5 removed that rule.
8. Check every page on desktop and 375px in both languages, then ask the owner before going live.
Later, needs the owner's keys and cost approval: Telugu AI explanations and a Telegram question bot.
