# Alcovia AI Assistant — Backend Tool Layer

HTTP tool service bridging Alcovia's AI assistant and internal program data for teens, parents, and coaches. It exposes 8 deterministic tools (`list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `search_faqs`, `reschedule_session`, `escalate_to_coach`, `log_feedback`), tool discovery schemas, and stateful reset/audit persistence.

## Engineering Approach

An AI assistant can be steered by user phrasing or untrusted text inside operational records. This service treats all tool arguments as untrusted input and enforces identity, relationship-scoped authorization, strict schema validation, and program policies in application code before any data is read or mutated.

```
POST /tools/:tool_name
  └─> Request Envelope (Zod) ─> Caller Identity & Role Check ─> Tool Args Schema (Zod, strict)
        └─> Resource Lookup & Relationship Auth (assertCanAccessStudent / FAQ audience)
              └─> Read Projection (strips private fields)  OR  Action Mutex ─> actions_log.jsonl ─> State Update
```

## Architecture

```text
src/
  app.js / server.js              # Express 5 app, JSON syntax error handling, HTTP entry point
  routes/
    tools.routes.js               # GET /tools (discovery), POST /tools/:tool_name (execution)
    reset.routes.js               # POST /reset (restore seed data, clear actions_log.jsonl)
  schemas/
    request.schemas.js            # Envelope schema (caller_id, role, args)
    tool.schemas.js               # Strict Zod schemas + z.toJSONSchema() export for GET /tools
  services/
    authorization.service.js      # Identity verification, student access control, FAQ audience filter
    time.service.js               # meta.json clock source, ISO/DD-MM-YYYY parsing, IST calendar checks
    data.service.js               # Immutable data/*.json seed loader, deduplication, JSONL replay, reset
    actionLog.service.js          # Promise-mutex queue for atomic actions_log.jsonl writes
    faqSearch.service.js          # Deterministic token/phrase scoring with recency priority
  tools/                          # Tool registry (index.js) and 8 isolated tool handlers
tests/                            # 4 Vitest + Supertest suites (32 tests)
```

Supporting engineering docs: [DATA_NOTES.md](DATA_NOTES.md) (dataset audit) and [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) (design & authorization matrix).

## Key Engineering Decisions

- **Role & Relationship Authorization:** `caller_id` is verified against the collection matching `role` (`teen` → `students.json`, `parent` → `parents.json`, `coach` → `coaches.json`); role mismatches return `403 forbidden`. Student-scoped tools enforce `assertCanAccessStudent` (`teen` = self, `parent` = linked `student_ids`, `coach` = assigned `student_id`) prior to reading roadmaps, sessions, or progress.
- **Data Isolation & Injection Defense:** Responses project only contract fields. `list_students` omits `phone` and `parent_ids`; `get_progress` omits `logged_by`; `list_sessions` and `reschedule_session` strip `mentor_id` and `internal_note` (neutralizing `S010` prompt injection and protecting `S012` private counselor notes). `audience: "internal"` FAQs (`F020`, `F021`) are restricted to `coach` callers.
- **Strict Validation & Discovery Parity:** Runtime validation uses Zod `.strict()` schemas, and `GET /tools` generates `input_schema` directly via `z.toJSONSchema()` so model-facing schemas never drift from server validation.
- **Inconsistent Dataset Handling (without modifying `data/`):**
  - `ST011` (`" aarav khanna"`) is matched with `.trim().toLowerCase()`; `L010` (`"st003"`) and `DD/MM/YYYY` progress dates (`L006`, `L023`, `L042`) are normalized on load.
  - `S057` duplicate sessions are deduplicated by `session_id`; `ST015` missing roadmap returns `404 not_found` only after passing authorization.
  - `S007` (`Z` UTC) and `S008` are compared via epoch ms against `meta.json` (`now = 2026-12-21T10:00:00+05:30`); past stale `S006` (`status: "scheduled"`) classifies as `past` and cannot be rescheduled; cancelled `S009` is excluded from `upcoming`/`past`.
  - Newer FAQs `F017` (`2026-09-01`) and `F018` (`2026-07-15`) outrank superseded duplicates `F002` and `F003`.
- **Deterministic Actions & Persistence:** Successful mutations (`reschedule_session`, `escalate_to_coach`, `log_feedback`) append to `actions_log.jsonl` under an in-process async mutex before updating in-memory state, preventing concurrent race conditions and partial writes. Startup replays `actions_log.jsonl`; `POST /reset` restores `data/*.json` seeds and truncates the log.

## API Reference

- **`GET /tools`** — Returns `{ ok: true, data: { tools } }` with name, model-oriented description, and JSON Schema for each tool.
- **`POST /tools/:tool_name`** — Executes a tool; returns `{ ok: true, data }` or `{ ok: false, error: { code, message } }` (`forbidden`, `not_found`, `invalid_request`, `needs_clarification`).
- **`POST /reset`** — Restores initial dataset state and clears `actions_log.jsonl` (`{ ok: true, data: { reset: true } }`).

```bash
curl -s http://localhost:3000/tools

curl -s -X POST http://localhost:3000/tools/reschedule_session \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"P014","role":"parent","args":{"session_id":"S005","new_datetime":"2026-12-28T17:30:00+05:30"}}'

curl -s -X POST http://localhost:3000/reset
```

## Setup & Testing

**Prerequisites:** Node.js LTS (ES Modules; verified on Node v26.8.2).

```bash
npm install
npm start    # Starts HTTP server on http://localhost:3000 (override via PORT)
npm test     # Runs Vitest + Supertest suites (sample calls, auth/IDOR, data anomalies, actions/reset)
```

## Design Considerations & Trade-offs

- **In-memory state + JSONL replay vs. database:** Keeps setup zero-dependency and `/reset` instantaneous for a single-process evaluation service, trading off multi-instance horizontal state sharing.
- **Rescheduling rules:** Enforces the latest FAQ policy (`F017`: ≥12h notice on both current and target times, ≤3 reschedules/month) and blocks the `Dec 30`–`Jan 3` IST winter break (`F016`). Offset-free datetimes default to `Asia/Kolkata` (`+05:30`); date-only inputs return `needs_clarification`.
- **Missing IDs vs. unauthorized IDs:** Unknown IDs (`ST999`) return `404 not_found` rather than `403`, prioritizing clear error semantics while ensuring all existing unlinked records always return `403 forbidden`.
