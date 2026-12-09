import { NextRequest, NextResponse } from "next/server";
import { cmcFetch, getTelemetryLog } from "@/lib/cmc";

export const dynamic = "force-dynamic";

interface MapItem {
  rwa_id: number;
  name: string;
  symbol: string;
  slug: string;
  asset_type: string;
  rwa_rank: number | null;
  has_tokens: boolean;
}

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

    let mapRes;
    try {
      mapRes = await cmcFetch<{ total_size?: number; rwa_assets?: MapItem[] }>(
        "/v5/real-world-assets/map?limit=500",
        600
      );
    } catch {
      mapRes = await cmcFetch<{ total_size?: number; rwa_assets?: MapItem[] }>(
        "/v5/real-world-assets/map?limit=100",
        600
      );
    }

    const all = Array.isArray(mapRes.data?.rwa_assets)
      ? mapRes.data.rwa_assets
      : [];

    const filtered = all
      .filter((item) => {
        if (!q) return item.has_tokens;
        return (
          (item.symbol && item.symbol.toLowerCase().includes(q)) ||
          (item.name && item.name.toLowerCase().includes(q)) ||
          String(item.rwa_id) === q
        );
      })
      .sort((a, b) => {
        if (a.has_tokens && !b.has_tokens) return -1;
        if (!a.has_tokens && b.has_tokens) return 1;
        return (a.rwa_rank ?? 999999) - (b.rwa_rank ?? 999999);
      })
      .slice(0, 15);

    return NextResponse.json({
      total_map_size: mapRes.data?.total_size || all.length,
      results: filtered,
      telemetry: getTelemetryLog(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Search failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
