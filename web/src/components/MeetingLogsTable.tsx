"use client";

import { useEffect, useRef, useState } from "react";

interface Meeting {
  id: string;
  meetingId: string;
  title: string;
  startTime: string;
  duration: number;
  jiraIssueId?: string;
  source: string;
  sessions: { id: string }[];
}

type ColumnKey =
  | "meetingId"
  | "title"
  | "start"
  | "duration"
  | "sessions"
  | "jiraTicket"
  | "source";

const COLUMN_LABELS: Record<ColumnKey, string> = {
  meetingId: "Meeting ID",
  title: "Title",
  start: "Start",
  duration: "Duration",
  sessions: "Sessions",
  jiraTicket: "Jira Ticket",
  source: "Source",
};

const DEFAULT_COLUMN_WIDTHS: Record<ColumnKey, number> = {
  meetingId: 130,
  title: 280,
  start: 180,
  duration: 100,
  sessions: 90,
  jiraTicket: 120,
  source: 100,
};

const COLUMN_KEYS = Object.keys(COLUMN_LABELS) as ColumnKey[];
const MIN_COLUMN_WIDTH = 60;

function useResizableColumns(defaults: Record<ColumnKey, number>) {
  const [widths, setWidths] = useState(defaults);
  const resizing = useRef<{ key: ColumnKey; startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    function onMouseMove(event: MouseEvent) {
      if (!resizing.current) return;
      const delta = event.clientX - resizing.current.startX;
      const nextWidth = Math.max(MIN_COLUMN_WIDTH, resizing.current.startWidth + delta);
      const key = resizing.current.key;
      setWidths((prev) => ({ ...prev, [key]: nextWidth }));
    }

    function onMouseUp() {
      resizing.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  function startResize(key: ColumnKey, event: React.MouseEvent) {
    event.preventDefault();
    resizing.current = { key, startX: event.clientX, startWidth: widths[key] };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  return { widths, startResize };
}

function ResizeHandle({
  columnKey,
  onResizeStart,
}: Readonly<{
  columnKey: ColumnKey;
  onResizeStart: (key: ColumnKey, event: React.MouseEvent) => void;
}>) {
  return (
    <button
      type="button"
      aria-label={`Resize ${COLUMN_LABELS[columnKey]} column`}
      className="absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none touch-none border-0 bg-transparent p-0 hover:bg-primary-500/50 active:bg-primary-500/70"
      onMouseDown={(event) => onResizeStart(columnKey, event)}
    />
  );
}

function formatDuration(seconds: number) {
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

export default function MeetingLogsTable({ meetings }: Readonly<{ meetings: Meeting[] }>) {
  const { widths, startResize } = useResizableColumns(DEFAULT_COLUMN_WIDTHS);

  return (
    <div className="bg-surface-base rounded-lg overflow-x-auto">
      <table className="w-full table-fixed">
        <colgroup>
          {COLUMN_KEYS.map((key) => (
            <col key={key} style={{ width: widths[key] }} />
          ))}
        </colgroup>
        <thead className="bg-surface-elevated">
          <tr>
            {COLUMN_KEYS.map((key) => (
              <th
                key={key}
                className="relative text-left px-4 py-3 text-xs font-semibold text-content-muted uppercase"
              >
                {COLUMN_LABELS[key]}
                <ResizeHandle columnKey={key} onResizeStart={startResize} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {meetings.length === 0 ? (
            <tr>
              <td colSpan={COLUMN_KEYS.length} className="px-4 py-8 text-center text-content-subtle">
                No meetings tracked yet. The Chrome extension will log meetings as you join/leave them.
              </td>
            </tr>
          ) : (
            meetings.map((meeting) => (
              <tr
                key={meeting.id}
                className="border-b border-border-subtle/20 hover:bg-surface-elevated transition-colors"
              >
                <td className="px-4 py-3 text-sm font-mono text-content-base truncate" title={meeting.meetingId}>
                  {meeting.meetingId}
                </td>
                <td className="px-4 py-3 text-sm text-foreground truncate" title={meeting.title}>
                  {meeting.title}
                </td>
                <td className="px-4 py-3 text-sm text-content-muted truncate">
                  {new Date(meeting.startTime).toLocaleString()}
                </td>
                <td className="px-4 py-3 text-sm text-content-base whitespace-nowrap">
                  {formatDuration(meeting.duration)}
                </td>
                <td className="px-4 py-3 text-sm text-content-muted">{meeting.sessions.length}</td>
                <td className="px-4 py-3 text-sm truncate">
                  {meeting.jiraIssueId ? (
                    <span className="text-primary-400 font-mono">{meeting.jiraIssueId}</span>
                  ) : (
                    <span className="text-content-ghost">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-sm">
                  <span
                    className={`px-2 py-1 rounded text-xs font-medium whitespace-nowrap ${
                      meeting.source === "extension"
                        ? "bg-success-900 text-success-300"
                        : "bg-primary-900 text-primary-300"
                    }`}
                  >
                    {meeting.source}
                  </span>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
