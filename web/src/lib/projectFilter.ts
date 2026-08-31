export function getProjectPrefix(key: string): string | null {
  const parts = key.split("-");
  if (parts.length < 2) return null;
  return parts[0];
}

function matchesSelectedProjects(issueKey: string | null | undefined, selectedProject: string[]): boolean {
  if (selectedProject.includes("All")) return true;
  const prefix = getProjectPrefix(issueKey || "");
  return prefix !== null && selectedProject.includes(prefix);
}

function textIncludesQuery(value: string | null | undefined, query: string): boolean {
  return (value ?? "").toLowerCase().includes(query);
}

export function issueMatchesBoardFilter(
  issueKey: string,
  summary: string | undefined,
  selectedProject: string[],
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (q) {
    const prefix = getProjectPrefix(issueKey);
    const matchesQuery =
      textIncludesQuery(issueKey, q) ||
      textIncludesQuery(summary, q) ||
      textIncludesQuery(prefix, q);
    if (!matchesQuery) return false;
  }
  return matchesSelectedProjects(issueKey, selectedProject);
}

export function todoMatchesBoardFilter(
  todo: { title: string; description?: string | null; jiraIssueId?: string | null },
  selectedProject: string[],
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (q) {
    const matchesQuery =
      textIncludesQuery(todo.title, q) ||
      textIncludesQuery(todo.description, q) ||
      textIncludesQuery(todo.jiraIssueId, q);
    if (!matchesQuery) return false;
  }
  return matchesSelectedProjects(todo.jiraIssueId, selectedProject);
}
