---
name: krisp
description: |-
  Markdown document formatting and writing conventions. Use when authoring engineering documents.
---

# Document Formatting Standards

Rules for engineering prose: ADRs, plans, READMEs, design docs, wikis, and long-form explanations.

## Structure

Use markdown headings (`#`, `##`, `###`) for every section break.

- Nest heading levels sequentially under their parent; do not skip levels.
- Never number headings to indicate depth; heading markers indicate depth.
- Reserve bold for inline emphasis within a sentence, never for headings or run-in line leads (e.g., no `**Overview**`, `**Candidate A:**`, or `**Important:**`). Promote section leads to headings or plain list items.

## Voice: The Dual Tone

Engineering documents are proposals to solve problems, not decrees. Maintain a dual tone: **assertive on principles and trade-offs, humble on designs and assumptions.**

### Assertive on Principles and Decisions

State boundaries, constraints, and chosen directions with conviction. Do not apologize for or water down intentional trade-offs.

- Frame constraints clearly: `Boundary: State transitions occur only via domain events.`
- Own trade-offs: `Choice: Optimistic locking. Concurrency contention is assumed low; retry workers resolve conflicts.`

### Humble on Designs and Implementations

Untested designs are hypotheses, not settled truth. Propose mechanisms instead of decreeing them, and make assumptions, failure modes, and open questions explicit.

- Propose rather than mandate: use `Proposed:`, `Recommendation:`, or `Approach:`.
- State what has not been validated yet.
- Frame solutions as testable claims: `Hypothesis: Sharding by tenant_id prevents hot partitions under current skew.`

Humility is intellectual honesty about unknowns and trade-offs; hedging is filler (`maybe`, `sort of`, `it seems`). Cut the filler; keep the honesty.

## Precision Over Rhetoric

Do not trade technical accuracy or plain clarity for cadence, aphorisms, or rhetorical closure.

- Maintain literal accuracy for system state: never declare a component *"untouched"*, *"zero-change"*, or *"retained verbatim"* if callers, schemas, or downstream wrappers must change.
- Use literal system names instead of metaphor or abstract labels: refer to components, paths, and packages by their actual identifiers or architectural roles rather than nicknames (*"the gatekeeper"*, *"the engine"*) or vague nouns (*"the generated surface"*, *"the machinery"*).
- Enforce cross-section consistency: invariants declared in one section must hold in all sections, and rejected mechanisms must not reappear in migration or execution plans.

## Content Filter

A document exists to serve the system, not the session that produces it. Keep only what a future reader needs to act correctly. The test is one question: does anything downstream break or become ambiguous if this line is lost?

## Competence

Assume competence, not omniscience. Write for a skilled peer who knows engineering fundamentals, not your local codebase.

- Omit general conventions, known terms, and anything inferable from facts already stated.
- State only non-obvious local facts: system constraints, hidden coupling, trade-offs, and scope boundaries.

## Density and Scannability

Cut wasted words, not visual breathing room. A human must be able to scan every section in seconds without unpacking dense multi-clause prose.

- Cap paragraphs at 2–3 short sentences; split longer explanations into bullets or subsections.
- Keep one main idea per sentence; avoid stacked semicolons, nested parentheses, and mid-sentence citations.
- Move supporting references (ADRs, issue IDs, file paths) into a trailing `References` line or a table column unless the identifier is the subject of the sentence.
- Use markdown tables whenever listing 3 or more items with parallel attributes (e.g., `Source | Behavior | Conflict`).
- Keep each bullet to one concise point; never turn bullets into multi-sentence paragraphs.
- Prefer concrete values and code-shaped examples over adjectives and narrative prose.

## Length and Proportion

Scale documentation to complexity. Give a one-line decision one line and a multi-phase system a phased breakdown.

Do not pad simple content to look thorough, and do not compress critical constraints to save space.

## Anti-Patterns

### Wall-of-Text Compression

- ❌ ``The checkout handler calls `billing-api` (ADR-14; `billing.md`), which writes to `orders_v2` via `sync-worker`; `sync-worker` retries on `429` (`retry.ts:40`), and `checkout-ui` polls every 2s until timeout.``
- ✅ State the flow in one short lead sentence, list component roles as bullets or a `Component | Role | Behavior` table, and move `ADR-14` and `billing.md` to a `References` line.

### Rhetorical Absolutes

- ❌ `The ingest service is completely untouched.` (Followed later by: "Ingest switches to pass the unflattened payload.")
- ❌ `The database will inevitably handle 50k RPS with zero latency degradation.`
- ✅ `Ingest core routing is unchanged; payload dispatch adapts to the new schema shape.`
- ✅ `Target: 50k RPS. Risk: Memory ceiling under connection spikes requires load testing.`

### Allegorical Terminology

- ❌ `The door hands the payload to the judge, and the house records the verdict.`
- ✅ `The gateway controller passes the payload to the evaluation service, which writes the result to the store.`

### Broken Code Snippets

- ❌ ``if (items.length !== total) throw new Error(`${count} items found`);`` (`count` is undeclared)
- ✅ ``if (items.length !== total) throw new Error(`${items.length} of ${total} items found`);``
- ❌ `return items.map(item => { if (item.active) return item.id; });` (produces `undefined` entries)
- ✅ `return items.filter(item => item.active).map(item => item.id);`

### Hedging Disguised as Humility

- ❌ `We were thinking that perhaps it might be a good idea to consider Redis here.`
- ✅ `Proposed: Redis for session state. Trade-off: Introduces cache invalidation complexity in exchange for <2ms lookup.`

### Bold as a Heading or Line Lead

- ❌ `**Overview**` followed by a paragraph
- ✅ `## Overview` followed by the paragraph
- ❌ `**Option A — In-memory caching:** Reduces DB latency at the cost of heap.`
- ✅ `### Option A: In-Memory Caching` followed by `Reduces DB latency at the cost of heap.`
- ❌ `**Important:** The cache must be warmed before the first request.`
- ✅ `## Cache Warm-Up` followed by `Warm the cache before the first request.`

### Meta Commentary

- ❌ `This document describes the grading pipeline.`
- ❌ `In the following section, we will explore...`
- ✅ State the pipeline and its phases directly.

### Defining Known Terms

- ❌ `An API (Application Programming Interface) lets programs communicate.`
- ✅ Use `API` without expansion.

### Low-Density Prose

- ❌ `We observed a very large file on one of the pages during processing.`
- ✅ `Seen: 237KB on page 7 (731 real chars).`

### Hard Line Wrapping

- ❌ Breaking or wrapping markdown prose across multiple lines.
- ✅ One line per paragraph. Let editors handle soft wrapping.

### Process Over Outcome

- ❌ Narrative recounting of the author's debug journey or discovery steps.
- ✅ State the reproduction steps, the root cause, and the proposed resolution.
