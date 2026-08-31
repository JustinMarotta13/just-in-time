#!/usr/bin/env npx tsx

import { parseArgs, printHelp } from "./args";
import { prisma, resolveUser } from "./env";
import { runAll } from "./commands/all";
import { runCalendar } from "./commands/calendar";
import { runCheckIn } from "./commands/checkin";
import { runJira } from "./commands/jira";
import { runMeetings } from "./commands/meetings";
import { runTempo } from "./commands/tempo";
import { runTodos } from "./commands/todos";

async function main(): Promise<void> {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}\n`);
    printHelp();
    process.exit(1);
  }

  if (args.help || args.command === "help") {
    printHelp();
    return;
  }

  const needsUser =
    args.command === "meetings" ||
    args.command === "todos" ||
    args.command === "tempo" ||
    args.command === "check-in" ||
    args.command === "checkin" ||
    args.command === "all";

  const user = needsUser ? await resolveUser(args.userEmail) : null;

  switch (args.command) {
    case "meetings":
      await runMeetings(args, user!);
      break;
    case "calendar":
      await runCalendar(args);
      break;
    case "jira":
      await runJira(args);
      break;
    case "todos":
      await runTodos(args, user!);
      break;
    case "tempo":
      await runTempo(args, user!);
      break;
    case "check-in":
    case "checkin":
      await runCheckIn(args, user!);
      break;
    case "all":
      await runAll(args, user!);
      break;
    default:
      console.error(`Unknown command: ${args.command}\n`);
      printHelp();
      process.exit(1);
  }
}

main()
  .catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error: ${message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
