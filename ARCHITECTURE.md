# System Architecture (ARCHITECTURE.md)

This document outlines the high-level system design, component boundaries, and data flow for the project. 

*(Note: This is a bootstrap template and should be updated as the specific technologies and architecture are chosen.)*

## System Overview

Personal time-tracking UI (calendar, Jira/Todo kanbans) plus a macOS menu bar check-in app. Next.js runs on the Mac as a LaunchAgent; PostgreSQL stays in Docker using the existing `time_postgres_data` volume published on `127.0.0.1:5433` (Homebrew Postgres keeps 5432).

## Component Architecture

```mermaid
graph TD
    Client[Client / Frontend] --> API[API Gateway / Backend]
    API --> Services[Business Logic Services]
    Services --> DB[(Database)]
    Services --> Cache[(Cache)]
    Services --> ExternalAPIs[External Integrations]
```

## Runtime

- **Postgres**: `docker compose up -d db` → container `justin-time-db`, volume `time_postgres_data` (never delete), host port 5433.
- **Web**: macOS LaunchAgent `com.justin-time.web` runs `macos/run-web.sh` (`next dev` on `127.0.0.1:3000`). Env comes from `web/.env` (`DATABASE_URL` uses `127.0.0.1:5433`, not Compose hostname `db` and not Homebrew’s 5432). Host CLI: `cd web && npm run cli -- <command>` reads the same `.env` + Postgres/Jira/Tempo/iCal (no NextAuth cookie).
- **Menu bar**: LaunchAgent `com.justin-time.menubar` runs `macos/run-menubar.sh`, which compiles `JustinTimeMenu.app` (ad-hoc signed, bundle id `com.justin-time.menubar`), installs it to `~/Applications/Justin Time.app`, and starts that bundle via Launch Services (`open -a`). The agent lists Jira **In Progress** issues (newest `created` first) from `GET /api/jira/in-progress`, stores check-in locally, and `POST /api/check-in` so the calendar can show a live yellow block from start to now. The status item is icon-only (`NSSquareStatusItemLength`); the ticket key stays in the dropdown and tooltip, not the menu bar title. On check-out it `POST /api/track` with `source: menubar`, `jiraIssueId`, empty attendees, and `meetingId` `checkin-{KEY}` (no Google Meet); track then deletes the `menubar-active` stub. System sleep (`NSWorkspaceWillSleepNotification`) stores the sleep timestamp and checks out; if the POST cannot finish before sleep, wake retries with that same end time so overnight idle is not logged. While checked in, every 30 minutes it plays the Glass alert and shows a nonactivating top-right Yes/No panel (“Still working on {KEY}?”) — no Notification Center banner. **Yes** stays checked in; **No** (or closing the panel) checks out at **now**, clears any stale sleep-checkout timestamp, and `POST /api/track` so the elapsed time is logged. Re-checking in to the **same** issue within **15 minutes** of checkout keeps the original start time and calls `POST /api/track/undo-last-session` to remove the gap session so the day’s `checkin-{KEY}` block merges into one span. Check-out invalidates the timer and dismisses the panel. Auth is `EXTENSION_API_KEY` from `web/.env`, same as the Chrome extension. Independent of Chrome.
- Install: `macos/install-launch-agent.sh` (removes only the `justin-time` web container; does not remove volumes; compiles and installs the menu bar agent).

## Core Components

### 1. Frontend / Client
- **Technology Stack**: Next.js (app router, React 18, Tailwind, TypeScript), Lucide icons, date-fns
- **Responsibilities**: UI (Calendar, JiraKanbanBoard, TodoKanbanBoard, InProgressJiraCarousel), client state (useState/useMemo for kanbans, modals), API interactions. Home page stacks the Jira in-progress carousel and calendar in the first viewport, then the Jira kanban and personal todo kanban below. `/todos` redirects to home.
- **Patterns**: Reusable components with HTML5 drag/drop, modals for CRUD, optimistic updates. Host-side read CLI under `web/scripts/cli/` (`npm run cli`) for meetings, Google calendar, Jira, todos, Tempo worklogs, and live check-in/extension stubs, with shared filter flags.

### 2. Backend / API
- **Technology Stack**: Next.js API routes, Prisma ORM with PostgreSQL, NextAuth
- **Responsibilities**: Session-based auth, CRUD for meetings/todos, proxy to Jira/Tempo/Google APIs. New `/api/todos` implements full CRUD with validation. Calendar can create Jira Tasks via `/api/jira/issues` using IM-819 field keys (`parent` + Epic Link `customfield_10014`, Acceptance Criteria `customfield_10043`, Tempo Account `customfield_10030`, system `duedate`/`components`/`timetracking`). Project-scoped options load from `/api/jira/projects` and `/api/jira/project-options` (components + epics from Jira; accounts from Tempo `GET /4/accounts?projectKey=`). Chrome extension and the menu bar app share `/api/track` (API key); the menu bar also uses `/api/jira/in-progress` and `/api/check-in` (live calendar overlay).

### 3. Business Logic Services
- **Responsibilities**: Core domain logic, orchestrating data flow between the API, Database, and external services.

### 4. Data Layer
- **Technology Stack**: [See DATABASE.md for details]
- **Responsibilities**: Persistent storage, caching, data integrity.

## Context Engineering Model (For AI Agents)

To ensure AI agents can navigate this architecture effectively:

1. **State Management**: Application state should be clearly separated from UI components.
2. **File Organization**: Prefer feature-based or domain-driven file organization over technology-driven organization (e.g., group by `user` feature rather than `controllers`, `models`, `views`).
3. **Boundaries**: Respect layer boundaries. E.g., Database queries should not be made directly from UI components.