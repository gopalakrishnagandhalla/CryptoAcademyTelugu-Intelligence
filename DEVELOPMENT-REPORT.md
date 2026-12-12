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

---

# Stage 2: Backtesting lab, research rules, journal analytics

Commit `467c8f0` (merged to `main`, live).

## Built
- **`lab.html`**: lists every simulated trade from the daily report.
  - Filters: timeframe, side, BTC regime, in-sample/out-of-sample, validated rules only, coin.
  - Charts and tables: KPIs with 95% ranges, equity and drawdown chart, month-by-month bars, breakdown tables, walk-forward table per rule, spread stress test, cost-cap test, research rules, assumptions and limitations.
  - Older reports without a trade list fall back to the summary tables.
- **Backtest report** (`scripts/backtest.mjs`): new fields `trades`/`tradeCols`, `byCoin`, `spreadStress` and `research`.
  - The statistics function moved to `assets/analysis.js` (`btStats`), so the page and the backtest share one formula.
  - Optional local cache: `BT_CACHE`.
  - The workflow now also runs the analysis tests and checks that the trade list matches the summary.
- **`scripts/research.mjs`**: 3 research rules. They run through `engine.backtest(..., {sig})`, so they use the same entries, exits, fees, slippage and funding as live V3. They are never used for live signals.
- **Journal**:
  - New tags: plan followed, emotion, and 10 mistake types.
  - New tables: plan discipline, cost of mistakes, results by emotion, long vs short.
  - New stats: average win/loss, break-even win rate, longest losing streak, plus paper-trade expectancy, PF and drawdown.
  - Tags are included in the CSV. Older trades without tags count as "not recorded".
- **Engine**: `backtest()` accepts another rule and records cost per trade. Live `sig()` is unchanged.

## First local run (36 coins, 24 months, same data as the published report)

The baseline matched the published report exactly: 857 trades, 841 in validated rules, +0.155R, PF 1.38, max drawdown 30.9R.

**Research rules:**

| Rule | IS trades / avg R | OOS trades / avg R | PF | Walk-forward |
|---|---|---|---|---|
| Live V3 (baseline) | 467 / +0.106 | 390 / +0.198 | – | live |
| V3 + structure agrees | 303 / +0.096 | 276 / +0.171 | 1.31 | passed, below baseline |
| V3 + room to target | 297 / +0.107 | 249 / +0.231 | 1.39 | passed, beats baseline OOS |
| With-trend liquidity sweep | 1026 / −0.087 | 668 / −0.063 | 0.84 | failed |

**Spread stress test (validated trades):**

| Extra cost per side | Avg R | PF |
|---|---|---|
| 0% | +0.155R | 1.38 |
| +0.02% | +0.148R | 1.36 |
| +0.05% | +0.137R | 1.33 |
| +0.10% | +0.118R | 1.28 |

The edge shrinks with extra cost but stays positive in this test. Two limits remain:
- **Survivorship bias:** coins are picked by today's volume.
- **No historical spread data:** the stress test adds assumed costs; it does not model real spreads.

## Tests
- 21 analysis tests passed. New tests cover:
  - backtest stats against a hand calculation;
  - journal stats;
  - research rules on real data (stop side, targets, no look-ahead).
- Engine smoke tests passed. CI on `dev/platform-upgrade` and on `main` passed. Pages deploy succeeded.
- Browser checks:
  - Lab: fallback mode on the live site; full mode with filters on the local report; Telugu; 375 px with no overflow.
  - Journal: a tagged test trade was saved and the tables appeared, then the trade was deleted.

## Not done
- No research rule is live. "V3 + room to target" should hold up over several daily runs first.
- The fixed journal drawdown display (it showed "+1.50R") is a cosmetic fix only.
