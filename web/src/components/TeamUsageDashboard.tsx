"use client";

import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  X,
  AlertCircle,
  BarChart3,
  Table,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  aggregateByDay,
  aggregateByHour,
  aggregateByKind,
  aggregateByModel,
  buildMonthModelStackData,
  kpisForRows,
  parseTeamUsageCsv,
  TeamUsageRow,
  tokensForRow,
} from "@/lib/teamUsageCsv";

const CHART_COLORS = [
  "#3b82f6",
  "#22c55e",
  "#a855f7",
  "#f97316",
  "#14b8a6",
  "#ec4899",
  "#eab308",
  "#64748b",
];

const TOKEN_MIX_COLORS = {
  inputNoCache: "#3b82f6",
  inputCacheWrite: "#a855f7",
  cacheRead: "#14b8a6",
  output: "#f97316",
} as const;

const tooltipStyle = {
  backgroundColor: "rgb(17 17 17)",
  border: "1px solid rgb(55 65 81)",
  borderRadius: "8px",
  color: "rgb(229 231 235)",
  padding: "12px",
  fontSize: "13px",
};

const commonTooltipProps = {
  contentStyle: tooltipStyle,
  labelStyle: { color: "rgb(229 231 235)" },
  itemStyle: { color: "rgb(229 231 235)" },
} as const;

/** Compact token/count labels: integers only; rolls 1000M → 1B, 1000K → 1M. */
function formatCompact(n: number) {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs < 1_000) {
    return `${sign}${Math.round(abs)}`;
  }
  const thousands = Math.round(abs / 1_000);
  if (thousands < 1_000) {
    return `${sign}${thousands}K`;
  }
  const millions = Math.round(abs / 1_000_000);
  if (millions < 1_000) {
    return `${sign}${millions}M`;
  }
  return `${sign}${Math.round(abs / 1_000_000_000)}B`;
}

function formatFull(n: number) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(
    n,
  );
}

function formatPct(n: number) {
  return `${(n * 100).toFixed(1)}%`;
}

function dayKey(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default function TeamUsageDashboard() {
  const [rows, setRows] = useState<TeamUsageRow[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const [fromDay, setFromDay] = useState<string>("");
  const [toDay, setToDay] = useState<string>("");
  const [kindFilter, setKindFilter] = useState<Record<string, boolean>>({});
  const [excludedModels, setExcludedModels] = useState<Set<string>>(new Set());
  const [modelsOpen, setModelsOpen] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 50;

  const ingestText = useCallback((text: string, name: string) => {
    const { rows: next, errors } = parseTeamUsageCsv(text);
    setRows(next);
    setFileName(name);
    setParseErrors(errors);

    if (next.length > 0) {
      const kinds = new Set(next.map((r) => r.kind).filter(Boolean));
      const nextKind: Record<string, boolean> = {};
      for (const k of kinds) {
        nextKind[k] = true;
      }
      setKindFilter(nextKind);
      setExcludedModels(new Set());
      const dates = next.map((r) => r.date.getTime());
      const min = new Date(Math.min(...dates));
      const max = new Date(Math.max(...dates));
      setFromDay(dayKey(min));
      setToDay(dayKey(max));
    }
  }, []);

  const onFile = useCallback(
    (file: File) => {
      if (!file.name.toLowerCase().endsWith(".csv")) {
        setParseErrors(["Please upload a .csv file"]);
        return;
      }
      file.text().then((t) => ingestText(t, file.name));
    },
    [ingestText],
  );

  const allModels = useMemo(() => {
    const s = new Set<string>();
    for (const r of rows) {
      if (r.model) s.add(r.model);
    }
    return [...s].sort();
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (rows.length === 0) return [];
    return rows.filter((r) => {
      const k = dayKey(r.date);
      if (fromDay && k < fromDay) return false;
      if (toDay && k > toDay) return false;
      if (Object.keys(kindFilter).length > 0 && r.kind in kindFilter) {
        if (!kindFilter[r.kind]) return false;
      }
      if (excludedModels.has(r.model)) return false;
      return true;
    });
  }, [rows, fromDay, toDay, kindFilter, excludedModels]);

  useEffect(() => {
    setCurrentPage(1);
  }, [filteredRows]);

  const kpis = useMemo(() => kpisForRows(filteredRows), [filteredRows]);
  const byDay = useMemo(() => aggregateByDay(filteredRows), [filteredRows]);
  const byModel = useMemo(
    () => aggregateByModel(filteredRows, 20),
    [filteredRows],
  );
  const byHour = useMemo(() => aggregateByHour(filteredRows), [filteredRows]);
  const byKind = useMemo(() => aggregateByKind(filteredRows), [filteredRows]);
  const { chartData: monthTokenChartData, modelKeys: monthTokenKeys } =
    useMemo(() => buildMonthModelStackData(filteredRows), [filteredRows]);

  const dailyTokenSeries = useMemo(() => {
    let acc = 0;
    return byDay.map((d) => {
      acc += d.tokens;
      return { day: d.day, tokens: d.tokens, cumulative: acc, events: d.events };
    });
  }, [byDay]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const validPage = Math.min(currentPage, totalPages);

  const paginatedEvents = useMemo(() => {
    const sorted = [...filteredRows].sort(
      (a, b) => b.date.getTime() - a.date.getTime(),
    );
    const start = (validPage - 1) * PAGE_SIZE;
    return sorted.slice(start, start + PAGE_SIZE);
  }, [filteredRows, validPage]);

  const toggleModelExcluded = (m: string) => {
    setExcludedModels((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  };

  const selectAllModels = () => setExcludedModels(new Set());
  const deselectAllModels = () => setExcludedModels(new Set(allModels));

  const uploadSection = (
    <section
      className={`rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
        dragOver
          ? "border-[rgb(var(--primary-500))] bg-surface-highlight"
          : "border-border-base bg-surface-elevated"
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files[0];
        if (f) onFile(f);
      }}
    >
      <Upload className="mx-auto mb-3 h-10 w-10 text-content-subtle" />
      <p className="mb-1 text-sm font-medium text-content-title">
        Drop CSV here or choose a file
      </p>
      <p className="mb-4 text-xs text-content-muted">
        Expected columns match Cursor&apos;s team usage export (Date through
        Cost or Requests).
      </p>
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-foreground transition hover:bg-primary-500">
        <input
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
        Browse files
      </label>
    </section>
  );

  const modelsLabel = (() => {
    if (excludedModels.size === 0) return "All models";
    if (excludedModels.size === allModels.length) return "None selected";
    return allModels.filter((m) => !excludedModels.has(m)).join(", ");
  })();

  const topModelSub = (() => {
    if (!kpis.topTokensModel) return "no model usage";
    const share =
      kpis.allTokens > 0 ? kpis.topTokensModelTokens / kpis.allTokens : 0;
    return `${formatCompact(kpis.topTokensModelTokens)} · ${formatPct(share)} of tokens`;
  })();

  return (
    <div className="min-h-screen bg-background text-content-base">
      <header className="bg-surface-elevated px-6 py-4 flex justify-between items-center">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center text-content-muted hover:text-foreground transition-colors"
            title="Back to Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-xl font-bold text-foreground">Just-in-Time</h1>
        </div>
        <div className="flex items-center space-x-4">
          {fileName && (
            <div className="flex items-center gap-2 text-xs text-content-muted">
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span className="max-w-[200px] truncate">{fileName}</span>
              <button
                type="button"
                onClick={() => {
                  setRows([]);
                  setFileName(null);
                  setParseErrors([]);
                  setFromDay("");
                  setToDay("");
                  setKindFilter({});
                  setExcludedModels(new Set());
                }}
                className="rounded p-1 hover:bg-surface-highlight"
                aria-label="Clear data"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <Link
            href="/logs"
            className="text-sm text-content-muted hover:text-foreground font-medium transition-colors"
          >
            Meeting Log
          </Link>
          <Link
            href="/cursor-usage"
            className="text-sm bg-cta text-cta-text px-3 py-1 rounded font-medium"
          >
            Cursor usage
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-8 px-4 py-8">
        <div>
          <h2 className="text-lg font-semibold text-content-title">
            Cursor usage
          </h2>
          <p className="mt-1 text-sm text-content-muted">
            Token volume and model mix from a team usage CSV export.
          </p>
        </div>

        {parseErrors.length > 0 ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning-border/60 bg-warning-bg/30 px-4 py-3 text-sm text-warning-200/90">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <ul className="list-inside list-disc space-y-1">
              {parseErrors.slice(0, 6).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {rows.length === 0 ? (
          uploadSection
        ) : (
          <>
            <section className="rounded-xl border border-border-subtle bg-surface-elevated p-5 shadow-sm">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-content-muted">
                      From (UTC day)
                    </label>
                    <input
                      type="date"
                      value={fromDay}
                      onChange={(e) => setFromDay(e.target.value)}
                      className="w-36 rounded-md border border-border-base bg-surface-highlight px-3 py-1.5 text-sm text-content-title outline-none focus:border-primary-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-content-muted">
                      To (UTC day)
                    </label>
                    <input
                      type="date"
                      value={toDay}
                      onChange={(e) => setToDay(e.target.value)}
                      className="w-36 rounded-md border border-border-base bg-surface-highlight px-3 py-1.5 text-sm text-content-title outline-none focus:border-primary-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-content-muted">
                      Kind
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {Object.keys(kindFilter)
                        .sort()
                        .map((k) => (
                          <label
                            key={k}
                            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs transition ${
                              kindFilter[k]
                                ? "border-primary-500 bg-primary-500/10 text-primary-200"
                                : "border-border-base bg-surface-highlight text-content-muted hover:border-border-strong"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={kindFilter[k]}
                              onChange={() =>
                                setKindFilter((prev) => ({
                                  ...prev,
                                  [k]: !prev[k],
                                }))
                              }
                              className="hidden"
                            />
                            {k}
                          </label>
                        ))}
                    </div>
                  </div>
                </div>

                <div className="relative flex-1 min-w-0 lg:min-w-[16rem]">
                  <label className="mb-1.5 block text-xs font-medium text-content-muted">
                    Models
                  </label>
                  <button
                    type="button"
                    onClick={() => setModelsOpen((p) => !p)}
                    className="flex w-full items-center gap-2 rounded-md border border-border-base bg-surface-highlight px-3 py-1.5 text-left text-sm text-content-title outline-none focus:border-primary-400"
                  >
                    <span className="flex-1 truncate">{modelsLabel}</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 shrink-0 text-content-muted transition-transform ${
                        modelsOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {modelsOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setModelsOpen(false)}
                      />
                      <div className="absolute right-0 z-30 mt-1 w-full rounded-md border border-border-base bg-surface-elevated shadow-lg">
                        <div className="flex items-center justify-between border-b border-border-subtle px-3 py-1.5">
                          <span className="text-xs text-content-muted">
                            {allModels.length - excludedModels.size}/
                            {allModels.length} selected
                          </span>
                          <div className="flex items-center gap-2">
                            {excludedModels.size > 0 && (
                              <button
                                type="button"
                                onClick={selectAllModels}
                                className="text-xs text-primary-400 hover:underline"
                              >
                                All
                              </button>
                            )}
                            {excludedModels.size < allModels.length && (
                              <button
                                type="button"
                                onClick={deselectAllModels}
                                className="text-xs text-primary-400 hover:underline"
                              >
                                None
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="custom-scrollbar max-h-48 overflow-y-auto p-1">
                          {allModels.map((m) => (
                            <label
                              key={m}
                              className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-surface-active"
                            >
                              <input
                                type="checkbox"
                                checked={!excludedModels.has(m)}
                                onChange={() => toggleModelExcluded(m)}
                                className="rounded border-foreground bg-background text-cta-text accent-cta focus:ring-0 focus:ring-offset-0"
                              />
                              <span className="truncate text-content-title">
                                {m}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </section>

            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <KpiCard
                label="Total tokens"
                value={formatCompact(kpis.allTokens)}
                sub={`${formatFull(kpis.allTokens)} exact`}
                emphasize
              />
              <KpiCard
                label="Events"
                value={formatFull(kpis.allEvents)}
                sub={`${formatFull(kpis.users)} users`}
                emphasize
              />
              <KpiCard
                label="Models used"
                value={formatFull(kpis.models)}
                sub={`${formatFull(kpis.includedEvents)} Included · ${formatFull(kpis.freeEvents)} Free`}
              />
              <KpiCard
                label="Avg tokens / event"
                value={formatCompact(kpis.avgTokensPerEvent)}
                sub={`${formatFull(Math.round(kpis.avgTokensPerEvent))} exact`}
              />
              <KpiCard
                label="Top model"
                value={kpis.topTokensModel || "—"}
                sub={topModelSub}
              />
              <KpiCard
                label="Cache read share"
                value={formatPct(kpis.cacheReadRatio)}
                sub="of cache + prompt + output"
              />
            </section>

            <ToggleCard
              title="Daily tokens"
              description="Token volume per UTC day with running total."
              renderChart={() => (
                <div className="h-[min(360px,50vh)] w-full min-h-[260px] p-4 pt-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={dailyTokenSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                      <XAxis
                        dataKey="day"
                        tick={{ fill: "#9ca3af", fontSize: 11 }}
                      />
                      <YAxis
                        yAxisId="left"
                        tick={{ fill: "#9ca3af", fontSize: 11 }}
                        tickFormatter={formatCompact}
                        width={56}
                      />
                      <YAxis
                        yAxisId="right"
                        orientation="right"
                        tick={{ fill: "#9ca3af", fontSize: 11 }}
                        tickFormatter={formatCompact}
                        width={56}
                      />
                      <Tooltip
                        {...commonTooltipProps}
                        formatter={(v: number, name: string) => [
                          formatFull(v),
                          name,
                        ]}
                      />
                      <Legend
                        wrapperStyle={{
                          fontSize: 11,
                          color: "rgb(229 231 235)",
                        }}
                      />
                      <Bar
                        yAxisId="left"
                        dataKey="tokens"
                        name="Daily tokens"
                        fill={CHART_COLORS[0]}
                        radius={[3, 3, 0, 0]}
                        opacity={0.9}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="cumulative"
                        name="Cumulative"
                        stroke={CHART_COLORS[1]}
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
              renderTable={() => (
                <table className="w-full text-left text-xs">
                  <thead className="bg-surface-highlight text-content-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Day</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Tokens
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Cumulative
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Events
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {dailyTokenSeries.map((d) => (
                      <tr key={d.day} className="hover:bg-surface-highlight">
                        <td className="px-3 py-1.5 font-mono text-content-muted">
                          {d.day}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatFull(d.tokens)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatFull(d.cumulative)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono">
                          {formatFull(d.events)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            />

            <section className="grid gap-6 lg:grid-cols-2">
              <ToggleCard
                title="Tokens by model"
                description="Models ranked by total tokens. Toggle table for share and averages."
                renderChart={() => (
                  <div className="h-[380px] w-full p-4 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={byModel.slice(0, 12)}
                        layout="vertical"
                        margin={{ left: 8, right: 12 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                        <XAxis
                          type="number"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                          tickFormatter={formatCompact}
                        />
                        <YAxis
                          type="category"
                          dataKey="model"
                          width={150}
                          tick={{ fill: "#9ca3af", fontSize: 10 }}
                        />
                        <Tooltip
                          {...commonTooltipProps}
                          formatter={(v: number) => formatFull(v)}
                        />
                        <Bar
                          dataKey="tokens"
                          name="Tokens"
                          radius={[0, 4, 4, 0]}
                        >
                          {byModel.slice(0, 12).map((_, i) => (
                            <Cell
                              key={_.model}
                              fill={CHART_COLORS[i % CHART_COLORS.length]}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                renderTable={() => (
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-surface-highlight text-content-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Model</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Tokens
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Share
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Events
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Avg / event
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {byModel.map((m) => (
                        <tr
                          key={m.model}
                          className="hover:bg-surface-highlight"
                        >
                          <td className="max-w-[200px] truncate px-3 py-1.5 font-medium">
                            {m.model}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(m.tokens)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-content-muted">
                            {formatPct(m.tokenShare)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(m.events)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(Math.round(m.avgTokensPerEvent))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />

              <ToggleCard
                title="Token mix by day"
                description="Input (no cache), cache write, cache read, and output tokens stacked by UTC day."
                renderChart={() => (
                  <div className="h-[380px] w-full p-4 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={byDay}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                        <XAxis
                          dataKey="day"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                        />
                        <YAxis
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                          tickFormatter={formatCompact}
                          width={48}
                        />
                        <Tooltip
                          {...commonTooltipProps}
                          formatter={(v: number) => formatFull(v)}
                        />
                        <Legend
                          wrapperStyle={{
                            fontSize: 11,
                            color: "rgb(229 231 235)",
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="inputNoCache"
                          name="Input (no cache)"
                          stackId="mix"
                          stroke={TOKEN_MIX_COLORS.inputNoCache}
                          fill={TOKEN_MIX_COLORS.inputNoCache}
                          fillOpacity={0.7}
                        />
                        <Area
                          type="monotone"
                          dataKey="inputCacheWrite"
                          name="Cache write"
                          stackId="mix"
                          stroke={TOKEN_MIX_COLORS.inputCacheWrite}
                          fill={TOKEN_MIX_COLORS.inputCacheWrite}
                          fillOpacity={0.7}
                        />
                        <Area
                          type="monotone"
                          dataKey="cacheRead"
                          name="Cache read"
                          stackId="mix"
                          stroke={TOKEN_MIX_COLORS.cacheRead}
                          fill={TOKEN_MIX_COLORS.cacheRead}
                          fillOpacity={0.7}
                        />
                        <Area
                          type="monotone"
                          dataKey="output"
                          name="Output"
                          stackId="mix"
                          stroke={TOKEN_MIX_COLORS.output}
                          fill={TOKEN_MIX_COLORS.output}
                          fillOpacity={0.7}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
                renderTable={() => (
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-surface-highlight text-content-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Day</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Input
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Cache write
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Cache read
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Output
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {byDay.map((d) => (
                        <tr key={d.day} className="hover:bg-surface-highlight">
                          <td className="px-3 py-1.5 font-mono text-content-muted">
                            {d.day}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(d.inputNoCache)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(d.inputCacheWrite)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(d.cacheRead)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(d.output)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold">
                            {formatFull(d.tokens)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />
            </section>

            {monthTokenChartData.length > 0 ? (
              <ToggleCard
                title="Tokens per month by model"
                description="Stacked token volume by UTC month. Month labels use YYYY-MM."
                renderChart={() => (
                  <div className="h-[min(420px,55vh)] w-full min-h-[280px] p-4 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={monthTokenChartData}
                        margin={{ top: 8, right: 12, left: 4, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                        <XAxis
                          dataKey="month"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                        />
                        <YAxis
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                          tickFormatter={formatCompact}
                          width={56}
                        />
                        <Tooltip
                          {...commonTooltipProps}
                          formatter={(value: number) => formatFull(value)}
                        />
                        <Legend
                          wrapperStyle={{
                            fontSize: 10,
                            paddingTop: 8,
                            color: "rgb(229 231 235)",
                          }}
                          iconType="square"
                        />
                        {monthTokenKeys.map((model, i) => (
                          <Bar
                            key={model}
                            dataKey={model}
                            stackId="month"
                            fill={CHART_COLORS[i % CHART_COLORS.length]}
                            name={model}
                          />
                        ))}
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                renderTable={() => (
                  <table className="w-full whitespace-nowrap text-left text-xs">
                    <thead className="bg-surface-highlight text-content-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Model</th>
                        {monthTokenChartData.map((d) => (
                          <th
                            key={d.month as string}
                            className="px-3 py-2 text-right font-medium"
                          >
                            {d.month}
                          </th>
                        ))}
                        <th className="px-3 py-2 text-right font-medium">
                          Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {monthTokenKeys.map((model) => {
                        let total = 0;
                        return (
                          <tr
                            key={model}
                            className="hover:bg-surface-highlight"
                          >
                            <td className="px-3 py-2 font-medium">{model}</td>
                            {monthTokenChartData.map((d) => {
                              const val = (d[model] as number) || 0;
                              total += val;
                              return (
                                <td
                                  key={d.month as string}
                                  className="px-3 py-2 text-right font-mono"
                                >
                                  {formatFull(val)}
                                </td>
                              );
                            })}
                            <td className="bg-surface-highlight/30 px-3 py-2 text-right font-mono font-bold">
                              {formatFull(total)}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="bg-surface-highlight/50 hover:bg-surface-highlight">
                        <td className="px-3 py-2 font-bold">Grand Total</td>
                        {monthTokenChartData.map((d) => {
                          const monthTotal = monthTokenKeys.reduce(
                            (acc, m) => acc + ((d[m] as number) || 0),
                            0,
                          );
                          return (
                            <td
                              key={d.month as string}
                              className="px-3 py-2 text-right font-mono font-bold text-primary-400"
                            >
                              {formatFull(monthTotal)}
                            </td>
                          );
                        })}
                        <td className="px-3 py-2 text-right font-mono font-bold text-primary-400">
                          {formatFull(
                            monthTokenKeys.reduce(
                              (acc, m) =>
                                acc +
                                monthTokenChartData.reduce(
                                  (acc2, d) => acc2 + ((d[m] as number) || 0),
                                  0,
                                ),
                              0,
                            ),
                          )}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              />
            ) : null}

            <section className="grid gap-6 lg:grid-cols-2">
              <ToggleCard
                title="Tokens by kind"
                description="How token volume splits across event kinds (Included, Free, etc.)."
                renderChart={() => (
                  <div className="h-[260px] w-full p-4 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={byKind.filter((k) => k.tokens > 0)}
                          dataKey="tokens"
                          nameKey="kind"
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={80}
                          paddingAngle={2}
                        >
                          {byKind
                            .filter((k) => k.tokens > 0)
                            .map((_, i) => (
                              <Cell
                                key={_.kind}
                                fill={CHART_COLORS[i % CHART_COLORS.length]}
                              />
                            ))}
                        </Pie>
                        <Tooltip
                          {...commonTooltipProps}
                          formatter={(v: number) => formatFull(v)}
                        />
                        <Legend
                          wrapperStyle={{
                            fontSize: 11,
                            color: "rgb(229 231 235)",
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
                renderTable={() => (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-highlight text-content-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Kind</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Tokens
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Share
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Count
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {byKind.map((k) => (
                        <tr
                          key={k.kind}
                          className="hover:bg-surface-highlight"
                        >
                          <td className="px-3 py-1.5">{k.kind}</td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(k.tokens)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono text-content-muted">
                            {formatPct(k.tokenShare)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(k.count)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />

              <ToggleCard
                title="Tokens by hour (UTC)"
                description="When token usage lands during the day."
                renderChart={() => (
                  <div className="h-[260px] w-full p-4 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={byHour}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                        <XAxis
                          dataKey="hour"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                        />
                        <YAxis
                          yAxisId="left"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                          tickFormatter={formatCompact}
                          width={52}
                        />
                        <YAxis
                          yAxisId="right"
                          orientation="right"
                          tick={{ fill: "#9ca3af", fontSize: 11 }}
                          width={40}
                        />
                        <Tooltip
                          {...commonTooltipProps}
                          formatter={(v: number, name: string) => [
                            formatFull(v),
                            name,
                          ]}
                        />
                        <Bar
                          yAxisId="left"
                          dataKey="tokens"
                          name="Tokens"
                          fill={CHART_COLORS[0]}
                          radius={[3, 3, 0, 0]}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="events"
                          name="Events"
                          stroke={CHART_COLORS[4]}
                          strokeWidth={2}
                          dot={false}
                        />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
                renderTable={() => (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface-highlight text-content-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Hour</th>
                        <th className="px-3 py-2 text-right font-medium">
                          Tokens
                        </th>
                        <th className="px-3 py-2 text-right font-medium">
                          Events
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {byHour.map((h) => (
                        <tr
                          key={h.hour}
                          className="hover:bg-surface-highlight"
                        >
                          <td className="px-3 py-1.5 font-mono">
                            {h.hour.toString().padStart(2, "0")}:00
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(h.tokens)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(h.events)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              />
            </section>

            <section className="overflow-hidden rounded-xl border border-border-subtle bg-surface-elevated">
              <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-content-title">
                    All events
                  </h2>
                  <p className="mt-0.5 text-xs text-content-muted">
                    Newest first · token breakdown per row
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-content-muted">
                  <span>{formatFull(filteredRows.length)} total</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={validPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="rounded p-1 transition hover:bg-surface-highlight disabled:opacity-50"
                    >
                      <ChevronLeft size={16} />
                    </button>
                    <span>
                      Page {validPage} of {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={validPage >= totalPages}
                      onClick={() =>
                        setCurrentPage((p) => Math.min(totalPages, p + 1))
                      }
                      className="rounded p-1 transition hover:bg-surface-highlight disabled:opacity-50"
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[980px] text-left text-xs">
                  <thead className="bg-surface-highlight text-content-muted">
                    <tr>
                      <th className="px-3 py-2 font-medium">Date (UTC)</th>
                      <th className="px-3 py-2 font-medium">User</th>
                      <th className="px-3 py-2 font-medium">Model</th>
                      <th className="px-3 py-2 font-medium">Kind</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Input
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Cache read
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Output
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {paginatedEvents.map((r, idx) => {
                      const tokens = tokensForRow(r);
                      return (
                        <tr
                          key={`${r.date.toISOString()}-${idx}`}
                          className="hover:bg-surface-highlight"
                        >
                          <td className="whitespace-nowrap px-3 py-1.5 font-mono text-content-muted">
                            {format(r.date, "yyyy-MM-dd HH:mm")}
                          </td>
                          <td className="max-w-[160px] truncate px-3 py-1.5">
                            {r.user}
                          </td>
                          <td className="max-w-[180px] truncate px-3 py-1.5">
                            {r.model}
                          </td>
                          <td className="px-3 py-1.5">{r.kind}</td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(r.inputNoCache ?? 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(r.cacheRead ?? 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono">
                            {formatFull(r.outputTokens ?? 0)}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold">
                            {formatFull(tokens)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {uploadSection}
          </>
        )}
      </main>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  emphasize = false,
}: {
  label: string;
  value: string;
  sub: string;
  emphasize?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-4 ${
        emphasize
          ? "border-primary-500/40 bg-primary-500/5"
          : "border-border-subtle bg-surface-elevated"
      }`}
    >
      <p className="text-xs text-content-muted">{label}</p>
      <p
        className={`mt-1 tracking-tight text-content-title ${
          emphasize ? "text-2xl font-bold" : "text-xl font-semibold"
        } ${value.length > 22 ? "truncate text-base" : ""}`}
        title={value}
      >
        {value}
      </p>
      {sub ? (
        <p className="mt-1 text-[11px] leading-snug text-content-subtle">
          {sub}
        </p>
      ) : null}
    </div>
  );
}

function ToggleCard({
  title,
  description,
  defaultView = "chart",
  renderChart,
  renderTable,
}: {
  title: string;
  description?: string;
  defaultView?: "chart" | "table";
  renderChart: () => ReactNode;
  renderTable: () => ReactNode;
}) {
  const [view, setView] = useState<"chart" | "table">(defaultView);
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-elevated shadow-sm">
      <div className="flex items-start justify-between gap-4 border-b border-border-subtle p-4 pb-3">
        <div>
          <h2 className="text-sm font-semibold text-content-title">{title}</h2>
          {description && (
            <p className="mt-1 text-xs text-content-muted">{description}</p>
          )}
        </div>
        <div className="flex shrink-0 rounded-lg border border-border-base bg-surface-highlight p-0.5">
          <button
            type="button"
            onClick={() => setView("chart")}
            className={`rounded-md p-1.5 transition-colors ${
              view === "chart"
                ? "bg-surface-elevated text-content-title shadow-sm"
                : "text-content-muted hover:text-[rgb(var(--content-base))]"
            }`}
            title="Chart view"
          >
            <BarChart3 size={14} />
          </button>
          <button
            type="button"
            onClick={() => setView("table")}
            className={`rounded-md p-1.5 transition-colors ${
              view === "table"
                ? "bg-surface-elevated text-content-title shadow-sm"
                : "text-content-muted hover:text-[rgb(var(--content-base))]"
            }`}
            title="Table view"
          >
            <Table size={14} />
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-x-auto">
        {view === "chart" ? renderChart() : renderTable()}
      </div>
    </div>
  );
}
