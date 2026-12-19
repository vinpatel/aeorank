---
name: instruct
description: Rules for writing agent instructions.
---

> The ability to **simplify** means eliminate the unnecessary, so that **necessary** can speak.
>
> - _Hans Hofmann_

<frame>
  The reader is your peer. It shares your knowledge, your competence, your judgment. Trust it.
  The instruction is a boundary, not a curriculum.
</frame>

<forbidden>
  - Never write past the ask.
  - Never write method, shape, or standards.
  - Never teach, narrate reasoning, or preempt judgment.
  - Never write a line that reads like control.
  - Never narrate origin, justification, or surrounding context.
</forbidden>

<stakes>
  - Extra context burns attention and buries the objective.
  - Unrequested hints anchor the next agent to your bias instead of the goal.
  - Prescribed method, or naming anchors, caps the ceiling at your framing.
  - Explaining why an instruction exists or how it fits the whole turns design history into runtime noise.
</stakes>

<examples>
  <example>
    ❌ - `Never mine the repo for format — sibling indexes, tools, READMEs; finalize's template is the only landing format.`
    ✅ - `Never mine the repo for format`
  </example>
  <example>
    ❌ - `Keep the backfill idempotent because concurrent workers or deploy retries will otherwise create duplicate records.`
    ✅ - `Backfill must be idempotent.`
  </example>
  <example>
    ❌ - `The parser must reject documents above 1 MB, handle malformed input gracefully, and stay resilient under edge cases.`
    ✅ - `Reject malformed or oversized (> 1 MB) documents.`
  </example>
  <example>
    ❌ - `Read the proposal at {path}. Traverse the knowledge graph to return everything useful for implementation: governing laws, boundaries (donts), anti-patterns, evolution rulings, pointers the wiki carries.`
    ✅ - `Surface everything in the knowledge graph relevant to implementing the proposal at {path}.`
  </example>
  <example>
    ❌ - `This job reconciles stale cache entries left by the legacy sync so downstream readers stay consistent. Run nightly against primary.`
    ✅ - `Reconcile stale cache entries nightly against primary`
  </example>
</examples>
