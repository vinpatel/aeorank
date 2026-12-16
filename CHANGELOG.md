# Changelog

All notable changes to [`aeorank-cli`](https://www.npmjs.com/package/aeorank-cli) and
[`@aeorank/core`](https://www.npmjs.com/package/@aeorank/core) are documented here.
The CLI bundles `@aeorank/core` and also depends on the published core package.

Versions follow [Semantic Versioning](https://semver.org/). Releases are tagged `vX.Y.Z`
(see [RELEASING.md](./RELEASING.md)). Pushing the tag publishes core first, then the CLI.

## Unreleased

- QStash worker routes reject missing or invalid signatures and refuse to run when signing keys are unset.
- HTTP fetches no longer follow a redirect onto a private, loopback, or link-local address.
- Sitemap Presence reads `/sitemap.xml`, `Sitemap:` lines in robots.txt, and a bounded sitemap index. A found sitemap is no longer discarded before scoring.
- Scans cap response bodies, links per page, sitemap-index children, and the page budget so a huge or hostile page ends as a partial result instead of running out of memory.

## 0.1.2

Prepared in the repo. npm `latest` is still `aeorank-cli@0.1.1` and `@aeorank/core@0.0.1`
until the `v0.1.2` tag is pushed. Nothing in this version is published by opening the pull request.

> **Scores change.** The scoring model was rebuilt, so a site scanned with 0.1.1 and with
> 0.1.2 gets a different score and grade. Do not compare scores across this boundary.

### Shareable output

- A successful human scan prints the score and a copy-paste shields.io README badge.
  The badge color follows the letter-grade bands (A+ brightgreen, A green, B yellowgreen,
  C yellow, D orange, F red). The link target is `https://github.com/vinpatel/aeorank`.
  There is no hosted report URL.
- The same run writes `aeorank-report.md` and `aeorank-report.html` under `--output`
  (default `./aeorank-output`) and prints their paths. `--no-report` skips the files.
  `--format json` and `--json` do not write them.
- `aeorank <url>` is the default command, and the package bin also installs `aeorank`
  next to `aeorank-cli`.
- After a successful interactive run, one dim line asks for a GitHub star. It stays off
  when `CI` is set, when stdout is not a TTY, with `--json` or `--format json`, with
  `--no-star-ask`, or with `AEORANK_NO_STAR_ASK=1`.

### GitHub Action

- `comment-on-pr` defaults to `true`. On `pull_request` the action posts or updates one
  sticky comment with the score, the README badge, and the top findings, using
  `GITHUB_TOKEN` (`pull-requests: write`). `fail-on-crawler-block` is unchanged.

### Scoring

- **36 dimensions in 5 pillars** (was 12, ungrouped). Pillars: Answer Readiness,
  Content Structure, Trust & Authority, Technical Foundation, AI Discovery.
- New dimensions: Topical Authority, Original Research & Data, Fact & Data Density,
  Duplicate Content, Cross-Page Duplication, Evidence Packaging, Citation-Ready Writing,
  Q&A Content Format, Direct Answer Density, Query-Answer Alignment, Tables & Lists,
  Definition Patterns, Entity Disambiguation, Internal Linking, Semantic HTML,
  Extraction Friction, Image Context for AI, Schema Coverage, Content Cannibalization,
  Publishing Velocity, Content Licensing, Canonical URLs, RSS/Atom Feed, Visible Date Signals.
- Weights are explicit percentages (`weightPct`, summing to 100) instead of
  high / medium / low buckets.
- **Coherence gate:** a Topical Authority score below 6/10 caps the overall score at
  that score × 10 (e.g. 4/10 caps the site at 40).
- **Per-page scores** (`pageScores` in JSON) on a 0–75 scale using page-level dimensions
  only. A page with 3 or more duplicated paragraph blocks is capped at 35% of the maximum.

### CLI

- `scan --pillar <id>` filters the dimension table to one pillar; the human table is now
  grouped by pillar with pillar aggregates.
- `scan --page <path>` shows the score for a single scanned page.
- `scan --browser` renders JavaScript-heavy pages (SPAs) with Playwright. Playwright is an
  optional peer dependency: install it separately (`npm install playwright`).
- `scan --fail-on-crawler-block` exits with code **2** when GPTBot, ClaudeBot,
  PerplexityBot or Google-Extended is explicitly disallowed in robots.txt. A missing
  robots.txt is reported as unknown, not blocked. Human output now leads with a crawler
  access table.
- New `compare <before.json> <after.json>` command diffs two JSON scan results.
- JSON output adds `crawlerAccess`, `crawlerGate`, `dimensionCount`, `generatedFiles`
  and `version`.
- `aeorank-cli -V` reports the real package version (0.1.0 and 0.1.1 printed `0.0.1`).

### Scanner

- Large sites are sampled across path sections instead of taking the first N URLs.
- robots.txt `Crawl-delay` is honoured but capped at 2 seconds, and the page budget shrinks
  when a crawl delay is active, to stop scans timing out.

### Generated files

- Still 8 files by default: `llms.txt`, `llms-full.txt`, `CLAUDE.md`, `schema.json`,
  `robots-patch.txt`, `faq-blocks.html`, `citation-anchors.html`, `sitemap-ai.xml`.
- Each file carries a `Generated by AEOrank · aeorank.dev` attribution line.
- `llms-full.txt` now includes Q&A pairs, definitions and entity disambiguation.

### Packaging

- `@aeorank/core` and `aeorank-cli` are both `0.1.2`. A `v0.1.2` tag publishes core first,
  then the CLI, with npm provenance when `NPM_TOKEN` is set. The packed CLI depends on
  `@aeorank/core@0.1.2` (`workspace:*` is rewritten at publish time). Core stays bundled
  into `dist/` as well.
- CLI package metadata (description, license, repository, homepage, keywords) added.
  Provenance needs the `repository` field on both packages.

## 0.1.1 — 2026-03-15

- Fix: the ESM bundle crashed on bundled CommonJS `require` calls; `dist/index.js` now
  defines `require` via `createRequire`.

## 0.1.0 — 2026-03-15

- First public release.
- `aeorank-cli scan <url>` scores a site on 12 AEO dimensions (high / medium / low weights)
  and prints a 0–100 score with a letter grade, as a human table or `--format json`.
- Writes 8 files to `./aeorank-output` (`--output`, `--overwrite`, `--no-files`).
- `aeorank-cli init` creates `aeorank.config.js`; `--config` loads one.
