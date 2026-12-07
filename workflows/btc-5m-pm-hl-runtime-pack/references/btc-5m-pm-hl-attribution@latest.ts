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

const runCode = `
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
const ATTRIB_PATH = typeof workflowInput?.attributionPath === "string" && workflowInput.attributionPath.trim()
  ? workflowInput.attributionPath
  : STATE_DIR + "/btc-5m-pm-hl-attribution.json";
const cfg = {
  asset: "BTC",
  lookbackDays: 7,
  tradeLimit: 500,
  fillRateFloor: 0.10,
  avgEdgeFloor: 0.025,
  hedgeBandUsd: 30,
  maxHedgeBandHitRate: 0.40,
  ...workflowInput,
};
const pick = (...vals) => vals.find((v) => v !== undefined && v !== null);
const asArray = (v) => Array.isArray(v) ? v : (v == null ? [] : [v]);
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
const loadJson = async (path, fallback) => {
  try { return JSON.parse(await fs.promises.readFile(path, "utf8")); } catch { return fallback; }
};
const ensureDir = async (path) => {
  if (fs?.promises?.mkdir) {
    await fs.promises.mkdir(path, { recursive: true });
    return;
  }
  await exec("mkdir -p " + JSON.stringify(path));
};
const saveJson = async (path, data) => {
  await ensureDir(dirname(path));
  await fs.promises.writeFile(path, JSON.stringify(data, null, 2), "utf8");
};
const getTableRows = async (toolResult, sqlText) => {
  if (Array.isArray(toolResult)) return toolResult;
  if (Array.isArray(toolResult?.rows)) return toolResult.rows;
  if (toolResult?.table && typeof sql === "function") return await sql(sqlText.replace(/__TABLE__/g, toolResult.table));
  return [];
};
const countByKey = (rows, selectKey) => {
  const counts = {};
  for (const row of rows) {
    const key = String(selectKey(row) ?? "unknown");
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
};
const toText = (v) => typeof v === "string" ? v.trim() : "";
const lowerText = (v) => toText(v).toLowerCase();
const avgOrNull = (values) => values.length
  ? values.reduce((sum, value) => sum + value, 0) / values.length
  : null;
const uniqueValues = (values) =>
  Array.from(new Set(values.filter((value) => typeof value === "string" && value.length > 0)));
const extractClosedPositions = (raw) =>
  asArray(pick(raw?.closedPositions, raw?.data?.closedPositions, raw?.result?.closedPositions))
    .map((position) => {
      const closedAtMs = parseDateMs(pick(position?.closedAt, position?.timestamp, position?.endDate));
      return {
        marketId: String(pick(position?.marketId, position?.conditionId, position?.market_id, "") ?? ""),
        marketTitle: String(pick(position?.marketTitle, position?.title, position?.market_title, "") ?? ""),
        outcome: String(pick(position?.outcome, position?.positionOutcome, "") ?? ""),
        avgEntryPrice: toNum(pick(position?.avgEntryPrice, position?.avgPrice, position?.averagePrice)),
        exitPrice: toNum(pick(position?.exitPrice, position?.curPrice, position?.price)),
        totalShares: toNum(pick(position?.totalShares, position?.shares, position?.size)),
        costBasis: toNum(pick(position?.costBasis, position?.totalBought)),
        proceeds: toNum(pick(position?.proceeds, position?.totalSold, position?.currentValue)),
        realizedPnl: toNum(pick(position?.realizedPnl, position?.realized_pnl)) ?? 0,
        closedAt: closedAtMs != null ? new Date(closedAtMs).toISOString() : null,
        closedAtMs,
        polymarketUrl: pick(position?.polymarketUrl, position?.url) ?? null,
      };
    })
    .filter((position) => position.marketId || position.marketTitle);
const extractStrategyExecutions = (rows) =>
  rows
    .map((execution) => ({
      ts: typeof execution?.ts === "string" ? execution.ts : null,
      tsMs: parseDateMs(execution?.ts),
      marketId: String(execution?.marketId ?? ""),
      hedgeGroupId: String(execution?.hedgeGroupId ?? ""),
      question: String(execution?.question ?? execution?.marketQuestion ?? ""),
      chosenOutcome: String(execution?.chosenOutcome ?? execution?.outcome ?? ""),
      chosenEdge: toNum(execution?.chosenEdge),
      tradeStatus: String(execution?.tradeResult?.status ?? ""),
      fillState: String(execution?.tradeResult?.fillState ?? ""),
      classification: String(execution?.tradeResult?.classification ?? ""),
      filledShares: toNum(execution?.tradeResult?.filledShares) ?? 0,
      requestedShares: toNum(execution?.tradeResult?.requestedShares),
      remainingShares: toNum(execution?.tradeResult?.remainingShares),
      avgPrice: toNum(execution?.tradeResult?.avgPrice),
      markoutMidDeltaBps: toNum(execution?.tradeResult?.markoutMidDeltaBps),
      orderId: String(execution?.tradeResult?.orderId ?? ""),
    }))
    .filter((execution) => execution.filledShares > 0 && (execution.marketId || execution.question));
const matchClosedPositionToExecutions = (closedPosition, strategyExecutions) => {
  const sameMarket = strategyExecutions.filter((execution) =>
    closedPosition.marketId &&
    execution.marketId &&
    execution.marketId === closedPosition.marketId,
  );
  const exactMarketOutcome = sameMarket.filter((execution) =>
    execution.chosenOutcome &&
    closedPosition.outcome &&
    lowerText(execution.chosenOutcome) === lowerText(closedPosition.outcome),
  );
  if (exactMarketOutcome.length > 0) {
    return { matchedExecutions: exactMarketOutcome, matchConfidence: "market_and_outcome" };
  }
  if (sameMarket.length > 0 && uniqueValues(sameMarket.map((execution) => lowerText(execution.chosenOutcome))).length === 0) {
    return { matchedExecutions: sameMarket, matchConfidence: "market_only" };
  }

  const sameQuestion = strategyExecutions.filter((execution) =>
    execution.question &&
    closedPosition.marketTitle &&
    lowerText(execution.question) === lowerText(closedPosition.marketTitle),
  );
  const exactQuestionOutcome = sameQuestion.filter((execution) =>
    execution.chosenOutcome &&
    closedPosition.outcome &&
    lowerText(execution.chosenOutcome) === lowerText(closedPosition.outcome),
  );
  if (exactQuestionOutcome.length > 0) {
    return { matchedExecutions: exactQuestionOutcome, matchConfidence: "question_and_outcome" };
  }
  if (sameQuestion.length > 0 && uniqueValues(sameQuestion.map((execution) => lowerText(execution.chosenOutcome))).length === 0) {
    return { matchedExecutions: sameQuestion, matchConfidence: "question_only" };
  }

  return { matchedExecutions: [], matchConfidence: null };
};
const summarizeMatchedClosedPosition = (closedPosition, matchedExecutions, matchConfidence) => {
  const fillTimes = matchedExecutions
    .map((execution) => execution.tsMs)
    .filter((value) => value != null);
  const avgChosenEdge = avgOrNull(
    matchedExecutions
      .map((execution) => execution.chosenEdge)
      .filter((value) => value != null),
  );
  return {
    marketId: closedPosition.marketId,
    marketTitle: closedPosition.marketTitle || String(matchedExecutions[0]?.question ?? ""),
    outcome: closedPosition.outcome,
    realizedPnl: closedPosition.realizedPnl,
    costBasis: closedPosition.costBasis,
    proceeds: closedPosition.proceeds,
    totalShares: closedPosition.totalShares,
    avgEntryPrice: closedPosition.avgEntryPrice,
    exitPrice: closedPosition.exitPrice,
    closedAt: closedPosition.closedAt,
    strategyFillCount: matchedExecutions.length,
    strategyFilledShares: matchedExecutions.reduce((sum, execution) => sum + execution.filledShares, 0),
    avgChosenEdge,
    firstFillAt: fillTimes.length ? new Date(Math.min(...fillTimes)).toISOString() : null,
    lastFillAt: fillTimes.length ? new Date(Math.max(...fillTimes)).toISOString() : null,
    matchConfidence,
    polymarketUrl: closedPosition.polymarketUrl,
    closedAtMs: closedPosition.closedAtMs,
  };
};

const shared = await loadJson(STATE_PATH, { executions: [], hedges: [] });
const nowMs = Date.now();
const sinceMs = nowMs - (cfg.lookbackDays * 24 * 60 * 60 * 1000);
const requestedWindowStart = new Date(sinceMs).toISOString();
const requestedWindowEnd = new Date(nowMs).toISOString();
const execs = asArray(shared.executions).filter((x) => Date.parse(x?.ts ?? 0) >= sinceMs);
const hedges = asArray(shared.hedges).filter((x) => Date.parse(x?.ts ?? 0) >= sinceMs);

const attempted = execs.filter((x) => x?.tradeResult != null).length;
const immediateFills = execs.filter((x) => (toNum(x?.tradeResult?.filledShares) ?? 0) > 0).length;
const avgChosenEdge = execs.length ? execs.reduce((a, b) => a + (toNum(b?.chosenEdge) ?? 0), 0) / execs.length : 0;
const noTradeReasons = {};
for (const e of execs) {
  for (const r of asArray(e?.reasons)) noTradeReasons[r] = (noTradeReasons[r] ?? 0) + 1;
}
const hedgeBandHits = hedges.filter((x) => Math.abs(toNum(x?.driftUsd) ?? 0) > cfg.hedgeBandUsd).length;
const hedgeBandHitRate = hedges.length ? hedgeBandHits / hedges.length : 0;
const hedgeDecisionCounts = countByKey(hedges, (x) => x?.hedgeDecision?.decision);
const immediateHedgeDecisionCounts = countByKey(execs, (x) => x?.immediateHedgeDecision?.decision ?? "not_attempted");
const pmLifecycleStatusCounts = countByKey(execs, (x) => x?.tradeResult?.status ?? (x?.tradeResult ? "unknown" : "no_trade"));
const pmFillStateCounts = countByKey(execs, (x) => x?.tradeResult?.fillState ?? (x?.tradeResult ? "unknown" : "no_trade"));
const pmOrderClassificationCounts = countByKey(execs, (x) => x?.tradeResult?.classification ?? (x?.tradeResult ? "unknown" : "no_trade"));
const hedgeLinkModeCounts = countByKey(hedges, (x) => x?.hedgeDecision?.pmLinkage?.mode ?? "none");
const markoutValues = strategyExecutions
  .map((execution) => execution.markoutMidDeltaBps)
  .filter((value) => value != null);
const avgImmediateMarkoutBps = avgOrNull(markoutValues);
const adverseImmediateMarkoutCount = markoutValues.filter((value) => value <= -35).length;
const adverseImmediateMarkoutRate =
  markoutValues.length > 0 ? adverseImmediateMarkoutCount / markoutValues.length : null;

const hlTradesRaw = await callTool("fetchHyperliquidTrades", { coin: cfg.asset, limit: cfg.tradeLimit });
const hlTradeRows = await getTableRows(hlTradesRaw, "SELECT coin, realizedPnl, fee, timestamp FROM __TABLE__ ORDER BY timestamp DESC LIMIT 500");
const hlAssetRows = hlTradeRows.filter((r) => String(r?.coin ?? "").toUpperCase() === String(cfg.asset).toUpperCase());
const hlWindowRows = hlAssetRows.filter((r) => {
  const tradeMs = parseDateMs(r?.timestamp);
  return tradeMs != null && tradeMs >= sinceMs && tradeMs <= nowMs;
});
const hlRealizedPnl = hlWindowRows.reduce((a, b) => a + (toNum(b?.realizedPnl) ?? 0), 0);
const hlFees = hlWindowRows.reduce((a, b) => a + (toNum(b?.fee) ?? 0), 0);

const pmHistoryRaw = await callTool("getPolymarketOrderHistory", {
  tradesLimit: Math.max(1, Math.min(cfg.tradeLimit, 500)),
  closedPositionsLimit: Math.max(1, Math.min(cfg.tradeLimit, 100)),
  startDate: requestedWindowStart,
  endDate: requestedWindowEnd,
});
const pmSummary = pick(pmHistoryRaw?.summary, pmHistoryRaw?.data?.summary, pmHistoryRaw?.result?.summary, pmHistoryRaw?.metrics, pmHistoryRaw);
const pmMetadata = pick(pmHistoryRaw?.metadata, pmHistoryRaw?.data?.metadata, pmHistoryRaw?.result?.metadata);
const pmDateRange = pmMetadata?.dateRange ?? null;
const pmSummaryWindowStatus =
  pmSummary && typeof pmSummary === "object"
    ? (pmDateRange?.start || pmDateRange?.end
        ? "requested_window_applied_by_source"
        : "requested_window_unverified")
    : "unavailable";
const pmRealizedPnl = toNum(pick(pmSummary?.realizedPnl, pmSummary?.realized_pnl, pmSummary?.pnl));
const pmVolume = toNum(pick(pmSummary?.totalVolume, pmSummary?.total_volume, pmSummary?.volume));
const pmWinRate = toNum(pick(pmSummary?.winRate, pmSummary?.win_rate));
const pmClosedPositions = extractClosedPositions(pmHistoryRaw).filter((position) =>
  position.closedAtMs != null && position.closedAtMs >= sinceMs && position.closedAtMs <= nowMs,
);
const strategyExecutions = extractStrategyExecutions(execs);
const strategyResolvedPmMatches = pmClosedPositions
  .map((closedPosition) => {
    const match = matchClosedPositionToExecutions(closedPosition, strategyExecutions);
    if (match.matchedExecutions.length === 0 || !match.matchConfidence) return null;
    return summarizeMatchedClosedPosition(
      closedPosition,
      match.matchedExecutions,
      match.matchConfidence,
    );
  })
  .filter((position) => position != null);
const strategyResolvedPmMatched = [...strategyResolvedPmMatches].sort((a, b) =>
  (b.closedAtMs ?? 0) - (a.closedAtMs ?? 0),
);
const strategyResolvedPmLosses = strategyResolvedPmMatched.filter((position) => position.realizedPnl < 0);
const strategyResolvedPm = {
  scope: "strategy_matched_closed_positions",
  scopeNote:
    "Matches shared execution history to Polymarket closed positions by market and outcome when possible. Older shared-state rows can only fall back to market-only or question-only matching when outcome was not persisted.",
  strategyFillExecutions: strategyExecutions.length,
  closedPositionsInWindow: pmClosedPositions.length,
  matchedClosedPositions: strategyResolvedPmMatched.length,
  matchedLosses: strategyResolvedPmMatched.filter((position) => position.realizedPnl < 0).length,
  matchedWins: strategyResolvedPmMatched.filter((position) => position.realizedPnl > 0).length,
  matchedRealizedPnl: strategyResolvedPmMatched.reduce((sum, position) => sum + position.realizedPnl, 0),
  unmatchedClosedPositionsInWindow: Math.max(0, pmClosedPositions.length - strategyResolvedPmMatched.length),
  matchConfidenceCounts: countByKey(strategyResolvedPmMatched, (position) => position.matchConfidence),
};
const recentResolvedPmLosers = strategyResolvedPmLosses
  .sort((a, b) => (a.realizedPnl - b.realizedPnl) || ((b.closedAtMs ?? 0) - (a.closedAtMs ?? 0)))
  .slice(0, 5)
  .map(({ closedAtMs, ...position }) => position);

const recommendations = [];
if (attempted > 0 && immediateFills / attempted < cfg.fillRateFloor) {
  recommendations.push({ knob: "pmOrderUsd", action: "keep_small_or_smaller", why: "passive fills are scarce; do not size up yet" });
  recommendations.push({ knob: "minEdgePct", action: "raise_slightly", why: "if passive fills are scarce and edge quality is mediocre, demand more edge" });
}
if (avgChosenEdge < cfg.avgEdgeFloor) {
  recommendations.push({ knob: "minEdgePct", action: "raise_to_0.03_or_higher", why: "average selected edge is below the Sharpe-first floor" });
}
if (hedgeBandHitRate > cfg.maxHedgeBandHitRate) {
  recommendations.push({ knob: "hedgeBandUsd", action: "raise_modestly", why: "inventory-sync is firing too often; hedge too tightly is eating Sharpe" });
}
if ((hlFees ?? 0) > 0 && (hlRealizedPnl ?? 0) < 0) {
  recommendations.push({ knob: "hedgeEta", action: "trim_toward_0.30", why: "hedge sleeve is paying fees without clear realized benefit" });
}

const report = {
  ts: new Date().toISOString(),
  asset: cfg.asset,
  lookbackDays: cfg.lookbackDays,
  requestedWindowStart,
  requestedWindowEnd,
  executionEvents: execs.length,
  attemptedPlaces: attempted,
  immediateFills,
  immediateFillRate: attempted ? immediateFills / attempted : null,
  avgChosenEdge,
  noTradeReasons,
  hedgeSyncEvents: hedges.length,
  hedgeBandUsd: cfg.hedgeBandUsd,
  hedgeBandHits,
  hedgeBandHitRate,
  hedgeDecisionCounts,
  immediateHedgeDecisionCounts,
  pmLifecycleStatusCounts,
  pmFillStateCounts,
  pmOrderClassificationCounts,
  hedgeLinkModeCounts,
  avgImmediateMarkoutBps,
  adverseImmediateMarkoutCount,
  adverseImmediateMarkoutRate,
  pendingReverseHedge: shared?.pendingReverseHedge ?? null,
  hlTradesFetchedForAsset: hlAssetRows.length,
  hlTradesInWindow: hlWindowRows.length,
  hlRealizedPnl,
  hlFees,
  pmSummaryWindowStatus,
  pmRequestedWindow: {
    start: requestedWindowStart,
    end: requestedWindowEnd,
  },
  pmSourceWindow: pmDateRange,
  pmScope: "account_level",
  pmScopeNote: "Polymarket order history is wallet-wide for the requested dates and may include unrelated PM markets outside this strategy sleeve.",
  pmRealizedPnl,
  pmVolume,
  pmWinRate,
  pmClosedPositionsInWindow: pmClosedPositions.length,
  strategyResolvedPm,
  recentResolvedPmLosers,
  recommendations,
  notes: [
    "HL trades are filtered locally to the declared lookback window before attribution metrics are computed.",
    pmSummaryWindowStatus === "requested_window_applied_by_source"
      ? "Polymarket summary reflects the requested date window, but remains account-level rather than sleeve-specific."
      : "Polymarket summary source did not confirm the requested date window; treat PM metrics as account-level and potentially broader than the declared lookback.",
    strategyResolvedPm.matchedClosedPositions > 0
      ? "recentResolvedPmLosers is the strategy-matched PM loser view for this window. Unmatched closed positions remain wallet-level only."
      : strategyExecutions.length > 0
        ? "No strategy-matched closed PM positions were found in the requested window yet. recentResolvedPmLosers stays empty until positions resolve or the lookback expands."
        : "No filled PM executions were present in shared state for this window, so strategy-scoped PM loser anatomy is not yet available.",
  ],
  stance: "Do not auto-apply these knob changes. Review the notes, then update schedule inputs manually.",
};

await saveJson(ATTRIB_PATH, report);
return report;
`;

export default {
  version: 1,
  id: "btc-5m-pm-hl-attribution",
  name: "BTC 5m Polymarket x Hyperliquid attribution",
  description: "Daily review lane that summarizes placement quality, hedge behavior, and recent strategy-matched resolved PM losers without overstating full-sleeve attribution.",
  triggers: [
    { manual: true }
  ],
  inputs: [
    { name: "asset", type: "string", default: "BTC" },
    { name: "stateDir", type: "string", default: "/workspace/artifacts/crossover" },
    { name: "statePath", type: "string", default: "/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json" },
    { name: "attributionPath", type: "string", default: "/workspace/artifacts/crossover/btc-5m-pm-hl-attribution.json" },
    { name: "lookbackDays", type: "number", default: 7 },
    { name: "tradeLimit", type: "number", default: 500 },
    { name: "fillRateFloor", type: "number", default: 0.10 },
    { name: "avgEdgeFloor", type: "number", default: 0.025 },
    { name: "hedgeBandUsd", type: "number", default: 30 },
    { name: "maxHedgeBandHitRate", type: "number", default: 0.40 },
  ],
  outputs: [
    { name: "immediateFillRate", value: "{{steps.attribution_lane.result.result.immediateFillRate}}" },
    { name: "avgChosenEdge", value: "{{steps.attribution_lane.result.result.avgChosenEdge}}" },
    { name: "strategyResolvedPm", value: "{{steps.attribution_lane.result.result.strategyResolvedPm}}" },
    { name: "recentResolvedPmLosers", value: "{{steps.attribution_lane.result.result.recentResolvedPmLosers}}" },
    { name: "recommendations", value: "{{steps.attribution_lane.result.result.recommendations}}" },
  ],
  output_mode: "inline",
  stateFiles: [
    "/workspace/artifacts/crossover/btc-5m-pm-hl-shared.json",
    "/workspace/artifacts/crossover/btc-5m-pm-hl-attribution.json"
  ],
  steps: [
    {
      id: "attribution_lane",
      type: "ts",
      timeout: 120000,
      on_error: "fail",
      code: runCode,
    }
  ],
} as const;
