import { NextRequest, NextResponse } from "next/server";
import {
  analyzeRwaAsset,
  cmcFetch,
  getTelemetryLog,
  RawRwaQuoteAsset,
  toNum,
} from "@/lib/cmc";

export const dynamic = "force-dynamic";

const ALLOWED_CONVERTS = new Set(["USD", "EUR", "BTC", "USDT"]);

interface CryptoV2Info {
  id?: number;
  logo?: string;
  platform?: {
    name?: string;
    symbol?: string;
    token_address?: string;
  } | null;
  contract_address?: Array<{
    contract_address?: string;
    platform?: {
      name?: string;
    };
  }>;
  urls?: {
    website?: string[];
    explorer?: string[];
  };
}

interface HistPayload {
  rwa_assets?: Array<{
    quotes?: Array<{
      timestamp: string;
      convert_symbol?: string;
      average_tokenized_price: number | null;
      tokenized_market_cap: number | null;
      tokenized_volume_24h: number | null;
    }>;
  }>;
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const rwaId = sp.get("rwa_id");
    if (!rwaId || !/^\d+$/.test(rwaId)) {
      return NextResponse.json({ error: "Valid numeric rwa_id is required" }, { status: 400 });
    }

    const rawConvert = (sp.get("convert") || "USD").toUpperCase();
    const convert = ALLOWED_CONVERTS.has(rawConvert) ? rawConvert : "USD";
    const amount = Number(sp.get("amount") || "10000");

    const fetchHistSafe = async (): Promise<HistPayload> => {
      try {
        const res = await cmcFetch<HistPayload>(
          "/v5/real-world-assets/quotes/historical?rwa_id=" +
            rwaId +
            "&count=30&convert=" +
            convert,
          300
        );
        return res.data;
      } catch {
        const fallback = await cmcFetch<HistPayload>(
          "/v5/real-world-assets/quotes/historical?rwa_id=" + rwaId + "&count=14",
          300
        );
        return fallback.data;
      }
    };

    const [quoteSettled, infoSettled, histSettled] = await Promise.allSettled([
      cmcFetch<{ rwa_assets?: RawRwaQuoteAsset[] }>(
        "/v5/real-world-assets/quotes/latest?rwa_id=" +
          rwaId +
          "&convert=" +
          convert +
          "&skip_invalid=true",
        60
      ),
      cmcFetch<{ rwa_assets?: Array<Record<string, unknown>> }>(
        "/v5/real-world-assets/info?rwa_id=" + rwaId,
        600
      ),
      fetchHistSafe(),
    ]);

    if (quoteSettled.status !== "fulfilled") {
      throw quoteSettled.reason;
    }

    const rawAsset = quoteSettled.value.data?.rwa_assets?.[0];
    if (!rawAsset) {
      return NextResponse.json({ error: "RWA asset not found" }, { status: 404 });
    }

    const analyzed = analyzeRwaAsset(rawAsset, amount, convert);

    const cryptoIds = analyzed.wrappers
      .map((w) => w.crypto_id)
      .filter((id) => Number.isFinite(id) && id > 0)
      .slice(0, 15);

    if (cryptoIds.length > 0) {
      try {
        const bridgeRes = await cmcFetch<Record<string, CryptoV2Info>>(
          "/v2/cryptocurrency/info?id=" + cryptoIds.join(","),
          600
        );
        const bridgeMap = bridgeRes.data || {};
        for (const w of analyzed.wrappers) {
          const info = bridgeMap[String(w.crypto_id)];
          if (!info) continue;
          const firstContract = Array.isArray(info.contract_address)
            ? info.contract_address[0]
            : null;
          w.logo = info.logo || null;
          w.platform_name =
            info.platform?.name || firstContract?.platform?.name || null;
          w.contract_address =
            info.platform?.token_address || firstContract?.contract_address || null;
          w.explorer_url = info.urls?.explorer?.[0] || null;
          w.website_url = info.urls?.website?.[0] || null;
        }
      } catch {
        // Non-fatal
      }
    }

    const rawInfo =
      infoSettled.status === "fulfilled"
        ? infoSettled.value.data?.rwa_assets?.[0] || null
        : null;

    const aboutObj = (rawInfo?.about || {}) as Record<string, unknown>;
    const rawDesc = typeof aboutObj.description === "string" ? aboutObj.description : "";
    const firstParagraph =
      rawDesc
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 40 && !line.startsWith("#"))[0] || null;

    const metadata = rawInfo
      ? {
          website: (rawInfo.website || aboutObj.website || null) as string | null,
          primary_exchange: (rawInfo.primary_exchange || null) as string | null,
          industry: (rawInfo.industry || null) as string | null,
          founded: (rawInfo.founded || null) as string | number | null,
          cik: (rawInfo.cik || null) as string | null,
          summary: firstParagraph,
          date_added: (aboutObj.date_added || null) as string | null,
        }
      : null;

    let history: Array<{
      timestamp: string;
      price: number | null;
      market_cap: number | null;
      volume_24h: number | null;
    }> = [];

    if (histSettled.status === "fulfilled") {
      const rawQuotes = histSettled.value?.rwa_assets?.[0]?.quotes || [];
      history = rawQuotes
        .map((q) => ({
          timestamp: q.timestamp,
          price: toNum(q.average_tokenized_price),
          market_cap: toNum(q.tokenized_market_cap),
          volume_24h: toNum(q.tokenized_volume_24h),
        }))
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
    }

    return NextResponse.json({
      asset: analyzed,
      metadata,
      history,
      telemetry: getTelemetryLog(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load RWA detail";
    return NextResponse.json(
      { error: message, telemetry: getTelemetryLog() },
      { status: 500 }
    );
  }
}
