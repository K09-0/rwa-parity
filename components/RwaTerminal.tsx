"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  AnalyzedRwaAsset,
  AnalyzedWrapper,
  TelemetryEntry,
} from "@/lib/cmc";
import HistoryChart, { HistoryPoint } from "./HistoryChart";

interface RadarResponse {
  total_catalog_size: number;
  convert: string;
  amount: number;
  summary?: {
    monitored_assets: number;
    total_wrappers: number;
    ghost_wrappers: number;
    unit_mismatch_wrappers?: number;
    widest_spread_symbol: string | null;
    widest_spread_pct: number | null;
  };
  assets: AnalyzedRwaAsset[];
  telemetry: TelemetryEntry[];
  error?: string;
}

interface DetailResponse {
  asset: AnalyzedRwaAsset;
  metadata: {
    website: string | null;
    primary_exchange: string | null;
    industry: string | null;
    founded: string | number | null;
    cik: string | null;
    summary: string | null;
    date_added: string | null;
  } | null;
  history: HistoryPoint[];
  telemetry: TelemetryEntry[];
  error?: string;
}

interface IssuerSummary {
  name: string;
  website: string | null;
  logo: string | null;
  issuer_id: string;
  num_tokens: number;
}

interface IssuerDetail {
  name: string;
  website: string | null;
  issuer_id: string;
  num_tokens: number;
  tokens: Array<{
    name: string;
    symbol: string;
    crypto_id: number;
    rwa_id: number;
  }>;
}

interface SearchItem {
  rwa_id: number;
  name: string;
  symbol: string;
  asset_type: string;
  rwa_rank: number | null;
  has_tokens: boolean;
}

const ASSET_TYPES = [
  { id: "all", label: "ALL CLASSES" },
  { id: "commodity", label: "COMMODITY" },
  { id: "stock", label: "STOCK" },
  { id: "etf", label: "ETF" },
  { id: "government_security", label: "TREASURIES" },
  { id: "currency", label: "CURRENCY" },
  { id: "real_estate", label: "REAL ESTATE" },
];

const CONVERTS = ["USD", "EUR", "BTC", "USDT"];
const FIAT_PRESETS = [1000, 10000, 50000, 250000];
const BTC_PRESETS = [0.1, 0.5, 1, 5];

function fmtMoney(val: number | null, convert: string): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (convert === "BTC") {
    if (Math.abs(val) >= 1000) {
      return (
        val.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }) + " BTC"
      );
    }
    if (Math.abs(val) >= 1) return val.toFixed(4) + " BTC";
    if (Math.abs(val) >= 0.01) return val.toFixed(4) + " BTC";
    if (Math.abs(val) >= 0.001) return val.toFixed(5) + " BTC";
    return val.toFixed(6) + " BTC";
  }

  const prefix = convert === "USD" ? "$" : convert === "EUR" ? "€" : "";
  const suffix = convert === "USDT" ? " USDT" : "";
  if (Math.abs(val) >= 1e9) return prefix + (val / 1e9).toFixed(2) + "B" + suffix;
  if (Math.abs(val) >= 1e6) return prefix + (val / 1e6).toFixed(2) + "M" + suffix;
  if (Math.abs(val) >= 1e3)
    return (
      prefix +
      val.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
      suffix
    );
  if (Math.abs(val) < 0.01 && val !== 0) return prefix + val.toFixed(6) + suffix;
  if (Math.abs(val) < 1 && val !== 0) return prefix + val.toFixed(4) + suffix;
  return prefix + val.toFixed(2) + suffix;
}

function shortAddr(addr: string | null | undefined): string {
  if (!addr) return "";
  if (addr.length <= 14) return addr;
  return addr.slice(0, 6) + "..." + addr.slice(-4);
}

function tierBadgeClass(tier: AnalyzedWrapper["liquidity_tier"]): string {
  if (tier === "DEEP") return "border-white text-white bg-zinc-900";
  if (tier === "MODERATE") return "border-amber-500 text-amber-400 bg-amber-950/30";
  if (tier === "THIN") return "border-[#FF0022] text-[#FF0022] bg-[#FF0022]/10";
  return "border-zinc-700 text-zinc-500 bg-zinc-950";
}

export default function RwaTerminal() {
  const [convert, setConvert] = useState("USD");
  const [amount, setAmount] = useState(10000);
  const [amountInput, setAmountInput] = useState("10000");
  const [assetType, setAssetType] = useState("all");
  const [sortBy, setSortBy] = useState<"rank" | "spread" | "savings" | "volume">("rank");

  const [radar, setRadar] = useState<RadarResponse | null>(null);
  const [loadingRadar, setLoadingRadar] = useState(true);
  const [radarError, setRadarError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetryEntry[]>([]);
  const [showProof, setShowProof] = useState(false);

  const [selectedRwaId, setSelectedRwaId] = useState<number | null>(null);
  const [detail, setDetail] = useState<DetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  const [showIssuers, setShowIssuers] = useState(false);
  const [issuers, setIssuers] = useState<IssuerSummary[]>([]);
  const [loadingIssuers, setLoadingIssuers] = useState(false);
  const [selectedIssuer, setSelectedIssuer] = useState<IssuerDetail | null>(null);
  const [loadingIssuerDetail, setLoadingIssuerDetail] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchItem[]>([]);
  const [searching, setSearching] = useState(false);

  const activePresets = convert === "BTC" ? BTC_PRESETS : FIAT_PRESETS;
  const minVisibleSavings = convert === "BTC" ? 0.000001 : 0.01;

  const handleConvertChange = (nextConvert: string) => {
    if (nextConvert === convert) return;
    if (nextConvert === "BTC") {
      setAmount(0.5);
      setAmountInput("0.5");
    } else if (convert === "BTC") {
      setAmount(10000);
      setAmountInput("10000");
    }
    setConvert(nextConvert);
  };

  const loadRadar = useCallback(async (c: string, amt: number) => {
    setLoadingRadar(true);
    setRadarError(null);
    try {
      const res = await fetch(
        "/api/rwa/radar?convert=" + encodeURIComponent(c) + "&amount=" + amt
      );
      const data: RadarResponse = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "API request failed");
      }
      setRadar(data);
      if (Array.isArray(data.telemetry)) setTelemetry(data.telemetry);
    } catch (e) {
      setRadarError(e instanceof Error ? e.message : "Failed to fetch live CMC data");
    } finally {
      setLoadingRadar(false);
    }
  }, []);

  useEffect(() => {
    loadRadar(convert, amount);
  }, [convert, amount, loadRadar]);

  const openAssetDetail = useCallback(
    async (rwaId: number) => {
      setSelectedRwaId(rwaId);
      setLoadingDetail(true);
      setDetail(null);
      try {
        const res = await fetch(
          "/api/rwa/detail?rwa_id=" +
            rwaId +
            "&convert=" +
            encodeURIComponent(convert) +
            "&amount=" +
            amount
        );
        const data: DetailResponse = await res.json();
        if (!res.ok || data.error) throw new Error(data.error || "Failed to load asset");
        setDetail(data);
        if (Array.isArray(data.telemetry)) setTelemetry(data.telemetry);
      } catch (e) {
        setDetail({
          asset: null as unknown as AnalyzedRwaAsset,
          metadata: null,
          history: [],
          telemetry: [],
          error: e instanceof Error ? e.message : "Error",
        });
      } finally {
        setLoadingDetail(false);
      }
    },
    [convert, amount]
  );

  const openIssuerById = useCallback(async (issuerId: string) => {
    setShowIssuers(true);
    setLoadingIssuerDetail(true);
    try {
      const res = await fetch(
        "/api/rwa/issuers?issuer_id=" + encodeURIComponent(issuerId)
      );
      const data = await res.json();
      if (data.issuer) setSelectedIssuer(data.issuer);
      if (Array.isArray(data.telemetry)) setTelemetry(data.telemetry);
    } finally {
      setLoadingIssuerDetail(false);
    }
  }, []);

  const openIssuersCatalog = useCallback(async () => {
    setShowIssuers(true);
    if (issuers.length > 0) return;
    setLoadingIssuers(true);
    try {
      const res = await fetch("/api/rwa/issuers");
      const data = await res.json();
      if (Array.isArray(data.issuers)) setIssuers(data.issuers);
      if (Array.isArray(data.telemetry)) setTelemetry(data.telemetry);
    } finally {
      setLoadingIssuers(false);
    }
  }, [issuers.length]);

  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          "/api/rwa/search?q=" + encodeURIComponent(trimmed)
        );
        const data = await res.json();
        if (Array.isArray(data.results)) setSearchResults(data.results);
        if (Array.isArray(data.telemetry)) setTelemetry(data.telemetry);
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const filteredAssets = useMemo(() => {
    const list = radar?.assets || [];
    const byType =
      assetType === "all"
        ? list
        : list.filter((a) => a.asset_type === assetType);

    return [...byType].sort((a, b) => {
      if (sortBy === "spread") return (b.spread_pct ?? -1) - (a.spread_pct ?? -1);
      if (sortBy === "savings")
        return (b.max_savings_on_amount ?? -1) - (a.max_savings_on_amount ?? -1);
      if (sortBy === "volume") return (b.volume_24h ?? -1) - (a.volume_24h ?? -1);
      return (a.rwa_rank ?? 99999) - (b.rwa_rank ?? 99999);
    });
  }, [radar, assetType, sortBy]);

  const applyCustomAmount = () => {
    const parsed = Number(amountInput.replace(",", ".").replace(/[^0-9.]/g, ""));
    if (Number.isFinite(parsed) && parsed > 0) {
      setAmount(parsed);
      setAmountInput(String(parsed));
    }
  };

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedAddr(text);
    setTimeout(() => setCopiedAddr(null), 1500);
  };

  const liveCreditsCount = telemetry.reduce((acc, t) => acc + (t.creditCount || 0), 0);

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white">
      {/* TOP BAR */}
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-[#0A0A0A]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center bg-[#FF0022] font-mono text-xs font-black text-white">
              RP
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-mono text-base font-black tracking-wider text-white">
                  RWA PARITY
                </h1>
                <span className="border border-[#FF0022] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF0022]">
                  CMC V5 LIVE
                </span>
              </div>
              <p className="font-mono text-[11px] text-zinc-400">
                Cross-Issuer Spread Scanner &amp; On-Chain Wrapper Router
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={openIssuersCatalog}
              className="border border-zinc-700 bg-[#121212] px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider text-white hover:border-white transition"
            >
              ISSUERS REGISTRY
            </button>
            <a
              href={"/api/rwa/route?rwa_id=1&amount=" + amount + "&convert=" + convert}
              target="_blank"
              rel="noreferrer"
              className="border border-zinc-700 bg-[#121212] px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-zinc-300 hover:border-white hover:text-white transition"
            >
              AGENT JSON API
            </a>
            <button
              onClick={() => setShowProof(true)}
              className="border border-[#FF0022] bg-[#FF0022] px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wider text-white hover:bg-white hover:text-black hover:border-white transition"
            >
              {"LIVE API PROOF (" + telemetry.length + ")"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6">
        {/* KPI STRIP */}
        <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="border border-zinc-800 bg-[#121212] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              CMC RWA CATALOG
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-white">
              {radar ? radar.total_catalog_size.toLocaleString("en-US") : "—"}
            </div>
            <div className="mt-1 font-mono text-[11px] text-zinc-400">
              via /v5/real-world-assets/assets/list
            </div>
          </div>

          <div className="border border-zinc-800 bg-[#121212] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              TRACKED WRAPPERS (TOP 20)
            </div>
            <div className="mt-1 font-mono text-2xl font-black text-white">
              {radar?.summary ? radar.summary.total_wrappers : "—"}
            </div>
            <div className="mt-1 font-mono text-[11px] text-zinc-400">
              multi-issuer tokens in live batch
            </div>
          </div>

          <div className="border border-zinc-800 bg-[#121212] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              WIDEST 1:1 VERIFIED SPREAD
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-black text-[#FF0022]">
                {radar?.summary?.widest_spread_pct != null
                  ? radar.summary.widest_spread_pct.toFixed(2) + "%"
                  : "—"}
              </span>
              {radar?.summary?.widest_spread_symbol && (
                <span className="font-mono text-xs font-bold text-white">
                  {radar.summary.widest_spread_symbol}
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[11px] text-zinc-400">
              scale-guarded (excludes 1g/fractional)
            </div>
          </div>

          <div className="border border-zinc-800 bg-[#121212] p-4">
            <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              ANOMALIES ISOLATED
            </div>
            <div className="mt-1 flex items-baseline gap-2 font-mono">
              <span className="text-2xl font-black text-amber-400">
                {radar?.summary
                  ? (radar.summary.ghost_wrappers || 0) +
                    (radar.summary.unit_mismatch_wrappers || 0)
                  : "—"}
              </span>
              {radar?.summary && (
                <span className="text-[11px] text-zinc-400">
                  {radar.summary.ghost_wrappers +
                    " ghost • " +
                    (radar.summary.unit_mismatch_wrappers || 0) +
                    " unit"}
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[11px] text-zinc-400">
              null price &amp; 1g-vs-1oz traps caught
            </div>
          </div>
        </section>

        {/* CONTROLS BAR */}
        <section className="mb-5 border border-zinc-800 bg-[#121212] p-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Search via 0-credit /map */}
            <div className="relative lg:col-span-4">
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                SEARCH 7,800+ RWAS (0-CREDIT /V5/MAP)
              </label>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Type GOLD, NVDA, AAPL, TSLA, SPY..."
                className="w-full border border-zinc-700 bg-[#0A0A0A] px-3 py-2 font-mono text-xs text-white placeholder-zinc-600 focus:border-[#FF0022] focus:outline-none"
              />
              {(searching || searchResults.length > 0) && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-y-auto border border-zinc-700 bg-[#0A0A0A] shadow-2xl">
                  {searching && (
                    <div className="px-3 py-2 font-mono text-xs text-zinc-400">
                      Querying /v5/real-world-assets/map...
                    </div>
                  )}
                  {!searching &&
                    searchResults.map((item) => (
                      <button
                        key={item.rwa_id}
                        onClick={() => {
                          setSearchQuery("");
                          setSearchResults([]);
                          openAssetDetail(item.rwa_id);
                        }}
                        className="flex w-full items-center justify-between border-b border-zinc-900 px-3 py-2 text-left hover:bg-zinc-900"
                      >
                        <div>
                          <span className="font-mono text-xs font-bold text-white">
                            {item.symbol}
                          </span>
                          <span className="ml-2 text-xs text-zinc-400">{item.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] uppercase text-zinc-500">
                            {item.asset_type}
                          </span>
                          <span
                            className={
                              "px-1.5 py-0.5 font-mono text-[9px] " +
                              (item.has_tokens
                                ? "bg-white text-black font-bold"
                                : "border border-zinc-700 text-zinc-500")
                            }
                          >
                            {item.has_tokens ? "TOKENIZED" : "NO TOKENS"}
                          </span>
                        </div>
                      </button>
                    ))}
                </div>
              )}
            </div>

            {/* Trade Size Input */}
            <div className="lg:col-span-5">
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                SIMULATED TRADE SIZE ({convert}) — CALCULATES REAL ENTRY SAVINGS &amp; IMPACT
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex">
                  <input
                    type="text"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") applyCustomAmount();
                    }}
                    className="w-28 border border-zinc-700 bg-[#0A0A0A] px-2.5 py-2 font-mono text-xs text-white focus:border-white focus:outline-none"
                  />
                  <button
                    onClick={applyCustomAmount}
                    className="border border-l-0 border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-[11px] font-bold uppercase text-white hover:bg-white hover:text-black transition"
                  >
                    SET
                  </button>
                </div>
                {activePresets.map((preset) => (
                  <button
                    key={preset}
                    onClick={() => {
                      setAmount(preset);
                      setAmountInput(String(preset));
                    }}
                    className={
                      "border px-2.5 py-2 font-mono text-[11px] transition " +
                      (amount === preset
                        ? "border-white bg-white text-black font-bold"
                        : "border-zinc-800 bg-[#0A0A0A] text-zinc-400 hover:border-zinc-600")
                    }
                  >
                    {preset >= 1000 ? preset / 1000 + "K" : String(preset)}
                  </button>
                ))}
              </div>
            </div>

            {/* Currency Convert */}
            <div className="lg:col-span-3">
              <label className="mb-1 block font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                QUOTE CURRENCY (CONVERT)
              </label>
              <div className="grid grid-cols-4 gap-1">
                {CONVERTS.map((c) => (
                  <button
                    key={c}
                    onClick={() => handleConvertChange(c)}
                    className={
                      "border py-2 font-mono text-xs font-bold transition " +
                      (convert === c
                        ? "border-[#FF0022] bg-[#FF0022] text-white"
                        : "border-zinc-800 bg-[#0A0A0A] text-zinc-400 hover:border-zinc-600")
                    }
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Class Filter + Sort */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-3">
            <div className="flex flex-wrap gap-1.5">
              {ASSET_TYPES.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setAssetType(t.id)}
                  className={
                    "border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition " +
                    (assetType === t.id
                      ? "border-white bg-white text-black font-bold"
                      : "border-zinc-800 bg-[#0A0A0A] text-zinc-400 hover:border-zinc-600")
                  }
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 font-mono text-[11px]">
              <span className="text-zinc-500">SORT:</span>
              {(
                [
                  ["rank", "RANK"],
                  ["spread", "SPREAD %"],
                  ["savings", "SAVINGS"],
                  ["volume", "VOL 24H"],
                ] as Array<["rank" | "spread" | "savings" | "volume", string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setSortBy(key)}
                  className={
                    "px-2 py-1 border transition " +
                    (sortBy === key
                      ? "border-[#FF0022] text-[#FF0022] font-bold"
                      : "border-zinc-800 text-zinc-400 hover:border-zinc-600")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ERROR STATE */}
        {radarError && (
          <div className="mb-5 border border-[#FF0022] bg-[#FF0022]/10 p-4 font-mono text-xs text-white">
            <div className="font-bold text-[#FF0022]">CMC API ERROR</div>
            <div className="mt-1">{radarError}</div>
            <div className="mt-2 text-zinc-400">
              Check that CMC_PRO_API_KEY is set in .env.local (local) or Vercel Environment Variables.
            </div>
          </div>
        )}

        {/* MAIN RADAR TABLE */}
        <section className="border border-zinc-800 bg-[#121212]">
          <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
            <div>
              <h2 className="font-mono text-xs font-bold uppercase tracking-widest text-white">
                LIVE CROSS-ISSUER PARITY RADAR
              </h2>
              <p className="font-mono text-[11px] text-zinc-500">
                Scale-Parity Guard automatically isolates non-1:1 units (e.g. 1g gold vs 1oz) and null-priced ghost wrappers.
              </p>
            </div>
            <button
              onClick={() => loadRadar(convert, amount)}
              className="border border-zinc-700 px-2.5 py-1 font-mono text-[10px] uppercase text-zinc-300 hover:border-white hover:text-white"
            >
              {loadingRadar ? "SYNCING..." : "REFRESH"}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-zinc-800 bg-[#0D0D0D] font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">ASSET</th>
                  <th className="px-4 py-3">CLASS</th>
                  <th className="px-4 py-3 text-right">CMC BENCHMARK</th>
                  <th className="px-4 py-3 text-center">1:1 WRAPPERS</th>
                  <th className="px-4 py-3 text-right">1:1 SPREAD</th>
                  <th className="px-4 py-3 text-right">BEST ROUTE</th>
                  <th className="px-4 py-3 text-right">EST. SAVINGS</th>
                  <th className="px-4 py-3 text-right">24H VOLUME</th>
                  <th className="px-4 py-3 text-right">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-900 font-mono text-xs">
                {loadingRadar && !radar && (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-zinc-400">
                      Fetching live RWA batch from CoinMarketCap v5 API...
                    </td>
                  </tr>
                )}
                {!loadingRadar && filteredAssets.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-zinc-500">
                      No assets match this class in the top 20 batch. Use the /v5/map search bar above to query all 7,800+ RWAs.
                    </td>
                  </tr>
                )}
                {filteredAssets.map((asset) => {
                  const spreadHigh = (asset.spread_pct ?? 0) >= 0.5;
                  return (
                    <tr
                      key={asset.rwa_id}
                      onClick={() => openAssetDetail(asset.rwa_id)}
                      className="cursor-pointer transition hover:bg-zinc-900/70"
                    >
                      <td className="px-4 py-3 text-zinc-500">
                        {asset.rwa_rank ?? "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-white">{asset.symbol}</div>
                        <div className="max-w-[180px] truncate text-[11px] text-zinc-500">
                          {asset.name}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="border border-zinc-800 bg-black px-2 py-0.5 text-[10px] uppercase text-zinc-400">
                          {asset.asset_type.replace("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-white">
                        {fmtMoney(asset.benchmark_price, convert)}
                      </td>
                      <td className="px-4 py-3 text-center tabular-nums">
                        <span className="text-white">{asset.comparable_wrappers}</span>
                        <span className="text-zinc-600">{" / " + asset.total_wrappers}</span>
                        {(asset.ghost_wrappers > 0 || asset.unit_mismatch_wrappers > 0) && (
                          <div className="text-[10px] text-amber-400">
                            {[
                              asset.unit_mismatch_wrappers > 0
                                ? asset.unit_mismatch_wrappers + " non-1:1"
                                : null,
                              asset.ghost_wrappers > 0
                                ? asset.ghost_wrappers + " ghost"
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {asset.spread_pct !== null && asset.comparable_wrappers >= 2 ? (
                          <span
                            className={
                              "font-bold " +
                              (spreadHigh ? "text-[#FF0022]" : "text-zinc-300")
                            }
                          >
                            {asset.spread_pct.toFixed(2) + "%"}
                          </span>
                        ) : (
                          <span className="text-zinc-600">1 comparable</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {asset.recommended_wrapper ? (
                          <div>
                            <div className="font-bold text-white">
                              {asset.recommended_wrapper.symbol}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              {asset.recommended_wrapper.issuer_name}
                            </div>
                          </div>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {asset.max_savings_on_amount !== null &&
                        asset.max_savings_on_amount > minVisibleSavings ? (
                          <span className="font-bold text-white">
                            {"SAVE " + fmtMoney(asset.max_savings_on_amount, convert)}
                          </span>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-zinc-300">
                        {fmtMoney(asset.volume_24h, convert)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className="border border-zinc-700 px-2 py-1 text-[10px] uppercase text-white hover:border-[#FF0022]">
                          COMPARE →
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* FOOTER */}
        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-900 pt-4 font-mono text-[11px] text-zinc-500">
          <div>
            Powered by 7 Live CoinMarketCap Endpoints (/v5/real-world-assets/* + /v2/cryptocurrency/info bridge).
          </div>
          <div>
            {"Session CMC Credits Used: " + liveCreditsCount + " (60s/10m server cache active)"}
          </div>
        </footer>
      </main>

      {/* ASSET DETAIL & WRAPPER ROUTER DRAWER */}
      {selectedRwaId !== null && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/80 backdrop-blur-sm">
          <div className="h-full w-full max-w-3xl overflow-y-auto border-l border-zinc-800 bg-[#0A0A0A] p-6">
            <div className="mb-5 flex items-start justify-between border-b border-zinc-800 pb-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#FF0022]">
                  {"RWA ID #" + selectedRwaId + " • WRAPPER ARBITRAGE & ON-CHAIN AUDIT"}
                </div>
                <h2 className="mt-1 font-mono text-2xl font-black text-white">
                  {detail?.asset
                    ? detail.asset.symbol + " — " + detail.asset.name
                    : "Loading live RWA bundle..."}
                </h2>
              </div>
              <button
                onClick={() => setSelectedRwaId(null)}
                className="border border-zinc-700 px-3 py-1 font-mono text-xs text-white hover:border-[#FF0022] hover:bg-[#FF0022]"
              >
                CLOSE [ESC]
              </button>
            </div>

            {loadingDetail && (
              <div className="space-y-3 py-12 text-center font-mono text-xs text-zinc-400">
                <div>Calling /v5/quotes/latest + /v5/info + /v5/quotes/historical + /v2/cryptocurrency/info...</div>
              </div>
            )}

            {detail?.error && (
              <div className="border border-[#FF0022] bg-[#FF0022]/10 p-4 font-mono text-xs text-white">
                {detail.error}
              </div>
            )}

            {detail?.asset && (
              <div className="space-y-6">
                {/* RECOMMENDATION BANNER */}
                <div className="border border-white bg-[#121212] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
                        {"OPTIMAL 1:1 LIQUID WRAPPER FOR " + fmtMoney(amount, convert)}
                      </div>
                      {detail.asset.recommended_wrapper ? (
                        <div className="mt-1 flex flex-wrap items-baseline gap-2">
                          <span className="font-mono text-xl font-black text-white">
                            {detail.asset.recommended_wrapper.symbol}
                          </span>
                          <span className="font-mono text-sm text-zinc-300">
                            {fmtMoney(detail.asset.recommended_wrapper.price, convert)}
                          </span>
                          <span className="font-mono text-xs text-zinc-500">
                            {"by " + detail.asset.recommended_wrapper.issuer_name}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-1 font-mono text-sm text-[#FF0022]">
                          No active priced wrappers available for this asset.
                        </div>
                      )}
                    </div>

                    {detail.asset.max_savings_on_amount !== null &&
                      detail.asset.max_savings_on_amount > minVisibleSavings && (
                        <div className="border border-[#FF0022] bg-[#FF0022]/10 px-3 py-2 text-right font-mono">
                          <div className="text-[10px] uppercase text-zinc-300">
                            1:1 SAVINGS VS HIGHEST WRAPPER
                          </div>
                          <div className="text-lg font-black text-white">
                            {fmtMoney(detail.asset.max_savings_on_amount, convert)}
                          </div>
                        </div>
                      )}
                  </div>

                  {detail.asset.unit_mismatch_wrappers > 0 && (
                    <div className="mt-3 border border-amber-500/40 bg-amber-950/20 px-3 py-2 font-mono text-[11px] text-amber-300">
                      {"SCALE-PARITY GUARD: Excluded " +
                        detail.asset.unit_mismatch_wrappers +
                        " non-1:1 unit wrapper(s) (e.g. 1g vs 1oz or fractional shares) from spread/savings math to prevent false arbitrage alerts."}
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3 font-mono text-[11px] text-zinc-400">
                    <span>
                      {"CMC Composite Benchmark: " +
                        fmtMoney(detail.asset.benchmark_price, convert)}
                    </span>
                    <a
                      href={
                        "/api/rwa/route?rwa_id=" +
                        detail.asset.rwa_id +
                        "&amount=" +
                        amount +
                        "&convert=" +
                        convert
                      }
                      target="_blank"
                      rel="noreferrer"
                      className="text-white underline hover:text-[#FF0022]"
                    >
                      Open Agent JSON Route ↗
                    </a>
                  </div>
                </div>

                {/* HISTORICAL CHART */}
                <HistoryChart data={detail.history} convert={convert} />

                {/* ALL WRAPPERS COMPARISON TABLE */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-mono text-xs font-bold uppercase tracking-widest text-white">
                      {"ALL TOKENIZED WRAPPERS (" + detail.asset.wrappers.length + ") + V2 ON-CHAIN BRIDGE"}
                    </h3>
                    <span className="font-mono text-[10px] text-zinc-500">
                      Impact = Trade Size / 24h Volume
                    </span>
                  </div>

                  <div className="space-y-2">
                    {detail.asset.wrappers.map((w) => (
                      <div
                        key={w.crypto_id + "-" + w.symbol}
                        className={
                          "border p-3 font-mono text-xs " +
                          (w.is_recommended
                            ? "border-white bg-[#151515]"
                            : w.unit_mismatch
                            ? "border-amber-500/40 bg-[#100E0A]"
                            : "border-zinc-800 bg-[#0E0E0E]")
                        }
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            {w.logo ? (
                              <img
                                src={w.logo}
                                alt={w.symbol}
                                className="h-6 w-6 rounded-full border border-zinc-700"
                              />
                            ) : (
                              <div className="flex h-6 w-6 items-center justify-center border border-zinc-700 text-[9px] text-zinc-500">
                                {w.symbol.slice(0, 2)}
                              </div>
                            )}
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-white">{w.symbol}</span>
                                {w.is_recommended && (
                                  <span className="bg-white px-1.5 py-0.5 text-[9px] font-black text-black">
                                    BEST 1:1 LIQUID
                                  </span>
                                )}
                                {w.unit_mismatch && (
                                  <span className="border border-amber-400 bg-amber-950/60 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                    {w.unit_note || "NON-1:1 UNIT"}
                                  </span>
                                )}
                                <span
                                  className={
                                    "border px-1.5 py-0.5 text-[9px] font-bold " +
                                    tierBadgeClass(w.liquidity_tier)
                                  }
                                >
                                  {w.liquidity_tier +
                                    (w.impact_pct !== null && w.liquidity_tier !== "GHOST"
                                      ? " (" +
                                        (w.impact_pct < 0.01
                                          ? "<0.01%"
                                          : w.impact_pct.toFixed(2) + "%") +
                                        ")"
                                      : "")}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-zinc-400">
                                {w.name + " • "}
                                {w.issuer_id ? (
                                  <button
                                    onClick={() => openIssuerById(w.issuer_id!)}
                                    className="text-zinc-200 underline hover:text-[#FF0022]"
                                  >
                                    {w.issuer_name}
                                  </button>
                                ) : (
                                  <span className="text-amber-400">
                                    Unlinked Issuer in CMC
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="text-sm font-bold tabular-nums text-white">
                              {w.price !== null ? fmtMoney(w.price, convert) : "UNPRICED (NULL)"}
                            </div>
                            <div className="text-[10px] tabular-nums text-zinc-400">
                              {w.unit_mismatch
                                ? "Excluded from 1:1 spread"
                                : w.deviation_vs_benchmark_pct !== null
                                ? (w.deviation_vs_benchmark_pct >= 0 ? "+" : "") +
                                  w.deviation_vs_benchmark_pct.toFixed(2) +
                                  "% vs avg"
                                : "No live quote"}
                            </div>
                          </div>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2 text-[11px] text-zinc-400">
                          <div className="flex flex-wrap gap-4">
                            <span>{"24H VOL: " + fmtMoney(w.volume_24h, convert)}</span>
                            <span>{"MCAP: " + fmtMoney(w.market_cap, convert)}</span>
                            {!w.unit_mismatch &&
                              w.savings_vs_worst !== null &&
                              w.savings_vs_worst > minVisibleSavings && (
                                <span className="text-white">
                                  {"SAVES " + fmtMoney(w.savings_vs_worst, convert)}
                                </span>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            {w.platform_name && (
                              <span className="border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-200">
                                {w.platform_name}
                              </span>
                            )}
                            {w.contract_address && (
                              <button
                                onClick={() => copyText(w.contract_address!)}
                                className="border border-zinc-800 bg-black px-1.5 py-0.5 text-[10px] text-zinc-400 hover:border-white hover:text-white"
                                title={w.contract_address}
                              >
                                {copiedAddr === w.contract_address
                                  ? "COPIED"
                                  : shortAddr(w.contract_address)}
                              </button>
                            )}
                            {w.explorer_url && (
                              <a
                                href={w.explorer_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[10px] text-white underline hover:text-[#FF0022]"
                              >
                                Explorer ↗
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* TRADFI MARKETS & METADATA */}
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="border border-zinc-800 bg-[#0E0E0E] p-4 font-mono text-xs">
                    <div className="mb-2 text-[10px] uppercase tracking-widest text-zinc-500">
                      TRADFI REFERENCE VENUES (tradfi_markets[])
                    </div>
                    {detail.asset.tradfi_markets.length > 0 ? (
                      <div className="space-y-2">
                        {detail.asset.tradfi_markets.map((m, idx) => (
                          <a
                            key={idx}
                            href={m.market_url || "#"}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-between border border-zinc-800 px-3 py-2 hover:border-white"
                          >
                            <span className="text-white">
                              {(m.exchange?.name || "Venue") + " (" + (m.ticker || "") + ")"}
                            </span>
                            <span className="text-[10px] text-[#FF0022]">OPEN ↗</span>
                          </a>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[11px] text-zinc-500">
                        CMC returned an empty tradfi_markets[] array for this asset. Pricing is anchored on CMC average_tokenized_price.
                      </div>
                    )}
                  </div>

                  <div className="border border-zinc-800 bg-[#0E0E0E] p-4 font-mono text-xs">
                    <div className="mb-2 text-[10px] uppercase tracking-widest text-zinc-500">
                      ASSET METADATA (/v5/real-world-assets/info)
                    </div>
                    <div className="space-y-1 text-[11px] text-zinc-300">
                      <div>
                        <span className="text-zinc-500">Exchange: </span>
                        {detail.metadata?.primary_exchange || "N/A"}
                      </div>
                      <div>
                        <span className="text-zinc-500">Industry: </span>
                        {detail.metadata?.industry || "N/A"}
                      </div>
                      <div>
                        <span className="text-zinc-500">SEC CIK: </span>
                        {detail.metadata?.cik || "N/A (Non-Equity)"}
                      </div>
                      {detail.metadata?.summary && (
                        <p className="mt-2 border-t border-zinc-800 pt-2 font-sans text-xs leading-relaxed text-zinc-400">
                          {detail.metadata.summary}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ISSUERS REGISTRY MODAL */}
      {showIssuers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col border border-zinc-700 bg-[#0A0A0A]">
            <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-[#FF0022]">
                  /v5/real-world-assets/issuers/list + /issuers
                </div>
                <h2 className="font-mono text-lg font-black text-white">
                  RWA ISSUERS REGISTRY
                </h2>
              </div>
              <button
                onClick={() => {
                  setShowIssuers(false);
                  setSelectedIssuer(null);
                }}
                className="border border-zinc-700 px-3 py-1 font-mono text-xs text-white hover:border-[#FF0022] hover:bg-[#FF0022]"
              >
                CLOSE
              </button>
            </div>

            <div className="grid flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
              <div className="max-h-[70vh] overflow-y-auto border-b border-zinc-800 md:col-span-5 md:border-b-0 md:border-r">
                {loadingIssuers && (
                  <div className="p-4 font-mono text-xs text-zinc-400">
                    Loading issuers...
                  </div>
                )}
                {issuers.map((iss) => (
                  <button
                    key={iss.issuer_id}
                    onClick={() => openIssuerById(iss.issuer_id)}
                    className={
                      "flex w-full items-center justify-between border-b border-zinc-900 px-4 py-3 text-left font-mono text-xs transition hover:bg-zinc-900 " +
                      (selectedIssuer?.issuer_id === iss.issuer_id
                        ? "bg-zinc-900 border-l-2 border-l-[#FF0022]"
                        : "")
                    }
                  >
                    <div>
                      <div className="font-bold text-white">{iss.name}</div>
                      <div className="text-[10px] text-zinc-500">
                        {"id: " + iss.issuer_id.slice(0, 12) + "..."}
                      </div>
                    </div>
                    <span
                      className={
                        "px-2 py-0.5 text-[10px] font-bold " +
                        (iss.num_tokens > 0
                          ? "bg-white text-black"
                          : "border border-zinc-700 text-zinc-500")
                      }
                    >
                      {iss.num_tokens + " tokens"}
                    </span>
                  </button>
                ))}
              </div>

              <div className="max-h-[70vh] overflow-y-auto p-5 md:col-span-7">
                {loadingIssuerDetail && (
                  <div className="font-mono text-xs text-zinc-400">
                    Fetching issuer token roster from /v5/real-world-assets/issuers...
                  </div>
                )}
                {!loadingIssuerDetail && !selectedIssuer && (
                  <div className="font-mono text-xs text-zinc-500">
                    Select any issuer on the left to inspect its full tokenized roster and jump straight to live spread analysis.
                  </div>
                )}
                {!loadingIssuerDetail && selectedIssuer && (
                  <div className="space-y-4 font-mono">
                    <div className="border-b border-zinc-800 pb-3">
                      <div className="text-lg font-black text-white">
                        {selectedIssuer.name}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        {"issuer_id (24-hex): " + selectedIssuer.issuer_id}
                      </div>
                      {selectedIssuer.website && (
                        <a
                          href={selectedIssuer.website}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block text-xs text-[#FF0022] underline"
                        >
                          {selectedIssuer.website}
                        </a>
                      )}
                    </div>

                    {!selectedIssuer.tokens || selectedIssuer.tokens.length === 0 ? (
                      <div className="border border-zinc-800 p-3 text-xs text-amber-400">
                        This issuer has 0 linked tokens in the current CMC catalog (handled gracefully).
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-[10px] uppercase text-zinc-500">
                          {"ISSUED TOKENS (SHOWING FIRST " +
                            selectedIssuer.tokens.length +
                            " OF " +
                            selectedIssuer.num_tokens +
                            ")"}
                        </div>
                        {selectedIssuer.tokens.slice(0, 60).map((t) => (
                          <button
                            key={t.crypto_id + "-" + t.rwa_id}
                            onClick={() => {
                              setShowIssuers(false);
                              openAssetDetail(t.rwa_id);
                            }}
                            className="flex w-full items-center justify-between border border-zinc-900 bg-[#111111] px-3 py-2 text-left text-xs hover:border-white"
                          >
                            <div>
                              <span className="font-bold text-white">{t.symbol}</span>
                              <span className="ml-2 text-zinc-400">{t.name}</span>
                            </div>
                            <span className="text-[10px] text-[#FF0022]">
                              {"RWA #" + t.rwa_id + " →"}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* LIVE API PROOF & TELEMETRY DRAWER */}
      {showProof && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-sm">
          <div className="h-full w-full max-w-2xl overflow-y-auto border-l border-[#FF0022] bg-[#0A0A0A] p-6 font-mono">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-[#FF0022]">
                  REAL COINMARKETCAP API CALL EVIDENCE
                </div>
                <h2 className="text-lg font-black text-white">
                  LIVE SERVER TELEMETRY LOG
                </h2>
              </div>
              <button
                onClick={() => setShowProof(false)}
                className="border border-zinc-700 px-3 py-1 text-xs text-white hover:bg-[#FF0022] hover:border-[#FF0022]"
              >
                CLOSE
              </button>
            </div>

            <div className="mb-4 border border-zinc-800 bg-[#121212] p-3 text-[11px] text-zinc-300">
              All calls execute server-side via Next.js Route Handlers with <span className="text-white font-bold">X-CMC_PRO_API_KEY</span> kept strictly in server env. Notice CMC v5 returns <span className="text-[#FF0022]">error_code: &quot;0&quot;</span> (string) whereas v2 returns <span className="text-white">0</span> (number).
            </div>

            <div className="space-y-3">
              {telemetry.map((t) => (
                <div key={t.id} className="border border-zinc-800 bg-[#111111] p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-white break-all">{t.endpoint}</span>
                    <div className="flex items-center gap-2">
                      <span className="bg-white px-1.5 py-0.5 text-[10px] font-bold text-black">
                        {"HTTP " + t.httpStatus}
                      </span>
                      <span
                        className={
                          "border px-1.5 py-0.5 text-[10px] " +
                          (t.cached
                            ? "border-zinc-700 text-zinc-400"
                            : "border-[#FF0022] text-[#FF0022] font-bold")
                        }
                      >
                        {t.cached ? "CACHE HIT (0 cr)" : "LIVE (" + t.creditCount + " cr)"}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-4 text-[10px] text-zinc-500">
                    <span>{"Latency: " + t.latencyMs + "ms"}</span>
                    <span>{"error_code: " + JSON.stringify(t.errorCode)}</span>
                    <span>{"Timestamp: " + t.timestamp}</span>
                  </div>
                  {t.samplePreview !== undefined && (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-[10px] text-zinc-400 hover:text-white">
                        Inspect Live JSON Payload
                      </summary>
                      <pre className="mt-2 max-h-48 overflow-auto border border-zinc-900 bg-black p-2 text-[10px] text-zinc-300">
                        {JSON.stringify(t.samplePreview, null, 2)}
                      </pre>
                    </details>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
