# @aeorank/mcp

MCP server for [AEOrank](https://aeorank.dev). Scan any site for AI-search readiness, get ranked deterministic fixes, and generate `llms.txt`, `schema.json`, `robots-patch.txt` and the other fix files from Claude, Cursor, VS Code or any MCP client.

```bash
claude mcp add aeorank -- npx -y @aeorank/mcp
```

Or in an `mcpServers` config:

```json
{ "mcpServers": { "aeorank": { "command": "npx", "args": ["-y", "@aeorank/mcp"] } } }
```

Tools: `scan_site`, `get_fixes`, `generate_files`, `check_ai_crawlers`, `explain_dimension`. With `AEORANK_API_KEY` set (Agency plan): `list_sites`, `get_site_history`, `start_cloud_scan`, `get_cloud_scan`.

Docs: https://docs.aeorank.dev/mcp/ · MIT
