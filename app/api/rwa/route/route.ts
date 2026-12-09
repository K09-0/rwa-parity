import { NextRequest, NextResponse } from "next/server";
import { analyzeRwaAsset, cmcFetch, RawRwaQuoteAsset } from "@/lib/cmc";

export const dynamic = "force-dynamic";

const ALLOWED_CONVERTS = new Set(["USD", "EUR", "BTC", "USDT"]);

/**
 * Agent-Ready Smart Router JSON API
 * Example: GET /api/rwa/route?symbol=GOLD&amount=10000&convert=USD
 * Example: GET /api/rwa/route?rwa_id=1&amount=10000&convert=USD
 */
export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    let rwaId = sp.get("rwa_id");
    const symbol = (sp.get("symbol") || "").trim().toUpperCase();
    const amount = Number(sp.get("amount") || "10000");
    const rawConvert = (sp.get("convert") || "USD").toUpperCase();
    const convert = ALLOWED_CONVERTS.has(rawConvert) ? rawConvert : "USD";

    const endpointsUsed: string[] = [];

    if (!rwaId && symbol) {
      let mapItems: Array<{ rwa_id: number; symbol: string; has_tokens?: boolean }> = [];
      try {
        const mapRes = await cmcFetch<{
          rwa_assets?: Array<{ rwa_id: number; symbol: string; has_tokens?: boolean }>;
        }>("/v5/real-world-assets/map?limit=500", 600);
        endpointsUsed.push("/v5/real-world-assets/map");
        mapItems = mapRes.data?.rwa_assets || [];
      } catch {
        const fallbackMap = await cmcFetch<{
          rwa_assets?: Array<{ rwa_id: number; symbol: string; has_tokens?: boolean }>;
        }>("/v5/real-world-assets/map?limit=100", 600);
        endpointsUsed.push("/v5/real-world-assets/map");
        mapItems = fallbackMap.data?.rwa_assets || [];
      }

      const match =
        mapItems.find(
          (a) => a.symbol?.toUpperCase() === symbol && a.has_tokens !== false
        ) || mapItems.find((a) => a.symbol?.toUpperCase() === symbol);

      if (!match) {
        return NextResponse.json(
          { error: "No tokenized RWA found for symbol " + symbol },
          { status: 404 }
        );
      }
      rwaId = String(match.rwa_id);
    }

    if (!rwaId) {
      rwaId = "1";
    }

    let quoteRes;
    try {
      quoteRes = await cmcFetch<{ rwa_assets?: RawRwaQuoteAsset[] }>(
        "/v5/real-world-assets/quotes/latest?rwa_id=" +
          encodeURIComponent(rwaId) +
          "&convert=" +
          convert +
          "&skip_invalid=true",
        60
      );
    } catch {
      quoteRes = await cmcFetch<{ rwa_assets?: RawRwaQuoteAsset[] }>(
        "/v5/real-world-assets/quotes/latest?rwa_id=" +
          encodeURIComponent(rwaId) +
          "&convert=" +
          convert,
        60
      );
    }
    endpointsUsed.push("/v5/real-world-assets/quotes/latest");

    const rawAsset = quoteRes.data?.rwa_assets?.[0];
    if (!rawAsset) {
      return NextResponse.json({ error: "Asset not found" }, { status: 404 });
    }

    const analyzed = analyzeRwaAsset(rawAsset, amount, convert);

    // Enrich recommended wrapper with on-chain contract via v2 bridge
    if (analyzed.recommended_wrapper?.crypto_id) {
      try {
        const cid = analyzed.recommended_wrapper.crypto_id;
        const bridge = await cmcFetch<
          Record<
            string,
            {
              platform?: { name?: string; token_address?: string };
              urls?: { explorer?: string[] };
            }
          >
        >("/v2/cryptocurrency/info?id=" + cid, 600);
        endpointsUsed.push("/v2/cryptocurrency/info");
        const info = bridge.data?.[String(cid)];
        if (info) {
          analyzed.recommended_wrapper.platform_name = info.platform?.name || null;
          analyzed.recommended_wrapper.contract_address =
            info.platform?.token_address || null;
          analyzed.recommended_wrapper.explorer_url = info.urls?.explorer?.[0] || null;
        }
      } catch {
        // Non-fatal
      }
    }

    return NextResponse.json(
      {
        service: "RWA Parity Smart Router",
        query: { rwa_id: analyzed.rwa_id, symbol: analyzed.symbol, amount, convert },
        benchmark_price: analyzed.benchmark_price,
        spread_pct_1to1: analyzed.spread_pct,
        comparable_wrappers: analyzed.comparable_wrappers,
        unit_mismatch_wrappers_excluded: analyzed.unit_mismatch_wrappers,
        ghost_wrappers_excluded: analyzed.ghost_wrappers,
        estimated_savings_vs_worst: analyzed.max_savings_on_amount,
        recommended_wrapper: analyzed.recommended_wrapper,
        worst_priced_wrapper: analyzed.worst_wrapper,
        all_wrappers: analyzed.wrappers,
        cmc_endpoints_used: endpointsUsed,
        last_updated: analyzed.last_updated,
      },
      {
        headers: {
          "Access-Control-Allow-Origin": "*",
        },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Router error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
