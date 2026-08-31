import { NextResponse } from "next/server";
import {
  extensionCorsHeaders,
  resolveExtensionOrSessionUser,
} from "@/lib/extensionAuth";
import {
  clearActiveCheckIn,
  findActiveCheckIn,
  upsertActiveCheckIn,
} from "@/lib/checkInStore";

export const dynamic = "force-dynamic";

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed;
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

  try {
    const checkIn = await findActiveCheckIn(user.id);
    return NextResponse.json({ checkIn }, { headers: extensionCorsHeaders });
  } catch (error) {
    console.error("Error fetching active check-in:", error);
    return NextResponse.json(
      { error: "Failed to fetch check-in" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}

export async function POST(req: Request) {
  const user = await resolveExtensionOrSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: extensionCorsHeaders }
    );
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const issueKey = optionalTrimmedString(body.issueKey);
    const startTime = optionalTrimmedString(body.startTime);
    if (!issueKey || !startTime) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }

    const start = new Date(startTime);
    if (Number.isNaN(start.getTime())) {
      return NextResponse.json(
        { error: "Invalid startTime" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }

    const summary = optionalTrimmedString(body.summary) || issueKey;
    const checkIn = await upsertActiveCheckIn(user.id, {
      issueKey,
      summary,
      startTime: start.toISOString(),
    });

    return NextResponse.json(
      { success: true, checkIn },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error saving active check-in:", error);
    return NextResponse.json(
      { error: "Failed to save check-in" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}

export async function DELETE(req: Request) {
  const user = await resolveExtensionOrSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: extensionCorsHeaders }
    );
  }

  try {
    await clearActiveCheckIn(user.id);
    return NextResponse.json(
      { success: true },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error clearing active check-in:", error);
    return NextResponse.json(
      { error: "Failed to clear check-in" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}
