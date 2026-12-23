---
title: MCP server
description: Use AEOrank from Claude, Cursor, VS Code or any MCP client to scan sites, rank fixes and generate the AI-readiness files.
---

`@aeorank/mcp` runs the same deterministic scanner as the CLI, locally, over the Model Context Protocol. No account is needed for the local tools.

## Install

**Claude Code**

```bash
claude mcp add aeorank -- npx -y @aeorank/mcp
```

**Claude Desktop, Cursor, VS Code, Windsurf** (`mcpServers` config):

```json
{
  "mcpServers": {
    "aeorank": {
      "command": "npx",
      "args": ["-y", "@aeorank/mcp"]
    }
  }
}
```

Then ask: *"Scan example.com with AEOrank and fix the top three issues in this repo."*

## Tools

| Tool | What it does |
|---|---|
| `scan_site` | Score (0–100), grade, five pillars, AI crawler access and the five highest-value fixes |
| `get_fixes` | Every failing or warning dimension, ranked by points it can add, with a hint |
| `generate_files` | The 8 generated files (llms.txt, schema.json, robots-patch.txt, …). `output_dir` writes them into your project |
| `check_ai_crawlers` | Fast robots.txt-only check for GPTBot, ClaudeBot, PerplexityBot, Google-Extended |
| `explain_dimension` | Weight and pillar for any of the 36 dimensions |

Scans are cached for 10 minutes, so `scan_site`, `get_fixes` and `generate_files` on the same URL agree with each other. `generate_files` only writes inside the server's working directory.

To scan a local dev server such as `http://localhost:3000`, set `AEORANK_ALLOW_PRIVATE=1` in the server's `env`.

## Account tools

Set `AEORANK_API_KEY` (an Agency plan [API key](/api/)) and four more tools appear: `list_sites`, `get_site_history`, `start_cloud_scan` and `get_cloud_scan`. Cloud scans count against your quota and update your dashboard, history and alerts.

```json
{
  "mcpServers": {
    "aeorank": {
      "command": "npx",
      "args": ["-y", "@aeorank/mcp"],
      "env": { "AEORANK_API_KEY": "aeo_live_..." }
    }
  }
}
```
