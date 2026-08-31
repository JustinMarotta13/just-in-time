import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { getJiraBasicAuthHeader, getJiraRestBaseUrl, isJiraConfigured } from "@/lib/jira";

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.email || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const { meetingId, localStartDate, localStartTime } = await req.json();

    if (!meetingId) {
      return NextResponse.json({ error: "Meeting ID is required" }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || !user.tempoAccessToken) {
      return NextResponse.json({ error: "Tempo not connected", requiresTempoReauth: true }, { status: 403 });
    }

    const meeting = await prisma.meeting.findUnique({
      where: { id: meetingId, userId: user.id },
    });

    if (!meeting) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    if (!meeting.jiraIssueId) {
      return NextResponse.json({ error: "Meeting must be linked to a Jira issue" }, { status: 400 });
    }

    if (meeting.tempoWorklogId) {
      return NextResponse.json({ error: "Meeting already logged to Tempo" }, { status: 400 });
    }

    // Check if token needs refresh
    let accessToken = user.tempoAccessToken;
    const reqUrl = new URL(req.url);
    if (user.tempoTokenExpiresAt && new Date() > user.tempoTokenExpiresAt && user.tempoRefreshToken) {
      const clientId = process.env.TEMPO_CLIENT_ID;
      const clientSecret = process.env.TEMPO_CLIENT_SECRET;
      const redirectUri = process.env.TEMPO_REDIRECT_URI || `${reqUrl.origin}/api/tempo/callback`;

      if (!clientId || !clientSecret) {
         return NextResponse.json({ error: "Server missing Tempo configuration" }, { status: 500 });
      }

      const refreshRes = await fetch("https://api.tempo.io/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          refresh_token: user.tempoRefreshToken,
        }),
      });

      if (refreshRes.ok) {
        const refreshData = await refreshRes.json();
        const expiresAt = new Date();
        expiresAt.setSeconds(expiresAt.getSeconds() + refreshData.expires_in);

        await prisma.user.update({
          where: { id: user.id },
          data: {
            tempoAccessToken: refreshData.access_token,
            tempoRefreshToken: refreshData.refresh_token,
            tempoTokenExpiresAt: expiresAt,
          }
        });
        accessToken = refreshData.access_token;
      } else {
        return NextResponse.json({ error: "Tempo session expired. Please reconnect.", requiresTempoReauth: true }, { status: 401 });
      }
    }

    // Fetch the issue details from Jira to get the internal numeric issueId
    if (!isJiraConfigured()) {
      return NextResponse.json({ error: "Jira API credentials not configured" }, { status: 500 });
    }

    const jiraBaseUrl = await getJiraRestBaseUrl();
    const basicAuthHeader = getJiraBasicAuthHeader();

    const myselfRes = await fetch(`${jiraBaseUrl}/myself`, {
      headers: {
        Authorization: `Bearer ${accessToken}`, 
        Accept: "application/json",
      }
    });

    let tokenAccountId = null;
    if (myselfRes.ok) {
      const myselfData = await myselfRes.json();
      tokenAccountId = myselfData.accountId;
      console.log(`OAuth token belongs to Account ID: ${tokenAccountId}`);
    } else {
      console.error("Failed to verify OAuth token identity:", await myselfRes.text());
    }

    const searchEmail = process.env.JIRA_EMAIL;
    const userSearchRes = await fetch(`${jiraBaseUrl}/user/search?query=${encodeURIComponent(searchEmail!)}`, {
      headers: {
        Authorization: basicAuthHeader,
        Accept: "application/json",
      }
    });
    let authorAccountId = null;

    // If the OAuth token belongs to a different Atlassian account than the one searched by email,
    // and the token owner doesn't have "Log Work for Others" permission,
    // Tempo will reject it with a 403 "The user does not have permission to log work on destination project".
    // So we should preferentially use the account ID that the OAuth token belongs to!
    if (tokenAccountId) {
      authorAccountId = tokenAccountId;
    } else if (userSearchRes.ok) {
      const users = await userSearchRes.json();
      if (users && users.length > 0) {
        authorAccountId = users[0].accountId;
        console.log(`Found Atlassian Account ID: ${authorAccountId} for email: ${searchEmail}`);
      }
    }

    if (!authorAccountId) {
      // Fallback: fetch myself using basic auth
      const basicMyselfRes = await fetch(`${jiraBaseUrl}/myself`, {
        headers: {
          Authorization: basicAuthHeader,
          Accept: "application/json",
        }
      });
      if (basicMyselfRes.ok) {
        const myselfData = await basicMyselfRes.json();
        authorAccountId = myselfData.accountId;
      }
    }

    if (!authorAccountId) {
      return NextResponse.json({ error: "Could not determine Jira Account ID for the current user. Tempo requires this." }, { status: 400 });
    }

    const issueRes = await fetch(`${jiraBaseUrl}/issue/${meeting.jiraIssueId}?fields=id`, {
      headers: {
        Authorization: `Bearer ${accessToken}`, // Use the OAuth token for Jira API so it acts as the user
        Accept: "application/json",
      }
    });

    if (!issueRes.ok) {
      // Fallback to basic auth if OAuth doesn't have Jira scopes
      console.warn("OAuth Jira Issue fetch failed, falling back to basic auth");
      const fallbackIssueRes = await fetch(`${jiraBaseUrl}/issue/${meeting.jiraIssueId}?fields=id`, {
        headers: {
          Authorization: basicAuthHeader,
          Accept: "application/json",
        }
      });
      
      if (!fallbackIssueRes.ok) {
        return NextResponse.json({ error: "Failed to fetch Jira issue details" }, { status: 500 });
      }
      
      const issueData = await fallbackIssueRes.json();
      var issueId = parseInt(issueData.id, 10);
    } else {
      const issueData = await issueRes.json();
      var issueId = parseInt(issueData.id, 10);
    }

    // Create the worklog in Tempo
    const startDateObj = new Date(meeting.startTime);
    
    // Use the client-provided local time if available, otherwise fallback to UTC
    let dateStr = localStartDate;
    let timeStr = localStartTime;

    if (!dateStr || !timeStr) {
      dateStr = startDateObj.toISOString().split('T')[0];
      timeStr = startDateObj.toISOString().split('T')[1].substring(0, 8);
    }
    
    // Ensure duration is at least 60 seconds (Tempo minimum)
    const durationSeconds = Math.max(meeting.duration || 60, 60);

    const description = meeting.title ? `Meeting: ${meeting.title}` : 'Meeting';

    const worklogData = {
      issueId: issueId,
      timeSpentSeconds: durationSeconds,
      startDate: dateStr,
      startTime: timeStr,
      description: description,
      authorAccountId: authorAccountId
    };

    // Fix issueId formatting based on Jira API specs
    // Tempo usually expects issue ID as a number, but some configurations
    // or Jira Cloud updates now require it to be passed as a string or correctly parsed.
    // However, if the user doesn't have permission to log work for *this specific project*,
    // it could be that the token is fine, but Jira doesn't let the user log work.
    
    // We are passing authorAccountId from the Jira Email lookup
    // If the token was generated by a different user, it might not have permission to log work
    // for this authorAccountId. Let's make sure we log exactly what we send to Tempo.
    console.log("Tempo Worklog Payload:", JSON.stringify(worklogData, null, 2));

    const tempoRes = await fetch("https://api.tempo.io/4/worklogs", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(worklogData)
    });

    if (!tempoRes.ok) {
      const errorText = await tempoRes.text();
      console.error(`Tempo API error (${tempoRes.status}):`, errorText);
      
      if (tempoRes.status === 401) {
        return NextResponse.json({ 
          error: "Tempo session expired. Please reconnect Tempo.", 
          requiresTempoReauth: true 
        }, { status: 401 });
      }

      // Add detailed diagnostic info to the error for debugging
      const diagnosticInfo = `
[Diagnostics]
Token Account ID: ${tokenAccountId}
Resolved Author ID: ${authorAccountId}
Issue ID Sent: ${issueId}
Duration Sent: ${durationSeconds}
Payload: ${JSON.stringify(worklogData)}
`;

      return NextResponse.json({ error: `Tempo error: ${errorText}\n\n${diagnosticInfo}` }, { status: tempoRes.status });
    }

    const tempoResult = await tempoRes.json();

    // Update the meeting with the new worklog ID
    const updatedMeeting = await prisma.meeting.update({
      where: { id: meetingId },
      data: { tempoWorklogId: String(tempoResult.tempoWorklogId) }
    });

    return NextResponse.json({ success: true, meeting: updatedMeeting });
  } catch (error) {
    console.error("Error creating Tempo worklog:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.email || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const meetingId = searchParams.get('meetingId');

    if (!meetingId) {
      return NextResponse.json({ error: "Meeting ID is required" }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
    });

    if (!user || !user.tempoAccessToken) {
      return NextResponse.json({ error: "Tempo not connected", requiresTempoReauth: true }, { status: 403 });
    }

    const meeting = await prisma.meeting.findUnique({
      where: { id: meetingId, userId: user.id },
    });

    if (!meeting) {
      return NextResponse.json({ error: "Meeting not found" }, { status: 404 });
    }

    if (!meeting.tempoWorklogId) {
      return NextResponse.json({ error: "Meeting has no Tempo worklog" }, { status: 400 });
    }

    // Check if token needs refresh
    let accessToken = user.tempoAccessToken;
    const deleteReqUrl = new URL(req.url);
    if (user.tempoTokenExpiresAt && new Date() > user.tempoTokenExpiresAt && user.tempoRefreshToken) {
      const clientId = process.env.TEMPO_CLIENT_ID;
      const clientSecret = process.env.TEMPO_CLIENT_SECRET;
      const redirectUri = process.env.TEMPO_REDIRECT_URI || `${deleteReqUrl.origin}/api/tempo/callback`;

      if (!clientId || !clientSecret) {
         return NextResponse.json({ error: "Server missing Tempo configuration" }, { status: 500 });
      }

      const refreshRes = await fetch("https://api.tempo.io/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          refresh_token: user.tempoRefreshToken,
        }),
      });

      if (refreshRes.ok) {
        const refreshData = await refreshRes.json();
        const expiresAt = new Date();
        expiresAt.setSeconds(expiresAt.getSeconds() + refreshData.expires_in);

        await prisma.user.update({
          where: { id: user.id },
          data: {
            tempoAccessToken: refreshData.access_token,
            tempoRefreshToken: refreshData.refresh_token,
            tempoTokenExpiresAt: expiresAt,
          }
        });
        accessToken = refreshData.access_token;
      }
    }

    // Delete the worklog in Tempo
    const tempoRes = await fetch(`https://api.tempo.io/4/worklogs/${meeting.tempoWorklogId}`, {
      method: "DELETE",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
      }
    });

    // We allow 404 (already deleted) or 204 (successful deletion)
    if (!tempoRes.ok && tempoRes.status !== 404) {
      const errorText = await tempoRes.text();
      console.error(`Tempo API delete error (${tempoRes.status}):`, errorText);
      
      if (tempoRes.status === 401) {
        return NextResponse.json({ 
          error: "Tempo session expired. Please reconnect Tempo.", 
          requiresTempoReauth: true 
        }, { status: 401 });
      }
    }

    // Remove the worklog ID from the meeting in our database
    const updatedMeeting = await prisma.meeting.update({
      where: { id: meetingId },
      data: { tempoWorklogId: null }
    });

    return NextResponse.json({ success: true, meeting: updatedMeeting });
  } catch (error) {
    console.error("Error deleting Tempo worklog:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
