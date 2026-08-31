import type { User } from "@prisma/client";
import { ACTIVE_MEETING_SOURCE } from "../../../src/lib/activeMeeting";
import { ACTIVE_CHECK_IN_MEETING_ID } from "../../../src/lib/checkIn";
import type { CliArgs } from "../args";
import { defaultDateRange, prisma } from "../env";
import {
  matchesJiraKey,
  matchesProject,
  matchesQuery,
  matchesSource,
} from "../filters";
import { applyLimit, printRows } from "../output";

export async function runMeetings(args: CliArgs, user: User): Promise<Record<string, unknown>[]> {
  const { timeMin, timeMax } = defaultDateRange(args.from, args.to);

  const meetings = await prisma.meeting.findMany({
    where: {
      userId: user.id,
      meetingId: { not: ACTIVE_CHECK_IN_MEETING_ID },
      source: { not: ACTIVE_MEETING_SOURCE },
      startTime: { gte: timeMin, lte: timeMax },
    },
    include: {
      sessions: { orderBy: { joinedAt: "asc" } },
    },
    orderBy: { startTime: "desc" },
  });

  let rows = meetings
    .filter((m) => matchesJiraKey(args.jira, m.jiraIssueId))
    .filter((m) => matchesProject(args.project, m.jiraIssueId))
    .filter((m) => matchesSource(args.source, m.source))
    .filter((m) => matchesQuery(args.query, m.title, m.meetingId, m.jiraIssueId, m.source))
    .filter((m) => !args.loggedOnly || Boolean(m.tempoWorklogId))
    .map((m) => ({
      id: m.id,
      meetingId: m.meetingId,
      title: m.title,
      startTime: m.startTime.toISOString(),
      endTime: m.endTime.toISOString(),
      durationSec: m.duration,
      source: m.source,
      jiraIssueId: m.jiraIssueId,
      tempoWorklogId: m.tempoWorklogId,
      attendees: m.attendees,
      sessions: m.sessions.length,
    }));

  rows = applyLimit(rows, args.limit);
  printRows(
    rows,
    args.format,
    [
      "startTime",
      "endTime",
      "title",
      "jiraIssueId",
      "source",
      "tempoWorklogId",
      "durationSec",
    ],
    args.quiet
  );
  return rows;
}
