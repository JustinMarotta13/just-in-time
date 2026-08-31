export const ACTIVE_MEETING_SOURCE = "extension-active";
export const ACTIVE_MEETING_STUB_PREFIX = "live-";

export type ActiveMeeting = {
  meetingId: string;
  title: string;
  startTime: string;
  attendees: string[];
};

export function toActiveMeetingStubId(meetingId: string): string {
  return `${ACTIVE_MEETING_STUB_PREFIX}${meetingId}`;
}

export function fromActiveMeetingStubId(
  stubMeetingId: string
): string | null {
  if (!stubMeetingId.startsWith(ACTIVE_MEETING_STUB_PREFIX)) return null;
  const meetId = stubMeetingId.slice(ACTIVE_MEETING_STUB_PREFIX.length);
  if (!meetId) return null;
  return meetId;
}

export function activeMeetingEventId(meetingId: string): string {
  return `extension-active-${meetingId}`;
}

export function isActiveExtensionMeeting(meeting: {
  meetingId?: string;
  source?: string;
}): boolean {
  return meeting.source === ACTIVE_MEETING_SOURCE;
}

export function defaultActiveMeetingTitle(meetingId: string): string {
  return `Meet: ${meetingId}`;
}
