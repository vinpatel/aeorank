---
title: compare
description: Compare two aeorank-cli JSON scan results, overall and per dimension.
---

`aeorank-cli compare` reads two JSON scan results and prints the score change, overall and per dimension.

## Usage

```bash
npx aeorank-cli compare <before.json> <after.json>
```

Save scans as JSON first:

```bash
npx aeorank-cli scan https://your-site.com --json --no-files --no-report > before.json
# ...deploy fixes...
npx aeorank-cli scan https://your-site.com --json --no-files --no-report > after.json
npx aeorank-cli compare before.json after.json
```

## Output

- **Overall:** before score → after score, with the change in points.
- **Per dimension:** for each dimension in the `after` file, before score → after score and the change. A dimension missing from the `before` file counts as 0 there.

The command exits with code 1 if either file is missing or is not valid JSON.

Score movement is technical readiness, not a citation timeline.
