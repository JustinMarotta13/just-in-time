import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import ICAL from "ical.js";

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  
  if (!session || !session.user || !session.user.id || session.user.id === "undefined") {
    return NextResponse.json({ error: "Session expired or corrupted. Please sign out and sign back in." }, { status: 401 });
  }

  const icalUrl = process.env.GOOGLE_ICAL_URL;

  if (!icalUrl || !icalUrl.startsWith('http')) {
    return NextResponse.json({ error: "iCal URL not configured properly" }, { status: 400 });
  }

  try {
    const response = await fetch(icalUrl);
    const icalData = await response.text();
    const jcalData = ICAL.parse(icalData);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents('vevent');

    // Get events from a wide range so the UI can navigate weeks without refetching
    const url = new URL(req.url);
    const startParam = url.searchParams.get('start');
    const endParam = url.searchParams.get('end');

    const timeMin = startParam ? new Date(startParam) : new Date();
    if (!startParam) {
      timeMin.setDate(timeMin.getDate() - 90); // 90 days back
      timeMin.setHours(0, 0, 0, 0);
    }
    
    const timeMax = endParam ? new Date(endParam) : new Date();
    if (!endParam) {
      timeMax.setDate(timeMax.getDate() + 90); // 90 days forward
      timeMax.setHours(23, 59, 59, 999);
    }

    const meetEvents: any[] = [];
    const icalTimeMin = ICAL.Time.fromJSDate(timeMin, true);
    const icalTimeMax = ICAL.Time.fromJSDate(timeMax, true);

    for (const vevent of vevents) {
      try {
        const event = new ICAL.Event(vevent);
        
        if (event.isRecurring()) {
          const iter = event.iterator();
          let next;
          
          while ((next = iter.next()) && next.compare(icalTimeMax) <= 0) {
            if (next.compare(icalTimeMin) >= 0) {
              const start = next.toJSDate();
              
              // Clone the end time to match the duration
              const duration = event.duration ? event.duration.toSeconds() : (
                event.endDate && event.startDate ? 
                event.endDate.toUnixTime() - event.startDate.toUnixTime() : 0
              );
              
              const end = new Date(start.getTime() + (duration * 1000));
              
              const description = event.description || '';
              const location = event.location || '';
              
              let meetId = null;
              const meetMatch = (location || '').match(/meet\.google\.com\/([a-z0-9\-]+)/) || (description || '').match(/meet\.google\.com\/([a-z0-9\-]+)/);
              if (meetMatch && meetMatch[1]) {
                meetId = meetMatch[1];
              }

              // Extract Jira issue ID from summary (e.g., "RAS Issue Status Review" might have ERAUOM-75, or "ERAUOM-75: Title")
              let jiraIssueId = null;
              const jiraMatch = (event.summary || '').match(/\b([A-Z]+-\d+)\b/);
              if (jiraMatch) {
                jiraIssueId = jiraMatch[1];
              }

              meetEvents.push({
                id: event.uid,
                summary: event.summary,
                start: { dateTime: start.toISOString() },
                end: { dateTime: end.toISOString() },
                meetId: meetId,
                jiraIssueId: jiraIssueId
              });
            }
          }
        } else {
          const start = event.startDate ? event.startDate.toJSDate() : null;
          if (!start || start < timeMin || start > timeMax) continue;

          const end = event.endDate ? event.endDate.toJSDate() : start;
          const description = event.description || '';
          const location = event.location || '';
          
          let meetId = null;
          const meetMatch = (location || '').match(/meet\.google\.com\/([a-z0-9\-]+)/) || (description || '').match(/meet\.google\.com\/([a-z0-9\-]+)/);
          if (meetMatch && meetMatch[1]) {
            meetId = meetMatch[1];
          }

          // Extract Jira issue ID from summary (e.g., "RAS Issue Status Review" might have ERAUOM-75, or "ERAUOM-75: Title")
          let jiraIssueId = null;
          const jiraMatch = (event.summary || '').match(/\b([A-Z]+-\d+)\b/);
          if (jiraMatch) {
            jiraIssueId = jiraMatch[1];
          }

          meetEvents.push({
            id: event.uid,
            summary: event.summary,
            start: { dateTime: start.toISOString() },
            end: { dateTime: end.toISOString() },
            meetId: meetId,
            jiraIssueId: jiraIssueId
          });
        }
      } catch (e) {
        console.error("Error processing event", e);
      }
    }

    // Sort by start time ascending
    meetEvents.sort((a, b) => new Date(a.start.dateTime).getTime() - new Date(b.start.dateTime).getTime());

    return NextResponse.json({ events: meetEvents });
  } catch (error) {
    console.error("Error fetching or parsing iCal feed:", error);
    return NextResponse.json({ error: "Failed to fetch calendar events" }, { status: 500 });
  }
}
