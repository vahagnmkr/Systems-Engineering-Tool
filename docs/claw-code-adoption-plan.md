# SE Platform — Formal Claw-Code Adoption Implementation Plan

Status: Approved for execution
Owner: Apex
Execution mode: implement continuously without waiting for further approval
Model policy: use OpenAI GPT models through Codex OAuth, not Claude-specific agent flows
Source references:
- `knowledge/claw-code-repo.md`
- `docs/requirements-analysis/*`
- user findings file `claw_code_reference---0a3cd969-cae9-47e0-bdcf-2583ff322e97.txt`

## 1. Objective

Adopt the highest-value architectural patterns learned from claw-code into SE Platform, in ordered phases, while explicitly excluding sandboxing work.

The goal is not codebase imitation. The goal is to improve SE Platform in the places where claw-code has better runtime discipline, extensibility, observability, and context handling.

## 2. Mandatory constraints

1. Implement all tiers and phases below, in order, except sandboxing.
2. Do not switch to Claude-agent-specific architecture. Where prior references imply Claude-style agents, route implementation through OpenAI GPT models using Codex OAuth.
3. Do not deviate from this plan unless a blocking technical issue requires a documented amendment in this file.
4. Prefer typed contracts, explicit events, and auditability over implicit behavior.
5. Maintain backwards compatibility where reasonable, but do not preserve weak architecture when it conflicts with this plan.

## 3. Priority summary

### Tier 1 — must land first
1. Runtime loop discipline and structured action execution
2. Structured runtime event model and event streaming
3. Typed action/tool registry with permissions and metadata
4. Pre/post execution hooks
5. Dynamic project context injection

### Tier 2 — land next
6. Project/session compaction memory
7. Usage and cost telemetry
8. Headless runtime/service boundary with event-oriented communication
9. MCP/plugin transport abstraction

### Tier 3 — land after Tier 2
10. Hierarchical configuration management improvements
11. OAuth/provider lifecycle hardening and token refresh ergonomics
12. LSP-inspired project diagnostics/context enrichment where relevant

### Explicit exclusion
- Sandboxing and hermetic namespace isolation are excluded from this adoption program.

## 4. Architecture target state

SE Platform will move toward this structure:

- `apps/agent-runtime/`
  - owns action execution, orchestration, hook application, event emission, project-context assembly, compaction, usage accounting, and provider invocation
- `apps/web/`
  - owns authenticated HTTP API, project-scoped data access, SSE proxy/subscription endpoints, and UI rendering
- `packages/database/`
  - remains source of truth for persisted jobs, events, analyses, usage snapshots, and compacted project/session memory

The runtime becomes the execution engine. The web app becomes the project-aware interface and orchestration boundary.

## 5. Formal phases

## Phase 1 — Runtime execution foundation

### Goal
Introduce a formal execution model for long-running AI actions, starting with requirement analysis.

### Deliverables
1. Runtime event model
2. Action registry
3. Pre/post execution hooks
4. SSE event streaming for project jobs
5. Requirements UI migration from polling-first to event-first updates

### Phase 1 implementation tasks

#### 1. Runtime event model
Create typed event contracts for execution lifecycle:
- `job.queued`
- `job.started`
- `job.model_selected`
- `job.progress`
- `job.warning`
- `job.failed`
- `job.completed`
- `job.heartbeat`

Each event must include:
- `eventId`
- `timestamp`
- `projectId`
- `jobId`
- `actionType`
- `requirementId` when applicable
- `provider`
- `model`
- `status`
- optional `progress`
- optional `message`
- optional `error`
- optional `usage`

#### 2. Action registry
Create a typed internal registry for runtime actions.
Initial action entries:
- requirement analysis
- requirement reanalysis
- requirement import analysis
- future placeholders for architecture/test/risk generation

Each action definition must include:
- action id
- display label
- input schema
- output schema
- permission scope
- side-effect classification
- hook eligibility
- event emission behavior

#### 3. Execution hooks
Create pre/post execution hooks around action execution.

Pre-hook responsibilities:
- actor/project permission validation
- provider availability checks
- dedupe/concurrency checks
- input contract validation
- project context prefetch metadata

Post-hook responsibilities:
- normalized event/audit emission
- usage/model metadata attachment
- user-safe error normalization
- project-event persistence where needed

#### 4. SSE runtime event streaming
Add runtime SSE streaming endpoint(s) for active project actions.
- runtime emits live events
- web app consumes runtime events and exposes project-scoped UI subscriptions
- polling remains fallback only

#### 5. Requirements module adoption
Update requirements flows to consume streamed runtime events.
User-visible states must include:
- queued
- starting
- analyzing
- waiting on serialized dependency
- failed with explicit error
- completed
- model/provider shown during execution
- progress percent shown continuously

### Phase 1 file targets

#### New runtime files
- `apps/agent-runtime/src/events/types.ts`
- `apps/agent-runtime/src/events/bus.ts`
- `apps/agent-runtime/src/actions/types.ts`
- `apps/agent-runtime/src/actions/registry.ts`
- `apps/agent-runtime/src/actions/requirement-analysis.ts`

#### Existing runtime files to update
- `apps/agent-runtime/src/orchestrator/analysis-jobs.ts`
- `apps/agent-runtime/src/hooks/index.ts`
- `apps/agent-runtime/src/server.ts`
- `apps/agent-runtime/src/orchestrator/health.ts`
- `apps/agent-runtime/src/agents/requirements/index.ts`
- `apps/agent-runtime/src/providers/usage-tracker.ts`

#### Web files to update/add
- `apps/web/lib/server/runtime-health.ts`
- `apps/web/app/api/v1/projects/[projectId]/jobs/route.ts`
- `apps/web/app/api/v1/projects/[projectId]/jobs/stream/route.ts`
- `apps/web/app/(dashboard)/[projectId]/requirements/page.tsx`

## Phase 2 — Context, memory, and usage transparency

### Goal
Improve AI quality and continuity by assembling richer project context and preserving compacted state across long-running work.

### Deliverables
1. Project context assembler
2. Project/session compaction memory
3. Usage and cost telemetry surfaced in runtime and UI

### Phase 2 implementation tasks

#### 1. Project context assembler
Build a reusable context composition layer that assembles:
- project goals/objectives
- relevant requirements
- linked architecture/test/risk records
- recent project events
- uploaded document summaries/chunks
- set-level requirement intelligence

#### 2. Compaction memory
Implement project-aware compact summaries capturing:
- dropped conversation/action history counts
- active TODO/pending work
- key entities/files referenced
- unresolved blockers
- most recent decisions

#### 3. Usage and cost telemetry
Capture and expose:
- provider
- model
- token usage dimensions
- estimated USD cost
- per-action timing
- per-project aggregate snapshots where reasonable

### Phase 2 file targets

#### Existing placeholders to complete
- `apps/agent-runtime/src/memory/compaction/index.ts`
- `apps/agent-runtime/src/memory/project-state/index.ts`

#### New runtime files
- `apps/agent-runtime/src/context/project-context.ts`
- `apps/agent-runtime/src/context/types.ts`

#### Web files to update
- `apps/web/lib/server/analysis-job-serialization.ts`
- requirements and assistant UI surfaces that display action detail, model, and cost

## Phase 3 — Extensibility and service-boundary cleanup

### Goal
Make the runtime cleanly extensible and reduce coupling between the web app and action execution internals.

### Deliverables
1. Plugin/integration abstraction
2. Cleaner runtime/web service boundary
3. Config and provider lifecycle hardening
4. Project diagnostics/context enrichment

### Phase 3 implementation tasks

#### 1. Plugin/integration abstraction
Add an internal transport abstraction suitable for future integrations:
- local stdio/plugin-style tasks
- remote HTTP/SSE integrations
- MCP-compatible adapters where useful

#### 2. Runtime/web boundary cleanup
Move execution-centric logic out of ad hoc web routes and into runtime action handlers.
Web routes should orchestrate and subscribe, not execute core AI workflows directly.

#### 3. Config layering improvements
Support cleaner layered runtime configuration with project-local overrides where appropriate.

#### 4. Provider lifecycle hardening
Improve OpenAI Codex OAuth lifecycle handling and refresh ergonomics, explicitly centered on GPT usage via Codex OAuth.

#### 5. Project diagnostics enrichment
Add LSP-inspired, non-editor-specific diagnostics/context enrichment where useful for engineering artifacts.
Examples:
- requirement consistency diagnostics
- traceability completeness warnings
- cross-module dependency warnings

### Phase 3 file targets
- `apps/agent-runtime/src/plugins/*`
- `apps/agent-runtime/src/config/*`
- `apps/agent-runtime/src/providers/openai/*`
- runtime/web boundary routes that still directly own execution logic

## 6. Execution order

Implementation will proceed strictly in this order:
1. Write this plan file
2. Implement all of Phase 1
3. Verify Phase 1
4. Implement all of Phase 2
5. Verify Phase 2
6. Implement all of Phase 3 except sandboxing
7. Verify Phase 3

No unrelated feature work should be introduced while this roadmap is in progress.

## 7. Verification requirements

After each phase:
- run typecheck for affected packages
- run any available tests
- manually verify changed UI flows where runtime access is available
- record deviations/blockers by amending this document

## 8. Plan amendment rule

If a blocker requires a plan adjustment:
1. document the blocker here
2. document the change in execution order or scope here
3. continue implementation only after the amendment is written

## 9. Approved plan amendments

None yet.
