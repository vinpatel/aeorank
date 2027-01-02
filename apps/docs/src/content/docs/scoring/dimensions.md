---
title: 37 dimensions
description: The 37 dimensions aeorank-cli scores, grouped into 5 pillars with percentage weights.
---

`npx aeorank-cli scan` scores **37 dimensions** in **5 pillars**. Each dimension is scored 0–10 and carries a percentage weight (`weightPct`). The 37 weights sum to 100. Full descriptions are in the [dimension catalog](/scoring/dimensions-catalog/).

This is technical readiness (crawler access + extractability), **not** a citation rank.

JSON output has a `dimensions` array (37 entries) and a `dimensionCount` field. Each entry has `id`, `name`, `score`, `maxScore`, `weightPct`, `status`, `hint`. Use `--pillar <id>` to show one pillar.

## Pillars

| Pillar | `--pillar` id | Dimensions | Total weight |
|--------|---------------|-----------:|-------------:|
| Answer Readiness | `answer-readiness` | 7 | 26% |
| Content Structure | `content-structure` | 8 | 25% |
| Trust & Authority | `trust-authority` | 4 | 12% |
| Technical Foundation | `technical-foundation` | 9 | 25% |
| AI Discovery | `ai-discovery` | 9 | 12% |

## Answer Readiness (26%)

| ID | Name | Weight |
|----|------|-------:|
| `topic-coherence` | Topical Authority | 7% |
| `original-data` | Original Research & Data | 5% |
| `fact-density` | Fact & Data Density | 4% |
| `duplicate-content` | Duplicate Content | 4% |
| `cross-page-duplication` | Cross-Page Duplication | 2% |
| `evidence-packaging` | Evidence Packaging | 2% |
| `citation-ready-writing` | Citation-Ready Writing | 2% |

`topic-coherence` also gates the total: below 6/10, the site score is capped. See [How Scores Work](/scoring/calculation/).

## Content Structure (25%)

| ID | Name | Weight |
|----|------|-------:|
| `content-structure` | Content Structure | 5% |
| `answer-first` | Answer-First Formatting | 4% |
| `qa-format` | Q&A Content Format | 4% |
| `direct-answer-density` | Direct Answer Density | 4% |
| `query-answer-alignment` | Query-Answer Alignment | 2% |
| `tables-lists` | Tables & Lists | 2% |
| `definition-patterns` | Definition Patterns | 2% |
| `entity-disambiguation` | Entity Disambiguation | 2% |

## Trust & Authority (12%)

| ID | Name | Weight |
|----|------|-------:|
| `eeat-signals` | E-E-A-T Signals | 5% |
| `internal-linking` | Internal Linking | 4% |
| `citation-anchors` | Citation Anchors | 2% |
| `humans-txt` | humans.txt Presence | 1% |

## Technical Foundation (25%)

| ID | Name | Weight |
|----|------|-------:|
| `llms-txt` | llms.txt Presence | 5% |
| `faq-speakable` | FAQ & Speakable | 5% |
| `schema-markup` | Schema.org Markup | 4% |
| `ai-crawler-access` | AI Crawler Access | 3% |
| `meta-descriptions` | Meta Descriptions | 2% |
| `semantic-html` | Semantic HTML | 2% |
| `extraction-friction` | Extraction Friction | 2% |
| `image-context` | Image Context for AI | 1% |
| `schema-coverage` | Schema Coverage | 1% |

`ai-crawler-access` reads `robots.txt` for GPTBot, ClaudeBot, PerplexityBot and Google-Extended. Each bot is allow / block / unknown. A missing `robots.txt` is **unknown**, not blocked. `--fail-on-crawler-block` exits with code 2 when one of those bots is **disallowed**.

## AI Discovery (12%)

| ID | Name | Weight |
|----|------|-------:|
| `content-cannibalization` | Content Cannibalization | 2% |
| `https-redirects` | HTTPS & Redirects | 2% |
| `page-freshness` | Page Freshness | 2% |
| `publishing-velocity` | Publishing Velocity | 1% |
| `content-licensing` | Content Licensing | 1% |
| `canonical-urls` | Canonical URLs | 1% |
| `sitemap` | Sitemap Presence | 1% |
| `rss-feed` | RSS/Atom Feed | 1% |
| `visible-dates` | Visible Date Signals | 1% |

`content-licensing` checks for a `/ai.txt` file and `license` / `usageInfo` in schema.org data. The CLI does not generate `ai.txt`; see [ai.txt](/files/ai-txt/).
