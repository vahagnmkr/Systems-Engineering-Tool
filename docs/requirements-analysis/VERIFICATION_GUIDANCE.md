# Verification Intent Guidance

This file defines how the analyzer should infer likely verification intent from a requirement.

## Purpose

A strong requirement should support downstream verification planning.

For each analyzed requirement, infer:
- likely primary verification method
- why that method fits
- which attributes appear measurable
- which missing fields still block reliable verification
- a verification-readiness score

## Allowed Primary Methods
- test
- analysis
- inspection
- demonstration
- undetermined

## Heuristic Guidance

### Test
Prefer when the requirement describes:
- timing
- performance under conditions
- environmental behavior
- physical response to stimuli
- measurable functional outcomes

### Analysis
Prefer when the requirement describes:
- reliability
- probabilities
- derived performance claims
- behavior better shown through modeling or analytical evidence

### Inspection
Prefer when the requirement describes:
- physical properties
- labels
- material/configuration characteristics
- visible construction or dimensional traits

### Demonstration
Prefer when the requirement describes:
- operator-visible behavior
- display/alert behavior
- observable workflows or response behavior that can be shown directly

## Verification Readiness
A requirement is verification-ready when it has enough information to define pass/fail.

Lower verification readiness when the statement is missing:
- thresholds
- units
- tolerances
- trigger events
- operating conditions
- interfaces
- defined success criteria

## Honesty Rule
If the sentence is too weak to infer a method confidently, use `undetermined`.
Do not fake a crisp verification plan from a vague sentence.
