import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { isJiraConfigured, listJiraProjects } from "@/lib/jira";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id === "undefined") {
    return NextResponse.json(
      { error: "Session expired or corrupted. Please sign out and sign back in." },
      { status: 401 }
    );
  }

  if (!isJiraConfigured()) {
    return NextResponse.json({ error: "Jira API credentials not configured" }, { status: 400 });
  }

  try {
    const projects = await listJiraProjects();
    return NextResponse.json({ projects });
  } catch (error) {
    console.error("Error listing Jira projects:", error);
    return NextResponse.json({ error: "Failed to list Jira projects" }, { status: 500 });
  }
}
