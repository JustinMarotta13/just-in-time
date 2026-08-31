import { getProjectPrefix } from "../../src/lib/projectFilter";
import { getJiraBoardColumn } from "../../src/lib/jiraStatus";

export function matchesQuery(
  query: string | undefined,
  ...values: Array<string | null | undefined>
): boolean {
  const q = query?.trim().toLowerCase();
  if (!q) return true;
  return values.some((value) => (value ?? "").toLowerCase().includes(q));
}

export function matchesJiraKey(
  filterKey: string | undefined,
  issueKey: string | null | undefined
): boolean {
  if (!filterKey) return true;
  return (issueKey ?? "").toUpperCase() === filterKey.toUpperCase();
}

export function matchesProject(
  projects: string[] | undefined,
  issueKey: string | null | undefined
): boolean {
  if (!projects || projects.length === 0) return true;
  const prefix = getProjectPrefix(issueKey || "");
  if (!prefix) return false;
  return projects.includes(prefix.toUpperCase());
}

export function matchesSource(
  sources: string[] | undefined,
  source: string | null | undefined
): boolean {
  if (!sources || sources.length === 0) return true;
  const normalized = (source ?? "").toLowerCase();
  return sources.some((s) => s.toLowerCase() === normalized);
}

export function matchesTodoStatus(
  statusFilter: string | undefined,
  status: string
): boolean {
  if (!statusFilter) return true;
  return status.toUpperCase() === statusFilter.toUpperCase();
}

/** Accepts board column aliases or exact Jira status names. */
export function matchesJiraStatus(
  statusFilter: string | undefined,
  statusName: string | null | undefined
): boolean {
  if (!statusFilter) return true;
  const filter = statusFilter.trim().toLowerCase();
  const name = (statusName ?? "").trim().toLowerCase();
  if (!name) return false;

  if (filter === "inprogress" || filter === "in-progress" || filter === "in progress") {
    return getJiraBoardColumn(statusName) === "inProgress";
  }
  if (filter === "backlog") {
    return getJiraBoardColumn(statusName) === "backlog";
  }
  if (filter === "closed" || filter === "done") {
    return getJiraBoardColumn(statusName) === "closed";
  }
  return name === filter;
}

export function inDateRange(
  value: Date | string | null | undefined,
  timeMin: Date,
  timeMax: Date
): boolean {
  if (!value) return false;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date >= timeMin && date <= timeMax;
}
