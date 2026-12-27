import { describe, expect, it } from "vitest";
import {
	MAX_LINKS_PER_PAGE,
	MAX_RESPONSE_BYTES,
	MAX_SCAN_PAGES,
	MAX_SITEMAP_INDEX_CHILDREN,
	clampMaxPages,
} from "../constants.js";
import { discoverUrls } from "../scanner/discovery.js";
import { type FetchResult, fetchWithin, readResponseBody } from "../scanner/fetcher.js";
import { scanUrl } from "../scanner/index.js";
import { parsePage } from "../scanner/parser.js";
import { sitemapUrlsFromRobots } from "../scanner/robots.js";
import { scoreSitemap } from "../scorer/dimensions.js";
import type { ScanMeta } from "../types.js";

function mockFetcher(responses: Record<string, Partial<FetchResult>>) {
	const calls: string[] = [];
	const fn = async (url: string): Promise<FetchResult> => {
		calls.push(url);
		const resp = responses[url];
		if (resp) {
			return {
				html: resp.html ?? "",
				status: resp.status ?? 200,
				headers: resp.headers ?? {},
				responseTimeMs: resp.responseTimeMs ?? 1,
			};
		}
		return { html: "", status: 404, headers: {}, responseTimeMs: 1 };
	};
	return { fn, calls };
}

describe("clampMaxPages", () => {
	it("caps an unbounded page budget", () => {
		expect(clampMaxPages(1_000_000)).toBe(MAX_SCAN_PAGES);
		expect(clampMaxPages(0)).toBe(1);
		expect(clampMaxPages(Number.NaN)).toBe(1);
		expect(clampMaxPages(3.9)).toBe(3);
	});
});

describe("readResponseBody", () => {
	it("keeps only the byte cap of a large body", async () => {
		const payload = "a".repeat(MAX_RESPONSE_BYTES + 50_000);
		const response = new Response(payload, {
			headers: { "content-length": String(payload.length) },
		});
		const { text, truncated } = await readResponseBody(response, 4_096);
		expect(truncated).toBe(true);
		expect(text.length).toBeLessThanOrEqual(4_096);
		expect(text.length).toBeGreaterThan(0);
	});
});

describe("fetchWithin", () => {
	it("returns null instead of waiting out a hung sitemap fetch", async () => {
		const result = await fetchWithin(
			() =>
				new Promise((resolve) => {
					setTimeout(
						() =>
							resolve({
								html: "<urlset></urlset>",
								status: 200,
								headers: {},
								responseTimeMs: 1,
							}),
						200,
					);
				}),
			"https://example.com/sitemap.xml",
			30,
		);
		expect(result).toBeNull();
	});
});

describe("sitemap discovery", () => {
	it("uses a Sitemap: entry from robots.txt when /sitemap.xml is missing", async () => {
		const robots = "User-agent: *\nAllow: /\nSitemap: https://example.com/maps/site.xml\n";
		expect(sitemapUrlsFromRobots("https://example.com/", robots)).toEqual([
			"https://example.com/maps/site.xml",
		]);

		const sitemap = `<?xml version="1.0"?><urlset><url><loc>https://example.com/from-robots</loc></url></urlset>`;
		const { fn } = mockFetcher({
			"https://example.com/robots.txt": { html: robots },
			"https://example.com/maps/site.xml": { html: sitemap },
			"https://example.com/from-robots": {
				html: "<html><title>From robots</title><body><p>Hello there friend</p></body></html>",
			},
			"https://example.com": {
				html: "<html><title>Home</title><body><p>Hello there friend</p></body></html>",
			},
		});

		const result = await scanUrl("https://example.com", { maxPages: 5 }, fn);
		expect(result.meta.sitemapXml).toContain("<urlset");
		expect(result.meta.sitemapXml).toContain("https://example.com/from-robots");
		expect(scoreSitemap(result.pages, result.meta).score).toBeGreaterThan(0);
	});

	it("scores 10 with lastmod dates, 8 without, 0 with no sitemap (#33)", () => {
		const base: Omit<ScanMeta, "sitemapXml" | "sitemapLastmods"> = {
			url: "https://example.com",
			robotsTxt: { raw: null, crawlerAccess: {}, crawlDelay: null },
			existingLlmsTxt: null,
			platform: null,
			responseTimeMs: 0,
			aiTxt: null,
		};
		const withLastmod =
			"<urlset><url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url></urlset>";
		const withoutLastmod = "<urlset><url><loc>https://example.com/</loc></url></urlset>";
		const index =
			"<sitemapindex><sitemap><loc>https://example.com/a.xml</loc></sitemap></sitemapindex>";
		const meta = (m: Pick<ScanMeta, "sitemapXml" | "sitemapLastmods">): ScanMeta => ({
			...base,
			...m,
		});

		const full = scoreSitemap([], meta({ sitemapXml: withLastmod, sitemapLastmods: [] }));
		expect(full.score).toBe(10);
		expect(full.hint).toBe("Sitemap is up to date");
		expect(scoreSitemap([], meta({ sitemapXml: withoutLastmod, sitemapLastmods: [] })).score).toBe(
			8,
		);
		expect(
			scoreSitemap([], meta({ sitemapXml: index, sitemapLastmods: ["2026-12-01"] })).score,
		).toBe(10);
		expect(scoreSitemap([], meta({ sitemapXml: null, sitemapLastmods: [] })).score).toBe(0);
	});

	it("fetches a sitemap index but only a bounded number of children", async () => {
		const children = Array.from({ length: 20 }, (_, i) => {
			return `<sitemap><loc>https://example.com/sitemaps/${i}.xml</loc></sitemap>`;
		}).join("");
		const index = `<?xml version="1.0"?><sitemapindex>${children}</sitemapindex>`;
		const responses: Record<string, Partial<FetchResult>> = {
			"https://example.com/sitemap.xml": { html: index },
			"https://example.com": {
				html: "<html><title>Home</title><body><p>Hello there friend</p></body></html>",
			},
		};
		for (let i = 0; i < 20; i++) {
			responses[`https://example.com/sitemaps/${i}.xml`] = {
				html: `<?xml version="1.0"?><urlset><url><loc>https://example.com/p${i}</loc><lastmod>2026-01-0${(i % 9) + 1}</lastmod></url></urlset>`,
			};
		}
		const { fn, calls } = mockFetcher(responses);
		const discovered = await discoverUrls("https://example.com", fn, 50);
		const childCalls = calls.filter((url) => url.includes("/sitemaps/"));
		expect(discovered.sitemapXml).toContain("<sitemapindex");
		expect(childCalls.length).toBe(MAX_SITEMAP_INDEX_CHILDREN);
		expect(childCalls.length).toBeLessThan(20);
		expect(discovered.urls.some((url) => url.includes("/p0"))).toBe(true);
	});

	it("ignores a Sitemap: target on another origin", () => {
		const robots =
			"Sitemap: https://evil.example/sitemap.xml\nSitemap: https://example.com/sitemap.xml\n";
		expect(sitemapUrlsFromRobots("https://example.com/", robots)).toEqual([
			"https://example.com/sitemap.xml",
		]);
	});
});

describe("pathological pages", () => {
	it("caps links extracted from a page with thousands of anchors", () => {
		const anchors = Array.from({ length: 5_000 }, (_, i) => `<a href="/p${i}">Link ${i}</a>`).join(
			"",
		);
		const html = `<html><body>${anchors}</body></html>`;
		const page = parsePage("https://example.com/", html, "https://example.com");
		expect(page.links.length).toBe(MAX_LINKS_PER_PAGE);
	});

	it("finishes a scan of a huge link page without following every anchor", async () => {
		const anchors = Array.from({ length: 5_000 }, (_, i) => `<a href="/p${i}">Link ${i}</a>`).join(
			"",
		);
		const html = `<html><title>Huge</title><body><p>Hello there friend</p>${anchors}</body></html>`;
		const { fn, calls } = mockFetcher({
			"https://example.com": { html },
			"https://example.com/": { html },
		});
		const result = await scanUrl("https://example.com", { maxPages: 3 }, fn);
		expect(result.pages.length).toBeLessThanOrEqual(3);
		expect(calls.length).toBeLessThan(30);
		expect(result.pages[0]?.links.length).toBeLessThanOrEqual(MAX_LINKS_PER_PAGE);
	});
});
