import prisma from "@/lib/prisma";
import {
  ACTIVE_CHECK_IN_MEETING_ID,
  ACTIVE_CHECK_IN_SOURCE,
  type ActiveCheckIn,
} from "@/lib/checkIn";

function toActiveCheckIn(meeting: {
  jiraIssueId: string | null;
  title: string | null;
  startTime: Date;
}): ActiveCheckIn | null {
  const issueKey = meeting.jiraIssueId?.trim();
  if (!issueKey) return null;
  return {
    issueKey,
    summary: meeting.title?.trim() || issueKey,
    startTime: meeting.startTime.toISOString(),
  };
}

export async function findActiveCheckIn(
  userId: string
): Promise<ActiveCheckIn | null> {
  const meeting = await prisma.meeting.findFirst({
    where: {
      userId,
      meetingId: ACTIVE_CHECK_IN_MEETING_ID,
    },
  });
  if (!meeting) return null;
  return toActiveCheckIn(meeting);
}

export async function upsertActiveCheckIn(
  userId: string,
  checkIn: ActiveCheckIn
) {
  const startTime = new Date(checkIn.startTime);
  const title = checkIn.summary || checkIn.issueKey;
  const existing = await prisma.meeting.findFirst({
    where: {
      userId,
      meetingId: ACTIVE_CHECK_IN_MEETING_ID,
    },
  });

  const data = {
    title,
    startTime,
    endTime: startTime,
    duration: 0,
    source: ACTIVE_CHECK_IN_SOURCE,
    jiraIssueId: checkIn.issueKey,
    attendees: [] as string[],
  };

  if (existing) {
    return prisma.meeting.update({
      where: { id: existing.id },
      data,
    });
  }

  return prisma.meeting.create({
    data: {
      userId,
      meetingId: ACTIVE_CHECK_IN_MEETING_ID,
      ...data,
    },
  });
}

export async function clearActiveCheckIn(userId: string) {
  await prisma.meeting.deleteMany({
    where: {
      userId,
      meetingId: ACTIVE_CHECK_IN_MEETING_ID,
    },
  });
}
