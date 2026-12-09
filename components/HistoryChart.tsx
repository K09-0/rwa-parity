"use client";

import React, { useState } from "react";

export interface HistoryPoint {
  timestamp: string;
  price: number | null;
  market_cap: number | null;
  volume_24h: number | null;
}

interface HistoryChartProps {
  data: HistoryPoint[];
  convert: string;
}

type MetricKey = "price" | "market_cap" | "volume_24h";

function fmtCompact(val: number, convert: string): string {
  const prefix = convert === "USD" ? "$" : convert === "EUR" ? "€" : "";
  const suffix = convert === "BTC" || convert === "USDT" ? " " + convert : "";
  if (Math.abs(val) >= 1e9) return prefix + (val / 1e9).toFixed(2) + "B" + suffix;
  if (Math.abs(val) >= 1e6) return prefix + (val / 1e6).toFixed(2) + "M" + suffix;
  if (Math.abs(val) >= 1e3) return prefix + (val / 1e3).toFixed(2) + "K" + suffix;
  if (Math.abs(val) < 1) return prefix + val.toFixed(5) + suffix;
  return prefix + val.toFixed(2) + suffix;
}

export default function HistoryChart({ data, convert }: HistoryChartProps) {
  const [metric, setMetric] = useState<MetricKey>("price");
  const [range, setRange] = useState<7 | 30>(30);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const sliced = data.slice(-range);
  const validPoints = sliced.filter(
    (p) => typeof p[metric] === "number" && Number.isFinite(p[metric] as number)
  );

  if (validPoints.length < 2) {
    return (
      <div className="border border-zinc-800 bg-[#0D0D0D] p-4 text-xs text-zinc-400">
        No multi-day historical series returned for this metric by /v5/real-world-assets/quotes/historical.
      </div>
    );
  }

  const values = validPoints.map((p) => p[metric] as number);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const span = maxVal - minVal || Math.max(Math.abs(maxVal) * 0.01, 1);

  const width = 560;
  const height = 160;
  const padX = 10;
  const padY = 14;

  const coords = validPoints.map((p, i) => {
    const x = padX + (i / (validPoints.length - 1)) * (width - padX * 2);
    const norm = ((p[metric] as number) - minVal) / span;
    const y = height - padY - norm * (height - padY * 2);
    return { x, y, point: p, val: p[metric] as number };
  });

  const linePoints = coords.map((c) => c.x.toFixed(1) + "," + c.y.toFixed(1)).join(" ");
  const areaPoints =
    coords[0].x.toFixed(1) +
    "," +
    (height - padY) +
    " " +
    linePoints +
    " " +
    coords[coords.length - 1].x.toFixed(1) +
    "," +
    (height - padY);

  const active = hoverIdx !== null && coords[hoverIdx] ? coords[hoverIdx] : coords[coords.length - 1];
  const firstVal = values[0];
  const lastVal = values[values.length - 1];
  const changePct = firstVal > 0 ? ((lastVal - firstVal) / firstVal) * 100 : 0;

  return (
    <div className="border border-zinc-800 bg-[#0D0D0D] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-zinc-500">
            HISTORICAL COMPOSITE (/v5/quotes/historical)
          </div>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold text-white">
              {fmtCompact(active.val, convert)}
            </span>
            <span
              className={
                "font-mono text-xs " +
                (changePct < 0 ? "text-[#FF0022]" : "text-zinc-300")
              }
            >
              {(changePct >= 0 ? "+" : "") + changePct.toFixed(2) + "% (" + range + "D)"}
            </span>
            <span className="font-mono text-[11px] text-zinc-500">
              {active.point.timestamp.slice(0, 10)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              ["price", "PRICE"],
              ["volume_24h", "VOL 24H"],
              ["market_cap", "MCAP"],
            ] as Array<[MetricKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setMetric(key)}
              className={
                "px-2 py-1 font-mono text-[10px] uppercase tracking-wider border transition " +
                (metric === key
                  ? "border-white bg-white text-black font-bold"
                  : "border-zinc-800 bg-black text-zinc-400 hover:border-zinc-600")
              }
            >
              {label}
            </button>
          ))}
          <div className="mx-1 h-4 w-[1px] bg-zinc-800" />
          {([7, 30] as Array<7 | 30>).map((d) => (
            <button
              key={d}
              onClick={() => setRange(d)}
              className={
                "px-2 py-1 font-mono text-[10px] border transition " +
                (range === d
                  ? "border-[#FF0022] bg-[#FF0022] text-white font-bold"
                  : "border-zinc-800 bg-black text-zinc-400 hover:border-zinc-600")
              }
            >
              {d + "D"}
            </button>
          ))}
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={"0 0 " + width + " " + height}
          className="h-40 w-full overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="rwaAreaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FF0022" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#FF0022" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          <line
            x1={padX}
            y1={padY}
            x2={width - padX}
            y2={padY}
            stroke="#222222"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={height / 2}
            x2={width - padX}
            y2={height / 2}
            stroke="#1C1C1C"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={height - padY}
            x2={width - padX}
            y2={height - padY}
            stroke="#222222"
          />

          <polygon points={areaPoints} fill="url(#rwaAreaGrad)" />
          <polyline
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2"
            points={linePoints}
          />

          <circle
            cx={active.x}
            cy={active.y}
            r="4"
            fill="#FF0022"
            stroke="#FFFFFF"
            strokeWidth="1.5"
          />

          {coords.map((c, idx) => (
            <rect
              key={c.point.timestamp}
              x={c.x - width / coords.length / 2}
              y={0}
              width={width / coords.length}
              height={height}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(idx)}
            />
          ))}
        </svg>

        <div className="mt-1 flex justify-between font-mono text-[10px] text-zinc-500">
          <span>{"LOW: " + fmtCompact(minVal, convert)}</span>
          <span>{"HIGH: " + fmtCompact(maxVal, convert)}</span>
        </div>
      </div>
    </div>
  );
}
