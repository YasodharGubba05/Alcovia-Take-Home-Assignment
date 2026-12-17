# Alcovia AI Assistant — Backend Tool Layer

A deterministic HTTP tool service connecting Alcovia's AI assistant to internal program data for teens, parents, and coaches across eight tools. Every request is schema-validated, authorized in code against caller relationships, and evaluated against `data/meta.json` (`now = 2026-12-21T10:00:00+05:30`).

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

| Tool | Description |
|---|---|
| `list_students` | Lists students accessible to the caller (optional `name` filter). |
| `get_roadmap` | Retrieves goals and milestones for an authorized student. |
| `list_sessions` | Lists `upcoming`, `past`, or all sessions sorted earliest-first. |
| `get_progress` | Retrieves dated progress logs with optional inclusive `from`/`to` dates. |
| `search_faqs` | Searches FAQs scoped by role visibility with recency priority. |
| `reschedule_session` | Moves an eligible scheduled session after notice/break/limit checks. |
| `escalate_to_coach` | Records an escalation task (`T-XXXX`) for the student's coach. |
| `log_feedback` | Records student-scoped feedback (`FB-XXXX`) in the action log. |

## Engineering Approach & Decisions

- **Identity & Relationship Authorization:** `caller_id` must match the declared `role` (`teen` → `students.json`, `parent` → `parents.json`, `coach` → `coaches.json`; mismatches return `403 forbidden`). Student-scoped tools enforce `assertCanAccessStudent` (`teen` = self; `parent` = linked `student_ids`; `coach` = assigned `student_id`) before reading or mutating records.
- **Data Isolation & Prompt-Injection Defense:** Responses project explicit contract fields—stripping student `phone`/`parent_ids`, progress `logged_by`, and session `mentor_id`/`internal_note` (neutralizing `S010` prompt-injection text and protecting `S012` private counselor notes). `audience: "internal"` FAQs (`F020`, `F021`) are restricted to `coach` callers.
- **Validation & Discovery Parity:** Envelope and tool inputs use Zod `.strict()` schemas (`additionalProperties: false`); `GET /tools` exports `input_schema` directly via `z.toJSONSchema()`.
- **Inconsistent Dataset Normalization:** Original `data/*.json` files remain untouched. On load, `S057` duplicates are deduplicated, `L010` (`st003`) and `DD/MM/YYYY` progress dates (`L006`, `L023`, `L042`) are normalized, `ST011` (`" aarav khanna"`) matches case-insensitively, `S007` (`Z` UTC) and `S008` are compared by epoch ms, stale `S006` (`scheduled` in past) classifies as `past`, cancelled `S009` is excluded from `upcoming`/`past`, `ST015` missing roadmap returns `404 not_found` only after auth, and newer FAQs (`F017`, `F018`) outrank superseded entries (`F002`, `F003`).
- **Action Persistence & Trade-offs:** State-changing tools append to `actions_log.jsonl` under an async promise mutex before mutating memory (preventing partial writes and concurrency races) and replay on startup. `reschedule_session` enforces `F017` (≥12h notice, ≤3/month), blocks `Dec 30`–`Jan 3` IST winter break (`F016`), defaults offset-free datetimes to `+05:30`, and returns `needs_clarification` on date-only inputs. In-memory state + JSONL replay keeps setup zero-infra for single-process evaluation, trading off multi-instance sync. Unknown IDs (`ST999`) return `404 not_found`, while existing unlinked records return `403 forbidden`.

## Project Structure & Stack

**Stack:** Node.js LTS (ES Modules), Express 5, Zod 4, Vitest, Supertest, JSON/JSONL.

```text
src/ (app.js, server.js, routes/, schemas/, services/, tools/, utils/) · data/ · tests/ · DATA_NOTES.md · IMPLEMENTATION_PLAN.md
```

## API Reference

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/tools` | Returns tool names, model-oriented descriptions, and JSON input schemas. |
| `POST` | `/tools/:tool_name` | Executes a tool (`forbidden`, `not_found`, `invalid_request`, `needs_clarification`). |
| `POST` | `/reset` | Restores seed datasets from `data/*.json` and clears `actions_log.jsonl`. |

```bash
curl -s http://localhost:3000/tools
curl -s -X POST http://localhost:3000/tools/list_students -H "Content-Type: application/json" \
  -d '{"caller_id":"P014","role":"parent","args":{}}'
# -> {"ok":true,"data":{"students":[{"student_id":"ST014","name":"Kiara D'Souza","grade":9,"coach_id":"C02","status":"active"}]}}
curl -s -X POST http://localhost:3000/reset
```

## Setup & Testing

```bash
git clone https://github.com/YasodharGubba05/Alcovia-Take-Home-Assignment.git
cd Alcovia-Take-Home-Assignment
npm ci      # or npm install
npm start   # Starts HTTP server at http://localhost:3000
npm test    # Runs Vitest + Supertest suites
```

Supporting docs: [Dataset Investigation](DATA_NOTES.md) · [Implementation Plan and Authorization Matrix](IMPLEMENTATION_PLAN.md)
