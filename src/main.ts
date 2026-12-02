import "./style.css";
import { COLUMNS, cellValue, type TickerRow } from "./columns";
import { parseTickers } from "./tickers";
import { saveCsv, savePdf } from "./export";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fileInput = $<HTMLInputElement>("file");
const drop = $<HTMLLabelElement>("drop");
const dropTitle = $("drop-title");
const chips = $("chips");
const fetchBtn = $<HTMLButtonElement>("fetch");
const csvBtn = $<HTMLButtonElement>("csv");
const pdfBtn = $<HTMLButtonElement>("pdf");
const progress = $("progress");
const barFill = $("bar-fill");
const progressText = $("progress-text");
const results = $("results");
const summary = $("summary");
const table = $<HTMLTableElement>("table");

let tickers: string[] = [];
let rows: (TickerRow | undefined)[] = [];
let busy = false;

const CONCURRENCY = 4;

function blankRow(ticker: string, error?: string): TickerRow {
  return {
    ticker, name: "", sectorIndustry: "", lastClosePrice: "", lastCloseDate: "", priceTrend: "",
    yieldAnnual: "", annualDividend: "", dividendDate: "", exDividendDate: "", dividendFrequency: "",
    dividendAmount: "", range52Week: "", error,
  };
}

function renderChips() {
  chips.hidden = tickers.length === 0;
  chips.innerHTML = "";
  const count = document.createElement("span");
  count.className = "chip-count";
  count.textContent = `${tickers.length} ticker${tickers.length === 1 ? "" : "s"}`;
  chips.appendChild(count);
  for (const t of tickers) {
    const c = document.createElement("span");
    c.className = "chip";
    c.textContent = t;
    chips.appendChild(c);
  }
}

function renderTable() {
  results.hidden = false;
  const thead = table.tHead!;
  thead.innerHTML = "";
  const hr = thead.insertRow();
  for (const c of COLUMNS) {
    const th = document.createElement("th");
    th.textContent = c.label;
    if (c.numeric) th.className = "num";
    hr.appendChild(th);
  }
  const tbody = table.tBodies[0];
  tbody.innerHTML = "";
  tickers.forEach((t, i) => {
    const r = rows[i];
    const tr = tbody.insertRow();
    if (!r) tr.className = "pending";
    else if (r.error) tr.className = "errored";
    for (const c of COLUMNS) {
      const td = tr.insertCell();
      if (c.numeric) td.className = "num";
      if (!r) td.textContent = c.key === "ticker" ? t : c.key === "name" ? "Loading…" : "";
      else td.textContent = cellValue(r, c.key);
      if (c.key === "priceTrend" && r?.priceTrend) {
        td.innerHTML = r.priceTrend
          .split(" / ")
          .map((part) => {
            const cls = part.includes("+") ? "up" : part.includes("-") ? "down" : "";
            return `<span class="trend ${cls}">${part}</span>`;
          })
          .join("");
      }
    }
  });
  const done = rows.filter(Boolean).length;
  const failed = rows.filter((r) => r?.error).length;
  summary.textContent = `${done} of ${tickers.length} loaded${failed ? ` · ${failed} not found or failed` : ""}`;
}

function updateButtons() {
  fetchBtn.disabled = busy || tickers.length === 0;
  const complete = rows.length > 0 && rows.every(Boolean) && rows.length === tickers.length;
  csvBtn.disabled = busy || !complete;
  pdfBtn.disabled = busy || !complete;
}

async function loadFile(file: File) {
  const text = await file.text();
  tickers = parseTickers(text);
  rows = [];
  dropTitle.textContent = tickers.length
    ? `${file.name}, ready`
    : `${file.name} has no ticker symbols. Choose another file`;
  drop.classList.toggle("loaded", tickers.length > 0);
  results.hidden = true;
  progress.hidden = true;
  renderChips();
  updateButtons();
}

async function fetchOne(ticker: string): Promise<TickerRow> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`/api/ticker?symbol=${encodeURIComponent(ticker)}`);
      const body = (await res.json().catch(() => null)) as TickerRow | null;
      if (res.ok && body) return body;
      if (res.status === 404 || res.status === 400) return body ?? blankRow(ticker, "Ticker not found");
    } catch {
      /* network error: retry */
    }
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  return blankRow(ticker, "Lookup failed, try again");
}

async function fetchAll() {
  busy = true;
  rows = new Array(tickers.length).fill(undefined);
  progress.hidden = false;
  updateButtons();
  renderTable();

  let next = 0;
  let finished = 0;
  const tick = () => {
    const pct = Math.round((finished / tickers.length) * 100);
    barFill.style.width = `${pct}%`;
    progressText.textContent = `${finished} / ${tickers.length}`;
  };
  tick();

  const worker = async () => {
    while (next < tickers.length) {
      const i = next++;
      rows[i] = await fetchOne(tickers[i]);
      finished++;
      tick();
      renderTable();
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tickers.length) }, worker));

  busy = false;
  progressText.textContent = `Done: ${finished} / ${tickers.length}`;
  updateButtons();
}

fileInput.addEventListener("change", () => {
  const f = fileInput.files?.[0];
  if (f) loadFile(f);
});
["dragenter", "dragover"].forEach((ev) =>
  drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add("over");
  }),
);
["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove("over")));
drop.addEventListener("drop", (e) => {
  e.preventDefault();
  const f = (e as DragEvent).dataTransfer?.files?.[0];
  if (f) loadFile(f);
});

fetchBtn.addEventListener("click", fetchAll);
csvBtn.addEventListener("click", () => saveCsv(rows as TickerRow[]));
pdfBtn.addEventListener("click", () => savePdf(rows as TickerRow[]));
