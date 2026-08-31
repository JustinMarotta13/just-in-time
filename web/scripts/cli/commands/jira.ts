import { searchJiraIssues, isJiraConfigured } from "../../../src/lib/jira";
import { getJiraBoardColumn } from "../../../src/lib/jiraStatus";
import type { CliArgs } from "../args";
import {
  matchesJiraKey,
  matchesJiraStatus,
  matchesProject,
  matchesQuery,
} from "../filters";
import { applyLimit, printRows } from "../output";

type JiraIssueRow = {
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string };
    priority?: { name?: string };
    updated?: string;
    duedate?: string | null;
  };
};

export async function runJira(args: CliArgs): Promise<Record<string, unknown>[]> {
  if (!isJiraConfigured()) {
    throw new Error("Jira credentials not configured (JIRA_EMAIL, JIRA_API_TOKEN, JIRA_CLOUD_ID/DOMAIN)");
  }

  const jql = "assignee=currentUser() ORDER BY updated DESC";
  const fields = ["summary", "status", "key", "id", "assignee", "priority", "updated", "duedate"];
  const issues = (await searchJiraIssues(jql, fields)) as JiraIssueRow[];

  let rows = issues
    .filter((issue) => Boolean(issue.key))
    .filter((issue) => matchesJiraKey(args.jira, issue.key))
    .filter((issue) => matchesProject(args.project, issue.key))
    .filter((issue) => matchesJiraStatus(args.status, issue.fields?.status?.name))
    .filter((issue) =>
      matchesQuery(
        args.query,
        issue.key,
        issue.fields?.summary,
        issue.fields?.status?.name
      )
    )
    .map((issue) => {
      const status = issue.fields?.status?.name || "";
      return {
        key: issue.key,
        summary: issue.fields?.summary || "",
        status,
        column: getJiraBoardColumn(status),
        priority: issue.fields?.priority?.name || "",
        duedate: issue.fields?.duedate || "",
        updated: issue.fields?.updated || "",
      };
    });

  rows = applyLimit(rows, args.limit);
  printRows(
    rows,
    args.format,
    ["key", "status", "column", "summary", "priority", "duedate", "updated"],
    args.quiet
  );
  return rows;
}
