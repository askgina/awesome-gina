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
const workflowInput =
  typeof inputs !== "undefined" && inputs && typeof inputs === "object"
    ? inputs
    : typeof input !== "undefined" && input && typeof input === "object"
      ? input
      : {};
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
  entryAfterStartSec: 15,
  stopNewOrdersBeforeExpirySec: 45,
  maxAnnualizedVol: 1.25,
  maxHlTopSpreadBps: 5,
  hedgeEta: 0.35,
  pmOrderUsd: 5,
  maxGrossBtcDeltaUsd: 200,
  realizedVolLookbackMinutes: 120,
  realizedVolEwmaLambda: 0.93,
  regimeShortVolReturnCount: 4,
  probabilityAdaptiveEdgeSlopePct: 0.04,
  adaptiveEdgeFloorPct: 0.028,
  adaptiveEdgeCeilingPct: 0.07,
  adaptiveTimePressureWeight: 0.45,
  adaptiveVolPressureWeight: 0.35,
  adaptiveSignalPressureWeight: 0.30,
  adaptivePricePressureWeight: 0.30,
  entryPrice: normalizedEntryPrice,
  entryMaxPrice: normalizedEntryMaxPrice ?? 0.70,
  liveExecution: false,
  ...workflowInput,
  ...(normalizedEntryPrice != null ? { entryPrice: normalizedEntryPrice } : {}),
  ...(normalizedEntryMaxPrice != null ? { entryMaxPrice: normalizedEntryMaxPrice } : {}),
};
const getTableRows = async (toolResult, sqlText) => {
  if (Array.isArray(toolResult)) return toolResult;
  if (Array.isArray(toolResult?.rows)) return toolResult.rows;
  if (toolResult?.table && typeof sql === "function") {
    return await sql(sqlText.replace(/__TABLE__/g, toolResult.table));
  }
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
  const mid = bestBid != null && bestAsk != null ? (bestBid + bestAsk) / 2 : pick(bestBid, bestAsk);
  return { bestBid, bestAsk, mid };
};
const legacyAnnualizedVolFromCandles = (rows) => {
  const closes = rows
    .map((r) => toNum(pick(r?.close, r?.c, r?.Close)))
    .filter((x) => x != null && x > 0);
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
const computeNearAtmSuppression = (chosenDecision, timeRemainingSec) =>
  chosenDecision != null &&
  timeRemainingSec != null &&
  timeRemainingSec < 120 &&
  Math.abs((toNum(chosenDecision?.fair) ?? 0.5) - 0.5) < 0.08;
const computeLateWindowHardBlock = (timeRemainingSec, configuredStopNewOrdersBeforeExpirySec) =>
  timeRemainingSec != null &&
  timeRemainingSec < Math.max(60, Math.trunc(toNum(configuredStopNewOrdersBeforeExpirySec) ?? 45));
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

const nowMs = Date.now();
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
const anchorPrice = series.parsedStrike ?? hlMid;
const anchorSource = series.parsedStrike ? "parsed_market_text" : "hl_mid_proxy";
const openingReferenceMode = series.openingReferenceMode ?? (series.parsedStrike != null ? "parsed_market_text_only" : "hl_proxy");
const openingReferenceTs = series.openingReferenceTs ?? null;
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
const entryPrice = chosenLimitPrice;
const entryMaxPrice = cfg.entryMaxPrice;
const entryBlockReason =
  entryPrice != null && entryPrice > entryMaxPrice ? "entry_price_above_cap" : null;
const estimatedShares =
  chosenLimitPrice != null ? cfg.pmOrderUsd / Math.max(chosenLimitPrice, 0.05) : null;
const netPmDeltaUsd =
  chosenSide != null && estimatedShares != null
    ? (chosenSide === "up" ? 1 : -1) * estimatedShares * perShareDeltaUsd
    : null;
const targetHlHedgeUsd =
  netPmDeltaUsd != null
    ? clamp(-cfg.hedgeEta * netPmDeltaUsd, -cfg.maxGrossBtcDeltaUsd, cfg.maxGrossBtcDeltaUsd)
    : null;
const targetHlCoin = targetHlHedgeUsd != null ? Math.abs(targetHlHedgeUsd / hlMid) : null;
const targetHlSide =
  targetHlHedgeUsd == null ? null : targetHlHedgeUsd >= 0 ? "buy" : "sell";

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
if (openingReferenceMode === "hl_proxy") reasons.push("blocked_missing_opening_reference");
if (nearAtmSuppression) reasons.push("near_atm_suppression");

return {
  ok: true,
  action: reasons.length ? "no_trade" : "plan_only",
  profile: "sharpe_first",
  marketId: series.marketId,
  seriesSlug: series.slug,
  question: series.question,
  timeRemainingSec,
  ageSec,
  anchorPrice,
  anchorSource,
  openingReferenceMode,
  openingReferenceTs,
  hlMid,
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
  hlSpreadBps,
  fairUp,
  fairDown,
  chosenSide,
  chosenOutcome,
  entryPrice,
  configuredEntryPrice: cfg.entryPrice ?? null,
  entryMaxPrice,
  entryBlockReason,
  policyBlockReason,
  chosenLimitPrice,
  chosenEdge,
  adaptiveMinEdgePct,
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
  pmOrderUsd: cfg.pmOrderUsd,
  estimatedShares,
  perShareDeltaUsd,
  targetHlHedgeUsd,
  targetHlCoin,
  targetHlSide,
  nearAtmSuppression,
  upMid,
  downMid,
  upMidSource: upMidAudit.source,
  downMidSource: downMidAudit.source,
  ...(liveSelection.kellyTiebreak ? { kellyTiebreak: liveSelection.kellyTiebreak } : {}),
  upBook,
  downBook,
  note: "Dual-timeframe regime-adaptive vol, probability-aware adaptive edge gating, and Kelly tie-break selection are live. entryMaxPrice remains an explicit scan/place cap.",
  warnings: reasons,
};
`;

export default {
  version: 1,
  id: "btc-5m-pm-hl-maker-scan",
  name: "BTC 5m Polymarket x Hyperliquid maker scan",
  description: "Read-only fair-value, regime-vol, edge, and hedge planner for the current BTC 5-minute Polymarket series.",
  triggers: [
    { manual: true }
  ],
  inputs: [
    { name: "asset", type: "string", default: "BTC" },
    { name: "timeframe", type: "string", default: "5min" },
    { name: "selection", type: "string", default: "current" },
    { name: "priceStep", type: "number", default: 0.01 },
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
    { name: "maxGrossBtcDeltaUsd", type: "number", default: 200 },
    { name: "realizedVolLookbackMinutes", type: "number", default: 120 },
    { name: "realizedVolEwmaLambda", type: "number", default: 0.93 },
    { name: "regimeShortVolReturnCount", type: "number", default: 4 },
    { name: "probabilityAdaptiveEdgeSlopePct", type: "number", default: 0.04 },
    { name: "liveExecution", type: "boolean", default: false },
  ],
  outputs: [
    { name: "action", value: "{{steps.scan_plan.result.result.action}}" },
    { name: "chosenOutcome", value: "{{steps.scan_plan.result.result.chosenOutcome}}" },
    { name: "chosenLimitPrice", value: "{{steps.scan_plan.result.result.chosenLimitPrice}}" },
    { name: "entryPrice", value: "{{steps.scan_plan.result.result.entryPrice}}" },
    { name: "entryMaxPrice", value: "{{steps.scan_plan.result.result.entryMaxPrice}}" },
    { name: "adaptiveMinEdgePct", value: "{{steps.scan_plan.result.result.adaptiveMinEdgePct}}" },
    { name: "targetHlHedgeUsd", value: "{{steps.scan_plan.result.result.targetHlHedgeUsd}}" },
  ],
  output_mode: "inline",
  stateFiles: [],
  steps: [
    {
      id: "scan_plan",
      type: "ts",
      timeout: 90000,
      on_error: "fail",
      code: runCode,
    }
  ],
} as const;
