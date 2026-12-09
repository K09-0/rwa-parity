import { NextRequest, NextResponse } from "next/server";
import { cmcFetch, getTelemetryLog } from "@/lib/cmc";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const issuerId = req.nextUrl.searchParams.get("issuer_id");

    if (issuerId) {
      // Strictly preserve 24-char hex string issuer_id
      const detailRes = await cmcFetch<{
        name?: string;
        website?: string | null;
        logo?: string | null;
        issuer_id?: string;
        num_tokens?: number;
        total_size?: number;
        tokens?: Array<{
          name: string;
          symbol: string;
          crypto_id: number;
          rwa_id: number;
        }>;
      }>(
        "/v5/real-world-assets/issuers?issuer_id=" + encodeURIComponent(issuerId),
        600
      );

      return NextResponse.json({
        issuer: detailRes.data,
        telemetry: getTelemetryLog(),
      });
    }

    // Load full issuer catalog (currently 25 issuers -> 1 single credit!)
    const listRes = await cmcFetch<{
      total_size?: number;
      issuers?: Array<{
        name: string;
        website: string | null;
        logo: string | null;
        issuer_id: string;
        num_tokens: number;
      }>;
    }>("/v5/real-world-assets/issuers/list?limit=50", 600);

    const issuers = Array.isArray(listRes.data?.issuers)
      ? [...listRes.data.issuers].sort((a, b) => (b.num_tokens || 0) - (a.num_tokens || 0))
      : [];

    return NextResponse.json({
      total_size: listRes.data?.total_size || issuers.length,
      issuers,
      telemetry: getTelemetryLog(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load issuers";
    return NextResponse.json(
      { error: message, telemetry: getTelemetryLog() },
      { status: 500 }
    );
  }
}
