# Requirements Analysis Examples

This file contains worked examples and rewrite patterns used as companion context for the requirements-analysis canon.

## Good Review Behavior

### Example 1
Source:
- `The aircraft shall transmit ownship position at 1 Hz during cruise mode.`

Expected analysis shape:
- normative form present
- measurable threshold present
- operating mode present
- likely verifiable by test or analysis
- probably no placeholder rewrite needed

### Example 2
Source:
- `the airplane should fly very high`

Expected analysis shape:
- `should` is non-normative
- `very high` is vague and unverifiable
- operating condition/mode likely missing
- confidence should be low to medium, not high
- placeholder rewrite is safer than a fabricated altitude

Safer rewrite pattern:
- `The system shall maintain an altitude of [MEASURABLE_THRESHOLD] under [OPERATING_CONDITIONS] during [OPERATING_MODE].`

### Example 3
Source:
- `The software shall authenticate users and encrypt all data and log every action.`

Expected analysis shape:
- likely multiple independently testable obligations
- split recommended

Safer split templates:
- `The system shall authenticate [USER_CLASS] before granting access to [RESOURCE].`
- `The system shall encrypt [DATA_SCOPE] using [CRYPTO_REQUIREMENT] during [DATA_STATE].`
- `The system shall record [AUDIT_EVENT_SET] for [ACTOR_SCOPE] within [TIME_LIMIT] of each event.`

### Example 4
Source:
- `The operator shall configure the system in a safe way.`

Expected analysis shape:
- likely operational/personnel statement, not product requirement
- `safe way` is subjective and incomplete
- may belong in procedures, training, or operational concept instead

### Example 5
Source:
- `The system shall respond quickly to commands.`

Expected analysis shape:
- canonical structure present, but still poor quality
- `quickly` is vague
- missing time limit and trigger/condition details

Safer rewrite pattern:
- `The system shall complete [RESPONSE_ACTION] within [TIME_LIMIT] after receiving [COMMAND_TYPE] under [OPERATING_CONDITIONS].`

## Rewrite Decision Patterns

### Use a final rewrite when
- the source already contains enough bounded engineering detail
- the rewrite only needs cleanup into clearer canonical structure

### Use placeholders when
- numbers, units, modes, tolerances, interfaces, or triggers are missing
- a fabricated rewrite would pretend certainty that does not exist

### Use split templates when
- the statement contains multiple obligations that could be verified independently

## Anti-Hallucination Reminder

Bad behavior:
- inventing altitude, latency, throughput, accuracy, or tolerance values not in the source

Good behavior:
- preserve intent
- add placeholders
- explain what is missing

## Scope Handling Reminder

Project goals/objectives can inform a scope note, for example:
- `This statement appears directionally aligned with flight performance goals.`

But they must not justify rewriting the requirement into a different subject or system.
