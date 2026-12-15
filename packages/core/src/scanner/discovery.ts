import { MAX_SITEMAP_INDEX_CHILDREN, SITEMAP_FETCH_TIMEOUT_MS } from "../constants.js";
import type { ScannedPage } from "../types.js";
import { normalizeUrl } from "../utils.js";
import { type FetcherFn, fetchWithin } from "./fetcher.js";
import { parsePage } from "./parser.js";

const SKIP_EXTENSIONS = new Set([
	".xml",
	".json",
	".pdf",
	".zip",
	".png",
	".jpg",
	".jpeg",
	".gif",
	".svg",
	".css",
	".js",
	".woff",
	".woff2",
	".ttf",
	".ico",
]);

const SKIP_PATHS = ["/wp-admin", "/cdn-cgi", "/api/", "/_next/", "/__nuxt/", "/admin/"];

export interface DiscoveryResult {
	urls: string[];
	/** Pages already fetched and parsed during discovery (avoids double-fetching) */
	cachedPages: Map<string, ScannedPage>;
	/** lastmod dates extracted from sitemap.xml entries */
	sitemapLastmods: string[];
	/** Sitemap document that was fetched, or null when none was found. */
	sitemapXml: string | null;
}

export interface DiscoverOptions {
	/** Same-origin sitemap URLs declared in robots.txt. */
	sitemapUrls?: string[];
}

/** Discover URLs from a starting URL using sitemap and internal links */
export async function discoverUrls(
	startUrl: string,
	fetcher: FetcherFn,
	maxPages: number,
	options: DiscoverOptions = {},
): Promise<DiscoveryResult> {
	const origin = new URL(startUrl).origin;
	const discovered = new Set<string>();
	const queue: string[] = [];
	const cachedPages = new Map<string, ScannedPage>();
	const allSitemapLastmods: string[] = [];
	let sitemapXml: string | null = null;

	discovered.add(normalizeUrl(startUrl));

	const sitemapXmlBody = await collectSitemaps({
		origin,
		fetcher,
		maxPages,
		discovered,
		lastmods: allSitemapLastmods,
		extraSitemapUrls: options.sitemapUrls ?? [],
	});
	sitemapXml = sitemapXmlBody;

	// Step 2: Start BFS from start URL (only if sitemap didn't fill quota)
	if (discovered.size < maxPages) {
		queue.push(normalizeUrl(startUrl));
	}

	while (queue.length > 0 && discovered.size < maxPages) {
		const url = queue.shift();
		if (!url) break;

		try {
			const result = await fetcher(url);
			if (result.status !== 200 || !result.html) continue;

			const page = parsePage(url, result.html, origin, result.headers);
			// Cache the parsed page so scanUrl doesn't re-fetch it
			cachedPages.set(url, page);

			for (const link of page.links) {
				if (!link.internal) continue;
				const normalized = normalizeUrl(link.href);
				if (discovered.has(normalized)) continue;
				if (!shouldCrawl(normalized)) continue;

				discovered.add(normalized);
				queue.push(normalized);
				if (discovered.size >= maxPages) break;
			}
		} catch {
			// Skip failed pages
		}
	}

	const allUrls = [...discovered].sort();

	// Smart sampling: if we have more URLs than maxPages, stratify by path segment
	const sampled = allUrls.length > maxPages ? smartSample(allUrls, maxPages, startUrl) : allUrls;

	return { urls: sampled, cachedPages, sitemapLastmods: allSitemapLastmods, sitemapXml };
}

interface CollectSitemapsInput {
	origin: string;
	fetcher: FetcherFn;
	maxPages: number;
	discovered: Set<string>;
	lastmods: string[];
	extraSitemapUrls: string[];
}

/** Fetch /sitemap.xml, robots Sitemap: entries, and a bounded sitemap index. */
async function collectSitemaps(input: CollectSitemapsInput): Promise<string | null> {
	const candidates = sitemapCandidates(input.origin, input.extraSitemapUrls);
	let sitemapXml: string | null = null;

	for (const candidate of candidates) {
		if (input.discovered.size >= input.maxPages && sitemapXml) break;
		const result = await fetchWithin(input.fetcher, candidate, SITEMAP_FETCH_TIMEOUT_MS);
		if (!result || result.status !== 200 || !result.html) continue;
		const xml = result.html;
		const isIndex = xml.includes("<sitemapindex");
		const isUrlset = xml.includes("<urlset") || xml.includes("<loc>");
		if (!isIndex && !isUrlset) continue;
		if (!sitemapXml) sitemapXml = xml;

		if (isIndex) {
			const children = collectLocs(xml, MAX_SITEMAP_INDEX_CHILDREN);
			let fetchedChildren = 0;
			for (const child of children) {
				if (input.discovered.size >= input.maxPages) break;
				if (fetchedChildren >= MAX_SITEMAP_INDEX_CHILDREN) break;
				const childUrl = sameOriginUrl(input.origin, child);
				if (!childUrl) continue;
				fetchedChildren++;
				const sub = await fetchWithin(input.fetcher, childUrl, SITEMAP_FETCH_TIMEOUT_MS);
				if (!sub || sub.status !== 200 || !sub.html.includes("<urlset")) continue;
				rememberSitemapPages(sub.html, input);
			}
		} else {
			rememberSitemapPages(xml, input);
		}
	}

	return sitemapXml;
}

function sitemapCandidates(origin: string, extra: string[]): string[] {
	const found = new Set<string>();
	for (const raw of extra) {
		const normalized = sameOriginUrl(origin, raw);
		if (normalized) found.add(normalized);
	}
	found.add(`${origin}/sitemap.xml`);
	return [...found];
}

const MAX_SITEMAP_LOCS_SCANNED = 5_000;

function rememberSitemapPages(
	xml: string,
	input: Pick<CollectSitemapsInput, "origin" | "discovered" | "maxPages" | "lastmods">,
): void {
	const locRegex = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
	let examined = 0;
	let match = locRegex.exec(xml);
	while (match && input.discovered.size < input.maxPages && examined < MAX_SITEMAP_LOCS_SCANNED) {
		examined++;
		const normalized = normalizeUrl(match[1]);
		if (
			normalized.startsWith(input.origin) &&
			!input.discovered.has(normalized) &&
			shouldCrawl(normalized)
		) {
			input.discovered.add(normalized);
		}
		match = locRegex.exec(xml);
	}
	if (input.lastmods.length < 1000) {
		for (const date of collectLastmods(xml, 1000 - input.lastmods.length)) {
			input.lastmods.push(date);
		}
	}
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

/** Read `<loc>` values until `limit`, without scanning the rest of a huge document. */
function collectLocs(xml: string, limit: number): string[] {
	const urls: string[] = [];
	if (limit <= 0) return urls;
	const locRegex = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
	let match = locRegex.exec(xml);
	while (match && urls.length < limit) {
		urls.push(match[1]);
		match = locRegex.exec(xml);
	}
	return urls;
}

function collectLastmods(xml: string, limit: number): string[] {
	const dates: string[] = [];
	if (limit <= 0) return dates;
	const lastmodRegex = /<lastmod>\s*([^<]+?)\s*<\/lastmod>/gi;
	let match = lastmodRegex.exec(xml);
	while (match && dates.length < limit) {
		dates.push(match[1]);
		match = lastmodRegex.exec(xml);
	}
	return dates;
}

/**
 * Stratified page sampling — picks a representative subset across URL path segments.
 * Always includes the homepage, then distributes slots proportionally across path buckets.
 */
function smartSample(urls: string[], limit: number, startUrl: string): string[] {
	const origin = new URL(startUrl).origin;
	const homepage = normalizeUrl(origin);

	// Group URLs by their first path segment (e.g., /blog, /products, /)
	const buckets = new Map<string, string[]>();
	for (const url of urls) {
		const path = new URL(url).pathname;
		const segment = path === "/" ? "/" : `/${path.split("/").filter(Boolean)[0]}`;
		if (!buckets.has(segment)) buckets.set(segment, []);
		buckets.get(segment)!.push(url);
	}

	const selected = new Set<string>();

	// Always include homepage
	if (urls.includes(homepage)) {
		selected.add(homepage);
	}

	// Distribute remaining slots proportionally across buckets
	const remaining = limit - selected.size;
	const bucketEntries = [...buckets.entries()];
	const totalUrls = urls.length;

	for (const [, bucketUrls] of bucketEntries) {
		// Proportional allocation (at least 1 per bucket)
		const share = Math.max(1, Math.round((bucketUrls.length / totalUrls) * remaining));
		// Pick evenly spaced URLs from this bucket
		const step = Math.max(1, Math.floor(bucketUrls.length / share));
		for (let i = 0; i < bucketUrls.length && selected.size < limit; i += step) {
			selected.add(bucketUrls[i]);
		}
	}

	return [...selected].sort();
}

function shouldCrawl(url: string): boolean {
	try {
		const parsed = new URL(url);
		const path = parsed.pathname.toLowerCase();

		// Skip non-HTML extensions
		for (const ext of SKIP_EXTENSIONS) {
			if (path.endsWith(ext)) return false;
		}

		// Skip known non-content paths
		for (const skipPath of SKIP_PATHS) {
			if (path.startsWith(skipPath)) return false;
		}

		// Skip fragments and query-heavy URLs
		if (parsed.hash) return false;

		return true;
	} catch {
		return false;
	}
}
