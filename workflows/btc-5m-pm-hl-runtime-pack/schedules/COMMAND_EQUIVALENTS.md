# Command equivalents

These are the deterministic workflow-run equivalents for the schedule recipes. They are useful for manual smoke tests before you create schedules.

## Scan

```bash
workflow run btc-5m-pm-hl-maker-scan --summary --input '{
  "asset":"BTC",
  "timeframe":"5min",
  "selection":"current",
  "minEdgePct":0.028,
  "pmOrderUsd":5,
  "maxAnnualizedVol":1.25,
  "hedgeEta":0.35,
  "maxGrossBtcDeltaUsd":200,
  "realizedVolEwmaLambda":0.93,
  "regimeShortVolReturnCount":4,
  "probabilityAdaptiveEdgeSlopePct":0.04,
  "liveExecution":false
}'
```

## Place

```bash
workflow run btc-5m-pm-hl-maker-place --live --summary --input '{
  "asset":"BTC",
  "timeframe":"5min",
  "selection":"current",
  "liveExecution":true,
  "minEdgePct":0.028,
  "pmOrderUsd":5,
  "hedgeEta":0.35,
  "pmMaxOpenOrders":1,
  "maxAnnualizedVol":1.25,
  "allowProxyAnchorLive":false,
  "realizedVolEwmaLambda":0.93,
  "regimeShortVolReturnCount":4,
  "probabilityAdaptiveEdgeSlopePct":0.04,
  "maxGrossBtcDeltaUsd":200,
  "maxHedgeStepUsd":100,
  "reverseHedgeBandUsd":60,
  "reverseConfirmCycles":2,
  "flattenBeforeReverse":true
}'
```

## Inventory sync

```bash
workflow run btc-5m-pm-hl-inventory-sync --live --summary --input '{
  "asset":"BTC",
  "timeframe":"5min",
  "selection":"current",
  "liveExecution":true,
  "hedgeEta":0.35,
  "hedgeBandUsd":30,
  "maxGrossBtcDeltaUsd":200,
  "maxHedgeStepUsd":100,
  "reverseHedgeBandUsd":60,
  "reverseConfirmCycles":2,
  "flattenBeforeReverse":true,
  "cancelPmOrdersBeforeExpirySec":45
}'
```

## Attribution

```bash
workflow run btc-5m-pm-hl-attribution --summary --input '{
  "asset":"BTC",
  "lookbackDays":7,
  "tradeLimit":500,
  "hedgeBandUsd":30
}'
```

## Notes

- Run the two live workflows only with both `--live` and `"liveExecution": true`.
- The shipped micro-size profile assumes about `$250` on Polymarket and `$150` on Hyperliquid.
- `btc-5m-pm-hl-maker-place` and `btc-5m-pm-hl-inventory-sync` hedge with Hyperliquid BTC perp market orders.
- `btc-5m-pm-hl-maker-place` does not consume `hedgeBandUsd`; keep that setting on `inventory-sync` and `attribution`.
- The shipped posture keeps `pmOrderUsd = 5`, `hedgeEta = 0.35`, `maxGrossBtcDeltaUsd = 200`, `realizedVolEwmaLambda = 0.93`, `regimeShortVolReturnCount = 4`, `probabilityAdaptiveEdgeSlopePct = 0.04`, `maxHedgeStepUsd = 100`, `reverseHedgeBandUsd = 60`, `reverseConfirmCycles = 2`, and `flattenBeforeReverse = true` on `maker-place` + `inventory-sync`, plus `hedgeBandUsd = 30` on `inventory-sync` + `attribution`.
- The schedule recipes in this pack use UTC to avoid DST edge cases around minute-aligned crypto series.
- If your local `createScheduledPrompt` schema prefers a commands target instead of a workflow target, these exact commands are the payloads to wire in.
