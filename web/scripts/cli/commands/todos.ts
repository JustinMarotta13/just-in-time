import type { User } from "@prisma/client";
import type { CliArgs } from "../args";
import { prisma } from "../env";
import {
  matchesJiraKey,
  matchesProject,
  matchesQuery,
  matchesTodoStatus,
} from "../filters";
import { applyLimit, printRows } from "../output";

export async function runTodos(args: CliArgs, user: User): Promise<Record<string, unknown>[]> {
  const todos = await prisma.todo.findMany({
    where: { userId: user.id },
    orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
  });

  let rows = todos
    .filter((todo) => matchesTodoStatus(args.status, todo.status))
    .filter((todo) => matchesJiraKey(args.jira, todo.jiraIssueId))
    .filter((todo) => matchesProject(args.project, todo.jiraIssueId))
    .filter((todo) =>
      matchesQuery(args.query, todo.title, todo.description, todo.jiraIssueId)
    )
    .map((todo) => ({
      id: todo.id,
      title: todo.title,
      status: todo.status,
      dueDate: todo.dueDate ? todo.dueDate.toISOString().slice(0, 10) : "",
      jiraIssueId: todo.jiraIssueId,
      description: todo.description,
      updatedAt: todo.updatedAt.toISOString(),
    }));

  rows = applyLimit(rows, args.limit);
  printRows(
    rows,
    args.format,
    ["status", "dueDate", "title", "jiraIssueId", "updatedAt"],
    args.quiet
  );
  return rows;
}
