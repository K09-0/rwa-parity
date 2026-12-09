import { NextRequest, NextResponse } from "next/server";
import {
  analyzeRwaAsset,
  cmcFetch,
  getTelemetryLog,
  RawRwaQuoteAsset,
} from "@/lib/cmc";

export const dynamic = "force-dynamic";

const ALLOWED_CONVERTS = new Set(["USD", "EUR", "BTC", "USDT"]);

async function fetchQuoteChunk(
  chunkIds: number[],
  convert: string
): Promise<RawRwaQuoteAsset[]> {
  const query =
    "/v5/real-world-assets/quotes/latest?rwa_id=" +
    chunkIds.join(",") +
    "&convert=" +
    convert +
    "&skip_invalid=true";

  try {
    const res = await cmcFetch<{ rwa_assets?: RawRwaQuoteAsset[] }>(query, 60);
    return Array.isArray(res.data?.rwa_assets) ? res.data.rwa_assets : [];
  } catch {
    const settled = await Promise.allSettled(
      chunkIds.map((id) =>
        cmcFetch<{ rwa_assets?: RawRwaQuoteAsset[] }>(
          "/v5/real-world-assets/quotes/latest?rwa_id=" + id + "&convert=" + convert,
          60
        )
      )
    );
    const out: RawRwaQuoteAsset[] = [];
    for (const s of settled) {
      if (s.status === "fulfilled" && Array.isArray(s.value.data?.rwa_assets)) {
        out.push(...s.value.data.rwa_assets);
      }
    }
    return out;
  }
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const rawConvert = (sp.get("convert") || "USD").toUpperCase();
    const convert = ALLOWED_CONVERTS.has(rawConvert) ? rawConvert : "USD";
    const amount = Number(sp.get("amount") || "10000");

    let listRes;
    try {
      listRes = await cmcFetch<{
        total_size?: number;
        rwa_assets?: Array<{ rwa_id: number; has_tokens?: boolean }>;
      }>("/v5/real-world-assets/assets/list?limit=20&sort=rwa_rank&sort_dir=asc", 60);
    } catch {
      listRes = await cmcFetch<{
        total_size?: number;
        rwa_assets?: Array<{ rwa_id: number; has_tokens?: boolean }>;
      }>("/v5/real-world-assets/assets/list?limit=10", 60);
    }

    const listItems = Array.isArray(listRes.data?.rwa_assets)
      ? listRes.data.rwa_assets
      : [];

    const idSet = new Set<number>();
    for (const item of listItems) {
      const n = Number(item.rwa_id);
      if (item.has_tokens !== false && Number.isInteger(n) && n > 0) {
        idSet.add(n);
      }
    }
    const ids = Array.from(idSet).slice(0, 20);

    if (ids.length === 0) {
      return NextResponse.json({
        total_catalog_size: listRes.data?.total_size || 0,
        convert,
        amount,
        assets: [],
        telemetry: getTelemetryLog(),
      });
    }

    const chunks: number[][] = [];
    for (let i = 0; i < ids.length; i += 5) {
      chunks.push(ids.slice(i, i + 5));
    }

    const chunkResults = await Promise.all(
      chunks.map((chunk) => fetchQuoteChunk(chunk, convert))
    );
    const rawAssets = chunkResults.flat();

    if (rawAssets.length === 0) {
      throw new Error(
        "No quote data returned from /v5/real-world-assets/quotes/latest for IDs: " +
          ids.join(",")
      );
    }

    const analyzed = rawAssets
      .map((asset) => analyzeRwaAsset(asset, amount, convert))
      .sort((a, b) => (a.rwa_rank ?? 99999) - (b.rwa_rank ?? 99999));

    const totalWrappers = analyzed.reduce((sum, a) => sum + a.total_wrappers, 0);
    const totalGhosts = analyzed.reduce((sum, a) => sum + a.ghost_wrappers, 0);
    const totalUnitMismatch = analyzed.reduce(
      (sum, a) => sum + a.unit_mismatch_wrappers,
      0
    );
    const widestSpreadAsset =
      [...analyzed]
        .filter((a) => a.spread_pct !== null && a.comparable_wrappers >= 2)
        .sort((a, b) => (b.spread_pct || 0) - (a.spread_pct || 0))[0] || null;

    return NextResponse.json({
      total_catalog_size: listRes.data?.total_size || analyzed.length,
      convert,
      amount,
      summary: {
        monitored_assets: analyzed.length,
        total_wrappers: totalWrappers,
        ghost_wrappers: totalGhosts,
        unit_mismatch_wrappers: totalUnitMismatch,
        widest_spread_symbol: widestSpreadAsset?.symbol || null,
        widest_spread_pct: widestSpreadAsset?.spread_pct ?? null,
      },
      assets: analyzed,
      telemetry: getTelemetryLog(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load RWA radar";
    return NextResponse.json(
      { error: message, telemetry: getTelemetryLog() },
      { status: 500 }
    );
  }
}
