"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import Link from "next/link";
import Calendar from "@/components/Calendar";
import JiraKanbanBoard from "@/components/JiraKanbanBoard";
import InProgressJiraCarousel from "@/components/InProgressJiraCarousel";
import TodoKanbanBoard, { type TodoItem } from "@/components/TodoKanbanBoard";
import { startOfWeek, endOfWeek, format } from "date-fns";
import { isActiveCheckInMeeting } from "@/lib/checkIn";

import { Trash2, Loader2 } from "lucide-react";

const KANBAN_BOARD_HEIGHT = "h-[50vh] max-h-[600px] min-h-[400px]";

export default function Home() {
  const { status } = useSession();
  const [events, setEvents] = useState<any[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<any | null>(null);
  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [loadingJira, setLoadingJira] = useState(true);
  const [password, setPassword] = useState("");
  const [issues, setIssues] = useState<any[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [loadingTodos, setLoadingTodos] = useState(true);
  const [savingTodo, setSavingTodo] = useState(false);
  const [hasTempoConnection, setHasTempoConnection] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [updatingEventIds, setUpdatingEventIds] = useState<Set<string>>(new Set());
  const [selectedProject, setSelectedProject] = useState<string[]>(["All"]);
  const [projectQuery, setProjectQuery] = useState("");

  const [requiresReauth, setRequiresReauth] = useState(false);

  const startUpdating = (id: string) => {
    setUpdatingEventIds((prev) => new Set([...prev, id]));
  };

  const stopUpdating = (id: string) => {
    setUpdatingEventIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const getManualMeetingId = (): string => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `manual-${crypto.randomUUID()}`;
    }
    return `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  };

  const isUpdatingId = (id: string) => updatingEventIds.has(id);

  useEffect(() => {
    if (status === "authenticated") {
      fetchData(true);
      checkTempoConnection();
      
      // Check for session update after OAuth redirect
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('tempo_connected') === 'true') {
        setHasTempoConnection(true);
        // Clean up URL
        window.history.replaceState({}, document.title, window.location.pathname);
      }

      // Auto-refresh data every 5 minutes
      const refreshInterval = setInterval(() => {
        fetchData(false);
        checkTempoConnection();
      }, 5 * 60 * 1000); // 5 minutes

      return () => clearInterval(refreshInterval);
    }
  }, [status]);

  async function checkTempoConnection() {
    try {
      const res = await fetch('/api/tempo/status');
      if (res.ok) {
        const data = await res.json();
        setHasTempoConnection(data.connected);
      }
    } catch (error) {
      console.error("Error checking Tempo status:", error);
    }
  }

  async function fetchData(isInitialLoad = false) {
    if (isInitialLoad) {
      setLoadingCalendar(true);
      setLoadingJira(true);
      setLoadingTodos(true);
    }
    
    const loadMeetingsAndCalendar = async () => {
      try {
        const [dbRes, calRes] = await Promise.all([
          fetch('/api/meetings').catch(e => { console.error("Error fetching meetings:", e); return null; }),
          fetch('/api/google/calendar').catch(e => { console.error("Error fetching calendar:", e); return null; })
        ]);
        
        if (dbRes?.status === 401 || calRes?.status === 401) {
          setRequiresReauth(true);
          setLoadingCalendar(false);
          return;
        }
        
        const dbData = dbRes ? await (dbRes as Response).json() : { meetings: [] };
        const calData = calRes ? await (calRes as Response).json() : { events: [] };
        
        const formattedEvents: any[] = [];
        const ignoredMeetingKeys = new Set<string>();

        if (dbData.meetings) {
          dbData.meetings.forEach((m: any) => {
            if (isActiveCheckInMeeting(m)) {
              return;
            }
            if (m.source === 'ignored') {
              const startDate = new Date(m.startTime);
              const key = `${m.meetingId}_${startDate.getFullYear()}-${startDate.getMonth()}-${startDate.getDate()}`;
              ignoredMeetingKeys.add(key);
            } else {
              formattedEvents.push({
                id: m.id,
                originalId: m.id,
                meetId: m.meetingId,
                title: `${m.jiraIssueId ? `[${m.jiraIssueId}] ` : ''}${m.title}`,
                start: new Date(m.startTime),
                end: new Date(m.endTime),
                source: 'db',
                jiraIssueId: m.jiraIssueId,
                tempoWorklogId: m.tempoWorklogId,
                duration: m.duration,
                sessions: m.sessions || [],
                attendees: m.attendees || []
              });
            }
          });
        }

        if (calData.events) {
          const uniqueCalEvents = new Map<string, { e: any; start: Date; end: Date }>();
          const timeTitleToUniqueKey = new Map<string, string>();
          
          calData.events.forEach((e: any) => {
            const start = new Date(e.start.dateTime || e.start.date);
            const end = new Date(e.end.dateTime || e.end.date);
            
            const dayKey = `${start.getFullYear()}-${start.getMonth()}-${start.getDate()}`;
            const key1 = `${e.id}_${dayKey}`;
            const key2 = e.meetId ? `${e.meetId}_${dayKey}` : "";
            
            if (ignoredMeetingKeys.has(key1) || (key2 && ignoredMeetingKeys.has(key2))) {
              return; // Skip ignored calendar events
            }
            
            const timeTitleKey = `${start.getTime()}_${e.summary || ""}`;
            const uniqueKey = `${e.id}_${start.getTime()}`;
            
            const existingUniqueKey = timeTitleToUniqueKey.get(timeTitleKey);
            if (existingUniqueKey) {
              const existing = uniqueCalEvents.get(existingUniqueKey);
              if (existing && e.meetId && !existing.e.meetId) {
                // Prefer entry with meetId
                uniqueCalEvents.delete(existingUniqueKey);
                timeTitleToUniqueKey.delete(timeTitleKey);
                uniqueCalEvents.set(uniqueKey, { e, start, end });
                timeTitleToUniqueKey.set(timeTitleKey, uniqueKey);
              }
              return;
            }
            
            uniqueCalEvents.set(uniqueKey, { e, start, end });
            timeTitleToUniqueKey.set(timeTitleKey, uniqueKey);
          });
          
          uniqueCalEvents.forEach(({ e, start, end }, uniqueKey) => {
            let isMerged = false;
            
            // Find existing DB event for the same meeting on the same day
            const matchIndex = formattedEvents.findIndex(fe => {
              if (fe.source !== 'db') return false;
              
              // Same day check
              const sameDay = fe.start.getDate() === start.getDate() && 
                              fe.start.getMonth() === start.getMonth() &&
                              fe.start.getFullYear() === start.getFullYear();
              if (!sameDay) return false;
              
              // Try matching by meetingId
              if ((e.meetId && fe.meetId === e.meetId) || fe.meetId === e.id) {
                return true;
              }
              
              // Try matching by Jira issue + same start time (for recovered meetings)
              if (e.jiraIssueId && fe.jiraIssueId === e.jiraIssueId && 
                  Math.abs(fe.start.getTime() - start.getTime()) < 60000) { // Within 1 minute
                return true;
              }
              
              return false;
            });

            if (matchIndex !== -1) {
              // Merge: keep the DB event's times and attendees, but use the calendar's nicer title
              const dbEvent = formattedEvents[matchIndex];
              dbEvent.title = `${dbEvent.jiraIssueId ? `[${dbEvent.jiraIssueId}] ` : ''}${e.summary}`;
              isMerged = true;
            }

            if (!isMerged) {
              formattedEvents.push({
                id: uniqueKey,
                originalId: e.id,
                meetId: e.meetId,
                title: e.summary || 'Google Meet',
                start,
                end,
                source: 'calendar'
              });
            }
          });
        }

        setEvents(formattedEvents);
      } catch (error) {
        console.error("Error fetching meetings/calendar data:", error);
      } finally {
        setLoadingCalendar(false);
      }
    };

    const loadJira = async () => {
      try {
        const jiraRes = await fetch('/api/jira').catch(e => { console.error("Error fetching Jira issues:", e); return { ok: false, status: 500 }; });
        
        if ((jiraRes as Response).status === 401) {
          setRequiresReauth(true);
          return;
        }
        
        if (jiraRes && (jiraRes as Response).ok) {
          const jiraData = await (jiraRes as Response).json();
          setIssues(jiraData.issues || []);
        }
      } catch (error) {
        console.error("Error fetching Jira issues:", error);
      } finally {
        setLoadingJira(false);
      }
    };

    const loadTodos = async () => {
      try {
        const res = await fetch("/api/todos");
        if (!res.ok) throw new Error("Failed to fetch todos");
        const data = await res.json();
        setTodos(data.todos || []);
      } catch (error) {
        console.error("Error fetching todos:", error);
      } finally {
        setLoadingTodos(false);
      }
    };

    await Promise.all([loadMeetingsAndCalendar(), loadJira(), loadTodos()]);
  }

  const handleIssueCreated = (issue: { id: string; key: string; fields?: { summary?: string } }) => {
    setIssues((prev) => {
      if (prev.some((existing) => existing.key === issue.key)) return prev;
      return [issue, ...prev];
    });
  };

  const handleLinkTicket = async (ticketId: string) => {
    if (!selectedEvent) return;

    const eventId = selectedEvent.id;
    try {
      startUpdating(eventId);
      
      let meetingId = selectedEvent.originalId || eventId;
      
      if (selectedEvent.source === "calendar") {
        const createRes = await fetch("/api/meetings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            meetingId,
            title: selectedEvent.title,
            startTime: selectedEvent.start.toISOString(),
            endTime: selectedEvent.end.toISOString(),
            source: "calendar",
          }),
        });
        const createData = await createRes.json();
        if (createData?.meeting?.id) {
          meetingId = createData.meeting.id;
        } else {
          throw new Error(createData?.error || "Failed to create calendar event in DB");
        }
      }

      const updateRes = await fetch("/api/meetings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: meetingId,
          jiraIssueId: ticketId,
        }),
      });
      
      const updateData = await updateRes.json();
      if (!updateRes.ok) {
        throw new Error(updateData?.error || "Failed to link Jira ticket");
      }

      setSelectedEvent(null);
      await fetchData();
    } catch (error) {
      console.error("Error linking ticket:", error);
    } finally {
      stopUpdating(eventId);
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      startUpdating(eventId);
      const meeting = events.find((e) => e.id === eventId);
      
      let backendId = meeting?.originalId || eventId;

      if (meeting?.source === "calendar") {
        await fetch("/api/meetings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            meetingId: backendId,
            title: meeting.title,
            startTime: meeting.start.toISOString(),
            endTime: meeting.end.toISOString(),
            source: "ignored",
          }),
        });
      } else {
        await fetch("/api/meetings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: backendId, source: "ignored" }),
        });
      }
      
      if (selectedEvent?.id === eventId) {
        setSelectedEvent(null);
      }
      await fetchData();
    } catch (error) {
      console.error("Error deleting meeting:", error);
    } finally {
      stopUpdating(eventId);
    }
  };

  const handleCreateMeeting = async (data: {
    title: string;
    attendees: string[];
    startTime: string;
    endTime: string;
    jiraIssueId?: string;
  }) => {
    startUpdating("creating");
    try {
      const meetingId = getManualMeetingId();

      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId,
          title: data.title,
          startTime: data.startTime,
          endTime: data.endTime,
          source: "manual",
          attendees: data.attendees,
          jiraIssueId: data.jiraIssueId,
        }),
      });
      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData?.error || "Failed to create meeting");
      }
      await fetchData();
    } catch (error) {
      console.error("Error creating meeting:", error);
      throw error;
    } finally {
      stopUpdating("creating");
    }
  };

  const handleUpdateMeeting = async (id: string, data: { title?: string, attendees?: string[], startTime?: string, endTime?: string }) => {
    try {
      startUpdating(id);
      const meeting = events.find((e) => e.id === id);
      let backendId = meeting?.originalId || id;
      
      if (meeting?.source === "calendar") {
        const createRes = await fetch("/api/meetings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            meetingId: backendId,
            title: meeting.title,
            startTime: meeting.start.toISOString(),
            endTime: meeting.end.toISOString(),
            source: "calendar",
          }),
        });
        const createData = await createRes.json();
        if (createData?.meeting?.id) {
          backendId = createData.meeting.id;
        } else {
          throw new Error(createData?.error || "Failed to create calendar event in DB");
        }
      }

      const res = await fetch("/api/meetings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: backendId, ...data }),
      });
      const resData = await res.json();
      if (!res.ok) {
        throw new Error(resData?.error || "Failed to update meeting");
      }
      
      await fetchData();
    } catch (error) {
      console.error("Error updating meeting:", error);
    } finally {
      stopUpdating(id);
    }
  };

  const handleAddToTempo = async (meetingId: string) => {
    try {
      startUpdating(meetingId);
      const meeting = events.find((e) => e.id === meetingId);
      const localStartDate = meeting ? format(meeting.start, "yyyy-MM-dd") : undefined;
      const localStartTime = meeting ? format(meeting.start, "HH:mm:ss") : undefined;
      const backendId = meeting?.originalId || meetingId;

      const res = await fetch("/api/tempo/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ meetingId: backendId, localStartDate, localStartTime }),
      });
      
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresTempoReauth) {
          setHasTempoConnection(false);
          alert(`Tempo Auth Error: ${data.error}\n\nPlease click 'Connect Tempo' in the header to sign in again.`);
          return;
        }
        throw new Error(data.error || "Failed to add to Tempo");
      }
      
      setSelectedEvent(null);
      await fetchData();
    } catch (error) {
      console.error("Error adding to Tempo:", error);
      alert(error instanceof Error ? error.message : "Failed to log time to Tempo");
    } finally {
      stopUpdating(meetingId);
    }
  };

  const handleRemoveTempoWorklog = async (meetingId: string) => {
    if (!window.confirm("Are you sure you want to remove this worklog from Tempo?")) {
      return;
    }

    try {
      startUpdating(meetingId);
      const meeting = events.find((e) => e.id === meetingId);
      const backendId = meeting?.originalId || meetingId;
      const res = await fetch(`/api/tempo/worklog?meetingId=${backendId}`, {
        method: "DELETE",
      });
      
      const data = await res.json();
      if (!res.ok) {
        if (data.requiresTempoReauth) {
          setHasTempoConnection(false);
          alert(`Tempo Auth Error: ${data.error}\n\nPlease click 'Connect Tempo' in the header to sign in again.`);
          return;
        }
        throw new Error(data.error || "Failed to remove worklog");
      }
      
      if (selectedEvent?.id === meetingId) {
        setSelectedEvent(null);
      }

      await fetchData();
    } catch (error) {
      console.error("Error removing from Tempo:", error);
      alert(error instanceof Error ? error.message : "Failed to remove time from Tempo");
    } finally {
      stopUpdating(meetingId);
    }
  };

  const handleCreateTodo = useCallback(async (data: Partial<TodoItem>) => {
    setSavingTodo(true);
    try {
      const res = await fetch("/api/todos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Failed to create");
      const result = await res.json();
      if (result.todo) {
        setTodos((prev) => [result.todo, ...prev]);
        return;
      }
      const refresh = await fetch("/api/todos");
      const refreshData = await refresh.json();
      setTodos(refreshData.todos || []);
    } catch (error) {
      console.error("Create failed:", error);
      alert("Failed to create todo. Please try again.");
    } finally {
      setSavingTodo(false);
    }
  }, []);

  const handleUpdateTodo = useCallback(async (id: string, data: Partial<TodoItem>) => {
    setSavingTodo(true);
    try {
      const res = await fetch("/api/todos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...data }),
      });
      if (!res.ok) throw new Error("Failed to update");
      const result = await res.json();
      if (result.todo) {
        setTodos((prev) =>
          prev.map((t) => (t.id === id ? { ...t, ...result.todo } : t))
        );
        return;
      }
      const refresh = await fetch("/api/todos");
      const refreshData = await refresh.json();
      setTodos(refreshData.todos || []);
    } catch (error) {
      console.error("Update failed:", error);
      alert("Failed to update todo. Please try again.");
    } finally {
      setSavingTodo(false);
    }
  }, []);

  const handleDeleteTodo = useCallback(async (id: string) => {
    setSavingTodo(true);
    try {
      const res = await fetch(`/api/todos?id=${id}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete");
      setTodos((prev) => prev.filter((t) => t.id !== id));
    } catch (error) {
      console.error("Delete failed:", error);
      alert("Failed to delete todo. Please try again.");
    } finally {
      setSavingTodo(false);
    }
  }, []);

  const weekStart = startOfWeek(currentDate, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(currentDate, { weekStartsOn: 1 });

  const weeklyWorklogs = useMemo(() => {
    return events.filter(e => 
      e.tempoWorklogId && 
      e.start >= weekStart && 
      e.start <= weekEnd
    ).sort((a, b) => a.start.getTime() - b.start.getTime());
  }, [events, weekStart, weekEnd]);

  if (status === "loading") {
    return <div className="min-h-screen flex items-center justify-center bg-background text-foreground">Loading...</div>;
  }

  if (status === "unauthenticated") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="max-w-md w-full p-8 bg-surface-base rounded-lg shadow-md text-center">
          <h1 className="text-2xl font-bold mb-6 text-foreground">Just-in-Time</h1>
          <p className="text-content-muted mb-8">Sign in to track your Google Meet time and link it to Jira tickets.</p>
          <div className="space-y-4">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter app password"
              className="w-full px-3 py-2 rounded-md focus:outline-none focus:ring-1 focus:ring-primary-500 bg-surface-elevated text-foreground placeholder-gray-500"
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  const res = await signIn("credentials", { password, redirect: false });
                  if (res?.error) alert("Invalid password");
                }
              }}
            />
            <button
              onClick={async () => {
                const res = await signIn("credentials", { password, redirect: false });
                if (res?.error) alert("Invalid password");
              }}
              className="w-full flex justify-center py-2 px-4 rounded-md text-sm font-medium text-cta-text bg-cta hover:bg-cta-hover"
            >
              Sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (requiresReauth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="max-w-md w-full p-8 bg-surface-base rounded-lg shadow-md text-center">
          <h1 className="text-2xl font-bold mb-4 text-foreground">Session Corrupted</h1>
          <p className="text-content-muted mb-8">
            Your session is out of sync. This can happen after system updates. 
            Please sign out and sign back in to restore access to your data.
          </p>
          <button
            onClick={() => signOut()}
            className="w-full flex justify-center py-2 px-4 rounded-md text-sm font-medium text-cta-text bg-cta hover:bg-cta-hover transition-colors"
          >
            Sign out now
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden bg-background flex flex-col">
      <header className="shrink-0 bg-surface-elevated px-6 py-4 flex justify-between items-center">
        <h1 className="text-xl font-bold text-foreground">Just-in-Time</h1>
        <div className="flex items-center space-x-4">
          {!hasTempoConnection && (
            <button
              onClick={() => {
                const domain = process.env.NEXT_PUBLIC_JIRA_DOMAIN;
                const clientId = process.env.NEXT_PUBLIC_TEMPO_CLIENT_ID;
                if (!domain || !clientId) {
                  alert("Set NEXT_PUBLIC_JIRA_DOMAIN and NEXT_PUBLIC_TEMPO_CLIENT_ID in web/.env");
                  return;
                }
                const redirectUri = typeof window !== 'undefined' ? `${window.location.origin}/api/tempo/callback` : 'http://localhost:3000/api/tempo/callback';
                window.location.href = `https://${domain}/plugins/servlet/ac/io.tempo.jira/oauth-authorize/?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&access_type=tenant_user`;
              }}
              className="text-sm bg-cta hover:bg-cta-hover text-cta-text px-3 py-1.5 rounded-md font-medium transition-colors"
            >
              Connect Tempo
            </button>
          )}
          <Link 
            href="/logs"
            className="text-sm text-content-muted hover:text-foreground font-medium transition-colors"
          >
            Meeting Log
          </Link>
          <Link
            href="/cursor-usage"
            className="text-sm text-content-muted hover:text-foreground font-medium transition-colors"
          >
            Cursor usage
          </Link>
          <button
            onClick={() => signOut()}
            className="text-sm text-content-subtle hover:text-content-base transition-colors"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto bg-background flex flex-col items-center">
        <div className="flex h-[calc(100dvh-4.25rem)] w-[95vw] shrink-0 flex-col gap-4 py-6">
          <InProgressJiraCarousel issues={issues} isLoading={loadingJira} />
          <div className="min-h-0 flex-[4] overflow-hidden">
            <Calendar 
              events={events} 
              issues={issues}
              selectedEvent={selectedEvent}
              updatingEventIds={updatingEventIds}
              isLoading={loadingCalendar}
              onSelectEvent={(event) => setSelectedEvent(event === selectedEvent ? null : event)} 
              onDeleteEvent={handleDeleteEvent}
              onUpdateMeeting={handleUpdateMeeting}
              onLinkTicket={handleLinkTicket}
              onAddToTempo={handleAddToTempo}
              onRemoveFromTempo={handleRemoveTempoWorklog}
              onCreateMeeting={handleCreateMeeting}
              onIssueCreated={handleIssueCreated}
              onInProgressEnded={() => fetchData(false)}
              currentDate={currentDate}
              setCurrentDate={setCurrentDate}
            />
          </div>
        </div>

        <div className="w-[95vw] shrink-0 pb-6">
          <JiraKanbanBoard 
            events={events}
            issues={issues}
            selectedEvent={selectedEvent} 
            isLoading={loadingJira}
            onLinkTicket={handleLinkTicket}
            selectedProject={selectedProject}
            projectQuery={projectQuery}
            onSelectedProjectChange={setSelectedProject}
            onProjectQueryChange={setProjectQuery}
          />
        </div>

        <div className="w-[95vw] shrink-0 pb-6">
          <h2 className="mb-4 text-lg font-semibold text-foreground">My Todos</h2>
          <div className={KANBAN_BOARD_HEIGHT}>
            <TodoKanbanBoard
              todos={todos}
              issues={issues}
              isLoading={savingTodo || loadingTodos}
              selectedProject={selectedProject}
              projectQuery={projectQuery}
              onCreate={handleCreateTodo}
              onUpdate={handleUpdateTodo}
              onDelete={handleDeleteTodo}
            />
          </div>
        </div>

        {/* Weekly Worklogs Summary */}
        <div className="w-[95vw] shrink-0 pb-6">
          <div className="bg-surface-base rounded-lg shadow-lg p-6">
            <h2 className="text-lg font-semibold text-foreground mb-4 flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-success-500"></span>
              Tempo Worklogs This Week
              {loadingCalendar && <Loader2 className="w-4 h-4 ml-2 text-content-muted animate-spin" />}
            </h2>
            
            {weeklyWorklogs.length === 0 ? (
              <p className="text-content-subtle text-sm italic">No worklogs added to Tempo this week.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {weeklyWorklogs.map(log => {
                  const durationMins = log.duration ? Math.round(log.duration / 60) : 
                    Math.round((log.end.getTime() - log.start.getTime()) / 60000);
                  
                  return (
                    <div key={log.id} className="flex items-center justify-between p-3 bg-surface-elevated rounded-md hover:bg-surface-highlight transition-colors">
                      <div className="flex items-center gap-4">
                        <div className="flex flex-col">
                          <span className="text-primary-400 font-medium text-sm">{log.jiraIssueId}</span>
                          <span className="text-content-subtle text-xs">{log.start.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                        </div>
                        <div className="w-px h-8 bg-border-subtle"></div>
                        <div className="flex flex-col max-w-md">
                          <span className="text-content-title text-sm truncate font-medium">
                            {log.title.startsWith(`[${log.jiraIssueId}] `) ? log.title.substring(log.jiraIssueId.length + 3) : log.title}
                          </span>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-4">
                        <div className="flex flex-col items-end">
                          <span className="text-content-base text-sm font-medium bg-surface-highlight px-3 py-1 rounded-full">
                            {Math.floor(durationMins / 60)}h {durationMins % 60}m
                          </span>
                          <span className="text-content-subtle text-xs mt-1">
                            {format(log.start, 'h:mm a')} - {format(log.end, 'h:mm a')}
                          </span>
                        </div>
                        <button
                          onClick={() => handleRemoveTempoWorklog(log.id)}
                          disabled={isUpdatingId(log.id)}
                          className={`p-2 text-content-subtle rounded-md transition-colors ${isUpdatingId(log.id) ? 'opacity-50 cursor-not-allowed' : 'hover:text-danger-400 hover:bg-danger-500/10'}`}
                          title="Remove from Tempo"
                        >
                          {isUpdatingId(log.id) ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
