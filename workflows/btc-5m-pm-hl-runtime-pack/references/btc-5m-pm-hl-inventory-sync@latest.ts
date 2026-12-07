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
const cfg = {
  asset: "BTC",
  timeframe: "5min",
  selection: "current",
  hedgeEta: 0.35,
  hedgeBandUsd: 30,
  reverseHedgeBandUsd: 60,
  reverseConfirmCycles: 2,
  flattenBeforeReverse: true,
  maxGrossBtcDeltaUsd: 200,
  maxHedgeStepUsd: 100,
  maxPmOrderAgeSec: 120,
  cancelPmOrdersBeforeExpirySec: 45,
  maxHlLeverage: 2,
  hlMarketSlippage: 0.0025,
  minHlOrderCoin: 0.001,
  maxAnnualizedVol: 1.50,
  liveExecution: false,
  ...workflowInput,
};

const pick = (...vals) => vals.find((v) => v !== undefined && v !== null);
const asArray = (v) => Array.isArray(v) ? v : (v == null ? [] : [v]);
const uniqueValues = (values) =>
  Array.from(new Set(asArray(values).map((value) => String(value ?? "").trim()).filter((value) => value.length > 0)));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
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
const EXECUTION_HISTORY_LIMIT = 200;
const HEDGE_HISTORY_LIMIT = 200;
const SERIES_STATE_HISTORY_LIMIT = 64;
const MAX_PERSISTED_LINKAGE_IDS = 8;
const signOf = (value) => {
  const n = toNum(value) ?? 0;
  if (Math.abs(n) < 1e-9) return 0;
  return n > 0 ? 1 : -1;
};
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
const annualizedVolFromCandles = (rows) => {
  const closes = rows.map((r) => toNum(pick(r?.close, r?.c, r?.Close))).filter((x) => x != null && x > 0);
  if (closes.length < 10) return 0.60;
  const rets = [];
  for (let i = 1; i < closes.length; i += 1) {
    const r = Math.log(closes[i] / closes[i - 1]);
    if (Number.isFinite(r)) rets.push(r);
  }
  if (rets.length < 5) return 0.60;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const var1m = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
  return Math.sqrt(var1m) * Math.sqrt(60 * 24 * 365);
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
    outcome: String(pick(p?.outcome, p?.name, "")),
    shares: toNum(pick(p?.shares, p?.total_shares, p?.quantity, p?.size)) ?? 0,
    isResolved: Boolean(pick(p?.isResolved, p?.is_resolved, p?.resolved, false)),
    raw: p,
  })).filter((p) => {
    if (p.isResolved) return false;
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
  if (!pos) return { size: 0, usdNotional: 0, raw: null };
  const size = signedHlSize(pos);
  const entryPx = toNum(pick(pos?.entryPrice, pos?.entryPx, pos?.markPrice, pos?.mark_px)) ?? 0;
  return { size, entryPx, raw: pos };
};
const extractHlOpenOrders = (raw, coin) => {
  const rows = asArray(pick(raw?.orders, raw?.openOrders, raw?.data?.orders, raw?.result?.orders, raw));
  return rows
    .filter((o) => String(pick(o?.coin, o?.symbol, o?.asset, "")).toUpperCase() === String(coin).toUpperCase())
    .map((o) => ({ id: pick(o?.oid, o?.orderId, o?.id), raw: o }));
};
const collectStrategyPmOrderScope = (state, currentSeries) => {
  const marketIds = new Set();
  const orderIds = new Set();
  for (const run of asArray(state?.executions)) {
    const marketId = String(run?.marketId ?? "").trim();
    if (marketId) marketIds.add(marketId);
    const orderId = String(run?.tradeResult?.orderId ?? "").trim();
    if (orderId) orderIds.add(orderId);
  }
  const currentMarketId = String(currentSeries?.marketId ?? "").trim();
  if (currentMarketId) marketIds.add(currentMarketId);
  return { marketIds, orderIds };
};
const compactPmLinkage = (linkage) => {
  const raw = linkage && typeof linkage === "object" ? linkage : {};
  const mode = typeof raw?.mode === "string" && raw.mode.trim() ? raw.mode : "none";
  const marketId = typeof raw?.marketId === "string" && raw.marketId.trim() ? raw.marketId : null;
  const question = typeof raw?.question === "string" && raw.question.trim() ? raw.question : null;
  const orderIds = uniqueValues(asArray(raw?.orderIds).map((orderId) => String(orderId ?? "").trim()));
  const hedgeGroupIds = uniqueValues(asArray(raw?.hedgeGroupIds).map((hedgeGroupId) => String(hedgeGroupId ?? "").trim()));
  const executionCount = Math.max(0, Math.trunc(toNum(raw?.executionCount) ?? 0));
  return {
    mode,
    ...(marketId ? { marketId } : {}),
    ...(question ? { question } : {}),
    ...(orderIds.length > 0 ? { orderIds: orderIds.slice(-MAX_PERSISTED_LINKAGE_IDS), totalOrderIds: orderIds.length } : {}),
    ...(hedgeGroupIds.length > 0 ? { hedgeGroupIds: hedgeGroupIds.slice(-MAX_PERSISTED_LINKAGE_IDS), totalHedgeGroupIds: hedgeGroupIds.length } : {}),
    ...(executionCount > 0 ? { executionCount } : {}),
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
const buildSeriesPmLinkage = (state, currentSeries) => {
  const currentMarketId = String(currentSeries?.marketId ?? "").trim();
  const currentQuestion = String(currentSeries?.question ?? "").trim();
  const executions = asArray(state?.executions);
  const sameMarketFills = executions.filter((run) =>
    currentMarketId &&
    String(run?.marketId ?? "").trim() === currentMarketId &&
    (toNum(run?.tradeResult?.filledShares) ?? 0) > 0,
  );
  const sameMarketOrderIds = uniqueValues(
    sameMarketFills.map((run) => String(run?.tradeResult?.orderId ?? "").trim()),
  );
  const sameMarketHedgeGroupIds = uniqueValues(
    sameMarketFills.map((run) => String(run?.hedgeGroupId ?? "").trim()),
  );
  if (sameMarketOrderIds.length > 0) {
    return compactPmLinkage({
      mode: "market_and_pm_order_id",
      marketId: currentMarketId,
      question: currentQuestion,
      orderIds: sameMarketOrderIds,
      hedgeGroupIds: sameMarketHedgeGroupIds,
      executionCount: sameMarketFills.length,
    });
  }
  if (sameMarketFills.length > 0) {
    return compactPmLinkage({
      mode: "market_fill_without_order_id",
      marketId: currentMarketId,
      question: currentQuestion,
      hedgeGroupIds: sameMarketHedgeGroupIds,
      executionCount: sameMarketFills.length,
    });
  }
  const sameMarketExecutions = executions.filter((run) =>
    currentMarketId &&
    String(run?.marketId ?? "").trim() === currentMarketId,
  );
  if (sameMarketExecutions.length > 0) {
    return compactPmLinkage({
      mode: "market_only",
      marketId: currentMarketId,
      question: currentQuestion,
      executionCount: sameMarketExecutions.length,
    });
  }
  const sameQuestionExecutions = executions.filter((run) =>
    currentQuestion &&
    String(run?.question ?? "").trim() === currentQuestion,
  );
  if (sameQuestionExecutions.length > 0) {
    return compactPmLinkage({
      mode: "question_only",
      marketId: currentMarketId || null,
      question: currentQuestion,
      executionCount: sameQuestionExecutions.length,
    });
  }
  return compactPmLinkage({
    mode: currentMarketId ? "market_only" : "none",
    marketId: currentMarketId || null,
    question: currentQuestion || null,
    executionCount: 0,
  });
};
const compactTradeResult = (trade) => {
  if (!trade || typeof trade !== "object") return null;
  const status = String(trade?.status ?? "unknown").toLowerCase();
  const filledShares = toNum(trade?.filledShares) ?? 0;
  const requestedShares = toNum(trade?.requestedShares);
  const remainingShares = toNum(trade?.remainingShares);
  const avgPrice = toNum(trade?.avgPrice);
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
    ...(classification ? { classification } : {}),
    ...(fillState ? { fillState } : {}),
    ...(orderId ? { orderId } : {}),
  };
};
const compactPlaceRun = (run) => {
  if (!run || typeof run !== "object") return null;
  return {
    ts: typeof run?.ts === "string" ? run.ts : new Date().toISOString(),
    marketId: String(run?.marketId ?? ""),
    ...(toNum(run?.chosenEdge) != null ? { chosenEdge: toNum(run?.chosenEdge) } : {}),
    ...(Array.isArray(run?.reasons) && run.reasons.length > 0
      ? { reasons: run.reasons.map((reason) => String(reason)) }
      : {}),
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
    const loaded = JSON.parse(await fs.promises.readFile(STATE_PATH, "utf8"));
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
const ensureDir = async (dirPath) => {
  if (typeof fs?.promises?.mkdir === "function") {
    await fs.promises.mkdir(dirPath, { recursive: true });
    return;
  }
  await exec("mkdir -p " + JSON.stringify(dirPath));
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

const nowMs = Date.now();
const state = await loadState();
const seriesRaw = await callTool("getSeriesMarket", { asset: cfg.asset, timeframe: cfg.timeframe, selection: cfg.selection });
const series = extractSeries(seriesRaw);
if (!series.marketId) return { ok: false, action: "sync_failed", reason: "series_resolution_failed", seriesRaw };

const hlPriceRaw = await callTool("getHyperliquidPrice", { coin: cfg.asset });
const hlMid = toNum(pick(hlPriceRaw?.midPrice, hlPriceRaw?.mid, hlPriceRaw?.price, hlPriceRaw?.data?.mid, hlPriceRaw?.result?.mid));
if (hlMid == null || hlMid <= 0) return { ok: false, action: "sync_failed", reason: "hl_mid_missing" };

let seriesRuntimeState = getSeriesRuntimeState(state, series.marketId);
const anchorReset = seriesRuntimeState.anchorPrice == null;
if (anchorReset) {
  seriesRuntimeState.anchorPrice = series.parsedStrike ?? hlMid;
  seriesRuntimeState.anchorSource = series.parsedStrike ? "parsed_market_text" : "first_seen_hl_mid";
  seriesRuntimeState.openingReferenceMode = series.openingReferenceMode;
  seriesRuntimeState.openingReferenceTs = series.openingReferenceTs;
  seriesRuntimeState.pendingReverseHedge = emptyPendingReverseHedge();
} else if (series.parsedStrike != null && seriesRuntimeState.openingReferenceMode === "hl_proxy") {
  seriesRuntimeState.anchorPrice = series.parsedStrike;
  seriesRuntimeState.anchorSource = "parsed_market_text";
  seriesRuntimeState.openingReferenceMode = series.openingReferenceMode;
  seriesRuntimeState.openingReferenceTs = series.openingReferenceTs;
}
touchSeriesRuntimeState(seriesRuntimeState, nowMs);
seriesRuntimeState = applySeriesRuntimeProjection(state, series.marketId);

const candlesRaw = await callTool("fetchHyperliquidCandles", { coin: cfg.asset, interval: "1m", limit: 60 });
const candleRows = await getTableRows(candlesRaw, "SELECT timestamp, close FROM __TABLE__ ORDER BY timestamp ASC LIMIT 60");
const volAnnual = annualizedVolFromCandles(candleRows);
const anchorPrice = seriesRuntimeState.anchorPrice ?? series.parsedStrike ?? hlMid;
const anchorSource = seriesRuntimeState.anchorSource ?? (series.parsedStrike ? "parsed_market_text" : "hl_mid_proxy");
const openingReferenceMode = seriesRuntimeState.openingReferenceMode ?? series.openingReferenceMode ?? "hl_proxy";
const openingReferenceTs = seriesRuntimeState.openingReferenceTs ?? series.openingReferenceTs ?? null;
const tauYears = Math.max(((series.endMs ? Math.max(0, Math.round((series.endMs - nowMs) / 1000)) : 120)) / 31_536_000, 1 / 31_536_000);
const sigmaRootTau = Math.max(Math.min(volAnnual, cfg.maxAnnualizedVol) * Math.sqrt(tauYears), 1e-6);
const d1 = Math.log(hlMid / anchorPrice) / sigmaRootTau;
const perShareDeltaUsd = clamp(stdPdf(d1) / sigmaRootTau, 0, cfg.maxGrossBtcDeltaUsd);
const timeRemainingSec = series.endMs ? Math.max(0, Math.round((series.endMs - nowMs) / 1000)) : null;

const pmPositionsRaw = await callTool("getPolymarketPositions", { limit: 100, includeAllPages: true });
const pmPositions = extractPmPositions(pmPositionsRaw, series);
const upShares = pmPositions.filter((p) => /up|higher|yes/i.test(p.outcome)).reduce((a, b) => a + b.shares, 0);
const downShares = pmPositions.filter((p) => /down|lower|no/i.test(p.outcome)).reduce((a, b) => a + b.shares, 0);
const netPmDeltaUsd = (upShares - downShares) * perShareDeltaUsd;
const effectiveHedgeEta = computeAdaptiveHedgeEta(cfg.hedgeEta, netPmDeltaUsd, timeRemainingSec);
const targetHlUsd = clamp(-effectiveHedgeEta * netPmDeltaUsd, -cfg.maxGrossBtcDeltaUsd, cfg.maxGrossBtcDeltaUsd);

const hlPositionsRaw = await callTool("getHyperliquidPositions", {});
const hlPos = extractHlPosition(hlPositionsRaw, cfg.asset);
const currentHlUsd = hlPos.size * hlMid;
const driftUsd = targetHlUsd - currentHlUsd;

const pmOpenRaw = await callTool("managePredictionOrders", { action: "list" });
const pmOpenOrders = extractPmOrders(pmOpenRaw);
const pmStrategyScope = collectStrategyPmOrderScope(state, series);
const pmLinkage = buildSeriesPmLinkage(state, series);
const pmCancelIds = pmOpenOrders
  .filter((o) => {
    const orderAgeSec = o.createdMs ? (nowMs - o.createdMs) / 1000 : null;
    const isTrackedStrategyOrder = pmStrategyScope.orderIds.has(o.id);
    const isStrategyMarket = Boolean(o.marketId) && pmStrategyScope.marketIds.has(o.marketId);
    const isCurrentSeriesOrder = o.marketId === series.marketId;
    const isAgedStrategyOrder = isStrategyMarket && orderAgeSec != null && orderAgeSec > cfg.maxPmOrderAgeSec;
    const isNearExpiryCurrentSeriesOrder =
      isCurrentSeriesOrder &&
      timeRemainingSec != null &&
      timeRemainingSec < cfg.cancelPmOrdersBeforeExpirySec;
    return isTrackedStrategyOrder || isAgedStrategyOrder || isNearExpiryCurrentSeriesOrder;
  })
  .map((o) => o.id)
  .filter((v, i, arr) => arr.indexOf(v) === i);

const hlOpenRaw = await callTool("getHyperliquidOpenOrders", {});
const hlOpenOrders = extractHlOpenOrders(hlOpenRaw, cfg.asset);
const submitHedgeTrade = async (executedHedgeUsd, reduceOnly) => {
  const hedgeCoin = Math.abs(executedHedgeUsd / hlMid);
  if (!(hedgeCoin >= cfg.minHlOrderCoin)) return { hedgeCoin, hedgeTrade: null };
  if (!cfg.liveExecution) return { hedgeCoin, hedgeTrade: null };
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

let pmCancelResult = null;
let hlCancelResults = [];
if (cfg.liveExecution && pmCancelIds.length > 0) {
  pmCancelResult = await callTool("managePredictionOrders", { action: "cancel", orderIds: pmCancelIds });
}
if (cfg.liveExecution && (timeRemainingSec != null && timeRemainingSec < cfg.cancelPmOrdersBeforeExpirySec) && hlOpenOrders.length > 0) {
  for (const o of hlOpenOrders) {
    if (!o.id) continue;
    hlCancelResults.push(await callTool("cancelHyperliquidOrder", { coin: cfg.asset, orderId: o.id }));
  }
}

let hedgeTrade = null;
let hedgeDecision = {
  decision: "skip_band",
  reason: "inside_hedge_band",
  executedHedgeUsd: 0,
  reduceOnly: false,
  reverseEvidenceUsd: 0,
  reverseConfirmed: false,
  reverseConsecutiveCount: 0,
  flatToleranceUsd: cfg.minHlOrderCoin * hlMid,
  pmLinkage,
};
let pendingReverseHedge = normalizePendingReverseHedge(seriesRuntimeState.pendingReverseHedge);
seriesRuntimeState.pendingReverseHedge = pendingReverseHedge;
const currentHlSign = signOf(currentHlUsd);
const targetHlSign = signOf(targetHlUsd);
const flatToleranceUsd = cfg.minHlOrderCoin * hlMid;
const isNearFlat = Math.abs(currentHlUsd) <= flatToleranceUsd;
const reverseEvidenceUsd = Math.abs(targetHlUsd);
const reverseCandidate =
  targetHlSign !== 0 &&
  (
    (currentHlSign !== 0 && currentHlSign !== targetHlSign) ||
    (currentHlSign === 0 && pendingReverseHedge.desiredSign === targetHlSign && pendingReverseHedge.consecutiveCount > 0)
  );

if (!reverseCandidate) {
  if (pendingReverseHedge.desiredSign !== 0 || pendingReverseHedge.consecutiveCount !== 0) {
    pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
      desiredSign: 0,
      desiredTargetHlUsd: 0,
      evidenceUsd: 0,
      consecutiveCount: 0,
      source: "inventory-sync",
      lastSeenTs: new Date(nowMs).toISOString(),
      lastDecision: targetHlSign === 0 ? "reset_target_flat" : "reset_same_side",
    });
  }
  if (Math.abs(driftUsd) > cfg.hedgeBandUsd) {
    const executedHedgeUsd = Math.sign(driftUsd) * Math.min(Math.abs(driftUsd), cfg.maxHedgeStepUsd);
    const reduceOnly =
      currentHlUsd !== 0 &&
      Math.sign(executedHedgeUsd) !== Math.sign(currentHlUsd) &&
      Math.abs(executedHedgeUsd) <= Math.abs(currentHlUsd);
    const { hedgeCoin, hedgeTrade: placedHedgeTrade } = await submitHedgeTrade(executedHedgeUsd, reduceOnly);
    hedgeTrade = placedHedgeTrade;
    hedgeDecision = {
      decision: hedgeCoin >= cfg.minHlOrderCoin ? "normal_hedge" : "skip_min_order",
      reason: hedgeCoin >= cfg.minHlOrderCoin ? "same_side_or_flat_target" : "below_min_hl_order",
      executedHedgeUsd,
      reduceOnly,
      reverseEvidenceUsd,
      reverseConfirmed: false,
      reverseConsecutiveCount: 0,
      flatToleranceUsd,
      pmLinkage,
    };
  }
} else if (reverseEvidenceUsd < cfg.reverseHedgeBandUsd) {
  pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
    desiredSign: 0,
    desiredTargetHlUsd: targetHlUsd,
    evidenceUsd: reverseEvidenceUsd,
    consecutiveCount: 0,
    source: "inventory-sync",
    lastSeenTs: new Date(nowMs).toISOString(),
    lastDecision: "skip_reverse_band",
  });
  hedgeDecision = {
    decision: "skip_reverse_band",
    reason: "reverse_evidence_below_band",
    executedHedgeUsd: 0,
    reduceOnly: false,
    reverseEvidenceUsd,
    reverseConfirmed: false,
    reverseConsecutiveCount: 0,
    flatToleranceUsd,
    pmLinkage,
  };
} else {
  const reverseConsecutiveCount =
    pendingReverseHedge.desiredSign === targetHlSign
      ? pendingReverseHedge.consecutiveCount + 1
      : 1;
  const reverseConfirmed = reverseConsecutiveCount >= cfg.reverseConfirmCycles;
  pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
    desiredSign: targetHlSign,
    desiredTargetHlUsd: targetHlUsd,
    evidenceUsd: reverseEvidenceUsd,
    consecutiveCount: reverseConsecutiveCount,
    source: "inventory-sync",
    lastSeenTs: new Date(nowMs).toISOString(),
    lastDecision: reverseConfirmed ? "reverse_confirmed" : "reverse_pending",
  });

  if (!isNearFlat) {
    const executedHedgeUsd = -currentHlSign * Math.min(Math.abs(currentHlUsd), cfg.maxHedgeStepUsd);
    const { hedgeCoin, hedgeTrade: placedHedgeTrade } = await submitHedgeTrade(executedHedgeUsd, true);
    hedgeTrade = placedHedgeTrade;
    pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
      lastDecision: hedgeCoin >= cfg.minHlOrderCoin ? "flatten_only" : "skip_flatten_min_order",
    });
    hedgeDecision = {
      decision: hedgeCoin >= cfg.minHlOrderCoin ? "flatten_only" : "skip_flatten_min_order",
      reason: hedgeCoin >= cfg.minHlOrderCoin ? "reverse_signal_requires_flatten_first" : "below_min_hl_order",
      executedHedgeUsd,
      reduceOnly: true,
      reverseEvidenceUsd,
      reverseConfirmed,
      reverseConsecutiveCount,
      flatToleranceUsd,
      pmLinkage,
    };
  } else if (!reverseConfirmed) {
    pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
      lastDecision: "wait_reverse_confirmation",
    });
    hedgeDecision = {
      decision: "wait_reverse_confirmation",
      reason: "reverse_signal_not_persistent_yet",
      executedHedgeUsd: 0,
      reduceOnly: false,
      reverseEvidenceUsd,
      reverseConfirmed,
      reverseConsecutiveCount,
      flatToleranceUsd,
      pmLinkage,
    };
  } else if (Math.abs(driftUsd) > cfg.hedgeBandUsd) {
    const executedHedgeUsd = Math.sign(driftUsd) * Math.min(Math.abs(driftUsd), cfg.maxHedgeStepUsd);
    const { hedgeCoin, hedgeTrade: placedHedgeTrade } = await submitHedgeTrade(executedHedgeUsd, false);
    hedgeTrade = placedHedgeTrade;
    if (hedgeCoin >= cfg.minHlOrderCoin) {
      pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
        desiredSign: 0,
        desiredTargetHlUsd: 0,
        evidenceUsd: reverseEvidenceUsd,
        consecutiveCount: 0,
        source: "inventory-sync",
        lastSeenTs: new Date(nowMs).toISOString(),
        lastDecision: "open_confirmed_reverse",
      });
    } else {
      pendingReverseHedge = updatePendingReverseHedge(seriesRuntimeState, pendingReverseHedge, {
        lastDecision: "skip_min_order",
      });
    }
    hedgeDecision = {
      decision: hedgeCoin >= cfg.minHlOrderCoin ? "open_confirmed_reverse" : "skip_min_order",
      reason: hedgeCoin >= cfg.minHlOrderCoin ? "reverse_signal_confirmed_while_flat" : "below_min_hl_order",
      executedHedgeUsd,
      reduceOnly: false,
      reverseEvidenceUsd,
      reverseConfirmed,
      reverseConsecutiveCount,
      flatToleranceUsd,
      pmLinkage,
    };
  }
}

seriesRuntimeState.anchorPrice = anchorPrice;
seriesRuntimeState.anchorSource = anchorSource;
const persistedSyncRun = {
  ts: new Date(nowMs).toISOString(),
  marketId: series.marketId,
  targetHlUsd,
  currentHlUsd,
  driftUsd,
  effectiveHedgeEta,
  hedgeDecision,
};
state.hedges = asArray(state.hedges)
  .concat([persistedSyncRun])
  .slice(-HEDGE_HISTORY_LIMIT);
touchSeriesRuntimeState(seriesRuntimeState, nowMs);
applySeriesRuntimeProjection(state, series.marketId);
await saveState(state);

return {
  ok: true,
  action: cfg.liveExecution ? "inventory_sync_live" : "inventory_sync_plan",
  marketId: series.marketId,
  question: series.question,
  anchorReset,
  anchorPrice,
  anchorSource,
  openingReferenceMode,
  openingReferenceTs,
  timeRemainingSec,
  upShares,
  downShares,
  perShareDeltaUsd,
  netPmDeltaUsd,
  effectiveHedgeEta,
  targetHlUsd,
  currentHlUsd,
  driftUsd,
  hedgeDecision,
  pendingReverseHedge,
  pmCancelIds,
  pmCancelResult,
  hlCancelCount: hlCancelResults.length,
  hedgeTrade,
};
`;

export default {
  version: 1,
  id: "btc-5m-pm-hl-inventory-sync",
  name: "BTC 5m Polymarket x Hyperliquid inventory sync",
  description: "Reconciles actual Polymarket BTC 5-minute inventory against the Hyperliquid BTC perp hedge, and cancels stale open orders.",
  triggers: [
    { manual: true }
  ],
  inputs: [
    { name: "asset", type: "string", default: "BTC" },
    { name: "timeframe", type: "string", default: "5min" },
    { name: "selection", type: "string", default: "current" },
    { name: "liveExecution", type: "boolean", default: false },
    { name: "hedgeEta", type: "number", default: 0.35 },
    { name: "hedgeBandUsd", type: "number", default: 30 },
    { name: "reverseHedgeBandUsd", type: "number", default: 60 },
    { name: "reverseConfirmCycles", type: "number", default: 2 },
    { name: "flattenBeforeReverse", type: "boolean", default: true },
    { name: "maxGrossBtcDeltaUsd", type: "number", default: 200 },
    { name: "maxHedgeStepUsd", type: "number", default: 100 },
    { name: "maxPmOrderAgeSec", type: "number", default: 120 },
    { name: "cancelPmOrdersBeforeExpirySec", type: "number", default: 45 },
    { name: "maxHlLeverage", type: "number", default: 2 },
    { name: "hlMarketSlippage", type: "number", default: 0.0025 },
    { name: "minHlOrderCoin", type: "number", default: 0.001 },
    { name: "maxAnnualizedVol", type: "number", default: 1.5 },
  ],
  outputs: [
    { name: "action", value: "{{steps.sync_lane.result.result.action}}" },
    { name: "targetHlUsd", value: "{{steps.sync_lane.result.result.targetHlUsd}}" },
    { name: "currentHlUsd", value: "{{steps.sync_lane.result.result.currentHlUsd}}" },
    { name: "driftUsd", value: "{{steps.sync_lane.result.result.driftUsd}}" },
  ],
  output_mode: "inline",
  stateFiles: [
    "/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json"
  ],
  steps: [
    {
      id: "sync_lane",
      type: "ts",
      timeout: 120000,
      on_error: "fail",
      code: runCode,
    }
  ],
} as const;
