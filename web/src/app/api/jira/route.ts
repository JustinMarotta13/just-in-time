import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isJiraConfigured, searchJiraIssues } from "@/lib/jira";

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  if (!isJiraConfigured()) {
    return NextResponse.json({ error: "Jira API credentials not configured" }, { status: 400 });
  }

  try {
    const jql = "assignee=currentUser() ORDER BY updated DESC";
    const fields = ["summary", "status", "key", "id", "assignee", "priority", "updated", "duedate"];
    const issues = await searchJiraIssues(jql, fields);
    console.log(`Fetched ${issues.length} Jira issues`);

    return NextResponse.json({ issues });
  } catch (error) {
    console.error("Error fetching Jira issues:", error);
    return NextResponse.json({ error: "Failed to fetch Jira issues" }, { status: 500 });
  }
}
