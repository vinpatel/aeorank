---
title: Quick Start
description: First AEO scan with aeorank-cli.
---

Get a score, the 8 fix files and a shareable report in a few minutes.

## Prerequisites

- **Node.js 20** or later
- A public website URL

## Step 1: Scan

```bash
npx aeorank-cli scan https://your-site.com
```

The CLI crawls up to **200** pages by default (`--max-pages` lowers it), scores **36 dimensions** in 5 pillars, and writes **8 files** plus a report (`aeorank-report.md` / `aeorank-report.html`).

## Step 2: Read the score

You’ll see the AI crawler table, a 0–100 score, a letter grade, and the 36 dimensions grouped by pillar with their percentage weights. See [36 dimensions](/scoring/dimensions/).

Illustrative shape (not a live transcript of your site):

```
Scanning https://your-site.com...
AEO Score: 42/100 (D)
36 dimensions · 8 generated files
→ 8 files written to ./aeorank-output/
```

## Step 3: The 8 files

`./aeorank-output/` contains these 8 files:

| File | What it does |
|------|-------------|
| `llms.txt` | Agent-readable site map — not a citation guarantee |
| `llms-full.txt` | Longer extract |
| `CLAUDE.md` | Context for coding agents |
| `schema.json` | JSON-LD |
| `robots-patch.txt` | Allow rules for GPTBot and peers |
| `faq-blocks.html` | FAQ / speakable markup |
| `citation-anchors.html` | Heading anchors |
| `sitemap-ai.xml` | Sitemap stub |

It also contains `aeorank-report.md` and `aeorank-report.html`, a shareable summary of the scan (skip with `--no-report`). Not written: `ai.txt`, `answers.json`.

## Step 4: Deploy

1. `llms.txt` / `llms-full.txt` / `sitemap-ai.xml` → site root
2. `schema.json` → JSON-LD in the document
3. `robots-patch.txt` → merge into `robots.txt`
4. HTML snippets → relevant pages

Rescan after deploy. Score change is technical readiness, not a citation timeline.

## CI

To fail a build when GPTBot (or ClaudeBot, PerplexityBot, Google-Extended) is **blocked**, add `--fail-on-crawler-block` (exit code 2), or use the [GitHub Action](/github-action/), whose `fail-on-crawler-block` input defaults to `true`. A missing `robots.txt` is unknown, not blocked.
