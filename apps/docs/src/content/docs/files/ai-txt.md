---
title: ai.txt (scored, not generated)
description: aeorank-cli checks for /ai.txt in the Content Licensing dimension but does not generate it.
---

:::note[Scored, not generated]
`npx aeorank-cli scan` writes **8 files**, and `ai.txt` is not one of them. The scan does check for `/ai.txt` as part of the [Content Licensing](/scoring/dimensions-catalog/#content-licensing) dimension (1% weight).
:::

`ai.txt` is an emerging licensing convention some sites publish next to `robots.txt`. AEOrank fetches `/ai.txt` from your site root during a scan.

## How it is scored

The Content Licensing dimension (`content-licensing`, AI Discovery pillar) combines two signals:

- `/ai.txt` at the site root. A file of 50+ characters scores more than a very short one.
- A `license` or `usageInfo` property in your schema.org data.

A 50+ character `/ai.txt` plus license schema gives full marks. Neither gives 0. See the [catalog entry](/scoring/dimensions-catalog/#content-licensing) for pass / warn / fail.

## Writing your own

AEOrank does not emit this file. If you publish an `ai.txt`, treat it as your own policy file and write the terms you actually intend.

The 8 files the CLI does write start at [llms.txt](/files/llms-txt/).
