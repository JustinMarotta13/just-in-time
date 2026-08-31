import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { isJiraConfigured, listProjectComponents, listProjectParentTickets } from "@/lib/jira";
import { getValidTempoAccessToken, listTempoAccountsForProject } from "@/lib/tempo";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || session.user.id === "undefined" || !session.user.email) {
    return NextResponse.json(
      { error: "Session expired or corrupted. Please sign out and sign back in." },
      { status: 401 }
    );
  }

  if (!isJiraConfigured()) {
    return NextResponse.json({ error: "Jira API credentials not configured" }, { status: 400 });
  }

  const projectKey = new URL(req.url).searchParams.get("projectKey")?.trim();
  if (!projectKey) {
    return NextResponse.json({ error: "projectKey is required" }, { status: 400 });
  }

  try {
    const [components, parents] = await Promise.all([
      listProjectComponents(projectKey),
      listProjectParentTickets(projectKey),
    ]);

    let accounts: { id: number; key: string; name: string }[] = [];
    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      select: {
        id: true,
        tempoAccessToken: true,
        tempoRefreshToken: true,
        tempoTokenExpiresAt: true,
      },
    });

    if (user) {
      const origin = new URL(req.url).origin;
      const tempoToken = await getValidTempoAccessToken(user, origin);
      if (tempoToken) {
        accounts = await listTempoAccountsForProject(tempoToken, projectKey);
      }
    }

    return NextResponse.json({ components, parents, accounts });
  } catch (error) {
    console.error("Error fetching Jira project options:", error);
    return NextResponse.json({ error: "Failed to fetch project options" }, { status: 500 });
  }
}
