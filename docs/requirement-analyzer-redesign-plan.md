# Requirement Analyzer Redesign Plan

Status: Approved execution baseline
Owner: Apex
Primary model for implementation orchestration: GPT 5.4
Implementation goal: rebuild requirement analysis into a fast, trusted, compact, production-ready analyzer aligned with the accepted redesign direction.

## Purpose

This document is the single working source of truth for the requirement analyzer redesign.

Use it to:
- keep implementation aligned to the approved product goal
- prevent drift back into the old verbose analyzer architecture
- validate backend, API, UI, testing, and performance decisions
- check whether new changes improve trust, latency, and usability

If implementation decisions conflict with this document, this document wins unless Vahag explicitly changes direction.

---

## Problem Statement

The current requirement analyzer is too slow, too heavy, and too architecturally bloated for interactive use.

Observed live issue:
- a single requirement analysis completed successfully but took about 45.6 seconds
- input tokens were about 10,124
- output tokens were about 1,766
- queue time was negligible, so queueing is not the root cause

Root causes identified:
1. full requirement-analysis prompt was too large
2. five reference markdown documents were embedded into runtime prompt assembly
3. full large JSON schema was enforced for every request
4. dynamic request payload included more context than needed for a single requirement click
5. output was too verbose for interactive UI use
6. runtime path used a heavyweight Codex app-server flow per analysis
7. fallback behavior introduced noise without providing reliable recovery

Conclusion:
- current architecture is fundamentally misfit for 1 to 3 second interactive analysis
- this must be redesigned, not micro-optimized

---

## Product Goal

Users write or upload requirements into the app.
The app analyzes each requirement, scores its quality, explains the main problems, and suggests a rewrite that the user can accept to replace the original.

The analyzer must be:
- trusted
- conservative
- standards-aligned
- fast enough for interactive use
- compact in runtime design
- clear in UI presentation

---

## Standards Alignment

The analyzer should remain broadly aligned with mainstream systems engineering requirement-writing guidance consistent with:
- INCOSE Systems Engineering Handbook v4.0
- ISO/IEC/IEEE 15288
- ISO/IEC/IEEE 29148

Important honesty rule:
- do not claim those standards explicitly require the exact wording "The system shall ..." in every case
- treat "The system shall ..." as a local product-enforced house style
- treat broader requirement-quality rules as standards-aligned

---

## Hard Local Policy

Every accepted requirement rewrite must use this exact canonical style:

> The system shall ...

This is mandatory local policy for this product.

Apply it as follows:
- penalize non-conforming requirement phrasing under the visible metric model
- always return accepted rewrites using "The system shall ..."
- if multiple independent obligations exist, each split rewrite must begin with "The system shall ..."
- if source text is informal or weak, still rewrite into the canonical style without inventing missing engineering content

---

## Non-Negotiable Design Constraints

1. Build one single specialized analyzer
2. Use exactly one model request per analyzed requirement
3. Do not embed large standards or reference bundles into every runtime request
4. Do not create a separate fast analyzer and deep analyzer as separate product contracts
5. Do not reintroduce hidden detailed scoring systems behind the visible metrics
6. Do not generate long mentor-essay responses
7. Do not include broad project event history, large context blobs, or traceability graphs in the per-click critical path for single requirement analysis
8. Do not invent thresholds, units, hazards, interfaces, conditions, modes, or tolerances
9. Do not overstate certainty when source text is underspecified
10. Keep accepted rewrites conservative and intent-preserving

Clarification:
- one analyzer means one product contract, one schema family, one scoring model, and one user-facing analysis behavior
- internal runtime optimization is allowed as long as it does not split the analyzer into separate product behaviors

---

## Performance Goal

Primary target:
- 1 to 3 seconds for most single-requirement analyses

Performance interpretation for implementation:
- optimize for warm-service latency, not cold-boot behavior
- one click should not spawn a full heavyweight cold analyzer path if that can be avoided
- runtime should be designed to stay warm server-side

Benchmark targets:
- median latency target: <= 2.0s on warm runtime
- p95 latency target: <= 3.5s on warm runtime
- track input tokens and output tokens for every benchmark scenario

Important note:
- warm runtime support is part of the architecture requirement
- frontend should trigger analyzer warmup when the Requirements section opens
- warm state must live server-side, not in the browser

---

## Approved Analyzer Model

The redesign will use one specialized analyzer that is efficient because it is lean, not because it is shallow.

Depth will come from:
- one compact standards-aligned instruction set
- one compact structured output
- one direct analysis pass
- conservative rewrite logic
- simple transparent scoring

Depth will not come from:
- giant prompts
- large embedded standards documents at runtime
- giant schemas described in prose
- verbose essay outputs
- layered hidden quality systems
- broad per-click project context payloads

---

## Visible Quality Metrics

Use exactly these 4 visible quality metrics and no others:

1. Clear
Definition:
The requirement is understandable, precise, and unambiguous.

2. Complete
Definition:
The requirement includes enough information to understand the obligation properly.

3. Verifiable
Definition:
The requirement supports objective verification with measurable or observable pass/fail criteria.

4. Correct Structure
Definition:
The requirement is expressed as a formal system requirement with appropriate requirement phrasing, singular obligation where possible, minimal unnecessary implementation bias, and conformance to the product house style for accepted rewrites: "The system shall ..."

---

## Total Score Formula

Expose one total comprehensive score from 0 to 100.

Visible metric weights:
- clear = 30
- complete = 25
- verifiable = 30
- correct_structure = 15

Exact formula:

```text
overall_score = round(
  clear * 0.30 +
  complete * 0.25 +
  verifiable * 0.30 +
  correct_structure * 0.15
)
```

Rules:
- overall_score must be calculated directly from those 4 visible quality metrics only
- do not use hidden subscores
- do not use hidden dimensions
- do not use a second internal scoring model for the displayed score
- the 4 metric scores must fully explain the total score

---

## Compact Response Schema

This is the approved redesign schema.

```ts
{
  analysis_version: string,
  overall_score: number,
  confidence: "low" | "medium" | "high",
  quality_metrics: {
    clear: number,
    complete: number,
    verifiable: number,
    correct_structure: number
  },
  top_issues: [
    {
      code: string,
      severity: "low" | "medium" | "high",
      quote: string,
      message: string,
      metric: "clear" | "complete" | "verifiable" | "correct_structure"
    }
  ],
  rewrite_type: "final_rewrite" | "template_with_placeholders" | "split_rewrites",
  suggested_rewrite: string | string[],
  short_explanation: string,
  needs_user_inputs: string[]
}
```

Schema notes:
- `analysis_version` exists for regression tracking, migrations, and benchmark comparability
- no legacy fields should survive if not needed by this schema
- keep the output compact and UI-ready
- do not include long essays or deeply nested hidden analysis structures

---

## Trust and Rewrite Rules

The analyzer must:
- preserve engineering intent and subject matter
- preserve requirement level unless the source clearly is not a valid requirement
- prefer placeholders over fabricated precision
- lower confidence when key information is missing
- avoid overstating completeness or verifiability

If the source contains enough bounded information:
- return `final_rewrite`

If key information is missing:
- return `template_with_placeholders`
- clearly surface `needs_user_inputs`

If multiple independent obligations exist:
- return `split_rewrites`
- each rewrite must begin with `The system shall ...`

If the source is not truly a proper system requirement:
- say so briefly in `short_explanation`
- still return the safest requirement-form rewrite pattern supported by the text if appropriate
- do not pretend the statement is complete if it is not salvageable as written

---

## Runtime Prompt Strategy

The runtime prompt must be short, stable, and reusable.

Prompt design rules:
- keep the system prompt compact
- append only small dynamic content at runtime
- dynamic content should be limited to the requirement text and tiny local settings
- do not pass large standards text at runtime
- do not pass giant context blobs at runtime
- do not describe giant schemas in prose when structured outputs can enforce them directly

Approved dynamic request content for single requirement analysis:
- requirement text
- small local house-style settings if needed
- optional tiny local hints only if they materially affect rewrite safety

Explicitly excluded from single-click critical path unless later proven necessary:
- full project history
- recent events
- traceability graph payloads
- architecture graph payloads
- long project context summaries
- large reference docs

---

## Warm Runtime Strategy

To reduce per-click overhead, the analyzer must support server-side warm runtime behavior.

Approved approach:
- when the Requirements section opens, frontend triggers a lightweight analyzer warmup call
- backend ensures the analyzer runtime is live and authenticated
- analyze requests reuse the already-running specialized analyzer runtime
- warm state lives server-side

Important implementation rule:
- keep the runtime process warm, not cross-contaminated
- do not blindly accumulate prior requirement content into a single growing conversation context
- reuse expensive runtime initialization, auth, and stable prompt assets
- isolate per-requirement analysis content to avoid token creep and cross-requirement contamination

---

## Backend Architecture Direction

Replace the current requirement-analysis runtime path with a new specialized requirement-analysis service.

Target backend design:
1. dedicated analyzer module/service
2. compact stable system prompt
3. compact structured output schema
4. one request per requirement
5. single direct scoring path using the 4 visible metrics
6. warm runtime manager
7. benchmark harness
8. golden regression dataset
9. clean persistence matching the compact schema
10. migration path removing old analyzer logic

### Backend anti-patterns to avoid
- generic heavy agent-job orchestration in the per-click critical path
- giant prompt assembly from many markdown sources at runtime
- large nested response contracts
- hidden detailed score systems that are not exposed in UI
- retry/fallback complexity in the interactive path that increases latency and confusion

---

## API Contract Direction

The API must align to the compact schema and updated UI.

Target behavior:
- single analyze endpoint returns compact analysis payload
- rewrite acceptance endpoint supports explicit replacement workflow
- split rewrite results support one-or-all acceptance behavior
- previous analysis remains visible during re-analysis until the new result arrives
- failure responses should be compact and understandable

Potential endpoint shape direction:
- `POST /api/v1/projects/:projectId/requirements/:reqId/analyze`
- `POST /api/v1/projects/:projectId/requirements/:reqId/accept-rewrite`
- optional `POST /api/v1/analyzer/warm`

Exact final route naming can vary, but contract behavior must stay aligned to this doc.

---

## UI Redesign Direction

The requirement analyzer UI should become cleaner, more professional, and more systems-engineering-oriented.

UI goals:
- optimized for desktop
- fast to scan
- low clutter
- clear separation between original requirement, analysis, and rewrite
- easy trust evaluation
- easy accept/replace workflow
- bulk-ready component structure for later expansion

### Required UI sections
1. Original requirement
2. Overall score
3. Confidence
4. Rewrite type
5. Suggested rewrite
6. Quality metrics
7. Top issues
8. Missing information
9. Actions

### UI component map

#### `RequirementAnalysisPanel`
Top-level shell for a single requirement analysis result.
Contains:
- header/status row
- score card
- quality metrics card
- top issues card
- rewrite card
- missing info card
- action row

#### `RequirementAnalysisHeader`
Shows:
- analysis state
- confidence
- rewrite type
- last analyzed timestamp if available
- loading state during re-analyze while preserving prior result

#### `RequirementScoreCard`
Shows:
- original requirement text
- overall score
- compact confidence indicator

#### `RequirementQualityMetrics`
Shows only:
- Clear
- Complete
- Verifiable
- Correct Structure

#### `RequirementTopIssuesList`
Each issue shows:
- severity
- quoted text
- short message
- linked metric

#### `RequirementRewriteCard`
Shows:
- suggested rewrite
- rewrite type
- Accept rewrite button
- Copy rewrite button
- Re-analyze button

Behavior:
- for `final_rewrite`, allow direct accept/replace
- for `template_with_placeholders`, show clear warning that missing fields remain
- for `split_rewrites`, show rewrites separately and support accept one or accept all as candidate requirements

#### `RequirementMissingInputsCard`
Shows:
- `needs_user_inputs`
- only visible when placeholders or missing bounded information exist

#### `RequirementAnalysisLoadingState`
Rules:
- do not blank old result while rerun is happening
- show active loading clearly
- preserve previous analysis until new analysis completes or fails

#### `RequirementAnalysisErrorState`
Shows:
- concise failure text
- retry action
- preserves previous successful result if one exists

---

## UI Copy Rules

Use:
- precise systems-engineering language
- professional, compact wording
- no marketing tone
- no false certainty

Clearly distinguish:
- overall score
- 4 quality metrics
- top issues
- missing information
- rewrite suggestion
- confidence

---

## Implementation Plan

### Phase 1: Design lock
1. finalize this document as the execution baseline
2. replace the external long redesign brief with an internal compact implementation prompt derived from this plan
3. lock the compact runtime schema
4. lock the exact score formula

### Phase 2: Backend redesign
1. create new specialized analyzer service/module
2. build compact stable system prompt
3. implement compact structured output schema
4. implement 4-metric scoring logic only
5. implement compact persistence model and serializer
6. remove legacy requirement-analysis fields and logic from runtime path where no longer needed

### Phase 3: Warm runtime path
1. add analyzer warmup manager
2. add server-side runtime readiness handling
3. trigger warmup from Requirements section open
4. isolate per-requirement requests from accumulated runtime context
5. measure latency improvements on warm runtime

### Phase 4: API cleanup
1. align analyze endpoint to compact schema
2. align rewrite acceptance endpoint to new rewrite types
3. remove legacy API fields no longer required
4. preserve backward compatibility only if needed for safe migration, otherwise remove cleanly

### Phase 5: UI redesign
1. replace old verbose analysis UI
2. implement new compact analysis panel
3. implement quality metrics section
4. implement top issues section
5. implement missing info section
6. implement rewrite acceptance flow
7. implement split rewrite interaction
8. preserve previous result during reanalysis

### Phase 6: Test and benchmark
1. create golden test dataset
2. create regression harness
3. create benchmark harness
4. measure median and p95 latency
5. measure input and output token counts
6. validate trust and rewrite conservatism on weak, vague, and underspecified requirements

### Phase 7: Migration and removal
1. remove old prompt assembly path
2. remove embedded runtime standards bundle path
3. remove old verbose schema and legacy fields
4. remove hidden old score models
5. update docs and internal references

---

## Golden Test Requirements

The test set must include examples of:
- clear and well-formed requirements
- vague requirements
- incomplete requirements
- unverifiable requirements
- implementation-biased requirements
- multi-obligation requirements
- non-requirement statements
- requirements needing placeholders
- requirements that should produce split rewrites

Regression goals:
- stable metric scoring behavior
- stable rewrite-type behavior
- stable `needs_user_inputs`
- no invented engineering values
- no regression into long essay outputs

---

## Benchmark Requirements

Measure at minimum:
- median latency
- p95 latency
- input tokens
- output tokens
- warm runtime vs cold runtime comparison
- single requirement repeated-run stability

Optimization success criteria:
- token count falls dramatically from the old path
- median latency approaches the 1 to 3 second goal
- p95 is visibly improved and operationally acceptable

---

## Migration Rules

During redesign:
- do not preserve legacy fields unless they are required by the new schema
- do not keep old verbose UI sections out of inertia
- do not preserve old hidden analysis dimensions
- do not silently keep old prompt architecture alive behind the new UI

If a legacy field or flow is retained temporarily:
- document why
- document removal plan
- keep it out of the critical path where possible

---

## Tradeoff Summary

Why this redesign is better:
- more trustworthy because it is simpler and easier to inspect
- more transparent because total score comes only from 4 visible metrics
- faster because prompt and output are compact
- more maintainable because the analyzer is specialized instead of generic and bloated
- more usable because the UI becomes compact and action-oriented
- more scalable for later bulk analysis because the single-requirement contract is repeatable and efficient

Main tradeoff:
- the redesign intentionally gives up verbose essay-style analysis in favor of speed, clarity, and trust

That trade is correct for this product.

---

## Implementation Guardrail Checklist

Before merging any requirement-analyzer change, check:

1. Does it improve or preserve trust?
2. Does it keep the canonical rewrite policy intact?
3. Does it use only the 4 visible metrics?
4. Does the displayed total score come only from those metrics?
5. Does it reduce or preserve token budget?
6. Does it reduce or preserve runtime latency?
7. Does it avoid embedding large standards docs at runtime?
8. Does it avoid hidden score systems and verbose essay outputs?
9. Does it improve or preserve UI clarity?
10. Does it move the system toward the 1 to 3 second target instead of away from it?

If the answer is no to any of the above, stop and correct course.

---

## Immediate Next Build Steps

1. derive the final compact implementation prompt from this document
2. define the new compact backend types and API contract
3. replace the current analyzer runtime path with the new specialized service scaffold
4. implement warm runtime manager
5. redesign the frontend requirement-analysis card around the new schema
6. build golden tests and benchmark harness before calling the redesign complete

---

## Final Rule

Do not deviate from this plan by reintroducing:
- giant runtime prompts
- embedded standards bundles per request
- large context blobs in the single-click path
- verbose mentor essays
- hidden score dimensions
- legacy analyzer architecture disguised behind a new UI

This redesign succeeds only if it is both:
- more trustworthy
- materially faster
