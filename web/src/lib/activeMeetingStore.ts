import prisma from "@/lib/prisma";
import {
  ACTIVE_MEETING_SOURCE,
  type ActiveMeeting,
  defaultActiveMeetingTitle,
  fromActiveMeetingStubId,
  toActiveMeetingStubId,
} from "@/lib/activeMeeting";

function toActiveMeeting(meeting: {
  meetingId: string;
  title: string | null;
  startTime: Date;
  attendees: string[];
}): ActiveMeeting | null {
  const meetId = fromActiveMeetingStubId(meeting.meetingId);
  if (!meetId) return null;
  return {
    meetingId: meetId,
    title: meeting.title?.trim() || defaultActiveMeetingTitle(meetId),
    startTime: meeting.startTime.toISOString(),
    attendees: meeting.attendees || [],
  };
}

export async function findActiveMeetings(
  userId: string
): Promise<ActiveMeeting[]> {
  const meetings = await prisma.meeting.findMany({
    where: {
      userId,
      source: ACTIVE_MEETING_SOURCE,
    },
    orderBy: { startTime: "asc" },
  });

  const active: ActiveMeeting[] = [];
  for (const meeting of meetings) {
    const item = toActiveMeeting(meeting);
    if (item) active.push(item);
  }
  return active;
}

export async function upsertActiveMeeting(
  userId: string,
  meeting: ActiveMeeting
) {
  const startTime = new Date(meeting.startTime);
  const stubMeetingId = toActiveMeetingStubId(meeting.meetingId);
  const title = meeting.title || defaultActiveMeetingTitle(meeting.meetingId);
  const attendees = meeting.attendees || [];

  const existing = await prisma.meeting.findFirst({
    where: {
      userId,
      meetingId: stubMeetingId,
    },
  });

  const data = {
    title,
    startTime,
    endTime: startTime,
    duration: 0,
    source: ACTIVE_MEETING_SOURCE,
    attendees,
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
      meetingId: stubMeetingId,
      ...data,
    },
  });
}

export async function clearActiveMeeting(userId: string, meetingId: string) {
  const stubMeetingId = toActiveMeetingStubId(meetingId);
  await prisma.meeting.deleteMany({
    where: {
      userId,
      meetingId: stubMeetingId,
    },
  });
}
