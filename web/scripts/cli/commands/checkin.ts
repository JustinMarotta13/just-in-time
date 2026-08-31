import type { User } from "@prisma/client";
import { ACTIVE_MEETING_SOURCE } from "../../../src/lib/activeMeeting";
import {
  ACTIVE_CHECK_IN_MEETING_ID,
  ACTIVE_CHECK_IN_SOURCE,
} from "../../../src/lib/checkIn";
import type { CliArgs } from "../args";
import { prisma } from "../env";
import {
  matchesJiraKey,
  matchesProject,
  matchesQuery,
} from "../filters";
import { applyLimit, printRows } from "../output";

export async function runCheckIn(
  args: CliArgs,
  user: User
): Promise<Record<string, unknown>[]> {
  const active = await prisma.meeting.findMany({
    where: {
      userId: user.id,
      OR: [
        { meetingId: ACTIVE_CHECK_IN_MEETING_ID },
        { source: ACTIVE_CHECK_IN_SOURCE },
        { source: ACTIVE_MEETING_SOURCE },
      ],
    },
    orderBy: { startTime: "desc" },
  });

  let rows = active
    .filter((m) => matchesJiraKey(args.jira, m.jiraIssueId))
    .filter((m) => matchesProject(args.project, m.jiraIssueId))
    .filter((m) =>
      matchesQuery(args.query, m.title, m.meetingId, m.jiraIssueId, m.source)
    )
    .map((m) => {
      const kind =
        m.source === ACTIVE_MEETING_SOURCE ? "extension-live" : "menubar-check-in";
      return {
        kind,
        meetingId: m.meetingId,
        title: m.title,
        jiraIssueId: m.jiraIssueId,
        startTime: m.startTime.toISOString(),
        source: m.source,
      };
    });

  rows = applyLimit(rows, args.limit);
  printRows(
    rows,
    args.format,
    ["kind", "jiraIssueId", "title", "startTime", "meetingId"],
    args.quiet
  );
  return rows;
}
