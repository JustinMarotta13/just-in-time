export type OutputFormat = "json" | "table";

export type CliArgs = {
  command: string;
  from?: string;
  to?: string;
  jira?: string;
  project?: string[];
  status?: string;
  source?: string[];
  query?: string;
  userEmail?: string;
  format: OutputFormat;
  limit?: number;
  loggedOnly: boolean;
  quiet: boolean;
  help: boolean;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function takeValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith("-")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return value;
}

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function parseOptionalInt(value: string, flag: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n < 1) {
    throw new Error(`${flag} must be a positive integer`);
  }
  return n;
}

export function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    command: "help",
    format: "table",
    loggedOnly: false,
    quiet: false,
    help: false,
  };

  if (argv.length === 0) {
    args.help = true;
    return args;
  }

  let i = 0;
  if (!argv[0].startsWith("-")) {
    args.command = argv[0];
    i = 1;
  }

  while (i < argv.length) {
    const flag = argv[i];

    if (flag === "-h" || flag === "--help") {
      args.help = true;
      i += 1;
      continue;
    }
    if (flag === "--from") {
      args.from = takeValue(argv, i, flag);
      i += 2;
      continue;
    }
    if (flag === "--to") {
      args.to = takeValue(argv, i, flag);
      i += 2;
      continue;
    }
    if (flag === "--jira" || flag === "--issue") {
      args.jira = takeValue(argv, i, flag).toUpperCase();
      i += 2;
      continue;
    }
    if (flag === "--project") {
      args.project = parseList(takeValue(argv, i, flag)).map((p) =>
        p.toUpperCase()
      );
      i += 2;
      continue;
    }
    if (flag === "--status") {
      args.status = takeValue(argv, i, flag);
      i += 2;
      continue;
    }
    if (flag === "--source") {
      args.source = parseList(takeValue(argv, i, flag));
      i += 2;
      continue;
    }
    if (flag === "--query" || flag === "-q") {
      args.query = takeValue(argv, i, flag);
      i += 2;
      continue;
    }
    if (flag === "--user-email") {
      args.userEmail = takeValue(argv, i, flag);
      i += 2;
      continue;
    }
    if (flag === "--format" || flag === "-f") {
      const format = takeValue(argv, i, flag);
      if (format !== "json" && format !== "table") {
        throw new Error(`--format must be json or table (got ${format})`);
      }
      args.format = format;
      i += 2;
      continue;
    }
    if (flag === "--limit") {
      args.limit = parseOptionalInt(takeValue(argv, i, flag), flag);
      i += 2;
      continue;
    }
    if (flag === "--logged-only") {
      args.loggedOnly = true;
      i += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${flag}`);
  }

  if (args.from && !DATE_RE.test(args.from)) {
    throw new Error("--from must be YYYY-MM-DD");
  }
  if (args.to && !DATE_RE.test(args.to)) {
    throw new Error("--to must be YYYY-MM-DD");
  }

  return args;
}

export function printHelp(): void {
  const lines = [
    "justin-time CLI — pull calendar, Jira, todos, Tempo, and logged meetings",
    "",
    "Usage:",
    "  npm run cli -- <command> [options]",
    "",
    "Commands:",
    "  meetings     Logged meetings from the database (excludes live stubs)",
    "  calendar     Google Calendar events from the iCal feed",
    "  jira         Assigned Jira issues",
    "  todos        Personal todos",
    "  tempo        Tempo worklogs for the signed-in Tempo user",
    "                             (defaults to last 30 days; pass --from/--to to widen)",
    "  check-in     Active menu-bar check-in and live extension meetings",
    "  all          Run meetings + calendar + jira + todos + tempo + check-in",
    "  help         Show this help",
    "",
    "Filters (supported where relevant):",
    "  --from YYYY-MM-DD          Start of date range (inclusive)",
    "  --to YYYY-MM-DD            End of date range (inclusive)",
    "  --jira / --issue KEY       Filter by Jira issue key (e.g. ERAUOM-75)",
    "  --project KEY[,KEY...]     Filter by project prefix (e.g. ERAUOM,IM)",
    "  --status VALUE             Todo: TODO|IN_PROGRESS|DONE",
    "                             Jira: inProgress|backlog|closed or status name",
    "  --source VALUE[,...]       Meeting sources (extension, menubar, manual, …)",
    "  --query / -q TEXT          Substring match on titles / keys / summaries",
    "  --logged-only              Meetings that have a Tempo worklog id",
    "  --user-email EMAIL         DB user (defaults to JIRA_EMAIL, then sole user)",
    "  --limit N                  Cap result rows per command",
    "  --format / -f json|table   Output format (default: table)",
    "  -h / --help                Show help",
    "",
    "Examples:",
    "  npm run cli -- meetings --from 2026-08-01 --to 2026-08-31 --jira ERAUOM-75",
    "  npm run cli -- jira --status inProgress --project ERAUOM",
    "  npm run cli -- todos --status TODO -q review",
    "  npm run cli -- tempo --from 2026-08-01 --to 2026-08-31 --format json",
    "  npm run cli -- all --from 2026-08-25 --to 2026-08-31",
  ];
  console.log(lines.join("\n"));
}
