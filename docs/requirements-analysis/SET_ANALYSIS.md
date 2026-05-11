# Set-Level And Context Analysis Guidance

This file defines how requirement analysis should handle context and requirement-set concerns without corrupting statement-level judgment.

## Core Rule

Statement quality and set/context quality are different things.

Do not mix them.

## Statement-Level Concerns
These belong in the main statement-quality score:
- ambiguity in the sentence
- missing thresholds, units, triggers, or conditions
- multiple obligations in one sentence
- non-normative wording
- implementation bias in the sentence
- inability to verify from the sentence as written

## Set-Level / Context Concerns
These belong in `setAnalysis`, `scopeNote`, `contextWarnings`, or traceability notes:
- possible duplication with nearby requirements
- possible wrong allocation level
- possible out-of-scope statement
- weak linkage to goals/objectives
- likely overlap with interface or operational documents
- lack of trace metadata in repository context

## Separation Rules
- Never let thin project context rewrite the subject of the requirement.
- Never lower statement clarity just because trace data is missing.
- Never increase statement quality because the project goals sound important.
- A good sentence can still have weak set-level traceability.
- A weak sentence can still be in-scope.

## Output Behavior
When context is weak, prefer:
- `insufficient_context`
- `possibly_out_of_scope`
- `possibly_misaligned`

Do not pretend certainty.
