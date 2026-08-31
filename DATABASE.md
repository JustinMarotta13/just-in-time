# Database Architecture (DATABASE.md)

This document defines the data layer, schema overview, and data access guidelines for the project.

*(Note: This is a bootstrap template and should be updated as the specific database technologies and schemas are chosen.)*

## Overview

- **Primary Database Type**: Relational (PostgreSQL)
- **ORM / Query Builder**: Prisma
- **Caching Layer**: None
- **Key Entities**: User, Meeting (with sessions), Todo (personal kanban items with optional Jira linkage)

## High-Level Schema

```mermaid
erDiagram
    USER ||--o{ MEETING : owns
    USER ||--o{ TODO : owns
    USER {
        string id PK
        string name
        string email UK
        datetime emailVerified
        string image
        string tempoAccessToken
        datetime tempoTokenExpiresAt
    }
    MEETING {
        string id PK
        string userId FK
        string meetingId
        string title
        datetime startTime
        datetime endTime
        int duration
        string source
        string jiraIssueId
        datetime createdAt
        datetime updatedAt
        string[] attendees
        string tempoWorklogId
    }
    TODO {
        string id PK
        string userId FK
        string title
        string description
        TodoStatus status
        datetime dueDate
        string jiraIssueId
        datetime createdAt
        datetime updatedAt
    }
    TODOStatus {
        TODO
        IN_PROGRESS
        DONE
    }
    MEETING ||--o{ MEETINGSESSION : has
    MEETINGSESSION {
        string id PK
        string meetingId FK
        datetime joinedAt
        datetime leftAt
        int duration
    }
    %% Relations enforce user ownership; todos support 3-column kanban via status + optional Jira ticket
    %% Menu bar check-ins use meetingId `checkin-{ISSUE-KEY}`, source `menubar`, jiraIssueId set, attendees empty
    %% Live check-in overlay uses a singleton Meeting meetingId `menubar-active` / source `menubar-active` (no sessions); excluded from GET /api/meetings; cleared on checkout
    %% Chrome extension live meetings use stub meetingId `live-{MEET_CODE}` / source `extension-active` (no sessions); excluded from GET /api/meetings; cleared when the last tab leaves
    %% Re-check-in / rejoin within 15 minutes: client keeps original startTime and POST /api/track/undo-last-session removes the prior gap session so one day block merges
```

## Data Access Patterns

1. **Abstraction**: All database queries should go through the designated ORM/Query Builder or data repository layer. Do not scatter raw queries throughout the business logic.
2. **Performance**: 
   - Always consider indexes for frequently queried fields.
   - Avoid N+1 query problems by using proper joins or eager loading.
3. **Mutations**: 
   - Critical data mutations should be wrapped in transactions where appropriate to ensure data consistency.
   - Soft deletes (e.g., `deleted_at` timestamp) are preferred over hard deletes for critical entities.

## Migrations

- **Tooling**: Prisma (db push for dev schema sync)
- **Process**:
  - Schema synced with Prisma (`npx prisma db push` from `web/` against `127.0.0.1:5433`). Do not delete Docker volumes.
  - Host LaunchAgent does not run `db push` on login.
  - All schema changes documented in DATABASE.md, ARCHITECTURE.md, and AGENTS.md.
  - AI agents must follow volume protection rules and update docs after schema changes like the Todo model.