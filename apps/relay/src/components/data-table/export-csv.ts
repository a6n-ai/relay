import type { DataColumn, Row } from "./types";

// A leading =, +, - or @ runs as a formula in a spreadsheet; the apostrophe keeps it as text.
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export const toCsv = <T extends Row>(rows: T[], columns: DataColumn<T>[]) =>
  [columns.map((c) => cell(c.header)), ...rows.map((r) => columns.map((c) => cell(c.text(r))))].map((line) => line.join(",")).join("\r\n");

export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: `${name}.csv` }).click();
  URL.revokeObjectURL(url);
}
