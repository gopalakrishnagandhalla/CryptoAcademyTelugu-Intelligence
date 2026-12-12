# Repository audit

Audit date: 12 December 2026 · Audited commit: `7daed7c` on `main` · Work branch: `dev/platform-upgrade`

## Architecture

| Layer | Where | What it does |
|---|---|---|
| Static site | `*.html`, `assets/` on GitHub Pages (from `main`) | Pages: Setups (`index`), Market (`market`, new), Track record, Gem finder, Earn, Journal, Risk guide. There is no server of our own. |
| Signal engine | `assets/engine.js` (UMD: browser and Node) | Indicators (EMA, SMA, Wilder RSI/ATR/ADX, MACD histogram), swing pivots, strategy V3 breakout signals, trade simulation, backtest, record resolution, position sizing. |
| Analysis module | `assets/analysis.js` (new, UMD) | Market structure (HH/HL/LH/LL, BOS, CHoCH), FVG, order blocks, inferred liquidity, trend summary, regime, breadth. It reuses the engine's indicator functions, so the dashboard and the scanner calculate the same way. |
| Exchange access | `assets/bitget.js`, `scripts/exchange.mjs` | Bitget USDT-M public REST and WebSocket, with fallback hosts (`capi.bitget.com`, `ws.bitgetapi.com`) for networks that block `api.bitget.com`. |
| Shared page code | `assets/core.js`, `assets/i18n.js`, `assets/style.css` | Navigation, live price strip, data loading with fallbacks, risk settings, paper trading, English and Telugu text. |
| Server jobs | `.github/workflows/scan.yml`, `backtest.yml` | GitHub Actions. They write `latest.json`, `history.json` and `backtest.json` to the `data` branch. cron-job.org triggers the scan every 5 minutes. |
| Checks | `.github/workflows/quality.yml`, `tests/` | Syntax checks, engine smoke tests, analysis tests (new). |

### Data flow

1. The scan job loads Bitget candles, runs `scanMarket()` and commits `latest.json` and `history.json` to the `data` branch.
2. Pages read those files from raw.githubusercontent. If the copy is stale, they fall back to the GitHub contents API, which allows 60 requests per hour per IP.
3. Live prices come from the Bitget WebSocket, with REST polling as the fallback.
4. The Market page loads closed candles straight from Bitget in the browser.

## Checks performed

| Area | Result |
|---|---|
| Secrets in the repository (bot tokens, `sk-`, `ghp_`, API keys) | None found. Telegram credentials are read only from GitHub Actions secrets in workflows. |
| Mock or random market data | None. Every number comes from Bitget, CoinGecko, alternative.me, or the scan files. |
| Fee consistency | The risk calculator, paper trading and backtest all use `CONF.costPct` (0.1% per side, fee plus slippage). |
| Risk limits | Risk per trade is capped at 5% and leverage at 20× (`CAT.LIMITS`), clamped on load and on input. |
| Reward:risk presentation | 1:3 is the final target. Half the position closes at 1R, so the blended result when both targets hit is about 2R. The cards, risk line and copy text say this. |
| Position sizing | One formula, `CATEngine.sizePosition`, is now used by the cards, copy text, paper trades and risk calculator, and it is covered by tests. Before this change it existed only in browser code. |
| Status labels | The `expired` setup status had no label: an entry window that passed showed as "Entry passed". Fixed (see BUGS.md). |
| Look-ahead | The engine confirms swing pivots 3 candles later. The new analysis module does the same, and a test checks it on real data. |
| Translations | Setups, Market, navigation, footer and settings are in English and Telugu. Record, Earn, Journal, Risk and Gem finder still have English-only body text. |
| Accessibility | Buttons use `aria-pressed`, the chart has `role="img"` with a label, tables have headers. |
| SEO | Titles, descriptions, canonical link on the new page, `robots.txt`, `sitemap.xml` (7 URLs). |
| Rate limits | Bitget answers HTTP 429 when 1D history requests come in bursts, so the dashboards load candles two at a time. CoinGecko's free API answers 429 without CORS headers, so `/global` is now cached for 5 minutes and shared between pages. |

## Known platform limits (not code bugs)

- raw.githubusercontent can serve files up to about 15 minutes old. The GitHub API fallback covers this until its 60 requests/hour per IP limit is used up.
- GitHub Actions cron is unreliable, so cron-job.org triggers the scan.
- The in-app preview browser reports a service-worker registration error. Normal browsers register it.
