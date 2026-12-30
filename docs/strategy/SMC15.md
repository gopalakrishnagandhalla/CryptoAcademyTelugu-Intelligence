# Active strategy: SMC 15M hybrid

Status: **not validated, paper signals only**. `signal_approved = false`, `execution_enabled = false`, no order code exists.
Code: `assets/smc.js` (one walk for live, page and backtest). Settings: `CONF` in that file. Coins: `smc.coins` in `scripts/config.json`.
Previous strategy (4H / 1D breakout): settings saved in `backup-v3-breakout/`, code still in `assets/engine.js`. To publish it again set
`strategy.publishBreakout` to `true` in `scripts/config.json`.

## Sequence (long; short is the mirror image)
1. 4H: close > EMA50 > EMA200 and structure bullish. Anything else is neutral: no trade.
2. 1H: EMA20 > EMA50 and structure not bearish.
3. Sweep: a 15M wick at least 0.05 ATR below a known sell-side level, same candle closes back above it.
   Levels: previous week / day low, equal lows (0.10 ATR), 1H swing low, external 15M swing low (10 candles each side).
4. Within 24 candles a close above the last internal swing high (3 candles each side) by 0.05 ATR, with displacement in the last
   3 candles: body > 1.2 x median of the 20 before, range >= 1 ATR, close in the top 30%.
   MSS = the structure before was bearish; otherwise BOS. CHoCH = the broken high was a lower high in a bearish structure.
5. Zone from that move: fair value gap (at least 0.15 ATR wide) or order block (last down candle, low to open).
6. First return to the zone within 48 candles, then a bullish candle pattern within 6 candles of the first touch.
7. RSI(14) rising and >= 45 (short: falling and <= 55). Volume >= 1.0 x average, or >= 1.2 x on the break.
8. Stop: below the sweep low and the zone, minus 0.15 ATR (at least 2 ticks). Rejected above 4% or 6 ATR, or below 10 ticks.
9. Targets 1R / 2R / 3R close 20 / 30 / 50%, pulled in front of an equal high, previous day high or previous week high.
10. Net reward / risk, all targets weighted, after estimated costs: at least 2.0.
11. Score at least 75 of 100. It ranks completeness and is never a win probability.
12. Entry at the next 15M open; cancelled if it opens more than 0.3 ATR away. After TP1 the stop goes to break-even with fees.

Premium / discount, inducement, RSI divergence, MACD, VWAP and Bollinger are shown or measured. Only premium / discount counts in the score.
A close beyond the sweep extreme, or all zones used or broken, ends a setup.

## Costs (estimates)
Taker 0.06% + half of a 0.01% spread + 0.03% slippage on entry and stop; targets as limit orders at maker 0.02%.
Bitget publishes about 90 days of funding: real rates inside that time, 0.01% per 8 hours charged to both sides before it.

## Rule for "validated"
All of: at least 300 trades outside training, validation above 0, the whole 95% range of the final test above 0, and still above 0 with
1.5x fees and 2x slippage. The final test part (27 Jul to 30 Dec 2026) has now been looked at, so a changed rule needs new data to be tested on.
