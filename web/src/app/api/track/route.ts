import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  extensionCorsHeaders,
  resolveExtensionOrSessionUser,
} from "@/lib/extensionAuth";
import { clearActiveCheckIn } from "@/lib/checkInStore";

export async function OPTIONS() {
  return NextResponse.json({}, { headers: extensionCorsHeaders });
}

type TrackBody = {
  meetingId?: string;
  startTime?: string;
  endTime?: string;
  attendees?: unknown;
  jiraIssueId?: unknown;
  title?: unknown;
  source?: unknown;
};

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
    .map((name) =>
      name
        .replace(/'s microphone$/i, "")
        .replace(/'s presentation$/i, "")
        .trim()
    )
    .filter(Boolean);
  return Array.from(new Set(names));
}

function dayBoundsFor(start: Date) {
  const startOfDay = new Date(start);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(start);
  endOfDay.setHours(23, 59, 59, 999);
  return { startOfDay, endOfDay };
}

export async function POST(req: Request) {
  const user = await resolveExtensionOrSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { error: "Session expired or corrupted. Please sign out and sign back in." },
      { status: 401, headers: extensionCorsHeaders }
    );
  }

  try {
    const body = (await req.json()) as TrackBody;
    const meetingId = optionalTrimmedString(body.meetingId);
    const { startTime, endTime } = body;

    if (!meetingId || !startTime || !endTime) {
      return NextResponse.json(
        { error: "Missing required fields" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }

    const start = new Date(startTime);
    const end = new Date(endTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      return NextResponse.json(
        { error: "Invalid startTime or endTime" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }
    if (end.getTime() <= start.getTime()) {
      return NextResponse.json(
        { error: "endTime must be after startTime" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }
    const sessionDuration = Math.round((end.getTime() - start.getTime()) / 1000);
    const { startOfDay, endOfDay } = dayBoundsFor(start);
    const incomingAttendees = cleanAttendees(body.attendees);
    const jiraIssueId = optionalTrimmedString(body.jiraIssueId);
    const title =
      optionalTrimmedString(body.title) || `Meet: ${meetingId}`;
    const source = optionalTrimmedString(body.source) || "extension";

    let meeting = await prisma.meeting.findFirst({
      where: {
        userId: user.id,
        meetingId,
        startTime: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
    });

    if (!meeting) {
      meeting = await prisma.meeting.create({
        data: {
          userId: user.id,
          meetingId,
          title,
          startTime: start,
          endTime: end,
          duration: 0,
          source,
          attendees: incomingAttendees,
          jiraIssueId,
        },
      });
    } else {
      const existingAttendees = meeting.attendees || [];
      const mergedAttendees = Array.from(
        new Set([...existingAttendees, ...incomingAttendees])
      );
      meeting = await prisma.meeting.update({
        where: { id: meeting.id },
        data: {
          endTime: end > meeting.endTime ? end : meeting.endTime,
          attendees: mergedAttendees,
          jiraIssueId: meeting.jiraIssueId || jiraIssueId,
        },
      });
    }

    await prisma.meetingSession.create({
      data: {
        meetingId: meeting.id,
        joinedAt: start,
        leftAt: end,
        duration: sessionDuration,
      },
    });

    const allSessions = await prisma.meetingSession.findMany({
      where: { meetingId: meeting.id },
    });
    const totalDuration = allSessions.reduce(
      (acc, curr) => acc + curr.duration,
      0
    );

    meeting = await prisma.meeting.update({
      where: { id: meeting.id },
      data: { duration: totalDuration },
    });

    if (source === "menubar") {
      await clearActiveCheckIn(user.id);
    }

    return NextResponse.json(
      { success: true, meeting },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error saving tracking data:", error);
    return NextResponse.json(
      { error: "Failed to save tracking data" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}
