# Alcovia AI Assistant — Backend Tool Layer

A secure, deterministic backend service that connects Alcovia's AI assistant to internal program data for teens, parents, and coaches.

The service exposes eight structured tools for retrieving student information, tracking progress, managing sessions, searching FAQs, and recording operational actions. It provides a controlled interface through which an AI agent can interact with internal systems without bypassing application-level permissions.

## Overview

AI assistants operating on internal business data need more than tool-calling capabilities. They need reliable execution, well-defined permissions, predictable responses, and safeguards against unauthorized access.

This project implements that foundation through a lightweight Node.js service. Every tool request is validated, authorized, and executed against the supplied program datasets. Read operations expose only permitted information, while state-changing operations are persisted and auditable.

## System Architecture

```mermaid
flowchart TD
    A["Alcovia AI Assistant"] --> B["Express API"]
    B --> C["Request Validation · Zod"]
    C --> D["Identity & Role Verification"]
    D --> E["Tool Registry"]
    E --> F["Authorization & Policy Checks"]
    F --> G["Read Operations"]
    F --> H["State-changing Operations"]
    G --> I["Data Projection"]
    H --> J["Action Log · JSONL"]
    J --> K["In-memory State"]
    I --> L["Structured Tool Response"]
    K --> L
    L --> A
```

## Available Tools

The service exposes eight deterministic tools through a centralized registry.

| Tool | Description |
|---|---|
| `list_students` | Lists students accessible to the caller. |
| `get_roadmap` | Retrieves a student's roadmap and milestones. |
| `list_sessions` | Retrieves past and upcoming sessions. |
| `get_progress` | Retrieves progress records with optional date filters. |
| `search_faqs` | Searches FAQs according to caller visibility. |
| `reschedule_session` | Reschedules an eligible session after policy checks. |
| `escalate_to_coach` | Records an escalation for the assigned coach. |
| `log_feedback` | Records feedback associated with a student. |

Tool descriptions and JSON input schemas are exposed through `GET /tools`, allowing an AI model to discover the available operations and their expected arguments.

## Engineering Approach

### 1. Identity and relationship-based authorization

Authorization is enforced in application code rather than delegated to the AI model.

- **Teens:** Can access their own student records.
- **Parents:** Can access only their linked children.
- **Coaches:** Can access only their assigned students.

Caller identity is verified against the corresponding dataset. Student-scoped operations independently enforce relationship-based access checks before retrieving or modifying protected records.

### 2. Data isolation and privacy

Tool responses use explicit data projections rather than returning raw dataset objects.

Sensitive fields are excluded from responses, including student contact details, internal session notes, mentor identifiers, and internal progress metadata.

Internal-only FAQs are restricted to authorized coach callers.

The implementation also accounts for untrusted text embedded in operational records, including prompt-injection-like content.

### 3. Validation and tool discovery

Zod schemas validate request envelopes and individual tool arguments.

Strict validation rejects unexpected fields and malformed inputs. The JSON schemas exposed through `GET /tools` are generated from the same validation definitions, keeping model-facing contracts aligned with runtime behavior.

### 4. Deterministic data handling

The supplied datasets contain inconsistencies that require normalization without modifying the original files.

The implementation handles:

- Whitespace and case inconsistencies in student names and identifiers.
- Mixed progress date formats.
- Duplicate session records.
- Missing roadmap references.
- Stale session statuses.
- Timezone-aware session comparisons.
- Superseded FAQ entries.

All time-dependent decisions use the reference timestamp in `meta.json`, rather than the machine clock.

### 5. Persistent and auditable actions

Three operations modify application state:

- `reschedule_session`
- `escalate_to_coach`
- `log_feedback`

Successful actions are appended to `actions_log.jsonl`. An in-process asynchronous mutex serializes action writes, and the application replays the action log during startup to restore state.

`POST /reset` restores the original dataset state and clears the action log.

## Technology Stack

| Component | Technology |
|---|---|
| Runtime | Node.js |
| Language | JavaScript (ES Modules) |
| HTTP framework | Express.js |
| Validation | Zod |
| Testing | Vitest |
| API testing | Supertest |
| Persistence | JSON / JSONL |
| Architecture | Modular service and tool registry |

## Project Structure

```text
.
├── data/
│   ├── students.json
│   ├── parents.json
│   ├── coaches.json
│   ├── roadmaps.json
│   ├── sessions.json
│   ├── progress_logs.json
│   ├── faqs.json
│   ├── meta.json
│   └── sample_calls.json
│
├── src/
│   ├── routes/
│   ├── schemas/
│   ├── services/
│   ├── tools/
│   ├── utils/
│   ├── app.js
│   └── server.js
│
├── tests/
├── actions_log.jsonl          # Created at runtime
├── ASSIGNMENT.md
├── DATA_NOTES.md
├── IMPLEMENTATION_PLAN.md
├── package.json
├── vitest.config.js
└── README.md
```

## API Reference

The service exposes three HTTP endpoints.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/tools` | Discover available tools and input schemas. |
| `POST` | `/tools/:tool_name` | Execute a registered tool. |
| `POST` | `/reset` | Restore initial data and clear action history. |

### Tool discovery

```bash
curl http://localhost:3000/tools
```

Returns the registered tools with their descriptions and JSON input schemas.

### Execute a tool

```bash
curl -X POST http://localhost:3000/tools/list_students \
  -H "Content-Type: application/json" \
  -d '{
    "caller_id": "P014",
    "role": "parent",
    "args": {}
  }'
```

Successful response:

```json
{
  "ok": true,
  "data": {}
}
```

Error response:

```json
{
  "ok": false,
  "error": {
    "code": "forbidden",
    "message": "Access denied."
  }
}
```

Supported error codes include `forbidden`, `not_found`, `invalid_request`, and `needs_clarification`.

### Reset application state

```bash
curl -X POST http://localhost:3000/reset
```

Restores the original dataset state and clears recorded actions.

## Getting Started

### Prerequisites

- Node.js LTS
- npm

### Installation

```bash
git clone https://github.com/YasodharGubba05/Alcovia-Take-Home-Assignment.git
cd Alcovia-Take-Home-Assignment
npm install
```

### Run the service

```bash
npm start
```

The server starts at:

`http://localhost:3000`

### Run tests

```bash
npm test
```

The test suite uses Vitest and Supertest to verify tool behavior, authorization, data handling, API contracts, and state-changing operations.

## Design Considerations

| Decision | Rationale |
|---|---|
| In-memory state with JSONL replay | Provides lightweight persistence without requiring an external database. |
| Centralized authorization | Keeps access-control rules consistent across tools. |
| Strict schemas | Prevents unexpected arguments from reaching business logic. |
| Explicit response projections | Minimizes exposure of internal and sensitive fields. |
| Reference-time handling | Ensures deterministic behavior independent of the machine clock. |
| Serialized action writes | Prevents concurrent operations from corrupting the action log. |

The implementation is designed for the assignment's single-process evaluation environment. Multi-instance state synchronization and distributed persistence are intentionally outside its scope.

---

**Supporting documentation**

- [Dataset Investigation](DATA_NOTES.md)
- [Implementation Plan and Authorization Matrix](IMPLEMENTATION_PLAN.md)
