# SEMP UI Page Design

## Purpose

Design a practical, implementation-oriented SEMP workspace page that improves authoring flow, evidence visibility, review usability, and export confidence without breaking the current data model or Phase 10 MVP scope.

---

## Design goals

1. Make the page feel like a controlled plan workspace, not a generic editor.
2. Put workflow order first: assess readiness → fill missing inputs → generate/edit sections → review findings → export.
3. Make evidence visible enough that users can trust drafts and reviewers can challenge weak claims quickly.
4. Reduce context switching between sections, inputs, artifacts, and review.
5. Preserve the current section/artifact/profile/review model and current API endpoints.
6. Improve export posture by showing whether the document is actually ready for downstream packaging.

---

## Current UX problems in `semp-shell.tsx`

### 1. The page is tab-first instead of workflow-first
- Overview, Sections, Artifacts, Inputs, Review are peers.
- The user has to infer what to do next.
- Export is always present even when the workspace is clearly blocked.

### 2. The main authoring surface is overloaded
- The section editor mixes status control, evidence summary, readiness explanation, generated draft preview, and editing into one long vertical stack.
- Important context is present, but not prioritized.
- The actual authoring decision is unclear: should the user fill inputs, review evidence, edit content, or run generation?

### 3. Evidence mapping is too shallow in the visible UI
- Evidence is shown mainly as pills.
- There is no compact “why this draft is trustworthy / weak” panel.
- Evidence sources do not expose summary, counts, or details in a reviewable structure.

### 4. Review is disconnected from authoring
- Findings are visible in a separate tab only.
- The section editor does not surface section-linked findings inline.
- There is no obvious resolve loop: finding → open section → inspect evidence gap → fix content/input.

### 5. Inputs are useful but disconnected from section outcomes
- Inputs are grouped as long forms, but the payoff is implicit.
- Users can see mapped profiles in the section sidebar, but not which exact missing fields will unlock the section fastest.

### 6. Artifacts are isolated from compliance/review posture
- Structured artifacts are editable, but they do not read like evidence-bearing outputs in the overall SEMP flow.
- There is weak visibility into where an artifact matters, whether it is incomplete, and whether review depends on it.

### 7. Export posture is under-explained
- Export actions exist in the header, but there is no explicit readiness gate or checklist.
- Users can export before they understand what is missing, weak, unreviewed, or still deterministic-only.

### 8. Information hierarchy is too flat
- Metrics, tabs, and editor controls all compete visually.
- There is no strong “mission control” view for what blocks delivery now.

---

## Proposed page architecture

Treat the SEMP page as a **single workspace with mode switching**, not five separate mini-tools.

### Top-level structure
1. **Workspace header**
2. **Progress and action rail**
3. **Primary work area**
4. **Persistent right-side context panel**

### Workspace header
Show:
- document title
- workspace status
- readiness score
- open findings
- last analyzed time
- export readiness state

Primary header actions:
1. **Run analysis** / Refresh analysis
2. **Run review**
3. **Export** (split button or grouped actions)

Recommendation:
- Keep export visible, but downgrade or annotate it when blocking issues remain.
- Add a clear document state badge: `Draft`, `In review`, `Approved`.

### Progress and action rail
Replace the current mental model of tabs-as-equals with workflow stages:
1. **Overview**
2. **Resolve inputs**
3. **Author sections**
4. **Check artifacts**
5. **Review findings**
6. **Export**

These can still map to tabs internally, but the labels and counts should reflect workflow intent.

### Primary work area modes
- **Overview mode**: delivery readiness dashboard
- **Sections mode**: focused authoring studio
- **Inputs mode**: unlock blocked sections quickly
- **Artifacts mode**: maintain matrices/registers tied to sections and compliance
- **Review mode**: triage and close findings
- **Export mode**: readiness checklist + export actions

### Persistent right-side context panel
This is the biggest structural change.

Keep a persistent contextual aside on desktop that changes with the active mode:
- in Sections: evidence, findings, mapped inputs, gaps
- in Inputs: unlocked sections, missing required fields, downstream impact
- in Artifacts: linked sections, matrix health, review dependencies
- in Review: linked section, evidence basis, recommended remediation

This avoids hiding important context behind separate navigation jumps.

---

## Recommended layout / wireframe

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ SEMP Workspace: [Document title]                         [Draft] [92% ready] │
│ Summary / last analyzed / open findings / export posture                     │
│ [Run analysis] [Run review] [Export ▼]                                       │
└──────────────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────────────┐
│ [Overview] [Resolve Inputs] [Author Sections] [Artifacts] [Review] [Export] │
└──────────────────────────────────────────────────────────────────────────────┘

Overview mode
┌──────────────────────────────────────┬───────────────────────────────────────┐
│ Delivery readiness                   │ Review + export posture               │
│ - readiness by state                 │ - open findings by severity           │
│ - sections ready for drafting        │ - sections ready for review           │
│ - blocked sections needing input     │ - export blockers / warnings          │
├──────────────────────────────────────┼───────────────────────────────────────┤
│ Priority work queue                  │ Missing input queue                   │
│ 1. blocked section                   │ 1. profile / fields missing           │
│ 2. partial section                   │ 2. downstream sections affected       │
│ 3. review-ready section              │ 3. quick action → open input          │
└──────────────────────────────────────┴───────────────────────────────────────┘

Author Sections mode
┌───────────────────────┬──────────────────────────────────┬───────────────────┐
│ Section map           │ Section workspace                │ Context panel     │
│ - filter              │ Header: title, state, readiness │ Evidence          │
│ - readiness/status    │ Action row: generate/save/etc   │ Findings          │
│ - finding badge       │                                  │ Inputs mapped     │
│ - evidence weakness   │ Editor tabs/subsections:         │ Gaps / questions  │
│                       │ 1. Draft                         │                   │
│                       │ 2. Generated vs edited           │                   │
│                       │ 3. Guidance / policy             │                   │
└───────────────────────┴──────────────────────────────────┴───────────────────┘

Resolve Inputs mode
┌──────────────────────────────┬───────────────────────────────────────────────┐
│ Input profile queue          │ Selected profile editor                       │
│ - completion %               │ grouped fields                                │
│ - missing required count     │ help text                                     │
│ - sections unlocked          │ downstream sections unlocked                  │
│ - save action                │ missing-field summary                         │
└──────────────────────────────┴───────────────────────────────────────────────┘

Review mode
┌──────────────────────────────┬───────────────────────────────────────────────┐
│ Findings queue               │ Finding detail / resolution workspace         │
│ - severity                   │ detail                                        │
│ - section badge              │ evidence basis                                │
│ - category                   │ open linked section / linked artifact         │
│ - status                     │ suggested next action                         │
└──────────────────────────────┴───────────────────────────────────────────────┘

Export mode
┌──────────────────────────────────────────────────────────────────────────────┐
│ Export readiness checklist                                                   │
│ - blocked sections                                                           │
│ - open review findings                                                       │
│ - incomplete artifacts                                                       │
│ - low-confidence sections                                                    │
│ [Export markdown] [Export HTML]                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## Workflow and content model by area

## 1. Overview

### Purpose
Answer: “Can I move this SEMP forward right now, and where should I work next?”

### Content
- readiness summary cards
- review summary cards
- export posture card
- priority section queue
- input blocker queue
- artifact attention queue

### Recommended additions
- **Ready for drafting** count
- **Ready for review** count
- **Open export blockers** count
- **Low-confidence drafted sections** count

### CTA hierarchy
1. Open highest-priority blocked section
2. Open most impactful missing input profile
3. Run review if authoring baseline is mature

---

## 2. Sections / authoring flow

### Purpose
Support section-by-section authoring with evidence and review context visible while editing.

### Proposed section workspace structure

#### Section header
Show:
- section title + key
- generation policy
- readiness label
- status
- confidence
- locked state
- open findings count

#### Section action row
Primary:
- **Generate draft** / Regenerate draft
- **Save section**

Secondary:
- Refresh analysis
- Use generated draft
- Open linked inputs
- Open linked artifacts

Recommendation:
- `Generate draft` should be the primary CTA when readiness is `ready` and content is thin.
- `Open linked inputs` should be the primary CTA when readiness is `blocked` by missing inputs.
- `Run review` should not live inside the section editor as a primary action; it is workspace-level.

#### Section editor sub-panels
1. **Draft editor**
   - editable markdown textarea
   - word count
   - unsaved state

2. **Generated vs edited state**
   - current edited content summary
   - generated draft preview
   - diff/compare hook for future work
   - deterministic draft metadata

3. **Guidance and generation policy**
   - guidance markdown if present
   - generation policy explanation
   - required input list

This keeps the main panel clearer than one long stacked document.

---

## 3. Inputs flow

### Purpose
Turn guided input entry into a section-unlocking workflow instead of a passive form list.

### Proposed queue behavior
Each input profile row should show:
- label
- completion percent
- missing required field count
- sections unlocked or strengthened
- status badge

### Selected profile editor should show
- grouped fields
- required vs optional distinction
- missing field summary
- sections affected by this profile
- section keys that are blocked because of this profile

### Recommended UX behavior
- Add a “Most impactful first” ordering option based on how many blocked sections the profile affects.
- Add inline copy explaining why each profile matters to the SEMP, not just what it collects.

---

## 4. Artifacts flow

### Purpose
Make artifacts feel like reviewable evidence-bearing structures, not detached tables.

### Artifact list should show
- artifact name
- type
- status
- linked section count
- row count
- review relevance tag where applicable (for example: compliance, verification, tailoring)

### Artifact editor should show
- summary headline and stats
- row editor
- notes
- linked sections
- dependent findings count if any

### Recommended additions
- Surface artifact completeness language, even if derived heuristically from row content.
- Show whether an artifact is referenced by a section that is `READY_FOR_REVIEW`, `REVIEWED`, or `APPROVED`.
- For compliance matrices and VCRM-like artifacts, highlight empty evidence columns clearly.

---

## 5. Review flow

### Purpose
Make findings actionable and easy to close.

### Findings queue should support
- severity
- status
- category
- linked section/artifact
- quick filters: open only, errors only, warnings only, by section

### Finding detail should show
- issue detail
- recommendation
- linked section open action
- linked artifact open action when applicable
- evidence basis if available in finding data

### Recommended usability changes
- Surface section-linked finding counts directly in the section map.
- When a section is open, show its related findings in the side panel.
- Add a future hook for marking finding status without leaving the workspace.

---

## 6. Export flow

### Purpose
Shift export from “button in the header” to “explicit readiness checkpoint.”

### Export mode should show
- open blocking findings
- blocked sections count
- sections still `NOT_STARTED` or `IN_PROGRESS`
- artifacts with obvious gaps
- low-confidence sections
- a short explanation of what the export will include

### Export actions
Primary:
- Export markdown
- Export HTML

Recommendation:
- Do not hard-block export unless product wants that, but warn clearly.
- Add posture text such as:
  - `Ready for working draft export`
  - `Export allowed with open review warnings`
  - `Export risky: blocking gaps remain`

---

## Key components / cards / panels

## Global components
- `SempWorkspaceHeader`
- `SempWorkflowRail`
- `SempWorkspaceMetrics`
- `SempContextPanel`

## Overview components
- `SempDeliveryReadinessCard`
- `SempPriorityQueueCard`
- `SempInputBlockerCard`
- `SempExportPostureCard`

## Section mode components
- `SempSectionList`
- `SempSectionListItem`
- `SempSectionHeader`
- `SempSectionActionBar`
- `SempSectionEditor`
- `SempGeneratedDraftPanel`
- `SempEvidencePanel`
- `SempSectionFindingsPanel`
- `SempSectionGapPanel`
- `SempMappedInputsPanel`

## Input mode components
- `SempInputProfileList`
- `SempInputProfileImpactCard`
- `SempInputProfileEditor`
- `SempInputImpactPanel`

## Artifact mode components
- `SempArtifactList`
- `SempArtifactSummaryCard`
- `SempArtifactEditor`
- `SempArtifactDependenciesPanel`

## Review mode components
- `SempReviewSummaryCard`
- `SempFindingList`
- `SempFindingDetailPanel`

## Export mode components
- `SempExportChecklist`
- `SempExportActions`

---

## State design

## Empty state
Use when the workspace has no meaningful authored or generated content yet.

Show:
- what the module does
- first three actions:
  1. run analysis
  2. fill guided inputs
  3. generate first draft sections

## Loading state
Current loading is functional but generic.

Recommendation:
- use mode-specific skeletons:
  - section list skeleton
  - editor skeleton
  - finding list skeleton
  - artifact table skeleton

## Blocked state
This is a key state and should be visually explicit.

For blocked sections show:
- reason
- missing inputs
- missing evidence
- direct CTA: open relevant profile or related module

## Ready state
Show:
- draft can be generated now
- evidence strength
- confidence expectation
- primary CTA: generate draft

## Reviewed state
Show:
- section reviewed status
- remaining warnings
- whether findings still exist
- whether content changed after review

## Exporting state
Current button spinner is fine as a baseline.

Recommendation:
- show a transient export status banner/toast with filename and format once complete.

---

## Action hierarchy

## Global primary actions
1. Run analysis
2. Run review
3. Export

## Section mode primary action rules
- If `readinessState === blocked` and `recommendedProfileSlugs.length > 0`:
  - primary CTA = `Open linked inputs`
- If `readinessState === ready` and content is empty/thin:
  - primary CTA = `Generate draft`
- If content is edited and dirty:
  - primary CTA = `Save section`
- If findings exist and section is stable:
  - primary CTA can remain `Save`, with review kept global

## Secondary actions
- Use generated draft
- Refresh analysis
- Open artifacts
- Open review findings

This keeps the page from presenting every button as equally important.

---

## Evidence mapping visibility recommendations

This is the most important design improvement.

### Replace evidence pills-only treatment with an evidence card stack
For each source show:
- label
- status
- summary
- count if present
- optional details list

### Add a visible evidence verdict
At section level, summarize:
- `Evidence strong enough for draft`
- `Draft possible but weak evidence remains`
- `Evidence insufficient for credible draft`

### Show evidence-to-claim trust posture near the editor
Add a compact panel above or beside the editor:
- evidence summary
- missing evidence warnings
- unsupported-claim risk text

### Make evidence actionable
If a source is partial/missing, allow direct navigation where possible:
- linked input profile
- review findings
- relevant module in future work

### For artifacts used as evidence
Show clearly when an artifact is:
- generated but unreviewed
- edited but incomplete
- referenced by review findings

---

## Compliance review usability recommendations

1. **Show finding counts in the section map** so review is not isolated.
2. **Group findings by section first, severity second** in the default review view.
3. **Display recommendation text as the review CTA**, not buried body copy.
4. **Show finding evidence basis** whenever `evidenceJson` exists in future API shaping.
5. **Treat compliance matrices as first-class review surfaces**, especially Appendix E / F and VCRM-style artifacts.
6. **Expose weak evidence and contradiction risk inside section mode**, not only in the review tab.
7. **Add export posture language based on findings severity**, so review outcomes affect delivery decisions visibly.

---

## Implementation notes tied to the existing React structure

## Keep the current data contracts
This redesign can be implemented with the existing `SempWorkspaceRecord` shape.

Useful existing fields already available:
- `workspace.summary.*`
- `section.readinessState`, `readinessReason`, `missingInputPrompts`, `recommendedProfileSlugs`
- `section.evidence.sources[*].summary/count/details`
- `section.drafting`, `confidenceScore`, `warnings`
- `reviewFindings[*]`
- `artifacts[*]`

No backend redesign is required for the design spec baseline.

## Suggested component refactor of `semp-shell.tsx`
The current file is doing too much. Split it into focused presentational components while keeping state orchestration in the shell.

Recommended extraction order:
1. `SempWorkspaceHeader`
2. `SempOverviewPanel`
3. `SempSectionWorkspace`
4. `SempSectionContextAside`
5. `SempArtifactWorkspace`
6. `SempInputWorkspace`
7. `SempReviewWorkspace`
8. `SempExportWorkspace`

## Keep state local initially
The existing hook/state model is acceptable for MVP.
Do not introduce a new global client store unless the page grows beyond this module boundary.

## Minimal new derived data to add in component logic
Add memoized derivations for:
- findings by section id
- findings count by section key
- profiles impact count by section
- export blockers summary
- low-confidence section count

These are lightweight and improve UI decisions without touching APIs.

## Use the existing tab system as an implementation bridge
Internally, the current `activeTab` pattern can remain.
Recommended label remap:
- `overview` → Overview
- `inputs` → Resolve Inputs
- `sections` → Author Sections
- `artifacts` → Artifacts
- `review` → Review
- add `export` later if desired, or keep header export with a checklist panel in overview/review first

## Section workspace implementation detail
The current three-column layout in section mode is close to useful.
Refine it instead of rebuilding it:
- left = section map
- center = authoring surface
- right = persistent context panel

The right panel should be reorganized into:
1. findings
2. evidence details
3. mapped inputs
4. gaps / unblockers

That order is better for reviewability than the current questions → artifacts → inputs → gaps order.

## Evidence UI can ship with existing data immediately
`SempEvidenceSourceRecord` already includes `summary`, optional `count`, and optional `details`.
Use those fields directly instead of only rendering labels as pills.

## Export posture can be computed locally now
A first pass can derive:
- blocker if any section is `BLOCKED`
- warning if open `ERROR` or `WARNING` findings exist
- warning if important artifacts appear empty
- warning if many sections are still `NOT_STARTED` or `IN_PROGRESS`

No new endpoint is required for a basic export-readiness card.

## Very small low-risk code improvement worth doing
If making one small code change, add **section finding badges in the section list** and reuse existing review data. This directly supports the redesigned review loop without changing APIs or layout architecture.

---

## Recommended delivery sequence

### Phase A — low-risk UX gains inside current shell
- add section finding counts
- upgrade evidence pills into richer evidence cards
- add export posture card in overview
- reorder right-side section context by review usefulness

### Phase B — structural cleanup
- extract major subcomponents from `semp-shell.tsx`
- relabel tabs to workflow language
- improve overview into a real work queue

### Phase C — dedicated export mode and compare/diff improvements
- export checklist screen
- generated vs edited compare view
- finding resolution affordances

---

## Final recommendation

Do not do a big visual redesign first.

The right move is a **workflow redesign on top of the existing state model**:
- make next actions obvious
- make evidence legible
- connect review back to authoring
- make export posture honest

That will make the SEMP page feel like an engineering planning system instead of a long editor with tabs.
