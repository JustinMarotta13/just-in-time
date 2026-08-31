import type { OutputFormat } from "./args";

export function applyLimit<T>(rows: T[], limit?: number): T[] {
  if (!limit) return rows;
  return rows.slice(0, limit);
}

export function printRows(
  rows: Record<string, unknown>[],
  format: OutputFormat,
  columns?: string[],
  quiet = false
): void {
  if (quiet) return;
  if (format === "json") {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }

  if (rows.length === 0) {
    console.log("(no results)");
    return;
  }

  const keys = columns ?? Object.keys(rows[0]);
  const stringRows = rows.map((row) =>
    keys.map((key) => formatCell(row[key]))
  );
  const widths = keys.map((key, col) => {
    const maxCell = stringRows.reduce(
      (max, row) => Math.max(max, row[col].length),
      key.length
    );
    return Math.min(maxCell, 48);
  });

  console.log(keys.map((key, i) => pad(key, widths[i])).join("  "));
  console.log(widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of stringRows) {
    console.log(row.map((cell, i) => pad(truncate(cell, widths[i]), widths[i])).join("  "));
  }
  console.log(`\n${rows.length} row(s)`);
}

export function printSection(
  title: string,
  rows: Record<string, unknown>[],
  format: OutputFormat,
  columns?: string[]
): void {
  if (format === "json") {
    console.log(JSON.stringify({ [title]: rows }, null, 2));
    return;
  }
  console.log(`\n=== ${title} (${rows.length}) ===`);
  printRows(rows, format, columns);
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function truncate(value: string, width: number): string {
  if (value.length <= width) return value;
  if (width <= 1) return value.slice(0, width);
  return `${value.slice(0, width - 1)}…`;
}

function pad(value: string, width: number): string {
  if (value.length >= width) return value;
  return value + " ".repeat(width - value.length);
}
