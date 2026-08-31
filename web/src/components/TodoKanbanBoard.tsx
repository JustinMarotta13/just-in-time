"use client";

import { useState, useMemo, useCallback, useEffect } from "react";
import type { DragEvent, ReactNode } from "react";
import { Plus, Edit2, Trash2, Calendar, Link as LinkIcon, GripHorizontal, Loader2, Search } from "lucide-react";
import { todoMatchesBoardFilter } from "@/lib/projectFilter";
import { format, isBefore, isSameDay, parse, startOfDay } from "date-fns";

type ColumnId = "TODO" | "IN_PROGRESS" | "DONE";

/** Shared shape for API + kanban cards; exported as TodoItem so the page imports one type and avoids TS2719 duplicate-name conflicts. */
export type TodoItem = {
  id: string;
  title: string;
  description?: string | null;
  status: ColumnId;
  dueDate?: Date | string | null;
  jiraIssueId?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

const DEFAULT_COLUMN_ORDER: ColumnId[] = ["TODO", "IN_PROGRESS", "DONE"];

const COLUMN_CONFIG = {
  TODO: { title: "To Do", icon: <Calendar className="h-5 w-5 text-content-base" /> },
  IN_PROGRESS: { title: "In Progress", icon: <Edit2 className="h-5 w-5 text-primary-400" /> },
  DONE: { title: "Done", icon: <Trash2 className="h-5 w-5 text-success-400" /> },
} as const;

const TODO_COLUMN_BG: Record<ColumnId, string> = {
  TODO: "bg-surface-elevated",
  IN_PROGRESS: "bg-column-progress",
  DONE: "bg-column-done",
};

const TODO_CARD_BG: Record<ColumnId, string> = {
  TODO: "bg-surface-highlight",
  IN_PROGRESS: "bg-primary-900/50",
  DONE: "bg-success-900/50",
};

const TODO_CARD_HOVER_BG: Record<ColumnId, string> = {
  TODO: "hover:bg-surface-active",
  IN_PROGRESS: "hover:bg-primary-800/40",
  DONE: "hover:bg-success-800/40",
};

function looksLikeJiraIssueKey(value: string): boolean {
  return /^[A-Z][A-Z0-9_]*-\d+$/i.test(value.trim());
}

type TodoDueUrgency = "none" | "today" | "past";

/** Extract the yyyy-MM-dd date portion from an ISO string or Date without UTC→local day shift. */
function extractLocalDateStr(dueDate: Date | string | null | undefined): string | null {
  if (dueDate == null || dueDate === "") return null;
  const s = typeof dueDate === "string" ? dueDate : dueDate.toISOString();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : null;
}

/** Local start-of-day for a todo due field (`yyyy-MM-dd` parsed in local calendar). */
function parseTodoDueLocalDay(dueDate: Date | string | null | undefined): Date | null {
  const dateStr = extractLocalDateStr(dueDate);
  if (!dateStr) return null;
  return startOfDay(parse(dateStr, "yyyy-MM-dd", new Date()));
}

function isTodoPastDue(dueDate: Date | string | null | undefined): boolean {
  const d = parseTodoDueLocalDay(dueDate);
  if (!d) return false;
  return isBefore(d, startOfDay(new Date()));
}

function isTodoDueToday(dueDate: Date | string | null | undefined): boolean {
  const d = parseTodoDueLocalDay(dueDate);
  if (!d) return false;
  return isSameDay(d, new Date());
}

function getTodoDueUrgency(columnId: ColumnId, dueDate: TodoItem["dueDate"]): TodoDueUrgency {
  if (columnId === "DONE") return "none";
  if (isTodoPastDue(dueDate)) return "past";
  if (isTodoDueToday(dueDate)) return "today";
  return "none";
}

type TodoDueChrome = {
  card: string;
  jiraLink: string;
  dueText: string;
  dueIcon: string;
  title: string;
  desc: string;
  editBtn: string;
  deleteBtn: string;
};

function getTodoDueChrome(urgency: TodoDueUrgency, columnId: ColumnId): TodoDueChrome {
  const neutral: TodoDueChrome = {
    card: `${TODO_CARD_BG[columnId]} ${TODO_CARD_HOVER_BG[columnId]}`,
    jiraLink: "text-foreground hover:text-content-title",
    dueText: "text-content-muted",
    dueIcon: "text-content-base",
    title: "text-foreground",
    desc: "text-content-muted",
    editBtn: "text-content-ghost hover:text-foreground hover:bg-surface-active",
    deleteBtn: "text-content-ghost hover:text-destructive hover:bg-surface-active",
  };

  if (urgency === "past") {
    return {
      card: "bg-red-950 border border-red-900/45 hover:bg-red-950 hover:border-red-800/50",
      jiraLink: "text-red-300 hover:text-red-200",
      dueText: "text-red-400/90",
      dueIcon: "text-red-500/85",
      title: "text-red-50",
      desc: "text-red-200/80",
      editBtn: "text-red-400/90 hover:text-red-100 hover:bg-red-900/55",
      deleteBtn: "text-red-400/90 hover:text-red-100 hover:bg-red-950/70",
    };
  }

  if (urgency === "today") {
    return {
      card: "bg-yellow-950 border border-yellow-900/40 hover:bg-yellow-950 hover:border-yellow-700/50",
      jiraLink: "text-yellow-300 hover:text-yellow-200",
      dueText: "text-yellow-400/90",
      dueIcon: "text-yellow-500/85",
      title: "text-yellow-50",
      desc: "text-yellow-200/80",
      editBtn: "text-yellow-400/90 hover:text-yellow-100 hover:bg-yellow-900/55",
      deleteBtn: "text-yellow-400/90 hover:text-red-300 hover:bg-yellow-900/55",
    };
  }

  return neutral;
}

/** Prefer a typed issue key when it looks complete; otherwise use the key chosen from search results. */
function resolveJiraIssueKey(linked: string, search: string): string | undefined {
  const linkedTrim = linked.trim();
  const searchTrim = search.trim();
  if (searchTrim && looksLikeJiraIssueKey(searchTrim)) {
    return searchTrim.toUpperCase();
  }
  return linkedTrim || undefined;
}

export interface JiraIssue {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    status?: { name: string };
    duedate?: string | null;
  };
}

interface TodoKanbanBoardProps {
  readonly todos: TodoItem[];
  readonly issues?: JiraIssue[];
  readonly isLoading?: boolean;
  readonly selectedProject?: string[];
  readonly projectQuery?: string;
  readonly onCreate: (data: Partial<TodoItem>) => Promise<void>;
  readonly onUpdate: (id: string, data: Partial<TodoItem>) => Promise<void>;
  readonly onDelete: (id: string) => Promise<void>;
}

export default function TodoKanbanBoard({ 
  todos, 
  issues = [], 
  isLoading = false,
  selectedProject = ["All"],
  projectQuery = "",
  onCreate,
  onUpdate,
  onDelete 
}: TodoKanbanBoardProps) {
  const [columnOrder, setColumnOrder] = useState<ColumnId[]>(DEFAULT_COLUMN_ORDER);
  const [draggedColumnId, setDraggedColumnId] = useState<ColumnId | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<ColumnId | null>(null);
  const [draggedTodoId, setDraggedTodoId] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [editingTodo, setEditingTodo] = useState<TodoItem | null>(null);
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    dueDate: "",
    jiraIssueId: "",
    status: "TODO" as ColumnId,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [ticketSearch, setTicketSearch] = useState("");

  // Reset form when modal closes
  useEffect(() => {
    if (!showModal) {
      setEditingTodo(null);
      setTicketSearch("");
      setFormData({
        title: "",
        description: "",
        dueDate: "",
        jiraIssueId: "",
        status: "TODO",
      });
    }
  }, [showModal]);

  const filteredTodoIssues = useMemo(
    () =>
      issues
        .filter(
          (issue) =>
            issue.key.toLowerCase().includes(ticketSearch.toLowerCase()) ||
            (issue.fields?.summary || "").toLowerCase().includes(ticketSearch.toLowerCase())
        )
        .slice(0, 5),
    [issues, ticketSearch]
  );

  const groupedTodos = useMemo(() => {
    const groups: Record<ColumnId, TodoItem[]> = {
      TODO: [],
      IN_PROGRESS: [],
      DONE: [],
    };
    todos.forEach((todo) => {
      if (!todoMatchesBoardFilter(todo, selectedProject, projectQuery)) return;
      const status = todo.status;
      if (groups[status]) {
        groups[status].push(todo);
      } else {
        groups.TODO.push(todo);
      }
    });
    return groups;
  }, [todos, selectedProject, projectQuery]);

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

  const handleTodoDragStart = useCallback((e: DragEvent, todoId: string, fromStatus: ColumnId) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("application/x-kanban-todo", todoId);
    e.dataTransfer.setData("application/x-kanban-from-status", fromStatus);
    setDraggedTodoId(todoId);
  }, []);

  const handleTodoDragOver = useCallback((e: DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const handleTodoDrop = useCallback(async (e: DragEvent, toStatus: ColumnId) => {
    e.preventDefault();
    const todoId = e.dataTransfer.getData("application/x-kanban-todo");
    const fromStatus = e.dataTransfer.getData("application/x-kanban-from-status") as ColumnId;
    
    if (!todoId || fromStatus === toStatus) {
      setDraggedTodoId(null);
      return;
    }

    try {
      await onUpdate(todoId, { status: toStatus });
    } catch (error) {
      console.error("Failed to move todo:", error);
    }
    setDraggedTodoId(null);
  }, [onUpdate]);

  const openCreateModal = useCallback(() => {
    setEditingTodo(null);
    setTicketSearch("");
    setFormData({
      title: "",
      description: "",
      dueDate: "",
      jiraIssueId: "",
      status: "TODO",
    });
    setShowModal(true);
  }, []);

  const openEditModal = useCallback((todo: TodoItem) => {
    setEditingTodo(todo);
    setTicketSearch("");
    setFormData({
      title: todo.title,
      description: todo.description || "",
      dueDate: extractLocalDateStr(todo.dueDate) || "",
      jiraIssueId: todo.jiraIssueId || "",
      status: todo.status,
    });
    setShowModal(true);
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    setIsSubmitting(true);
    try {
      const issueKey = resolveJiraIssueKey(formData.jiraIssueId, ticketSearch);
      const payload = {
        title: formData.title.trim(),
        description: formData.description.trim() || undefined,
        dueDate: formData.dueDate || undefined,
        jiraIssueId: issueKey || undefined,
        status: formData.status,
      };

      if (editingTodo) {
        await onUpdate(editingTodo.id, payload);
      } else {
        await onCreate(payload);
      }
      setShowModal(false);
    } catch (error) {
      console.error("Failed to save todo:", error);
    } finally {
      setIsSubmitting(false);
    }
  }, [formData, ticketSearch, editingTodo, onUpdate, onCreate]);

  const handleDelete = useCallback(async (id: string) => {
    if (!confirm("Delete this todo?")) return;
    try {
      await onDelete(id);
    } catch (error) {
      console.error("Failed to delete todo:", error);
    }
  }, [onDelete]);

  const renderColumn = useCallback((columnId: ColumnId, todosInColumn: TodoItem[]) => {
    const config = COLUMN_CONFIG[columnId];
    const isDragOver = dragOverColumnId === columnId && draggedColumnId !== columnId;
    const isColumnDragging = draggedColumnId === columnId;

    let columnContent: ReactNode;
    if (isLoading) {
      columnContent = (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-content-base" />
        </div>
      );
    } else if (todosInColumn.length === 0) {
      columnContent = (
        <div
          onDrop={(e) => handleTodoDrop(e, columnId)}
          onDragOver={handleTodoDragOver}
          className="flex h-32 items-center justify-center rounded-lg bg-surface-highlight/30 text-xs text-content-ghost"
        >
          Drop todos here or create new
        </div>
      );
    } else {
      columnContent = todosInColumn.map((todo) => {
        const urgency = getTodoDueUrgency(columnId, todo.dueDate);
        const chrome = getTodoDueChrome(urgency, columnId);
        return (
        <div
          key={todo.id}
          draggable
          onDragStart={(e) => handleTodoDragStart(e, todo.id, todo.status)}
          onDragEnd={() => setDraggedTodoId(null)}
          className={`group relative rounded-md p-3 transition-all cursor-grab active:cursor-grabbing ${chrome.card} ${
            draggedTodoId === todo.id ? "opacity-50 scale-[0.98]" : ""
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                {todo.jiraIssueId && (
                  <a
                    href={`https://${process.env.NEXT_PUBLIC_JIRA_DOMAIN}/browse/${todo.jiraIssueId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 text-[10px] font-mono hover:underline ${chrome.jiraLink}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <LinkIcon className="h-3 w-3" />
                    {todo.jiraIssueId}
                  </a>
                )}
                {todo.dueDate && (
                  <span className={`flex items-center gap-1 text-[10px] ${chrome.dueText}`}>
                    <Calendar className={`h-3 w-3 shrink-0 ${chrome.dueIcon}`} />
                    {format(parseTodoDueLocalDay(todo.dueDate)!, "MMM d")}
                  </span>
                )}
              </div>
              <h3 className={`mt-1 text-sm font-medium line-clamp-2 pr-8 ${chrome.title}`}>
                {todo.title}
              </h3>
              {todo.description && (
                <p className={`mt-1 text-xs line-clamp-2 ${chrome.desc}`}>
                  {todo.description}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openEditModal(todo);
                }}
                className={`p-1 rounded ${chrome.editBtn}`}
                title="Edit"
              >
                <Edit2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(todo.id);
                }}
                className={`p-1 rounded ${chrome.deleteBtn}`}
                title="Delete"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
        );
      });
    }

    return (
      <div
        key={columnId}
        onDragOver={(e) => handleTodoDragOver(e)}
        onDrop={(e) => handleTodoDrop(e, columnId)}
        className={`relative flex h-full flex-1 flex-col min-w-0 min-h-0 ${TODO_COLUMN_BG[columnId]} rounded-lg overflow-hidden transition-all duration-200 ${
          isDragOver ? "ring-2 ring-inset ring-primary-500/50" : ""
        } ${isColumnDragging ? "opacity-60" : ""}`}
      >
        <div className="flex min-h-0 flex-1 flex-col p-4">
          <div className="mb-4 grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2">
            <div className="flex min-w-0 items-center gap-2 justify-self-start">
              {config.icon}
              <h2 className="min-w-0 truncate text-base font-semibold text-foreground">
                {config.title}
              </h2>
            </div>
            <div
              draggable
              onDragStart={(e) => handleColumnDragStart(e, columnId)}
              onDragEnd={handleColumnDragEnd}
              onDragOver={(e) => handleColumnDragOver(e, columnId)}
              onDrop={(e) => handleColumnDrop(e, columnId)}
              className="group/grabber inline-flex shrink-0 cursor-grab select-none items-center justify-center justify-self-center p-1 outline-none active:cursor-grabbing transition-colors duration-150"
              title="Drag to reorder columns"
            >
              <GripHorizontal
                strokeWidth={2}
                className={`h-3.5 w-5 transition-colors duration-150 ${
                  isDragOver || isColumnDragging
                    ? "text-primary-400"
                    : "text-content-subtle group-hover/grabber:text-content-base"
                }`}
                aria-hidden
              />
            </div>
            <span className="justify-self-end rounded-full bg-surface-active px-2 py-0.5 text-xs text-content-base tabular-nums">
              {todosInColumn.length}
            </span>
          </div>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto custom-scrollbar">
            {columnContent}
          </div>
        </div>

        {columnId === "TODO" && (
          <button
            type="button"
            onClick={openCreateModal}
            className="absolute bottom-3 right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-cta text-cta-text shadow-lg transition-transform hover:scale-110 active:scale-95"
            title="New Todo"
          >
            <Plus className="h-4.5 w-4.5" strokeWidth={2.5} />
          </button>
        )}
      </div>
    );
  }, [
    dragOverColumnId, 
    draggedColumnId, 
    draggedTodoId, 
    isLoading, 
    handleColumnDragStart, 
    handleColumnDragEnd, 
    handleColumnDragOver, 
    handleColumnDrop, 
    handleTodoDragStart, 
    handleTodoDragOver, 
    handleTodoDrop, 
    openCreateModal,
    openEditModal, 
    handleDelete
  ]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
        {columnOrder.map((columnId) => renderColumn(columnId, groupedTodos[columnId]))}
      </div>

      {/* Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/50">
          <div className="bg-surface-base rounded-xl w-full max-w-md p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-foreground mb-4">
              {editingTodo ? "Edit Todo" : "Create Todo"}
            </h3>
            
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="title" className="block text-xs font-medium text-content-base mb-1">Title</label>
                <input
                  id="title"
                  type="text"
                  value={formData.title}
                  onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  className="w-full bg-surface-elevated rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-500"
                  placeholder="What needs to be done?"
                  required
                />
              </div>

              <div>
                <label htmlFor="description" className="block text-xs font-medium text-content-base mb-1">Description (optional)</label>
                <textarea
                  id="description"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full bg-surface-elevated rounded-md px-3 py-2 text-sm h-20 focus:outline-none focus:ring-1 focus:ring-primary-500 resize-y"
                  placeholder="Details..."
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dueDate" className="block text-xs font-medium text-content-base mb-1">Due Date</label>
                  <input
                    id="dueDate"
                    type="date"
                    value={formData.dueDate}
                    onChange={(e) => setFormData({ ...formData, dueDate: e.target.value })}
                    className="w-full bg-surface-elevated rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label htmlFor="status" className="block text-xs font-medium text-content-base mb-1">Status</label>
                  <select
                    id="status"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value as ColumnId })}
                    className="w-full bg-surface-elevated rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary-500"
                  >
                    <option value="TODO">To Do</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="DONE">Done</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="todo-ticket-search" className="block text-xs font-medium text-content-base mb-1">
                  Attach Jira Ticket (optional)
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-content-subtle pointer-events-none" aria-hidden />
                  <input
                    id="todo-ticket-search"
                    type="text"
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    className="w-full bg-surface-elevated rounded-md pl-9 pr-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                    placeholder="Search tickets..."
                    autoComplete="off"
                  />
                </div>
                {ticketSearch && filteredTodoIssues.length > 0 && (
                  <div className="mt-1 bg-surface-elevated rounded-md max-h-32 overflow-y-auto custom-scrollbar">
                    {filteredTodoIssues.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        className="w-full px-2 py-2 text-left hover:bg-surface-highlight text-[11px]"
                        onClick={() => {
                          setFormData((prev) => ({ ...prev, jiraIssueId: issue.key }));
                          setTicketSearch("");
                        }}
                      >
                        <span className="font-semibold text-primary-400">{issue.key}</span>
                        <span className="text-content-muted ml-1 block truncate">{issue.fields?.summary}</span>
                      </button>
                    ))}
                  </div>
                )}
                {formData.jiraIssueId && !ticketSearch && (
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-md bg-surface-highlight px-2 py-1.5 text-[11px] text-content-base">
                    <span>
                      Linked:{" "}
                      <span className="font-mono font-semibold text-primary-400">{formData.jiraIssueId}</span>
                    </span>
                    <button
                      type="button"
                      className="shrink-0 text-xs text-content-muted hover:text-foreground underline"
                      onClick={() => setFormData((prev) => ({ ...prev, jiraIssueId: "" }))}
                    >
                      Clear
                    </button>
                  </div>
                )}
                {issues.length === 0 && (
                  <p className="text-[10px] text-content-ghost mt-1">
                    Jira issues not loaded; you can still type a key (e.g. RE-123) in the search box and save.
                  </p>
                )}
              </div>

              <div className="flex gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="flex-1 py-2 text-sm bg-surface-highlight hover:bg-surface-active rounded-md transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !formData.title.trim()}
                  className="flex-1 py-2 text-sm bg-cta hover:bg-cta-hover disabled:opacity-50 text-cta-text rounded-md transition-colors font-medium flex items-center justify-center gap-2"
                >
                  {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {editingTodo ? "Update" : "Create"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
