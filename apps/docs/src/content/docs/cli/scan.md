---
title: "aeorank scan"
description: Scan a URL with aeorank-cli — 36 dimensions in 5 pillars, 8 fix files and a shareable report.
---

`npx aeorank-cli scan <url>` scores **36 dimensions** in 5 pillars, writes the **8 fix files**, and writes a shareable report (`aeorank-report.md` and `aeorank-report.html`).

## Usage

```bash
npx aeorank-cli scan <url> [options]
```

## Options

| Flag | Default | Description |
|------|---------|-------------|
| `-f, --format <type>` | `human` | `human` or `json` |
| `--json` | off | Same as `--format json` |
| `-o, --output <dir>` | `./aeorank-output` | Where to write the 8 files and the report |
| `--max-pages <n>` | `200` | Crawl cap (200 is also the maximum) |
| `-v, --verbose` | off | Show detailed scan progress |
| `--overwrite` | off | Replace existing files in the output directory |
| `--no-files` | off | Skip writing the 8 generated files |
| `--no-report` | off | Skip writing `aeorank-report.md` and `aeorank-report.html` |
| `--no-star-ask` | off | Do not print the GitHub star line after a successful scan |
| `-c, --config <path>` | `./aeorank.config.js` if present | Config file. See [Configuration](/cli/configuration/) |
| `-b, --browser` | off | Render JavaScript pages (SPAs) with Playwright. Needs `npm i playwright` |
| `--pillar <id>` | — | Show one pillar: `answer-readiness`, `content-structure`, `trust-authority`, `technical-foundation`, `ai-discovery` |
| `--page <path>` | — | Show the score for one page path, e.g. `/about` |
| `--fail-on-crawler-block` | off | Exit with code **2** if GPTBot, ClaudeBot, PerplexityBot or Google-Extended is disallowed in `robots.txt` |

A missing `robots.txt` is **unknown**, not blocked, so it does not trigger `--fail-on-crawler-block`.

`aeorank-cli --version` prints the installed version.

## Examples

```bash
npx aeorank-cli scan https://your-site.com
npx aeorank-cli scan https://your-site.com --json --no-files
npx aeorank-cli scan https://your-site.com --pillar technical-foundation
npx aeorank-cli scan https://your-site.com --page /pricing
npx aeorank-cli scan https://your-site.com --fail-on-crawler-block
```

## Output

Human output starts with the AI crawler table, then the score, grade, and dimensions grouped by pillar with their weights.

Files go to `--output` (default `./aeorank-output`): the [8 generated files](/files/llms-txt/) unless `--no-files`, and `aeorank-report.md` / `aeorank-report.html` unless `--no-report`. The report is written in human output mode only. If the output directory already has files, the scan stops unless you pass `--overwrite`.

## JSON

`--json` (or `--format json`) prints the full scan result. Key fields:

| Field | Description |
|-------|-------------|
| `score`, `grade` | 0–100 score and letter grade |
| `dimensions` | Array of 36 dimensions (fewer with `--pillar`) |
| `dimensionCount` | `dimensions.length` |
| `generatedFiles` | Names of the 8 generated files |
| `crawlerAccess` | AI crawler name (GPTBot, ClaudeBot, PerplexityBot, Google-Extended, …) → `allow` / `block` / `unknown` |
| `crawlerGate` | `checkedBots`, `blockedBots`, `unknownBots`, `failed`, `robotsTxt` (`present` / `missing`) |
| `pageScores` | Per-page scores (0–75) |
| `pagesScanned`, `url`, `version` | Scan metadata and CLI version |

Each dimension has `id`, `name`, `score`, `maxScore`, `weightPct`, `status` (`pass` / `warn` / `fail`), `hint`.

With `--page <path>`, JSON output is that single page's score instead.

## Honest claims

Crawler allowlists matter. `llms.txt` is agent-docs hygiene, not a citation guarantee. We do not promise citations.
