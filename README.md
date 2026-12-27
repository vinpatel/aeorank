<p align="center">
  <img src=".github/banner.svg" alt="AEOrank" width="100%" />
</p>

<h3 align="center">Your site ranks #1 on Google — but crawlers may still extract nothing.</h3>

<p align="center">
  <a href="https://www.npmjs.com/package/aeorank-cli"><img src="https://img.shields.io/npm/v/aeorank-cli?style=flat-square&color=E8590C&label=CLI" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/@aeorank/core"><img src="https://img.shields.io/npm/v/@aeorank/core?style=flat-square&color=E8590C&label=core" alt="core version"></a>
  <a href="https://github.com/marketplace/actions/aeorank-aeo-scanner"><img src="https://img.shields.io/badge/GitHub%20Action-Marketplace-blue?style=flat-square&logo=github" alt="GitHub Action"></a>
  <a href="https://github.com/apps/aeorank"><img src="https://img.shields.io/badge/GitHub%20App-Install-blue?style=flat-square&logo=github" alt="GitHub App"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="MIT License"></a>
  <a href="https://github.com/vinpatel/aeorank/stargazers"><img src="https://img.shields.io/github/stars/vinpatel/aeorank?style=flat-square&color=E8590C" alt="GitHub Stars"></a>
</p>

<!-- STATS_START -->
<!-- monthly npm downloads hidden until NPM_DOWNLOADS >= 1000 -->
<!-- STATS_END -->

<p align="center">
  <a href="https://aeorank.dev">Website</a> &nbsp;·&nbsp;
  <a href="https://docs.aeorank.dev">Docs</a> &nbsp;·&nbsp;
  <a href="https://docs.aeorank.dev/getting-started/">CLI scan</a> &nbsp;·&nbsp;
  <a href="https://app.aeorank.dev">Dashboard</a> &nbsp;·&nbsp;
  <a href="https://github.com/marketplace/actions/aeorank-aeo-scanner">GitHub Action</a> &nbsp;·&nbsp;
  <a href="https://github.com/apps/aeorank">GitHub App</a>
</p>

<!-- Claims on this page (36 dimensions in 5 pillars, 8 files plus the report, --fail-on-crawler-block) describe aeorank-cli 0.1.2. Re-check them against `--json` output when a new version ships. -->
```bash
npx aeorank-cli scan https://your-site.com
```

<p align="center">
  <img src=".github/demo.gif" alt="AEOrank CLI scanning stripe.com — 56/100 (C) with per-dimension breakdown and top recommendations" width="100%" />
</p>

<p align="center">
  <em>30-second scan · 36 dimensions · 8 files · CLI and Action can fail the PR if GPTBot is blocked</em>
</p>

## Why does this matter?

More people now find answers in ChatGPT, Perplexity, Claude and Google AI Overviews instead of a list of links. Those engines can only cite pages their crawlers are allowed to fetch and can parse. Traditional SEO tools don't check either.

AEOrank does.

## AEOrank vs the competition

Profound, Peec, Otterly, Scrunch, and Athena are **closed monitoring SaaS** (prompt tracking, brand mentions), typically **$89–$499/mo**. AEOrank is MIT, CLI/CI-first, and writes the 8 fix files. We do not promise citations.

| | AEOrank | Profound / Peec / Otterly / Scrunch / Athena |
|---|:---:|:---:|
| **Price** | **CLI free / Pro $29** | typically $89–$499/mo |
| **Open source** | ✅ MIT | ❌ closed |
| **CLI + CI** | ✅ Action + App | ❌ dashboards |
| **Framework plugins** | **11** | 0 |
| **Generates AI files** | ✅ 8 files | ❌ mention reports |
| **Scoring** | 36 deterministic dimensions | LLM prompt tracking |
| **Citation guarantee** | ❌ none | ❌ they monitor after the fact |
| **Self-hostable** | ✅ | ❌ |

## Three ways to use it

### 1. CLI — scan any URL

```bash
npx aeorank-cli scan https://your-site.com
```

JSON output for scripting:

```bash
npx aeorank-cli scan https://your-site.com --format json | jq '.score'
```

A successful human scan from this repo prints the score again with a copy-paste shields.io README badge, then writes `aeorank-report.md` and `aeorank-report.html` under `--output` (default `./aeorank-output`) and prints those paths. `--no-report` skips the files. `--format json` and `--json` stay machine-readable. An interactive TTY also prints one star line; `CI`, `--no-star-ask`, and `AEORANK_NO_STAR_ASK=1` keep it off.

### 2. GitHub App — zero-config PR checks

Install the [AEOrank GitHub App](https://github.com/apps/aeorank) on your repo. Every PR automatically gets an AEO score as a Check Run — no YAML, no config. The Check **fails if GPTBot (or ClaudeBot, PerplexityBot, Google-Extended) is blocked**. `fail-below` (score threshold) is **not** available on the App yet — use the Action for that.

### 3. GitHub Action — CI pipeline control

```yaml
name: AEO Score
on: [push, pull_request]

permissions:
  checks: write
  pull-requests: write
  contents: read

jobs:
  aeo:
    runs-on: ubuntu-latest
    steps:
      - uses: vinpatel/aeorank-action@v1
        with:
          url: https://your-site.com
          fail-below: 50
          fail-on-crawler-block: true  # fail the PR if GPTBot is blocked
          comment-on-pr: true          # sticky PR comment: score, badge, top findings
```

## 36 dimensions in 5 pillars

Each dimension scores 0–10 and carries a percentage weight (`weightPct`); the weights sum to 100. Grades: A+ ≥ 95, A ≥ 85, B ≥ 70, C ≥ 55, D ≥ 40, else F.

| Pillar | Weight | Dimensions |
|--------|-------:|------------|
| **Answer Readiness** | 26% | topical authority, original research & data, fact & data density, duplicate content, cross-page duplication, evidence packaging, citation-ready writing |
| **Content Structure** | 25% | content structure, answer-first formatting, Q&A format, direct answer density, query-answer alignment, tables & lists, definition patterns, entity disambiguation |
| **Trust & Authority** | 12% | E-E-A-T signals, citation anchors, internal linking |
| **Technical Foundation** | 25% | llms.txt, schema.org markup, AI crawler access, FAQ & speakable, meta descriptions, semantic HTML, extraction friction, image context, schema coverage |
| **AI Discovery** | 12% | sitemap, HTTPS & redirects, page freshness, content cannibalization, publishing velocity, content licensing, canonical URLs, RSS/Atom feed, visible dates |

Filter to one pillar with `--pillar <id>` (e.g. `--pillar technical-foundation`). `ai.txt` is not generated; the Content Licensing dimension checks whether `/ai.txt` exists.

## 8 generated files

These are the files `npx aeorank-cli` (npm **0.1.2**) actually writes (`generateFiles()` — no stubs, no `ai.txt`), alongside the shareable `aeorank-report.md` / `aeorank-report.html` (skip with `--no-report`):

| File | Purpose |
|------|---------|
| `llms.txt` | Site summary for LLM crawlers ([llmstxt.org](https://llmstxt.org) spec). Agent-docs hygiene, not a citation guarantee. |
| `llms-full.txt` | Full-context version with Q&A pairs and entity disambiguation |
| `CLAUDE.md` | Markdown context file for Claude |
| `schema.json` | JSON-LD structured data |
| `robots-patch.txt` | AI-specific robots.txt rules (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) |
| `faq-blocks.html` | FAQ with schema.org + speakable markup |
| `citation-anchors.html` | Deep-linkable citation anchors |
| `sitemap-ai.xml` | AI-optimized sitemap |

The CLI JSON (`--json`) includes a `dimensions` array of length **36**. Compare two runs with `npx aeorank-cli compare before.json after.json`. `aeorank-cli --version` prints the installed version.

### Fail the PR if GPTBot is blocked

Use the CLI flag `--fail-on-crawler-block` (exits `2`) or the **GitHub Action** input `fail-on-crawler-block`. Both fail when GPTBot, ClaudeBot, PerplexityBot, or Google-Extended is **disallowed** in `robots.txt`. A missing `robots.txt` is **unknown**, not blocked.

```bash
npx aeorank-cli scan https://your-site.com --fail-on-crawler-block
```

## Framework plugins

Drop-in AEO file generation. One config, the same 8 files the CLI writes, zero maintenance.

<p align="center">
  <a href="https://docs.aeorank.dev/frameworks/next/"><img src="https://img.shields.io/badge/Next.js-000?style=for-the-badge&logo=nextdotjs" alt="Next.js"></a>
  <a href="https://docs.aeorank.dev/frameworks/astro/"><img src="https://img.shields.io/badge/Astro-BC52EE?style=for-the-badge&logo=astro&logoColor=fff" alt="Astro"></a>
  <a href="https://docs.aeorank.dev/frameworks/nuxt/"><img src="https://img.shields.io/badge/Nuxt-00DC82?style=for-the-badge&logo=nuxtdotjs&logoColor=fff" alt="Nuxt"></a>
  <a href="https://docs.aeorank.dev/frameworks/remix/"><img src="https://img.shields.io/badge/Remix-000?style=for-the-badge&logo=remix" alt="Remix"></a>
  <a href="https://docs.aeorank.dev/frameworks/sveltekit/"><img src="https://img.shields.io/badge/SvelteKit-FF3E00?style=for-the-badge&logo=svelte&logoColor=fff" alt="SvelteKit"></a>
  <a href="https://docs.aeorank.dev/frameworks/gatsby/"><img src="https://img.shields.io/badge/Gatsby-663399?style=for-the-badge&logo=gatsby&logoColor=fff" alt="Gatsby"></a>
  <a href="https://docs.aeorank.dev/frameworks/shopify/"><img src="https://img.shields.io/badge/Shopify-7AB55C?style=for-the-badge&logo=shopify&logoColor=fff" alt="Shopify"></a>
  <a href="https://docs.aeorank.dev/frameworks/11ty/"><img src="https://img.shields.io/badge/11ty-000?style=for-the-badge&logo=eleventy" alt="11ty"></a>
  <a href="https://docs.aeorank.dev/frameworks/vitepress/"><img src="https://img.shields.io/badge/VitePress-646CFF?style=for-the-badge&logo=vite&logoColor=fff" alt="VitePress"></a>
  <a href="https://docs.aeorank.dev/frameworks/docusaurus/"><img src="https://img.shields.io/badge/Docusaurus-3ECC5F?style=for-the-badge&logo=docusaurus&logoColor=fff" alt="Docusaurus"></a>
  <a href="https://docs.aeorank.dev/frameworks/wordpress/"><img src="https://img.shields.io/badge/WordPress-21759B?style=for-the-badge&logo=wordpress&logoColor=fff" alt="WordPress"></a>
</p>

```bash
npm install @aeorank/next    # or @aeorank/astro, @aeorank/nuxt, etc.
```

```ts
// next.config.ts
import { withAeorank } from "@aeorank/next";

export default withAeorank({
  siteName: "My Site",
  siteUrl: "https://example.com",
  description: "What my site does.",
});
// → The 8 generated AEO files now served at your site root
```

## Hosted dashboard

The CLI above needs no account. The hosted dashboard at [app.aeorank.dev](https://app.aeorank.dev) adds scan history, scheduled rescans and more sites and scans:

- Add a public URL → 36-dimension breakdown
- Download the 8 generated files as a ZIP
- Free: 1 site, 3 scans/month (CLI stays unlimited)
- Pro $29/mo: 5 sites, 50 scans/month
- Agency $99/mo: 50 sites, 500 scans/month

Monthly, cancel any time. See [pricing](https://aeorank.dev/pricing), [terms](https://aeorank.dev/terms) and [refunds](https://aeorank.dev/refund).

## Packages

| Package | Description |
|---------|-------------|
| [`aeorank-cli`](https://www.npmjs.com/package/aeorank-cli) | CLI — `npx aeorank-cli scan <url>` |
| [`@aeorank/core`](https://www.npmjs.com/package/@aeorank/core) | Core scanning + scoring engine |
| [`@aeorank/next`](https://www.npmjs.com/package/@aeorank/next) | Next.js plugin |
| [`@aeorank/astro`](https://www.npmjs.com/package/@aeorank/astro) | Astro integration |
| [`@aeorank/nuxt`](https://www.npmjs.com/package/@aeorank/nuxt) | Nuxt module |
| [`@aeorank/remix`](https://www.npmjs.com/package/@aeorank/remix) | Remix plugin |
| [`@aeorank/sveltekit`](https://www.npmjs.com/package/@aeorank/sveltekit) | SvelteKit plugin |
| [`@aeorank/gatsby`](https://www.npmjs.com/package/@aeorank/gatsby) | Gatsby plugin |
| [`@aeorank/shopify`](https://www.npmjs.com/package/@aeorank/shopify) | Shopify Hydrogen plugin |
| [`@aeorank/11ty`](https://www.npmjs.com/package/@aeorank/11ty) | Eleventy plugin |
| [`@aeorank/vitepress`](https://www.npmjs.com/package/@aeorank/vitepress) | VitePress plugin |
| [`@aeorank/docusaurus`](https://www.npmjs.com/package/@aeorank/docusaurus) | Docusaurus plugin |

## Live Demo

See [DEMO.md](./DEMO.md) for today's auto-generated scan.

Last updated: December 26, 2026

## Star History

Star if you want a **deterministic CI gate** and the **8 fix files** `aeorank-cli` actually writes — not another mention dashboard.

<a href="https://www.star-history.com/#vinpatel/aeorank&Date">

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=vinpatel/aeorank&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=vinpatel/aeorank&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=vinpatel/aeorank&type=Date" />
  </picture>
</a>

## Contributing

We ship fast and merge fast. New framework plugins, new scoring criteria, and real-world bug reports are especially welcome.

- 👀 Browse [good first issues](https://github.com/vinpatel/aeorank/labels/good%20first%20issue) — concrete, small, well-scoped.
- 📖 Read [CONTRIBUTING.md](./CONTRIBUTING.md) — repo layout, PR expectations, local setup.
- 💬 Ask in [Discussions](https://github.com/vinpatel/aeorank/discussions) — ideas, questions, show-and-tell.
- 🔒 Report vulnerabilities privately via [Security Advisories](https://github.com/vinpatel/aeorank/security/advisories/new).

```bash
git clone https://github.com/vinpatel/aeorank.git
cd aeorank
pnpm install
pnpm test    # core + CLI + plugins
```

## Share

If AEOrank saved you a closed monitoring subscription, the best thank-you is a star plus sending it to one person who also needs a fix/CLI/CI tool.

[![Tweet](https://img.shields.io/badge/Share-on%20X-000000?style=flat-square&logo=x&logoColor=white)](https://twitter.com/intent/tweet?text=Others%20monitor.%20AEOrank%20fixes.%20MIT%20CLI%2FCI%3A%2036%20dimensions%2C%208%20fix%20files.%20No%20citation%20promises.%20npx%20aeorank-cli%20scan%20https%3A%2F%2Fyour-site.com&url=https%3A%2F%2Fgithub.com%2Fvinpatel%2Faeorank)
[![Share on Hacker News](https://img.shields.io/badge/Share-on%20Hacker%20News-FF6600?style=flat-square&logo=ycombinator&logoColor=white)](https://news.ycombinator.com/submitlink?u=https%3A%2F%2Fgithub.com%2Fvinpatel%2Faeorank&t=AEOrank%20%E2%80%94%20MIT%20CLI%2FCI%20for%20AI%20visibility%20%2836%20dimensions%2C%208%20fix%20files%29)
[![Share on Reddit](https://img.shields.io/badge/Share-on%20Reddit-FF4500?style=flat-square&logo=reddit&logoColor=white)](https://www.reddit.com/submit?url=https%3A%2F%2Fgithub.com%2Fvinpatel%2Faeorank&title=AEOrank%20%E2%80%94%20MIT%20AI-visibility%20CLI%20%2836%20dimensions%2C%208%20fix%20files%29%20vs%20closed%20monitors)
[![Share on LinkedIn](https://img.shields.io/badge/Share-on%20LinkedIn-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fgithub.com%2Fvinpatel%2Faeorank)

## License

[MIT](LICENSE) — built by [Vin Patel](https://github.com/vinpatel).

