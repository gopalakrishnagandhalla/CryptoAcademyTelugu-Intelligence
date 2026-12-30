# SMC 15M: results of version 2 (30 Dec 2026)

**Better than every earlier version, but still not profitable after costs.**
| Group | Trades | Closed in profit | Net per trade | 95% range |
|---|---|---|---|---|
| Used to choose the rules | 208 | 58% | +0.09R | |
| Used to compare | 513 | 53% | -0.04R | |
| New coins, final test | 619 | 51% | **-0.08R** | -0.17 to 0.00 |
| Everything | 1,340 | 53% | **-0.04R** | -0.09 to +0.02 |

Before costs the total is +77R; estimated costs take 127R. Same trades with 1.5x fees and 2x slippage: -0.10R.
Earlier versions on all 57 coins: hybrid -0.12R (227 trades), SMC only -0.12R, indicators only -0.12R.

What was tried: 1H setups with a 1H entry and with a 15M entry looked good on two groups (up to +0.28R) and failed on later dates (-0.17R and -0.20R), so they were dropped.
What helped in every group: Bitcoin moving the same way (without it -0.11R), stops of at least 1% (without it -0.10R), equal highs / lows only (without it -0.08R).
No single change turns the final test positive.

The rest of this file is the report of version 1.

---

# Engineering report: SMC 15M upgrade (30 Dec 2026, branch dev/v4)

**Result: the system is built and tested, but the strategy is not proven.** Hybrid model: 54 trades in 25 months on 12 coins,
+0.03R per trade after costs, 95% range -0.29R to +0.34R. Zero is well inside that range. It runs as paper signals only.

## A. Existing architecture
Static site (GitHub Pages) with shared JavaScript modules in `assets/`; a 5-minute GitHub Actions scan writes JSON to the `data` branch;
Bitget USDT-M is the only exchange. No backend, database, exchange keys or order code. Rules in `engine.js`, structure in `analysis.js`.

## B. Preserved
All 12 earlier pages, scanners, track record, journal, calculators, saved visitor settings, breakout engine and its daily backtest.
Open breakout trades are still followed. **Changed:** new breakout signals are no longer added to the record or sent to Telegram
(`strategy.publishBreakout: false`); the home page says so.

## C. Files
New: `assets/smc.js`, `smc.html`, `scripts/smc-backtest.mjs`, `tests/smc.mjs`, `tests/fixtures/smc-15m.json`,
`.github/workflows/smc-backtest.yml`, `docs/strategy/`.
Changed: `analysis.js` (optional break buffer, more detail per break), `engine.js` (+DI / -DI output), `bitget.js` (price step, order step, fee rates),
`scan.mjs`, `config.json`, `core.js`, `i18n.js`, `index.html`, `sw.js`, `sitemap.xml`, `quality.yml`; asset version v26 on every page.

## D. SMC engine
Swings (internal 3, external 10), BSL / SSL levels with touches and status, sweeps, BOS, CHoCH, MSS, displacement, FVG and order blocks with
mitigation and invalidation, dealing range, inducement, candle patterns, scoring, signal lifecycle with time and reason.

## E, F, G. Timeframes, entry rules, stop and targets
See `SMC15.md`. Only closed 4H, 1H and 15M candles are used.

## H. Risk
Shared `E.sizePosition` formula, risk capped at 1%. A size is shown only if the visitor saved an account size. The backtest also reports results with at most
3 open trades, 2 in one direction and a 3R daily loss stop. These limits are not applied to the live paper record.

## I. Coins
BTC, ETH, SOL, XRP, BNB, DOGE, ADA, LINK, AVAX, SUI, LTC, BCH, each on its own candles, price step and fees. The other ~340 coins of the
scanner are not covered: none of them has been backtested on these rules.

## J, K, L. Backtest (11 Nov 2024 to 30 Dec 2026, net R per trade)
| Model | Training 60% | Validation 20% | Final test 20% | All | 95% range, all | PF | 1.5x fees, 2x slippage |
|---|---|---|---|---|---|---|---|
| A indicators | -0.11 (668) | -0.30 (37) | -0.29 (104) | -0.14 (809) | -0.22 to -0.06 | 0.74 | -0.20 |
| B SMC only | -0.10 (230) | +0.03 (34) | -0.02 (54) | -0.07 (318) | -0.20 to +0.06 | 0.86 | -0.12 |
| C hybrid | -0.11 (35) | +0.23 (8) | +0.29 (11) | +0.03 (54) | -0.29 to +0.34 | 1.05 | -0.02 |

Without the net reward / risk filter, to have more trades:
| Model | All | 95% range | Before costs, per trade |
|---|---|---|---|
| A | -0.28 (6,204) | -0.31 to -0.25 | -0.05 |
| B | -0.24 (2,839) | -0.28 to -0.20 | -0.06 |
| C | -0.20 (254) | -0.34 to -0.07 | -0.05 |

- **The entry ideas had no edge even before costs** in this data; costs then add about 0.15 to 0.23R per trade.
- C's positive test result is 11 trades. The rule asks for 300 outside training; there are 19. At this pace (19 in 10 months) that takes about 13 years, so more coins or
  different rules are needed, not patience.
- C by direction: long -0.11R (14), short +0.07R (40). BNB had no trade. Quarters, coins and market states are on the page.
- Net reward / risk of 2.0 with a 2.3R plan needs a stop of about 1.4% or more. Most 15M stops are tighter, so this rule alone rejects most setups.
- **Ablation** (no filter, hybrid -0.20R): no removal or addition produced a positive whole-period result. Removing the sweep was least bad (-0.10R, 1,068 trades);
  removing the structure break was worst (-0.26R); MACD, VWAP and Bollinger did not help.
- Settings were fixed before the final test was opened and were not changed afterwards.
  There was no re-optimising walk-forward; the quarter table shows the same fixed rules through time.

## M. Costs
See `SMC15.md`. All are estimates except the exchange fee rates. Funding is an estimate before 1 Oct 2026.

## N, O. Checks
- 34 SMC, 33 analysis, 9 scanner, engine and site tests (13 pages, 1,365 texts in each language) pass.
- 1H / 4H candles built from 15M equal Bitget's own: 3,980 candles, no difference.
- Live-sized history gives the same signal as full history: 68 of 68. A test cuts off later candles and gets the same signals.
- Two past signals followed on 1M candles ended like the 15M backtest.
- A real scan with the new step finished: 12 coins, no data problems. No signal at that moment.
- Page at 1280px and 375px in both languages: no script error, no overflow.
- The project has no type checker, linter or build step. Every script passes a syntax check.

## P. Limitations
- Not validated (see above). No live paper trade yet.
- The scan runs every 5 minutes, so a signal can appear up to about 5 minutes after the candle closes. The paper record uses the price seen then.
- Candles cannot show the order of touches inside 15 minutes; the stop is assumed first.
- 12 large coins that exist today: coins that disappeared are not in the test.
- New GitHub Actions workflow and the live page have not run from `main` yet.

## Q. Safety
`signal_approved: false`, `execution_enabled: false`, order execution disabled in a frozen constant and in every signal. A test fails if order or
signing code appears in the engine or scan. No keys used. SMC signals are not sent to Telegram.

## R. Next
1. Let the paper record run and compare it with the backtest.
2. Test the same fixed rules on 40 to 60 more coins. This is the quickest way to more trades and needs no rule change.
3. Any new idea: choose it on training data, then judge it on candles after 30 Dec 2026.
