import type { User } from "@prisma/client";
import { getJiraBasicAuthHeader, getJiraRestBaseUrl, isJiraConfigured } from "../../../src/lib/jira";
import { getValidTempoAccessToken } from "../../../src/lib/tempo";
import type { CliArgs } from "../args";
import { defaultDateRange } from "../env";
import {
  matchesJiraKey,
  matchesProject,
  matchesQuery,
} from "../filters";
import { applyLimit, printRows } from "../output";

type TempoWorklog = {
  tempoWorklogId: number;
  issue: { id: number; key?: string; self?: string };
  timeSpentSeconds: number;
  startDate: string;
  startTime: string;
  description?: string;
};

export async function runTempo(args: CliArgs, user: User): Promise<Record<string, unknown>[]> {
  const origin = process.env.NEXTAUTH_URL || "http://localhost:3000";
  const accessToken = await getValidTempoAccessToken(user, origin);
  if (!accessToken) {
    throw new Error(
      "Tempo not connected for this user. Open the app and click Connect Tempo."
    );
  }

  const { fromDate, toDate } = defaultDateRange(args.from, args.to, {
    backDays: 30,
    forwardDays: 0,
  });
  const worklogs = await fetchAllTempoWorklogs(accessToken, fromDate, toDate);
  const keyByIssueId = await resolveIssueKeys(worklogs);

  const enriched: Array<Record<string, unknown>> = [];
  for (const worklog of worklogs) {
    const issueKey =
      worklog.issue.key ||
      keyByIssueId.get(worklog.issue.id) ||
      `ISSUE-${worklog.issue.id}`;

    if (!matchesJiraKey(args.jira, issueKey)) continue;
    if (!matchesProject(args.project, issueKey)) continue;
    if (
      !matchesQuery(
        args.query,
        worklog.description,
        issueKey,
        String(worklog.tempoWorklogId)
      )
    ) {
      continue;
    }

    enriched.push({
      tempoWorklogId: worklog.tempoWorklogId,
      issueKey,
      issueId: worklog.issue.id,
      startDate: worklog.startDate,
      startTime: worklog.startTime,
      timeSpentSeconds: worklog.timeSpentSeconds,
      description: worklog.description || "",
    });
  }

  const rows = applyLimit(enriched, args.limit);
  printRows(
    rows,
    args.format,
    [
      "startDate",
      "startTime",
      "issueKey",
      "timeSpentSeconds",
      "description",
      "tempoWorklogId",
    ],
    args.quiet
  );
  return rows;
}

async function fetchAllTempoWorklogs(
  accessToken: string,
  fromDate: string,
  toDate: string
): Promise<TempoWorklog[]> {
  const allWorklogs: TempoWorklog[] = [];
  let offset = 0;
  const limit = 100;

  while (true) {
    const url = `https://api.tempo.io/4/worklogs?from=${fromDate}&to=${toDate}&offset=${offset}&limit=${limit}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) {
      throw new Error(
        `Tempo API error (${response.status}): ${await response.text()}`
      );
    }
    const data = (await response.json()) as { results?: TempoWorklog[] };
    const results = data.results || [];
    allWorklogs.push(...results);
    if (results.length < limit) break;
    offset += limit;
  }

  return allWorklogs;
}

async function resolveIssueKeys(
  worklogs: TempoWorklog[]
): Promise<Map<number, string | null>> {
  const map = new Map<number, string | null>();
  for (const worklog of worklogs) {
    if (worklog.issue.key) {
      map.set(worklog.issue.id, worklog.issue.key);
    }
  }

  if (!isJiraConfigured()) return map;

  const missingIds = [
    ...new Set(
      worklogs
        .map((w) => w.issue.id)
        .filter((id) => !map.has(id))
    ),
  ];

  const chunkSize = 8;
  for (let i = 0; i < missingIds.length; i += chunkSize) {
    const chunk = missingIds.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (issueId) => {
        map.set(issueId, await fetchIssueKey(issueId));
      })
    );
  }

  return map;
}

async function fetchIssueKey(issueId: number): Promise<string | null> {
  try {
    const base = await getJiraRestBaseUrl();
    const res = await fetch(`${base}/issue/${issueId}?fields=key`, {
      headers: {
        Authorization: getJiraBasicAuthHeader(),
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { key?: string };
    return data.key || null;
  } catch {
    return null;
  }
}
