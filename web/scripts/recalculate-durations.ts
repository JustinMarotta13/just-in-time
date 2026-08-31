import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function recalculateDurations() {
  try {
    console.log('Fetching all meetings...');
    
    const meetings = await prisma.meeting.findMany({
      select: {
        id: true,
        title: true,
        startTime: true,
        endTime: true,
        duration: true,
      }
    });

    console.log(`Found ${meetings.length} meetings`);

    let updatedCount = 0;
    let skippedCount = 0;

    for (const meeting of meetings) {
      const durationMs = meeting.endTime.getTime() - meeting.startTime.getTime();
      const calculatedDuration = Math.max(Math.floor(durationMs / 1000), 60); // seconds, minimum 60

      if (meeting.duration !== calculatedDuration) {
        console.log(`Updating meeting "${meeting.title}": ${meeting.duration}s -> ${calculatedDuration}s (${Math.floor(calculatedDuration / 60)}m)`);
        
        await prisma.meeting.update({
          where: { id: meeting.id },
          data: { duration: calculatedDuration }
        });
        
        updatedCount++;
      } else {
        skippedCount++;
      }
    }

    console.log('\n✅ Done!');
    console.log(`Updated: ${updatedCount} meetings`);
    console.log(`Skipped: ${skippedCount} meetings (already correct)`);
    
  } catch (error) {
    console.error('Error recalculating durations:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

recalculateDurations();
