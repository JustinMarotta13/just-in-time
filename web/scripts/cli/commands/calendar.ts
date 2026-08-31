import ICAL from "ical.js";
import type { CliArgs } from "../args";
import { defaultDateRange } from "../env";
import {
  matchesJiraKey,
  matchesProject,
  matchesQuery,
} from "../filters";
import { applyLimit, printRows } from "../output";

type CalendarRow = {
  id: string;
  summary: string;
  start: string;
  end: string;
  meetId: string | null;
  jiraIssueId: string | null;
};

export async function runCalendar(args: CliArgs): Promise<Record<string, unknown>[]> {
  const icalUrl = process.env.GOOGLE_ICAL_URL;
  if (!icalUrl || !icalUrl.startsWith("http")) {
    throw new Error("GOOGLE_ICAL_URL is not configured in web/.env");
  }

  const { timeMin, timeMax } = defaultDateRange(args.from, args.to);
  const response = await fetch(icalUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch iCal feed (${response.status})`);
  }

  const icalData = await response.text();
  const events = parseIcalEvents(icalData, timeMin, timeMax);

  let rows: CalendarRow[] = events
    .filter((e) => matchesJiraKey(args.jira, e.jiraIssueId))
    .filter((e) => matchesProject(args.project, e.jiraIssueId))
    .filter((e) =>
      matchesQuery(args.query, e.summary, e.meetId, e.jiraIssueId, e.id)
    );

  rows = applyLimit(rows, args.limit);
  printRows(
    rows as unknown as Record<string, unknown>[],
    args.format,
    ["start", "end", "summary", "jiraIssueId", "meetId"],
    args.quiet
  );
  return rows as unknown as Record<string, unknown>[];
}

function parseIcalEvents(
  icalData: string,
  timeMin: Date,
  timeMax: Date
): CalendarRow[] {
  const jcalData = ICAL.parse(icalData);
  const comp = new ICAL.Component(jcalData);
  const vevents = comp.getAllSubcomponents("vevent");
  const icalTimeMin = ICAL.Time.fromJSDate(timeMin, true);
  const icalTimeMax = ICAL.Time.fromJSDate(timeMax, true);
  const meetEvents: CalendarRow[] = [];

  for (const vevent of vevents) {
    try {
      const event = new ICAL.Event(vevent);
      if (event.isRecurring()) {
        pushRecurringOccurrences(event, icalTimeMin, icalTimeMax, meetEvents);
        continue;
      }
      pushSingleEvent(event, timeMin, timeMax, meetEvents);
    } catch (error) {
      console.error("Error processing calendar event", error);
    }
  }

  meetEvents.sort(
    (a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()
  );
  return meetEvents;
}

function pushRecurringOccurrences(
  event: ICAL.Event,
  icalTimeMin: ICAL.Time,
  icalTimeMax: ICAL.Time,
  meetEvents: CalendarRow[]
): void {
  const iter = event.iterator();
  let next = iter.next();
  while (next && next.compare(icalTimeMax) <= 0) {
    if (next.compare(icalTimeMin) >= 0) {
      const start = next.toJSDate();
      const durationSeconds = eventDurationSeconds(event);
      const end = new Date(start.getTime() + durationSeconds * 1000);
      meetEvents.push(toCalendarRow(event, start, end));
    }
    next = iter.next();
  }
}

function pushSingleEvent(
  event: ICAL.Event,
  timeMin: Date,
  timeMax: Date,
  meetEvents: CalendarRow[]
): void {
  const start = event.startDate ? event.startDate.toJSDate() : null;
  if (!start || start < timeMin || start > timeMax) return;
  const end = event.endDate ? event.endDate.toJSDate() : start;
  meetEvents.push(toCalendarRow(event, start, end));
}

function eventDurationSeconds(event: ICAL.Event): number {
  if (event.duration) return event.duration.toSeconds();
  if (event.endDate && event.startDate) {
    return event.endDate.toUnixTime() - event.startDate.toUnixTime();
  }
  return 0;
}

function toCalendarRow(
  event: ICAL.Event,
  start: Date,
  end: Date
): CalendarRow {
  const description = event.description || "";
  const location = event.location || "";
  const meetMatch =
    location.match(/meet\.google\.com\/([a-z0-9\-]+)/) ||
    description.match(/meet\.google\.com\/([a-z0-9\-]+)/);
  const jiraMatch = (event.summary || "").match(/\b([A-Z]+-\d+)\b/);

  return {
    id: event.uid,
    summary: event.summary || "",
    start: start.toISOString(),
    end: end.toISOString(),
    meetId: meetMatch?.[1] ?? null,
    jiraIssueId: jiraMatch?.[1] ?? null,
  };
}
