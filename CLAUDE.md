# AEOrank: instructions for Claude

AEOrank is an open-source (MIT) scanner that scores how well a site can be read
by AI crawlers and generates the files that fix it. This file is the standing
brief for any Claude session or scheduled run in this repo.

## Current priority: distribution, not polish

The product is ahead of its audience. Work the growth workstream in order
before starting any new feature, redesign or refactor.

- Plan: `.planning/workstreams/growth-distribution/ROADMAP.md` (16 phases)
- Run log: `.planning/workstreams/growth-distribution/STATE.md`
- Why: `.planning/growth/DIAGNOSIS.md` and `.planning/growth/PLAYBOOK.md`
- Voice and claims: `MESSAGING.md` and `README.md`

Phases 01 to 03 are done. **Start at phase 04**, the 100-startup scoreboard
post. Phase 04 must be live before phase 05 (Show HN).

## Every run

1. Read `STATE.md` first. Pick up from "Current Phase".
2. Do one phase, or one clear slice of it, per run.
3. Before finishing, append to the Phase Log in `STATE.md`: date, phase, what
   shipped, PR link or file path, tests run, and anything you assumed. Update
   "Phases Complete" and "Current Phase".

`STATE.md` is the only memory shared between runs. If it is not written
there, the next run does not know it.

## Guardrails

- Work on a `claude/` branch and open a pull request. Never push to `main`,
  never merge, never publish to npm, never create a release tag.
- Never post, comment, message, email or submit anything outside this repo,
  under any account. Outbound copy (Show HN, DMs, Reddit, Product Hunt) is
  written to `.planning/growth/outbox/` for Vin to post himself.
- Never change pricing, plan limits or Stripe configuration. Write options
  and a recommendation to the outbox instead.
- Never invent users, testimonials, statistics or download numbers. Every
  number in public copy comes from a scan you ran, with its date and CLI
  version, or from a source you link.
- Scores that name a company must come from a scan dated within 30 days of
  publication. Rescan before publishing older numbers.
- Keep README claims matched to the CLI version the README pins.
- Run `pnpm test` and the builds for any app you touched before opening a
  pull request. Do not open one with failing checks.
- If a phase is blocked (missing secret, missing data, a build you cannot
  fix), log the blocker in `STATE.md` and stop. Do not work around it.

## Development work

Keep it light until users are filing issues. Allowed without asking:

- Fixes for failing tests, builds or deploys
- Security updates (roadmap phase 07)
- Code a growth phase needs, such as the blog route for phase 04

Anything else (new features, new framework plugins, redesigns, refactors)
goes in the outbox as a one-paragraph proposal, not a pull request.

## Repo map

- `packages/core`, `packages/cli`: scanner and CLI
- `packages/*`: framework plugins
- `apps/marketing`: aeorank.dev (Astro). Scoreboard at `src/pages/scoreboard.astro`
- `apps/docs`: docs.aeorank.dev
- `apps/web`: dashboard, auth and billing
- `.github/workflows`: deploys, tests and scheduled jobs

## Tooling note

`AGENTS.md` and `.mcp.json` set up the Quantm workflow tool. Cloud sessions do
not load `.mcp.json`, so do not depend on Quantm loops there; follow this file
and the roadmap directly.
