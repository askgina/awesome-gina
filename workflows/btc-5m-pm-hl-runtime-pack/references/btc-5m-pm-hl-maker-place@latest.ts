/**
 * Reference workflow artifact for the BTC 5m Polymarket x Hyperliquid runtime pack.
 *
 * Design choices:
 * - single-ts-step workflows to reduce dependence on partially exposed host-tool output contracts
 * - explicit stateFiles for shared mutable state
 * - no reliance on workflow-level retry
 * - external cadence via createScheduledPrompt, not workflow triggers
 *
 * Validate exact step field names and any schedule-target schema names once inside your local runtime.
 */

const runCode = String.raw`
const dirname = (filePath) => filePath.slice(0, filePath.lastIndexOf("/")) || "/";
const workflowInput =
  typeof inputs !== "undefined" && inputs && typeof inputs === "object"
    ? inputs
    : typeof input !== "undefined" && input && typeof input === "object"
      ? input
      : {};
const STATE_DIR = typeof workflowInput?.stateDir === "string" && workflowInput.stateDir.trim()
  ? workflowInput.stateDir
  : "/workspace/artifacts/crossover";
const STATE_PATH = typeof workflowInput?.statePath === "string" && workflowInput.statePath.trim()
  ? workflowInput.statePath
  : STATE_DIR + "/btc-5m-pm-hl-shared.json";
const STATE_LOCK_PATH = STATE_PATH + ".lock";
const pick = (...vals) => vals.find((v) => v !== undefined && v !== null);
const asArray = (v) => Array.isArray(v) ? v : (v == null ? [] : [v]);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const WINDOW_SECONDS = 5 * 60;
const LEGACY_VOL_FALLBACK = 0.60;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const toNum = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const cleaned = v.replace(/[$,%_, ]/g, "").trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const roundPrice = (x) => Math.round(clamp(x, 0.01, 0.99) * 100) / 100;
const normCdf = (x) => {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + p * z);
  const erf = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + sign * erf);
};
const stdPdf = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
const firstNumber = (text) => {
  if (!text || typeof text !== "string") return null;
  const m = text.replace(/,/g, "").match(/(-?\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
};
const parseDateMs = (v) => {
  const n = toNum(v);
  if (n != null && n > 1_000_000_000_000) return n;
  if (n != null && n > 1_000_000_000) return n * 1000;
  if (typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
};
const normalizedEntryPrice = toNum(pick(workflowInput?.entryPrice, workflowInput?.entry_price));
const normalizedEntryMaxPrice = toNum(pick(workflowInput?.entryMaxPrice, workflowInput?.entry_max_price));
const cfg = {
  asset: "BTC",
  timeframe: "5min",
  selection: "current",
  priceStep: 0.01,
  minEdgePct: 0.028,
  adaptiveEdgeFloorPct: 0.028,
  adaptiveEdgeCeilingPct: 0.07,
  adaptiveTimePressureWeight: 0.45,
  adaptiveVolPressureWeight: 0.35,
  adaptiveSignalPressureWeight: 0.30,
  adaptivePricePressureWeight: 0.30,
  entryAfterStartSec: 15,
  entryPrice: normalizedEntryPrice,
  entryMaxPrice: normalizedEntryMaxPrice ?? 0.70,
  stopNewOrdersBeforeExpirySec: 45,
  maxAnnualizedVol: 1.25,
  maxHlTopSpreadBps: 5,
  hedgeEta: 0.35,
  pmOrderUsd: 5,
  pmMaxOpenOrders: 1,
  maxPmOrderAgeSec: 120,
  reverseHedgeBandUsd: 60,
  reverseConfirmCycles: 2,
  flattenBeforeReverse: true,
  maxGrossBtcDeltaUsd: 200,
  maxHedgeStepUsd: 100,
  maxHlLeverage: 2,
  hlMarketSlippage: 0.0025,
  minHlOrderCoin: 0.001,
  immediateHedgeOnFill: true,
  allowProxyAnchorLive: false,
  realizedVolLookbackMinutes: 120,
  realizedVolEwmaLambda: 0.93,
  regimeShortVolReturnCount: 4,
  probabilityAdaptiveEdgeSlopePct: 0.04,
  liveExecution: false,
  ...workflowInput,
  ...(normalizedEntryPrice != null ? { entryPrice: normalizedEntryPrice } : {}),
  ...(normalizedEntryMaxPrice != null ? { entryMaxPrice: normalizedEntryMaxPrice } : {}),
};
const EXECUTION_HISTORY_LIMIT = 200;
const HEDGE_HISTORY_LIMIT = 200;
const SERIES_STATE_HISTORY_LIMIT = 64;
const signOf = (value) => {
  const n = toNum(value) ?? 0;
  if (Math.abs(n) < 1e-9) return 0;
  return n > 0 ? 1 : -1;
};
const emptyPendingReverseHedge = () => ({
  desiredSign: 0,
  desiredTargetHlUsd: 0,
  evidenceUsd: 0,
  consecutiveCount: 0,
  source: null,
  lastSeenTs: null,
  lastDecision: "idle",
});
const normalizePendingReverseHedge = (pending) => {
  const raw = pending && typeof pending === "object" ? pending : {};
  return {
    desiredSign: signOf(raw?.desiredSign),
    desiredTargetHlUsd: toNum(raw?.desiredTargetHlUsd) ?? 0,
    evidenceUsd: Math.abs(toNum(raw?.evidenceUsd) ?? 0),
    consecutiveCount: Math.max(0, Math.trunc(toNum(raw?.consecutiveCount) ?? 0)),
    source: typeof raw?.source === "string" ? raw.source : null,
    lastSeenTs: typeof raw?.lastSeenTs === "string" ? raw.lastSeenTs : null,
    lastDecision: typeof raw?.lastDecision === "string" ? raw.lastDecision : "idle",
  };
};
const updatePendingReverseHedge = (seriesState, pending, patch) => {
  const next = {
    ...pending,
    ...patch,
    desiredSign: signOf(pick(patch?.desiredSign, pending?.desiredSign, 0)),
    desiredTargetHlUsd: toNum(pick(patch?.desiredTargetHlUsd, pending?.desiredTargetHlUsd, 0)) ?? 0,
    evidenceUsd: Math.abs(toNum(pick(patch?.evidenceUsd, pending?.evidenceUsd, 0)) ?? 0),
    consecutiveCount: Math.max(0, Math.trunc(toNum(pick(patch?.consecutiveCount, pending?.consecutiveCount, 0)) ?? 0)),
    source: typeof pick(patch?.source, pending?.source) === "string" ? pick(patch?.source, pending?.source) : null,
    lastSeenTs: typeof pick(patch?.lastSeenTs, pending?.lastSeenTs) === "string" ? pick(patch?.lastSeenTs, pending?.lastSeenTs) : null,
    lastDecision: typeof pick(patch?.lastDecision, pending?.lastDecision) === "string" ? pick(patch?.lastDecision, pending?.lastDecision) : "idle",
  };
  seriesState.pendingReverseHedge = next;
  return next;
};
const emptySeriesRuntimeState = (marketId) => ({
  marketId: typeof marketId === "string" && marketId.trim() ? marketId : null,
  anchorPrice: null,
  anchorSource: null,
  openingReferenceMode: null,
  openingReferenceTs: null,
  cooldownUntilMs: 0,
  pendingReverseHedge: emptyPendingReverseHedge(),
  lastTouchedTs: null,
});
const normalizeSeriesRuntimeState = (seriesState, marketId) => {
  const raw = seriesState && typeof seriesState === "object" ? seriesState : {};
  const normalizedMarketId =
    typeof marketId === "string" && marketId.trim()
      ? marketId
      : typeof raw?.marketId === "string" && raw.marketId.trim()
        ? raw.marketId
        : null;
  return {
    marketId: normalizedMarketId,
    anchorPrice: toNum(raw?.anchorPrice),
    anchorSource: typeof raw?.anchorSource === "string" ? raw.anchorSource : null,
    openingReferenceMode:
      typeof raw?.openingReferenceMode === "string" ? raw.openingReferenceMode : null,
    openingReferenceTs:
      typeof raw?.openingReferenceTs === "string" ? raw.openingReferenceTs : null,
    cooldownUntilMs: Math.max(0, Math.trunc(toNum(raw?.cooldownUntilMs) ?? 0)),
    pendingReverseHedge: normalizePendingReverseHedge(raw?.pendingReverseHedge),
    lastTouchedTs: typeof raw?.lastTouchedTs === "string" ? raw.lastTouchedTs : null,
  };
};
const normalizeSeriesRuntimeStateMap = (rawMap) => {
  if (!rawMap || typeof rawMap !== "object") return {};
  return Object.fromEntries(
    Object.entries(rawMap)
      .map(([marketId, seriesState]) => {
        const normalized = normalizeSeriesRuntimeState(seriesState, marketId);
        return normalized.marketId ? [normalized.marketId, normalized] : null;
      })
      .filter((entry) => entry != null)
  );
};
const touchSeriesRuntimeState = (seriesState, nowMs) => {
  seriesState.lastTouchedTs = new Date(nowMs).toISOString();
  return seriesState;
};
const getSeriesRuntimeState = (state, marketId) => {
  const normalizedMarketId = typeof marketId === "string" ? marketId.trim() : "";
  if (!normalizedMarketId) return emptySeriesRuntimeState(null);
  if (!state.seriesStateByMarket || typeof state.seriesStateByMarket !== "object") {
    state.seriesStateByMarket = {};
  }
  const existing = state.seriesStateByMarket[normalizedMarketId];
  const next = normalizeSeriesRuntimeState(
    existing ?? emptySeriesRuntimeState(normalizedMarketId),
    normalizedMarketId,
  );
  state.seriesStateByMarket[normalizedMarketId] = next;
  return next;
};
const applySeriesRuntimeProjection = (state, marketId) => {
  const normalizedMarketId = typeof marketId === "string" && marketId.trim() ? marketId : null;
  const seriesState =
    normalizedMarketId && state?.seriesStateByMarket
      ? normalizeSeriesRuntimeState(state.seriesStateByMarket[normalizedMarketId], normalizedMarketId)
      : null;
  if (seriesState && normalizedMarketId) {
    state.seriesStateByMarket[normalizedMarketId] = seriesState;
    state.currentSeriesId = normalizedMarketId;
    state.anchorPrice = seriesState.anchorPrice;
    state.anchorSource = seriesState.anchorSource;
    state.openingReferenceMode = seriesState.openingReferenceMode;
    state.openingReferenceTs = seriesState.openingReferenceTs;
    state.cooldownUntilMs = seriesState.cooldownUntilMs;
    state.pendingReverseHedge = normalizePendingReverseHedge(seriesState.pendingReverseHedge);
    return seriesState;
  }
  state.currentSeriesId = null;
  state.anchorPrice = null;
  state.anchorSource = null;
  state.openingReferenceMode = null;
  state.openingReferenceTs = null;
  state.cooldownUntilMs = 0;
  state.pendingReverseHedge = emptyPendingReverseHedge();
  return emptySeriesRuntimeState(null);
};
const compactSeriesRuntimeState = (seriesState, marketId) => {
  const normalized = normalizeSeriesRuntimeState(seriesState, marketId);
  if (!normalized.marketId) return null;
  return {
    ...(normalized.anchorPrice != null ? { anchorPrice: normalized.anchorPrice } : {}),
    ...(normalized.anchorSource ? { anchorSource: normalized.anchorSource } : {}),
    ...(normalized.openingReferenceMode ? { openingReferenceMode: normalized.openingReferenceMode } : {}),
    ...(normalized.openingReferenceTs ? { openingReferenceTs: normalized.openingReferenceTs } : {}),
    ...(normalized.cooldownUntilMs > 0 ? { cooldownUntilMs: normalized.cooldownUntilMs } : {}),
    pendingReverseHedge: normalizePendingReverseHedge(normalized.pendingReverseHedge),
    ...(normalized.lastTouchedTs ? { lastTouchedTs: normalized.lastTouchedTs } : {}),
  };
};
const compactSeriesRuntimeStateMap = (state) => {
  const currentSeriesId =
    state?.currentSeriesId == null ? null : String(state.currentSeriesId);
  return Object.fromEntries(
    Object.entries(normalizeSeriesRuntimeStateMap(state?.seriesStateByMarket))
      .sort(([leftId, leftState], [rightId, rightState]) => {
        if (leftId === currentSeriesId && rightId !== currentSeriesId) return -1;
        if (rightId === currentSeriesId && leftId !== currentSeriesId) return 1;
        return (
          (parseDateMs(rightState?.lastTouchedTs) ?? 0) -
          (parseDateMs(leftState?.lastTouchedTs) ?? 0)
        );
      })
      .slice(0, SERIES_STATE_HISTORY_LIMIT)
      .map(([marketId, seriesState]) => [
        marketId,
        compactSeriesRuntimeState(seriesState, marketId),
      ])
      .filter((entry) => entry[1] != null)
  );
};
const getTableRows = async (toolResult, sqlText) => {
  if (Array.isArray(toolResult)) return toolResult;
  if (Array.isArray(toolResult?.rows)) return toolResult.rows;
  if (toolResult?.table && typeof sql === "function") return await sql(sqlText.replace(/__TABLE__/g, toolResult.table));
  return [];
};
const extractSeries = (raw) => {
  const wrapped = pick(raw?.market, raw?.currentMarket, raw?.data, raw?.result, raw);
  const market = pick(
    wrapped?.market,
    Array.isArray(wrapped?.markets) ? wrapped.markets[0] : undefined,
    Array.isArray(raw?.markets) ? raw.markets[0] : undefined,
    wrapped
  );
  const tokens = asArray(pick(market?.tokens, market?.token_ids, market?.clob_tokens));
  const outcomes = asArray(pick(
    Array.isArray(market?.outcomes) ? market.outcomes.map((o) => pick(o?.name, o?.outcome, o?.label)) : undefined,
    market?.market?.outcomes,
    tokens.map((t) => pick(t?.outcome, t?.name))
  ));
  const tokenIds = asArray(pick(
    Array.isArray(market?.outcomes) ? market.outcomes.map((o) => pick(o?.token_id, o?.tokenId, o?.id)) : undefined,
    market?.clob_token_ids,
    market?.clobTokenIds,
    market?.tokenIds,
    tokens.map((t) => pick(t?.tokenId, t?.token_id, t?.id))
  ));
  const named = outcomes.map((label, i) => ({ label: String(label ?? "").trim(), tokenId: tokenIds[i] ?? null }));
  const up = named.find((x) => /up|higher|yes/i.test(x.label)) ?? named[0] ?? { label: "Up", tokenId: null };
  const down = named.find((x) => /down|lower|no/i.test(x.label)) ?? named[1] ?? { label: "Down", tokenId: null };
  const question = String(pick(market?.question, market?.title, market?.market_title, raw?.question, "") ?? "");
  const description = String(pick(market?.description, raw?.description, "") ?? "");
  const strikeRelevantText =
    /\b(above|below|over|under|at least|at or above|at or below)\b/i.test(question) ||
    /\b(above|below|over|under|at least|at or above|at or below)\b/i.test(description);
  const explicitOpeningReference = toNum(pick(
    market?.price_to_beat,
    market?.priceToBeat,
    market?.openingReference,
    market?.opening_reference,
    raw?.price_to_beat,
    raw?.priceToBeat,
    raw?.openingReference,
    raw?.opening_reference,
  ));
  const parsedStrike = strikeRelevantText ? (firstNumber(question) ?? firstNumber(description)) : null;
  const openingReferenceValue = explicitOpeningReference ?? parsedStrike;
  const explicitOpeningReferenceMode = pick(
    market?.openingReferenceMode,
    market?.opening_reference_mode,
    raw?.openingReferenceMode,
    raw?.opening_reference_mode,
  );
  const openingReferenceMode =
    explicitOpeningReference != null
      ? String(explicitOpeningReferenceMode ?? "parsed_market_text_only")
      : openingReferenceValue != null
        ? "parsed_market_text_only"
        : "hl_proxy";
  const openingReferenceTsRaw = pick(
    market?.openingReferenceTs,
    market?.opening_reference_ts,
    raw?.openingReferenceTs,
    raw?.opening_reference_ts,
  );
  const openingReferenceTsMs = parseDateMs(openingReferenceTsRaw);
  return {
    marketId: String(pick(market?.id, market?.marketId, market?.market_id, raw?.id, raw?.marketId) ?? ""),
    question,
    description,
    slug: pick(market?.slug, market?.market_slug, raw?.slug) ?? null,
    startMs: parseDateMs(pick(market?.start_date, market?.startDate, market?.startsAt, raw?.start_date)),
    endMs: parseDateMs(pick(market?.end_date, market?.endDate, market?.expiresAt, market?.endsAt, raw?.end_date)),
    upOutcome: up.label || "Up",
    downOutcome: down.label || "Down",
    upTokenId: up.tokenId,
    downTokenId: down.tokenId,
    parsedStrike: openingReferenceValue,
    openingReferenceMode,
    openingReferenceTs: openingReferenceTsMs != null ? new Date(openingReferenceTsMs).toISOString() : null,
    raw: market,
  };
};
const extractBook = (raw) => {
  const book = pick(raw?.orderbook, raw?.book, raw?.data, raw?.result, raw);
  const bids = asArray(pick(book?.bids, book?.buy, book?.buyOrders, book?.levels?.bids));
  const asks = asArray(pick(book?.asks, book?.sell, book?.sellOrders, book?.levels?.asks));
  const bestBid = toNum(pick(book?.bestBid, book?.best_bid, bids[0]?.price, bids[0]?.rate));
  const bestAsk = toNum(pick(book?.bestAsk, book?.best_ask, asks[0]?.price, asks[0]?.rate));
  return { bestBid, bestAsk, mid: bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : pick(bestBid, bestAsk) };
};
const legacyAnnualizedVolFromCandles = (rows) => {
  const closes = rows.map((r) => toNum(pick(r?.close, r?.c, r?.Close))).filter((x) => x != null && x > 0);
  if (closes.length < 10) return LEGACY_VOL_FALLBACK;
  const rets = [];
  for (let i = 1; i < closes.length; i += 1) {
    const r = Math.log(closes[i] / closes[i - 1]);
    if (Number.isFinite(r)) rets.push(r);
  }
  if (rets.length < 5) return LEGACY_VOL_FALLBACK;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const var1m = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Math.sqrt(var1m) * Math.sqrt(60 * 24 * 365);
};
const normalizeCandleSeries = (rows, lookbackMinutes) => {
  const candles = rows
    .map((row) => ({
      timestampMs: parseDateMs(pick(row?.timestamp, row?.time, row?.t, row?.openTime)),
      close: toNum(pick(row?.close, row?.c, row?.Close)),
    }))
    .filter((row) => row.timestampMs != null && row.close != null && row.close > 0)
    .sort((left, right) => left.timestampMs - right.timestampMs);
  if (candles.length === 0) return [];
  const lookbackMs = Math.max(15, Math.trunc(toNum(lookbackMinutes) ?? 120)) * 60_000;
  const latestTimestampMs = candles[candles.length - 1].timestampMs;
  return candles.filter((row) => latestTimestampMs - row.timestampMs <= lookbackMs);
};
const annualizeWeightedVol = (returns, annualizationIntervalMs, ewmaLambda) => {
  if (!Array.isArray(returns) || returns.length < 2 || !(annualizationIntervalMs > 0)) return null;
  const weights = Array(returns.length).fill(0);
  let weight = 1;
  for (let index = returns.length - 1; index >= 0; index -= 1) {
    weights[index] = weight;
    weight *= ewmaLambda;
  }
  const totalWeight = weights.reduce((sum, current) => sum + current, 0);
  if (!(totalWeight > 0)) return null;
  const weightedMean =
    returns.reduce((sum, current, index) => sum + current * weights[index], 0) / totalWeight;
  const weightedVariance =
    returns.reduce(
      (sum, current, index) => sum + weights[index] * (current - weightedMean) ** 2,
      0,
    ) / totalWeight;
  if (!(weightedVariance >= 0)) return null;
  return clamp(
    Math.sqrt(weightedVariance) * Math.sqrt(YEAR_MS / annualizationIntervalMs),
    0.05,
    5,
  );
};
const estimateRealizedVol = (rows, options = {}) => {
  const lookbackMinutes = Math.max(15, Math.trunc(toNum(options?.lookbackMinutes) ?? 120));
  const ewmaLambda = clamp(toNum(options?.ewmaLambda) ?? 0.93, 0.5, 0.999);
  const regimeShortReturnCount = Math.max(
    4,
    Math.trunc(toNum(options?.regimeShortVolReturnCount) ?? 4),
  );
  const legacyAnnualizedVol = legacyAnnualizedVolFromCandles(rows);
  const candles = normalizeCandleSeries(rows, lookbackMinutes);
  const sampleCount = candles.length;
  if (sampleCount < 10) {
    return {
      annualizedVol: legacyAnnualizedVol,
      legacyAnnualizedVol,
      longAnnualizedVol: legacyAnnualizedVol,
      shortAnnualizedVol: legacyAnnualizedVol,
      regimeBlendWeight: 0,
      regimeSignal: "legacy_fallback",
      regimeShortReturnCount,
      estimator: "legacy_fallback",
      fallbackReason: "insufficient_candles",
      detectedCandleIntervalMs: null,
      lookbackMinutes,
      sampleCount,
      returnCount: Math.max(0, sampleCount - 1),
      irregularIntervalCount: 0,
      ewmaLambda,
      usedLegacy: true,
    };
  }

  const returns = [];
  const intervalMs = [];
  for (let index = 1; index < candles.length; index += 1) {
    const previous = candles[index - 1];
    const current = candles[index];
    const dtMs = current.timestampMs - previous.timestampMs;
    const ret = Math.log(current.close / previous.close);
    if (dtMs > 0 && Number.isFinite(ret)) {
      returns.push(ret);
      intervalMs.push(dtMs);
    }
  }

  if (returns.length < 5) {
    return {
      annualizedVol: legacyAnnualizedVol,
      legacyAnnualizedVol,
      longAnnualizedVol: legacyAnnualizedVol,
      shortAnnualizedVol: legacyAnnualizedVol,
      regimeBlendWeight: 0,
      regimeSignal: "legacy_fallback",
      regimeShortReturnCount,
      estimator: "legacy_fallback",
      fallbackReason: "insufficient_returns",
      detectedCandleIntervalMs: null,
      lookbackMinutes,
      sampleCount,
      returnCount: returns.length,
      irregularIntervalCount: 0,
      ewmaLambda,
      usedLegacy: true,
    };
  }

  const sortedIntervals = [...intervalMs].sort((left, right) => left - right);
  const detectedCandleIntervalMs = sortedIntervals[Math.floor(sortedIntervals.length / 2)] ?? null;
  const irregularIntervalCount =
    detectedCandleIntervalMs == null || detectedCandleIntervalMs <= 0
      ? intervalMs.length
      : intervalMs.filter(
          (dtMs) => Math.abs(dtMs - detectedCandleIntervalMs) / detectedCandleIntervalMs > 0.35,
        ).length;
  if (
    detectedCandleIntervalMs == null ||
    detectedCandleIntervalMs <= 0 ||
    irregularIntervalCount > Math.floor(intervalMs.length / 3)
  ) {
    return {
      annualizedVol: legacyAnnualizedVol,
      legacyAnnualizedVol,
      longAnnualizedVol: legacyAnnualizedVol,
      shortAnnualizedVol: legacyAnnualizedVol,
      regimeBlendWeight: 0,
      regimeSignal: "legacy_fallback",
      regimeShortReturnCount,
      estimator: "legacy_fallback",
      fallbackReason: detectedCandleIntervalMs == null || detectedCandleIntervalMs <= 0
        ? "interval_detection_failed"
        : "irregular_candle_spacing",
      detectedCandleIntervalMs,
      lookbackMinutes,
      sampleCount,
      returnCount: returns.length,
      irregularIntervalCount,
      ewmaLambda,
      usedLegacy: true,
    };
  }

  const longAnnualizedVol =
    annualizeWeightedVol(returns, detectedCandleIntervalMs, ewmaLambda) ?? legacyAnnualizedVol;
  const shortAnnualizedVol =
    annualizeWeightedVol(
      returns.slice(-regimeShortReturnCount),
      detectedCandleIntervalMs,
      0.75,
    ) ?? longAnnualizedVol;
  const shortVolHotter = shortAnnualizedVol > longAnnualizedVol;
  const regimeExpansion = shortVolHotter
    ? clamp(
        (shortAnnualizedVol - longAnnualizedVol) / Math.max(longAnnualizedVol, 0.05),
        0,
        1.5,
      )
    : 0;
  const regimeBlendWeight = shortVolHotter
    ? clamp(0.20 + regimeExpansion * 0.30, 0.20, 0.65)
    : 0;
  const annualizedVol = shortVolHotter
    ? clamp(
        longAnnualizedVol * (1 - regimeBlendWeight) +
          shortAnnualizedVol * regimeBlendWeight,
        0.05,
        5,
      )
    : longAnnualizedVol;
  return {
    annualizedVol,
    legacyAnnualizedVol,
    longAnnualizedVol,
    shortAnnualizedVol,
    regimeBlendWeight,
    regimeSignal: shortVolHotter ? "short_vol_hotter" : "long_vol_baseline",
    regimeShortReturnCount,
    estimator: shortVolHotter ? "dual_timeframe_regime_ewma" : "interval_aware_ewma",
    fallbackReason: null,
    detectedCandleIntervalMs,
    lookbackMinutes,
    sampleCount,
    returnCount: returns.length,
    irregularIntervalCount,
    ewmaLambda,
    usedLegacy: false,
  };
};
const resolveSideMid = (primaryMid, complementMid) => {
  if (primaryMid != null) return { value: clamp(primaryMid, 0.01, 0.99), source: "book_mid" };
  if (complementMid != null) return { value: clamp(1 - complementMid, 0.01, 0.99), source: "complement_mid" };
  return { value: 0.5, source: "default_mid" };
};
const choosePassiveBid = (fair, book, priceStep, minEdgePct, configuredEntryPrice) => {
  const bestBid = book.bestBid ?? 0.01;
  const bestAsk = book.bestAsk ?? 0.99;
  const fromFair = fair - minEdgePct;
  const improved = bestBid + priceStep;
  const cappedByAsk = bestAsk - priceStep;
  const unconstrained = roundPrice(Math.min(fromFair, cappedByAsk, Math.max(improved, 0.01)));
  return configuredEntryPrice != null ? roundPrice(Math.min(unconstrained, configuredEntryPrice)) : unconstrained;
};
const countRecentMakerRejections = (state, marketId, chosenOutcome, limit = 6) =>
  asArray(state?.executions)
    .slice(-Math.max(1, limit))
    .filter((run) => String(run?.marketId ?? "") === String(marketId ?? ""))
    .filter((run) => {
      const runOutcome = String(run?.chosenOutcome ?? "").trim();
      return !chosenOutcome || !runOutcome || runOutcome === String(chosenOutcome);
    })
    .filter((run) => String(run?.tradeResult?.status ?? "").toLowerCase() === "rejected")
    .filter((run) => (toNum(run?.tradeResult?.filledShares) ?? 0) <= 0)
    .length;
const computeMakerPriceAdjustmentTicks = (recentMakerRejections) =>
  recentMakerRejections >= 4 ? 2 : recentMakerRejections >= 2 ? 1 : 0;
const applyMakerPriceAdjustment = (entryPrice, priceStep, ticks) =>
  entryPrice == null
    ? null
    : roundPrice(Math.max(0.01, entryPrice - Math.max(0, ticks) * Math.max(priceStep, 0.001)));
const computeAdaptiveHedgeEta = (baseHedgeEta, pmDeltaUsd, timeRemainingSec) => {
  const absPmDeltaUsd = Math.abs(toNum(pmDeltaUsd) ?? 0);
  let eta = clamp(toNum(baseHedgeEta) ?? 0.35, 0.05, 1);
  if (absPmDeltaUsd > 0 && absPmDeltaUsd < 25) {
    eta *= 0.70;
  } else if (absPmDeltaUsd < 60) {
    eta *= 0.85;
  }
  if (timeRemainingSec != null && timeRemainingSec < 60) {
    eta *= 1.20;
  } else if (timeRemainingSec != null && timeRemainingSec < 120) {
    eta *= 1.10;
  }
  return clamp(eta, 0.15, 0.85);
};
const MAX_PERSISTED_LINKAGE_IDS = 8;
const uniqueTextValues = (values) =>
  Array.from(new Set(asArray(values).map((value) => String(value ?? "").trim()).filter((value) => value.length > 0)));
const compactPmLinkage = (linkage) => {
  const raw = linkage && typeof linkage === "object" ? linkage : {};
  const orderIds = uniqueTextValues(raw?.orderIds);
  const hedgeGroupIds = uniqueTextValues(raw?.hedgeGroupIds);
  return {
    ...(typeof raw?.mode === "string" && raw.mode.trim() ? { mode: String(raw.mode) } : {}),
    ...(typeof raw?.marketId === "string" && raw.marketId.trim() ? { marketId: String(raw.marketId) } : {}),
    ...(typeof raw?.question === "string" && raw.question.trim() ? { question: String(raw.question) } : {}),
    ...(orderIds.length > 0 ? { orderIds: orderIds.slice(-MAX_PERSISTED_LINKAGE_IDS), totalOrderIds: orderIds.length } : {}),
    ...(hedgeGroupIds.length > 0 ? { hedgeGroupIds: hedgeGroupIds.slice(-MAX_PERSISTED_LINKAGE_IDS), totalHedgeGroupIds: hedgeGroupIds.length } : {}),
    ...(toNum(raw?.executionCount) != null ? { executionCount: Math.max(0, Math.trunc(toNum(raw.executionCount) ?? 0)) } : {}),
  };
};
const compactHedgeDecision = (hedgeDecision) => {
  if (!hedgeDecision || typeof hedgeDecision !== "object") return null;
  return {
    ...(typeof hedgeDecision?.decision === "string" && hedgeDecision.decision.trim()
      ? { decision: String(hedgeDecision.decision) }
      : {}),
    ...(typeof hedgeDecision?.reason === "string" && hedgeDecision.reason.trim()
      ? { reason: String(hedgeDecision.reason) }
      : {}),
    ...(toNum(hedgeDecision?.executedHedgeUsd) != null ? { executedHedgeUsd: toNum(hedgeDecision.executedHedgeUsd) } : {}),
    ...(typeof hedgeDecision?.reduceOnly === "boolean" ? { reduceOnly: hedgeDecision.reduceOnly } : {}),
    ...(toNum(hedgeDecision?.reverseEvidenceUsd) != null ? { reverseEvidenceUsd: toNum(hedgeDecision.reverseEvidenceUsd) } : {}),
    ...(typeof hedgeDecision?.reverseConfirmed === "boolean" ? { reverseConfirmed: hedgeDecision.reverseConfirmed } : {}),
    ...(toNum(hedgeDecision?.reverseConsecutiveCount) != null ? { reverseConsecutiveCount: Math.max(0, Math.trunc(toNum(hedgeDecision.reverseConsecutiveCount) ?? 0)) } : {}),
    ...(toNum(hedgeDecision?.flatToleranceUsd) != null ? { flatToleranceUsd: toNum(hedgeDecision.flatToleranceUsd) } : {}),
    ...(toNum(hedgeDecision?.effectiveHedgeEta) != null ? { effectiveHedgeEta: toNum(hedgeDecision.effectiveHedgeEta) } : {}),
    ...(hedgeDecision?.pmLinkage ? { pmLinkage: compactPmLinkage(hedgeDecision.pmLinkage) } : {}),
  };
};
const computeNearAtmSuppression = (chosenDecision, timeRemainingSec) =>
  chosenDecision != null &&
  timeRemainingSec != null &&
  timeRemainingSec < 120 &&
  Math.abs((toNum(chosenDecision?.fair) ?? 0.5) - 0.5) < 0.08;
const computeLateWindowHardBlock = (timeRemainingSec, configuredStopNewOrdersBeforeExpirySec) =>
  timeRemainingSec != null &&
  timeRemainingSec < Math.max(60, Math.trunc(toNum(configuredStopNewOrdersBeforeExpirySec) ?? 45));
const countRecentAdverseMarkouts = (state, chosenOutcome, limit = 6) =>
  asArray(state?.executions)
    .slice(-Math.max(1, limit))
    .filter((run) => (toNum(run?.tradeResult?.filledShares) ?? 0) > 0)
    .filter((run) => {
      const runOutcome = String(run?.chosenOutcome ?? "").trim();
      return !chosenOutcome || !runOutcome || runOutcome === String(chosenOutcome);
    })
    .filter((run) => (toNum(run?.tradeResult?.markoutMidDeltaBps) ?? 0) <= -35)
    .length;
const buildHedgeGroupId = (marketId, tsMs) =>
  "pmhl_" +
  Math.max(0, Math.trunc(toNum(tsMs) ?? Date.now())).toString(36) +
  "_" +
  String(marketId ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 12);
const computeAdaptiveThreshold = (fair, entryPrice, timeRemainingSec, volAnnual) => {
  const timeFraction = timeRemainingSec == null ? 0.5 : clamp(timeRemainingSec / WINDOW_SECONDS, 0, 1);
  const signalStrength = clamp(Math.abs(fair - 0.5) * 2, 0, 1);
  const probabilitySkew = clamp(Math.abs(fair - 0.5), 0, 0.49);
  const probabilityBaseMinEdgePct = clamp(
    cfg.minEdgePct + probabilitySkew * cfg.probabilityAdaptiveEdgeSlopePct,
    cfg.adaptiveEdgeFloorPct,
    cfg.adaptiveEdgeCeilingPct,
  );
  const timePressure = 1 + cfg.adaptiveTimePressureWeight * (1 - timeFraction);
  const volPressure = 1 + cfg.adaptiveVolPressureWeight * clamp((volAnnual - 0.55) / 0.7, 0, 1.5);
  const signalPressure = 1 + cfg.adaptiveSignalPressureWeight * (1 - signalStrength);
  const pricePressure = 1 + cfg.adaptivePricePressureWeight * clamp((entryPrice - 0.55) / 0.25, 0, 1.5);
  return {
    adaptiveMinEdgePct: clamp(
      probabilityBaseMinEdgePct * timePressure * volPressure * signalPressure * pricePressure,
      cfg.adaptiveEdgeFloorPct,
      cfg.adaptiveEdgeCeilingPct,
    ),
    components: {
      timePressure,
      volPressure,
      signalPressure,
      pricePressure,
      signalStrength,
      probabilitySkew,
      probabilityBaseMinEdgePct,
    },
  };
};
const computeKellyScore = (edge, mid) => edge / Math.max(1 - mid, 0.05);
const buildSideDecision = ({ side, outcome, fair, entryPrice, edge, mid, adaptiveAudit }) => ({
  side,
  outcome,
  fair,
  entryPrice,
  edge,
  mid,
  adaptiveMinEdgePct: adaptiveAudit.adaptiveMinEdgePct,
  adaptivePasses: edge >= adaptiveAudit.adaptiveMinEdgePct,
  components: adaptiveAudit.components,
  kellyScore: computeKellyScore(edge, mid),
});
const selectLiveSide = (upDecision, downDecision) => {
  const qualified = [upDecision, downDecision].filter((decision) => decision.adaptivePasses);
  if (qualified.length === 0) {
    return {
      chosen: null,
      selectionMode: "no_adaptive_qualifiers",
      qualifiedSides: [],
      kellyTiebreak: null,
    };
  }
  if (qualified.length === 1) {
    return {
      chosen: qualified[0],
      selectionMode: "single_adaptive_qualified",
      qualifiedSides: qualified.map((decision) => decision.side),
      kellyTiebreak: null,
    };
  }
  const chosen = upDecision.kellyScore >= downDecision.kellyScore ? upDecision : downDecision;
  return {
    chosen,
    selectionMode: "kelly_tiebreak",
    qualifiedSides: ["up", "down"],
    kellyTiebreak: {
      reason: "both_sides_adaptive_qualified",
      upScore: upDecision.kellyScore,
      downScore: downDecision.kellyScore,
      preferredSide: chosen.side,
      preferredOutcome: chosen.outcome,
    },
  };
};
const DOWN_ADMISSION_POLICY = {
  policyName: "down_035_045_admission_hardening",
  mode: "quarantine",
  targetSide: "down",
  policyBandMin: 0.35,
  policyBandMax: 0.45,
  policyReason: "down_035_045_quarantine",
};
const evaluateAdmissionPolicy = (candidate) => {
  const policyMatches =
    candidate != null &&
    candidate.side === DOWN_ADMISSION_POLICY.targetSide &&
    candidate.entryPrice >= DOWN_ADMISSION_POLICY.policyBandMin &&
    candidate.entryPrice <= DOWN_ADMISSION_POLICY.policyBandMax;
  return {
    policyName: DOWN_ADMISSION_POLICY.policyName,
    mode: DOWN_ADMISSION_POLICY.mode,
    targetSide: DOWN_ADMISSION_POLICY.targetSide,
    policyBandMin: DOWN_ADMISSION_POLICY.policyBandMin,
    policyBandMax: DOWN_ADMISSION_POLICY.policyBandMax,
    policyDecision: candidate == null ? "not_applicable" : policyMatches ? "blocked" : "pass",
    policyReason: policyMatches ? DOWN_ADMISSION_POLICY.policyReason : null,
    prePolicyChosenSide: candidate?.side ?? null,
    prePolicyChosenOutcome: candidate?.outcome ?? null,
    prePolicyEntryPrice: candidate?.entryPrice ?? null,
    prePolicyChosenEdge: candidate?.edge ?? null,
    prePolicyAdaptiveMinEdgePct: candidate?.adaptiveMinEdgePct ?? null,
  };
};
const extractPmOrders = (raw) => {
  const rows = asArray(pick(raw?.orders, raw?.openOrders, raw?.data?.orders, raw?.result?.orders, raw));
  return rows.map((o) => ({
    id: String(pick(o?.id, o?.orderId, o?.order_id, o?.oid, "")),
    marketId: String(pick(o?.marketId, o?.market_id, o?.market, "")),
    createdMs: parseDateMs(pick(o?.createdAt, o?.created_at, o?.timestamp)),
    raw: o,
  })).filter((o) => o.id);
};
const extractPmPositions = (raw, currentSeries) => {
  const rows = asArray(pick(raw?.positions, raw?.holdings, raw?.data?.positions, raw?.result?.positions, raw));
  return rows.map((p) => ({
    marketId: String(pick(p?.marketId, p?.market_id, p?.market?.id, "")),
    question: String(pick(p?.question, p?.marketQuestion, p?.market_title, p?.title, "")),
    shares: Math.abs(toNum(pick(p?.shares, p?.total_shares, p?.quantity, p?.size)) ?? 0),
    isResolved: Boolean(pick(p?.isResolved, p?.is_resolved, p?.resolved, false)),
    raw: p,
  })).filter((p) => {
    if (p.isResolved || p.shares <= 0) return false;
    if (currentSeries.marketId && p.marketId === currentSeries.marketId) return true;
    if (currentSeries.question && p.question && p.question === currentSeries.question) return true;
    return false;
  });
};
const signedHlSize = (pos) => {
  const sizeCandidates = [pos?.szi, pos?.size, pos?.position, pos?.qty]
    .map((value) => toNum(value))
    .filter((value) => value != null);
  const explicitSignedSize = sizeCandidates.find((value) => value < 0);
  const baseSize = explicitSignedSize ?? sizeCandidates.find((value) => value !== 0) ?? 0;
  if (baseSize < 0) return baseSize;
  const side = String(pick(pos?.side, pos?.positionSide, pos?.direction, "") ?? "").trim().toLowerCase();
  return /^(short|sell)$/.test(side) ? -baseSize : baseSize;
};
const extractHlPosition = (raw, coin) => {
  const rows = asArray(pick(raw?.positions, raw?.data?.positions, raw?.result?.positions, raw));
  const pos = rows.find((p) => String(pick(p?.coin, p?.symbol, p?.asset, "")).toUpperCase() === String(coin).toUpperCase());
  if (!pos) return { size: 0, entryPx: 0, raw: null };
  const size = signedHlSize(pos);
  const entryPx = toNum(pick(pos?.entryPrice, pos?.entryPx, pos?.markPrice, pos?.mark_px)) ?? 0;
  return { size, entryPx, raw: pos };
};
const hasSeriesExecutionEvidence = (state, marketId) => {
  const liveStatuses = new Set([
    "matched",
    "filled",
    "executed",
    "complete",
    "completed",
    "partial",
    "partially_matched",
    "partially-matched",
    "open",
    "active",
    "live",
    "pending",
    "pending_active",
    "pending-active",
    "accepted",
    "placed",
    "submitted",
  ]);
  const executions = asArray(state?.executions);
  return executions.some((run) => {
    if (String(run?.marketId ?? "") !== String(marketId ?? "")) return false;
    const trade = run?.tradeResult;
    if (!trade || typeof trade !== "object") return false;
    const status = String(trade?.status ?? "").toLowerCase();
    const hasStatusEvidence = status && liveStatuses.has(status);
    const hasFillEvidence = (toNum(trade?.filledShares) ?? 0) > 0;
    const hasOrderEvidence = String(trade?.orderId ?? "").trim().length > 0;
    return hasStatusEvidence || hasFillEvidence || hasOrderEvidence;
  });
};
const extractTradeResult = (raw) => {
  const direct = raw && typeof raw === "object" ? raw : {};
  const dataLayer = direct?.data && typeof direct.data === "object" ? direct.data : null;
  const resultLayer = direct?.result && typeof direct.result === "object" ? direct.result : null;
  const responseLayer = direct?.response && typeof direct.response === "object" ? direct.response : null;
  const rawLayer = pick(direct?.raw, dataLayer?.raw, resultLayer?.raw, responseLayer?.raw);
  const orderLayer = pick(
    rawLayer?.order,
    dataLayer?.order,
    resultLayer?.order,
    responseLayer?.order,
    direct?.order,
    dataLayer?.rawOrder,
    resultLayer?.rawOrder,
    direct?.rawOrder
  );

  const statusRaw = pick(
    direct?.status,
    direct?.executionStatus,
    direct?.orderStatus,
    direct?.type,
    dataLayer?.status,
    dataLayer?.executionStatus,
    dataLayer?.orderStatus,
    dataLayer?.type,
    resultLayer?.status,
    resultLayer?.executionStatus,
    resultLayer?.orderStatus,
    resultLayer?.type,
    responseLayer?.status,
    responseLayer?.executionStatus,
    responseLayer?.orderStatus,
    responseLayer?.type,
    rawLayer?.status,
    rawLayer?.executionStatus,
    rawLayer?.orderStatus,
    rawLayer?.type,
    orderLayer?.status,
    orderLayer?.executionStatus,
    orderLayer?.orderStatus,
    orderLayer?.type
  );
  const status = String(statusRaw ?? "unknown").toLowerCase();
  const classificationRaw = pick(
    direct?.classification,
    dataLayer?.classification,
    resultLayer?.classification,
    responseLayer?.classification,
    rawLayer?.classification,
    orderLayer?.classification
  );
  const classification =
    typeof classificationRaw === "string" && classificationRaw.trim()
      ? String(classificationRaw).toLowerCase()
      : null;

  const filledSharesRaw = pick(
    direct?.filledShares,
    direct?.filled_shares,
    direct?.sharesFilled,
    direct?.filledSize,
    direct?.filled,
    direct?.matchedAmount,
    dataLayer?.filledShares,
    dataLayer?.filled_shares,
    dataLayer?.sharesFilled,
    dataLayer?.filledSize,
    dataLayer?.filled,
    dataLayer?.matchedAmount,
    resultLayer?.filledShares,
    resultLayer?.filled_shares,
    resultLayer?.sharesFilled,
    resultLayer?.filledSize,
    resultLayer?.filled,
    resultLayer?.matchedAmount,
    responseLayer?.filledShares,
    responseLayer?.filled_shares,
    responseLayer?.sharesFilled,
    responseLayer?.filledSize,
    responseLayer?.filled,
    responseLayer?.matchedAmount,
    rawLayer?.filledShares,
    rawLayer?.filled_shares,
    rawLayer?.sharesFilled,
    rawLayer?.filledSize,
    rawLayer?.filled,
    rawLayer?.matchedAmount,
    rawLayer?.matched_size,
    rawLayer?.sizeMatched,
    orderLayer?.filledShares,
    orderLayer?.filled_shares,
    orderLayer?.sharesFilled,
    orderLayer?.filledSize,
    orderLayer?.filled,
    orderLayer?.matchedAmount,
    orderLayer?.matched_size,
    orderLayer?.sizeMatched
  );
  const fallbackFilledFromStatus = ["matched", "filled", "executed", "complete", "completed"].includes(status)
    ? toNum(pick(
      orderLayer?.filledShares,
      orderLayer?.matchedAmount,
      orderLayer?.size,
      orderLayer?.quantity,
      orderLayer?.amount,
      orderLayer?.shares,
      rawLayer?.filledShares,
      rawLayer?.matchedAmount,
      rawLayer?.size,
      rawLayer?.quantity,
      rawLayer?.amount,
      dataLayer?.matchedAmount,
      resultLayer?.matchedAmount,
      responseLayer?.matchedAmount,
      direct?.size,
      direct?.quantity,
      direct?.amount
    ))
    : null;
  const filledShares = toNum(filledSharesRaw) ?? fallbackFilledFromStatus;
  const requestedSharesRaw = pick(
    direct?.requestedShares,
    direct?.requested_shares,
    direct?.originalSize,
    direct?.original_size,
    direct?.shares,
    direct?.quantity,
    direct?.size,
    dataLayer?.requestedShares,
    dataLayer?.requested_shares,
    dataLayer?.originalSize,
    dataLayer?.original_size,
    dataLayer?.shares,
    dataLayer?.quantity,
    dataLayer?.size,
    resultLayer?.requestedShares,
    resultLayer?.requested_shares,
    resultLayer?.originalSize,
    resultLayer?.original_size,
    resultLayer?.shares,
    resultLayer?.quantity,
    resultLayer?.size,
    responseLayer?.requestedShares,
    responseLayer?.requested_shares,
    responseLayer?.originalSize,
    responseLayer?.original_size,
    responseLayer?.shares,
    responseLayer?.quantity,
    responseLayer?.size,
    rawLayer?.requestedShares,
    rawLayer?.requested_shares,
    rawLayer?.originalSize,
    rawLayer?.original_size,
    rawLayer?.shares,
    rawLayer?.quantity,
    rawLayer?.size,
    orderLayer?.requestedShares,
    orderLayer?.requested_shares,
    orderLayer?.originalSize,
    orderLayer?.original_size,
    orderLayer?.shares,
    orderLayer?.quantity,
    orderLayer?.size
  );
  const remainingSharesRaw = pick(
    direct?.remainingShares,
    direct?.remaining_shares,
    direct?.sharesRemaining,
    direct?.remainingSize,
    direct?.remaining_size,
    direct?.remaining,
    dataLayer?.remainingShares,
    dataLayer?.remaining_shares,
    dataLayer?.sharesRemaining,
    dataLayer?.remainingSize,
    dataLayer?.remaining_size,
    dataLayer?.remaining,
    resultLayer?.remainingShares,
    resultLayer?.remaining_shares,
    resultLayer?.sharesRemaining,
    resultLayer?.remainingSize,
    resultLayer?.remaining_size,
    resultLayer?.remaining,
    responseLayer?.remainingShares,
    responseLayer?.remaining_shares,
    responseLayer?.sharesRemaining,
    responseLayer?.remainingSize,
    responseLayer?.remaining_size,
    responseLayer?.remaining,
    rawLayer?.remainingShares,
    rawLayer?.remaining_shares,
    rawLayer?.sharesRemaining,
    rawLayer?.remainingSize,
    rawLayer?.remaining_size,
    rawLayer?.remaining,
    orderLayer?.remainingShares,
    orderLayer?.remaining_shares,
    orderLayer?.sharesRemaining,
    orderLayer?.remainingSize,
    orderLayer?.remaining_size,
    orderLayer?.remaining
  );
  const requestedSharesParsed = toNum(requestedSharesRaw);
  const remainingSharesParsed = toNum(remainingSharesRaw);
  const requestedShares =
    requestedSharesParsed ??
    (remainingSharesParsed != null && filledShares != null ? remainingSharesParsed + filledShares : null);
  const remainingShares =
    remainingSharesParsed ??
    (requestedShares != null && filledShares != null
      ? Math.max(requestedShares - filledShares, 0)
      : null);
  const fillState =
    (filledShares ?? 0) > 0
      ? (remainingShares != null && remainingShares > 1e-9 ? "partial_fill" : "filled")
      : (
          classification === "resting" ||
          ["created_open", "open", "active", "live", "pending", "accepted", "placed", "submitted"].includes(status)
        )
        ? "open_unfilled"
        : ["blocked_by_conflict", "rejected", "canceled", "cancelled", "expired"].includes(status)
          ? "no_fill"
          : "unknown_unfilled";

  const avgPrice = toNum(pick(
    direct?.averagePrice,
    direct?.avgPrice,
    direct?.price,
    direct?.filledPrice,
    dataLayer?.averagePrice,
    dataLayer?.avgPrice,
    dataLayer?.price,
    dataLayer?.filledPrice,
    resultLayer?.averagePrice,
    resultLayer?.avgPrice,
    resultLayer?.price,
    resultLayer?.filledPrice,
    responseLayer?.averagePrice,
    responseLayer?.avgPrice,
    responseLayer?.price,
    responseLayer?.filledPrice,
    rawLayer?.averagePrice,
    rawLayer?.avgPrice,
    rawLayer?.price,
    rawLayer?.filledPrice,
    orderLayer?.averagePrice,
    orderLayer?.avgPrice,
    orderLayer?.price,
    orderLayer?.filledPrice,
    orderLayer?.limitPrice
  ));
  const orderId = String(pick(
    direct?.orderId,
    direct?.id,
    direct?.order_id,
    dataLayer?.orderId,
    dataLayer?.id,
    dataLayer?.order_id,
    resultLayer?.orderId,
    resultLayer?.id,
    resultLayer?.order_id,
    responseLayer?.orderId,
    responseLayer?.id,
    responseLayer?.order_id,
    rawLayer?.orderId,
    rawLayer?.id,
    rawLayer?.order_id,
    orderLayer?.orderId,
    orderLayer?.id,
    orderLayer?.order_id,
    ""
  ) || "");
  return {
    status,
    filledShares: filledShares ?? 0,
    ...(requestedShares != null ? { requestedShares } : {}),
    ...(remainingShares != null ? { remainingShares } : {}),
    avgPrice,
    ...(classification ? { classification } : {}),
    fillState,
    orderId,
    raw: pick(rawLayer, responseLayer, resultLayer, dataLayer, direct),
  };
};
const compactTradeResult = (trade) => {
  if (!trade || typeof trade !== "object") return null;
  const status = String(trade?.status ?? "unknown").toLowerCase();
  const filledShares = toNum(trade?.filledShares) ?? 0;
  const requestedShares = toNum(trade?.requestedShares);
  const remainingShares = toNum(trade?.remainingShares);
  const avgPrice = toNum(trade?.avgPrice);
  const postFillMid = toNum(trade?.postFillMid);
  const markoutMidDelta = toNum(trade?.markoutMidDelta);
  const markoutMidDeltaBps = toNum(trade?.markoutMidDeltaBps);
  const classification =
    typeof trade?.classification === "string" && trade.classification.trim()
      ? String(trade.classification).toLowerCase()
      : null;
  const fillState =
    typeof trade?.fillState === "string" && trade.fillState.trim()
      ? String(trade.fillState).toLowerCase()
      : null;
  const orderId = String(trade?.orderId ?? "").trim();
  return {
    status,
    filledShares,
    ...(requestedShares != null ? { requestedShares } : {}),
    ...(remainingShares != null ? { remainingShares } : {}),
    ...(avgPrice != null ? { avgPrice } : {}),
    ...(postFillMid != null ? { postFillMid } : {}),
    ...(markoutMidDelta != null ? { markoutMidDelta } : {}),
    ...(markoutMidDeltaBps != null ? { markoutMidDeltaBps } : {}),
    ...(classification ? { classification } : {}),
    ...(fillState ? { fillState } : {}),
    ...(orderId ? { orderId } : {}),
  };
};
const compactPolicyAudit = (policyAudit) => {
  if (!policyAudit || typeof policyAudit !== "object") return null;
  return {
    ...(typeof policyAudit?.policyName === "string" && policyAudit.policyName.trim()
      ? { policyName: String(policyAudit.policyName) }
      : {}),
    ...(typeof policyAudit?.mode === "string" && policyAudit.mode.trim()
      ? { mode: String(policyAudit.mode) }
      : {}),
    ...(typeof policyAudit?.targetSide === "string" && policyAudit.targetSide.trim()
      ? { targetSide: String(policyAudit.targetSide) }
      : {}),
    ...(toNum(policyAudit?.policyBandMin) != null
      ? { policyBandMin: toNum(policyAudit.policyBandMin) }
      : {}),
    ...(toNum(policyAudit?.policyBandMax) != null
      ? { policyBandMax: toNum(policyAudit.policyBandMax) }
      : {}),
    ...(typeof policyAudit?.policyDecision === "string" && policyAudit.policyDecision.trim()
      ? { policyDecision: String(policyAudit.policyDecision) }
      : {}),
    ...(typeof policyAudit?.policyReason === "string" && policyAudit.policyReason.trim()
      ? { policyReason: String(policyAudit.policyReason) }
      : {}),
    ...(typeof policyAudit?.prePolicyChosenSide === "string" &&
      policyAudit.prePolicyChosenSide.trim()
      ? { prePolicyChosenSide: String(policyAudit.prePolicyChosenSide) }
      : {}),
    ...(typeof policyAudit?.prePolicyChosenOutcome === "string" &&
      policyAudit.prePolicyChosenOutcome.trim()
      ? { prePolicyChosenOutcome: String(policyAudit.prePolicyChosenOutcome) }
      : {}),
    ...(toNum(policyAudit?.prePolicyEntryPrice) != null
      ? { prePolicyEntryPrice: toNum(policyAudit.prePolicyEntryPrice) }
      : {}),
    ...(toNum(policyAudit?.prePolicyChosenEdge) != null
      ? { prePolicyChosenEdge: toNum(policyAudit.prePolicyChosenEdge) }
      : {}),
    ...(toNum(policyAudit?.prePolicyAdaptiveMinEdgePct) != null
      ? { prePolicyAdaptiveMinEdgePct: toNum(policyAudit.prePolicyAdaptiveMinEdgePct) }
      : {}),
  };
};
const compactPlaceRun = (run) => {
  if (!run || typeof run !== "object") return null;
  const policyAudit = compactPolicyAudit(run?.policyAudit);
  return {
    ts: typeof run?.ts === "string" ? run.ts : new Date().toISOString(),
    marketId: String(run?.marketId ?? ""),
    ...(typeof run?.hedgeGroupId === "string" && run.hedgeGroupId.trim()
      ? { hedgeGroupId: String(run.hedgeGroupId) }
      : {}),
    ...(typeof run?.question === "string" && run.question.trim()
      ? { question: String(run.question) }
      : {}),
    ...(typeof run?.chosenOutcome === "string" && run.chosenOutcome.trim()
      ? { chosenOutcome: String(run.chosenOutcome) }
      : {}),
    ...(toNum(run?.chosenEdge) != null ? { chosenEdge: toNum(run?.chosenEdge) } : {}),
    ...(toNum(run?.adaptiveMinEdgePct) != null
      ? { adaptiveMinEdgePct: toNum(run?.adaptiveMinEdgePct) }
      : {}),
    ...(typeof run?.selectionMode === "string" && run.selectionMode.trim()
      ? { selectionMode: String(run.selectionMode) }
      : {}),
    ...(toNum(run?.entryPrice) != null ? { entryPrice: toNum(run?.entryPrice) } : {}),
    ...(toNum(run?.entryMaxPrice) != null ? { entryMaxPrice: toNum(run?.entryMaxPrice) } : {}),
    ...(typeof run?.entryBlockReason === "string" && run.entryBlockReason.trim()
      ? { entryBlockReason: String(run.entryBlockReason) }
      : {}),
    ...(toNum(run?.detectedCandleIntervalMs) != null
      ? { detectedCandleIntervalMs: toNum(run?.detectedCandleIntervalMs) }
      : {}),
    ...(Array.isArray(run?.reasons) && run.reasons.length > 0
      ? { reasons: run.reasons.map((reason) => String(reason)) }
      : {}),
    ...(policyAudit ? { policyAudit } : {}),
    ...(run?.tradeResult ? { tradeResult: compactTradeResult(run.tradeResult) } : {}),
    ...(run?.immediateHedgeDecision && typeof run.immediateHedgeDecision === "object"
      ? { immediateHedgeDecision: compactHedgeDecision(run.immediateHedgeDecision) }
      : {}),
  };
};
const compactSyncRun = (run) => {
  if (!run || typeof run !== "object") return null;
  return {
    ts: typeof run?.ts === "string" ? run.ts : new Date().toISOString(),
    marketId: String(run?.marketId ?? ""),
    ...(toNum(run?.targetHlUsd) != null ? { targetHlUsd: toNum(run?.targetHlUsd) } : {}),
    ...(toNum(run?.currentHlUsd) != null ? { currentHlUsd: toNum(run?.currentHlUsd) } : {}),
    ...(toNum(run?.driftUsd) != null ? { driftUsd: toNum(run?.driftUsd) } : {}),
    ...(run?.hedgeDecision && typeof run.hedgeDecision === "object"
      ? { hedgeDecision: compactHedgeDecision(run.hedgeDecision) }
      : {}),
  };
};
const serializeState = (state) => ({
  executions: asArray(state?.executions)
    .map((run) => compactPlaceRun(run))
    .filter((run) => run != null)
    .slice(-EXECUTION_HISTORY_LIMIT),
  hedges: asArray(state?.hedges)
    .map((run) => compactSyncRun(run))
    .filter((run) => run != null)
    .slice(-HEDGE_HISTORY_LIMIT),
  seriesStateByMarket: compactSeriesRuntimeStateMap(state),
  currentSeriesId: state?.currentSeriesId == null ? null : String(state.currentSeriesId),
  anchorPrice: toNum(state?.anchorPrice),
  anchorSource: typeof state?.anchorSource === "string" ? state.anchorSource : null,
  openingReferenceMode:
    typeof state?.openingReferenceMode === "string" ? state.openingReferenceMode : null,
  openingReferenceTs:
    typeof state?.openingReferenceTs === "string" ? state.openingReferenceTs : null,
  stateRevision: Math.max(0, Math.trunc(toNum(state?.stateRevision) ?? 0)),
  cooldownUntilMs: Math.max(0, Math.trunc(toNum(state?.cooldownUntilMs) ?? 0)),
  pendingReverseHedge: normalizePendingReverseHedge(state?.pendingReverseHedge),
});
const loadState = async () => {
  try {
    const text = await fs.promises.readFile(STATE_PATH, "utf8");
    const loaded = JSON.parse(text);
    const legacyCurrentSeriesId =
      typeof loaded?.currentSeriesId === "string" && loaded.currentSeriesId.trim()
        ? loaded.currentSeriesId
        : null;
    const seriesStateByMarket = normalizeSeriesRuntimeStateMap(loaded?.seriesStateByMarket);
    if (legacyCurrentSeriesId && !seriesStateByMarket[legacyCurrentSeriesId]) {
      seriesStateByMarket[legacyCurrentSeriesId] = normalizeSeriesRuntimeState(
        {
          marketId: legacyCurrentSeriesId,
          anchorPrice: loaded?.anchorPrice,
          anchorSource: loaded?.anchorSource,
          openingReferenceMode: loaded?.openingReferenceMode,
          openingReferenceTs: loaded?.openingReferenceTs,
          cooldownUntilMs: loaded?.cooldownUntilMs,
          pendingReverseHedge: loaded?.pendingReverseHedge,
        },
        legacyCurrentSeriesId,
      );
    }
    const state = {
      executions: [],
      hedges: [],
      seriesStateByMarket: {},
      currentSeriesId: null,
      anchorPrice: null,
      anchorSource: null,
      openingReferenceMode: null,
      openingReferenceTs: null,
      stateRevision: 0,
      cooldownUntilMs: 0,
      pendingReverseHedge: emptyPendingReverseHedge(),
      ...loaded,
      seriesStateByMarket,
      pendingReverseHedge: normalizePendingReverseHedge(loaded?.pendingReverseHedge),
    };
    applySeriesRuntimeProjection(
      state,
      legacyCurrentSeriesId ?? Object.keys(seriesStateByMarket)[0] ?? null,
    );
    return state;
  } catch {
    return {
      executions: [],
      hedges: [],
      seriesStateByMarket: {},
      currentSeriesId: null,
      anchorPrice: null,
      anchorSource: null,
      openingReferenceMode: null,
      openingReferenceTs: null,
      stateRevision: 0,
      cooldownUntilMs: 0,
      pendingReverseHedge: emptyPendingReverseHedge(),
    };
  }
};
const ensureDir = async (path) => {
  if (fs?.promises?.mkdir) {
    await fs.promises.mkdir(path, { recursive: true });
    return;
  }
  await exec("mkdir -p " + JSON.stringify(path));
};
const acquireStateWriteLock = async () => {
  if (typeof fs?.promises?.mkdir === "function") {
    try {
      await fs.promises.mkdir(STATE_LOCK_PATH);
      return;
    } catch (error) {
      if (error && typeof error === "object" && error.code === "EEXIST") {
        throw new Error("state_lock_busy");
      }
      throw error;
    }
  }
  await exec("mkdir " + JSON.stringify(STATE_LOCK_PATH));
};
const releaseStateWriteLock = async () => {
  if (typeof fs?.promises?.rm === "function") {
    await fs.promises.rm(STATE_LOCK_PATH, { recursive: true, force: true });
    return;
  }
  if (typeof fs?.promises?.rmdir === "function") {
    try {
      await fs.promises.rmdir(STATE_LOCK_PATH, { recursive: true });
      return;
    } catch {}
  }
  await exec("rm -rf " + JSON.stringify(STATE_LOCK_PATH));
};
const readPersistedStateRevision = async () => {
  try {
    const existing = JSON.parse(await fs.promises.readFile(STATE_PATH, "utf8"));
    return Math.max(0, Math.trunc(toNum(existing?.stateRevision) ?? 0));
  } catch {
    return 0;
  }
};
const saveState = async (state) => {
  await ensureDir(dirname(STATE_PATH));
  await acquireStateWriteLock();
  try {
    const expectedRevision = Math.max(0, Math.trunc(toNum(state?.stateRevision) ?? 0));
    const currentRevision = await readPersistedStateRevision();
    if (currentRevision !== expectedRevision) {
      throw new Error("state_revision_conflict");
    }
    state.stateRevision = currentRevision + 1;
    await fs.promises.writeFile(STATE_PATH, JSON.stringify(serializeState(state)), "utf8");
  } finally {
    await releaseStateWriteLock();
  }
};
const extractManagedPmOrderIds = (state) =>
  new Set(
    asArray(state?.executions)
      .map((run) => String(run?.tradeResult?.orderId ?? ""))
      .filter((orderId) => orderId)
  );

const nowMs = Date.now();
const state = await loadState();
const seriesRaw = await callTool("getSeriesMarket", { asset: cfg.asset, timeframe: cfg.timeframe, selection: cfg.selection });
const series = extractSeries(seriesRaw);
if (!series.marketId) {
  return { ok: false, action: "no_trade", reason: "series_resolution_failed", seriesRaw };
}

const hlPriceRaw = await callTool("getHyperliquidPrice", { coin: cfg.asset });
const hlMid = toNum(pick(hlPriceRaw?.midPrice, hlPriceRaw?.mid, hlPriceRaw?.price, hlPriceRaw?.data?.mid, hlPriceRaw?.result?.mid));
if (hlMid == null || hlMid <= 0) {
  return { ok: false, action: "no_trade", reason: "hl_mid_missing", series };
}

let seriesRuntimeState = getSeriesRuntimeState(state, series.marketId);
const anchorReset = seriesRuntimeState.anchorPrice == null;
if (anchorReset) {
  seriesRuntimeState.anchorPrice = series.parsedStrike ?? hlMid;
  seriesRuntimeState.anchorSource = series.parsedStrike ? "parsed_market_text" : "first_seen_hl_mid";
  seriesRuntimeState.openingReferenceMode = series.openingReferenceMode;
  seriesRuntimeState.openingReferenceTs = series.openingReferenceTs;
  seriesRuntimeState.cooldownUntilMs = 0;
  seriesRuntimeState.pendingReverseHedge = emptyPendingReverseHedge();
} else if (series.parsedStrike != null && seriesRuntimeState.openingReferenceMode === "hl_proxy") {
  seriesRuntimeState.anchorPrice = series.parsedStrike;
  seriesRuntimeState.anchorSource = "parsed_market_text";
  seriesRuntimeState.openingReferenceMode = series.openingReferenceMode;
  seriesRuntimeState.openingReferenceTs = series.openingReferenceTs;
}
touchSeriesRuntimeState(seriesRuntimeState, nowMs);
seriesRuntimeState = applySeriesRuntimeProjection(state, series.marketId);
const anchorPrice = seriesRuntimeState.anchorPrice ?? series.parsedStrike ?? hlMid;
const anchorSource = seriesRuntimeState.anchorSource ?? (series.parsedStrike ? "parsed_market_text" : "hl_mid_proxy");
const openingReferenceMode = seriesRuntimeState.openingReferenceMode ?? series.openingReferenceMode ?? "hl_proxy";
const openingReferenceTs = seriesRuntimeState.openingReferenceTs ?? series.openingReferenceTs ?? null;

const candleLimit = Math.max(20, Math.round(cfg.realizedVolLookbackMinutes));
const candlesRaw = await callTool("fetchHyperliquidCandles", { coin: cfg.asset, interval: "1m", limit: candleLimit });
const candleRows = await getTableRows(
  candlesRaw,
  "SELECT timestamp, close FROM __TABLE__ ORDER BY timestamp ASC LIMIT " + candleLimit,
);
const volAudit = estimateRealizedVol(candleRows, {
  lookbackMinutes: cfg.realizedVolLookbackMinutes,
  ewmaLambda: cfg.realizedVolEwmaLambda,
  regimeShortVolReturnCount: cfg.regimeShortVolReturnCount,
});
const volAnnual = volAudit.annualizedVol;
const hlBookRaw = await callTool("fetchHyperliquidOrderBook", { coin: cfg.asset, depth: 5 });
const hlBookRows = await getTableRows(hlBookRaw, "SELECT side, price, level FROM __TABLE__ WHERE level <= 1 ORDER BY side ASC, level ASC");
const hlBid = toNum((hlBookRows.find((r) => String(r?.side ?? "").toLowerCase() === "bid") ?? {}).price);
const hlAsk = toNum((hlBookRows.find((r) => String(r?.side ?? "").toLowerCase() === "ask") ?? {}).price);
const hlSpreadBps = hlBid && hlAsk ? ((hlAsk - hlBid) / ((hlAsk + hlBid) / 2)) * 10000 : null;

const pmOpenRaw = await callTool("managePredictionOrders", { action: "list" });
const pmOpenOrders = extractPmOrders(pmOpenRaw);
const managedPmOrderIds = extractManagedPmOrderIds(state);
const staleOrderIds = pmOpenOrders
  .filter((o) => managedPmOrderIds.has(o.id))
  .filter((o) => (o.marketId && o.marketId !== series.marketId) || (o.createdMs && (nowMs - o.createdMs) / 1000 > cfg.maxPmOrderAgeSec))
  .map((o) => o.id)
  .filter((v, i, arr) => arr.indexOf(v) === i);
const pmPositionsRaw = await callTool("getPolymarketPositions", { limit: 100, includeAllPages: true });
const pmPositionsOnSeries = extractPmPositions(pmPositionsRaw, series);
const hasSeriesExposure = pmPositionsOnSeries.length > 0;
const hasPriorSeriesExecution = hasSeriesExecutionEvidence(state, series.marketId);

if (cfg.liveExecution && staleOrderIds.length > 0) {
  await callTool("managePredictionOrders", { action: "cancel", orderIds: staleOrderIds });
}

const upBookRaw = series.upTokenId ? await callTool("getPredictionOrderbook", { tokenId: series.upTokenId }) : null;
const downBookRaw = series.downTokenId ? await callTool("getPredictionOrderbook", { tokenId: series.downTokenId }) : null;
const upBook = extractBook(upBookRaw);
const downBook = extractBook(downBookRaw);
const upMidAudit = resolveSideMid(upBook.mid, downBook.mid);
const downMidAudit = resolveSideMid(downBook.mid, upBook.mid);
const upMid = upMidAudit.value;
const downMid = downMidAudit.value;

const timeRemainingSec = series.endMs ? Math.max(0, Math.round((series.endMs - nowMs) / 1000)) : null;
const ageSec = timeRemainingSec != null ? Math.max(0, WINDOW_SECONDS - timeRemainingSec) : null;
const tauYears = Math.max((timeRemainingSec ?? 120) / 31_536_000, 1 / 31_536_000);
const sigmaRootTau = Math.max(volAnnual * Math.sqrt(tauYears), 1e-6);
const d1 = Math.log(hlMid / anchorPrice) / sigmaRootTau;
const fairUp = clamp(normCdf(d1) + 0.0025, 0.02, 0.98);
const fairDown = 1 - fairUp;
const perShareDeltaUsd = clamp(stdPdf(d1) / sigmaRootTau, 0, cfg.maxGrossBtcDeltaUsd);

const upEntryPrice = choosePassiveBid(fairUp, upBook, cfg.priceStep, cfg.minEdgePct, cfg.entryPrice);
const downEntryPrice = choosePassiveBid(fairDown, downBook, cfg.priceStep, cfg.minEdgePct, cfg.entryPrice);
const upEdge = fairUp - upEntryPrice;
const downEdge = fairDown - downEntryPrice;
const upAdaptiveAudit = computeAdaptiveThreshold(fairUp, upEntryPrice, timeRemainingSec, volAnnual);
const downAdaptiveAudit = computeAdaptiveThreshold(fairDown, downEntryPrice, timeRemainingSec, volAnnual);
const upDecision = buildSideDecision({
  side: "up",
  outcome: series.upOutcome,
  fair: fairUp,
  entryPrice: upEntryPrice,
  edge: upEdge,
  mid: upMid,
  adaptiveAudit: upAdaptiveAudit,
});
const downDecision = buildSideDecision({
  side: "down",
  outcome: series.downOutcome,
  fair: fairDown,
  entryPrice: downEntryPrice,
  edge: downEdge,
  mid: downMid,
  adaptiveAudit: downAdaptiveAudit,
});
const liveSelection = selectLiveSide(upDecision, downDecision);
const prePolicyChosenDecision = liveSelection.chosen;
const policyAudit = evaluateAdmissionPolicy(prePolicyChosenDecision);
const policyBlockReason = policyAudit.policyReason;
const chosenDecision = policyBlockReason ? null : prePolicyChosenDecision;
const chosenSide = chosenDecision?.side ?? null;
const chosenOutcome = chosenDecision?.outcome ?? null;
const chosenLimitPrice = chosenDecision?.entryPrice ?? null;
const chosenEdge = chosenDecision?.edge ?? null;
const adaptiveMinEdgePct = chosenDecision?.adaptiveMinEdgePct ?? null;
const recentMakerRejections = countRecentMakerRejections(state, series.marketId, chosenOutcome);
const recentAdverseMarkouts = countRecentAdverseMarkouts(state, chosenOutcome);
const makerPriceAdjustmentTicks = computeMakerPriceAdjustmentTicks(recentMakerRejections);
const entryPrice = applyMakerPriceAdjustment(chosenLimitPrice, cfg.priceStep, makerPriceAdjustmentTicks);
const entryMaxPrice = cfg.entryMaxPrice;
const entryBlockReason =
  entryPrice != null && entryPrice > entryMaxPrice ? "entry_price_above_cap" : null;
const estimatedShares =
  entryPrice != null ? cfg.pmOrderUsd / Math.max(entryPrice, 0.05) : null;
const immediateNetPmDeltaUsd =
  chosenSide != null && estimatedShares != null
    ? (chosenSide === "up" ? 1 : -1) * estimatedShares * perShareDeltaUsd
    : null;
const effectiveImmediateHedgeEta =
  immediateNetPmDeltaUsd != null
    ? computeAdaptiveHedgeEta(cfg.hedgeEta, immediateNetPmDeltaUsd, timeRemainingSec)
    : cfg.hedgeEta;
const immediateTargetHlUsd =
  immediateNetPmDeltaUsd != null
    ? clamp(-effectiveImmediateHedgeEta * immediateNetPmDeltaUsd, -cfg.maxGrossBtcDeltaUsd, cfg.maxGrossBtcDeltaUsd)
    : null;

const currentOpenOrdersOnSeries = pmOpenOrders.filter((o) => o.marketId === series.marketId).length;
const nearAtmSuppression = computeNearAtmSuppression(chosenDecision, timeRemainingSec);
const lateWindowHardBlock = computeLateWindowHardBlock(timeRemainingSec, cfg.stopNewOrdersBeforeExpirySec);
const reasons = [];
if (lateWindowHardBlock) reasons.push("late_window");
if (ageSec != null && ageSec < cfg.entryAfterStartSec) reasons.push("too_early_in_series");
if (volAnnual > cfg.maxAnnualizedVol) reasons.push("high_short_horizon_vol");
if (hlSpreadBps != null && hlSpreadBps > cfg.maxHlTopSpreadBps) reasons.push("wide_hl_top_spread");
if (!prePolicyChosenDecision) reasons.push("no_side_passes_adaptive_gate");
if (entryBlockReason) reasons.push(entryBlockReason);
if (policyBlockReason) reasons.push(policyBlockReason);
if (!series.upTokenId || !series.downTokenId) reasons.push("missing_polymarket_token_ids");
if (currentOpenOrdersOnSeries >= cfg.pmMaxOpenOrders) reasons.push("pm_open_order_cap_hit");
if (seriesRuntimeState.cooldownUntilMs && nowMs < seriesRuntimeState.cooldownUntilMs) reasons.push("cooldown_active");
if (hasSeriesExposure) reasons.push("series_exposure_exists");
if (hasPriorSeriesExecution) reasons.push("series_already_traded");
if (!cfg.allowProxyAnchorLive && openingReferenceMode === "hl_proxy") reasons.push("blocked_missing_opening_reference");
if (nearAtmSuppression) reasons.push("near_atm_suppression");
if (recentAdverseMarkouts >= 2) reasons.push("recent_adverse_markout");

let tradeResult = null;
let immediateHedgeResult = null;
let immediateHedgeDecision = {
  decision: "not_attempted",
  reason: "no_pm_fill",
  executedHedgeUsd: 0,
  reduceOnly: false,
  reverseEvidenceUsd: 0,
  reverseConfirmed: false,
  reverseConsecutiveCount: 0,
  flatToleranceUsd: cfg.minHlOrderCoin * hlMid,
};
if (cfg.liveExecution && reasons.length === 0) {
  tradeResult = extractTradeResult(await callTool("managePredictionOrders", {
    action: "create",
    marketId: series.marketId,
    outcome: chosenOutcome,
    side: "buy",
    amount: cfg.pmOrderUsd,
    placement: "explicit_price",
    limitPrice: entryPrice,
    postOnly: true,
    authorized: true,
  }));

  if (cfg.immediateHedgeOnFill && tradeResult.filledShares > 0) {
    const chosenTokenId = chosenSide === "up" ? series.upTokenId : chosenSide === "down" ? series.downTokenId : null;
    if (chosenTokenId) {
      const postFillBook = extractBook(await callTool("getPredictionOrderbook", { tokenId: chosenTokenId }));
      const postFillMid = toNum(postFillBook.mid);
      const referencePrice = toNum(tradeResult.avgPrice) ?? toNum(entryPrice);
      const markoutMidDelta =
        postFillMid != null && referencePrice != null ? postFillMid - referencePrice : null;
      const markoutMidDeltaBps =
        markoutMidDelta != null && referencePrice != null && referencePrice > 0
          ? (markoutMidDelta / referencePrice) * 10000
          : null;
      if (postFillMid != null) tradeResult.postFillMid = postFillMid;
      if (markoutMidDelta != null) tradeResult.markoutMidDelta = markoutMidDelta;
      if (markoutMidDeltaBps != null) tradeResult.markoutMidDeltaBps = markoutMidDeltaBps;
    }
    const filledDeltaUsd = (chosenSide === "up" ? 1 : -1) * tradeResult.filledShares * perShareDeltaUsd;
    const effectiveFillHedgeEta = computeAdaptiveHedgeEta(cfg.hedgeEta, filledDeltaUsd, timeRemainingSec);
    const targetHedgeUsd = clamp(-effectiveFillHedgeEta * filledDeltaUsd, -cfg.maxGrossBtcDeltaUsd, cfg.maxGrossBtcDeltaUsd);
    const hlPositionsRaw = await callTool("getHyperliquidPositions", {});
    const hlPos = extractHlPosition(hlPositionsRaw, cfg.asset);
    const currentHlUsd = hlPos.size * hlMid;
    const hedgeDriftUsd = targetHedgeUsd - currentHlUsd;
    const submitImmediateHedge = async (executedHedgeUsd, reduceOnly) => {
      const hedgeCoin = Math.abs(executedHedgeUsd / hlMid);
      if (!(hedgeCoin >= cfg.minHlOrderCoin)) return { hedgeCoin, hedgeTrade: null };
      await callTool("adjustHyperliquidLeverage", { coin: cfg.asset, leverage: cfg.maxHlLeverage, isCross: true });
      const hedgeTrade = await callTool("placeHyperliquidOrder", {
        coin: cfg.asset,
        side: executedHedgeUsd >= 0 ? "buy" : "sell",
        orderType: "market",
        size: hedgeCoin.toFixed(5),
        slippage: cfg.hlMarketSlippage,
        reduceOnly,
      });
      return { hedgeCoin, hedgeTrade };
    };
    let pendingReverseHedge = normalizePendingReverseHedge(seriesRuntimeState.pendingReverseHedge);
    seriesRuntimeState.pendingReverseHedge = pendingReverseHedge;
    const currentHlSign = signOf(currentHlUsd);
    const targetHedgeSign = signOf(targetHedgeUsd);
    const flatToleranceUsd = cfg.minHlOrderCoin * hlMid;
    const isNearFlat = Math.abs(currentHlUsd) <= flatToleranceUsd;
    const reverseEvidenceUsd = Math.abs(targetHedgeUsd);
    const reverseCandidate =
      targetHedgeSign !== 0 &&
      (
        (currentHlSign !== 0 && currentHlSign !== targetHedgeSign) ||
        (currentHlSign === 0 && pendingReverseHedge.desiredSign === targetHedgeSign && pendingReverseHedge.consecutiveCount > 0)
      );

    if (!reverseCandidate) {
      if (pendingReverseHedge.desiredSign !== 0 || pendingReverseHedge.consecutiveCount !== 0) {
        pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
          desiredSign: 0,
          desiredTargetHlUsd: 0,
          evidenceUsd: 0,
          consecutiveCount: 0,
          source: "maker-place",
          lastSeenTs: new Date(nowMs).toISOString(),
          lastDecision: targetHedgeSign === 0 ? "reset_target_flat" : "reset_same_side",
        });
      }
      const executedHedgeUsd = Math.sign(hedgeDriftUsd) * Math.min(Math.abs(hedgeDriftUsd), cfg.maxHedgeStepUsd);
      const reduceOnly =
        currentHlUsd !== 0 &&
        Math.sign(executedHedgeUsd) !== Math.sign(currentHlUsd) &&
        Math.abs(executedHedgeUsd) <= Math.abs(currentHlUsd);
      const { hedgeCoin, hedgeTrade } = await submitImmediateHedge(executedHedgeUsd, reduceOnly);
      immediateHedgeResult = hedgeTrade;
      immediateHedgeDecision = {
        decision: hedgeCoin >= cfg.minHlOrderCoin ? "normal_hedge" : "skip_min_order",
        reason: hedgeCoin >= cfg.minHlOrderCoin ? "same_side_or_flat_target" : "below_min_hl_order",
        executedHedgeUsd,
        reduceOnly,
        reverseEvidenceUsd,
        reverseConfirmed: false,
        reverseConsecutiveCount: 0,
        flatToleranceUsd,
      };
    } else if (reverseEvidenceUsd < cfg.reverseHedgeBandUsd) {
      pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
        desiredSign: 0,
        desiredTargetHlUsd: targetHedgeUsd,
        evidenceUsd: reverseEvidenceUsd,
        consecutiveCount: 0,
        source: "maker-place",
        lastSeenTs: new Date(nowMs).toISOString(),
        lastDecision: "skip_reverse_band",
      });
      immediateHedgeDecision = {
        decision: "skip_reverse_band",
        reason: "reverse_evidence_below_band",
        executedHedgeUsd: 0,
        reduceOnly: false,
        reverseEvidenceUsd,
        reverseConfirmed: false,
        reverseConsecutiveCount: 0,
        flatToleranceUsd,
      };
    } else {
      const reverseConsecutiveCount =
        pendingReverseHedge.desiredSign === targetHedgeSign
          ? pendingReverseHedge.consecutiveCount + 1
          : 1;
      const reverseConfirmed = reverseConsecutiveCount >= cfg.reverseConfirmCycles;
      pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
        desiredSign: targetHedgeSign,
        desiredTargetHlUsd: targetHedgeUsd,
        evidenceUsd: reverseEvidenceUsd,
        consecutiveCount: reverseConsecutiveCount,
        source: "maker-place",
        lastSeenTs: new Date(nowMs).toISOString(),
        lastDecision: reverseConfirmed ? "reverse_confirmed" : "reverse_pending",
      });

      if (!isNearFlat) {
        const executedHedgeUsd = -currentHlSign * Math.min(Math.abs(currentHlUsd), cfg.maxHedgeStepUsd);
        const { hedgeCoin, hedgeTrade } = await submitImmediateHedge(executedHedgeUsd, true);
        immediateHedgeResult = hedgeTrade;
      pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
          lastDecision: hedgeCoin >= cfg.minHlOrderCoin ? "flatten_only" : "skip_flatten_min_order",
        });
        immediateHedgeDecision = {
          decision: hedgeCoin >= cfg.minHlOrderCoin ? "flatten_only" : "skip_flatten_min_order",
          reason: hedgeCoin >= cfg.minHlOrderCoin ? "reverse_signal_requires_flatten_first" : "below_min_hl_order",
          executedHedgeUsd,
          reduceOnly: true,
          reverseEvidenceUsd,
          reverseConfirmed,
          reverseConsecutiveCount,
          flatToleranceUsd,
        };
      } else if (!reverseConfirmed) {
        pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
          lastDecision: "wait_reverse_confirmation",
        });
        immediateHedgeDecision = {
          decision: "wait_reverse_confirmation",
          reason: "reverse_signal_not_persistent_yet",
          executedHedgeUsd: 0,
          reduceOnly: false,
          reverseEvidenceUsd,
          reverseConfirmed,
          reverseConsecutiveCount,
          flatToleranceUsd,
        };
      } else {
        const executedHedgeUsd = Math.sign(hedgeDriftUsd) * Math.min(Math.abs(hedgeDriftUsd), cfg.maxHedgeStepUsd);
        const { hedgeCoin, hedgeTrade } = await submitImmediateHedge(executedHedgeUsd, false);
        immediateHedgeResult = hedgeTrade;
        if (hedgeCoin >= cfg.minHlOrderCoin) {
        pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
            desiredSign: 0,
            desiredTargetHlUsd: 0,
            evidenceUsd: reverseEvidenceUsd,
            consecutiveCount: 0,
            source: "maker-place",
            lastSeenTs: new Date(nowMs).toISOString(),
            lastDecision: "open_confirmed_reverse",
          });
        } else {
          pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
            lastDecision: "skip_min_order",
          });
        }
        immediateHedgeDecision = {
          decision: hedgeCoin >= cfg.minHlOrderCoin ? "open_confirmed_reverse" : "skip_min_order",
          reason: hedgeCoin >= cfg.minHlOrderCoin ? "reverse_signal_confirmed_while_flat" : "below_min_hl_order",
          executedHedgeUsd,
          reduceOnly: false,
          reverseEvidenceUsd,
          reverseConfirmed,
          reverseConsecutiveCount,
          flatToleranceUsd,
        };
      }
    }
  }

  seriesRuntimeState.cooldownUntilMs = nowMs + 90_000;
}

const persistedPlaceRun = {
  ts: new Date(nowMs).toISOString(),
  marketId: series.marketId,
  hedgeGroupId: buildHedgeGroupId(series.marketId, nowMs),
  question: series.question,
  chosenOutcome,
  chosenEdge,
  adaptiveMinEdgePct,
  selectionMode: liveSelection.selectionMode,
  entryPrice,
  entryMaxPrice,
  entryBlockReason,
  policyAudit,
  detectedCandleIntervalMs: volAudit.detectedCandleIntervalMs,
  reasons,
  recentMakerRejections,
  recentAdverseMarkouts,
  makerPriceAdjustmentTicks,
  nearAtmSuppression,
  tradeResult,
  effectiveImmediateHedgeEta,
  immediateHedgeDecision,
};
state.executions = asArray(state.executions)
  .concat([persistedPlaceRun])
  .slice(-EXECUTION_HISTORY_LIMIT);
touchSeriesRuntimeState(seriesRuntimeState, nowMs);
applySeriesRuntimeProjection(state, series.marketId);
await saveState(state);

return {
  ok: true,
  action: cfg.liveExecution && reasons.length === 0 ? "attempted_place" : "no_trade",
  profile: "sharpe_first",
  marketId: series.marketId,
  question: series.question,
  anchorPrice,
  anchorSource,
  openingReferenceMode,
  openingReferenceTs,
  timeRemainingSec,
  volAnnual,
  realizedVolLongAnnualized: volAudit.longAnnualizedVol,
  realizedVolShortAnnualized: volAudit.shortAnnualizedVol,
  realizedVolRegimeBlendWeight: volAudit.regimeBlendWeight,
  realizedVolRegimeSignal: volAudit.regimeSignal,
  realizedVolRegimeShortReturnCount: volAudit.regimeShortReturnCount,
  realizedVolLookbackMinutes: volAudit.lookbackMinutes,
  realizedVolSampleCount: volAudit.sampleCount,
  realizedVolReturnCount: volAudit.returnCount,
  detectedCandleIntervalMs: volAudit.detectedCandleIntervalMs,
  realizedVolEstimator: volAudit.estimator,
  realizedVolFallbackReason: volAudit.fallbackReason,
  realizedVolUsedLegacy: volAudit.usedLegacy,
  chosenSide,
  fairUp,
  fairDown,
  chosenOutcome,
  entryPrice,
  configuredEntryPrice: cfg.entryPrice ?? null,
  entryMaxPrice,
  entryBlockReason,
  policyBlockReason,
  chosenLimitPrice,
  chosenEdge,
  adaptiveMinEdgePct,
  recentMakerRejections,
  recentAdverseMarkouts,
  makerPriceAdjustmentTicks,
  nearAtmSuppression,
  selectionMode: liveSelection.selectionMode,
  policyAudit,
  decisionAudit: {
    qualifiedSides: liveSelection.qualifiedSides,
    up: {
      passes: upDecision.adaptivePasses,
      edgePct: upDecision.edge,
      minEdgePct: upDecision.adaptiveMinEdgePct,
      entryPrice: upDecision.entryPrice,
      mid: upDecision.mid,
      components: upDecision.components,
    },
    down: {
      passes: downDecision.adaptivePasses,
      edgePct: downDecision.edge,
      minEdgePct: downDecision.adaptiveMinEdgePct,
      entryPrice: downDecision.entryPrice,
      mid: downDecision.mid,
      components: downDecision.components,
    },
  },
  upMid,
  downMid,
  upMidSource: upMidAudit.source,
  downMidSource: downMidAudit.source,
  ...(liveSelection.kellyTiebreak ? { kellyTiebreak: liveSelection.kellyTiebreak } : {}),
  upBook,
  downBook,
  reasons,
  hasSeriesExposure,
  hasPriorSeriesExecution,
  currentOpenOrdersOnSeries,
  staleOrderIdsCanceled: cfg.liveExecution ? staleOrderIds : [],
  tradeResult,
  effectiveImmediateHedgeEta,
  immediateTargetHlUsd,
  pendingReverseHedge: seriesRuntimeState.pendingReverseHedge,
  immediateHedgeDecision,
  immediateHedgeResult,
  note: "Pending passive Polymarket fills are hedged later by the inventory-sync workflow. Dual-timeframe regime-adaptive vol, probability-aware adaptive edge gating, and Kelly tie-break selection are live; entryMaxPrice remains an explicit placement cap.",
};
`;

export default {
  version: 1,
  id: "btc-5m-pm-hl-maker-place",
  name: "BTC 5m Polymarket maker placement lane",
  description: "Sharpe-first one-sided passive Polymarket placement lane with regime-vol-aware edge gating and immediate Hyperliquid hedge only on actual instant fills.",
  triggers: [
    { manual: true }
  ],
  inputs: [
    { name: "asset", type: "string", default: "BTC" },
    { name: "timeframe", type: "string", default: "5min" },
    { name: "selection", type: "string", default: "current" },
    { name: "stateDir", type: "string", default: "/workspace/artifacts/crossover" },
    { name: "statePath", type: "string", default: "/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json" },
    { name: "priceStep", type: "number", default: 0.01 },
    { name: "liveExecution", type: "boolean", default: false },
    { name: "minEdgePct", type: "number", default: 0.028 },
    { name: "adaptiveEdgeFloorPct", type: "number", default: 0.028 },
    { name: "adaptiveEdgeCeilingPct", type: "number", default: 0.07 },
    { name: "adaptiveTimePressureWeight", type: "number", default: 0.45 },
    { name: "adaptiveVolPressureWeight", type: "number", default: 0.35 },
    { name: "adaptiveSignalPressureWeight", type: "number", default: 0.30 },
    { name: "adaptivePricePressureWeight", type: "number", default: 0.30 },
    { name: "entryAfterStartSec", type: "number", default: 15 },
    { name: "entryPrice", type: "number" },
    { name: "entryMaxPrice", type: "number", default: 0.70 },
    { name: "stopNewOrdersBeforeExpirySec", type: "number", default: 45 },
    { name: "maxAnnualizedVol", type: "number", default: 1.25 },
    { name: "maxHlTopSpreadBps", type: "number", default: 5 },
    { name: "hedgeEta", type: "number", default: 0.35 },
    { name: "pmOrderUsd", type: "number", default: 5 },
    { name: "pmMaxOpenOrders", type: "number", default: 1 },
    { name: "maxPmOrderAgeSec", type: "number", default: 120 },
    { name: "reverseHedgeBandUsd", type: "number", default: 60 },
    { name: "reverseConfirmCycles", type: "number", default: 2 },
    { name: "flattenBeforeReverse", type: "boolean", default: true },
    { name: "maxGrossBtcDeltaUsd", type: "number", default: 200 },
    { name: "maxHedgeStepUsd", type: "number", default: 100 },
    { name: "maxHlLeverage", type: "number", default: 2 },
    { name: "hlMarketSlippage", type: "number", default: 0.0025 },
    { name: "minHlOrderCoin", type: "number", default: 0.001 },
    { name: "immediateHedgeOnFill", type: "boolean", default: true },
    { name: "allowProxyAnchorLive", type: "boolean", default: false },
    { name: "realizedVolLookbackMinutes", type: "number", default: 120 },
    { name: "realizedVolEwmaLambda", type: "number", default: 0.93 },
    { name: "regimeShortVolReturnCount", type: "number", default: 4 },
    { name: "probabilityAdaptiveEdgeSlopePct", type: "number", default: 0.04 },
  ],
  outputs: [
    { name: "action", value: "{{steps.place_lane.result.result.action}}" },
    { name: "entryPrice", value: "{{steps.place_lane.result.result.entryPrice}}" },
    { name: "entryMaxPrice", value: "{{steps.place_lane.result.result.entryMaxPrice}}" },
    { name: "adaptiveMinEdgePct", value: "{{steps.place_lane.result.result.adaptiveMinEdgePct}}" },
    { name: "tradeResult", value: "{{steps.place_lane.result.result.tradeResult}}" },
    { name: "immediateHedgeResult", value: "{{steps.place_lane.result.result.immediateHedgeResult}}" },
  ],
  output_mode: "inline",
  stateFiles: [
    "/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json"
  ],
  steps: [
    {
      id: "place_lane",
      type: "ts",
      timeout: 120000,
      on_error: "fail",
      code: runCode,
    }
  ],
} as const;
