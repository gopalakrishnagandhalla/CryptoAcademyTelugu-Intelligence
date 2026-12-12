# Improvement plan

Status: **Done** = built and tested. **Partly** = some of it built and tested, the rest listed. **Needs backend** = cannot work safely on a static site. **Not started**.

The site is static (GitHub Pages) with GitHub Actions as its only server. Anything that needs a secret key at request time (AI analyst, private Telegram commands, paid data) needs a small backend first. The site will not pretend these features work without one.

| Phase | Scope | Status | Notes |
|---|---|---|---|
| 1. Audit | Inspect architecture, secrets, calculations, statuses | Done | AUDIT.md, BUGS.md |
| 2. Bug fixes | Expired status, entry expiry, stale prices, copy format, sizing tests | Done | BUGS.md items 1–10 |
| 3. Indicators and structure | Swings, HH/HL/LH/LL, BOS, CHoCH, FVG, order blocks, equal highs/lows, sweeps, PDH/PDL/PWH/PWL, regime, breadth | Done | `assets/analysis.js`, 18 tests in `tests/analysis.mjs` |
| 4. Market dashboard | Global overview with sources and times, regime with factors, breadth, 5 coins × 5 timeframes, structure and liquidity chart, derivatives table, method notes | Done | `market.html`, checked on desktop, mobile (375 px), English and Telugu |
| 5. Scanner upgrade | Wider universe (up to 300 coins), full and quick scans | Done earlier (`e6d9dc3`) | Structure and liquidity are not yet inputs to the signal engine. Adding them changes live results, so it needs a backtest first. |
| 6. Strategy modules | Keep V3 breakout as the baseline; add other strategies as modules | Partly | `scripts/research.mjs`: 3 research rules run daily through the same execution and walk-forward test, shown on the Lab page. None is used live; a rule that passes needs a separate reviewed engine change. |
| 7. Risk calculator | RR comparison 1:1–1:5, limits, cooldown | Partly | Limits and one tested sizing formula are done. `sizePosition().atR(m)` gives net profit at any R, ready for an RR comparison table. The UI table and cooldown are not built. |
| 8. Backtesting lab | Interactive UI over `backtest.json` | Done | `lab.html`: filters by timeframe, side, regime, in/out-of-sample, coin; equity, drawdown, months, breakdowns, walk-forward, spread stress, cost cap, research rules. |
| 9. Journal analytics | Stats and CSV | Done | Win rate, expectancy, PF, drawdown, avg win/loss, break-even win rate, losing streak; plan / emotion / mistake tags with cost-of-mistake tables; paper expectancy, PF, drawdown; tags in CSV. |
| 10. AI analyst | Explain setups in plain language | Needs backend | Needs a server endpoint that holds `AI_API_KEY`, with rate limiting. See `.env.example`. |
| 11. Telegram | Formatted signal posts | Partly | The scan workflow posts when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` secrets are set. They are not set yet; the repository owner has to add them in GitHub settings. The Copy Signal text now has the requested format. |
| 12. Economic calendar | High-impact events | Partly | The engine already reads the ForexFactory weekly feed to pause setups around news. There is no calendar page yet. |
| 13. Token research / on-chain | Fundamentals, whale flows | Needs paid data | Only with a verified source. No free source gives on-chain flows reliably, and invented numbers will not be shown. |
| 14. Full Telugu | All pages | Partly | Setups, Market, navigation, footer, settings done. Record, Earn, Journal, Risk, Gem finder body text pending. |
| 15. Performance / SEO | Caching, sitemap, meta | Partly | Asset versions, SW cache, sitemap, canonical on Market. A server-side candle cache would cut the Market page's ~110 requests. |

## Order for the next work

1. Telugu body text for Record, Earn, Journal, Risk and Gem finder: no risk to signals.
2. RR comparison table and cooldown in the risk guide: uses the tested `sizePosition`.
3. Economic calendar page from the existing ForexFactory feed, labelled with its delay.
4. "V3 + room to target" passed the walk-forward test and beat the baseline out-of-sample in the first run (see DEVELOPMENT-REPORT.md). Watch it over several daily runs before proposing it as a live change.
5. Backend (for example a Cloudflare Worker) for the AI analyst and the candle cache, with secrets set in its own settings.
