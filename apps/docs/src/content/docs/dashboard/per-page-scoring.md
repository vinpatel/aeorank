---
title: Per-Page Scoring
description: See how each individual page on your site scores across AEO dimensions.
---

AEOrank's hosted dashboard shows per-page rows for the page-level subset of the **36** dimensions. It uses the same scoring core as `aeorank-cli`; the CLI equivalent is `aeorank-cli scan <url> --page <path>`.

## How it works

After a scan completes, the dashboard shows a **Per-Page Scores** table below the dimension breakdown. Each page gets its own score out of **75** and a letter grade (A+ through F).

Page scores use only the 25 dimensions that can be measured on a single page. The weighted average of those is scaled to 0–75. A page with 3 or more repeated paragraphs is capped at 26/75. See [How Scores Work](/scoring/calculation/#per-page-scores).

### Page-level dimensions (25)

| Pillar | Dimensions |
|--------|------------|
| Answer Readiness | Fact & Data Density, Duplicate Content, Evidence Packaging, Citation-Ready Writing |
| Content Structure | Content Structure, Answer-First Formatting, Q&A Content Format, Direct Answer Density, Query-Answer Alignment, Tables & Lists, Definition Patterns, Entity Disambiguation |
| Trust & Authority | E-E-A-T Signals, Citation Anchors, Internal Linking |
| Technical Foundation | Schema.org Markup, Meta Descriptions, Semantic HTML, Extraction Friction, Image Context for AI, Schema Coverage |
| AI Discovery | Page Freshness, Content Cannibalization, Canonical URLs, Visible Date Signals |

### Site-level dimensions (11)

These are scored only for the whole site, not per page:

- Topical Authority, Original Research & Data, Cross-Page Duplication
- llms.txt Presence, AI Crawler Access, FAQ & Speakable
- Sitemap Presence, HTTPS & Redirects, Publishing Velocity, Content Licensing, RSS/Atom Feed

## Using per-page scores

The table sorts by **worst score first** by default — so you can immediately see which pages need the most work. You can also sort by URL.

For sites with more than 10 pages, click **Show all** to expand the full list.
