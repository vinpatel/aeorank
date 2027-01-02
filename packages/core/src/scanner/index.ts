import pLimit from "p-limit";
import {
	DEFAULT_CONFIG,
	MAX_CRAWL_DELAY,
	SCAN_TIME_BUDGET_MS,
	clampMaxPages,
} from "../constants.js";
import type { ScanConfig, ScanMeta, ScanResult, ScannedPage } from "../types.js";
import { discoverUrls } from "./discovery.js";
import { type FetcherFn, createFetcher } from "./fetcher.js";
import { parsePage } from "./parser.js";
import { parseRobotsTxt, sitemapUrlsFromRobots } from "./robots.js";

export { parsePage } from "./parser.js";
export { parseRobotsTxt } from "./robots.js";
export type { RobotsInfo } from "./robots.js";
export { createFetcher } from "./fetcher.js";
export type { FetcherFn, FetchResult } from "./fetcher.js";
export { discoverUrls } from "./discovery.js";
export { createPlaywrightFetcher } from "./playwright-fetcher.js";
export { detectPlatformFromHtml } from "./platform.js";

/** Scan a URL and return raw pages + metadata (no scoring or file generation) */
export async function scanUrl(
	url: string,
	config?: Partial<ScanConfig>,
	customFetcher?: FetcherFn,
): Promise<{ pages: ScannedPage[]; meta: ScanMeta }> {
	const mergedConfig = {
		...DEFAULT_CONFIG,
		...config,
		maxPages: clampMaxPages(config?.maxPages ?? DEFAULT_CONFIG.maxPages),
	};
	const startTime = performance.now();
	const origin = new URL(url).origin;

	// Step 1: Fetch and parse robots.txt
	let robotsContent: string | null = null;
	const fetcher = customFetcher ?? createFetcher(mergedConfig);

	try {
		const robotsResult = await fetcher(`${origin}/robots.txt`);
		if (robotsResult.status === 200) {
			robotsContent = robotsResult.html;
		}
	} catch {
		// No robots.txt available
	}

	const robotsInfo = parseRobotsTxt(url, robotsContent);

	// Step 2: Create rate-limited fetcher (respecting Crawl-delay, capped)
	const rawCrawlDelay =
		mergedConfig.respectCrawlDelay && robotsInfo.crawlDelay ? robotsInfo.crawlDelay : 0;
	const crawlDelay = Math.min(rawCrawlDelay, MAX_CRAWL_DELAY);
	const scanFetcher = customFetcher ?? createFetcher(mergedConfig, crawlDelay);

	// Step 3: Check for existing llms.txt
	let existingLlmsTxt: string | null = null;
	try {
		const llmsResult = await scanFetcher(`${origin}/llms.txt`);
		if (llmsResult.status === 200 && looksLikeLlmsTxt(llmsResult.html)) {
			existingLlmsTxt = llmsResult.html;
		}
	} catch {
		// No llms.txt
	}

	// Step 3b: Check for ai.txt
	let aiTxt: string | null = null;
	try {
		const aiTxtResult = await scanFetcher(`${origin}/ai.txt`);
		if (aiTxtResult.status === 200 && aiTxtResult.html.trim().length > 0) {
			aiTxt = aiTxtResult.html;
		}
	} catch {
		// No ai.txt
	}

	// Step 3c: Check for humans.txt
	let humansTxt: string | null = null;
	try {
		const humansTxtResult = await scanFetcher(`${origin}/humans.txt`);
		if (humansTxtResult.status === 200 && humansTxtResult.html.trim().length > 0) {
			humansTxt = humansTxtResult.html;
		}
	} catch {
		// No humans.txt
	}

	// Step 4: Discover URLs (returns cached pages from BFS crawl)
	// Cap maxPages based on time budget when crawl delay is active
	let effectiveMaxPages = mergedConfig.maxPages;
	if (crawlDelay > 0) {
		const avgFetchMs = mergedConfig.timeout / 2 + crawlDelay * 1000;
		const pagesPerBatch = mergedConfig.concurrency;
		const batchTime = avgFetchMs;
		const maxBatches = Math.floor(SCAN_TIME_BUDGET_MS / batchTime);
		effectiveMaxPages = Math.min(effectiveMaxPages, Math.max(maxBatches * pagesPerBatch, 10));
	}
	const { urls, cachedPages, sitemapLastmods, sitemapXml } = await discoverUrls(
		url,
		scanFetcher,
		effectiveMaxPages,
		{ sitemapUrls: sitemapUrlsFromRobots(url, robotsContent) },
	);

	// Step 5: Fetch remaining pages concurrently (skip already-cached ones)
	const pages: ScannedPage[] = [...cachedPages.values()];
	let totalResponseTime = 0;

	const uncachedUrls = urls.filter((u) => !cachedPages.has(u));
	const limit = pLimit(mergedConfig.concurrency);
	const totalPages = uncachedUrls.length + cachedPages.size;
	let fetchedCount = cachedPages.size;

	mergedConfig.onProgress?.(5, `Discovered ${totalPages} pages`);

	const fetchResults = await Promise.all(
		uncachedUrls.map((pageUrl) =>
			limit(async () => {
				try {
					const result = await scanFetcher(pageUrl);
					totalResponseTime += result.responseTimeMs;
					fetchedCount++;
					const pct = Math.round((fetchedCount / totalPages) * 75) + 5;
					mergedConfig.onProgress?.(pct, `Scanning page ${fetchedCount}/${totalPages}`);
					if (result.status === 200 && result.html) {
						return parsePage(pageUrl, result.html, origin, result.headers);
					}
				} catch {
					fetchedCount++;
					// Skip failed pages
				}
				return null;
			}),
		),
	);

	for (const page of fetchResults) {
		if (page) pages.push(page);
	}

	// Sort pages by URL for deterministic output
	pages.sort((a, b) => a.url.localeCompare(b.url));

	// Detect platform
	const platform = detectPlatform(pages);

	const meta: ScanMeta = {
		url,
		robotsTxt: {
			raw: robotsContent,
			crawlerAccess: robotsInfo.crawlerAccess,
			crawlDelay: robotsInfo.crawlDelay,
		},
		sitemapXml,
		existingLlmsTxt,
		platform,
		responseTimeMs: totalResponseTime,
		aiTxt,
		humansTxt,
		sitemapLastmods,
	};

	return { pages, meta };
}

function detectPlatform(pages: ScannedPage[]): string | null {
	for (const page of pages) {
		if (page.platformHint) return page.platformHint;
	}
	return null;
}

/**
 * Whether a 200 response for /llms.txt is a real llms.txt rather than an HTML
 * page served for every path. An llms.txt starts with its "# Title" line; a
 * BOM, blank lines and leading HTML comments (such as an attribution comment,
 * which renders invisibly in Markdown) may come before it.
 */
export function looksLikeLlmsTxt(body: string): boolean {
	let rest = body.replace(/^\uFEFF/, "");
	for (;;) {
		rest = rest.trimStart();
		if (!rest.startsWith("<!--")) break;
		const end = rest.indexOf("-->");
		if (end === -1) return false;
		rest = rest.slice(end + 3);
	}
	return rest.startsWith("#");
}
