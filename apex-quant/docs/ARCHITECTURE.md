# APEX QUANT — Architecture

## Design principles
1. Data provenance: every observation records exchange, symbol, timeframe, event time and receive time.
2. Fail closed: stale, missing, malformed or conflicting critical data blocks signal publication.
3. Explainability: every candidate stores the rules that passed, failed and were unavailable.
4. Separation of concerns: market data, analytics, risk, paper execution and presentation are independent modules.
5. No look-ahead: signals use only information available at the decision timestamp.
6. Reproducibility: strategy version, configuration and data snapshot are recorded for every backtest and paper trade.

## Planned pipeline
Exchange adapters → normalized market data → data-quality gate → market-regime classifier → universe/liquidity filters → multi-timeframe structure → setup detector → independent validator → risk sizing → paper execution → journal and analytics.

## Initial data contract
Each candle must include:
- venue, market type, symbol, timeframe
- open time and close time (UTC)
- open, high, low, close, base volume
- source timestamp and ingestion timestamp
- completeness flag

Funding, open interest, order-book snapshots and trades must have their own source timestamps and freshness limits. Never silently substitute missing values.

## Signal lifecycle
DISCOVERED → QUALIFIED → CONFIRMED → VALIDATED → PAPER_OPEN → PARTIAL/CLOSED/INVALIDATED/EXPIRED.

A signal must be rejected if its entry is stale, its stop is invalid, the estimated net reward/risk is below configured policy, or critical data checks fail.

## Risk model
Position size is derived from allowed account risk divided by stop distance per unit, then adjusted for contract multiplier, fees and expected slippage. Leverage affects margin and liquidation exposure; it must not be used to disguise the underlying notional risk.

Portfolio controls must include per-trade risk, aggregate open risk, correlated exposure, daily loss stop, maximum drawdown stop and emergency pause.

## Validation requirements
- Unit tests for indicators, structure and sizing.
- Deterministic replay tests using timestamped data.
- Fee, funding, spread and slippage modelling.
- Out-of-sample and walk-forward testing.
- Parameter sensitivity and regime breakdown.
- Paper trading before any consideration of live execution.
- Record rejected candidates to measure missed opportunities and filter bias.

## Deployment boundary
GitHub Pages can host the static dashboard only. Continuous data ingestion, secret handling, durable storage and scheduled workers require a backend. Secrets belong in backend environment variables or a secrets manager, never browser JavaScript or committed files.