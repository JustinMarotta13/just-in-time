import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { createJiraIssue, isJiraConfigured } from "@/lib/jira";

export const dynamic = "force-dynamic";

function asOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function asOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed;
}

export async function POST(req: Request) {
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
    const body = await req.json();
    const projectKey = asOptionalString(body.projectKey);
    const summary = asOptionalString(body.summary);
    if (!projectKey || !summary) {
      return NextResponse.json({ error: "projectKey and summary are required" }, { status: 400 });
    }

    const issue = await createJiraIssue({
      projectKey,
      parentKey: asOptionalString(body.parentKey),
      parentIsEpic: Boolean(body.parentIsEpic),
      summary,
      description: asOptionalString(body.description),
      acceptanceCriteria: asOptionalString(body.acceptanceCriteria),
      dueDate: asOptionalString(body.dueDate),
      tempoAccountId: asOptionalNumber(body.tempoAccountId),
      componentId: asOptionalString(body.componentId),
      originalEstimate: asOptionalString(body.originalEstimate),
    });

    return NextResponse.json({ issue });
  } catch (error) {
    console.error("Error creating Jira issue:", error);
    const message = error instanceof Error ? error.message : "Failed to create Jira issue";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
