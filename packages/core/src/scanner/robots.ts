import robotsParserModule from "robots-parser";

// robots-parser exports a default function but types have declare module wrapper
const robotsParser = robotsParserModule as unknown as (
	url: string,
	content: string,
) => {
	isAllowed(url: string, ua?: string): boolean | undefined;
	getCrawlDelay(ua?: string): number | undefined;
	getSitemaps(): string[];
};
import { AI_CRAWLERS } from "../constants.js";

export interface RobotsInfo {
	raw: string | null;
	crawlerAccess: Record<string, "allowed" | "disallowed" | "unknown">;
	crawlDelay: number | null;
}

/** Parse a robots.txt string and check AI crawler access */
export function parseRobotsTxt(url: string, content: string | null): RobotsInfo {
	if (!content) {
		return {
			raw: null,
			crawlerAccess: Object.fromEntries(AI_CRAWLERS.map((c) => [c, "unknown" as const])),
			crawlDelay: null,
		};
	}

	const robotsUrl = new URL("/robots.txt", url).toString();
	const robots = robotsParser(robotsUrl, content);

	const testUrl = new URL("/", url).toString();
	const crawlerAccess: Record<string, "allowed" | "disallowed" | "unknown"> = {};
	for (const crawler of AI_CRAWLERS) {
		const isAllowed = robots.isAllowed(testUrl, crawler);
		if (isAllowed === true) {
			crawlerAccess[crawler] = "allowed";
		} else if (isAllowed === false) {
			crawlerAccess[crawler] = "disallowed";
		} else {
			crawlerAccess[crawler] = "unknown";
		}
	}

	// Extract Crawl-delay
	const crawlDelayMatch = content.match(/Crawl-delay:\s*(\d+)/i);
	const crawlDelay = crawlDelayMatch ? Number.parseInt(crawlDelayMatch[1], 10) : null;

	return {
		raw: content,
		crawlerAccess,
		crawlDelay,
	};
}

/** `Sitemap:` targets in robots.txt, resolved and limited to the scan origin. */
export function sitemapUrlsFromRobots(pageUrl: string, content: string | null): string[] {
	if (!content) return [];
	const origin = new URL(pageUrl).origin;
	const found = new Set<string>();
	const add = (raw: string) => {
		const normalized = sameOriginUrl(origin, raw);
		if (normalized) found.add(normalized);
	};

	try {
		const robotsUrl = new URL("/robots.txt", pageUrl).toString();
		const robots = robotsParser(robotsUrl, content);
		for (const entry of robots.getSitemaps()) add(entry);
	} catch {
		// Regex below still reads Sitemap: lines.
	}

	for (const match of content.matchAll(/^Sitemap:\s*(\S+)/gim)) {
		add(match[1]);
	}
	return [...found];
}

function sameOriginUrl(origin: string, raw: string): string | null {
	try {
		const url = new URL(raw, origin);
		if (url.origin !== origin) return null;
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		url.hash = "";
		return url.toString();
	} catch {
		return null;
	}
}
