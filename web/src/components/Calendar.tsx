"use client";

import { useState, useMemo, useRef, useEffect, type CSSProperties } from "react";
import { 
  startOfWeek, 
  endOfWeek, 
  eachDayOfInterval, 
  format, 
  isSameDay, 
  isToday,
  addWeeks,
  subWeeks,
  startOfDay,
  endOfDay,
  differenceInMinutes,
  addMinutes
} from "date-fns";
import { ChevronLeft, ChevronRight, ChevronDown, X, Users, Check, Search, Loader2, Plus } from "lucide-react";
import CreateJiraTicketModal, { type CreatedJiraTicket } from "@/components/CreateJiraTicketModal";
import {
  ACTIVE_CHECK_IN_EVENT_ID,
  type ActiveCheckIn,
} from "@/lib/checkIn";
import {
  activeMeetingEventId,
  type ActiveMeeting,
} from "@/lib/activeMeeting";

interface JiraIssue {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    status?: {
      name: string;
    };
  };
}

interface CalendarEvent {
  id: string;
  title: string;
  start: Date;
  end: Date;
  source: 'db' | 'calendar';
  jiraIssueId?: string;
  tempoWorklogId?: string;
  duration?: number;
  attendees?: string[];
  sessions?: any[];
  isInProgress?: boolean;
}

type SourceFilterId = "logged" | "google";

const SOURCE_FILTERS: { id: SourceFilterId; label: string }[] = [
  { id: "logged", label: "Logged" },
  { id: "google", label: "Google" },
];

const DEFAULT_SOURCE_FILTERS: SourceFilterId[] = ["logged"];

const MINUTES_PER_DAY = 24 * 60;
const HOUR_BEFORE_NOW_MINUTES = 60;
const NOW_LINE_TICK_MS = 30_000;
const IN_PROGRESS_POLL_MS = 5_000;
const DEFAULT_CREATE_DURATION_MINUTES = 30;
const CREATE_PANEL_MIN_HEIGHT_PX = 280;

type GridDragSelection = {
  day: Date;
  originMinutes: number;
  currentMinutes: number;
};

/** Calendar column is 1440px tall = 1440 minutes; snap Y to 15-minute grid. */
function snapDragMinutes(offsetY: number): number {
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY, offsetY));
  return Math.round(clamped / 15) * 15;
}

function snapClickToStartMinutes(offsetY: number): number {
  return Math.min(snapDragMinutes(offsetY), MINUTES_PER_DAY - 15);
}

function formatDurationMinutes(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}

function draftRangeFromDrag(sel: GridDragSelection): { startMin: number; endMin: number } {
  const startMin = Math.min(sel.originMinutes, sel.currentMinutes);
  let endMin = Math.max(sel.originMinutes, sel.currentMinutes);
  if (endMin <= startMin) {
    endMin = Math.min(startMin + DEFAULT_CREATE_DURATION_MINUTES, MINUTES_PER_DAY);
  }
  return { startMin, endMin };
}

function minutesFromMidnight(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function scrollGridToMinutes(scrollEl: HTMLElement, minutes: number) {
  const clamped = Math.max(0, Math.min(MINUTES_PER_DAY - 1, minutes));
  // Sticky weekday header stays in view; 1px === 1 minute in the grid below it.
  scrollEl.scrollTop = clamped;
}

function CurrentTimeLine() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), NOW_LINE_TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  const topPx = minutesFromMidnight(now);

  return (
    <div
      className="pointer-events-none absolute inset-x-0 z-[45] -translate-y-1/2"
      style={{ top: `${topPx}px` }}
      aria-hidden
    >
      <div className="absolute -left-1 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-primary-500" />
      <div className="h-0.5 w-full bg-primary-500" />
    </div>
  );
}

function DragRangePreview({
  originMinutes,
  currentMinutes,
}: Readonly<{
  originMinutes: number;
  currentMinutes: number;
}>) {
  const startMin = Math.min(originMinutes, currentMinutes);
  const endMin = Math.max(originMinutes, currentMinutes);
  const duration = endMin - startMin;

  if (duration === 0) {
    return (
      <div
        className="pointer-events-none absolute inset-x-0 z-[52] -translate-y-1/2"
        style={{ top: `${startMin}px` }}
        aria-hidden
      >
        <div className="absolute -left-1 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-primary-500" />
        <div className="h-0.5 w-full bg-primary-500" />
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute left-[2%] z-[52] w-[96%] rounded-md border border-border-base bg-surface-highlight/80"
      style={{ top: `${startMin}px`, height: `${Math.max(duration, 32)}px` }}
      aria-hidden
    >
      <div className="absolute bottom-1.5 left-1.5 flex h-5 w-5 items-center justify-center rounded-sm bg-success-600">
        <Check className="h-3 w-3 text-foreground" />
      </div>
      <span className="absolute bottom-1.5 right-2 text-xs font-medium text-content-base">
        {formatDurationMinutes(duration)}
      </span>
    </div>
  );
}

function eventPassesSourceFilter(
  event: CalendarEvent,
  selected: SourceFilterId[]
): boolean {
  if (event.source === "db") return selected.includes("logged");
  return selected.includes("google");
}

function getSourceFilterButtonLabel(selected: SourceFilterId[]): string {
  if (selected.length === 0) return "Sources";
  return SOURCE_FILTERS.filter((f) => selected.includes(f.id))
    .map((f) => f.label)
    .join(", ");
}

function useActiveCheckIn(onEnded?: () => void) {
  const [checkIn, setCheckIn] = useState<ActiveCheckIn | null>(null);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const wasActiveRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch("/api/check-in");
        if (!res.ok) return;
        const data = (await res.json()) as { checkIn?: ActiveCheckIn | null };
        if (cancelled) return;
        const next = data.checkIn ?? null;
        const wasActive = wasActiveRef.current;
        wasActiveRef.current = Boolean(next);
        setCheckIn((prev) => {
          if (!next) return null;
          if (
            prev &&
            prev.issueKey === next.issueKey &&
            prev.startTime === next.startTime &&
            prev.summary === next.summary
          ) {
            return prev;
          }
          return next;
        });
        if (wasActive && !next) {
          onEndedRef.current?.();
        }
      } catch {
        // Keep the last known check-in; the next poll retries.
      }
    };

    poll();
    const id = window.setInterval(poll, IN_PROGRESS_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return checkIn;
}

function useActiveMeetings(onEnded?: () => void) {
  const [meetings, setMeetings] = useState<ActiveMeeting[]>([]);
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const previousIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch("/api/active-meeting");
        if (!res.ok) return;
        const data = (await res.json()) as { meetings?: ActiveMeeting[] };
        if (cancelled) return;
        const next = data.meetings ?? [];
        const nextIds = new Set(next.map((meeting) => meeting.meetingId));
        const removed = Array.from(previousIdsRef.current).filter(
          (id) => !nextIds.has(id)
        );
        previousIdsRef.current = nextIds;
        setMeetings(next);
        if (removed.length > 0) {
          onEndedRef.current?.();
        }
      } catch {
        // Keep the last known meetings; the next poll retries.
      }
    };

    poll();
    const id = window.setInterval(poll, IN_PROGRESS_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return meetings;
}

function liveCheckInEvent(checkIn: ActiveCheckIn, now: Date): CalendarEvent {
  const start = new Date(checkIn.startTime);
  const end = now > start ? now : new Date(start.getTime() + 60 * 1000);
  return {
    id: ACTIVE_CHECK_IN_EVENT_ID,
    title: checkIn.summary || checkIn.issueKey,
    start,
    end,
    source: "db",
    jiraIssueId: checkIn.issueKey,
    isInProgress: true,
  };
}

function liveActiveMeetingEvent(meeting: ActiveMeeting, now: Date): CalendarEvent {
  const start = new Date(meeting.startTime);
  const end = now > start ? now : new Date(start.getTime() + 60 * 1000);
  return {
    id: activeMeetingEventId(meeting.meetingId),
    title: meeting.title,
    start,
    end,
    source: "db",
    attendees: meeting.attendees,
    isInProgress: true,
  };
}

function formatLoggedDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

function eventInteractivityClass(event: CalendarEvent, isUpdating: boolean): string {
  if (isUpdating) return "opacity-70 pointer-events-none cursor-wait";
  if (event.isInProgress) return "cursor-default";
  return "cursor-pointer";
}

function getEventBlockClassName(
  event: CalendarEvent,
  isSelected: boolean,
  isUpdating: boolean
): string {
  const base = `absolute rounded-md text-xs transition-all duration-200 border shadow-sm group ${eventInteractivityClass(event, isUpdating)}`;
  if (isSelected) {
    return `${base} bg-surface-active border-primary-500 shadow-xl shadow-black/50 z-50`;
  }
  if (event.isInProgress) {
    return `${base} bg-yellow-900/90 border-amber-400/80 text-yellow-50 hover:bg-yellow-800 hover:border-amber-300`;
  }
  if (event.tempoWorklogId) {
    return `${base} bg-success-900/80 border-success-500/50 text-success-50 hover:bg-success-800 hover:border-success-400`;
  }
  if (event.source === "db") {
    return `${base} bg-primary-900/80 border-primary-500/50 text-primary-50 hover:bg-primary-800 hover:border-primary-400`;
  }
  return `${base} bg-surface-highlight opacity-90 border-border-base text-content-base hover:bg-surface-active hover:border-border-strong`;
}

function eventTicketTextClass(isInProgress: boolean): string {
  if (isInProgress) return "text-[10px] text-yellow-200 font-medium truncate mt-0.5";
  return "text-[10px] text-primary-400 font-medium truncate mt-0.5";
}

function eventMatchesPendingCreate(
  event: CalendarEvent,
  pending: CalendarEvent
): boolean {
  if (event.id === pending.id) return false;
  if (event.source !== "db") return false;
  const startClose = Math.abs(event.start.getTime() - pending.start.getTime()) < 2000;
  const endClose = Math.abs(event.end.getTime() - pending.end.getTime()) < 2000;
  return startClose && endClose;
}

function toggleSourceFilter(
  selected: SourceFilterId[],
  id: SourceFilterId
): SourceFilterId[] {
  if (selected.includes(id)) {
    return selected.filter((s) => s !== id);
  }
  return [...selected, id];
}

function SourceFilterDropdown({
  selected,
  onChange,
}: Readonly<{
  selected: SourceFilterId[];
  onChange: (next: SourceFilterId[]) => void;
}>) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-content-base bg-surface-highlight hover:bg-surface-active rounded-md transition-colors outline-none"
        aria-expanded={menuOpen}
        aria-haspopup="true"
        aria-label="Filter calendar sources"
      >
        <span className="truncate max-w-[10rem]">{getSourceFilterButtonLabel(selected)}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-content-muted transition-transform ${menuOpen ? "rotate-180" : ""}`}
          aria-hidden
        />
      </button>

      {menuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} aria-hidden />
          <div className="absolute left-0 z-50 mt-1 w-44 rounded-md border border-border-base bg-surface-elevated shadow-lg">
            <div className="p-1">
              {SOURCE_FILTERS.map((option) => {
                const isSelected = selected.includes(option.id);
                return (
                  <label
                    key={option.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-surface-active"
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => onChange(toggleSourceFilter(selected, option.id))}
                      className="rounded border-foreground bg-background text-cta-text accent-cta focus:ring-0 focus:ring-offset-0"
                    />
                    <span className="text-content-title">{option.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function Calendar({ 
  events, 
  issues = [],
  selectedEvent,
  updatingEventIds,
  isLoading = false,
  onSelectEvent,
  onDeleteEvent,
  onUpdateMeeting,
  onLinkTicket,
  onAddToTempo,
  onRemoveFromTempo,
  onCreateMeeting,
  onIssueCreated,
  onInProgressEnded,
  currentDate,
  setCurrentDate,
}: { 
  events: CalendarEvent[]; 
  issues?: JiraIssue[];
  selectedEvent?: CalendarEvent | null;
  updatingEventIds?: Set<string>;
  isLoading?: boolean;
  onSelectEvent: (event: CalendarEvent | null) => void;
  onDeleteEvent?: (id: string) => void;
  onUpdateMeeting?: (id: string, data: { title?: string, attendees?: string[], startTime?: string, endTime?: string }) => void;
  onLinkTicket?: (ticketId: string) => void;
  onAddToTempo?: (meetingId: string) => void;
  onRemoveFromTempo?: (meetingId: string) => void;
  onCreateMeeting?: (data: {
    title: string;
    attendees: string[];
    startTime: string;
    endTime: string;
    jiraIssueId?: string;
  }) => void | Promise<void>;
  onIssueCreated?: (issue: CreatedJiraTicket) => void;
  onInProgressEnded?: () => void;
  currentDate: Date;
  setCurrentDate: (date: Date) => void;
}) {
  const [hoveredGroupId, setHoveredGroupId] = useState<string | null>(null);
  const [hoveredEventId, setHoveredEventId] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  // Edit state
  const [editTitle, setEditTitle] = useState("");
  const [editAttendees, setEditAttendees] = useState("");
  const [editStartTime, setEditStartTime] = useState("");
  const [editEndTime, setEditEndTime] = useState("");
  const [ticketSearch, setTicketSearch] = useState("");

  const [createDraft, setCreateDraft] = useState<{
    day: Date;
    start: Date;
    end: Date;
  } | null>(null);
  const [pendingCreate, setPendingCreate] = useState<CalendarEvent | null>(null);
  const [dragSelection, setDragSelection] = useState<GridDragSelection | null>(null);
  const dragSelectionRef = useRef<GridDragSelection | null>(null);
  const [createTitle, setCreateTitle] = useState("");
  const [createAttendees, setCreateAttendees] = useState("");
  const [createStartTime, setCreateStartTime] = useState("");
  const [createEndTime, setCreateEndTime] = useState("");
  const [createTicketSearch, setCreateTicketSearch] = useState("");
  const [createLinkedJira, setCreateLinkedJira] = useState<string | null>(null);
  const [showCreateJiraModal, setShowCreateJiraModal] = useState(false);
  const [selectedSources, setSelectedSources] = useState<SourceFilterId[]>(DEFAULT_SOURCE_FILTERS);

  const activeCheckIn = useActiveCheckIn(onInProgressEnded);
  const activeMeetings = useActiveMeetings(onInProgressEnded);
  const [liveNow, setLiveNow] = useState(() => new Date());

  const hasInProgress = Boolean(activeCheckIn) || activeMeetings.length > 0;

  useEffect(() => {
    if (!hasInProgress) return;
    setLiveNow(new Date());
    const id = window.setInterval(() => setLiveNow(new Date()), NOW_LINE_TICK_MS);
    return () => window.clearInterval(id);
  }, [hasInProgress]);

  const eventsWithInProgress = useMemo(() => {
    const liveEvents: CalendarEvent[] = [];
    if (activeCheckIn) {
      liveEvents.push(liveCheckInEvent(activeCheckIn, liveNow));
    }
    for (const meeting of activeMeetings) {
      liveEvents.push(liveActiveMeetingEvent(meeting, liveNow));
    }
    const withLive =
      liveEvents.length === 0 ? events : [...events, ...liveEvents];
    if (!pendingCreate) return withLive;
    // Keep the spinning placeholder until create finishes; hide the twin from refetch.
    const withoutTwin = withLive.filter(
      (event) => !eventMatchesPendingCreate(event, pendingCreate)
    );
    return [...withoutTwin, pendingCreate];
  }, [events, activeCheckIn, activeMeetings, liveNow, pendingCreate]);

  useEffect(() => {
    if (selectedEvent) {
      setCreateDraft(null);
    }
  }, [selectedEvent]);

  useEffect(() => {
    setCreateDraft(null);
  }, [currentDate]);

  useEffect(() => {
    if (!selectedEvent) return;
    if (eventPassesSourceFilter(selectedEvent, selectedSources)) return;
    onSelectEvent(null);
  }, [selectedEvent, selectedSources, onSelectEvent]);

  useEffect(() => {
    if (!createDraft) return;
    setCreateTitle("");
    setCreateAttendees("");
    setCreateStartTime(format(createDraft.start, "yyyy-MM-dd'T'HH:mm"));
    setCreateEndTime(format(createDraft.end, "yyyy-MM-dd'T'HH:mm"));
    setCreateTicketSearch("");
    setCreateLinkedJira(null);
  }, [createDraft]);

  useEffect(() => {
    if (selectedEvent) {
      // If the title starts with the Jira issue ID, strip it for editing
      let initialTitle = selectedEvent.title || "";
      if (selectedEvent.jiraIssueId && initialTitle.startsWith(`[${selectedEvent.jiraIssueId}] `)) {
        initialTitle = initialTitle.substring(`[${selectedEvent.jiraIssueId}] `.length);
      }
      setEditTitle(initialTitle);
      setEditAttendees(selectedEvent.attendees ? selectedEvent.attendees.join(", ") : "");
      setEditStartTime(format(selectedEvent.start, "yyyy-MM-dd'T'HH:mm"));
      setEditEndTime(format(selectedEvent.end, "yyyy-MM-dd'T'HH:mm"));
      setTicketSearch("");
    }
  }, [selectedEvent]);

  const handleSaveEdit = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedEvent || !onUpdateMeeting) return;
    const eventId = selectedEvent.id;
    const attendeesArray = editAttendees
      .split(",")
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    onSelectEvent(null);
    onUpdateMeeting(eventId, {
      title: editTitle,
      attendees: attendeesArray,
      startTime: new Date(editStartTime).toISOString(),
      endTime: new Date(editEndTime).toISOString(),
    });
  };

  const handleGridPointerDown = (day: Date, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const originMinutes = snapClickToStartMinutes(e.clientY - rect.top);
    const next: GridDragSelection = { day, originMinutes, currentMinutes: originMinutes };
    dragSelectionRef.current = next;
    setDragSelection(next);
    onSelectEvent(null);
    setCreateDraft(null);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const sel = dragSelectionRef.current;
    if (!sel) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const currentMinutes = snapDragMinutes(e.clientY - rect.top);
    if (currentMinutes === sel.currentMinutes) return;
    const next = { ...sel, currentMinutes };
    dragSelectionRef.current = next;
    setDragSelection(next);
  };

  const clearGridDrag = () => {
    dragSelectionRef.current = null;
    setDragSelection(null);
  };

  const commitGridDrag = () => {
    const sel = dragSelectionRef.current;
    clearGridDrag();
    if (!sel) return;
    const { startMin, endMin } = draftRangeFromDrag(sel);
    const dayStart = startOfDay(sel.day);
    setCreateDraft({
      day: sel.day,
      start: addMinutes(dayStart, startMin),
      end: addMinutes(dayStart, endMin),
    });
  };

  const handleGridPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragSelectionRef.current) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    commitGridDrag();
  };

  const handleGridPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    clearGridDrag();
  };

  const handleSaveCreate = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!createDraft || !onCreateMeeting) return;
    const trimmed = createTitle.trim();
    if (!trimmed) return;
    const attendeesArray = createAttendees
      .split(",")
      .map((a) => a.trim())
      .filter((a) => a.length > 0);
    const start = new Date(createStartTime);
    const end = new Date(createEndTime);
    const displayTitle = createLinkedJira
      ? `[${createLinkedJira}] ${trimmed}`
      : trimmed;

    setPendingCreate({
      id: "creating",
      title: displayTitle,
      start,
      end,
      source: "db",
      attendees: attendeesArray,
      jiraIssueId: createLinkedJira || undefined,
    });
    setCreateDraft(null);

    void Promise.resolve(
      onCreateMeeting({
        title: trimmed,
        attendees: attendeesArray,
        startTime: start.toISOString(),
        endTime: end.toISOString(),
        jiraIssueId: createLinkedJira || undefined,
      })
    ).finally(() => {
      setPendingCreate(null);
    });
  };

  const handleCreatedJiraTicket = (issue: CreatedJiraTicket) => {
    setCreateLinkedJira(issue.key);
    setCreateTicketSearch("");
    if (selectedEvent && onLinkTicket) {
      onLinkTicket(issue.key);
    }
    onIssueCreated?.(issue);
  };

  const openCreateJiraModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowCreateJiraModal(true);
  };

  const handleGroupHoverEnter = (groupId: string) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setHoveredGroupId(groupId);
  };

  const handleGroupHoverLeave = () => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredGroupId(null);
      hoverTimeoutRef.current = null;
    }, 100);
  };

  const handleEventHoverEnter = (eventId: string) => {
    setHoveredEventId(eventId);
  };

  const handleEventHoverLeave = () => {
    setHoveredEventId(null);
  };

  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 }); // Monday
  const weekEnd = endOfWeek(currentDate, { weekStartsOn: 1 });
  const daysInWeek = eachDayOfInterval({ start: weekStart, end: weekEnd });

  const hours = Array.from({ length: 24 }, (_, i) => i);

  const handlePrevWeek = () => setCurrentDate(subWeeks(currentDate, 1));
  const handleNextWeek = () => setCurrentDate(addWeeks(currentDate, 1));

  const scrollToHourBeforeNow = () => {
    const scrollEl = scrollContainerRef.current;
    if (!scrollEl) return;
    const targetMinutes = minutesFromMidnight(new Date()) - HOUR_BEFORE_NOW_MINUTES;
    scrollGridToMinutes(scrollEl, targetMinutes);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
    requestAnimationFrame(scrollToHourBeforeNow);
  };

  const weekContainsToday = daysInWeek.some((day) => isToday(day));
  const weekStartMs = weekStart.getTime();

  useEffect(() => {
    if (!weekContainsToday) return;
    const frame = requestAnimationFrame(scrollToHourBeforeNow);
    return () => cancelAnimationFrame(frame);
  }, [weekStartMs, weekContainsToday]);

  // Filter events to only those in current week matching the source filter
  const weekEvents = useMemo(() => {
    return eventsWithInProgress.filter((event) => {
      if (event.end <= weekStart || event.start >= weekEnd) return false;
      return eventPassesSourceFilter(event, selectedSources);
    });
  }, [eventsWithInProgress, weekStart, weekEnd, selectedSources]);

  const loggedMinutesByDay = useMemo(() => {
    const totals = new Map<string, number>();
    const loggedEvents = weekEvents.filter((event) => event.source === 'db');

    daysInWeek.forEach((day) => {
      const dayStart = startOfDay(day);
      const dayEnd = endOfDay(day);
      const minutes = loggedEvents.reduce((sum, event) => {
        const start = event.start < dayStart ? dayStart : event.start;
        const end = event.end > dayEnd ? dayEnd : event.end;
        if (end <= start) return sum;
        return sum + differenceInMinutes(end, start);
      }, 0);
      totals.set(day.toDateString(), minutes);
    });

    return totals;
  }, [weekEvents, daysInWeek]);

  const weekLoggedMinutes = useMemo(
    () => Array.from(loggedMinutesByDay.values()).reduce((sum, minutes) => sum + minutes, 0),
    [loggedMinutesByDay]
  );

  const getDailyGroups = (dayEvents: CalendarEvent[]) => {
    const sorted = [...dayEvents].sort((a, b) => a.start.getTime() - b.start.getTime());
    const groups: CalendarEvent[][] = [];
    
    sorted.forEach(event => {
      let placed = false;
      for (const group of groups) {
        const overlaps = group.some(gEvent => 
          (event.start < gEvent.end && event.end > gEvent.start)
        );
        if (overlaps) {
          group.push(event);
          placed = true;
          break;
        }
      }
      if (!placed) {
        groups.push([event]);
      }
    });
    return groups;
  };

  const getEventStyle = (event: CalendarEvent, dayStart: Date) => {
    const effectiveStart = event.start < dayStart ? dayStart : event.start;
    
    const dayEnd = new Date(dayStart);
    dayEnd.setHours(23, 59, 59, 999);
    const effectiveEnd = event.end > dayEnd ? dayEnd : event.end;

    const startMinutes = differenceInMinutes(effectiveStart, dayStart);
    const durationMinutes = differenceInMinutes(effectiveEnd, effectiveStart);

    const top = (startMinutes / 60) * 60;
    const height = Math.max((durationMinutes / 60) * 60, 24);

    return {
      top: `${top}px`,
      height: `${height}px`,
    };
  };

  const filteredIssues = useMemo(() => 
    issues
      .filter((issue) => 
        issue.key.toLowerCase().includes(ticketSearch.toLowerCase()) || 
        (issue.fields?.summary || "").toLowerCase().includes(ticketSearch.toLowerCase())
      )
      .slice(0, 5),
    [issues, ticketSearch]
  );

  const filteredCreateIssues = useMemo(() => 
    issues
      .filter((issue) =>
        issue.key.toLowerCase().includes(createTicketSearch.toLowerCase()) ||
        (issue.fields?.summary || "").toLowerCase().includes(createTicketSearch.toLowerCase())
      )
      .slice(0, 5),
    [issues, createTicketSearch]
  );

  return (
    <div className={`relative flex h-full min-h-0 flex-col bg-surface-base rounded-lg shadow-lg overflow-hidden ${
      dragSelection ? "select-none" : ""
    }`}>
      {isLoading && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/40 backdrop-blur-[2px]">
          <Loader2 className="w-8 h-8 text-content-muted animate-spin" />
        </div>
      )}
      {/* Toolbar */}
      <div className="flex shrink-0 items-center justify-between px-4 py-3 border-b border-border-subtle bg-surface-base">
        <div className="flex items-center gap-2">
          <button 
            onClick={handleToday}
            className="px-3 py-1.5 text-sm font-medium text-content-base bg-surface-highlight hover:bg-surface-active rounded-md transition-colors"
          >
            Today
          </button>
          <div className="flex items-center rounded-md overflow-hidden">
            <button 
              onClick={handlePrevWeek}
              className="p-1.5 text-content-muted bg-surface-highlight hover:bg-surface-active hover:text-foreground transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button 
              onClick={handleNextWeek}
              className="p-1.5 text-content-muted bg-surface-highlight hover:bg-surface-active hover:text-foreground transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
          <SourceFilterDropdown
            selected={selectedSources}
            onChange={setSelectedSources}
          />
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-md bg-surface-highlight px-2 py-1 text-xs font-medium text-content-muted">
            {formatLoggedDuration(weekLoggedMinutes)} logged
          </span>
          <h2 className="text-base font-semibold text-foreground">
            {format(weekStart, 'MMM d')} - {format(weekEnd, 'MMM d, yyyy')}
          </h2>
        </div>
      </div>

      {/* Calendar Grid Container */}
      <div
        ref={scrollContainerRef}
        className="relative flex min-h-0 flex-1 flex-col overflow-y-auto custom-scrollbar"
      >
        {/* Days Header */}
        <div className="flex border-b border-border-subtle sticky top-0 bg-surface-base z-30"> 
          <div className="w-16 flex-shrink-0" />
          {daysInWeek.map((day) => {
            const today = isToday(day);
            const dayMinutes = loggedMinutesByDay.get(day.toDateString()) ?? 0;
            return (
              <div key={day.toString()} className="flex-1 text-center py-1 border-l border-border-subtle">
                <div className={`text-[11px] font-medium uppercase leading-tight ${today ? 'text-primary-400' : 'text-content-subtle'}`}>
                  {format(day, 'EEE')}
                </div>
                <div className="relative flex items-center justify-center leading-tight">
                  <span className={`text-base ${today ? 'text-primary-400 font-semibold' : 'text-content-base font-medium'}`}>
                    {format(day, 'd')}
                  </span>
                  {dayMinutes > 0 && (
                    <span className="absolute right-1.5 rounded bg-surface-highlight px-1.5 py-0.5 text-[11px] font-medium text-content-muted">
                      {formatLoggedDuration(dayMinutes)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Full Time Grid */}
        <div className="relative">
          <div className="flex h-[1440px]">
            {/* Time Labels */}
            <div className="w-16 flex-shrink-0 border-r border-border-subtle bg-surface-base z-10">
              {hours.map((hour) => (
                <div key={hour} className="h-[60px] relative border-b border-border-subtle/10 last:border-b-0">
                  <span className="absolute -top-2 right-2 text-xs text-content-subtle pr-1">
                    {hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}
                  </span>
                </div>
              ))}
            </div>

            {/* Day Columns */}
            {daysInWeek.map((day, dayIndex) => {
              const dayStart = startOfDay(day);
              const todaysEvents = weekEvents.filter(e => isSameDay(e.start, day) || (e.start < dayStart && e.end > dayStart));
              const groups = getDailyGroups(todaysEvents);
              const isRightmostDay = dayIndex === daysInWeek.length - 1;
              const hasCreateOnDay = Boolean(createDraft && isSameDay(createDraft.day, day));
              const hasDragOnDay = Boolean(dragSelection && isSameDay(dragSelection.day, day));

              const createSlotTopPx =
                createDraft && isSameDay(createDraft.day, day)
                  ? differenceInMinutes(createDraft.start, dayStart)
                  : null;

              let createPanelStyle: CSSProperties = { width: "196%" };
              if (isRightmostDay) {
                createPanelStyle.left = "auto";
                createPanelStyle.right = "2%";
              } else {
                createPanelStyle.left = "2%";
                createPanelStyle.right = "auto";
              }
              if (createSlotTopPx !== null) {
                if (createSlotTopPx > 1000) {
                  createPanelStyle.top = "auto";
                  createPanelStyle.bottom = `${1440 - createSlotTopPx - CREATE_PANEL_MIN_HEIGHT_PX}px`;
                } else {
                  createPanelStyle.top = `${createSlotTopPx}px`;
                  createPanelStyle.bottom = "auto";
                }
              }

              return (
                <div 
                  key={day.toString()} 
                  className={`flex-1 relative border-r border-border-subtle/50 last:border-r-0 min-w-0 ${
                    hasCreateOnDay || hasDragOnDay ? "z-20" : ""
                  }`}
                >
                  {/* Grid Lines */}
                  {hours.map((hour) => (
                    <div key={hour} className="h-[60px] border-b border-border-subtle/30 last:border-b-0" />
                  ))}

                  {/* Hover Zones for Overlapping Events */}
                  {groups.map((group, groupIndex) => {
                    if (group.length <= 1) return null;
                    
                    const groupStart = Math.min(...group.map(e => 
                      differenceInMinutes(e.start < dayStart ? dayStart : e.start, dayStart)
                    ));
                    const groupEnd = Math.max(...group.map(e => {
                      const dayEnd = new Date(dayStart);
                      dayEnd.setHours(23, 59, 59, 999);
                      return differenceInMinutes(e.end > dayEnd ? dayEnd : e.end, dayStart);
                    }));
                    
                    const top = (groupStart / 60) * 60;
                    const height = ((groupEnd - groupStart) / 60) * 60;
                    const groupId = `${day.getTime()}-${groupIndex}`;
                    
                    return (
                      <div
                        key={`hover-zone-${groupIndex}`}
                        className="absolute inset-x-0"
                        style={{ top: `${top}px`, height: `${height}px`, zIndex: 0 }}
                        onMouseEnter={() => handleGroupHoverEnter(groupId)}
                        onMouseLeave={handleGroupHoverLeave}
                      />
                    );
                  })}

                  <div
                    className={`absolute inset-0 z-[5] touch-none ${
                      dragSelection ? "cursor-ns-resize" : "cursor-crosshair"
                    }`}
                    onPointerDown={(e) => handleGridPointerDown(day, e)}
                    onPointerMove={handleGridPointerMove}
                    onPointerUp={handleGridPointerUp}
                    onPointerCancel={handleGridPointerCancel}
                    aria-hidden
                  />

                  {/* Events Groups */}
                  {groups.map((group, groupIndex) => {
                    const groupId = `${day.getTime()}-${groupIndex}`;
                    const isGroupHovered = hoveredGroupId === groupId;
                    
                    return group.map((event, index) => {
                      const style = getEventStyle(event, dayStart);
                      let top = style.top;
                      let bottom = 'auto';
                      const topPx = parseInt(style.top);
                      
                      const hasAttendees = event.attendees && event.attendees.length > 0;
                      const isSelected = selectedEvent?.id === event.id;
                      
                      const widthOffset = group.length > 1 ? 85 / group.length : 95;
                      const leftPos = group.length > 1 ? (index * (85 / group.length)) + 2 : 2;
                      
                      // Calculate display text based on Jira link
                      let primaryText = event.title;
                      let secondaryText = "";
                      
                      if (event.jiraIssueId) {
                        primaryText = event.title.startsWith(`[${event.jiraIssueId}] `) 
                          ? event.title.substring(`[${event.jiraIssueId}] `.length)
                          : event.title;
                        secondaryText = event.jiraIssueId;
                      }

                      // Fan out / Expanded logic
                      const isEventHovered = hoveredEventId === event.id;
                      // Fan out upwards if near the bottom of the calendar
                      const fanOutDirection = topPx > 1200 ? -1 : 1;
                      const translateY = isGroupHovered && !isSelected ? (index * 40 * fanOutDirection) : 0;
                      const hoverTransform = isGroupHovered && !isSelected ? `translateY(${translateY}px) scale(1.02)` : 'translateY(0) scale(1)';
                      const zIndex = isSelected ? 50 : isEventHovered ? 45 : (isGroupHovered ? 40 + index : 20 + index);
                      
                      let width = `${widthOffset}%`;
                      let left = `${leftPos}%`;
                      let height = style.height;
                      let minHeight = style.height;
                      
                      if (isSelected) {
                        width = '120%';
                        left = '-10%';
                        height = 'auto';
                        minHeight = Math.max(parseInt(style.height), 250) + 'px';
                        
                        // Expand upwards if near the bottom
                        if (topPx > 1000) {
                          top = 'auto';
                          bottom = `${1440 - topPx - parseInt(style.height)}px`;
                        }
                      } else if (isGroupHovered) {
                        width = '96%';
                        left = '2%';
                        height = 'auto';
                        minHeight = Math.max(parseInt(style.height), 80) + 'px';
                        
                        if (topPx > 1200) {
                          top = 'auto';
                          bottom = `${1440 - topPx - parseInt(style.height)}px`;
                        }
                      }

                      const isShort = parseInt(style.height) <= 30;
                      const isUpdating = updatingEventIds?.has(event.id) ?? false;
                      
                      return (
                        <div
                          key={event.id}
                          className={getEventBlockClassName(event, isSelected, isUpdating)}
                          style={{
                            ...style,
                            top,
                            bottom,
                            left,
                            width,
                            zIndex,
                            transform: hoverTransform,
                            height,
                            minHeight,
                            overflow: (isGroupHovered || isSelected) ? 'visible' : 'hidden'
                          }}
                          onMouseEnter={() => {
                            if (isUpdating) return;
                            handleGroupHoverEnter(groupId);
                            handleEventHoverEnter(event.id);
                          }}
                          onMouseLeave={() => {
                            if (isUpdating) return;
                            handleGroupHoverLeave();
                            handleEventHoverLeave();
                          }}
                          onClick={(e) => {
                            if (isUpdating || event.isInProgress) return;
                            if ((e.target as HTMLElement).closest('.no-select')) return;
                            if (!isSelected) {
                              setCreateDraft(null);
                              onSelectEvent(event);
                            }
                          }}
                        >
                          {isUpdating && (
                            <div className="absolute inset-0 z-50 flex items-center justify-center bg-background/20 rounded-md backdrop-blur-[1px]">
                              <Loader2 className="w-5 h-5 text-foreground animate-spin" />
                            </div>
                          )}
                          <div className={`px-2 flex flex-col relative ${(!isSelected && !isGroupHovered) ? 'h-full overflow-hidden' : ''} ${isSelected ? 'p-3' : (isShort && !isGroupHovered) ? 'py-0.5' : 'py-1'}`}>
                            {/* Delete/Close Button */}
                            {isSelected ? (
                              <button
                                onClick={(e) => { e.stopPropagation(); onSelectEvent(null); }}
                                className="no-select absolute top-2 right-2 p-1 hover:bg-surface-elevated text-content-muted rounded transition-colors"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            ) : (
                              onDeleteEvent && !event.isInProgress && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); onDeleteEvent(event.id); }}
                                  className="no-select absolute top-1 right-1 opacity-0 group-hover:opacity-100 p-0.5 hover:bg-danger-500/20 text-danger-300 rounded transition-opacity"
                                  title="Delete meeting"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )
                            )}

                            {isSelected ? (
                              <div className="flex flex-col gap-3 mt-1 no-select cursor-default">
                                <h3 className="text-sm font-semibold text-foreground mb-1">Edit Meeting</h3>
                                
                                <div>
                                  <label className="block text-[10px] font-medium text-content-muted mb-1">Description</label>
                                  <input 
                                    type="text" 
                                    value={editTitle} 
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    className="w-full bg-surface-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                                    placeholder="e.g. Discussing Q3 Roadmap"
                                  />
                                </div>
                                
                                <div>
                                  <label className="block text-[10px] font-medium text-content-muted mb-1">Attendees (comma separated)</label>
                                  <input 
                                    type="text" 
                                    value={editAttendees} 
                                    onChange={(e) => setEditAttendees(e.target.value)}
                                    className="w-full bg-surface-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                                    placeholder="e.g. Alice, Bob"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[10px] font-medium text-content-muted mb-1">Start Time</label>
                                  <input 
                                    type="datetime-local" 
                                    value={editStartTime} 
                                    onChange={(e) => setEditStartTime(e.target.value)}
                                    className="w-full bg-surface-base border border-border-base rounded px-2 py-1.5 text-[10px] text-foreground focus:outline-none focus:border-primary-500"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[10px] font-medium text-content-muted mb-1">End Time</label>
                                  <input 
                                    type="datetime-local" 
                                    value={editEndTime} 
                                    onChange={(e) => setEditEndTime(e.target.value)}
                                    className="w-full bg-surface-base border border-border-base rounded px-2 py-1.5 text-[10px] text-foreground focus:outline-none focus:border-primary-500"
                                  />
                                </div>

                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <label className="block text-[10px] font-medium text-content-muted">Link Jira Ticket</label>
                                    <button
                                      type="button"
                                      onClick={openCreateJiraModal}
                                      className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-base hover:bg-surface-highlight text-foreground transition-colors flex items-center gap-0.5"
                                    >
                                      <Plus className="w-3 h-3" /> Create
                                    </button>
                                  </div>
                                  <div className="relative">
                                    <Search className="w-3 h-3 absolute left-2 top-2 text-content-subtle" />
                                    <input 
                                      type="text" 
                                      value={ticketSearch} 
                                      onChange={(e) => setTicketSearch(e.target.value)}
                                      className="w-full bg-surface-base rounded pl-7 pr-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                                      placeholder="Search tickets..."
                                    />
                                  </div>
                                  {ticketSearch && filteredIssues.length > 0 && (
                                    <div className="mt-1 bg-surface-base rounded max-h-32 overflow-y-auto custom-scrollbar">
                                      {filteredIssues.map(issue => (
                                        <div 
                                          key={issue.id}
                                          className="px-2 py-1.5 hover:bg-surface-highlight cursor-pointer text-[10px]"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (onLinkTicket) onLinkTicket(issue.key);
                                            setTicketSearch("");
                                          }}
                                        >
                                          <span className="font-semibold text-primary-400">{issue.key}</span>
                                          <span className="text-content-muted ml-1 truncate block">{issue.fields?.summary}</span>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  {event.jiraIssueId && !ticketSearch && (
                                    <div className="mt-1 text-[10px] text-content-muted">
                                      Currently linked: <span className="text-primary-400 font-semibold">{event.jiraIssueId}</span>
                                    </div>
                                  )}
                                </div>

                                <div className="flex gap-2 justify-end mt-2">
                                  {event.jiraIssueId && event.tempoWorklogId && onRemoveFromTempo && (
                                    <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onRemoveFromTempo(event.id);
                                      }}
                                      className="px-2.5 py-1.5 rounded text-xs font-medium text-danger-400 hover:text-danger-300 hover:bg-danger-500/10 transition-colors flex items-center gap-1 mr-auto"
                                    >
                                      Remove from Tempo
                                    </button>
                                  )}
                                  {event.jiraIssueId && !event.tempoWorklogId && onAddToTempo && (
                                    <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onAddToTempo(event.id);
                                      }}
                                      className="px-2.5 py-1.5 rounded text-xs font-medium bg-success-600 hover:bg-success-700 text-foreground transition-colors flex items-center gap-1 mr-auto"
                                    >
                                      Add to Tempo
                                    </button>
                                  )}
                                  <button 
                                    onClick={handleSaveEdit}
                                    className="px-2.5 py-1.5 rounded text-xs font-medium bg-cta hover:bg-cta-hover text-cta-text transition-colors flex items-center gap-1"
                                  >
                                    <Check className="w-3 h-3" /> Save
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="font-semibold truncate pr-4">
                                  {primaryText}
                                </div>
                                {secondaryText && (!isShort || isGroupHovered) && (
                                  <div className={eventTicketTextClass(Boolean(event.isInProgress))}>
                                    {secondaryText}
                                  </div>
                                )}
                                {(!isShort || isGroupHovered) && (
                                  <div className="text-[10px] opacity-70 mt-0.5 truncate">
                                    {format(event.start, 'h:mm a')} - {format(event.end, 'h:mm a')}
                                  </div>
                                )}

                                {/* Attendees (Only visible on hover if group is hovered) */}
                                {isGroupHovered && hasAttendees && (
                                  <div className="mt-2 pt-2 border-t border-foreground/10 flex-1 bg-background/20 rounded p-1.5">
                                    <div className="flex items-center gap-1 text-[10px] font-medium text-primary-200 mb-1">
                                      <Users className="w-3 h-3" /> Attendees
                                    </div>
                                    <div className="flex flex-col gap-0.5 max-h-32 overflow-y-auto custom-scrollbar">
                                      {event.attendees!.map((attendee, i) => (
                                        <span key={i} className="text-[10px] text-content-base truncate">
                                          • {attendee}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      );
                    });
                  })}

                  {isToday(day) && <CurrentTimeLine />}

                  {hasDragOnDay && dragSelection && (
                    <DragRangePreview
                      originMinutes={dragSelection.originMinutes}
                      currentMinutes={dragSelection.currentMinutes}
                    />
                  )}

                  {createSlotTopPx !== null && (
                    <div
                      className="no-select absolute rounded-md text-xs border border-primary-500 shadow-xl shadow-black/50 bg-surface-active z-[55] p-3 cursor-default min-h-[280px] flex flex-col gap-3"
                      style={createPanelStyle}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCreateDraft(null);
                        }}
                        className="absolute top-2 right-2 p-1 hover:bg-surface-elevated text-content-muted rounded transition-colors"
                      >
                        <X className="w-4 h-4" />
                      </button>
                      <h3 className="text-sm font-semibold text-foreground mb-1 pr-6">Create Log</h3>

                      <div>
                        <label className="block text-[10px] font-medium text-content-muted mb-1">
                          Description <span className="text-danger-400">*</span>
                        </label>
                        <input
                          type="text"
                          value={createTitle}
                          onChange={(e) => setCreateTitle(e.target.value)}
                          required
                          className="w-full bg-surface-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                          placeholder="e.g. Discussing Q3 Roadmap"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-content-muted mb-1">
                          Attendees (comma separated)
                        </label>
                        <input
                          type="text"
                          value={createAttendees}
                          onChange={(e) => setCreateAttendees(e.target.value)}
                          className="w-full bg-surface-base rounded px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                          placeholder="e.g. Alice, Bob"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-content-muted mb-1">
                          Start Time <span className="text-danger-400">*</span>
                        </label>
                        <input
                          type="datetime-local"
                          value={createStartTime}
                          onChange={(e) => setCreateStartTime(e.target.value)}
                          required
                          className="w-full bg-surface-base border border-border-base rounded px-2 py-1.5 text-[10px] text-foreground focus:outline-none focus:border-primary-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-content-muted mb-1">
                          End Time <span className="text-danger-400">*</span>
                        </label>
                        <input
                          type="datetime-local"
                          value={createEndTime}
                          onChange={(e) => setCreateEndTime(e.target.value)}
                          required
                          className="w-full bg-surface-base border border-border-base rounded px-2 py-1.5 text-[10px] text-foreground focus:outline-none focus:border-primary-500"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="block text-[10px] font-medium text-content-muted">Link Jira Ticket</label>
                          <button
                            type="button"
                            onClick={openCreateJiraModal}
                            className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-base hover:bg-surface-highlight text-foreground transition-colors flex items-center gap-0.5"
                          >
                            <Plus className="w-3 h-3" /> Create
                          </button>
                        </div>
                        <div className="relative">
                          <Search className="w-3 h-3 absolute left-2 top-2 text-content-subtle" />
                          <input
                            type="text"
                            value={createTicketSearch}
                            onChange={(e) => setCreateTicketSearch(e.target.value)}
                            className="w-full bg-surface-base rounded pl-7 pr-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary-500"
                            placeholder="Search tickets..."
                          />
                        </div>
                        {createTicketSearch && filteredCreateIssues.length > 0 && (
                          <div className="mt-1 bg-surface-base rounded max-h-32 overflow-y-auto custom-scrollbar">
                            {filteredCreateIssues.map((issue) => (
                              <div
                                key={issue.id}
                                className="px-2 py-1.5 hover:bg-surface-highlight cursor-pointer text-[10px]"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCreateLinkedJira(issue.key);
                                  setCreateTicketSearch("");
                                }}
                              >
                                <span className="font-semibold text-primary-400">{issue.key}</span>
                                <span className="text-content-muted ml-1 truncate block">{issue.fields?.summary}</span>
                              </div>
                            ))}
                          </div>
                        )}
                        {createLinkedJira && !createTicketSearch && (
                          <div className="mt-1 text-[10px] text-content-muted">
                            Linked: <span className="text-primary-400 font-semibold">{createLinkedJira}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 justify-end mt-2">
                        <button
                          type="button"
                          onClick={handleSaveCreate}
                          className="px-2.5 py-1.5 rounded text-xs font-medium bg-cta hover:bg-cta-hover text-cta-text transition-colors flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" /> Save
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <CreateJiraTicketModal
        open={showCreateJiraModal}
        onClose={() => setShowCreateJiraModal(false)}
        onCreated={handleCreatedJiraTicket}
      />
    </div>
  );
}
