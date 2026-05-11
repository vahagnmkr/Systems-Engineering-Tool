# OPENCLAW_PROJECT_CONTEXT.md

## 1) Project overview
- **Project:** `se-platform`
- **What it is:** A systems engineering workspace built with OpenClaw-oriented runtime patterns for managing projects, requirements, architecture, verification, risks, SEMP work, and AI-assisted analysis/drafting.
- **Who it is for:** Systems engineers and technical teams who need requirement analysis, traceability, architecture/verification support, and document-guided drafting in domain-specific contexts.
- **Main product goal:** Help users create, analyze, improve, and operationalize engineering requirements and related systems-engineering artifacts with practical AI assistance while preserving engineering rigor.

## 2) Current architecture
- **Monorepo structure**
  - `apps/web` — Next.js web app and API routes.
  - `apps/agent-runtime` — runtime/orchestrator for AI analysis jobs and related background logic.
  - `packages/database` — Prisma schema, migrations, generated client.
  - `packages/shared-types` — shared API/result typing.
  - `packages/config` — shared config package.
  - `docs/requirements-analysis` — requirement-analysis canon/contracts/guidance.
  - `docs/semp` — SEMP-specific product/design docs.
- **Frontend/backend split**
  - Web UI and HTTP API live in `apps/web`.
  - Background AI analysis/orchestration lives in `apps/agent-runtime`.
  - Web routes queue or request work through runtime-facing helpers such as `apps/web/lib/server/requirement-analysis-runtime.ts`.
- **Discoverable commands**
  - Root:
    - `corepack pnpm dev`
    - `corepack pnpm build`
    - `corepack pnpm typecheck`
    - `corepack pnpm test`
  - Web:
    - `corepack pnpm --filter @se-platform/web dev`
    - `corepack pnpm --filter @se-platform/web build`
    - `corepack pnpm --filter @se-platform/web typecheck`
  - Agent runtime:
    - `corepack pnpm --filter @se-platform/agent-runtime dev`
    - `corepack pnpm --filter @se-platform/agent-runtime build`
    - `corepack pnpm --filter @se-platform/agent-runtime typecheck`
  - Database:
    - `corepack pnpm --filter @se-platform/database generate`
    - migrations exist under `packages/database/prisma/migrations`
- **Data/storage assumptions**
  - PostgreSQL via Prisma (`packages/database/prisma/schema.prisma`).
  - `pgvector` extension is configured in Prisma datasource.
  - Core data includes workspaces, projects, requirements, requirement revisions, project events, analysis jobs, documents, document chunks, architecture, verification, risks, and SEMP entities.
  - Requirement Builder adds source sets, source-set-to-document links, and persisted builder drafts with provenance JSON.
  - Document extraction/chunking is stored in `documents` + `document_chunks`; builder upload flow can extract text from text-like files plus PDF/DOCX.

## 3) Current requirements analyzer behavior
- **How requirements are entered/uploaded**
  - Single requirement creation through `POST /api/v1/projects/[projectId]/requirements`.
  - Bulk import through `POST /api/v1/projects/[projectId]/requirements/import`.
  - Import route can queue analysis automatically (`runAnalysis` defaults to true).
  - A separate Requirement Builder page now supports document-guided draft generation and accepting drafts into the real requirements store.
- **How analysis is performed**
  - Web API queues reanalysis through runtime helpers in `apps/web/lib/server/requirement-analysis-runtime.ts`.
  - Runtime/orchestrator logic lives under `apps/agent-runtime/src/orchestrator` and `apps/agent-runtime/src/agents/requirements`.
  - Analyzer behavior is grounded by docs in `docs/requirements-analysis`, especially `CANON.md`, `OUTPUT_CONTRACT.md`, and `VERIFICATION_GUIDANCE.md`.
- **Current scoring approach**
  - Structured compact scoring exists for:
    - `clear`
    - `unambiguous`
    - `complete`
    - `verifiable`
    - `correct_structure`
  - Shared parsing/sanitization for analysis payloads is in `apps/web/lib/server/requirement-analysis-shared.ts`.
  - Requirement-set-level signals also exist for duplicates, contradictions, and verification gaps.
- **Current rewrite approach**
  - Preferred rewrite target is canonical `The system shall ...` form.
  - Rewrites should preserve source intent, avoid invented facts, and use placeholders when needed.
  - Output contract distinguishes between a final rewrite and a template-with-placeholders approach.
- **Known requirement-quality concepts being used**
  - Necessary
  - Appropriate
  - Unambiguous
  - Complete
  - Singular
  - Feasible
  - Verifiable
  - Correct
  - Conforming
  - Verification-readiness heuristics are also explicitly documented.

## 4) Product decisions already made
- Fast analyzer target: approximately **1–3 seconds per requirement** where possible.
- Rewrites should use **`The system shall ...`** format.
- Analyzer should use **project metadata and domain/industry context**.
- User/project setup should collect required **domain information**.
- Example domains include **aerospace, medical, dental, etc.**
- Domain should **shape analyzer behavior** instead of falling back to generic templates.

## 5) Planned improvements
- Add/expand required project setup questions.
- Use project **name, goal, objective, industry/domain, system type, and target users** as analyzer context.
- Improve rewrite quality so suggestions are **domain-aware and technically useful**.
- Keep scoring **simple and useful**, not overcomplicated.
- Improve UI/UX and tradeoff clarity across requirement entry, analysis, and drafting.
- Continue improving Requirement Builder UX, but preserve real backend behavior before further visual redesign.

## 6) Important files to inspect in future work
- `package.json` — root scripts and workspace structure.
- `apps/web/package.json` — web build/test/typecheck commands.
- `apps/agent-runtime/package.json` — runtime build/dev/eval commands.
- `packages/database/prisma/schema.prisma` — source of truth for data model.
- `apps/web/lib/api/projects.ts` — project setup schema including domain/system/standards fields.
- `apps/web/components/modules/project-form.tsx` — current project setup UI.
- `apps/web/app/api/v1/projects/[projectId]/requirements/route.ts` — requirement CRUD/listing serialization and set-level signals.
- `apps/web/app/api/v1/projects/[projectId]/requirements/import/route.ts` — import flow and batch reanalysis queueing.
- `apps/web/app/api/v1/projects/[projectId]/requirements/[reqId]/reanalyze/route.ts` — single-item reanalysis trigger.
- `apps/web/lib/server/requirement-analysis-runtime.ts` — bridge from web app to runtime queue/orchestrator.
- `apps/web/lib/server/requirement-analysis-shared.ts` — compact analysis parsing/sanitization helpers.
- `docs/requirements-analysis/CANON.md` — requirement-quality source-of-truth guidance.
- `docs/requirements-analysis/OUTPUT_CONTRACT.md` — analyzer output expectations and rewrite discipline.
- `docs/requirements-analysis/VERIFICATION_GUIDANCE.md` — verification-intent heuristics.
- `apps/agent-runtime/src/orchestrator/requirement-analyzer.ts` — likely core runtime analysis orchestration.
- `apps/agent-runtime/src/context/project-context.ts` — likely project metadata/context assembly for runtime analysis.
- `apps/web/components/modules/requirement-builder-shell.tsx` — current document-guided drafting UI.
- `apps/web/lib/server/requirement-builder.ts` — Requirement Builder backend logic, extraction, provenance, accept flow.
- `apps/web/lib/server/requirement-builder-extract.py` — PDF/DOCX extraction helper.
- `apps/web/components/modules/semp-shell.tsx` — current SEMP guided-builder UI area.

## 7) Known risks and constraints
- Do **not** leak API keys, OAuth tokens, or secrets.
- Do **not** move `/data/.openclaw/workspace/se-platform` unless explicitly approved.
- Avoid huge rewrites without a plan.
- Preserve working behavior before redesigning.
- Prisma migrations must be applied when new DB-backed features land; rebuild alone is not enough.
- Requirement Builder recently gained real DB-backed source sets/drafts/provenance; runtime failures can occur if migrations are missing.
- Requirement Builder UI had several redesign/theme passes; future work should verify real rendered output, not only code/build success.

## 8) Future agent instructions
- A future dedicated agent named **`se-platform`** should read this file first.
- Main agent should still orchestrate high-level direction and prioritization.
- Coding agent or `se-platform` agent can implement changes depending on final agent setup.
- Always verify with available build/test/typecheck commands before claiming success.
- Prefer targeted inspection over broad scanning.
- For analyzer changes, inspect both:
  - product guidance/docs (`docs/requirements-analysis/*`)
  - actual runtime/web integration code
- Do not trust UI-only changes or delegated “done” messages without direct verification.

**Last updated:** 2026-04-27 — intended as a durable handoff file for future agent migration and continuity.
