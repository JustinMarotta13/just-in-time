export const ACTIVE_CHECK_IN_MEETING_ID = "menubar-active";
export const ACTIVE_CHECK_IN_SOURCE = "menubar-active";
export const ACTIVE_CHECK_IN_EVENT_ID = "menubar-active-checkin";

export type ActiveCheckIn = {
  issueKey: string;
  summary: string;
  startTime: string;
};

export function isActiveCheckInMeeting(meeting: {
  meetingId?: string;
  source?: string;
}): boolean {
  return (
    meeting.meetingId === ACTIVE_CHECK_IN_MEETING_ID ||
    meeting.source === ACTIVE_CHECK_IN_SOURCE
  );
}
