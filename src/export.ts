import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { COLUMNS, cellValue, type TickerRow } from "./columns";

const CSV_NAME = "AccountTickerData.csv";
const PDF_NAME = "AccountTickerData.pdf";

const escapeCsv = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function toCsv(rows: TickerRow[]): string {
  const lines = [COLUMNS.map((c) => escapeCsv(c.label)).join(",")];
  for (const row of rows) lines.push(COLUMNS.map((c) => escapeCsv(cellValue(row, c.key))).join(","));
  return lines.join("\r\n") + "\r\n";
}

/** Uses the browser's save dialog where available (Chrome/Edge), otherwise a normal download. */
async function saveBlob(blob: Blob, name: string, description: string, mime: string, ext: string) {
  const picker = (window as any).showSaveFilePicker;
  if (typeof picker === "function") {
    try {
      const handle = await picker({
        suggestedName: name,
        startIn: "downloads",
        types: [{ description, accept: { [mime]: [ext] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    } catch (err: any) {
      if (err?.name === "AbortError") return; // user cancelled
      // Any other failure (e.g. inside an iframe): fall back to a plain download.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function saveCsv(rows: TickerRow[]) {
  // BOM so Excel opens it as UTF-8.
  const blob = new Blob(["﻿" + toCsv(rows)], { type: "text/csv;charset=utf-8" });
  return saveBlob(blob, CSV_NAME, "CSV file", "text/csv", ".csv");
}

export function savePdf(rows: TickerRow[]) {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 24;
  const usable = pageWidth - margin * 2;
  const totalWeight = COLUMNS.reduce((s, c) => s + c.pdfWeight, 0);

  const generated = new Date().toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  const columnStyles: Record<number, any> = {};
  COLUMNS.forEach((c, i) => {
    columnStyles[i] = {
      cellWidth: (c.pdfWeight / totalWeight) * usable,
      halign: c.numeric ? "right" : "left",
      fontStyle: c.key === "ticker" ? "bold" : "normal",
    };
  });

  autoTable(doc, {
    head: [COLUMNS.map((c) => c.label)],
    body: rows.map((r) => COLUMNS.map((c) => cellValue(r, c.key))),
    startY: margin + 30,
    margin: { left: margin, right: margin, top: margin + 14, bottom: margin + 6 },
    tableWidth: usable,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 6.8,
      cellPadding: 3,
      overflow: "linebreak",
      valign: "top",
      lineColor: [205, 209, 200],
      lineWidth: 0.4,
      textColor: [28, 36, 30],
    },
    headStyles: {
      fillColor: [22, 61, 46],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 6.8,
      valign: "middle",
      overflow: "linebreak",
    },
    alternateRowStyles: { fillColor: [244, 245, 240] },
    columnStyles,
    showHead: "everyPage",
    didDrawPage: (data) => {
      if (data.pageNumber === 1) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(13);
        doc.setTextColor(22, 61, 46);
        doc.text("Account Ticker Data", margin, margin + 8);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8);
        doc.setTextColor(90, 96, 90);
        doc.text(`Source: Yahoo Finance  ·  Generated ${generated}  ·  ${rows.length} tickers`, margin, margin + 20);
      }
      doc.setFontSize(7);
      doc.setTextColor(120, 124, 118);
      doc.text(`Page ${data.pageNumber}`, pageWidth - margin, pageHeight - margin + 4, { align: "right" });
    },
  });

  return saveBlob(doc.output("blob"), PDF_NAME, "PDF document", "application/pdf", ".pdf");
}
