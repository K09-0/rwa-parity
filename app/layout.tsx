import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RWA Parity — Live CoinMarketCap v5 Cross-Issuer Spread & Wrapper Router",
  description:
    "Compare tokenized Real World Asset wrappers across issuers, detect ghost liquidity, inspect on-chain contracts via CMC v5 -> v2 bridge, and calculate real entry savings.",
  other: {
    google: "notranslate",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      translate="no"
      className="dark notranslate"
      suppressHydrationWarning
    >
      <body
        className="min-h-screen bg-[#0A0A0A] text-white selection:bg-[#FF0022] selection:text-white notranslate"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
