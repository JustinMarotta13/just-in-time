"use client";

import { useState, useMemo, useCallback } from "react";
import type { DragEvent } from "react";
import { CheckCircle2, Circle, Clock, Calendar, Loader2, GripHorizontal, Search } from "lucide-react";
import { getProjectPrefix, issueMatchesBoardFilter } from "@/lib/projectFilter";
import { getJiraBoardColumn } from "@/lib/jiraStatus";

type ColumnId = "inProgress" | "backlog" | "closed";

const DEFAULT_COLUMN_ORDER: ColumnId[] = ["backlog", "inProgress", "closed"];

interface JiraIssue {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    status?: {
      name: string;
    };
  };
}

export default function JiraKanbanBoard({ 
  events,
  issues,
  selectedEvent, 
  isLoading = false,
  onLinkTicket,
  selectedProject,
  projectQuery,
  onSelectedProjectChange,
  onProjectQueryChange,
}: { 
  events: any[];
  issues: JiraIssue[];
  selectedEvent: any; 
  isLoading?: boolean;
  onLinkTicket: (ticketId: string) => void;
  selectedProject: string[];
  projectQuery: string;
  onSelectedProjectChange: (projects: string[]) => void;
  onProjectQueryChange: (query: string) => void;
}) {
  const [columnOrder, setColumnOrder] = useState<ColumnId[]>(DEFAULT_COLUMN_ORDER);
  const [draggedColumnId, setDraggedColumnId] = useState<ColumnId | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<ColumnId | null>(null);

  const projects = useMemo(() => {
    const projSet = new Set<string>();
    issues.forEach((i) => {
      const prefix = getProjectPrefix(i.key);
      if (prefix) projSet.add(prefix);
    });
    const sortedProjects = Array.from(projSet).sort();
    return ["All", ...sortedProjects];
  }, [issues]);

  const visibleProjects = useMemo(() => {
    const query = projectQuery.trim().toLowerCase();
    if (!query) return projects;
    return projects.filter(
      (project) => project === "All" || project.toLowerCase().includes(query)
    );
  }, [projects, projectQuery]);

  const toggleProject = (project: string) => {
    if (project === "All") {
      onSelectedProjectChange(["All"]);
      return;
    }
    let next = selectedProject.filter((p) => p !== "All");
    if (next.includes(project)) {
      next = next.filter((p) => p !== project);
      if (next.length === 0) next = ["All"];
    } else {
      next = [...next, project];
    }
    onSelectedProjectChange(next);
  };

  const filteredIssues = useMemo(
    () =>
      issues.filter((issue) =>
        issueMatchesBoardFilter(
          issue.key,
          issue.fields?.summary,
          selectedProject,
          projectQuery
        )
      ),
    [issues, selectedProject, projectQuery]
  );

  const groupedIssues = useMemo(() => {
    const groups: Record<ColumnId, JiraIssue[]> = {
      closed: [],
      inProgress: [],
      backlog: [],
    };
    for (const issue of filteredIssues) {
      const column = getJiraBoardColumn(issue.fields?.status?.name);
      if (column) groups[column].push(issue);
    }
    return groups;
  }, [filteredIssues]);

  const handleColumnDragStart = useCallback((e: DragEvent, columnId: ColumnId) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-kanban-column", columnId);
    setDraggedColumnId(columnId);
  }, []);

  const handleColumnDragEnd = useCallback(() => {
    setDraggedColumnId(null);
    setDragOverColumnId(null);
  }, []);

  const handleColumnDragOver = useCallback((e: DragEvent, columnId: ColumnId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDragOverColumnId(columnId);
  }, []);

  const handleColumnDrop = useCallback((e: DragEvent, dropTargetId: ColumnId) => {
    e.preventDefault();
    const fromId = e.dataTransfer.getData("application/x-kanban-column") as ColumnId;
    if (!fromId || fromId === dropTargetId) return;
    setColumnOrder((prev) => {
      const fromIdx = prev.indexOf(fromId);
      const toIdx = prev.indexOf(dropTargetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      [next[fromIdx], next[toIdx]] = [next[toIdx], next[fromIdx]];
      return next;
    });
    setDragOverColumnId(null);
  }, []);

  const columnBg: Record<ColumnId, string> = {
    inProgress: "bg-column-progress",
    backlog: "bg-surface-elevated",
    closed: "bg-column-done",
  };

  const cardBg: Record<ColumnId, string> = {
    inProgress: "bg-primary-900/50",
    backlog: "bg-surface-highlight",
    closed: "bg-success-900/50",
  };

  const cardHoverBg: Record<ColumnId, string> = {
    inProgress: "hover:bg-primary-800/40",
    backlog: "hover:bg-surface-active",
    closed: "hover:bg-success-800/40",
  };

  const timeBadge: Record<ColumnId, string> = {
    inProgress: "bg-primary-700 text-primary-100",
    backlog: "bg-surface-active text-content-base",
    closed: "bg-success-700 text-success-300",
  };

  const renderColumn = (columnId: ColumnId, title: string, columnIssues: JiraIssue[], icon: React.ReactNode) => {
    const isDragOver = dragOverColumnId === columnId && draggedColumnId !== columnId;
    const isDragging = draggedColumnId === columnId;

    return (
      <div
        key={columnId}
        onDragOver={(e) => handleColumnDragOver(e, columnId)}
        onDrop={(e) => handleColumnDrop(e, columnId)}
        className={`flex-1 flex flex-col min-w-0 ${columnBg[columnId]} rounded-lg overflow-hidden min-h-0 transition-[box-shadow,opacity] duration-200 ease-out ${
          isDragOver
            ? "ring-2 ring-inset ring-primary-500/50"
            : ""
        } ${isDragging ? "opacity-60" : "opacity-100"}`}
      >
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <div className="mb-3 grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2">
            <div className="flex min-w-0 items-center gap-2 justify-self-start">
              {icon}
              <h2 className="min-w-0 truncate text-base font-semibold text-foreground">{title}</h2>
            </div>
            <div
              draggable
              onDragStart={(e) => handleColumnDragStart(e, columnId)}
              onDragEnd={handleColumnDragEnd}
              className="group/grabber inline-flex shrink-0 cursor-grab select-none items-center justify-center justify-self-center p-1 outline-none active:cursor-grabbing transition-colors duration-150"
              title="Drag to reorder columns"
            >
              <GripHorizontal
                strokeWidth={2}
                className={`h-3.5 w-5 transition-colors duration-150 ${
                  isDragOver || isDragging
                    ? "text-primary-400"
                    : "text-content-subtle group-hover/grabber:text-content-base"
                }`}
                aria-hidden
              />
            </div>
            <span className="justify-self-end rounded-full bg-surface-active px-2 py-0.5 text-xs text-content-base tabular-nums">
              {columnIssues.length}
            </span>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {isLoading ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-content-base" />
              </div>
            ) : columnIssues.length === 0 ? (
              <p className="py-4 text-center text-xs text-content-ghost">No tickets</p>
            ) : (
              columnIssues.map((issue) => {
                const linkedEvents = events.filter((e) => e.jiraIssueId === issue.key);
                const totalDuration = linkedEvents.reduce((sum, e) => sum + (e.duration || 0), 0);

                return (
                  <div
                    key={issue.id}
                    className={`rounded-md ${cardBg[columnId]} p-3 transition-all ${
                      selectedEvent
                        ? `cursor-pointer ${cardHoverBg[columnId]}`
                        : "cursor-not-allowed opacity-60"
                    }`}
                    onClick={() => selectedEvent && onLinkTicket(issue.key)}
                  >
                    <div className="flex items-start justify-between">
                      <a
                        href={`https://${process.env.NEXT_PUBLIC_JIRA_DOMAIN}/browse/${issue.key}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs font-medium text-foreground transition-colors hover:text-content-title hover:underline"
                      >
                        {issue.key}
                      </a>
                      {totalDuration > 0 && (
                        <span className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-xs ${timeBadge[columnId]}`}>
                          <Clock className="h-3 w-3" />
                          {Math.floor(totalDuration / 60)}m
                        </span>
                      )}
                    </div>
                    <h3 className="mb-2 mt-1 line-clamp-2 text-sm font-medium text-foreground">
                      {issue.fields?.summary || "No summary"}
                    </h3>

                    {linkedEvents.length > 0 && (
                      <div className="mt-2 max-h-[calc(4*1rem+3*0.25rem)] space-y-1 overflow-y-auto border-t border-border-subtle/30 pt-2 custom-scrollbar">
                        {linkedEvents.map((e) => (
                          <div key={e.id} className="flex items-center gap-1 text-xs text-content-base">
                            <Calendar className="h-3 w-3 text-content-base" />
                            <span className="truncate" title={e.title}>
                              {e.title}
                            </span>
                            <span className="ml-auto flex-shrink-0 text-content-base">
                              {e.start.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Project Filter */}
      {projects.length > 1 && (
        <div className="flex items-start gap-2">
          <div className="relative shrink-0">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-content-subtle"
              aria-hidden
            />
            <input
              type="text"
              value={projectQuery}
              onChange={(e) => onProjectQueryChange(e.target.value)}
              placeholder="Projects"
              aria-label="Filter projects"
              autoComplete="off"
              className="w-36 rounded-full bg-surface-highlight py-1 pl-8 pr-3 text-xs text-foreground placeholder:text-content-muted focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {visibleProjects.map((project) => {
              const isSelected = selectedProject.includes(project);
              const selectedClass = isSelected
                ? "bg-cta text-cta-text"
                : "bg-surface-highlight text-content-base hover:bg-surface-active hover:text-content-title";
              return (
                <button
                  key={project}
                  type="button"
                  onClick={() => toggleProject(project)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap ${selectedClass}`}
                >
                  {project}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex h-[50vh] max-h-[600px] min-h-[400px] flex-1 gap-4 overflow-hidden transition-[gap] duration-200">
        {columnOrder.map((id) => {
          if (id === "inProgress") {
            return renderColumn(
              id,
              "In Progress",
              groupedIssues.inProgress,
              <Clock className="h-5 w-5 text-primary-400" />
            );
          }
          if (id === "backlog") {
            return renderColumn(
              id,
              "Backlog",
              groupedIssues.backlog,
              <Circle className="h-5 w-5 text-content-base" />
            );
          }
          return renderColumn(
            id,
            "Done/Closed",
            groupedIssues.closed,
            <CheckCircle2 className="h-5 w-5 text-success-400" />
          );
        })}
      </div>
    </div>
  );
}
