import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { ACTIVE_MEETING_SOURCE } from "@/lib/activeMeeting";
import { ACTIVE_CHECK_IN_MEETING_ID } from "@/lib/checkIn";

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const url = new URL(req.url);
    const startParam = url.searchParams.get('start');
    const endParam = url.searchParams.get('end');

    const timeMin = startParam ? new Date(startParam) : new Date();
    if (!startParam) {
      timeMin.setDate(timeMin.getDate() - 90); // 90 days back
      timeMin.setHours(0, 0, 0, 0);
    }
    
    const timeMax = endParam ? new Date(endParam) : new Date();
    if (!endParam) {
      timeMax.setDate(timeMax.getDate() + 90); // 90 days forward
      timeMax.setHours(23, 59, 59, 999);
    }

    const meetings = await prisma.meeting.findMany({
      where: {
        userId: session.user.id,
        meetingId: { not: ACTIVE_CHECK_IN_MEETING_ID },
        source: { not: ACTIVE_MEETING_SOURCE },
        startTime: {
          gte: timeMin,
          lte: timeMax
        }
      },
      include: {
        sessions: {
          orderBy: {
            joinedAt: 'asc'
          }
        }
      },
      orderBy: {
        startTime: 'desc'
      }
    });

    return NextResponse.json({ meetings });
  } catch (error) {
    return NextResponse.json({ error: "Failed to fetch meetings" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { meetingId, title, startTime, endTime, source, duration, attendees, jiraIssueId } = body;

    if (!meetingId || !startTime || !endTime) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // Calculate duration if not provided
    let finalDuration = duration;
    if (finalDuration === undefined || finalDuration === null) {
      const start = new Date(startTime);
      const end = new Date(endTime);
      const durationMs = end.getTime() - start.getTime();
      finalDuration = Math.max(Math.floor(durationMs / 1000), 60); // Convert to seconds, minimum 60
    }

    const attendeeList = Array.isArray(attendees)
      ? attendees.filter((a: unknown) => typeof a === "string" && a.trim().length > 0).map((a: string) => a.trim())
      : [];

    const meeting = await prisma.meeting.create({
      data: {
        userId: session.user.id,
        meetingId,
        title: title || "New Meeting",
        startTime: new Date(startTime),
        endTime: new Date(endTime),
        duration: finalDuration,
        source: source || 'manual',
        attendees: attendeeList,
        jiraIssueId: typeof jiraIssueId === "string" && jiraIssueId.trim() ? jiraIssueId.trim() : undefined
      }
    });

    return NextResponse.json({ success: true, meeting });
  } catch (error) {
    console.error("Error creating meeting:", error);
    return NextResponse.json({ error: "Failed to create meeting" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { id, jiraIssueId, title, attendees, startTime, endTime, source } = body;

    if (!id) {
      return NextResponse.json({ error: "Meeting ID required" }, { status: 400 });
    }

    // Fetch the existing meeting to get current values
    const existingMeeting = await prisma.meeting.findUnique({
      where: { id, userId: session.user.id }
    });

    if (!existingMeeting) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    const dataToUpdate: any = {};
    if (jiraIssueId !== undefined) dataToUpdate.jiraIssueId = jiraIssueId;
    if (title !== undefined) dataToUpdate.title = title;
    if (attendees !== undefined) dataToUpdate.attendees = attendees;
    if (startTime !== undefined) dataToUpdate.startTime = new Date(startTime);
    if (endTime !== undefined) dataToUpdate.endTime = new Date(endTime);
    if (source !== undefined) dataToUpdate.source = source;

    // Recalculate duration if either time changes
    if (startTime !== undefined || endTime !== undefined) {
      const finalStartTime = startTime ? new Date(startTime) : existingMeeting.startTime;
      const finalEndTime = endTime ? new Date(endTime) : existingMeeting.endTime;
      const durationMs = finalEndTime.getTime() - finalStartTime.getTime();
      dataToUpdate.duration = Math.max(Math.floor(durationMs / 1000), 60); // Convert to seconds, minimum 60
    }

    const meeting = await prisma.meeting.update({
      where: {
        id,
        userId: session.user.id // Ensure they own it
      },
      data: dataToUpdate
    });

    return NextResponse.json({ success: true, meeting });
  } catch (error) {
    console.error("Error updating meeting:", error);
    return NextResponse.json({ error: "Failed to update meeting" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: "Meeting ID required" }, { status: 400 });
    }

    await prisma.meeting.delete({
      where: {
        id,
        userId: session.user.id
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: "Failed to delete meeting" }, { status: 500 });
  }
}
