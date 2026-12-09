const BASE_URL = "https://pro-api.coinmarketcap.com";

export interface TelemetryEntry {
  id: string;
  endpoint: string;
  httpStatus: number;
  latencyMs: number;
  creditCount: number;
  errorCode: string | number | null;
  cached: boolean;
  timestamp: string;
  samplePreview?: unknown;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
  telemetry: TelemetryEntry;
}

const globalStore = globalThis as unknown as {
  __cmcCache?: Map<string, CacheEntry<unknown>>;
  __cmcTelemetry?: TelemetryEntry[];
};

const cache = globalStore.__cmcCache || new Map<string, CacheEntry<unknown>>();
const telemetryLog = globalStore.__cmcTelemetry || [];
globalStore.__cmcCache = cache;
globalStore.__cmcTelemetry = telemetryLog;

function pushTelemetry(entry: TelemetryEntry) {
  telemetryLog.unshift(entry);
  if (telemetryLog.length > 40) telemetryLog.length = 40;
}

export function getTelemetryLog(): TelemetryEntry[] {
  return telemetryLog.slice(0, 25);
}

function compactPreview(val: unknown, depth = 0): unknown {
  if (val === null || val === undefined || typeof val !== "object") return val;
  if (depth > 3) return "[...]";
  if (Array.isArray(val)) {
    const head = val.slice(0, 2).map((item) => compactPreview(item, depth + 1));
    if (val.length > 2) head.push("... +" + (val.length - 2) + " items");
    return head;
  }
  const obj = val as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const entries = Object.entries(obj).slice(0, 12);
  for (const [k, v] of entries) {
    if (k === "description" && typeof v === "string" && v.length > 140) {
      out[k] = v.slice(0, 140) + "...";
    } else {
      out[k] = compactPreview(v, depth + 1);
    }
  }
  return out;
}

export async function cmcFetch<T = Record<string, unknown>>(
  pathWithQuery: string,
  ttlSeconds = 60
): Promise<{ data: T; telemetry: TelemetryEntry }> {
  const apiKey = process.env.CMC_PRO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Missing CMC_PRO_API_KEY environment variable on server.");
  }

  const now = Date.now();
  const cached = cache.get(pathWithQuery) as CacheEntry<T> | undefined;
  if (cached && cached.expiresAt > now) {
    const hitEntry: TelemetryEntry = {
      ...cached.telemetry,
      id: "hit-" + now + "-" + Math.random().toString(36).slice(2, 6),
      cached: true,
      latencyMs: 1,
      creditCount: 0,
      timestamp: new Date().toISOString(),
    };
    pushTelemetry(hitEntry);
    return { data: cached.value, telemetry: hitEntry };
  }

  const started = Date.now();
  const res = await fetch(BASE_URL + pathWithQuery, {
    headers: {
      "X-CMC_PRO_API_KEY": apiKey,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const latencyMs = Date.now() - started;
  const text = await res.text();
  let json: { status?: Record<string, unknown>; data?: T } | null = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("[" + pathWithQuery + "] CMC returned non-JSON (" + res.status + ")");
  }

  const statusObj = json?.status || {};
  const errCode = (statusObj.error_code ?? null) as string | number | null;
  const isOk = res.ok && (errCode === 0 || errCode === "0" || errCode === null);

  const entry: TelemetryEntry = {
    id: "live-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
    endpoint: pathWithQuery,
    httpStatus: res.status,
    latencyMs,
    creditCount: Number(statusObj.credit_count || 0),
    errorCode: errCode,
    cached: false,
    timestamp: String(statusObj.timestamp || new Date().toISOString()),
    samplePreview: compactPreview(json?.data),
  };
  pushTelemetry(entry);

  if (!isOk) {
    const errMsg = String(statusObj.error_message || "CMC API error " + res.status);
    throw new Error("[" + pathWithQuery + "] " + errMsg);
  }

  const payload = (json?.data ?? {}) as T;
  cache.set(pathWithQuery, {
    expiresAt: now + ttlSeconds * 1000,
    value: payload,
    telemetry: entry,
  });

  return { data: payload, telemetry: entry };
}

export function toNum(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

export interface RawRwaToken {
  symbol: string;
  name: string;
  price: number | null;
  crypto_id: number;
  issuer_id: string | null;
  issuer_name: string | null;
  market_cap: number | null;
  volume_24h: number | null;
}

export interface RawTradfiMarket {
  exchange?: {
    slug?: string;
    name?: string;
    exchange_id?: number;
  };
  ticker?: string;
  market_url?: string;
}

export interface RawRwaQuoteAsset {
  rwa_id: number;
  name: string;
  symbol: string;
  slug: string;
  asset_type: string;
  rwa_rank: number | null;
  has_tokens: boolean;
  average_tokenized_price: number | null;
  tokenized_market_cap: number | null;
  tokenized_volume_24h: number | null;
  last_updated: string | null;
  quotes?: Array<{
    symbol?: string;
    crypto_id?: number;
    average_tokenized_price?: number | null;
    tokenized_market_cap?: number | null;
    tokenized_volume_24h?: number | null;
    last_updated?: string | null;
  }>;
  tokens?: RawRwaToken[];
  tradfi_markets?: RawTradfiMarket[];
}

export type LiquidityTier = "DEEP" | "MODERATE" | "THIN" | "GHOST";

export interface AnalyzedWrapper {
  symbol: string;
  name: string;
  crypto_id: number;
  issuer_id: string | null;
  issuer_name: string;
  issuer_unlinked: boolean;
  price: number | null;
  market_cap: number | null;
  volume_24h: number | null;
  deviation_vs_benchmark_pct: number | null;
  impact_pct: number | null;
  liquidity_tier: LiquidityTier;
  savings_vs_worst: number | null;
  is_recommended: boolean;
  // Scale-Parity Guard: detects 1g vs 1oz or fractional-unit wrappers
  unit_mismatch: boolean;
  unit_note: string | null;
  logo?: string | null;
  platform_name?: string | null;
  contract_address?: string | null;
  explorer_url?: string | null;
  website_url?: string | null;
}

export interface AnalyzedRwaAsset {
  rwa_id: number;
  name: string;
  symbol: string;
  slug: string;
  asset_type: string;
  rwa_rank: number | null;
  convert: string;
  benchmark_price: number | null;
  market_cap: number | null;
  volume_24h: number | null;
  last_updated: string | null;
  total_wrappers: number;
  active_wrappers: number;
  comparable_wrappers: number;
  unit_mismatch_wrappers: number;
  ghost_wrappers: number;
  min_price: number | null;
  max_price: number | null;
  spread_pct: number | null;
  max_savings_on_amount: number | null;
  recommended_wrapper: AnalyzedWrapper | null;
  worst_wrapper: AnalyzedWrapper | null;
  wrappers: AnalyzedWrapper[];
  tradfi_markets: RawTradfiMarket[];
}

export function analyzeRwaAsset(
  asset: RawRwaQuoteAsset,
  tradeAmount: number,
  convert = "USD"
): AnalyzedRwaAsset {
  const safeAmount = Number.isFinite(tradeAmount) && tradeAmount > 0 ? tradeAmount : 10000;
  const q0 = Array.isArray(asset.quotes) && asset.quotes.length > 0 ? asset.quotes[0] : null;
  const usdAvg = toNum(asset.average_tokenized_price);
  const convAvg = toNum(q0?.average_tokenized_price) ?? usdAvg;
  const convMcap = toNum(q0?.tokenized_market_cap) ?? toNum(asset.tokenized_market_cap);
  const convVol = toNum(q0?.tokenized_volume_24h) ?? toNum(asset.tokenized_volume_24h);

  const rawTokens = Array.isArray(asset.tokens) ? asset.tokens : [];

  // Auto-detect whether tokens[].price is already converted or still in USD
  let scale = 1;
  const firstRawPriced = rawTokens.find((t) => {
    const p = toNum(t.price);
    return p !== null && p > 0;
  });
  if (convert !== "USD" && usdAvg && convAvg && usdAvg > 0 && firstRawPriced) {
    const fp = toNum(firstRawPriced.price)!;
    const distUsd = Math.abs(fp - usdAvg) / usdAvg;
    const distConv = Math.abs(fp - convAvg) / Math.max(convAvg, 1e-9);
    if (distUsd < distConv) {
      scale = convAvg / usdAvg;
    }
  }

  const normalized: AnalyzedWrapper[] = rawTokens.map((t) => {
    const rawPrice = toNum(t.price);
    const price = rawPrice !== null && rawPrice > 0 ? rawPrice * scale : null;
    const rawVol = toNum(t.volume_24h);
    const volume24h = rawVol !== null && rawVol >= 0 ? rawVol * scale : null;
    const rawMcap = toNum(t.market_cap);
    const mcap = rawMcap !== null && rawMcap >= 0 ? rawMcap * scale : null;

    let impactPct: number | null = null;
    let tier: LiquidityTier = "GHOST";

    if (price === null) {
      tier = "GHOST";
    } else if (volume24h === null || volume24h <= 0) {
      tier = "THIN";
      impactPct = 100;
    } else {
      impactPct = (safeAmount / volume24h) * 100;
      if (impactPct < 1) tier = "DEEP";
      else if (impactPct <= 5) tier = "MODERATE";
      else tier = "THIN";
    }

    const devPct =
      price !== null && convAvg && convAvg > 0 ? ((price - convAvg) / convAvg) * 100 : null;

    // Scale-Parity Guard: isolate non-1:1 wrappers (e.g. 1g gold vs 1oz gold, or fractional share units)
    let unitMismatch = false;
    let unitNote: string | null = null;
    if (price !== null && convAvg && convAvg > 0 && devPct !== null) {
      const ratio = convAvg / price;
      if (Math.abs(devPct) > 35) {
        unitMismatch = true;
        if (asset.asset_type === "commodity" && ratio >= 25 && ratio <= 36) {
          unitNote = "1g UNIT vs 1oz BENCHMARK";
        } else if (ratio > 1.35) {
          unitNote = "FRACTIONAL UNIT (~1/" + Math.round(ratio) + "x)";
        } else {
          unitNote = "NON-1:1 SCALE UNIT";
        }
      }
    }

    return {
      symbol: t.symbol || "UNKNOWN",
      name: t.name || t.symbol || "Tokenized Wrapper",
      crypto_id: Number(t.crypto_id),
      issuer_id: t.issuer_id ? String(t.issuer_id) : null,
      issuer_name: t.issuer_name ? String(t.issuer_name) : "Unlinked Issuer",
      issuer_unlinked: !t.issuer_name,
      price,
      market_cap: mcap,
      volume_24h: volume24h,
      deviation_vs_benchmark_pct: devPct,
      impact_pct: impactPct,
      liquidity_tier: tier,
      savings_vs_worst: null,
      is_recommended: false,
      unit_mismatch: unitMismatch,
      unit_note: unitNote,
    };
  });

  const priced = normalized.filter((w) => w.price !== null && w.price > 0);
  const comparable = priced.filter((w) => !w.unit_mismatch);
  const unitMismatchCount = priced.length - comparable.length;
  const ghostCount = normalized.length - priced.length;

  // Compute spread & savings ONLY across true 1:1 comparable wrappers
  const evalPool = comparable.length > 0 ? comparable : priced;

  let minPrice: number | null = null;
  let maxPrice: number | null = null;
  let spreadPct: number | null = null;
  let worstWrapper: AnalyzedWrapper | null = null;

  if (evalPool.length > 0) {
    const sortedByPrice = [...evalPool].sort((a, b) => a.price! - b.price!);
    minPrice = sortedByPrice[0].price!;
    maxPrice = sortedByPrice[sortedByPrice.length - 1].price!;
    worstWrapper = sortedByPrice[sortedByPrice.length - 1];
    if (evalPool.length >= 2 && minPrice > 0) {
      spreadPct = ((maxPrice - minPrice) / minPrice) * 100;
    } else {
      spreadPct = 0;
    }
  }

  if (maxPrice !== null && maxPrice > 0) {
    for (const w of evalPool) {
      if (w.price !== null && w.price > 0) {
        const diffRatio = (maxPrice - w.price) / maxPrice;
        w.savings_vs_worst = safeAmount * diffRatio;
      }
    }
  }

  const liquidPool = evalPool.filter(
    (w) => w.liquidity_tier === "DEEP" || w.liquidity_tier === "MODERATE"
  );
  let recommended: AnalyzedWrapper | null = null;
  if (liquidPool.length > 0) {
    recommended = [...liquidPool].sort((a, b) => a.price! - b.price!)[0];
  } else if (evalPool.length > 0) {
    recommended = [...evalPool].sort((a, b) => (b.volume_24h || 0) - (a.volume_24h || 0))[0];
  }

  if (recommended) {
    recommended.is_recommended = true;
  }

  // Sort: recommended first -> 1:1 comparable by price -> unit-mismatch -> ghost last
  normalized.sort((a, b) => {
    if (a.is_recommended && !b.is_recommended) return -1;
    if (!a.is_recommended && b.is_recommended) return 1;
    if (a.price !== null && b.price === null) return -1;
    if (a.price === null && b.price !== null) return 1;
    if (!a.unit_mismatch && b.unit_mismatch) return -1;
    if (a.unit_mismatch && !b.unit_mismatch) return 1;
    if (a.price !== null && b.price !== null) return a.price - b.price;
    return a.symbol.localeCompare(b.symbol);
  });

  const maxSavings =
    recommended && worstWrapper && recommended.savings_vs_worst !== null
      ? recommended.savings_vs_worst
      : null;

  return {
    rwa_id: Number(asset.rwa_id),
    name: asset.name,
    symbol: asset.symbol,
    slug: asset.slug,
    asset_type: asset.asset_type || "other",
    rwa_rank: toNum(asset.rwa_rank),
    convert,
    benchmark_price: convAvg,
    market_cap: convMcap,
    volume_24h: convVol,
    last_updated: asset.last_updated || q0?.last_updated || null,
    total_wrappers: normalized.length,
    active_wrappers: priced.length,
    comparable_wrappers: comparable.length,
    unit_mismatch_wrappers: unitMismatchCount,
    ghost_wrappers: ghostCount,
    min_price: minPrice,
    max_price: maxPrice,
    spread_pct: spreadPct,
    max_savings_on_amount: maxSavings,
    recommended_wrapper: recommended,
    worst_wrapper: worstWrapper,
    wrappers: normalized,
    tradfi_markets: Array.isArray(asset.tradfi_markets) ? asset.tradfi_markets : [],
  };
}
