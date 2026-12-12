# Development report: platform upgrade, stage 1

Branch: `dev/platform-upgrade` (from `main` at `7daed7c`). `main` stays unchanged until the checks below pass on GitHub.

## What changed

### New
- **`assets/analysis.js`**: market structure (swings, HH/HL/LH/LL, BOS, CHoCH), fair value gaps with fill %, order blocks with mitigation and invalidation, equal highs/lows with swept/taken status, previous day/week levels, trend summary per timeframe, regime classifier with listed factors, market breadth. It works on closed candles only, uses no future data, and reuses the engine's indicator functions.
- **`market.html`** (new "Market" item in the navigation), all from live data:
  - Global overview: BTC, ETH, total market cap, BTC dominance, Fear & Greed, Bitget open interest. Each tile names its source, and update times are shown. A source that fails shows "n/a".
  - Market regime: score from −3 to +3 with each factor's vote, plus a volatility state.
  - Market breadth: advancing and declining coins, top gainers, losers and volume.
  - Market direction: BTC, ETH, BNB, SOL and XRP on 15M, 1H, 4H, 1D and 1W, with RSI, MACD, ADX, strength, ATR%, volume and structure.
  - Structure and liquidity chart for any of those coins on 15M/1H/4H/1D, with swing sensitivity 2/3/5, and tables of breaks, liquidity, FVGs and order blocks.
  - Derivatives: top 20 by volume, with funding, open interest, 24h volume, bid/ask spread and a plain reading.
  - "How these are calculated" notes.
- **`tests/analysis.mjs`**: 18 tests. **`tests/fixtures/`**: real closed Bitget candles (BTC 1D and 4H, ETH 1W) used by the tests.
- **AUDIT.md, BUGS.md, IMPROVEMENT-PLAN.md, this report, `.env.example`** (placeholders only), **`.gitignore`** (keeps `.env` out of git).

### Changed
- `assets/engine.js`: added `sizePosition()`, the one position-size formula. Signal logic is unchanged.
- `assets/core.js`:
  - `riskCalc` now calls `sizePosition`.
  - "Prices delayed" status after 90 s without prices.
  - Shared CoinGecko cache.
  - Market page in the navigation.
- `index.html`:
  - Entry-window end time on cards.
  - "Expired" status.
  - Copy Signal in the requested format.
- `assets/i18n.js`: about 100 new keys in English and Telugu.
- `assets/style.css`: Market page styles.
- `.github/workflows/quality.yml`: also checks `analysis.js` and runs `tests/analysis.mjs`.
- `sitemap.xml`: added the Market page.
- `sw.js`: caches the new files.
- Asset versions are now `?v=11`.

## Tests

| Check | Result |
|---|---|
| `node tests/engine-smoke.mjs` | Passed |
| `node tests/analysis.mjs` | Passed, 18 of 18 |
| `node --check` on all `assets/*.js`, `sw.js`, `scripts/*.mjs` and inline page scripts | Passed |

The 18 tests:
- **EMA**: hand-calculated values.
- **Wilder RSI**: 70.46 on the classic 15-close example.
- **ATR, MACD and ADX**: behaviour on constant, trending and ranging series.
- **Swing confirmation timing.**
- **HH/HL labels and BOS/CHoCH order.**
- **No-look-ahead check on real BTC 4H data**: structure on the first N candles equals the full run up to N, at 3 cut points.
- **FVG bounds and fill %.**
- **Order block selection.**
- **Equal highs: untouched → swept → taken.**
- **Previous day and week levels.**
- **Trend labels on real data.**
- **Regime rules.**
- **Breadth counting.**
- **Position size**: equals the planned risk including fees.
- **Leverage cap**: lowers the size, and leverage does not change price risk.
- **Fee parity**: the browser and the backtest use the same cost.

### Browser checks (local preview of this branch)
- Market page desktop: all sections rendered with live data, about 110 Bitget requests all HTTP 200, no console errors.
- Market page at 375 px: no horizontal overflow.
- Telugu: headings, tables, regime factors, liquidity names and method notes are translated.
- Setups page: loads with no errors. It showed the "No trade right now" card (0 setups at test time), so the new card lines and Copy Signal could not be seen on a live card.

## Limitations, stated plainly
- Liquidity zones are **inferred from price**, not read from order books. The page says so.
- No open-interest history, long/short ratio or liquidation data: Bitget's public API does not provide it.
- The Market page loads about 110 requests the first time, which is slow on mobile data. A backend cache would fix it.
- Structure, FVG and order blocks are **not** used by the signal engine. Live signals and the published backtest are unchanged.

## Needs credentials or a backend (not working, not claimed)
| Feature | What it needs |
|---|---|
| Telegram posts | Repository owner adds the `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` secrets in GitHub. The code already exists. |
| AI analyst | A backend endpoint holding `AI_API_KEY`, with rate limiting and CORS limited to the site. |
| On-chain / whale data, liquidations | A paid or otherwise verified data source. |

## Deployment
1. Push `dev/platform-upgrade` and wait for the Code quality workflow to pass on it.
2. Fast-forward `main` to it. GitHub Pages deploys from `main`.
3. Check the live Market page and the Setups page.
4. The scan and backtest jobs do not change: they still write to the `data` branch.
