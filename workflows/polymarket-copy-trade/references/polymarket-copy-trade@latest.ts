import defineWorkflow from "/runtime/tools/workflow/defineWorkflow";

const workflowId = "polymarket-copy-trade";
const stateFile = "/workspace/outputs/polymarket_copy_trade_state.json";

export default defineWorkflow({
  version: 1,
  id: workflowId,
  name: "Copy Trade Example",
  description:
    "Bootstrap a Gravia webhook watcher and derive conservative follower trade plans from live Gravia payloads.",
  triggers: [{ manual: true }],
  output_mode: "inline",
  stateFiles: [stateFile],
  inputs: [
    {
      name: "createScheduledPrompt",
      type: "boolean",
      default: false,
      description:
        "Bootstrap only: create the Gravia conditional schedule that targets this workflow.",
    },
    {
      name: "walletAddresses",
      type: "json",
      default: [],
      description: "Tracked source wallets used when bootstrap mode provisions the Gravia watcher.",
    },
    {
      name: "stateNamespace",
      type: "string",
      default: "",
      description:
        "Optional strategy namespace for isolating mirror state. When omitted, bootstrap derives one from the static strategy inputs.",
    },
    {
      name: "walletAllowlist",
      type: "json",
      default: [],
      description:
        "Optional runtime allowlist for observed Gravia trader wallets. Defaults to walletAddresses when omitted.",
    },
    {
      name: "walletBlocklist",
      type: "json",
      default: [],
      description: "Optional runtime denylist for observed Gravia trader wallets.",
    },
    {
      name: "allowedTradeEvents",
      type: "json",
      default: ["trader_new_trade"],
      description: "Runtime trade-intent event types this workflow may mirror.",
    },
    {
      name: "dryRun",
      type: "boolean",
      default: true,
      description: "When true, derive and return a follower plan without placing a live trade.",
    },
    {
      name: "marketAllowlist",
      type: "json",
      default: [],
      description: "Optional allowlist of market slugs, event slugs, or condition IDs.",
    },
    {
      name: "marketBlocklist",
      type: "json",
      default: [],
      description: "Optional blocklist of market slugs, event slugs, or condition IDs.",
    },
    {
      name: "allowedSides",
      type: "json",
      default: ["buy"],
      description: "Which observed source trade sides may be mirrored.",
    },
    {
      name: "sizingMode",
      type: "string",
      default: "fixed_usd",
      description: "Supported values: fixed_usd or source_notional_fraction.",
    },
    {
      name: "fixedUsd",
      type: "number",
      default: 25,
      description: "Follower notional when sizingMode is fixed_usd.",
    },
    {
      name: "sourceNotionalFraction",
      type: "number",
      default: 0.1,
      description: "Follower notional fraction when sizingMode is source_notional_fraction.",
    },
    {
      name: "maxNotionalUsd",
      type: "number",
      default: 50,
      description: "Safety cap for any derived or live follower notional.",
    },
    {
      name: "maxSlippage",
      type: "number",
      default: 0.03,
      description: "Maximum slippage tolerated for live orders. Defaults to 0.03.",
    },
    {
      name: "minProbability",
      type: "number",
      description: "Optional minimum probability guardrail.",
    },
    {
      name: "maxProbability",
      type: "number",
      description: "Optional maximum probability guardrail.",
    },
    {
      name: "skipIfMissingNotional",
      type: "boolean",
      default: true,
      description:
        "Skip instead of guessing when proportional sizing needs a source notional that is missing.",
    },
    {
      name: "placeOrders",
      type: "boolean",
      default: false,
      description: "Explicit live execution flag. dryRun still wins when both are true.",
    },
  ],
  steps: [
    {
      id: "bootstrap_or_validate",
      type: "ts",
      allow: ["createScheduledPrompt"],
      code: `
const result = await (async () => {
const supportedEvents = ["trader_new_trade"];
const defaultAllowedTradeEvents = ["trader_new_trade"];

const asRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : {};

const asString = (value) => (typeof value === "string" ? value.trim() : "");

const readNestedString = (record, path) => {
  const segments = Array.isArray(path)
    ? path
    : String(path)
        .split(".")
        .filter((segment) => segment.length > 0);
  let current = record;

  for (const segment of segments) {
    if (!(typeof current === "object" && current !== null && !Array.isArray(current))) {
      return "";
    }
    current = current[segment];
  }

  return asString(current);
};

const asBoolean = (value, fallback) => {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
};

const asNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const asStringArray = (value) =>
  Array.isArray(value)
    ? Array.from(
        new Set(
          value
            .map((item) => asString(item).toLowerCase())
            .filter((item) => item.length > 0),
        ),
      )
    : [];

const normalizeAllowedSides = (value) => {
  const sides = Array.isArray(value)
    ? value
        .map((item) => asString(item).toLowerCase())
        .filter((item) => item === "buy" || item === "sell")
    : [];

  return sides.length > 0 ? Array.from(new Set(sides)) : ["buy"];
};

const normalizeAllowedTradeEvents = (value) => {
  const events = Array.isArray(value)
    ? value
        .map((item) => asString(item))
        .filter((item) => supportedEvents.includes(item))
    : [];

  return events.length > 0
    ? Array.from(new Set(events))
    : [...defaultAllowedTradeEvents];
};

const stableSerialize = (value) => {
  if (Array.isArray(value)) {
    return "[" + value.map((item) => stableSerialize(item)).join(",") + "]";
  }

  if (typeof value === "object" && value !== null) {
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + stableSerialize(value[key]))
        .join(",") +
      "}"
    );
  }

  return JSON.stringify(value);
};

const hashString = (value) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

const rawInputs = asRecord(inputs);
const walletAddresses = asStringArray(rawInputs.walletAddresses);
const configuredWalletAllowlist = asStringArray(rawInputs.walletAllowlist);
const strategyConfig = {
  createScheduledPrompt: asBoolean(rawInputs.createScheduledPrompt, false),
  walletAddresses,
  stateNamespace: asString(rawInputs.stateNamespace),
  walletAllowlist:
    configuredWalletAllowlist.length > 0
      ? configuredWalletAllowlist
      : walletAddresses,
  walletBlocklist: asStringArray(rawInputs.walletBlocklist),
  allowedTradeEvents: normalizeAllowedTradeEvents(rawInputs.allowedTradeEvents),
  dryRun: asBoolean(rawInputs.dryRun, true),
  marketAllowlist: asStringArray(rawInputs.marketAllowlist),
  marketBlocklist: asStringArray(rawInputs.marketBlocklist),
  allowedSides: normalizeAllowedSides(rawInputs.allowedSides),
  sizingMode: asString(rawInputs.sizingMode) || "fixed_usd",
  fixedUsd: asNumber(rawInputs.fixedUsd),
  sourceNotionalFraction: asNumber(rawInputs.sourceNotionalFraction),
  maxNotionalUsd: asNumber(rawInputs.maxNotionalUsd),
  maxSlippage: asNumber(rawInputs.maxSlippage) ?? 0.03,
  minProbability: asNumber(rawInputs.minProbability),
  maxProbability: asNumber(rawInputs.maxProbability),
  skipIfMissingNotional: asBoolean(rawInputs.skipIfMissingNotional, true),
  placeOrders: asBoolean(rawInputs.placeOrders, false),
};

const derivedStateNamespace =
  strategyConfig.stateNamespace ||
  "strategy_" +
    hashString(
      stableSerialize({
        walletAllowlist: strategyConfig.walletAllowlist,
        walletBlocklist: strategyConfig.walletBlocklist,
        allowedTradeEvents: strategyConfig.allowedTradeEvents,
        marketAllowlist: strategyConfig.marketAllowlist,
        marketBlocklist: strategyConfig.marketBlocklist,
        allowedSides: strategyConfig.allowedSides,
        sizingMode: strategyConfig.sizingMode,
        fixedUsd: strategyConfig.fixedUsd,
        sourceNotionalFraction: strategyConfig.sourceNotionalFraction,
        maxNotionalUsd: strategyConfig.maxNotionalUsd,
        maxSlippage: strategyConfig.maxSlippage,
        minProbability: strategyConfig.minProbability,
        maxProbability: strategyConfig.maxProbability,
        skipIfMissingNotional: strategyConfig.skipIfMissingNotional,
        placeOrders: strategyConfig.placeOrders,
      }),
    );

strategyConfig.stateNamespace = derivedStateNamespace;

const validationErrors = [];

if (
  strategyConfig.sizingMode !== "fixed_usd" &&
  strategyConfig.sizingMode !== "source_notional_fraction"
) {
  validationErrors.push("sizingMode must be fixed_usd or source_notional_fraction");
}

if (
  strategyConfig.sizingMode === "fixed_usd" &&
  !(typeof strategyConfig.fixedUsd === "number" && strategyConfig.fixedUsd > 0)
) {
  validationErrors.push("fixedUsd must be greater than zero when sizingMode is fixed_usd");
}

if (strategyConfig.sizingMode === "source_notional_fraction") {
  if (
    !(
      typeof strategyConfig.sourceNotionalFraction === "number" &&
      strategyConfig.sourceNotionalFraction > 0 &&
      strategyConfig.sourceNotionalFraction <= 1
    )
  ) {
    validationErrors.push(
      "sourceNotionalFraction must be between 0 and 1 when sizingMode is source_notional_fraction",
    );
  }
}

if (
  strategyConfig.maxNotionalUsd !== null &&
  !(strategyConfig.maxNotionalUsd > 0)
) {
  validationErrors.push("maxNotionalUsd must be greater than zero when provided");
}

if (
  !(
    typeof strategyConfig.maxSlippage === "number" &&
    strategyConfig.maxSlippage > 0 &&
    strategyConfig.maxSlippage <= 0.25
  )
) {
  validationErrors.push("maxSlippage must be greater than zero and at most 0.25");
}

if (
  strategyConfig.placeOrders &&
  !(typeof strategyConfig.maxNotionalUsd === "number" && strategyConfig.maxNotionalUsd > 0)
) {
  validationErrors.push("placeOrders requires an explicit positive maxNotionalUsd cap");
}

if (
  strategyConfig.minProbability !== null &&
  strategyConfig.maxProbability !== null &&
  strategyConfig.minProbability > strategyConfig.maxProbability
) {
  validationErrors.push("minProbability cannot exceed maxProbability");
}

if (
  strategyConfig.createScheduledPrompt &&
  strategyConfig.walletAddresses.length === 0
) {
  validationErrors.push(
    "walletAddresses must be provided when createScheduledPrompt is true",
  );
}

const triggerPayload =
  typeof trigger === "object" &&
  trigger !== null &&
  typeof trigger.payload === "object" &&
  trigger.payload !== null
    ? trigger.payload
    : null;
const mode = triggerPayload === null ? "bootstrap" : "webhook";

if (validationErrors.length > 0) {
  return {
    ok: false,
    skipped: true,
    mode,
    reason: "invalid_static_inputs",
    validationErrors,
    strategyConfig,
    wouldExecute: false,
  };
}

if (mode === "bootstrap") {
  if (!strategyConfig.createScheduledPrompt) {
    return {
      ok: true,
      skipped: true,
      mode,
      reason: "bootstrap_noop",
      setupSemantics: "one_shot_non_idempotent",
      strategyConfig,
      supportedEvents,
      wouldExecute: false,
    };
  }

  const persistedInputs = {
    ...strategyConfig,
    createScheduledPrompt: false,
  };

  const scheduleResult = await callTool("createScheduledPrompt", {
    name: "Copy Trade Watcher",
    target: {
      kind: "workflow",
      workflowId: "polymarket-copy-trade",
      revision: "latest",
      inputs: persistedInputs,
    },
    trigger: {
      type: "conditional",
      condition: {
        provider: "gravia",
        condition: {
          event: "trader_new_trade",
          filters: {
            wallet_addresses: strategyConfig.walletAddresses,
          },
        },
      },
    },
    ttl: {
      maxExecutions: 50,
    },
    metadata: {
      agent: {
        name: "predictions",
        strategy: "fixed",
      },
    },
  });

  const createdSchedule = Boolean(
    (typeof scheduleResult === "object" &&
      scheduleResult !== null &&
      "success" in scheduleResult &&
      scheduleResult.success !== false) ||
      (typeof scheduleResult === "object" &&
        scheduleResult !== null &&
        "id" in scheduleResult),
  );

  return {
    ok: createdSchedule,
    skipped: !createdSchedule,
    mode,
    reason: createdSchedule ? null : "schedule_creation_failed",
    setupSemantics: "one_shot_non_idempotent",
    strategyConfig,
    persistedInputs,
    supportedEvents,
    createdSchedule,
    scheduleResult,
    wouldExecute: false,
  };
}

return {
  ok: true,
  skipped: false,
  mode,
  strategyConfig,
  supportedEvents,
  triggerPayload,
  wouldExecute: strategyConfig.placeOrders && !strategyConfig.dryRun,
};

})();

export default result;
`,
    },
    {
      id: "extract_trigger_trade",
      type: "ts",
      depends_on: ["bootstrap_or_validate"],
      code: `
const result = await (async () => {
const unwrapStepResult = (value) => {
  let current = value;
  for (let i = 0; i < 4; i += 1) {
    if (!(typeof current === "object" && current !== null && "result" in current)) {
      break;
    }
    const next = current.result;
    if (next === undefined) {
      break;
    }
    current = next;
  }
  return current;
};

const bootstrap = unwrapStepResult(steps.bootstrap_or_validate?.result);

if (!bootstrap?.ok || bootstrap?.mode === "bootstrap") {
  return bootstrap;
}

const asRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : {};

const asString = (value) => (typeof value === "string" ? value.trim() : "");

const readNestedString = (record, path) => {
  const segments = Array.isArray(path)
    ? path
    : String(path)
        .split(".")
        .filter((segment) => segment.length > 0);
  let current = record;

  for (const segment of segments) {
    if (!(typeof current === "object" && current !== null && !Array.isArray(current))) {
      return "";
    }
    current = current[segment];
  }

  return asString(current);
};

const asNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const normalizeSide = (value) => {
  const normalized = asString(value).toLowerCase();
  return normalized === "buy" || normalized === "sell" ? normalized : "";
};

const asEpochMs = (value) => {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return value > 1_000_000_000_000 ? value : value * 1000;
  }

  const asNumeric = asNumber(value);
  if (typeof asNumeric === "number" && asNumeric > 0) {
    return asNumeric > 1_000_000_000_000 ? asNumeric : asNumeric * 1000;
  }

  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
};

const firstNonEmpty = (...values) =>
  values.find((value) => asString(value).length > 0) ?? "";

const triggerPayload = asRecord(bootstrap.triggerPayload);
const provider = asString(triggerPayload.provider).toLowerCase();
const eventType = asString(triggerPayload.eventType);
const data = asRecord(triggerPayload.data);

if (provider !== "gravia") {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "unsupported_provider",
    provider,
    strategyConfig: bootstrap.strategyConfig,
  };
}

if (!bootstrap.supportedEvents.includes(eventType)) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "unsupported_event_type",
    eventType,
    strategyConfig: bootstrap.strategyConfig,
  };
}

const allowedTradeEvents = Array.isArray(bootstrap.strategyConfig?.allowedTradeEvents)
  ? bootstrap.strategyConfig.allowedTradeEvents
  : ["trader_new_trade"];

if (!allowedTradeEvents.includes(eventType)) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "event_not_enabled_for_strategy",
    eventType,
    strategyConfig: bootstrap.strategyConfig,
  };
}

const rawProbability = asNumber(
  data.probability ?? data.price ?? data.prob ?? null,
);
const observedTrade = {
  traderWallet:
    readNestedString(data, "trader.address") ||
    asString(data.trader) ||
    asString(data.wallet_address) ||
    asString(data.walletAddress),
  side: normalizeSide(data.side),
  conditionId: asString(data.condition_id) || asString(data.conditionId),
  eventSlug:
    asString(data.event_slug) ||
    asString(data.eventSlug) ||
    asString(data.slug) ||
    asString(data.market_slug) ||
    asString(data.marketSlug),
  marketSlug:
    asString(data.slug) ||
    asString(data.market_slug) ||
    asString(data.marketSlug),
  positionId: asString(data.position_id) || asString(data.positionId),
  sourceShares:
    asNumber(data.shares_amount) ??
    asNumber(data.sharesAmount) ??
    asNumber(data.shares) ??
    asNumber(data.size),
  sourceNotionalUsd:
    asNumber(data.usd_amount) ??
    asNumber(data.amount_usd) ??
    asNumber(data.trade_amount_usd) ??
    asNumber(data.notional_usd),
  probability:
    typeof rawProbability === "number" && rawProbability >= 0 && rawProbability <= 1
      ? rawProbability
      : null,
  rawProbability,
  outcome:
    asString(data.outcome) ||
    asString(data.position) ||
    asString(data.outcome_name) ||
    asString(data.position_name),
  outcomeIndex: (() => {
    const parsed = asNumber(data.outcome_index ?? data.outcomeIndex ?? null);
    return typeof parsed === "number" && Number.isInteger(parsed) && parsed >= 0
      ? parsed
      : null;
  })(),
  eventType,
};

const confirmedAtMs = asEpochMs(data.confirmed_at ?? data.confirmedAt ?? null);
const publishedAtMs = asEpochMs(triggerPayload.publishedAt ?? null);
const receivedAtMs = asEpochMs(triggerPayload.receivedAt ?? null);
const orderingValue = confirmedAtMs ?? publishedAtMs ?? receivedAtMs;
const orderingSource =
  typeof confirmedAtMs === "number"
    ? "confirmed_at"
    : typeof publishedAtMs === "number"
      ? "publishedAt"
      : typeof receivedAtMs === "number"
        ? "receivedAt"
        : null;

const eventFingerprint = [
  provider,
  eventType,
  readNestedString(data, "trader.address") || asString(data.trader),
  normalizeSide(data.side),
  asString(data.condition_id) ||
    asString(data.conditionId) ||
    asString(data.slug) ||
    asString(data.market_slug),
  asString(data.position_id) || asString(data.positionId) || asString(data.outcome),
  asString(data.trade_id) || asString(data.tradeId) || asString(data.id) || asString(data.hash),
  String(asNumber(data.shares_amount ?? data.shares ?? data.size) ?? ""),
  String(
    asNumber(
      data.usd_amount ?? data.amount_usd ?? data.trade_amount_usd ?? data.notional_usd,
    ) ?? "",
  ),
  String(orderingValue ?? ""),
].join("::");

const sourceEvent = {
  provider,
  webhookId: asString(triggerPayload.webhookId),
  eventType,
  deduplicationId: asString(triggerPayload.deduplicationId),
  tradeId: asString(data.trade_id) || asString(data.tradeId) || asString(data.id),
  txHash: asString(data.hash),
  publishedAt: asString(triggerPayload.publishedAt) || null,
  receivedAt: asString(triggerPayload.receivedAt) || null,
  confirmedAt:
    asString(data.confirmed_at) ||
    asString(data.confirmedAt) ||
    (typeof confirmedAtMs === "number" ? new Date(confirmedAtMs).toISOString() : null),
  orderingValue,
  orderingSource,
  eventId: firstNonEmpty(
    asString(triggerPayload.deduplicationId),
    asString(data.trade_id),
    asString(data.tradeId),
    asString(data.hash),
    eventFingerprint,
  ),
};

const missingFields = [];

if (!observedTrade.traderWallet) missingFields.push("trader wallet");
if (!observedTrade.side) missingFields.push("side");
if (!observedTrade.conditionId && !observedTrade.marketSlug) {
  missingFields.push("condition id or market slug");
}

if (missingFields.length > 0) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "missing_trade_fields",
    missingFields,
    observedTrade,
    strategyConfig: bootstrap.strategyConfig,
  };
}

return {
  ok: true,
  skipped: false,
  mode: "webhook",
  provider,
  eventType,
  strategyConfig: bootstrap.strategyConfig,
  observedTrade,
  sourceEvent,
  sourcePayloadKeys: Object.keys(data),
};

})();

export default result;
`,
    },
    {
      id: "resolve_target_market",
      type: "ts",
      allow: ["resolvePredictionMarketExact"],
      depends_on: ["extract_trigger_trade"],
      code: `
const result = await (async () => {
const unwrapStepResult = (value) => {
  let current = value;
  for (let i = 0; i < 4; i += 1) {
    if (!(typeof current === "object" && current !== null && "result" in current)) {
      break;
    }
    const next = current.result;
    if (next === undefined) {
      break;
    }
    current = next;
  }
  return current;
};

const extraction = unwrapStepResult(steps.extract_trigger_trade?.result);

if (!extraction?.ok || extraction?.skipped || extraction?.mode === "bootstrap") {
  return extraction;
}

const asRecord = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : {};

const asArray = (value) => (Array.isArray(value) ? value : []);

const asString = (value) => (typeof value === "string" ? value.trim() : "");

const asNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const normalizeMarkets = (result) => {
  const record = asRecord(result);
  const directMarkets = asArray(record.markets);
  const eventMarkets = asArray(record.events).flatMap((event) =>
    asArray(asRecord(event).markets),
  );
  return [...directMarkets, ...eventMarkets]
    .map((item) => asRecord(item))
    .filter((item) => Object.keys(item).length > 0);
};

const observedTrade = extraction.observedTrade;
if (!observedTrade || typeof observedTrade !== "object") {
  return {
    ok: false,
    skipped: true,
    mode: "webhook",
    reason: "missing_observed_trade",
    extraction,
  };
}
const exactResolution = await callTool("resolvePredictionMarketExact", {
  identifiers: {
    ...(observedTrade.marketSlug
      ? { marketSlug: observedTrade.marketSlug }
      : {}),
    ...(observedTrade.conditionId
      ? { conditionId: observedTrade.conditionId }
      : {}),
    ...(observedTrade.positionId
      ? { positionId: observedTrade.positionId }
      : {}),
  },
  ...(observedTrade.outcome || typeof observedTrade.outcomeIndex === "number"
    ? {
        selectors: {
          ...(observedTrade.outcome
            ? { outcome: observedTrade.outcome }
            : {}),
          ...(typeof observedTrade.outcomeIndex === "number"
            ? { outcomeIndex: observedTrade.outcomeIndex }
            : {}),
        },
      }
    : {}),
  options: { activeOnly: true },
});

const exactResolutionRecord = asRecord(exactResolution);
const resolutionType = asString(exactResolutionRecord.type);
const exactError = asRecord(exactResolutionRecord.error);
const exactErrorCode = asString(exactError.code);

if (resolutionType !== "PREDICTION_MARKET_EXACT_SUCCESS") {
  const reason =
    exactErrorCode === "POLYMARKET_EXACT_IDENTIFIER_REQUIRED"
      ? "missing_exact_market_key"
      : exactErrorCode === "POLYMARKET_INVALID_TOKEN"
        ? "position_token_mismatch"
        : exactErrorCode === "POLYMARKET_INVALID_OUTCOME"
          ? "outcome_not_found"
          : exactErrorCode === "POLYMARKET_MARKET_CLOSED"
            ? "market_not_active"
            : exactErrorCode === "POLYMARKET_MARKET_NOT_FOUND" ||
                exactErrorCode === "POLYMARKET_EXACT_IDENTIFIER_CONFLICT"
              ? "exact_market_not_found"
              : "exact_market_lookup_failed";

  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason,
    observedTrade,
    strategyConfig: extraction.strategyConfig,
    exactResolution,
  };
}

const selectedMarket = asRecord(exactResolutionRecord.resolvedMarket);
const outcomes = asArray(selectedMarket.availableOutcomes).map((item) =>
  asRecord(item),
);
const outcomeNames = outcomes.map((outcome) => asString(outcome.name));
  const selectedOutcome = asRecord(exactResolutionRecord.resolvedOutcome);

if (Object.keys(selectedOutcome).length === 0) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "outcome_not_found",
    observedTrade,
    strategyConfig: extraction.strategyConfig,
    exactResolution,
    outcomeIndexTried: observedTrade.outcomeIndex,
    outcomeCandidatesTried: [observedTrade.outcome],
    availableOutcomes: outcomeNames,
  };
}

const currentPrice =
  asNumber(selectedOutcome.price) ??
  (typeof observedTrade.probability === "number" ? observedTrade.probability : null);

  return {
    ok: true,
    skipped: false,
    mode: "webhook",
    strategyConfig: extraction.strategyConfig,
    observedTrade,
    sourceEvent: extraction.sourceEvent,
    exactResolution,
    resolvedMarket: {
      marketId:
        asString(selectedMarket.marketId) ||
        asString(selectedMarket.slug) ||
        observedTrade.conditionId,
      conditionId:
        asString(selectedMarket.conditionId) || observedTrade.conditionId,
      slug: asString(selectedMarket.slug) || observedTrade.marketSlug,
      eventSlug: asString(selectedMarket.eventSlug) || observedTrade.eventSlug,
      minOrderSize: asNumber(
        selectedMarket.minOrderSize ?? selectedMarket.min_order_size ?? null,
      ),
      question:
        asString(selectedMarket.question) ||
        "Copy trade target",
      outcome: asString(selectedOutcome.name),
      outcomeIndex: asNumber(selectedOutcome.index),
    tokenId: asString(selectedOutcome.tokenId) || observedTrade.positionId,
    currentPrice,
    availableOutcomes: outcomes.map((outcome) => ({
      name: asString(outcome.name),
      price: asNumber(outcome.price),
    })),
  },
};

})();

export default result;
`,
    },
    {
      id: "plan_or_execute_trade",
      type: "ts",
      allow: ["getPolymarketPositions", "getPredictionOrderbook", "tradePredictionMarket"],
      depends_on: ["resolve_target_market"],
      code: `
const result = await (async () => {
const STATE_FILE = "/workspace/outputs/polymarket_copy_trade_state.json";
const STATE_VERSION = 3;
const EPSILON = 0.000001;
const DEFAULT_MAX_SLIPPAGE = 0.03;
const EVENT_HISTORY_LIMIT = 20;

const unwrapStepResult = (value) => {
  let current = value;
  for (let i = 0; i < 4; i += 1) {
    if (!(typeof current === "object" && current !== null && "result" in current)) {
      break;
    }
    const next = current.result;
    if (next === undefined) {
      break;
    }
    current = next;
  }
  return current;
};

const resolution = unwrapStepResult(steps.resolve_target_market?.result);

if (!resolution?.ok || resolution?.skipped || resolution?.mode === "bootstrap") {
  return resolution;
}

const asString = (value) => (typeof value === "string" ? value.trim() : "");

const asNumber = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const lower = (value) => asString(value).toLowerCase();

const asArray = (value) => (Array.isArray(value) ? value : []);

const roundUsd = (value) => Number(value.toFixed(2));

const roundShares = (value) => Number(Math.max(value, 0).toFixed(6));

const estimateBuySharesForSpend = (amountUsd, bestAsk, maxSlippage) => {
  if (
    !(
      typeof amountUsd === "number" &&
      amountUsd > 0 &&
      typeof bestAsk === "number" &&
      bestAsk > 0
    )
  ) {
    return null;
  }

  const worstPrice = bestAsk * (1 + maxSlippage);
  return worstPrice > 0 ? roundShares(amountUsd / worstPrice) : null;
};

const matchesMarketSelector = (selectors, market) => {
  const normalizedSelectors = selectors.map((item) => lower(item));
  const candidates = [
    lower(market.slug),
    lower(market.eventSlug),
    lower(market.conditionId),
  ].filter((item) => item.length > 0);
  return normalizedSelectors.some((selector) => candidates.includes(selector));
};

const defaultMirrorState = () => ({
  version: STATE_VERSION,
  updatedAt: null,
  positions: {},
  eventHistory: {},
  strategyEventHistory: {},
});

const readMirrorState = async () => {
  try {
    const raw = await fs.promises.readFile(STATE_FILE, "utf-8");
    if (typeof raw !== "string" || raw.trim().length === 0) {
      return {
        ok: true,
        state: defaultMirrorState(),
      };
    }

    const parsed = JSON.parse(raw);
    const positions =
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof parsed.positions === "object" &&
      parsed.positions !== null &&
      !Array.isArray(parsed.positions)
        ? parsed.positions
        : {};
    const eventHistory =
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof parsed.eventHistory === "object" &&
      parsed.eventHistory !== null &&
      !Array.isArray(parsed.eventHistory)
        ? parsed.eventHistory
        : {};
    const strategyEventHistory =
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof parsed.strategyEventHistory === "object" &&
      parsed.strategyEventHistory !== null &&
      !Array.isArray(parsed.strategyEventHistory)
        ? parsed.strategyEventHistory
        : {};

    return {
      ok: true,
      state: {
        version: STATE_VERSION,
        updatedAt:
          typeof parsed === "object" && parsed !== null
            ? asString(parsed.updatedAt) || null
            : null,
        positions,
        eventHistory,
        strategyEventHistory,
      },
    };
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "ENOENT"
    ) {
      return {
        ok: true,
        state: defaultMirrorState(),
      };
    }

    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

const writeMirrorState = async (state) => {
  const nextState = {
    version: STATE_VERSION,
    updatedAt: new Date().toISOString(),
    positions:
      typeof state?.positions === "object" &&
      state.positions !== null &&
      !Array.isArray(state.positions)
        ? state.positions
        : {},
    eventHistory:
      typeof state?.eventHistory === "object" &&
      state.eventHistory !== null &&
      !Array.isArray(state.eventHistory)
        ? state.eventHistory
        : {},
    strategyEventHistory:
      typeof state?.strategyEventHistory === "object" &&
      state.strategyEventHistory !== null &&
      !Array.isArray(state.strategyEventHistory)
        ? state.strategyEventHistory
        : {},
  };

  await fs.promises.writeFile(
    STATE_FILE,
    JSON.stringify(nextState, null, 2),
  );

  return nextState;
};

const normalizeEventId = (value) => lower(value);

const getMirrorKey = (stateNamespace, trade, market) =>
  [
    lower(stateNamespace || "default"),
    lower(trade.traderWallet),
    lower(market.tokenId || market.conditionId),
    lower(market.outcome),
  ].join("::");

const getLegacyMirrorKey = (trade, market) =>
  [
    lower(trade.traderWallet),
    lower(market.tokenId || market.conditionId),
    lower(market.outcome),
  ].join("::");

const getMirrorKeys = (stateNamespace, trade, market) => {
  const mirrorKey = getMirrorKey(stateNamespace, trade, market);
  const legacyMirrorKey = getLegacyMirrorKey(trade, market);
  return mirrorKey === legacyMirrorKey
    ? [mirrorKey]
    : [mirrorKey, legacyMirrorKey];
};

const findMirrorRecord = (records, mirrorKeys) => {
  if (!(typeof records === "object" && records !== null && !Array.isArray(records))) {
    return null;
  }

  for (const mirrorKey of mirrorKeys) {
    if (!(mirrorKey in records)) {
      continue;
    }

    const candidate = records[mirrorKey];
    if (typeof candidate === "object" && candidate !== null && !Array.isArray(candidate)) {
      return {
        mirrorKey,
        record: candidate,
      };
    }
  }

  return null;
};

const getMirrorEntry = (state, mirrorKeys) =>
  findMirrorRecord(state?.positions, mirrorKeys)?.record ?? null;

const getMirrorHistory = (state, mirrorKeys) => {
  const record = findMirrorRecord(state?.eventHistory, mirrorKeys)?.record ?? {};

  return {
    recentEventIds: asArray(record.recentEventIds)
      .map((value) => normalizeEventId(value))
      .filter((value) => value.length > 0),
    lastAppliedEvent:
      typeof record.lastAppliedEvent === "object" &&
      record.lastAppliedEvent !== null &&
      !Array.isArray(record.lastAppliedEvent)
        ? record.lastAppliedEvent
        : null,
  };
};

const getStrategyEventHistory = (state, stateNamespace) => {
  const candidate =
    typeof state?.strategyEventHistory === "object" &&
    state.strategyEventHistory !== null &&
    stateNamespace in state.strategyEventHistory
      ? state.strategyEventHistory[stateNamespace]
      : null;

  const record =
    typeof candidate === "object" && candidate !== null && !Array.isArray(candidate)
      ? candidate
      : {};

  return {
    recentEventIds: asArray(record.recentEventIds)
      .map((value) => normalizeEventId(value))
      .filter((value) => value.length > 0),
    lastAppliedEvent:
      typeof record.lastAppliedEvent === "object" &&
      record.lastAppliedEvent !== null &&
      !Array.isArray(record.lastAppliedEvent)
        ? record.lastAppliedEvent
        : null,
  };
};

const compactSourceEvent = (event) => {
  if (!(typeof event === "object" && event !== null)) {
    return null;
  }

  return {
    provider: asString(event.provider) || null,
    webhookId: asString(event.webhookId) || null,
    eventType: asString(event.eventType) || null,
    deduplicationId: asString(event.deduplicationId) || null,
    tradeId: asString(event.tradeId) || null,
    txHash: asString(event.txHash) || null,
    publishedAt: asString(event.publishedAt) || null,
    receivedAt: asString(event.receivedAt) || null,
    confirmedAt: asString(event.confirmedAt) || null,
    orderingValue: asNumber(event.orderingValue),
    orderingSource: asString(event.orderingSource) || null,
    eventId: asString(event.eventId) || null,
  };
};

const nextRecentEventIds = (history, eventId) => {
  const normalizedEventId = normalizeEventId(eventId);
  if (!normalizedEventId) {
    return history.recentEventIds;
  }

  return [
    normalizedEventId,
    ...history.recentEventIds.filter((value) => value !== normalizedEventId),
  ].slice(0, EVENT_HISTORY_LIMIT);
};

const snapshotMirrorEntry = (entry) => ({
  sourceOpenShares: roundShares(asNumber(entry?.sourceOpenShares) ?? 0),
  followerOpenShares: roundShares(asNumber(entry?.followerOpenShares) ?? 0),
});

const persistMirrorState = async ({
  state,
  mirrorKey,
  sourceOpenSharesAfter,
  followerOpenSharesAfter,
  sourceOpenedDelta,
  sourceClosedDelta,
  followerBoughtDelta,
  followerSoldDelta,
  note,
  sourceEvent,
  unresolvedExit,
  legacyMirrorKey,
}) => {
  const positions = {
    ...(typeof state?.positions === "object" &&
    state.positions !== null &&
    !Array.isArray(state.positions)
      ? state.positions
      : {}),
  };
  const eventHistory = {
    ...(typeof state?.eventHistory === "object" &&
    state.eventHistory !== null &&
    !Array.isArray(state.eventHistory)
      ? state.eventHistory
      : {}),
  };
  const strategyEventHistory = {
    ...(typeof state?.strategyEventHistory === "object" &&
    state.strategyEventHistory !== null &&
    !Array.isArray(state.strategyEventHistory)
      ? state.strategyEventHistory
      : {}),
  };
  const mirrorKeys =
    legacyMirrorKey && legacyMirrorKey !== mirrorKey
      ? [mirrorKey, legacyMirrorKey]
      : [mirrorKey];
  const currentEntry = getMirrorEntry(state, mirrorKeys);
  const currentHistory = getMirrorHistory(state, mirrorKeys);
  const currentStrategyHistory = getStrategyEventHistory(state, stateNamespace);
  const before = snapshotMirrorEntry(currentEntry);
  const compactEvent = compactSourceEvent(sourceEvent);
  const nextEntry = {
    stateNamespace: stateNamespace,
    traderWallet: observedTrade.traderWallet,
    conditionId: resolvedMarket.conditionId,
    tokenId: resolvedMarket.tokenId || observedTrade.positionId || "",
    outcome: resolvedMarket.outcome,
    marketId: resolvedMarket.marketId,
    marketSlug: resolvedMarket.slug,
    eventSlug: resolvedMarket.eventSlug,
    sourceOpenShares: roundShares(sourceOpenSharesAfter),
    followerOpenShares: roundShares(followerOpenSharesAfter),
    sourceOpenedSharesTotal: roundShares(
      (asNumber(currentEntry?.sourceOpenedSharesTotal) ?? 0) + sourceOpenedDelta,
    ),
    sourceClosedSharesTotal: roundShares(
      (asNumber(currentEntry?.sourceClosedSharesTotal) ?? 0) + sourceClosedDelta,
    ),
    followerBoughtSharesTotal: roundShares(
      (asNumber(currentEntry?.followerBoughtSharesTotal) ?? 0) +
        followerBoughtDelta,
    ),
    followerSoldSharesTotal: roundShares(
      (asNumber(currentEntry?.followerSoldSharesTotal) ?? 0) + followerSoldDelta,
    ),
    updatedAt: new Date().toISOString(),
    lastSourceSide: observedTrade.side,
    lastSourceTradeShares: roundShares(
      sourceOpenedDelta > EPSILON ? sourceOpenedDelta : sourceClosedDelta,
    ),
    lastFollowerTradeShares: roundShares(
      followerBoughtDelta > EPSILON ? followerBoughtDelta : followerSoldDelta,
    ),
    lastSourceEvent: compactEvent,
    lastOrderingValue: asNumber(compactEvent?.orderingValue),
    lastOrderingSource: asString(compactEvent?.orderingSource) || null,
    unresolvedExit:
      unresolvedExit === undefined
        ? currentEntry?.unresolvedExit ?? null
        : unresolvedExit,
    note: asString(note) || null,
  };

  if (
    nextEntry.sourceOpenShares <= EPSILON &&
    nextEntry.followerOpenShares <= EPSILON
  ) {
    delete positions[mirrorKey];
  } else {
    positions[mirrorKey] = nextEntry;
  }

  if (legacyMirrorKey && legacyMirrorKey !== mirrorKey) {
    delete positions[legacyMirrorKey];
    delete eventHistory[legacyMirrorKey];
  }

  eventHistory[mirrorKey] = {
    recentEventIds: nextRecentEventIds(currentHistory, compactEvent?.eventId),
    lastAppliedEvent: compactEvent,
    updatedAt: new Date().toISOString(),
  };

  strategyEventHistory[stateNamespace] = {
    recentEventIds: nextRecentEventIds(currentStrategyHistory, compactEvent?.eventId),
    lastAppliedEvent: compactEvent,
    updatedAt: new Date().toISOString(),
  };

  const savedState = await writeMirrorState({
    positions,
    eventHistory,
    strategyEventHistory,
  });

  return {
    ok: true,
    stateFile: STATE_FILE,
    mirrorKey,
    note: asString(note) || null,
    before,
    after: {
      sourceOpenShares: roundShares(sourceOpenSharesAfter),
      followerOpenShares: roundShares(followerOpenSharesAfter),
    },
    lastSourceEvent: compactEvent,
    unresolvedExit: nextEntry.unresolvedExit,
    savedState,
  };
};

const getFilledShares = (toolResult) => {
  const parsed = asNumber(toolResult?.order?.filledShares);
  return typeof parsed === "number" && parsed > EPSILON ? roundShares(parsed) : 0;
};

const strategyConfig = resolution.strategyConfig;
const observedTrade = resolution.observedTrade;
const resolvedMarket = resolution.resolvedMarket;
const sourceEvent =
  typeof resolution.sourceEvent === "object" && resolution.sourceEvent !== null
    ? resolution.sourceEvent
    : {
        provider: "gravia",
        eventType: asString(observedTrade?.eventType) || "trader_new_trade",
        eventId: "",
        orderingValue: null,
        orderingSource: null,
      };
const stateNamespace = asString(strategyConfig.stateNamespace) || "default";
const walletAllowlist = asArray(
  Array.isArray(strategyConfig.walletAllowlist)
    ? strategyConfig.walletAllowlist
    : strategyConfig.walletAddresses,
)
  .map((value) => lower(value))
  .filter((value) => value.length > 0);
const walletBlocklist = asArray(strategyConfig.walletBlocklist)
  .map((value) => lower(value))
  .filter((value) => value.length > 0);
const maxSlippage =
  asNumber(strategyConfig.maxSlippage) ?? DEFAULT_MAX_SLIPPAGE;
const appliedGuardrails = [];
let orderbookPreflight = null;
let marketMinOrderSize = asNumber(
  resolvedMarket.minOrderSize ?? resolvedMarket.min_order_size ?? null,
);
let marketBestAsk = null;
const marketPrice = Math.max(
  typeof resolvedMarket.currentPrice === "number" ? resolvedMarket.currentPrice : 0.01,
  0.01,
);
const sourceTradeShares = asNumber(observedTrade.sourceShares);
const mirrorKey = getMirrorKey(stateNamespace, observedTrade, resolvedMarket);
const legacyMirrorKey = getLegacyMirrorKey(observedTrade, resolvedMarket);
const mirrorKeys = getMirrorKeys(stateNamespace, observedTrade, resolvedMarket);
const wouldExecute = strategyConfig.placeOrders && !strategyConfig.dryRun;

const buildUnresolvedExit = ({
  reason,
  sourceAdvanceShares,
  followerRemainingShares,
  followerTrackedOpenShares,
  followerAvailableShares,
  attemptedFollowerShares,
  filledFollowerShares,
}) => ({
  status: "unresolved_exit_drift",
  reason,
  recordedAt: new Date().toISOString(),
  sourceEvent: compactSourceEvent(sourceEvent),
  sourceAdvanceShares: roundShares(sourceAdvanceShares ?? 0),
  followerExposure: {
    trackedOpenShares: roundShares(followerTrackedOpenShares ?? 0),
    liveAvailableShares: roundShares(followerAvailableShares ?? 0),
    remainingOpenShares: roundShares(followerRemainingShares ?? 0),
    tokenId: resolvedMarket.tokenId || observedTrade.positionId || "",
    outcome: resolvedMarket.outcome,
  },
  attemptedFollowerShares: roundShares(attemptedFollowerShares ?? 0),
  filledFollowerShares: roundShares(filledFollowerShares ?? 0),
});

const mirrorStateResult = await readMirrorState();
if (!mirrorStateResult.ok) {
  return {
    ok: false,
    skipped: true,
    mode: "webhook",
    reason: "mirror_state_unavailable",
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    appliedGuardrails,
    stateFile: STATE_FILE,
    stateError: mirrorStateResult.error,
    wouldExecute: false,
  };
}

const normalizedSourceEventId = normalizeEventId(sourceEvent.eventId);
const strategyEventHistory = getStrategyEventHistory(
  mirrorStateResult.state,
  stateNamespace,
);
const mirrorHistory = getMirrorHistory(mirrorStateResult.state, mirrorKeys);
const lastAppliedEvent = mirrorHistory.lastAppliedEvent;

if (
  normalizedSourceEventId &&
  (
    strategyEventHistory.recentEventIds.includes(normalizedSourceEventId) ||
    mirrorHistory.recentEventIds.includes(normalizedSourceEventId)
  )
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "duplicate_source_event",
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    appliedGuardrails,
    stateFile: STATE_FILE,
    mirrorKey,
    lastAppliedEvent: strategyEventHistory.lastAppliedEvent ?? lastAppliedEvent,
    wouldExecute: false,
  };
}
appliedGuardrails.push("eventReplayProtection");

if (
  observedTrade.positionId &&
  (!resolvedMarket.tokenId || lower(resolvedMarket.tokenId) !== lower(observedTrade.positionId))
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "position_token_mismatch",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
  };
}
if (observedTrade.positionId) {
  appliedGuardrails.push("positionId");
}

if (walletBlocklist.includes(lower(observedTrade.traderWallet))) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "wallet_blocklisted",
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    appliedGuardrails,
  };
}
if (walletBlocklist.length > 0) {
  appliedGuardrails.push("walletBlocklist");
}

if (
  walletAllowlist.length > 0 &&
  !walletAllowlist.includes(lower(observedTrade.traderWallet))
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "wallet_not_allowlisted",
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    appliedGuardrails,
  };
}
if (walletAllowlist.length > 0) {
  appliedGuardrails.push("walletAllowlist");
}

if (!strategyConfig.allowedSides.includes(observedTrade.side)) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "side_not_allowed",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
  };
}
appliedGuardrails.push("allowedSides");

if (strategyConfig.marketAllowlist.length > 0) {
  if (!matchesMarketSelector(strategyConfig.marketAllowlist, resolvedMarket)) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "market_not_allowlisted",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
    };
  }

  appliedGuardrails.push("marketAllowlist");
}

if (strategyConfig.marketBlocklist.length > 0) {
  if (matchesMarketSelector(strategyConfig.marketBlocklist, resolvedMarket)) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "market_blocklisted",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
    };
  }

  appliedGuardrails.push("marketBlocklist");
}

if (
  observedTrade.side === "buy" &&
  typeof strategyConfig.minProbability === "number" &&
  !(
    typeof resolvedMarket.currentPrice === "number" &&
    resolvedMarket.currentPrice >= strategyConfig.minProbability
  )
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "below_min_probability",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
  };
}
if (observedTrade.side === "buy" && typeof strategyConfig.minProbability === "number") {
  appliedGuardrails.push("minProbability");
}

if (
  observedTrade.side === "buy" &&
  typeof strategyConfig.maxProbability === "number" &&
  !(
    typeof resolvedMarket.currentPrice === "number" &&
    resolvedMarket.currentPrice <= strategyConfig.maxProbability
  )
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "above_max_probability",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
  };
}
if (observedTrade.side === "buy" && typeof strategyConfig.maxProbability === "number") {
  appliedGuardrails.push("maxProbability");
}

const lastOrderingValue = asNumber(lastAppliedEvent?.orderingValue);
const sourceEventOrderingValue = asNumber(sourceEvent.orderingValue);

if (
  typeof sourceEventOrderingValue === "number" &&
  typeof lastOrderingValue === "number" &&
  sourceEventOrderingValue < lastOrderingValue
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "stale_source_event",
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    appliedGuardrails,
    stateFile: STATE_FILE,
    mirrorKey,
    lastAppliedEvent,
    wouldExecute: false,
  };
}

if (wouldExecute && observedTrade.side === "buy") {
  if (!resolvedMarket.tokenId) {
    return {
      ok: false,
      skipped: true,
      mode: "webhook",
      reason: "market_min_order_size_lookup_failed",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      wouldExecute: false,
    };
  }

  try {
    orderbookPreflight = await callTool("getPredictionOrderbook", {
      tokenId: resolvedMarket.tokenId,
      levels: 50,
      slippageSizes: [100],
    });
  } catch (error) {
    orderbookPreflight = {
      type: "PREDICTION_ORDERBOOK_ERROR",
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  if (orderbookPreflight?.type === "PREDICTION_ORDERBOOK_ERROR") {
    return {
      ok: false,
      skipped: true,
      mode: "webhook",
      reason: "market_min_order_size_lookup_failed",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      orderbookPreflight,
      wouldExecute: false,
    };
  }

  marketMinOrderSize = asNumber(
    orderbookPreflight?.minOrderSize ?? marketMinOrderSize,
  );
  marketBestAsk = asNumber(orderbookPreflight?.summary?.bestAsk ?? null);

  if (!(typeof marketMinOrderSize === "number" && marketMinOrderSize > 0)) {
    return {
      ok: false,
      skipped: true,
      mode: "webhook",
      reason: "market_min_order_size_lookup_failed",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      orderbookPreflight,
      wouldExecute: false,
    };
  }
}

let buyFollowerNotionalUsd = null;

if (observedTrade.side === "buy") {
  if (strategyConfig.sizingMode === "fixed_usd") {
    buyFollowerNotionalUsd = strategyConfig.fixedUsd;
  } else {
    if (!(typeof observedTrade.sourceNotionalUsd === "number")) {
      return {
        ok: true,
        skipped: true,
        mode: "webhook",
        reason: strategyConfig.skipIfMissingNotional
          ? "missing_source_notional"
          : "source_notional_required",
        sourceTrade: observedTrade,
        resolvedMarket,
        appliedGuardrails,
      };
    }
    buyFollowerNotionalUsd =
      observedTrade.sourceNotionalUsd * strategyConfig.sourceNotionalFraction;
  }

  if (typeof strategyConfig.maxNotionalUsd === "number") {
    buyFollowerNotionalUsd = Math.min(
      buyFollowerNotionalUsd,
      strategyConfig.maxNotionalUsd,
    );
    appliedGuardrails.push("maxNotionalUsd");
  }

  if (!(typeof buyFollowerNotionalUsd === "number" && buyFollowerNotionalUsd > 0)) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "invalid_follower_notional",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
    };
  }
}

let sellSizing = null;
let sellExecutionShares = null;
let sellMirrorState = null;

if (
  observedTrade.side === "buy" &&
  wouldExecute &&
  !(typeof sourceTradeShares === "number" && sourceTradeShares > EPSILON)
) {
  return {
    ok: true,
    skipped: true,
    mode: "webhook",
    reason: "missing_source_shares",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
    wouldExecute: false,
  };
}

if (
  observedTrade.side === "buy" &&
  wouldExecute &&
  typeof marketMinOrderSize === "number" &&
  marketMinOrderSize > 0
) {
  const estimatedBuyShares = estimateBuySharesForSpend(
    buyFollowerNotionalUsd,
    marketBestAsk ?? marketPrice,
    maxSlippage,
  );

  if (!(typeof estimatedBuyShares === "number" && estimatedBuyShares >= marketMinOrderSize)) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "below_market_min_order_size",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      marketMinOrderSize: roundShares(marketMinOrderSize),
      estimatedBuyShares,
      orderbookPreflight,
      wouldExecute: false,
    };
  }
}

if (observedTrade.side === "sell") {
  if (!(typeof sourceTradeShares === "number" && sourceTradeShares > EPSILON)) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "missing_source_shares",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      wouldExecute: false,
    };
  }

  const mirrorEntry = getMirrorEntry(mirrorStateResult.state, mirrorKeys);
  const sourceTrackedOpenShares = asNumber(mirrorEntry?.sourceOpenShares) ?? 0;
  const followerTrackedOpenShares =
    asNumber(mirrorEntry?.followerOpenShares) ?? 0;

  if (
    !(
      sourceTrackedOpenShares > EPSILON && followerTrackedOpenShares > EPSILON
    )
  ) {
    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "missing_mirror_position_state",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      stateFile: STATE_FILE,
      mirrorKey,
      wouldExecute: false,
    };
  }

  appliedGuardrails.push("mirrorState");

  let positionsResult;
  try {
    positionsResult = await callTool("getPolymarketPositions", {
      includeClosed: false,
      includeAllPages: true,
      limit: 100,
    });
  } catch (error) {
    positionsResult = {
      type: "POLYMARKET_POSITIONS_ERROR",
      error: {
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }

  if (positionsResult?.type === "POLYMARKET_POSITIONS_ERROR") {
    return {
      ok: false,
      skipped: true,
      mode: "webhook",
      reason: "sell_holdings_lookup_failed",
      sourceTrade: observedTrade,
      resolvedMarket,
      appliedGuardrails,
      stateFile: STATE_FILE,
      mirrorKey,
      sellSizing: {
        sourceTradeShares: roundShares(sourceTradeShares),
        sourceTrackedOpenShares: roundShares(sourceTrackedOpenShares),
        followerTrackedOpenShares: roundShares(followerTrackedOpenShares),
      },
      holdingsLookup: positionsResult,
      wouldExecute: false,
    };
  }

  const positions = Array.isArray(positionsResult?.positions)
    ? positionsResult.positions
    : [];

  const matchedPosition =
    positions.find(
      (position) =>
        resolvedMarket.tokenId &&
        lower(position?.tokenId) === lower(resolvedMarket.tokenId),
    ) ||
    positions.find(
      (position) =>
        lower(position?.conditionId) === lower(resolvedMarket.conditionId) &&
        lower(position?.outcome) === lower(resolvedMarket.outcome),
    ) ||
    null;

  const followerAvailableShares =
    Math.max(
      asNumber(
        matchedPosition?.size ?? matchedPosition?.shares ?? null,
      ) ?? 0,
      0,
    );
  const sourceSellSharesApplied = Math.min(
    roundShares(sourceTradeShares),
    roundShares(sourceTrackedOpenShares),
  );
  const sourceSellFraction =
    sourceTrackedOpenShares > EPSILON
      ? sourceSellSharesApplied / sourceTrackedOpenShares
      : 0;
  const effectiveFollowerShares = Math.min(
    roundShares(followerTrackedOpenShares),
    roundShares(followerAvailableShares),
  );
  const followerTargetSellShares = roundShares(
    effectiveFollowerShares * sourceSellFraction,
  );
  const nextSourceOpenShares = roundShares(
    Math.max(sourceTrackedOpenShares - sourceSellSharesApplied, 0),
  );

  sellMirrorState = {
    state: mirrorStateResult.state,
    sourceSellSharesApplied,
    nextSourceOpenShares,
    followerTrackedOpenShares,
    followerAvailableShares,
    effectiveFollowerShares,
  };

  sellSizing = {
    stateFile: STATE_FILE,
    mirrorKey,
    sourceTradeShares: roundShares(sourceTradeShares),
    sourceTrackedOpenShares: roundShares(sourceTrackedOpenShares),
    sourceSellSharesApplied: roundShares(sourceSellSharesApplied),
    sourceSellFraction: Number(sourceSellFraction.toFixed(6)),
    followerTrackedOpenShares: roundShares(followerTrackedOpenShares),
    followerAvailableShares: roundShares(followerAvailableShares),
    effectiveFollowerShares: roundShares(effectiveFollowerShares),
    matchedTokenId: asString(matchedPosition?.tokenId),
    positionsSource: asString(positionsResult?.metadata?.source) || null,
    executionShares: followerTargetSellShares,
  };
  sellExecutionShares = followerTargetSellShares;
  appliedGuardrails.push("heldShares");

  if (!(followerTargetSellShares > EPSILON)) {
    let stateUpdate = null;

    if (wouldExecute && sourceSellSharesApplied > EPSILON) {
      try {
        stateUpdate = await persistMirrorState({
          state: mirrorStateResult.state,
          mirrorKey,
          legacyMirrorKey,
          sourceOpenSharesAfter: nextSourceOpenShares,
          followerOpenSharesAfter: roundShares(effectiveFollowerShares),
          sourceOpenedDelta: 0,
          sourceClosedDelta: sourceSellSharesApplied,
          followerBoughtDelta: 0,
          followerSoldDelta: 0,
          sourceEvent,
          unresolvedExit: buildUnresolvedExit({
            reason: "sell_no_follower_inventory",
            sourceAdvanceShares: sourceSellSharesApplied,
            followerRemainingShares: effectiveFollowerShares,
            followerTrackedOpenShares,
            followerAvailableShares,
            attemptedFollowerShares: 0,
            filledFollowerShares: 0,
          }),
          note: "sell_no_follower_inventory",
        });
      } catch (error) {
        stateUpdate = {
          ok: false,
          stateFile: STATE_FILE,
          mirrorKey,
          reason:
            error instanceof Error ? error.message : String(error),
        };
      }
    }

    return {
      ok: true,
      skipped: true,
      mode: "webhook",
      reason: "no_sellable_shares",
      sourceTrade: observedTrade,
      resolvedMarket,
      derivedPlan: {
        sizingMode: strategyConfig.sizingMode,
        targetFollowerNotionalUsd: 0,
        followerNotionalUsd: 0,
        execution: {
          marketId: resolvedMarket.marketId,
          outcome: resolvedMarket.outcome,
          side: observedTrade.side,
          amount: null,
          shares: 0,
          maxSlippage,
        },
        sellSizing,
      },
      appliedGuardrails,
      stateUpdate,
      wouldExecute: false,
    };
  }

  if (wouldExecute) {
    if (!resolvedMarket.tokenId) {
      return {
        ok: false,
        skipped: true,
        mode: "webhook",
        reason: "market_min_order_size_lookup_failed",
        sourceTrade: observedTrade,
        resolvedMarket,
        appliedGuardrails,
        stateFile: STATE_FILE,
        mirrorKey,
        sellSizing,
        wouldExecute: false,
      };
    }

    try {
      orderbookPreflight = await callTool("getPredictionOrderbook", {
        tokenId: resolvedMarket.tokenId,
        levels: 50,
        slippageSizes: [100],
      });
    } catch (error) {
      orderbookPreflight = {
        type: "PREDICTION_ORDERBOOK_ERROR",
        error: {
          message: error instanceof Error ? error.message : String(error),
        },
      };
    }

    if (orderbookPreflight?.type === "PREDICTION_ORDERBOOK_ERROR") {
      return {
        ok: false,
        skipped: true,
        mode: "webhook",
        reason: "market_min_order_size_lookup_failed",
        sourceTrade: observedTrade,
        resolvedMarket,
        appliedGuardrails,
        stateFile: STATE_FILE,
        mirrorKey,
        sellSizing,
        orderbookPreflight,
        wouldExecute: false,
      };
    }

    marketMinOrderSize = asNumber(
      orderbookPreflight?.minOrderSize ?? marketMinOrderSize,
    );

    if (!(typeof marketMinOrderSize === "number" && marketMinOrderSize > 0)) {
      return {
        ok: false,
        skipped: true,
        mode: "webhook",
        reason: "market_min_order_size_lookup_failed",
        sourceTrade: observedTrade,
        resolvedMarket,
        appliedGuardrails,
        stateFile: STATE_FILE,
        mirrorKey,
        sellSizing,
        orderbookPreflight,
        wouldExecute: false,
      };
    }

    if (
      !(followerTargetSellShares >= marketMinOrderSize)
    ) {
      let stateUpdate = null;

      if (wouldExecute && sourceSellSharesApplied > EPSILON) {
        try {
          stateUpdate = await persistMirrorState({
            state: sellMirrorState.state,
            mirrorKey,
            legacyMirrorKey,
            sourceOpenSharesAfter: sellMirrorState.nextSourceOpenShares,
            followerOpenSharesAfter: roundShares(sellMirrorState.effectiveFollowerShares),
            sourceOpenedDelta: 0,
            sourceClosedDelta: roundShares(sellMirrorState.sourceSellSharesApplied),
            followerBoughtDelta: 0,
            followerSoldDelta: 0,
            sourceEvent,
            unresolvedExit: buildUnresolvedExit({
              reason: "sell_source_advanced_below_min_order_size",
              sourceAdvanceShares: sellMirrorState.sourceSellSharesApplied,
              followerRemainingShares: sellMirrorState.effectiveFollowerShares,
              followerTrackedOpenShares: sellMirrorState.followerTrackedOpenShares,
              followerAvailableShares: sellMirrorState.followerAvailableShares,
              attemptedFollowerShares: followerTargetSellShares,
              filledFollowerShares: 0,
            }),
            note: "sell_source_advanced_below_min_order_size",
          });
        } catch (error) {
          stateUpdate = {
            ok: false,
            stateFile: STATE_FILE,
            mirrorKey,
            reason:
              error instanceof Error ? error.message : String(error),
          };
        }
      }

      return {
        ok: true,
        skipped: true,
        mode: "webhook",
        reason: "below_market_min_order_size",
        sourceTrade: observedTrade,
        resolvedMarket,
        appliedGuardrails,
        stateFile: STATE_FILE,
        mirrorKey,
        sellSizing,
        marketMinOrderSize: roundShares(marketMinOrderSize),
        orderbookPreflight,
        stateUpdate,
        wouldExecute: false,
      };
    }
  }
}

const derivedExecution = {
  marketId: resolvedMarket.marketId,
  outcome: resolvedMarket.outcome,
  side: observedTrade.side,
  amount:
    observedTrade.side === "buy" ? roundUsd(buyFollowerNotionalUsd) : null,
  shares: observedTrade.side === "sell" ? sellExecutionShares : null,
  maxSlippage,
};

const targetFollowerNotionalUsd =
  observedTrade.side === "sell"
    ? roundUsd((derivedExecution.shares ?? 0) * marketPrice)
    : roundUsd(buyFollowerNotionalUsd);
const executionNotionalUsd = targetFollowerNotionalUsd;

if (!wouldExecute) {
  return {
    ok: true,
    skipped: false,
    mode: "webhook",
    reason: null,
    sourceTrade: observedTrade,
    sourceEvent,
    resolvedMarket,
    derivedPlan: {
      sizingMode: strategyConfig.sizingMode,
      targetFollowerNotionalUsd,
      followerNotionalUsd: executionNotionalUsd,
      execution: derivedExecution,
      ...(sellSizing ? { sellSizing } : {}),
    },
    appliedGuardrails,
    wouldExecute: false,
  };
}

if (
  !(
    typeof strategyConfig.maxNotionalUsd === "number" &&
    strategyConfig.maxNotionalUsd > 0
  )
) {
  return {
    ok: false,
    skipped: true,
    mode: "webhook",
    reason: "live_execution_requires_max_notional_cap",
    sourceTrade: observedTrade,
    resolvedMarket,
    appliedGuardrails,
    wouldExecute: false,
  };
}

let executionResult;

try {
  executionResult = await callTool(
    "tradePredictionMarket",
    observedTrade.side === "sell"
      ? {
          marketId: derivedExecution.marketId,
          outcome: derivedExecution.outcome,
          side: derivedExecution.side,
          shares: derivedExecution.shares,
          maxSlippage: derivedExecution.maxSlippage,
        }
      : {
          marketId: derivedExecution.marketId,
          outcome: derivedExecution.outcome,
          side: derivedExecution.side,
          amount: derivedExecution.amount,
          maxSlippage: derivedExecution.maxSlippage,
        },
  );
} catch (error) {
  executionResult = {
    type: "PREDICTION_TRADE_ERROR",
    error: {
      message: error instanceof Error ? error.message : String(error),
    },
  };
}

const executionOk =
  typeof executionResult === "object" &&
  executionResult !== null &&
  executionResult.type !== "PREDICTION_TRADE_ERROR";

let stateUpdate = null;

if (observedTrade.side === "buy" && executionOk) {
  const followerBoughtShares = getFilledShares(executionResult);

  if (!(followerBoughtShares > EPSILON)) {
    stateUpdate = {
      ok: false,
      stateFile: STATE_FILE,
      mirrorKey,
      reason: "missing_follower_fill_shares_for_state_update",
    };
  } else {
    const mirrorStateResult = await readMirrorState();

    if (!mirrorStateResult.ok) {
      stateUpdate = {
        ok: false,
        stateFile: STATE_FILE,
        mirrorKey,
        reason: mirrorStateResult.error,
      };
    } else {
      const currentEntry = getMirrorEntry(mirrorStateResult.state, mirrorKeys);
      const sourceOpenSharesBefore = asNumber(currentEntry?.sourceOpenShares) ?? 0;
      const followerOpenSharesBefore =
        asNumber(currentEntry?.followerOpenShares) ?? 0;

      try {
        stateUpdate = await persistMirrorState({
          state: mirrorStateResult.state,
          mirrorKey,
          legacyMirrorKey,
          sourceOpenSharesAfter:
            sourceOpenSharesBefore + roundShares(sourceTradeShares),
          followerOpenSharesAfter:
            followerOpenSharesBefore + followerBoughtShares,
          sourceOpenedDelta: roundShares(sourceTradeShares),
          sourceClosedDelta: 0,
          followerBoughtDelta: followerBoughtShares,
          followerSoldDelta: 0,
          sourceEvent,
          note: "buy_mirrored",
        });
      } catch (error) {
        stateUpdate = {
          ok: false,
          stateFile: STATE_FILE,
          mirrorKey,
          reason:
            error instanceof Error ? error.message : String(error),
        };
      }
    }
  }
}

if (observedTrade.side === "sell" && sellSizing && sellMirrorState) {
  const followerSoldShares = executionOk
    ? Math.min(
        getFilledShares(executionResult),
        roundShares(sellMirrorState.effectiveFollowerShares),
      )
    : 0;
  const followerRemainingShares = roundShares(
    Math.max(sellMirrorState.effectiveFollowerShares - followerSoldShares, 0),
  );
  const sellUnderfilled =
    (sellExecutionShares ?? 0) > 0 &&
    followerSoldShares + EPSILON < (sellExecutionShares ?? 0);
  const unresolvedExit =
    !executionOk
      ? buildUnresolvedExit({
          reason: "sell_source_advanced_without_follower_fill",
          sourceAdvanceShares: sellMirrorState.sourceSellSharesApplied,
          followerRemainingShares,
          followerTrackedOpenShares: sellMirrorState.followerTrackedOpenShares,
          followerAvailableShares: sellMirrorState.followerAvailableShares,
          attemptedFollowerShares: sellExecutionShares,
          filledFollowerShares: followerSoldShares,
        })
      : sellUnderfilled
        ? buildUnresolvedExit({
            reason: "sell_partially_mirrored",
            sourceAdvanceShares: sellMirrorState.sourceSellSharesApplied,
            followerRemainingShares,
            followerTrackedOpenShares: sellMirrorState.followerTrackedOpenShares,
            followerAvailableShares: sellMirrorState.followerAvailableShares,
            attemptedFollowerShares: sellExecutionShares,
            filledFollowerShares: followerSoldShares,
          })
        : null;

  try {
    stateUpdate = await persistMirrorState({
      state: sellMirrorState.state,
      mirrorKey,
      legacyMirrorKey,
      sourceOpenSharesAfter: sellMirrorState.nextSourceOpenShares,
      followerOpenSharesAfter: followerRemainingShares,
      sourceOpenedDelta: 0,
      sourceClosedDelta: roundShares(sellMirrorState.sourceSellSharesApplied),
      followerBoughtDelta: 0,
      followerSoldDelta: roundShares(followerSoldShares),
      sourceEvent,
      unresolvedExit,
      note:
        !executionOk
          ? "sell_source_advanced_without_follower_fill"
          : unresolvedExit
            ? "sell_partially_mirrored"
            : "sell_mirrored",
    });
  } catch (error) {
    stateUpdate = {
      ok: false,
      stateFile: STATE_FILE,
      mirrorKey,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

return {
  ok: executionOk,
  skipped: false,
  mode: "webhook",
  reason: executionOk ? null : "execution_failed",
  sourceTrade: observedTrade,
  sourceEvent,
  resolvedMarket,
  derivedPlan: {
    sizingMode: strategyConfig.sizingMode,
    targetFollowerNotionalUsd,
    followerNotionalUsd: executionNotionalUsd,
    execution: derivedExecution,
    ...(sellSizing ? { sellSizing } : {}),
  },
  appliedGuardrails,
  stateUpdate,
  executionResult,
  wouldExecute: true,
};

})();

export default result;
`,
    },
  ],
});
