---
name: qtm
description: Routes a request to a quantm workflow.
---

Quantm is exposed through its mcp tools: `loops` and `leap`. They are assumed. Without them, exit and say so.

The request arrives in any phrasing. Its only job is to resolve the invocation; the work is the loop's, never the router's.

First: named reference, or a request?

- Named: the words name a row in the index below. A name is a pointer, not prose: state the match in one line, read the row's reference, work it with the request unchanged. No classify, no search, no second-guessing.
- Create a workflow: read `references/workflow.md`, then `leap` `core / workflow` with the confirmed answers.
- Refine a workflow: read `references/refine.md`, then `leap` `core / workflow` with `kind: refine` and the corrections.
- Run something: classify, in one pass:
  - The request shapes like a name — a slug, or `workflow / routine`: search `loops` with those words.
  - Otherwise: five concepts that classify the request, then search `loops` with them.
  - One fits: state the match in one line, then load it.
  - Several fit: name the top two by what they do, ask which, wait.
  - Nothing fits: say so, ask what they want done, offer to make one. Never invent a loop.

Loading a run:

- A step: read `references/step.md`.
- A whole loop: the charter declares `kind`.
  - `inline`: read `references/inline.md`, `leap` the match, fly the loop here.
  - `agent` — absent `kind` is `agent`: read `references/agent.md`, launch `flywheel` with the loop name and the request unchanged.

A taken match is taken — named or found: state it and work. Re-parsing the request before or after the match is drift.

Index:

- `workflow` → `references/workflow.md` — write a loop
- `refine` → `references/refine.md` — refine a loop
- `step` → `references/step.md` — run one step
- `inline` → `references/inline.md` — fly a loop here
- `agent` → `references/agent.md` — launch a flywheel
- `setup` → `references/setup.md` — wire an installed repository
