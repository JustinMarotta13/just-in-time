import { NextResponse } from "next/server";
import {
  extensionCorsHeaders,
  resolveExtensionOrSessionUser,
} from "@/lib/extensionAuth";
import {
  clearActiveMeeting,
  findActiveMeetings,
  upsertActiveMeeting,
} from "@/lib/activeMeetingStore";
import { defaultActiveMeetingTitle } from "@/lib/activeMeeting";

export const dynamic = "force-dynamic";

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed;
}

function cleanAttendees(attendees: unknown): string[] {
  if (!Array.isArray(attendees)) return [];
  const names = attendees
    .filter((item): item is string => typeof item === "string")
    .map((name) => name.trim())
    .filter(Boolean);
  return Array.from(new Set(names));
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
    const meetings = await findActiveMeetings(user.id);
    return NextResponse.json({ meetings }, { headers: extensionCorsHeaders });
  } catch (error) {
    console.error("Error fetching active meetings:", error);
    return NextResponse.json(
      { error: "Failed to fetch active meetings" },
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
    const meetingId = optionalTrimmedString(body.meetingId);
    const startTime = optionalTrimmedString(body.startTime);
    if (!meetingId || !startTime) {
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

    const title =
      optionalTrimmedString(body.title) || defaultActiveMeetingTitle(meetingId);
    const attendees = cleanAttendees(body.attendees);

    const meeting = await upsertActiveMeeting(user.id, {
      meetingId,
      title,
      startTime: start.toISOString(),
      attendees,
    });

    return NextResponse.json(
      { success: true, meeting },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error saving active meeting:", error);
    return NextResponse.json(
      { error: "Failed to save active meeting" },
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
    const url = new URL(req.url);
    const meetingId = optionalTrimmedString(url.searchParams.get("meetingId"));
    if (!meetingId) {
      return NextResponse.json(
        { error: "Missing meetingId" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }

    await clearActiveMeeting(user.id, meetingId);
    return NextResponse.json(
      { success: true },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error clearing active meeting:", error);
    return NextResponse.json(
      { error: "Failed to clear active meeting" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}
