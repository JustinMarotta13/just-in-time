import { NextResponse } from "next/server";
import {
  extensionCorsHeaders,
  resolveExtensionOrSessionUser,
} from "@/lib/extensionAuth";
import { isJiraConfigured, searchJiraIssues } from "@/lib/jira";

export const dynamic = "force-dynamic";

type JiraIssueRow = {
  key?: string;
  fields?: {
    summary?: string;
    created?: string;
    status?: { name?: string };
  };
};

function mapInProgressIssue(issue: JiraIssueRow) {
  if (!issue.key) return null;
  return {
    key: issue.key,
    summary: issue.fields?.summary || "",
    created: issue.fields?.created || "",
    status: issue.fields?.status?.name || "In Progress",
  };
}

export async function OPTIONS() {
  return NextResponse.json({}, { headers: extensionCorsHeaders });
}

export async function GET(req: Request) {
  const user = await resolveExtensionOrSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: extensionCorsHeaders }
    );
  }

  if (!isJiraConfigured()) {
    return NextResponse.json(
      { error: "Jira API credentials not configured" },
      { status: 400, headers: extensionCorsHeaders }
    );
  }

  try {
    const jql =
      'assignee = currentUser() AND status = "In Progress" ORDER BY created DESC';
    const fields = ["summary", "status", "key", "created"];
    const rawIssues = (await searchJiraIssues(jql, fields)) as JiraIssueRow[];
    const issues = rawIssues
      .map(mapInProgressIssue)
      .filter((issue): issue is NonNullable<typeof issue> => issue !== null);

    return NextResponse.json({ issues }, { headers: extensionCorsHeaders });
  } catch (error) {
    console.error("Error fetching in-progress Jira issues:", error);
    return NextResponse.json(
      { error: "Failed to fetch Jira issues" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}
