"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2, X } from "lucide-react";

type ProjectOption = { id: string; key: string; name: string };
type ParentOption = { id: string; key: string; summary: string; issueType: string; isEpic: boolean };
type ComponentOption = { id: string; name: string };
type AccountOption = { id: number; key: string; name: string };

export type CreatedJiraTicket = {
  id: string;
  key: string;
  fields?: { summary?: string };
};

type CreateJiraTicketModalProps = {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onCreated: (issue: CreatedJiraTicket) => void;
};

const selectClassName =
  "w-full bg-surface-base border border-border-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary-500";
const inputClassName =
  "w-full bg-surface-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500";

export default function CreateJiraTicketModal({
  open,
  onClose,
  onCreated,
}: CreateJiraTicketModalProps) {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectKey, setProjectKey] = useState("");
  const [projectQuery, setProjectQuery] = useState("");
  const [parents, setParents] = useState<ParentOption[]>([]);
  const [parentKey, setParentKey] = useState("");
  const [components, setComponents] = useState<ComponentOption[]>([]);
  const [componentId, setComponentId] = useState("");
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [accountId, setAccountId] = useState("");
  const [summary, setSummary] = useState("");
  const [acceptanceCriteria, setAcceptanceCriteria] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [originalEstimate, setOriginalEstimate] = useState("");
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setLoadingProjects(true);
    fetch("/api/jira/projects")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load projects");
        setProjects(data.projects || []);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "Failed to load projects";
        setError(message);
      })
      .finally(() => setLoadingProjects(false));
  }, [open]);

  useEffect(() => {
    if (!open || !projectKey) {
      setParents([]);
      setComponents([]);
      setAccounts([]);
      return;
    }

    setLoadingOptions(true);
    setParentKey("");
    setComponentId("");
    setAccountId("");
    setError(null);

    fetch(`/api/jira/project-options?projectKey=${encodeURIComponent(projectKey)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load project options");
        setParents(data.parents || []);
        setComponents(data.components || []);
        setAccounts(data.accounts || []);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : "Failed to load project options";
        setError(message);
      })
      .finally(() => setLoadingOptions(false));
  }, [open, projectKey]);

  const filteredProjects = useMemo(() => {
    const q = projectQuery.trim().toLowerCase();
    const matches = q
      ? projects.filter((project) => {
          return (
            project.key.toLowerCase().includes(q) ||
            project.name.toLowerCase().includes(q)
          );
        })
      : projects;
    if (!projectKey) return matches;
    const selectedStillVisible = matches.some((project) => project.key === projectKey);
    if (selectedStillVisible) return matches;
    const selected = projects.find((project) => project.key === projectKey);
    if (!selected) return matches;
    return [selected, ...matches];
  }, [projects, projectQuery, projectKey]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const trimmedSummary = summary.trim();
    if (!projectKey || !trimmedSummary) {
      setError("Project and description are required");
      return;
    }

    const selectedParent = parents.find((parent) => parent.key === parentKey);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/jira/issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projectKey,
          parentKey: parentKey || undefined,
          parentIsEpic: selectedParent?.isEpic ?? false,
          summary: trimmedSummary,
          description: trimmedSummary,
          acceptanceCriteria: acceptanceCriteria.trim() || undefined,
          dueDate: dueDate || undefined,
          tempoAccountId: accountId ? Number(accountId) : undefined,
          componentId: componentId || undefined,
          originalEstimate: originalEstimate.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create ticket");
      }
      onCreated(data.issue);
      onClose();
      setSummary("");
      setAcceptanceCriteria("");
      setDueDate("");
      setOriginalEstimate("");
      setProjectKey("");
      setProjectQuery("");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to create ticket";
      setError(message);
    } finally {
      setSaving(false);
    }
  };

  const modal = (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close create ticket dialog"
        className="absolute inset-0 bg-black/60"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (!saving) onClose();
        }}
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-[81] w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar rounded-md border border-primary-500 bg-surface-active shadow-xl shadow-black/50 p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Create Jira Ticket</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1 hover:bg-surface-elevated text-content-muted rounded transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="text-[10px] text-danger-400 bg-danger-500/10 rounded px-2 py-1.5">{error}</div>
        )}

        <div>
          <label htmlFor="jira-create-project" className="block text-[10px] font-medium text-content-muted mb-1">
            Project <span className="text-danger-400">*</span>
          </label>
          <input
            id="jira-create-project-filter"
            type="text"
            value={projectQuery}
            onChange={(e) => setProjectQuery(e.target.value)}
            placeholder="Filter projects..."
            className={`${inputClassName} mb-1`}
          />
          <select
            id="jira-create-project"
            value={projectKey}
            onChange={(e) => setProjectKey(e.target.value)}
            required
            disabled={loadingProjects}
            className={selectClassName}
          >
            <option value="">{loadingProjects ? "Loading projects..." : "Select a project"}</option>
            {filteredProjects.map((project) => (
              <option key={project.id} value={project.key}>
                {project.key} — {project.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="jira-create-parent" className="block text-[10px] font-medium text-content-muted mb-1">
            Parent ticket
          </label>
          <select
            id="jira-create-parent"
            value={parentKey}
            onChange={(e) => setParentKey(e.target.value)}
            disabled={!projectKey || loadingOptions}
            className={selectClassName}
          >
            <option value="">{parentPlaceholder(projectKey, loadingOptions, parents.length)}</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.key}>
                {parent.key} — {parent.summary}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="jira-create-summary" className="block text-[10px] font-medium text-content-muted mb-1">
            Description <span className="text-danger-400">*</span>
          </label>
          <textarea
            id="jira-create-summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
            rows={3}
            placeholder="Ticket summary / description"
            className={inputClassName}
          />
        </div>

        <div>
          <label htmlFor="jira-create-ac" className="block text-[10px] font-medium text-content-muted mb-1">
            Acceptance criteria
          </label>
          <textarea
            id="jira-create-ac"
            value={acceptanceCriteria}
            onChange={(e) => setAcceptanceCriteria(e.target.value)}
            rows={3}
            placeholder="Acceptance criteria"
            className={inputClassName}
          />
        </div>

        <div>
          <label htmlFor="jira-create-due" className="block text-[10px] font-medium text-content-muted mb-1">
            Due date
          </label>
          <input
            id="jira-create-due"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className={selectClassName}
          />
        </div>

        <div>
          <label htmlFor="jira-create-account" className="block text-[10px] font-medium text-content-muted mb-1">
            Account
          </label>
          <select
            id="jira-create-account"
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            disabled={!projectKey || loadingOptions}
            className={selectClassName}
          >
            <option value="">{accountPlaceholder(projectKey, loadingOptions, accounts.length)}</option>
            {accounts.map((account) => (
              <option key={account.id} value={String(account.id)}>
                {account.name} ({account.key})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="jira-create-component" className="block text-[10px] font-medium text-content-muted mb-1">
            Component
          </label>
          <select
            id="jira-create-component"
            value={componentId}
            onChange={(e) => setComponentId(e.target.value)}
            disabled={!projectKey || loadingOptions}
            className={selectClassName}
          >
            <option value="">{componentPlaceholder(projectKey, loadingOptions, components.length)}</option>
            {components.map((component) => (
              <option key={component.id} value={component.id}>
                {component.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="jira-create-estimate" className="block text-[10px] font-medium text-content-muted mb-1">
            Original estimate
          </label>
          <input
            id="jira-create-estimate"
            type="text"
            value={originalEstimate}
            onChange={(e) => setOriginalEstimate(e.target.value)}
            placeholder="e.g. 2h or 1w 2d 4h"
            className={inputClassName}
          />
        </div>

        <div className="flex justify-end mt-1">
          <button
            type="submit"
            disabled={saving || loadingProjects}
            className="px-2.5 py-1.5 rounded text-xs font-medium bg-cta hover:bg-cta-hover text-cta-text transition-colors flex items-center gap-1 disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
            Create ticket
          </button>
        </div>
      </form>
    </div>
  );

  if (typeof document === "undefined") return modal;
  return createPortal(modal, document.body);
}

function parentPlaceholder(projectKey: string, loading: boolean, count: number): string {
  if (!projectKey) return "Select a project first";
  if (loading) return "Loading parent tickets...";
  if (count === 0) return "No epics in this project";
  return "None";
}

function accountPlaceholder(projectKey: string, loading: boolean, count: number): string {
  if (!projectKey) return "Select a project first";
  if (loading) return "Loading accounts...";
  if (count === 0) return "No Tempo accounts (connect Tempo if needed)";
  return "None";
}

function componentPlaceholder(projectKey: string, loading: boolean, count: number): string {
  if (!projectKey) return "Select a project first";
  if (loading) return "Loading components...";
  if (count === 0) return "No components in this project";
  return "None";
}
