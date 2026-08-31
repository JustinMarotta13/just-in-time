import path from "path";
import { config } from "dotenv";
import { PrismaClient, type User } from "@prisma/client";

const candidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../../.env"),
];

for (const envPath of candidates) {
  const result = config({ path: envPath, quiet: true, override: false });
  if (result.parsed && Object.keys(result.parsed).length > 0) {
    break;
  }
}

export const prisma = new PrismaClient();

export async function resolveUser(userEmail?: string): Promise<User> {
  if (userEmail?.trim()) {
    return findUserByEmail(userEmail.trim());
  }

  const jiraEmail = process.env.JIRA_EMAIL?.trim();
  if (jiraEmail) {
    const byJira = await prisma.user.findUnique({ where: { email: jiraEmail } });
    if (byJira) return byJira;
  }

  const users = await prisma.user.findMany({
    orderBy: { email: "asc" },
    take: 5,
  });
  if (users.length === 0) {
    throw new Error("No users in the database. Sign in to the app once first.");
  }
  if (users.length === 1) {
    return users[0];
  }

  const emails = users
    .map((u) => u.email)
    .filter(Boolean)
    .join(", ");
  throw new Error(
    `Multiple users found (${emails}). Pass --user-email to select one.`
  );
}

async function findUserByEmail(email: string): Promise<User> {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new Error(`No user found with email ${email}`);
  }
  return user;
}

export function defaultDateRange(
  from?: string,
  to?: string,
  opts?: { backDays?: number; forwardDays?: number }
): {
  timeMin: Date;
  timeMax: Date;
  fromDate: string;
  toDate: string;
} {
  const backDays = opts?.backDays ?? 90;
  const forwardDays = opts?.forwardDays ?? 90;
  const timeMin = from ? startOfLocalDay(from) : daysAgo(backDays);
  const timeMax = to ? endOfLocalDay(to) : daysAhead(forwardDays);

  return {
    timeMin,
    timeMax,
    fromDate: toDateOnly(timeMin),
    toDate: toDateOnly(timeMax),
  };
}

function startOfLocalDay(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T00:00:00`);
}

function endOfLocalDay(yyyyMmDd: string): Date {
  return new Date(`${yyyyMmDd}T23:59:59.999`);
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(0, 0, 0, 0);
  return d;
}

function daysAhead(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(23, 59, 59, 999);
  return d;
}

function toDateOnly(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
