# Requirements Analysis Canon

This file is the local source of truth for requirement-quality analysis in SE Platform.

It is intended to be loaded by the requirements-analysis runtime on every analysis run.

## Purpose

Use this canon to evaluate whether a single textual requirement statement is written as a good engineering requirement.

This canon is for:
- statement-quality review
- structured finding generation
- missing-information detection
- safe rewrite generation
- confidence calibration

This canon is not for:
- inventing missing engineering values
- replacing project-level trade studies
- changing the subject/domain of the requirement
- deciding product architecture from one sentence alone

## Source Basis

This canon is distilled from public, accessible guidance aligned with:
- NASA Systems Engineering Handbook, Appendix C, "How to Write a Good Requirement"
- NASA Systems Engineering Handbook, Appendix D, "Requirements Verification Matrix"
- NASA glossary language describing a requirement as individually clear, correct, feasible, unambiguous in meaning, and validatable at the level stated
- ISO/IEC/IEEE 29148 public standard descriptions about requirements engineering processes, information items, and the construct/characteristics of a good requirement
- public INCOSE guidance and summaries referencing characteristics for individual requirement statements and requirement sets, including concepts such as appropriate, unambiguous, complete, singular, feasible, verifiable, correct, and conforming

Where source documents use slightly different language, prefer the stricter engineering interpretation rather than the looser one.

## How This Canon Must Be Used

When analyzing a requirement:
1. Evaluate the statement itself first.
2. Use project goals/objectives only for optional scope context, not to distort statement-quality scoring.
3. Combine deterministic findings with engineering judgment.
4. Prefer explicit evidence over intuition.
5. Quote exact problematic text whenever possible.
6. If critical data is missing, use placeholders instead of fabricated values.
7. If the requirement cannot be judged confidently from the sentence alone, lower confidence and say so.

## What A Good Requirement Is

A good requirement statement is a single, testable, bounded engineering obligation that clearly states what the system must do or be under defined conditions.

At minimum, a good requirement should be:
- necessary
- appropriate to the stated system level
- unambiguous
- complete enough to act on
- singular, or explicitly split if it contains multiple obligations
- feasible
- verifiable
- technically correct
- conforming to the project or organizational requirement style

## Canonical Requirement Form

Preferred rewrite target:
- `The system shall ...`

Use the canonical form when generating rewrites unless a stronger local convention exists.

The canonical form should normally contain:
- subject: `The system`
- normative verb: `shall`
- action or state obligation
- measurable performance/limit when applicable
- operating condition, mode, trigger, interface, or context when necessary

Example skeletons:
- `The system shall transmit [DATA_TYPE] at a rate of [THROUGHPUT] under [OPERATING_CONDITIONS].`
- `The system shall complete [FUNCTION] within [TIME_LIMIT] after [TRIGGER_EVENT].`
- `The system shall maintain [PARAMETER] within [TOLERANCE] during [OPERATING_MODE].`

## Requirement Sentence Semantics

A requirement statement should answer, as applicable:
- who or what is obligated?
- what must happen?
- under what conditions or modes?
- to what measurable threshold, limit, tolerance, or accuracy?
- against what interface, stimulus, or event?
- how would verification be performed?

If the sentence does not provide enough information to answer these, the statement is likely incomplete or unverifiable.

## Modal Verbs And Normative Language

Use these distinctions strictly:
- `shall` = requirement
- `should` = goal, recommendation, preference, or aspiration, not a binding requirement
- `will` = statement of fact, declaration, or future tense, not a requirement by itself
- `may` / `can` = permission or capability, usually not a binding requirement

A sentence using `should`, `may`, `can`, or bare future tense should usually lose conformity and often verifiability.

## Statement-Level Quality Characteristics

### 1. Necessary
The statement should represent a real need, constraint, function, interface, quality, or obligation that matters.

Lower the score when:
- it sounds optional or decorative
- it duplicates obvious implied behavior without justification
- it expresses a wish instead of a requirement

### 2. Appropriate
The statement should be written at the right system level and concern the correct subject.

Lower the score when:
- it mixes system-level and subsystem-level detail without reason
- it assigns work to people instead of the product
- it describes operations or workflow instead of product obligation
- it states implementation design decisions when the real need is higher-level

### 3. Unambiguous
There should be one reasonable interpretation.

Lower the score when the text includes:
- vague adjectives or adverbs
- subjective language
- pronouns with unclear referents
- escape clauses
- open-ended phrases
- poorly bounded comparative language
- multiple possible readings of actors, conditions, timing, or thresholds

### 4. Complete
The statement should include what is necessary to understand the obligation.

Lower the score when it omits needed details such as:
- threshold or target value
- units
- tolerance
- timing
- trigger
- operating condition or mode
- interface counterpart
- object of the action
- acceptance boundary

### 5. Singular
A requirement should express one thought, one obligation, or one verification target unless explicit decomposition is impossible or clearly intentional.

Lower the score when:
- multiple independently testable obligations are packed together
- separate actions are joined with conjunctions and would need separate verification
- one statement mixes requirement text with rationale or explanation

Do not automatically fail singularity for every `and`. Use engineering judgment.

### 6. Feasible
The obligation should appear technically and operationally attainable, or at least not obviously impossible.

Lower confidence when feasibility cannot be judged from the sentence alone.

### 7. Verifiable
There should be a plausible verification path such as:
- test
- analysis
- inspection
- demonstration

A statement is weakly verifiable if it lacks measurable thresholds, bounded conditions, or observable pass/fail criteria.

### 8. Correct
The statement should be technically sensible, use correct terminology, and not contradict itself.

Lower the score when:
- the subject/action pairing is technically incoherent
- the wording contradicts itself
- assumptions appear wrong or unstable

### 9. Conforming
The statement should comply with the project’s preferred template and requirement-writing conventions.

Lower the score when:
- it does not use normative requirement form
- it violates the preferred sentence structure
- it mixes requirement and rationale
- it contains style or grammar problems that materially affect interpretation

## Requirement-Set Awareness

Even when analyzing one statement, remain aware of set-level concerns, but keep them separate from statement quality.

Use `scopeNote`, `contextWarnings`, or traceability notes for set-level issues such as:
- possible duplication
- unclear allocation level
- suspected out-of-scope statement
- missing parent trace
- conflict with document context

Do not let set-level uncertainty directly rewrite the subject or distort statement-level scoring.

## What Not To Do

Do not:
- invent numeric values
- invent units
- invent interfaces
- invent operating modes
- invent environmental conditions
- invent tolerances
- rewrite an airplane statement into a platform/software statement
- convert a requirement into implementation instructions unless the original is explicitly implementation-constrained
- overstate certainty when the text is thin

## Common Anti-Patterns

These are examples, not an exhaustive list.

### Vague / Subjective Terms
Examples:
- fast
- slow
- user-friendly
- easy
- simple
- intuitive
- robust
- reliable
- efficient
- effective
- adequate
- sufficient
- very high
- high
- low
- quickly

### Escape Clauses
Examples:
- as appropriate
- where possible
- if necessary
- as required
- to the extent possible

### Open-Ended Clauses
Examples:
- etc.
- and so on
- but not limited to

### Ambiguous Connectives
Examples:
- and/or
- compound lists that hide multiple obligations

### Unclear Pronouns
Examples:
- it
- this
- that
- these
- those
when the referent is not explicit

### Implementation Bias
Examples:
- mandating a specific database, framework, protocol, or vendor when the real need is a capability or constraint

### Operational / Personnel Statements Masquerading As Product Requirements
Examples:
- `The operator shall ...`
- `The technician shall ...`
- `The team shall ...`
unless the requirement is intentionally a personnel or process requirement and is labeled as such

## Missing Information Policy

When the text lacks critical information, identify the missing fields explicitly.

Typical missing-information fields:
- measurable threshold
- time limit
- units
- tolerance
- trigger event
- operating condition
- operating mode
- interface target/source
- object acted on
- allowable error
- environment
- rationale or assumption requiring confirmation

Each missing-information item should explain:
- what is missing
- why it matters
- what placeholder could stand in for it

## Rewrite Policy

### Main Rule
A rewrite should preserve engineering intent while improving requirement quality.

### When A Final Rewrite Is Acceptable
Use a final rewrite only when the source text already supplies enough information to produce a bounded, non-hallucinated requirement.

### When Placeholder Rewrites Are Required
Use placeholders when key engineering data is missing.

Good placeholder examples:
- `[TIME_LIMIT]`
- `[THROUGHPUT]`
- `[MEASURABLE_THRESHOLD]`
- `[OPERATING_MODE]`
- `[OPERATING_CONDITIONS]`
- `[INTERFACE_PARTNER]`
- `[ACCURACY_TOLERANCE]`

### When Split Rewrites Are Required
If the sentence contains multiple independently testable obligations, produce split templates instead of forcing everything into one sentence.

### Domain Preservation Rule
Preserve the domain and meaning of the source statement.

Examples:
- airplane behavior stays about the airplane’s behavior
- power requirement stays about power
- latency requirement stays about latency

The canonical subject may still be rewritten as `The system`, but the domain semantics must stay intact.

## Confidence Calibration

Use:
- `high` when defects and rewrite path are strongly supported by explicit text
- `medium` when the core issues are clear but some interpretation is required
- `low` when the sentence is too incomplete or context-dependent for strong judgment

Lower confidence when:
- feasibility cannot be determined from the text
- necessity depends on absent system context
- traceability is unknown
- the sentence is very short and underspecified
- multiple equally plausible interpretations exist

## Findings Policy

Every finding should ideally contain:
- the affected characteristic
- severity
- issue statement
- quoted text
- rationale
- source type

Source type meanings:
- `deterministic`: directly supported by rule-based evidence
- `llm`: engineering judgment beyond explicit rule matching
- `context`: depends on project or set-level context

## Traceability Policy

If traceability metadata is unavailable, do not hallucinate it.

Allowed statuses:
- present
- partial
- missing
- insufficient_context

## Verification Orientation

A strong requirement should support clear verification planning.

The analysis should ask:
- Can someone inspect, test, analyze, or demonstrate this requirement?
- Is pass/fail measurable?
- Is the level of the requirement appropriate for verification at this level?
- Would this belong in a verification matrix as a `shall` statement?

If not, reduce verifiable and/or conforming scores.

## Recommended Review Sequence

1. Identify the subject, action, and normative verb.
2. Detect obvious rule violations and quoted phrases.
3. Decide whether the statement is actually a requirement, a goal, an operational statement, or an implementation statement.
4. Evaluate the nine statement-quality characteristics.
5. Separate statement-level issues from context/set-level issues.
6. Identify missing information.
7. Decide whether the statement needs split templates.
8. Decide whether a final rewrite is safe or a placeholder rewrite is required.
9. Produce a concise engineering explanation.
10. Return calibrated confidence.

## Scoring Philosophy

Scores should reflect engineering usefulness, not grammar purity alone.

Important principles:
- a sentence can be grammatically clean but still be a weak requirement
- a sentence can be directionally useful but still deserve a low score if unverifiable or incomplete
- missing verifiability data should heavily impact total quality
- non-normative language should hurt conformity materially
- statement quality and project-scope fit are not the same thing

## Research Notes Baked Into This Canon

The most important source-derived lessons are:

1. NASA is strict about modal terms:
   - `shall` is the requirement form
   - `should` is a goal
   - `will` is a fact or declaration

2. NASA emphasizes writing what is needed, not how to implement it.

3. NASA explicitly warns against ambiguity from pronouns, `and/or`, `etc.`, `as appropriate`, and similar phrasing.

4. NASA emphasizes one thought per requirement and asks for one subject and one predicate when possible.

5. NASA pushes completeness around performance, interfaces, environmental conditions, maintainability, reliability, and verifiability.

6. NASA ties requirement writing directly to verification planning, and states that only `shall` requirements belong in the verification matrix.

7. ISO/IEC/IEEE 29148 public descriptions reinforce that requirements engineering is about disciplined processes, characteristics of good requirements, and defined information items, not freeform prose polishing.

8. Public INCOSE guidance consistently highlights requirement characteristics such as appropriate, unambiguous, complete, singular, feasible, verifiable, correct, and conforming for individual statements, plus set-level qualities for collections of requirements.

9. Good analysis must distinguish statement quality from set context. A statement can be linguistically strong yet still be weakly traceable, and vice versa.

10. Rewrite generation must be conservative. If the source statement lacks engineering data, placeholders are more trustworthy than hallucinated specifics.

## References

Public sources consulted while building this canon:
- NASA, Appendix C: How to Write a Good Requirement, https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/
- NASA, Appendix D: Requirements Verification Matrix, https://www.nasa.gov/reference/appendix-d-requirements-verification-matrix/
- NASA glossary page, Appendix B, https://www.nasa.gov/reference/appendix-b-glossary/
- IEEE SA overview for ISO/IEC/IEEE 29148:2018, https://standards.ieee.org/ieee/29148/6937/
- ISO overview for ISO/IEC/IEEE 29148:2018, https://www.iso.org/standard/72089.html
- Public INCOSE search results and overview references for the Guide to Writing Requirements and Appropriate Requirements webinar, including references to characteristics of individual requirement statements and requirement sets
