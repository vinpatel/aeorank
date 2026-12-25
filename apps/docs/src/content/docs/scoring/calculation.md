---
title: How Scores Work
description: How aeorank-cli turns 36 weighted dimensions into a 0–100 score.
---

`npx aeorank-cli scan` produces a 0–100 score from **36 dimensions** in 5 pillars. Each dimension is scored 0–10 and has a percentage weight (`weightPct`). The weights sum to 100.

## How it works

1. Crawl up to **200** pages by default. `--max-pages` lowers the cap; 200 is also the maximum.
2. Score the [36 dimensions](/scoring/dimensions/).
3. Combine them into one 0–100 score and a [letter grade](/scoring/grades/).

Same URL, same HTML → same score. No LLM judge.

## The formula

```
score = round( Σ (dimension score / 10) × weightPct )
```

Because the weights sum to 100, a site that scores 10/10 everywhere gets 100.

**Topical authority gate.** If `topic-coherence` (Topical Authority) scores below 6/10, the site score is capped at that dimension's score × 10. For example, Topical Authority 4/10 caps the total at 40, whatever the other dimensions score.

## Pillar weights

| Pillar | Dimensions | Weight |
|--------|-----------:|-------:|
| Answer Readiness | 7 | 26% |
| Content Structure | 8 | 25% |
| Trust & Authority | 3 | 12% |
| Technical Foundation | 9 | 25% |
| AI Discovery | 9 | 12% |

Per-dimension weights are in the [catalog](/scoring/dimensions-catalog/).

## Status per dimension

| Status | Dimension score |
|--------|-----------------|
| Pass | 7/10 or more |
| Warn | 4/10 up to 7/10 |
| Fail | below 4/10 |

## Per-page scores

25 of the 36 dimensions can be scored on a single page. The rest (such as `llms-txt`, `ai-crawler-access`, `sitemap`) are site-level only. A page score is the weighted average of the page-level dimensions, scaled to **0–75**. A page with 3 or more repeated paragraphs is capped at 26/75. `--page <path>` prints one page's score.

## Improving the score

Fix **crawler access** first (allow GPTBot and peers in `robots.txt`), then ship the [8 generated files](/files/llms-txt/). Then work the highest-weight dimensions that fail. That is technical readiness, not a citation guarantee.
