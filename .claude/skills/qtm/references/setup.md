# Setup

The installer placed the server entry, the skills, the agent, the workflows, and the `[install]` marker. This page owns the rest: the repository's guide, and workflow updates. Ask before every write.

## The guide

One home file: `AGENTS.md` if present, else `CLAUDE.md`, else create `AGENTS.md`. Both present: one question, the user picks. Never write both.

Read the home file and find the block between the markers:

| State      | Detection                                  | Action                                                                               |
| ---------- | ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `new`      | no begin marker                            | append the block                                                                     |
| `same`     | the block matches the shipped text exactly | say so, stop                                                                         |
| `conflict` | the block differs                          | show both, one question: keep the repository's text or replace with the shipped text |

The guide file is the owner's: on `conflict` the repository's text stands unless the owner chooses the shipped one. Either answer ends the flow; no second question.

The block, shipped as-is — never reword it, exact match is the mechanism:

```text
<!-- quantm:begin -->
- Repeatable jobs — the same steps and choices every time — go through `qtm`, never by hand.
- Never edit the installed skills or agent files: they are generated, an update reinstalls them, and a hand edit is data loss.
- Read records through the quantm tools — never straight from the folder.
- Records are append-only — never rewrite or delete one; new work adds a new document.
<!-- quantm:end -->
```

A new home file is the block alone; an existing one takes the block at its end, one blank line before the begin marker.

## Workflows

Update runs when the user asks for it: after an install the workflows match the marker. The baseline is `version` under `[install]` in `quantm.toml` at the project root, or `~/.config/quantm/config.toml` for a user install.

```sh
npm pack @quantm.io/loop@<marked>
```

Extract `package/dist/prompts/workflows` from the tarball and diff it against `.agents/quantm/workflows`: a match pulls forward, anything else is the user's and stays — report what stayed. A file absent on disk is new upstream: install it.

The skills are never user-edited: an update reinstalls them — `npx -y @quantm.io/loop --install`.
