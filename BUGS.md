# Bugs found and their status

Status meanings: **Fixed** = changed and checked in tests or the browser. **Open** = known, not fixed yet.

## Found during this upgrade (branch `dev/platform-upgrade`)

| # | Bug | Effect | Status | How it was checked |
|---|---|---|---|---|
| 1 | The `expired` status had no entry in the setup card's status map. | When the entry window closed, the card fell back to "Entry passed", which says price moved, not that time ran out. | Fixed: new "Expired" label in English and Telugu. | Code path reviewed. No live setup was open to see it on screen. |
| 2 | Cards did not show when the entry window ends. | Users could take a setup after it was no longer valid. | Fixed: cards show "Entry window ends" and the status turns Expired after it. The time is the close of the second candle after the signal candle, the same rule paper trading uses (age ≤ 1). | Formula checked in Node for age 0 and age 1. |
| 3 | The first version of that expiry formula (written in this session) counted one candle too many. | The window would have looked one candle longer than paper trading allows. | Fixed before commit. | Same Node check. |
| 4 | Old prices could stay on screen marked "Live". | If the socket and polling both stopped quietly, prices froze while the status still said Live. | Fixed: after 90 s with no price, the status shows "Prices delayed". It returns to Live when prices resume. | Code reviewed. A real outage was not simulated. |
| 5 | Copy Signal text did not follow the requested format. | Missing direction, timeframe, strategy, signal time, current status and expiry lines. | Fixed: the new format has COIN / USDT, DIRECTION, TIMEFRAME, STRATEGY, ENTRY (with expiry), STOP LOSS, TP1, TP2, RISK, REWARD, SIGNAL TIME, CURRENT STATUS, SCORE, and a disclaimer. | Syntax checked. No live setup was open to click Copy. |
| 6 | Position sizing lived only in `core.js` (browser). | The most important formula on the site had no automated test. | Fixed: moved to `CATEngine.sizePosition`, and `core.js` calls it. 3 tests cover it. | `tests/analysis.mjs` |
| 7 | Market page coin rows were overwritten by the live 24h-change updater. | The new direction table showed only percentages. Cause: both used the `data-c` attribute. | Fixed: the table uses `data-coin`. | Browser |
| 8 | CoinGecko `/global` was requested on every page load. | After a few reloads CoinGecko answered 429 without CORS headers, and market cap and dominance went blank. | Fixed: shared 5-minute cache in localStorage. A copy up to 1 hour old is used if CoinGecko fails, and its own `updated_at` time is shown. | Browser |
| 9 | Two equal swing highs were both counted as swings (found while writing tests). | A flat top produced two swing points and could produce a duplicate equal-high level. | Fixed in `analysis.js`: the first of two equal highs (lows) is the swing. The signal engine's own pivot rule was not changed, so live signals and backtests are unaffected. | `tests/analysis.mjs` |
| 10 | Previous-day and previous-week levels were checked from the start of that period. | A level could be reported as "swept" by candles from inside its own day or week. | Fixed: checking starts after the period closes. | Code reviewed and covered by a fixture test. |

## Fixed in earlier commits on `main`

| Commit | Fix |
|---|---|
| `b49efc1` | Stale raw.githubusercontent data (GitHub API fallback added); the live strip showing "Reconnecting" while polling worked; asset caching; Earn page funding outliers. |
| `7daed7c` | Leverage max 125 → 20; risk max 10% → 5%; risk-calculator fee 0.12% → the backtest's 0.1%; "1:3" presented as 2R blended; copy text TP1 R calculated from the real TP1; backtest tile race; "12-month" label vs 24 months of data. |

## Open

| Bug or gap | Why it is still open |
|---|---|
| Record, Earn, Journal, Risk and Gem finder body text is English only. | Large translation job; navigation, footer and Setups/Market are done. |
| The Market page makes about 110 Bitget requests on first load (25 coin/timeframe pairs, 300 candles each, paged). | It works within Bitget limits at two requests at a time, but it is slow on mobile data. A server-side cache would fix it (needs a backend). |
| No open-interest history, long/short ratio or liquidation data. | Bitget's public API does not provide their history. The page says so instead of showing invented numbers. |
