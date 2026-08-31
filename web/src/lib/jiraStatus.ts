export type JiraBoardColumn = "inProgress" | "backlog" | "closed";

const CLOSED_STATUSES = new Set(["closed", "done", "complete", "completed"]);

export function getJiraBoardColumn(
  statusName: string | null | undefined
): JiraBoardColumn | null {
  if (!statusName) return null;
  const name = statusName.trim().toLowerCase();
  if (name === "in progress") return "inProgress";
  if (CLOSED_STATUSES.has(name)) return "closed";
  return "backlog";
}
