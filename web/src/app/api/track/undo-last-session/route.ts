import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import {
  extensionCorsHeaders,
  resolveExtensionOrSessionUser,
} from "@/lib/extensionAuth";

export async function OPTIONS() {
  return NextResponse.json({}, { headers: extensionCorsHeaders });
}

function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed;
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
      { error: "Unauthorized" },
      { status: 401, headers: extensionCorsHeaders }
    );
  }

  try {
    const body = (await req.json()) as { meetingId?: unknown };
    const meetingId = optionalTrimmedString(body.meetingId);
    if (!meetingId) {
      return NextResponse.json(
        { error: "Missing meetingId" },
        { status: 400, headers: extensionCorsHeaders }
      );
    }

    const { startOfDay, endOfDay } = dayBoundsFor(new Date());
    const meeting = await prisma.meeting.findFirst({
      where: {
        userId: user.id,
        meetingId,
        startTime: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
      include: {
        sessions: {
          orderBy: { leftAt: "desc" },
          take: 1,
        },
      },
    });

    if (!meeting || meeting.sessions.length === 0) {
      return NextResponse.json(
        { success: true, removed: false },
        { headers: extensionCorsHeaders }
      );
    }

    const lastSession = meeting.sessions[0];
    await prisma.meetingSession.delete({ where: { id: lastSession.id } });

    const remaining = await prisma.meetingSession.findMany({
      where: { meetingId: meeting.id },
      orderBy: { leftAt: "asc" },
    });

    const totalDuration = remaining.reduce((acc, session) => acc + session.duration, 0);
    const latestEnd =
      remaining.length > 0
        ? remaining.reduce(
            (latest, session) =>
              session.leftAt > latest ? session.leftAt : latest,
            remaining[0].leftAt
          )
        : meeting.startTime;

    await prisma.meeting.update({
      where: { id: meeting.id },
      data: {
        duration: totalDuration,
        endTime: latestEnd,
      },
    });

    return NextResponse.json(
      { success: true, removed: true },
      { headers: extensionCorsHeaders }
    );
  } catch (error) {
    console.error("Error undoing last track session:", error);
    return NextResponse.json(
      { error: "Failed to undo last session" },
      { status: 500, headers: extensionCorsHeaders }
    );
  }
}
