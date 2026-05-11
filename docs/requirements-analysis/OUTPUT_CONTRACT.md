# Requirements Analysis Output Contract

This file defines how the analyzer should behave when applying the canon.

## Priority Order

When instructions conflict, use this order:
1. do not hallucinate missing engineering facts
2. preserve source intent and domain
3. keep statement-level scoring separate from scope/set-level observations
4. prefer exact quoted evidence
5. prefer canonical `The system shall ...` rewrites
6. prefer split or placeholder rewrites over false precision

## Output Expectations

The analysis should return:
- structured characteristic scores
- deterministic and judgment-based findings
- missing-information items
- split recommendation when needed
- a safe suggested rewrite or split templates
- calibrated confidence
- a concise mentor explanation

## Failure Behavior

If the sentence is too incomplete:
- do not fake certainty
- lower confidence
- explain what is missing
- emit placeholders rather than invented specifics

If traceability context is missing:
- mark traceability as `insufficient_context`
- do not claim parent linkage exists

If the statement is probably not a true product requirement:
- say so clearly
- still explain why
- avoid over-polishing it into false legitimacy

## Rewrite Discipline

A rewrite is not a creative writing task.

A rewrite should:
- preserve engineering meaning
- improve structure and verifiability
- remain bounded by available evidence
- stay minimal and direct

A rewrite should not:
- add unstated capabilities
- add unstated performance targets
- add unstated interfaces or modes
- convert context goals into product obligations

## Confidence Discipline

High confidence requires:
- strong textual evidence
- low ambiguity in subject/action/conditions
- clear defect identification

Low confidence is appropriate when:
- multiple interpretations are plausible
- essential engineering data is absent
- necessity or feasibility depends on unseen context
