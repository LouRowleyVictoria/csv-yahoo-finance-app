/** Accepts "AAPL,MSFT,KO", one per line, quoted values, or a "Ticker"/"Symbol" header. */
export function parseTickers(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.replace(/^﻿/, "").split(/[\s,;\t]+/)) {
    const t = raw.replace(/^["']+|["']+$/g, "").trim().toUpperCase();
    if (!t || t === "TICKER" || t === "TICKERS" || t === "SYMBOL" || t === "SYMBOLS") continue;
    if (!/^[A-Z0-9.\-^=]{1,15}$/.test(t)) continue;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}
