# Alcovia AI Assistant — Backend Tool Layer

Backend HTTP tool service for Alcovia's AI assistant supporting teens, parents, and coaches across 8 tools (`list_students`, `get_roadmap`, `list_sessions`, `get_progress`, `search_faqs`, `reschedule_session`, `escalate_to_coach`, `log_feedback`).

## Tech Stack & Prerequisites

- **Runtime:** Node.js LTS (tested on v26.8.2, ES Modules)
- **Framework & Validation:** Express 5, Zod 4 (with JSON Schema generation)
- **Testing:** Vitest, Supertest

## Setup, Run & Test

```bash
npm install
npm start        # Starts server on http://localhost:3000 (override with PORT)
npm test         # Runs all 32 unit/integration tests
```

### API Examples

```bash
# Discover tools and JSON schemas
curl http://localhost:3000/tools

# Call a tool
curl -X POST http://localhost:3000/tools/list_sessions \
  -H "Content-Type: application/json" \
  -d '{"caller_id":"ST001","role":"teen","args":{"student_id":"ST001","status":"upcoming"}}'

# Restore seed dataset and clear actions_log.jsonl
curl -X POST http://localhost:3000/reset
```

## Architecture

- `src/app.js`, `src/server.js`: Express app, JSON body error handling, server entry point.
- `src/routes/`: `tools.routes.js` (`GET /tools`, `POST /tools/:tool_name`) and `reset.routes.js` (`POST /reset`).
- `src/schemas/`: Strict Zod envelope (`caller_id`, `role`, `args`) and per-tool argument schemas (`additionalProperties: false`) exported via `z.toJSONSchema()` for `GET /tools`.
- `src/services/`:
  - `authorization.service.js`: Caller identity/role verification and student-relationship enforcement.
  - `time.service.js`: Uses `data/meta.json` (`now = 2026-12-21T10:00:00+05:30`) exclusively; never reads system clock.
  - `data.service.js` & `actionLog.service.js`: Loads `data/*.json` as immutable seeds, replays/appends `actions_log.jsonl` under an async mutex, and supports idempotent `/reset`.
  - `faqSearch.service.js`: Role-scoped deterministic keyword/phrase ranking with recency priority.
- `src/tools/`: Tool registry and handlers for all 8 tools.

## Authorization & Privacy Model

1. **Identity check:** `caller_id` must exist in the dataset matching the declared `role` (`teen` → `students.json`, `parent` → `parents.json`, `coach` → `coaches.json`); mismatches return `403 forbidden`.
2. **Student access:** Every student-scoped tool calls `assertCanAccessStudent` before reading or mutating sub-resources (`teen` = self; `parent` = linked `student_ids`; `coach` = assigned `student_id`).
3. **Field minimization & injection defense:** `list_students` omits `phone`/`parent_ids`; `get_progress` omits `logged_by`; `list_sessions` and `reschedule_session` strip `mentor_id` and `internal_note` (neutralizing `S010` prompt injection and protecting `S012` private counselor notes).
4. **FAQ isolation:** `audience: "internal"` FAQs (`F020`, `F021`) are hidden from `teen` and `parent` callers and visible only to `coach`.

## Dataset Findings & Assumptions

- **Messy/ambiguous records preserved & handled:** `ST011` (`" aarav khanna"`) matched case-insensitively with trimming; `ST015` has no roadmap (`404 not_found` only after auth); `ST002` roadmap/progress contradiction preserved without silent edits; `S057` duplicate deduplicated; `S007` (`Z` UTC) and `S008` parsed to epoch ms; stale past `S006` (`status: "scheduled"`) classified as `past` and blocked from rescheduling; cancelled `S009` excluded from `upcoming`/`past`; `progress_logs.json` `DD/MM/YYYY` dates (`L006`, `L023`, `L042`) and lowercase `st003` (`L010`) normalized on read.
- **Policy resolution:** Newer FAQ `F017` (`2026-09-01`: 12h notice, 3 reschedules/month) supersedes `F002` (`2025-08-10`); `F018` (`2026-07-15`) supersedes `F003` (`2025-06-01`). `reschedule_session` enforces ≥12h notice on both existing and target times, blocks Dec 30–Jan 3 IST winter break (`F016`), caps at 3 reschedules/month, and defaults offset-free datetimes to `+05:30` (date-only returns `needs_clarification`).
