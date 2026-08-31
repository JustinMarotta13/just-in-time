import type { User } from "@prisma/client";
import type { CliArgs } from "../args";
import { printSection } from "../output";
import { runCalendar } from "./calendar";
import { runCheckIn } from "./checkin";
import { runJira } from "./jira";
import { runMeetings } from "./meetings";
import { runTempo } from "./tempo";
import { runTodos } from "./todos";

type SectionResult = {
  name: string;
  rows: Record<string, unknown>[];
  error?: string;
};

export async function runAll(args: CliArgs, user: User): Promise<void> {
  const quietArgs: CliArgs = { ...args, quiet: true };
  const sections: SectionResult[] = [];

  sections.push(await safe("meetings", () => runMeetings(quietArgs, user)));
  sections.push(await safe("calendar", () => runCalendar(quietArgs)));
  sections.push(await safe("jira", () => runJira(quietArgs)));
  sections.push(await safe("todos", () => runTodos(quietArgs, user)));
  sections.push(await safe("tempo", () => runTempo(quietArgs, user)));
  sections.push(await safe("check-in", () => runCheckIn(quietArgs, user)));

  if (args.format === "json") {
    const payload: Record<string, unknown> = {};
    for (const section of sections) {
      if (section.error) {
        payload[section.name] = { error: section.error };
      } else {
        payload[section.name] = section.rows;
      }
    }
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  for (const section of sections) {
    if (section.error) {
      console.log(`\n=== ${section.name} ===`);
      console.log(`Error: ${section.error}`);
      continue;
    }
    printSection(section.name, section.rows, "table");
  }
}

async function safe(
  name: string,
  fn: () => Promise<Record<string, unknown>[]>
): Promise<SectionResult> {
  try {
    const rows = await fn();
    return { name, rows };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { name, rows: [], error: message };
  }
}
