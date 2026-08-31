import { PrismaClient } from '@prisma/client';
import ICAL from 'ical.js';

const prisma = new PrismaClient();

async function syncCalendarDurations() {
  try {
    const icalUrl = process.env.GOOGLE_ICAL_URL;

    if (!icalUrl || !icalUrl.startsWith('http')) {
      throw new Error("GOOGLE_ICAL_URL not configured");
    }

    console.log('Fetching Google Calendar data...');
    const response = await fetch(icalUrl);
    const icalData = await response.text();
    const jcalData = ICAL.parse(icalData);
    const comp = new ICAL.Component(jcalData);
    const vevents = comp.getAllSubcomponents('vevent');

    // Get events from the past 30 days to the next 30 days
    const timeMin = new Date();
    timeMin.setDate(timeMin.getDate() - 30);
    timeMin.setHours(0, 0, 0, 0);
    
    const timeMax = new Date();
    timeMax.setDate(timeMax.getDate() + 30);
    timeMax.setHours(23, 59, 59, 999);

    const calendarEvents = new Map<string, { start: Date, end: Date, title: string }>();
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
              
              const duration = event.duration ? event.duration.toSeconds() : (
                event.endDate && event.startDate ? 
                event.endDate.toUnixTime() - event.startDate.toUnixTime() : 0
              );
              
              const end = new Date(start.getTime() + (duration * 1000));
              
              calendarEvents.set(event.uid, {
                start,
                end,
                title: event.summary
              });
            }
          }
        } else {
          const start = event.startDate ? event.startDate.toJSDate() : null;
          if (!start || start < timeMin || start > timeMax) continue;

          const end = event.endDate ? event.endDate.toJSDate() : start;
          
          calendarEvents.set(event.uid, {
            start,
            end,
            title: event.summary
          });
        }
      } catch (e) {
        console.error("Error processing event", e);
      }
    }

    console.log(`Found ${calendarEvents.size} calendar events`);
    console.log('\nFetching all meetings from database...');
    
    const meetings = await prisma.meeting.findMany({
      where: {
        source: 'calendar' // Only update calendar-sourced meetings
      },
      select: {
        id: true,
        meetingId: true,
        title: true,
        startTime: true,
        endTime: true,
        duration: true,
      }
    });

    console.log(`Found ${meetings.length} calendar meetings in database\n`);

    let updatedCount = 0;
    let skippedCount = 0;
    let notFoundCount = 0;

    for (const meeting of meetings) {
      const calendarEvent = calendarEvents.get(meeting.meetingId);
      
      if (!calendarEvent) {
        console.log(`⚠️  Meeting "${meeting.title}" (${meeting.meetingId}) not found in calendar`);
        notFoundCount++;
        continue;
      }

      // Calculate duration from calendar event
      const calendarDurationMs = calendarEvent.end.getTime() - calendarEvent.start.getTime();
      const calendarDuration = Math.max(Math.floor(calendarDurationMs / 1000), 60);

      if (meeting.duration !== calendarDuration) {
        console.log(`Updating "${meeting.title}": ${meeting.duration}s -> ${calendarDuration}s (${Math.floor(calendarDuration / 60)}m)`);
        
        await prisma.meeting.update({
          where: { id: meeting.id },
          data: { 
            duration: calendarDuration,
            startTime: calendarEvent.start,
            endTime: calendarEvent.end
          }
        });
        
        updatedCount++;
      } else {
        skippedCount++;
      }
    }

    console.log('\n✅ Sync complete!');
    console.log(`Updated: ${updatedCount} meetings`);
    console.log(`Skipped: ${skippedCount} meetings (already correct)`);
    console.log(`Not found in calendar: ${notFoundCount} meetings`);
    
  } catch (error) {
    console.error('Error syncing calendar durations:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

syncCalendarDurations();
