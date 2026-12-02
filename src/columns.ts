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

export interface Column {
  key: keyof TickerRow;
  label: string;
  /** Relative width used to size PDF columns on a landscape letter page. */
  pdfWeight: number;
  numeric?: boolean;
}

export const COLUMNS: Column[] = [
  { key: "ticker", label: "Ticker", pdfWeight: 5 },
  { key: "name", label: "Name", pdfWeight: 13 },
  { key: "sectorIndustry", label: "Sector/Industry", pdfWeight: 12 },
  { key: "lastClosePrice", label: "Last Close Price", pdfWeight: 6, numeric: true },
  { key: "lastCloseDate", label: "Last Close Date", pdfWeight: 7 },
  { key: "priceTrend", label: "Price Trend (Week, Month, Year)", pdfWeight: 9 },
  { key: "yieldAnnual", label: "Yield (Annual)", pdfWeight: 5.5, numeric: true },
  { key: "annualDividend", label: "Annual Dividend", pdfWeight: 6, numeric: true },
  { key: "dividendDate", label: "Dividend Date", pdfWeight: 7 },
  { key: "exDividendDate", label: "Ex-Dividend Date", pdfWeight: 7 },
  { key: "dividendFrequency", label: "Dividend Frequency", pdfWeight: 9 },
  { key: "dividendAmount", label: "Dividend Amount", pdfWeight: 6, numeric: true },
  { key: "range52Week", label: "Price 52 Week Range (Low-High)", pdfWeight: 8.5 },
];

export const cellValue = (row: TickerRow, key: keyof TickerRow) =>
  key === "name" && row.error ? row.error : String(row[key] ?? "");
