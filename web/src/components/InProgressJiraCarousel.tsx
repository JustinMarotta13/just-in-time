"use client";

import { useMemo, useState } from "react";
import { format, isBefore, isSameDay, parse, startOfDay } from "date-fns";
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  Link as LinkIcon,
  Loader2,
} from "lucide-react";
import type { JiraIssue } from "@/components/TodoKanbanBoard";
import { getJiraBoardColumn } from "@/lib/jiraStatus";

type InProgressJiraCarouselProps = {
  readonly issues: JiraIssue[];
  readonly isLoading?: boolean;
};

type JiraStatusColumn = "inProgress" | "backlog" | "closed";

const STATUS_OPTIONS: {
  id: JiraStatusColumn;
  label: string;
  icon: typeof Clock;
  iconClassName: string;
}[] = [
  { id: "inProgress", label: "In Progress", icon: Clock, iconClassName: "text-primary-400" },
  { id: "backlog", label: "Backlog", icon: Circle, iconClassName: "text-content-base" },
  { id: "closed", label: "Closed", icon: CheckCircle2, iconClassName: "text-success-400" },
];

function parseJiraDueLocalDay(duedate: string | null | undefined): Date | null {
  if (!duedate) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(duedate);
  if (!m) return null;
  return startOfDay(parse(m[1], "yyyy-MM-dd", new Date()));
}

function sortByEarliestDueDate(issues: JiraIssue[]): JiraIssue[] {
  return [...issues].sort((a, b) => {
    const aDue = a.fields?.duedate;
    const bDue = b.fields?.duedate;
    if (!aDue && !bDue) return a.key.localeCompare(b.key);
    if (!aDue) return 1;
    if (!bDue) return -1;
    const byDate = aDue.localeCompare(bDue);
    if (byDate !== 0) return byDate;
    return a.key.localeCompare(b.key);
  });
}

function getDueUrgency(duedate: string | null | undefined): "none" | "today" | "past" {
  const d = parseJiraDueLocalDay(duedate);
  if (!d) return "none";
  const today = startOfDay(new Date());
  if (isBefore(d, today)) return "past";
  if (isSameDay(d, today)) return "today";
  return "none";
}

function issueMatchesStatus(issue: JiraIssue, status: JiraStatusColumn): boolean {
  return getJiraBoardColumn(issue.fields?.status?.name) === status;
}

function getProjectPrefix(key: string): string | null {
  const parts = key.split("-");
  if (parts.length < 2) return null;
  return parts[0];
}

const URGENCY_CARD: Record<ReturnType<typeof getDueUrgency>, string> = {
  none: "",
  today: "bg-yellow-950 border-yellow-900/40 hover:bg-yellow-950",
  past: "bg-red-950 border-red-900/45 hover:bg-red-950",
};

const STATUS_CARD: Record<JiraStatusColumn, string> = {
  inProgress: "bg-primary-900/50 border-primary-800/40 hover:bg-primary-800/40",
  backlog: "bg-surface-highlight border-border-base hover:bg-surface-active",
  closed: "bg-success-900/50 border-success-800/40 hover:bg-success-800/40",
};

const URGENCY_DUE_TEXT: Record<ReturnType<typeof getDueUrgency>, string> = {
  none: "text-content-muted",
  today: "text-yellow-400/90",
  past: "text-red-400/90",
};

const JIRA_DOMAIN = process.env.NEXT_PUBLIC_JIRA_DOMAIN || "";

function getCardClasses(status: JiraStatusColumn, urgency: ReturnType<typeof getDueUrgency>): string {
  if (urgency !== "none") return URGENCY_CARD[urgency];
  return STATUS_CARD[status];
}

function getProjectFilterLabel(selectedProject: string[], projects: string[]): string {
  if (selectedProject.includes("All") || selectedProject.length === 0) return "All projects";
  if (selectedProject.length === 1) return selectedProject[0];
  if (selectedProject.length === projects.length - 1) return `${selectedProject.length} projects`;
  return selectedProject.join(", ");
}

export default function InProgressJiraCarousel({
  issues,
  isLoading = false,
}: InProgressJiraCarouselProps) {
  const [selectedStatus, setSelectedStatus] = useState<JiraStatusColumn>("inProgress");
  const [selectedProject, setSelectedProject] = useState<string[]>(["All"]);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [projectsMenuOpen, setProjectsMenuOpen] = useState(false);

  const projects = useMemo(() => {
    const projSet = new Set<string>();
    issues.forEach((issue) => {
      const prefix = getProjectPrefix(issue.key);
      if (prefix) projSet.add(prefix);
    });
    return ["All", ...Array.from(projSet).sort()];
  }, [issues]);

  const filteredIssues = useMemo(() => {
    const byProject = selectedProject.includes("All")
      ? issues
      : issues.filter((issue) => {
          const prefix = getProjectPrefix(issue.key);
          return prefix !== null && selectedProject.includes(prefix);
        });

    const byStatus = byProject.filter((issue) => issueMatchesStatus(issue, selectedStatus));
    return sortByEarliestDueDate(byStatus);
  }, [issues, selectedProject, selectedStatus]);

  const activeStatus = STATUS_OPTIONS.find((option) => option.id === selectedStatus) ?? STATUS_OPTIONS[0];
  const ActiveStatusIcon = activeStatus.icon;

  const toggleProject = (project: string) => {
    if (project === "All") {
      setSelectedProject(["All"]);
      return;
    }

    let next = selectedProject.filter((p) => p !== "All");
    if (next.includes(project)) {
      next = next.filter((p) => p !== project);
      if (next.length === 0) next = ["All"];
    } else {
      next = [...next, project];
    }
    setSelectedProject(next);
  };

  const closeMenus = () => {
    setStatusMenuOpen(false);
    setProjectsMenuOpen(false);
  };

  return (
    <div className="flex min-h-[8rem] shrink-0 flex-[1] flex-col gap-2">
      <div className="flex shrink-0 items-center justify-between gap-4">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setProjectsMenuOpen(false);
              setStatusMenuOpen((open) => !open);
            }}
            className="flex items-center gap-2 rounded-md text-left outline-none transition-colors hover:text-content-title focus-visible:ring-2 focus-visible:ring-primary-500/50"
            aria-expanded={statusMenuOpen}
            aria-haspopup="listbox"
          >
            <ActiveStatusIcon className={`h-4 w-4 shrink-0 ${activeStatus.iconClassName}`} aria-hidden />
            <h2 className="text-sm font-semibold text-foreground">{activeStatus.label} — Jira</h2>
            <span className="rounded-full bg-surface-active px-2 py-0.5 text-xs text-content-base tabular-nums">
              {filteredIssues.length}
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 text-content-muted transition-transform ${statusMenuOpen ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>

          {statusMenuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={closeMenus} aria-hidden />
              <div
                role="listbox"
                aria-label="Jira status"
                className="absolute left-0 z-30 mt-1 min-w-[11rem] rounded-md border border-border-base bg-surface-elevated py-1 shadow-lg"
              >
                {STATUS_OPTIONS.map((option) => {
                  const OptionIcon = option.icon;
                  const isActive = option.id === selectedStatus;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      onClick={() => {
                        setSelectedStatus(option.id);
                        setStatusMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors ${
                        isActive
                          ? "bg-surface-active text-foreground"
                          : "text-content-base hover:bg-surface-highlight hover:text-foreground"
                      }`}
                    >
                      <OptionIcon className={`h-4 w-4 shrink-0 ${option.iconClassName}`} aria-hidden />
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {projects.length > 1 && (
          <div className="relative min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStatusMenuOpen(false);
                setProjectsMenuOpen((open) => !open);
              }}
              className="flex max-w-[14rem] items-center gap-2 rounded-md border border-border-base bg-surface-highlight px-3 py-1.5 text-left text-xs text-content-title outline-none transition-colors hover:bg-surface-active focus:border-primary-400 sm:max-w-xs sm:text-sm"
              aria-expanded={projectsMenuOpen}
              aria-haspopup="listbox"
            >
              <span className="truncate">{getProjectFilterLabel(selectedProject, projects)}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-content-muted transition-transform ${projectsMenuOpen ? "rotate-180" : ""}`}
                aria-hidden
              />
            </button>

            {projectsMenuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={closeMenus} aria-hidden />
                <div className="absolute right-0 z-30 mt-1 w-52 rounded-md border border-border-base bg-surface-elevated shadow-lg">
                  <div className="flex items-center justify-between border-b border-border-subtle px-3 py-1.5">
                    <span className="text-xs text-content-muted">Projects</span>
                    <button
                      type="button"
                      onClick={() => setSelectedProject(["All"])}
                      className="text-xs text-primary-400 hover:underline"
                    >
                      All
                    </button>
                  </div>
                  <div className="custom-scrollbar max-h-48 overflow-y-auto p-1">
                    {projects.map((project) => {
                      const isSelected = selectedProject.includes(project);
                      return (
                        <label
                          key={project}
                          className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-surface-active"
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleProject(project)}
                            className="rounded border-foreground bg-background text-cta-text accent-cta focus:ring-0 focus:ring-offset-0"
                          />
                          <span className="truncate text-content-title">{project}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <div
        aria-label={`${activeStatus.label} Jira tickets`}
        className="jira-carousel-scrollbar min-h-0 flex-1 overflow-x-auto overflow-y-hidden"
      >
        {isLoading && (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-content-base" />
          </div>
        )}
        {!isLoading && filteredIssues.length === 0 && (
          <div className="flex h-full items-center justify-center text-xs text-content-ghost">
            No {activeStatus.label} Jira tickets
          </div>
        )}
        {!isLoading && filteredIssues.length > 0 && (
          <div className="flex h-full gap-3">
            {filteredIssues.map((issue) => {
              const urgency = getDueUrgency(issue.fields?.duedate);
              const dueDay = parseJiraDueLocalDay(issue.fields?.duedate);

              return (
                <a
                  key={issue.id}
                  href={`https://${JIRA_DOMAIN}/browse/${issue.key}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`flex h-full w-64 shrink-0 flex-col rounded-md border p-3 transition-colors ${getCardClasses(selectedStatus, urgency)}`}
                >
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-primary-300">
                    <LinkIcon className="h-3 w-3 shrink-0" aria-hidden />
                    {issue.key}
                  </div>
                  <h3 className="mt-1 line-clamp-2 text-sm font-medium text-foreground">
                    {issue.fields?.summary || "No summary"}
                  </h3>
                  <div className={`mt-auto flex items-center gap-1 pt-2 text-[10px] ${URGENCY_DUE_TEXT[urgency]}`}>
                    <Calendar className="h-3 w-3 shrink-0" aria-hidden />
                    {dueDay ? format(dueDay, "MMM d, yyyy") : "No due date"}
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
