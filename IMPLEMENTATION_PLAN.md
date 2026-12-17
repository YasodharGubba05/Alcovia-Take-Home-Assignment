# Implementation Plan

## 1. Architecture
Node.js LTS (ES Modules) + Express.js + Zod (v4, with built-in JSON Schema generation) + Vitest + Supertest.

```
src/
  app.js                      # Express app setup, JSON parsing & error handling
  server.js                   # Entry point listening on PORT (default 3000)
  routes/
    tools.routes.js           # GET /tools, POST /tools/:tool_name
    reset.routes.js           # POST /reset
  services/
    data.service.js           # Immutable seed loading from data/*.json, in-memory store, reset, JSONL replay
    time.service.js           # meta.now source of truth, ISO/DD-MM-YYYY parsing, IST calendar helpers, winter break check
    authorization.service.js  # Caller identity verification, student access control, FAQ audience filtering
    actionLog.service.js      # Serialized async queue appending JSONL records to actions_log.jsonl & clearing on reset
    faqSearch.service.js      # Deterministic scoring (token/phrase match + recency tie-breaker) + audience filter
  tools/
    index.js                  # Tool registry mapping tool names to schema, metadata, and handler
    listStudents.js
    getRoadmap.js
    listSessions.js
    getProgress.js
    searchFaqs.js
    rescheduleSession.js
    escalateToCoach.js
    logFeedback.js
  schemas/
    request.schemas.js        # Envelope validation (caller_id, role, args)
    tool.schemas.js           # Zod argument schemas per tool + JSON Schema export for GET /tools
  utils/
    errors.js                 # AppError with code: forbidden | not_found | invalid_request | needs_clarification
    response.js               # Standard ok / error envelopes
tests/                        # Vitest + Supertest suites covering all categories
```

## 2. Authorization Matrix
1. **Identity verification**:
   - `teen`: `caller_id` must exist in `students.json`.
   - `parent`: `caller_id` must exist in `parents.json`.
   - `coach`: `caller_id` must exist in `coaches.json`.
   - Mismatched or unknown `caller_id` for the declared `role` fails with `forbidden`.
2. **Student access (`assertCanAccessStudent(caller, studentId)`)**:
   - If `studentId` does not exist in `students.json` -> `not_found`.
   - `teen`: `caller.id === student.student_id`.
   - `parent`: `parent.student_ids.includes(student.student_id)` AND `student.parent_ids.includes(caller.id)`.
   - `coach`: `coach.student_ids.includes(student.student_id)` AND `student.coach_id === caller.id`.
   - Failure -> `forbidden` (checked before looking up roadmaps, sessions, or progress logs).
3. **FAQ visibility**:
   - `teen` and `parent`: only `audience === "all"`.
   - `coach`: `audience === "all"` or `"internal"`.

## 3. Validation & Error Handling
- Envelope errors (missing/invalid `caller_id`, `role`, non-object `args`, malformed JSON) -> `invalid_request` (400).
- Unknown `:tool_name` -> `not_found` (404).
- Zod validation failure on tool `args` -> `invalid_request` (400) (or `needs_clarification` when date-only string is passed to `reschedule_session` missing time).
- Business rule errors:
  - Missing student / roadmap / session -> `not_found` (404).
  - Unauthorized caller / student access -> `forbidden` (403).
  - Reschedule policy violations (past/stale/cancelled/completed session, <12h notice, `new_datetime` in past or winter break Dec 30–Jan 3 IST, same datetime as existing, >3 reschedules/month) -> `invalid_request` (400).
  - Missing time component in `new_datetime` -> `needs_clarification` (400).

## 4. Date & Time Handling (`time.service.js`)
- Read `meta.json` (`now: "2026-12-21T10:00:00+05:30"`). Never call `Date.now()` or `new Date()` without arguments.
- Parse ISO-8601 timestamps strictly (validating calendar dates like Feb 30 don't roll over). If a datetime omits timezone offset (`YYYY-MM-DDTHH:mm:ss`), interpret in `Asia/Kolkata` (`+05:30`).
- Support `DD/MM/YYYY` parsing specifically for legacy `progress_logs.json` ingestion, normalizing API responses to `YYYY-MM-DD`.
- Compute IST (`+05:30`) month/day for winter break (`12-30` through `01-03`) and monthly reschedule counts.

## 5. Persistence & Reset
- `data/*.json` files are read-only seeds.
- In-memory state is initialized from `data/*.json` and replays any existing `actions_log.jsonl` on startup.
- `actions_log.jsonl` writes are serialized via an in-process promise mutex; failed operations never write to the log.
- `POST /reset` acquires the write lock, reloads fresh seed data from `data/*.json`, truncates `actions_log.jsonl`, and resets counters (`T-0001`, `FB-0001`).

## 6. Testing Strategy
- Sample call regression tests matching `data/sample_calls.json`.
- Authorization & IDOR tests across all 3 roles and all 8 tools.
- Input validation, malformed JSON, and unknown tool tests.
- Dataset edge cases (`ST011` whitespace/case, `ST015` missing roadmap, `S006` stale scheduled, `S007` UTC `Z` & <12h notice, `S009` cancelled, `S010`/`S012` `internal_note` stripping, `S057` dedup, `L006`/`L023`/`L042` DD/MM/YYYY, `L010` lowercase `st003`, `F017` vs `F002` ranking, `F020`/`F021` internal FAQ isolation).
- Action mutations, persistence across subsequent calls, concurrency, and `POST /reset` verification.
