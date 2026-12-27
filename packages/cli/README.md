# aeorank-cli

Score any website for AI-engine visibility (AEO) and generate the files that fix what it finds. Open source (MIT). It needs no account and sends no telemetry.

```bash
npx aeorank-cli scan https://example.com
```

## What it does

- **Scores 36 dimensions across 5 pillars:** answer readiness, content structure, trust and authority, technical foundation, and AI discovery. You get a 0–100 score with a letter grade, plus a fix for every dimension that loses points.
- **Writes 8 fix files** to `./aeorank-output`: `llms.txt`, `llms-full.txt`, `CLAUDE.md`, `schema.json`, `robots-patch.txt`, `faq-blocks.html`, `citation-anchors.html` and `sitemap-ai.xml`. It also writes a shareable report in Markdown and HTML.
- **Checks AI crawler access.** It reads `robots.txt` for GPTBot, ClaudeBot, PerplexityBot and Google-Extended, and can fail CI when one of them is blocked.

The scan is deterministic: it fetches pages and applies rules, with no LLM calls. The same site gives the same score.

## Usage

```bash
aeorank-cli scan https://example.com                 # human-readable report + files
aeorank-cli scan https://example.com --json          # machine-readable result
aeorank-cli scan https://example.com --no-files      # score only
aeorank-cli scan https://example.com --browser       # render JS-heavy sites (needs: npm i playwright)
aeorank-cli scan https://example.com --fail-on-crawler-block   # exit 2 if an AI crawler is blocked
aeorank-cli compare before.json after.json           # diff two --json results
aeorank-cli init                                     # create aeorank.config.js
```

Run `aeorank-cli scan --help` for every option.

## In CI

```yaml
- uses: vinpatel/aeorank-action@v1
  with:
    url: https://example.com
    fail-on-crawler-block: true
```

## Links

- Docs: https://docs.aeorank.dev
- Source and issues: https://github.com/vinpatel/aeorank
- Hosted dashboard (history, alerts, multiple sites): https://aeorank.dev

Requires Node.js 20 or later.
