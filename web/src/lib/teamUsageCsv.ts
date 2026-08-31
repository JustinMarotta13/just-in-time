export type TeamUsageRow = {
  date: Date;
  user: string;
  cloudAgentId: string;
  automationId: string;
  kind: string;
  model: string;
  maxMode: string;
  inputCacheWrite: number | null;
  inputNoCache: number | null;
  cacheRead: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  /** Trailing export column (Cost / Requests); often "-" or "Free" on enterprise. */
  billingRaw: string;
};

export type TeamUsageParseResult = {
  rows: TeamUsageRow[];
  errors: string[];
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      inQuotes = !inQuotes;
    } else if (c === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function parseNumberCell(raw: string): number | null {
  const t = raw.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function parseDateCell(raw: string): Date | null {
  const t = raw.trim();
  if (!t) return null;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

const SHARED_HEADERS = [
  "Date",
  "User",
  "Cloud Agent ID",
  "Automation ID",
  "Kind",
  "Model",
  "Max Mode",
  "Input (w/ Cache Write)",
  "Input (w/o Cache Write)",
  "Cache Read",
  "Output Tokens",
  "Total Tokens",
] as const;

const BILLING_HEADERS = ["Requests", "Cost"] as const;

function matchBillingHeader(header: string[]): string | null {
  const trimmed = header.map((h) => h.trim());
  const sharedOk = SHARED_HEADERS.every((eh, i) => trimmed[i] === eh);
  if (!sharedOk) {
    return null;
  }
  const billing = trimmed[SHARED_HEADERS.length];
  if (BILLING_HEADERS.includes(billing as (typeof BILLING_HEADERS)[number])) {
    return billing;
  }
  return null;
}

export function tokensForRow(row: TeamUsageRow): number {
  if (row.totalTokens != null) {
    return row.totalTokens;
  }
  const parts = [
    row.inputCacheWrite,
    row.inputNoCache,
    row.cacheRead,
    row.outputTokens,
  ];
  if (parts.every((p) => p == null)) {
    return 0;
  }
  return parts.reduce<number>((acc, p) => acc + (p ?? 0), 0);
}

export function parseTeamUsageCsv(text: string): TeamUsageParseResult {
  const errors: string[] = [];
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { rows: [], errors: ["File is empty"] };
  }

  const header = parseCsvLine(lines[0]).map((h) => h.trim());
  const billingHeader = matchBillingHeader(header);
  const columnCount = SHARED_HEADERS.length + 1;
  if (!billingHeader) {
    errors.push(
      "Unexpected header row. Expected Cursor team usage export columns (ending with Requests or Cost).",
    );
  }

  const rows: TeamUsageRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    if (cells.length < columnCount) {
      errors.push(`Line ${i + 1}: not enough columns`);
      continue;
    }

    const date = parseDateCell(cells[0]);
    if (!date) {
      errors.push(`Line ${i + 1}: invalid date`);
      continue;
    }

    rows.push({
      date,
      user: cells[1]?.trim() ?? "",
      cloudAgentId: cells[2]?.trim() ?? "",
      automationId: cells[3]?.trim() ?? "",
      kind: cells[4]?.trim() ?? "",
      model: cells[5]?.trim() ?? "",
      maxMode: cells[6]?.trim() ?? "",
      inputCacheWrite: parseNumberCell(cells[7] ?? ""),
      inputNoCache: parseNumberCell(cells[8] ?? ""),
      cacheRead: parseNumberCell(cells[9] ?? ""),
      outputTokens: parseNumberCell(cells[10] ?? ""),
      totalTokens: parseNumberCell(cells[11] ?? ""),
      billingRaw: cells[12]?.trim() ?? "",
    });
  }

  return { rows, errors };
}

export type DayBucket = {
  day: string;
  tokens: number;
  events: number;
  inputCacheWrite: number;
  inputNoCache: number;
  cacheRead: number;
  output: number;
};

export type ModelBucket = {
  model: string;
  tokens: number;
  events: number;
  /** Share of total tokens across models (0–1). */
  tokenShare: number;
  avgTokensPerEvent: number;
  inputCacheWrite: number;
  inputNoCache: number;
  cacheRead: number;
  output: number;
};

export type HourBucket = {
  hour: number;
  tokens: number;
  events: number;
};

export type KindBucket = {
  kind: string;
  count: number;
  tokens: number;
  /** Share of total tokens across kinds (0–1). */
  tokenShare: number;
};

export function aggregateByDay(rows: TeamUsageRow[]): DayBucket[] {
  const map = new Map<string, DayBucket>();
  for (const row of rows) {
    const key = row.date.toISOString().slice(0, 10);
    const prev = map.get(key) ?? {
      day: key,
      tokens: 0,
      events: 0,
      inputCacheWrite: 0,
      inputNoCache: 0,
      cacheRead: 0,
      output: 0,
    };
    prev.events += 1;
    prev.tokens += tokensForRow(row);
    prev.inputCacheWrite += row.inputCacheWrite ?? 0;
    prev.inputNoCache += row.inputNoCache ?? 0;
    prev.cacheRead += row.cacheRead ?? 0;
    prev.output += row.outputTokens ?? 0;
    map.set(key, prev);
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** Per-model token rollup; ranked by tokens descending. */
export function aggregateByModel(rows: TeamUsageRow[], limit = 12): ModelBucket[] {
  const map = new Map<
    string,
    Omit<ModelBucket, "tokenShare" | "avgTokensPerEvent">
  >();
  for (const row of rows) {
    if (!row.model) continue;
    const prev = map.get(row.model) ?? {
      model: row.model,
      tokens: 0,
      events: 0,
      inputCacheWrite: 0,
      inputNoCache: 0,
      cacheRead: 0,
      output: 0,
    };
    prev.tokens += tokensForRow(row);
    prev.events += 1;
    prev.inputCacheWrite += row.inputCacheWrite ?? 0;
    prev.inputNoCache += row.inputNoCache ?? 0;
    prev.cacheRead += row.cacheRead ?? 0;
    prev.output += row.outputTokens ?? 0;
    map.set(row.model, prev);
  }

  const totalTokens = [...map.values()].reduce((acc, m) => acc + m.tokens, 0);
  return [...map.values()]
    .map((m) => ({
      ...m,
      tokenShare: totalTokens > 0 ? m.tokens / totalTokens : 0,
      avgTokensPerEvent: m.events > 0 ? m.tokens / m.events : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.events - a.events)
    .slice(0, limit);
}

/** UTC YYYY-MM from row date */
function monthKeyUtc(d: Date): string {
  return d.toISOString().slice(0, 7);
}

/**
 * Stacked-bar payload: one row per month, dynamic keys per model.
 * Sums tokens for all rows with a model.
 */
export function buildMonthModelStackData(rows: TeamUsageRow[]): {
  chartData: Record<string, string | number>[];
  modelKeys: string[];
} {
  const cell = new Map<string, Map<string, number>>();
  const modelTotals = new Map<string, number>();

  for (const row of rows) {
    if (!row.model) continue;
    const value = tokensForRow(row);
    if (value <= 0) continue;
    const mk = monthKeyUtc(row.date);
    const inner = cell.get(mk) ?? new Map<string, number>();
    inner.set(row.model, (inner.get(row.model) ?? 0) + value);
    cell.set(mk, inner);
    modelTotals.set(row.model, (modelTotals.get(row.model) ?? 0) + value);
  }

  const months = [...cell.keys()].sort((a, b) => a.localeCompare(b));
  const modelKeys = [...modelTotals.keys()].sort(
    (a, b) => (modelTotals.get(b) ?? 0) - (modelTotals.get(a) ?? 0),
  );

  const chartData = months.map((m) => {
    const row: Record<string, string | number> = { month: m };
    const inner = cell.get(m);
    for (const model of modelKeys) {
      row[model] = inner?.get(model) ?? 0;
    }
    return row;
  });

  return { chartData, modelKeys };
}

export function aggregateByHour(rows: TeamUsageRow[]): HourBucket[] {
  const buckets: HourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    tokens: 0,
    events: 0,
  }));
  for (const row of rows) {
    const h = row.date.getHours();
    buckets[h].tokens += tokensForRow(row);
    buckets[h].events += 1;
  }
  return buckets;
}

export function aggregateByKind(rows: TeamUsageRow[]): KindBucket[] {
  const map = new Map<string, Omit<KindBucket, "tokenShare">>();
  for (const row of rows) {
    const k = row.kind || "(empty)";
    const prev = map.get(k) ?? { kind: k, count: 0, tokens: 0 };
    prev.count += 1;
    prev.tokens += tokensForRow(row);
    map.set(k, prev);
  }
  const totalTokens = [...map.values()].reduce((acc, k) => acc + k.tokens, 0);
  return [...map.values()]
    .map((k) => ({
      ...k,
      tokenShare: totalTokens > 0 ? k.tokens / totalTokens : 0,
    }))
    .sort((a, b) => b.tokens - a.tokens || b.count - a.count);
}

export function kpisForRows(rows: TeamUsageRow[]) {
  let allTokens = 0;
  const allEvents = rows.length;
  let aborted = 0;
  let errored = 0;
  let freeEvents = 0;
  let includedEvents = 0;
  let cacheRead = 0;
  let inputNoCache = 0;
  let inputCacheWrite = 0;
  let output = 0;

  const users = new Set<string>();
  const models = new Set<string>();
  let minDate: Date | null = null;
  let maxDate: Date | null = null;
  let topTokensModel = "";
  let topTokensModelTokens = 0;
  const tokensByModel = new Map<string, number>();

  for (const row of rows) {
    users.add(row.user);
    if (row.model) models.add(row.model);
    if (!minDate || row.date < minDate) minDate = row.date;
    if (!maxDate || row.date > maxDate) maxDate = row.date;

    const t = tokensForRow(row);
    allTokens += t;

    if (row.kind === "Included") includedEvents += 1;
    if (row.kind === "Aborted, Not Charged") aborted += 1;
    if (row.kind === "Errored, No Charge") errored += 1;
    if (row.kind === "Free" || row.billingRaw.trim().toLowerCase() === "free") {
      freeEvents += 1;
    }

    cacheRead += row.cacheRead ?? 0;
    inputNoCache += row.inputNoCache ?? 0;
    inputCacheWrite += row.inputCacheWrite ?? 0;
    output += row.outputTokens ?? 0;

    if (row.model && t > 0) {
      const next = (tokensByModel.get(row.model) ?? 0) + t;
      tokensByModel.set(row.model, next);
      if (next > topTokensModelTokens) {
        topTokensModelTokens = next;
        topTokensModel = row.model;
      }
    }
  }

  const promptish = inputNoCache + output;
  const cacheReadRatio =
    promptish + cacheRead > 0 ? cacheRead / (promptish + cacheRead) : 0;

  return {
    allTokens,
    allEvents,
    aborted,
    errored,
    freeEvents,
    includedEvents,
    cacheReadRatio,
    inputCacheWrite,
    inputNoCache,
    cacheRead,
    output,
    avgTokensPerEvent: allEvents > 0 ? allTokens / allEvents : 0,
    users: users.size,
    models: models.size,
    minDate,
    maxDate,
    topTokensModel,
    topTokensModelTokens,
  };
}
