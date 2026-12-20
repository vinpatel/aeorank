<!-- quantm:begin -->
This project is governed by Quantm's MCP Server.

- skills
  - `qtm`: invoke at session start to bootstrap Quantm MCP and workflows
  - `instruct`: use when delegating tasks or writing prompts
  - `krisp`: use when writing or reviewing engineering docs (guides & fidelity filter)
- docs knowledge graph
  - product knowledge: use Quantm's `okf` tool before making domain assumptions
  - adrs: design documents and SDLC artifacts (not task trackers or workflow state)
    - immutable once finalized—do not edit executed records
    - on documentation request, claim the record and number via `docs.next()`
- workflow
  - start workflows via the `qtm` skill
  - mid-flight: use `loops` to search workflows, `leap` to enter a workflow or jump steps
<!-- quantm:end -->
