---
title: REST API
description: Start scans, read scores and history, and pull generated files from AEOrank over HTTP.
---

The REST API is included on the **Agency** plan. Create a key in the dashboard under **Alerts & API** (`/settings`). The key is shown once; AEOrank stores only its SHA-256 hash.

```bash
export AEORANK_API_KEY=aeo_live_...
curl -s https://app.aeorank.dev/api/v1/me -H "Authorization: Bearer $AEORANK_API_KEY"
```

Send the key as `Authorization: Bearer <key>` (or `X-API-Key: <key>`). Every API scan counts against the same monthly scan and site quotas as the dashboard.

## Endpoints

| Method | Path | What it does |
|---|---|---|
| `GET` | `/api/v1/me` | Plan and quota usage |
| `POST` | `/api/v1/scans` | Start a scan. Body `{ "url": "https://example.com" }`. Returns `202` with `id` and `status_url` |
| `POST` | `/api/v1/scans/bulk` | Start up to 25 scans. Body `{ "urls": [...] }`. One result per URL, in order |
| `GET` | `/api/v1/scans/{id}` | Status, score, grade, 36 dimensions, crawler access. `?include=files,pages` adds the generated files and per-page scores |
| `GET` | `/api/v1/sites` | Your sites with their latest completed score |
| `GET` | `/api/v1/sites/{id}/scans?limit=20` | Score history, newest first (max 100) |

Scans run asynchronously. Poll `status_url` until `status` is `complete` or `error`; a scan usually finishes in under a minute.

```bash
SCAN=$(curl -s -X POST https://app.aeorank.dev/api/v1/scans \
  -H "Authorization: Bearer $AEORANK_API_KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}' | jq -r .id)

curl -s "https://app.aeorank.dev/api/v1/scans/$SCAN?include=files" \
  -H "Authorization: Bearer $AEORANK_API_KEY" | jq '{status, score, grade}'
```

## Errors

Errors return `{ "error": { "code": "...", "message": "..." } }`.

| Status | Code | Meaning |
|---|---|---|
| 400 | `bad_request` | Invalid body or URL (private and loopback hosts are refused) |
| 401 | `unauthorized` | Missing, malformed or revoked key |
| 403 | `plan_required` | The key's owner is not on the Agency plan |
| 403 | `scan_limit` / `site_limit` | Monthly scan quota or site limit reached |
| 404 | `not_found` | No such scan or site in your account |

Revoke a key at any time from the dashboard; it stops working immediately.
