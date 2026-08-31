import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import prisma from "@/lib/prisma";

export const dynamic = 'force-dynamic';

type TodoStatus = "TODO" | "IN_PROGRESS" | "DONE";

const TODO_STATUSES: readonly TodoStatus[] = ["TODO", "IN_PROGRESS", "DONE"];

function toTodoStatus(value: unknown): TodoStatus {
  if (typeof value === "string" && TODO_STATUSES.includes(value as TodoStatus)) {
    return value as TodoStatus;
  }
  return "TODO";
}

function isTodoStatus(value: unknown): value is TodoStatus {
  return typeof value === "string" && TODO_STATUSES.includes(value as TodoStatus);
}

/** Parse a date-only string ("2026-04-28") as noon UTC so it survives any timezone conversion up to ±12h. */
function parseDueDateToUTC(dueDate: string): Date {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
  if (dateOnly) return new Date(dueDate + "T12:00:00Z");
  return new Date(dueDate);
}

function validateSession(session: any) {
  const userId = session?.user?.id;
  if (!userId || userId === "undefined") {
    return NextResponse.json(
      { error: "Session expired or corrupted. Please sign out and sign back in." }, 
      { status: 401 }
    );
  }
  return null;
}

async function getCurrentUserTodos(userId: string) {
  return prisma.todo.findMany({
    where: { userId },
    orderBy: [
      { dueDate: 'asc' },
      { createdAt: 'desc' }
    ],
  });
}

export async function GET(req: Request) {
  const session = await getServerSession(authOptions);
  const errorResponse = validateSession(session);
  if (errorResponse) return errorResponse;

  try {
    const todos = await getCurrentUserTodos(session!.user.id);
    return NextResponse.json({ todos });
  } catch (error) {
    console.error("Error fetching todos:", error);
    return NextResponse.json({ error: "Failed to fetch todos" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const errorResponse = validateSession(session);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { title, description, dueDate, jiraIssueId, status } = body;

    if (!title?.trim()) {
      return NextResponse.json({ error: "Title is required" }, { status: 400 });
    }

    const todoStatus = toTodoStatus(status);

    const todo = await prisma.todo.create({
      data: {
        userId: session!.user.id,
        title: title.trim(),
        description: description?.trim() || null,
        status: todoStatus,
        dueDate: dueDate ? parseDueDateToUTC(dueDate) : null,
        jiraIssueId: jiraIssueId?.trim() || null,
      },
    });

    return NextResponse.json({ success: true, todo });
  } catch (error) {
    console.error("Error creating todo:", error);
    return NextResponse.json({ error: "Failed to create todo" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await getServerSession(authOptions);
  const errorResponse = validateSession(session);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { id, title, description, dueDate, jiraIssueId, status } = body;

    if (!id) {
      return NextResponse.json({ error: "Todo ID required" }, { status: 400 });
    }

    const existing = await prisma.todo.findUnique({
      where: { id, userId: session!.user.id },
    });

    if (!existing) {
      return NextResponse.json({ error: "Todo not found" }, { status: 404 });
    }

    const updateData: any = {};
    if (title !== undefined) updateData.title = title.trim();
    if (description !== undefined) updateData.description = description?.trim() || null;
    if (dueDate !== undefined) updateData.dueDate = dueDate ? parseDueDateToUTC(dueDate) : null;
    if (jiraIssueId !== undefined) updateData.jiraIssueId = jiraIssueId?.trim() || null;
    if (status !== undefined && isTodoStatus(status)) {
      updateData.status = status;
    }

    const todo = await prisma.todo.update({
      where: { 
        id,
        userId: session!.user.id 
      },
      data: updateData,
    });

    return NextResponse.json({ success: true, todo });
  } catch (error) {
    console.error("Error updating todo:", error);
    return NextResponse.json({ error: "Failed to update todo" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await getServerSession(authOptions);
  const errorResponse = validateSession(session);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: "Todo ID required" }, { status: 400 });
    }

    await prisma.todo.delete({
      where: {
        id,
        userId: session!.user.id
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting todo:", error);
    return NextResponse.json({ error: "Failed to delete todo" }, { status: 500 });
  }
}
