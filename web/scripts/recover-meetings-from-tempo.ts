#!/usr/bin/env ts-node

import { PrismaClient } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';
import { getJiraBasicAuthHeader, getJiraRestBaseUrl, isJiraConfigured } from '../src/lib/jira';

const prisma = new PrismaClient();

interface TempoWorklog {
  tempoWorklogId: number;
  issue: {
    self: string;
    id: number;
    key?: string;
  };
  timeSpentSeconds: number;
  startDate: string;
  startTime: string;
  description: string;
}

interface ParsedMeeting {
  meetingId: string;
  title: string;
  startTime: Date;
  endTime: Date;
  duration: number;
  jiraIssueId: string;
  tempoWorklogId: string;
  userId: string;
  source: string;
  attendees: string[];
}

interface RecoveryStats {
  totalWorklogs: number;
  meetingRelated: number;
  withRealMeetId: number;
  withGeneratedId: number;
  duplicates: number;
  recovered: number;
  updated: number;
  failed: number;
  samples: ParsedMeeting[];
}

async function refreshTempoToken(
  user: any,
  clientId: string,
  clientSecret: string,
  redirectUri: string
): Promise<string> {
  const refreshRes = await fetch('https://api.tempo.io/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      refresh_token: user.tempoRefreshToken,
    }),
  });

  if (!refreshRes.ok) {
    throw new Error(`Failed to refresh Tempo token: ${refreshRes.status}`);
  }

  const refreshData = await refreshRes.json();
  const expiresAt = new Date();
  expiresAt.setSeconds(expiresAt.getSeconds() + refreshData.expires_in);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      tempoAccessToken: refreshData.access_token,
      tempoRefreshToken: refreshData.refresh_token,
      tempoTokenExpiresAt: expiresAt,
    },
  });

  return refreshData.access_token;
}

async function fetchIssueDetails(issueId: number): Promise<{ key: string; summary: string } | null> {
  try {
    if (!isJiraConfigured()) {
      console.warn('JIRA credentials not set, cannot fetch issue details');
      return null;
    }

    const jiraBaseUrl = await getJiraRestBaseUrl();

    const response = await fetch(
      `${jiraBaseUrl}/issue/${issueId}?fields=key,summary`,
      { 
        headers: { 
          Authorization: getJiraBasicAuthHeader(),
          Accept: 'application/json'
        } 
      }
    );
    
    if (!response.ok) {
      return null;
    }
    
    const data = await response.json();
    return {
      key: data.key || null,
      summary: data.fields?.summary || null
    };
  } catch {
    return null;
  }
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
    console.log(`Fetching worklogs: offset=${offset}, limit=${limit}...`);

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!response.ok) {
      throw new Error(
        `Tempo API error (${response.status}): ${await response.text()}`
      );
    }

    const data = await response.json();
    const results = data.results || [];
    allWorklogs.push(...results);

    console.log(`  Fetched ${results.length} worklogs (total: ${allWorklogs.length})`);

    if (results.length < limit) {
      break;
    }

    offset += limit;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return allWorklogs;
}

async function parseMeetingWorklog(
  worklog: TempoWorklog,
  userId: string,
  accessToken: string
): Promise<ParsedMeeting | null> {
  const desc = worklog.description || '';

  if (!desc.includes('Meeting') && !desc.includes('Meet:') && !desc.includes('Meet ')) {
    return null;
  }

  const meetIdMatch = desc.match(/Meet:\s*([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
  
  let meetId: string;
  if (meetIdMatch) {
    meetId = meetIdMatch[1];
  } else {
    meetId = `recovery-${worklog.tempoWorklogId}`;
    console.log(
      `  No Meet ID in worklog ${worklog.tempoWorklogId}, using generated ID: ${meetId}`
    );
  }

  // Try to fetch the real Jira issue details from Jira API
  const issueDetails = await fetchIssueDetails(worklog.issue.id);
  let issueKey = issueDetails?.key || null;
  let issueTitle = issueDetails?.summary || null;
  
  // Fallback: try to parse key from self URL (though this usually only has the numeric ID)
  if (!issueKey && worklog.issue.key) {
    issueKey = worklog.issue.key;
  }
  if (!issueKey && worklog.issue.self) {
    const selfMatch = worklog.issue.self.match(/\/issue\/([A-Z]+-\d+)$/);
    if (selfMatch) {
      issueKey = selfMatch[1];
    } else {
      const keyMatch = worklog.issue.self.match(/([A-Z]+-\d+)/);
      if (keyMatch) issueKey = keyMatch[1];
    }
  }
  
  // Last resort fallback
  if (!issueKey) {
    issueKey = `ISSUE-${worklog.issue.id}`;
  }

  // Use issue summary as title, fallback to issue key
  const title = issueTitle || issueKey;

  // Parse time in user's timezone (Tempo returns local time, not UTC)
  const userTimezone = process.env.USER_TIMEZONE || 'America/New_York';
  const localTimeString = `${worklog.startDate} ${worklog.startTime}`;
  const startTime = fromZonedTime(localTimeString, userTimezone);
  const endTime = new Date(startTime.getTime() + worklog.timeSpentSeconds * 1000);

  return {
    meetingId: meetId,
    title: title,
    startTime,
    endTime,
    duration: worklog.timeSpentSeconds,
    jiraIssueId: issueKey,
    tempoWorklogId: String(worklog.tempoWorklogId),
    userId,
    source: 'tempo-recovery',
    attendees: [],
  };
}

async function checkDuplicate(parsed: ParsedMeeting): Promise<boolean> {
  const existing = await prisma.meeting.findFirst({
    where: {
      OR: [
        { tempoWorklogId: parsed.tempoWorklogId },
        {
          meetingId: parsed.meetingId,
          startTime: parsed.startTime,
        },
      ],
    },
  });

  return !!existing;
}

async function findExistingMeeting(
  parsed: ParsedMeeting
): Promise<string | null> {
  // Look for existing meeting with:
  // 1. Same Jira issue ID
  // 2. Start time within ±2 hours (to catch timezone issues or slight variations)
  // 3. Same user
  const twoHours = 2 * 60 * 60 * 1000;
  
  const existing = await prisma.meeting.findFirst({
    where: {
      userId: parsed.userId,
      jiraIssueId: parsed.jiraIssueId,
      startTime: {
        gte: new Date(parsed.startTime.getTime() - twoHours),
        lte: new Date(parsed.startTime.getTime() + twoHours),
      },
    },
  });
  
  return existing?.id || null;
}

async function upsertMeeting(parsed: ParsedMeeting): Promise<{ created: boolean; id: string }> {
  const existingId = await findExistingMeeting(parsed);
  
  if (existingId) {
    // Update existing meeting with Tempo data
    await prisma.meeting.update({
      where: { id: existingId },
      data: {
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        duration: parsed.duration,
        tempoWorklogId: parsed.tempoWorklogId,
        jiraIssueId: parsed.jiraIssueId,
        title: parsed.title,
        source: 'tempo-recovery',
      },
    });
    return { created: false, id: existingId };
  } else {
    // Create new meeting
    const newMeeting = await prisma.meeting.create({
      data: {
        meetingId: parsed.meetingId,
        title: parsed.title,
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        duration: parsed.duration,
        jiraIssueId: parsed.jiraIssueId,
        tempoWorklogId: parsed.tempoWorklogId,
        userId: parsed.userId,
        source: parsed.source,
        attendees: parsed.attendees,
      },
    });
    return { created: true, id: newMeeting.id };
  }
}

function printSummary(stats: RecoveryStats, fromDate: string, toDate: string) {
  console.log('\n' + '='.repeat(60));
  console.log('=== Tempo Meeting Recovery Summary ===');
  console.log('='.repeat(60));
  console.log(`Date range: ${fromDate} to ${toDate}`);
  console.log(`Total worklogs fetched: ${stats.totalWorklogs.toLocaleString()}`);
  console.log(`Meeting-related worklogs: ${stats.meetingRelated}`);
  console.log(`  - With real Google Meet ID: ${stats.withRealMeetId}`);
  console.log(`  - With generated ID: ${stats.withGeneratedId}`);
  console.log(`Skipped (duplicate): ${stats.duplicates}`);
  console.log(`Updated existing meetings: ${stats.updated}`);
  console.log(`Created new meetings: ${stats.recovered}`);
  console.log(`Failed: ${stats.failed}`);
  console.log(`\n✓ Total processed: ${stats.recovered + stats.updated} meetings\n`);

  if (stats.samples.length > 0) {
    console.log('Sample recovered meetings:');
    stats.samples.slice(0, 5).forEach((m) => {
      const date = m.startTime.toISOString().split('T')[0];
      const time = m.startTime.toISOString().split('T')[1].substring(0, 5);
      const durationMin = Math.round(m.duration / 60);
      console.log(
        `  - ${m.jiraIssueId}: ${m.meetingId} (${date} ${time}, ${durationMin} min)`
      );
    });
  }
  console.log('='.repeat(60) + '\n');
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const clean = args.includes('--clean');
  const fromArg = args.find((a) => a.startsWith('--from='));
  const toArg = args.find((a) => a.startsWith('--to='));
  const userEmailArg = args.find((a) => a.startsWith('--user-email='));

  const fromDate = fromArg ? fromArg.split('=')[1] : '2026-02-01';
  const toDate = toArg
    ? toArg.split('=')[1]
    : new Date().toISOString().split('T')[0];
  const userEmail = userEmailArg ? userEmailArg.split('=')[1] : null;

  console.log('Tempo Meeting Recovery Script');
  console.log(`Mode: ${dryRun ? 'DRY RUN (no changes)' : 'LIVE'}`);
  console.log(`Date range: ${fromDate} to ${toDate}`);
  console.log(`Clean mode: ${clean ? 'YES (will delete existing recovered meetings)' : 'NO'}\n`);

  const userQuery: any = userEmail
    ? { email: userEmail, tempoAccessToken: { not: null } }
    : { tempoAccessToken: { not: null } };

  const user = await prisma.user.findFirst({
    where: userQuery,
  });

  if (!user) {
    console.error('❌ Error: No user found with Tempo token');
    if (userEmail) {
      console.error(`   Specified email: ${userEmail}`);
    }
    console.error(
      '\n   Please connect Tempo in the app first (click "Connect Tempo" button)'
    );
    process.exit(1);
  }

  console.log(`Using user: ${user.email || user.id}\n`);

  // Clean up existing recovered meetings if requested
  if (clean && !dryRun) {
    console.log('Cleaning up existing recovered meetings...');
    const deleted = await prisma.meeting.deleteMany({
      where: { source: 'tempo-recovery' },
    });
    console.log(`✓ Deleted ${deleted.count} recovered meetings\n`);
  } else if (clean && dryRun) {
    const count = await prisma.meeting.count({
      where: { source: 'tempo-recovery' },
    });
    console.log(`[DRY RUN] Would delete ${count} recovered meetings\n`);
  }

  let accessToken = user.tempoAccessToken!;

  if (
    user.tempoTokenExpiresAt &&
    new Date() > user.tempoTokenExpiresAt &&
    user.tempoRefreshToken
  ) {
    console.log('Tempo token expired, refreshing...');
    const clientId = process.env.TEMPO_CLIENT_ID;
    const clientSecret = process.env.TEMPO_CLIENT_SECRET;
    const redirectUri =
      process.env.TEMPO_REDIRECT_URI || 'http://localhost:3000/api/tempo/callback';

    if (!clientId || !clientSecret) {
      console.error('❌ Error: TEMPO_CLIENT_ID or TEMPO_CLIENT_SECRET not set');
      process.exit(1);
    }

    try {
      accessToken = await refreshTempoToken(
        user,
        clientId,
        clientSecret,
        redirectUri
      );
      console.log('✓ Token refreshed\n');
    } catch (error: any) {
      console.error('❌ Error refreshing token:', error.message);
      console.error(
        '\n   Please reconnect Tempo in the app (click "Connect Tempo" button)'
      );
      process.exit(1);
    }
  }

  console.log('Fetching worklogs from Tempo API...\n');
  const allWorklogs = await fetchAllTempoWorklogs(accessToken, fromDate, toDate);

  console.log(`\nProcessing ${allWorklogs.length} worklogs...\n`);

  const stats: RecoveryStats = {
    totalWorklogs: allWorklogs.length,
    meetingRelated: 0,
    withRealMeetId: 0,
    withGeneratedId: 0,
    duplicates: 0,
    recovered: 0,
    updated: 0,
    failed: 0,
    samples: [],
  };

  for (const worklog of allWorklogs) {
    const parsed = await parseMeetingWorklog(worklog, user.id, accessToken);

    if (!parsed) {
      continue;
    }

    stats.meetingRelated++;
    
    if (parsed.meetingId.startsWith('recovery-')) {
      stats.withGeneratedId++;
    } else {
      stats.withRealMeetId++;
    }

    const isDuplicate = await checkDuplicate(parsed);
    if (isDuplicate) {
      console.log(`  Skipping duplicate: ${parsed.meetingId}`);
      stats.duplicates++;
      continue;
    }

    if (dryRun) {
      const existingId = await findExistingMeeting(parsed);
      if (existingId) {
        console.log(
          `  [DRY RUN] Would update existing: ${parsed.jiraIssueId} - ${existingId}`
        );
        stats.updated++;
      } else {
        console.log(
          `  [DRY RUN] Would create new: ${parsed.jiraIssueId} - ${parsed.meetingId}`
        );
        stats.recovered++;
      }
      if (stats.samples.length < 10) {
        stats.samples.push(parsed);
      }
    } else {
      try {
        const result = await upsertMeeting(parsed);
        if (result.created) {
          console.log(`  ✓ Created: ${parsed.jiraIssueId} - ${result.id}`);
          stats.recovered++;
        } else {
          console.log(`  ✓ Updated: ${parsed.jiraIssueId} - ${result.id}`);
          stats.updated++;
        }
        if (stats.samples.length < 10) {
          stats.samples.push(parsed);
        }
      } catch (error: any) {
        console.error(
          `  ❌ Failed to upsert ${parsed.meetingId}: ${error.message}`
        );
        stats.failed++;
      }
    }
  }

  printSummary(stats, fromDate, toDate);

  if (dryRun) {
    console.log('This was a DRY RUN. No changes were made to the database.');
    console.log('Run without --dry-run to actually recover the meetings.\n');
  }

  await prisma.$disconnect();
}

main().catch((error) => {
  console.error('\n❌ Fatal error:', error);
  prisma.$disconnect();
  process.exit(1);
});
