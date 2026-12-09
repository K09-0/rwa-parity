**Live Demo:** https://rwa-parity-omega.vercel.app  
**Agent JSON API:** https://rwa-parity-omega.vercel.app

# RWA Parity — Live Cross-Issuer Spread Scanner & Wrapper Router

Built for **Build with CMC: API Hackathon Round 2 (Real World Assets Track)**.

When you want on-chain exposure to tokenized Gold, Apple, Nvidia, or U.S. Treasuries, the same underlying asset is issued by multiple competing providers (Paxos, Tether Holdings, Backed Assets, Dinari, Coinbase, etc.) with **different live prices, different 24h liquidity depth, mixed backing units (1g vs 1oz), and unpriced/ghost wrappers**.

**RWA Parity** turns CoinMarketCap's new v5 RWA API into an actionable execution router:
- **Live Cross-Issuer Parity Radar:** Scans top tokenized RWAs, computes real-time spreads across competing 1:1 wrappers, and surfaces dollar savings for your exact trade size.
- **Scale-Parity Guard (1g vs 1oz Protection):** Real-world CMC v5 data mixes 1-gram gold tokens (`CGO`, `VNXAU`) and 1-troy-ounce tokens (`PAXG`, `XAUt`) inside the same `rwa_id=1` array without a `unit_multiplier` field. Our guard automatically detects and isolates non-1:1 wrappers and null-priced **ghost wrappers** (`AAPL.D`) so spread and savings math stay 100% accurate.
- **Liquidity Impact Engine:** Computes order-to-volume impact (`DEEP`, `MODERATE`, `THIN`, `GHOST`) across `USD`, `EUR`, `BTC`, and `USDT` (`convert`).
- **30-Day Composite History:** Powered by the brand-new `/v5/real-world-assets/quotes/historical` endpoint for price, market cap, and 24h volume trends.
- **v5 RWA -> v2 Crypto On-Chain Bridge:** Compensates for `market-pairs` being gated above Startup tier by batch-joining `tokens[].crypto_id` into `/v2/cryptocurrency/info` to surface blockchain networks (Ethereum, XDC, Hyperliquid, Solana), smart contracts, and explorers in 1 credit.
- **Issuers Registry + Agent-Ready JSON API:** Explore all 25 RWA issuers or query `GET /api/rwa/route?symbol=GOLD&amount=10000&convert=USD` directly from trading scripts and AI agents.
- **Built-in Live API Proof Drawer:** Click **LIVE API PROOF** in the header to verify real server-side HTTP 200 responses, latencies, credit counts, and JSON payloads.

---

## CoinMarketCap API Endpoints Used (7 Live Endpoints)

| # | Endpoint | Tier / Credits | Role in RWA Parity |
|---|---|---|---|
| 1 | `GET /v5/real-world-assets/map` | Basic+ (0 credits) | Instant search across 7,811+ RWA assets by symbol, name, or `rwa_id` |
| 2 | `GET /v5/real-world-assets/assets/list` | Basic+ (1 credit) | Top ranked tokenized RWAs & total catalog counter |
| 3 | `GET /v5/real-world-assets/quotes/latest` | Basic+ (1 credit/chunk) | Multi-wrapper `tokens[]`, composite `average_tokenized_price`, `convert`, and `tradfi_markets[]` |
| 4 | `GET /v5/real-world-assets/quotes/historical` | Startup/Basic+ (1 credit) | 7D / 30D historical price, market cap, and 24h volume chart |
| 5 | `GET /v5/real-world-assets/info` | Basic+ (1 credit) | Asset metadata (`primary_exchange`, `industry`, `cik`, description) |
| 6 | `GET /v5/real-world-assets/issuers/list` & `/issuers` | Basic+ (1 credit) | Full 25-issuer directory & per-issuer token roster via 24-hex `issuer_id` |
| 7 | `GET /v2/cryptocurrency/info` | Basic+ (1 credit/batch) | **Cross-version bridge (`rwa_id -> crypto_id`)** for blockchain platform, contract address, and explorer links |

All CMC API keys stay strictly server-side in Next.js Route Handlers (`process.env.CMC_PRO_API_KEY`) with 60s / 10m in-memory caching.

---

## Real API Call Evidence

Verified live call from `GET /v5/real-world-assets/quotes/latest?rwa_id=1,3&convert=USD&skip_invalid=true` (`HTTP 200`, `credit_count: 1`, `2026-12-09T20:17:31.962Z`):

~~~json
{
  "status": {
    "timestamp": "2026-12-09T20:17:31.962Z",
    "error_code": "0",
    "error_message": "",
    "elapsed": 7,
    "credit_count": 1
  },
  "data": {
    "rwa_assets": [
      {
        "rwa_id": 1,
        "symbol": "GOLD",
        "average_tokenized_price": 3753.9589207531826,
        "tokens": [
          {
            "symbol": "PAXG",
            "price": 3751.1960050230773,
            "crypto_id": 4705,
            "issuer_id": "68904c24abae9b5b9fb35815",
            "issuer_name": "Paxos",
            "volume_24h": 132816060.63
          },
          {
            "symbol": "XAUt",
            "price": 3756.7121084774526,
            "crypto_id": 5176,
            "issuer_id": "68904e9cabae9b5b9fb358ac",
            "issuer_name": "Tether Holdings",
            "volume_24h": 207512800.77
          }
        ]
      }
    ]
  }
}
~~~

---

## API Feedback (Real Production Findings from Building on v5 RWA)

**What worked great:**
- `rwa_id` provides a clean canonical anchor across fragmented issuer tickers (`AAPLX`, `AAPLc`, `AAPL.D`).
- `/v5/real-world-assets/map` at **0 credits** makes instant search across 7.8K+ assets effortless.
- Combining `/v5/real-world-assets/quotes/latest` with the new `/quotes/historical` and bridging via `crypto_id` into `/v2/cryptocurrency/info` unlocks end-to-end RWA routing in just a handful of credits.

**Actionable feedback for the CMC API team:**
1. **Mixed backing units inside `tokens[]` without a `unit_multiplier` field:** For Gold (`rwa_id=1`) and Silver, `tokens[]` mixes 1-gram wrappers (`CGO` ~$123, `VNXAU` ~$120) alongside 1-troy-ounce wrappers (`PAXG` ~$3,821, `XAUt` ~$3,818). Without a `backing_unit` / `unit_multiplier` field, naive price comparison produces false ~3,000% spreads. We built a **Scale-Parity Guard** to isolate these automatically.
2. **Type drift in `status.error_code`:** v1/v2 endpoints return numeric `0`, while v5 RWA endpoints return string `"0"`. Strictly typed SDKs checking `error_code === 0` silently treat valid v5 responses as failures.
3. **Undocumented strict parameter limits on batch `rwa_id`:** Sending 25 comma-separated `rwa_id`s to `/quotes/latest` returned a generic `Invalid parameter.` without specifying which parameter or limit was exceeded. Returning the failing field name in `error_message` would cut debugging time dramatically.
4. **`tradfi_markets[]` lacks spot prices & `tokens[]` includes unpriced ghosts:** `tradfi_markets[]` returns exchange links (and is empty for Gold) without TradFi spot prices or `market_status`, while `tokens[]` includes null-priced entries (`AAPL.D`). Adding `tradfi_price` and an optional `only_priced_tokens=true` filter would make v5 even stronger.
5. **Gated `market-pairs` on Startup tier:** Requiring Growth+ for `/v5/real-world-assets/market-pairs/list` forced us to bridge `crypto_id` to `/v2/cryptocurrency/info` to show chain and contract details.

---

## Local Setup

~~~bash
npm install
cp .env.example .env.local
# Add your CMC_PRO_API_KEY inside .env.local
npm run dev
~~~

Open `http://localhost:3000`.
