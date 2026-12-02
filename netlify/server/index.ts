import type { Config } from "@netlify/server";
import YahooFinance from "yahoo-finance2";

// One shared client per instance (keeps Yahoo's cookie/crumb between requests).
const yf = new YahooFinance({ suppressNotices: ["yahooSurvey"] });

const DAY = 86_400_000;
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const SYMBOL_RE = /^[A-Z0-9.\-^=]{1,15}$/;

export interface TickerRow {
  ticker: string;
  name: string;
  sectorIndustry: string;
  lastClosePrice: string;
  lastCloseDate: string;
  priceTrend: string;
  yieldAnnual: string;
  annualDividend: string;
  dividendDate: string;
  exDividendDate: string;
  dividendFrequency: string;
  dividendAmount: string;
  range52Week: string;
  error?: string;
}

type Bar = { date: Date; close: number };
type Div = { date: Date; amount: number };

const toDate = (v: unknown): Date | undefined => {
  if (v == null) return undefined;
  const d = v instanceof Date ? v : new Date(typeof v === "number" && v < 1e11 ? v * 1000 : (v as string));
  return Number.isNaN(d.getTime()) ? undefined : d;
};

/** YYYY-MM-DD in the given time zone (UTC for Yahoo's midnight-UTC calendar dates). */
const fmtDate = (d: Date | undefined, timeZone = "UTC") =>
  d ? new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d) : "";

const monthOf = (d: Date, timeZone = "UTC") =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone, month: "numeric" }).format(d)) - 1;

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

const money = (v: number | undefined) => (v == null ? "" : v.toFixed(2));

/** Per-payment amounts can have 3-4 decimals; keep at least 2, at most 4. */
const amount = (v: number | undefined) => {
  if (v == null) return "";
  const s = v.toFixed(4).replace(/0+$/, "");
  const decimals = s.split(".")[1]?.length ?? 0;
  return decimals < 2 ? v.toFixed(2) : s;
};

const pct = (v: number | undefined) => (v == null ? "" : `${(v * 100).toFixed(2)}%`);

const signedPct = (v: number | undefined) =>
  v == null ? "n/a" : `${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%`;

/** Close on or before the target date. */
function closeAtOrBefore(bars: Bar[], target: number): number | undefined {
  for (let i = bars.length - 1; i >= 0; i--) if (bars[i].date.getTime() <= target) return bars[i].close;
  return undefined;
}

function priceTrend(bars: Bar[], last: Bar): string {
  const t = last.date;
  const change = (from: Date) => {
    const base = closeAtOrBefore(bars, from.getTime());
    return base ? last.close / base - 1 : undefined;
  };
  const week = new Date(t.getTime() - 7 * DAY);
  const month = new Date(t);
  month.setUTCMonth(month.getUTCMonth() - 1);
  const year = new Date(t);
  year.setUTCFullYear(year.getUTCFullYear() - 1);
  return `W ${signedPct(change(week))} / M ${signedPct(change(month))} / Y ${signedPct(change(year))}`;
}

function dividendFrequency(divs: Div[], asOf: Date, monthForQuarter: number | undefined): string {
  if (divs.length === 0) return "None";
  const latest = divs[divs.length - 1];
  // No payment in ~15 months: treat as not currently paying.
  if (asOf.getTime() - latest.date.getTime() > 456 * DAY) return "None";
  if (divs.length === 1) return "Annual";

  const gaps: number[] = [];
  const recent = divs.slice(-9);
  for (let i = 1; i < recent.length; i++) gaps.push((recent[i].date.getTime() - recent[i - 1].date.getTime()) / DAY);
  gaps.sort((a, b) => a - b);
  const median = gaps[Math.floor(gaps.length / 2)];

  if (median < 20) return "Weekly";
  if (median < 45) return "Monthly";
  if (median < 135) {
    if (monthForQuarter == null) return "Quarterly";
    const groups = [
      [0, 3, 6, 9],
      [1, 4, 7, 10],
      [2, 5, 8, 11],
    ];
    const group = groups.find((g) => g.includes(monthForQuarter))!;
    return `Quarterly (${group.map((m) => MONTHS[m]).join("-")})`;
  }
  if (median < 270) return "Semi-Annual";
  return "Annual";
}

async function lookup(symbol: string): Promise<TickerRow> {
  const [qs, chart] = await Promise.all([
    yf.quoteSummary(
      symbol,
      { modules: ["price", "summaryProfile", "summaryDetail", "calendarEvents", "quoteType", "fundProfile"] },
      { validateResult: false },
    ) as Promise<any>,
    yf.chart(
      symbol,
      { period1: new Date(Date.now() - 2 * 366 * DAY), interval: "1d", events: "div" },
      { validateResult: false },
    ) as Promise<any>,
  ]);

  const price = qs?.price ?? {};
  const detail = qs?.summaryDetail ?? {};
  const profile = qs?.summaryProfile ?? {};
  const calendar = qs?.calendarEvents ?? {};
  const fund = qs?.fundProfile ?? {};
  const quoteType: string = qs?.quoteType?.quoteType ?? price.quoteType ?? "";
  const tz: string = chart?.meta?.exchangeTimezoneName ?? "America/New_York";

  // Name
  const name: string = price.longName ?? price.shortName ?? qs?.quoteType?.longName ?? symbol;

  // Sector/Industry
  const isEtf = quoteType === "ETF" || /exchange traded fund/i.test(fund.legalType ?? "");
  let sectorIndustry: string;
  if (isEtf) sectorIndustry = "ETF";
  else if (profile.sector || profile.industry) sectorIndustry = [profile.sector, profile.industry].filter(Boolean).join(" - ");
  else if (quoteType === "MUTUALFUND") sectorIndustry = ["Mutual Fund", fund.categoryName].filter(Boolean).join(" - ");
  else sectorIndustry = "";

  // Daily closes. While the market is open the newest bar is still moving, so skip it.
  let bars: Bar[] = (chart?.quotes ?? [])
    .map((q: any) => ({ date: toDate(q.date)!, close: num(q.close)! }))
    .filter((b: Bar) => b.date && b.close != null);
  if (price.marketState === "REGULAR" && bars.length > 1) {
    const newest = bars[bars.length - 1];
    if (fmtDate(newest.date, tz) === fmtDate(new Date(), tz)) bars = bars.slice(0, -1);
  }
  const last = bars[bars.length - 1];

  // Dividends (ex-dividend dates from the price history)
  const rawDivs = chart?.events?.dividends ?? [];
  const divs: Div[] = (Array.isArray(rawDivs) ? rawDivs : Object.values(rawDivs))
    .map((d: any) => ({ date: toDate(d.date)!, amount: num(d.amount)! }))
    .filter((d: Div) => d.date && d.amount != null)
    .sort((a: Div, b: Div) => a.date.getTime() - b.date.getTime());

  const asOf = last?.date ?? new Date();
  const trailing12 = divs.filter((d) => asOf.getTime() - d.date.getTime() <= 365 * DAY);
  const trailingSum = trailing12.reduce((s, d) => s + d.amount, 0);

  const annualDividendValue =
    num(detail.dividendRate) ?? (trailingSum > 0 ? trailingSum : undefined) ?? num(detail.trailingAnnualDividendRate);

  let yieldValue: number | undefined;
  if (isEtf || num(detail.dividendYield) == null) {
    // Yahoo rounds ETF yields to whole percents, so compute from the last 12 months of payouts.
    yieldValue = trailingSum > 0 && last ? trailingSum / last.close : num(detail.yield) ?? num(detail.trailingAnnualDividendYield);
  } else {
    yieldValue = num(detail.dividendYield);
  }

  const dividendDate = toDate(calendar.dividendDate);
  const exDividendDate = toDate(calendar.exDividendDate) ?? toDate(detail.exDividendDate) ?? divs[divs.length - 1]?.date;

  // Quarter grouping uses the Dividend (payment) Date month; falls back to the ex-dividend month when Yahoo has no payment date.
  const quarterMonth = dividendDate ? monthOf(dividendDate) : exDividendDate ? monthOf(exDividendDate) : undefined;

  const low = num(detail.fiftyTwoWeekLow);
  const high = num(detail.fiftyTwoWeekHigh);

  return {
    ticker: symbol,
    name,
    sectorIndustry,
    lastClosePrice: money(last?.close),
    lastCloseDate: fmtDate(last?.date, tz),
    priceTrend: last ? priceTrend(bars, last) : "",
    yieldAnnual: pct(yieldValue),
    annualDividend: money(annualDividendValue),
    dividendDate: fmtDate(dividendDate),
    exDividendDate: fmtDate(exDividendDate),
    dividendFrequency: dividendFrequency(divs, asOf, quarterMonth),
    dividendAmount: amount(divs[divs.length - 1]?.amount),
    range52Week: low != null && high != null ? `${money(low)} - ${money(high)}` : "",
  };
}

const emptyRow = (ticker: string, error: string): TickerRow => ({
  ticker,
  name: "",
  sectorIndustry: "",
  lastClosePrice: "",
  lastCloseDate: "",
  priceTrend: "",
  yieldAnnual: "",
  annualDividend: "",
  dividendDate: "",
  exDividendDate: "",
  dividendFrequency: "",
  dividendAmount: "",
  range52Week: "",
  error,
});

export default async (req: Request) => {
  const url = new URL(req.url);

  if (url.pathname === "/api/ticker") {
    const symbol = (url.searchParams.get("symbol") ?? "").trim().toUpperCase();
    if (!SYMBOL_RE.test(symbol)) {
      return Response.json(emptyRow(symbol, "Invalid ticker symbol"), { status: 400 });
    }
    try {
      const row = await lookup(symbol);
      return Response.json(row, {
        headers: { "Netlify-CDN-Cache-Control": "public, max-age=900, stale-while-revalidate=300" },
      });
    } catch (err: any) {
      const message = String(err?.message ?? err);
      const notFound = /not found|no data|quote not found|delisted/i.test(message);
      console.error(`Lookup failed for ${symbol}: ${message}`);
      return Response.json(emptyRow(symbol, notFound ? "Ticker not found" : "Lookup failed, try again"), {
        status: notFound ? 404 : 502,
      });
    }
  }

  return Response.json({ error: "Not found" }, { status: 404 });
};

export const config: Config = { path: "/api/*" };
