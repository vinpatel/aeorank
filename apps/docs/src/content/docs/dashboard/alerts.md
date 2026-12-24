---
title: Alerts
description: Get an email, Slack message or signed webhook when a site's AEO score drops, an AI crawler gets blocked, or a scan fails.
---

Alerts run after every scan, including [auto-rescans](/dashboard/auto-rescan/). Each scan is compared with the previous completed scan of the same site. Set them up in the dashboard under **Alerts & API** (`/settings`).

## Events

| Event | Fires when |
|---|---|
| `score.dropped` | The score fell by at least the channel's threshold (default 5 points) |
| `crawler.blocked` | robots.txt now disallows an AI crawler that was not blocked before (GPTBot, ClaudeBot, PerplexityBot, Google-Extended, …) |
| `scan.failed` | The scan errored |
| `scan.completed` | Any scan finished (off by default) |

A channel can watch all sites or one site. Use **Test** to send a sample event.

## Channels

- **Email** and **Slack** (an incoming webhook URL from `hooks.slack.com`) work on every plan.
- **Webhooks** are included on the Agency plan.

## Webhook format

AEOrank sends `POST` with `Content-Type: application/json`:

```json
{
  "event": "score.dropped",
  "data": {
    "type": "score.dropped",
    "site": { "id": "…", "url": "https://example.com/" },
    "scan": { "id": "…", "score": 64, "grade": "C" },
    "previous_score": 72,
    "score_drop": 8,
    "dashboard_url": "https://app.aeorank.dev/sites/…",
    "occurred_at": "2026-12-22T06:00:12.000Z"
  }
}
```

Headers: `X-AEOrank-Event` and `X-AEOrank-Signature: t=<unix seconds>,v1=<hex>`, where `v1` is HMAC-SHA256 of `<t>.<raw body>` with the signing secret shown when you created the webhook. Verify it and reject old timestamps:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(rawBody, header, secret, toleranceSec = 300) {
  const { t, v1 } = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  return v1.length === expected.length && timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
}
```

Endpoints must use `https://`, answer `2xx` within 5 seconds, and resolve to a public address. Redirects are not followed. The last delivery time and error show next to each channel.
