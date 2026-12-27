import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ATTRIBUTION_HTML } from "../generators/attribution.js";
import { discoverUrls } from "../scanner/discovery.js";
import type { FetchResult } from "../scanner/fetcher.js";
import { looksLikeLlmsTxt, scanUrl } from "../scanner/index.js";

const fixturesDir = join(import.meta.dirname, "fixtures");
const sampleHtml = readFileSync(join(fixturesDir, "sample-page.html"), "utf-8");
const robotsTxtContent = readFileSync(join(fixturesDir, "robots.txt"), "utf-8");
const sitemapXml = readFileSync(join(fixturesDir, "sitemap.xml"), "utf-8");

function createMockFetcher(responses: Record<string, Partial<FetchResult>>) {
	return vi.fn(async (url: string): Promise<FetchResult> => {
		const resp = responses[url];
		if (resp) {
			return {
				html: resp.html ?? "",
				status: resp.status ?? 200,
				headers: resp.headers ?? {},
				responseTimeMs: resp.responseTimeMs ?? 50,
			};
		}
		return { html: "", status: 404, headers: {}, responseTimeMs: 10 };
	});
}

describe("scanUrl", () => {
	it("returns a valid scan result with mocked fetcher", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/robots.txt": { html: robotsTxtContent },
			"https://example.com/llms.txt": { status: 404 },
			"https://example.com/sitemap.xml": { html: sitemapXml },
			"https://example.com": { html: sampleHtml },
			"https://example.com/about": { html: sampleHtml },
			"https://example.com/blog": { html: sampleHtml },
			"https://example.com/blog/aeo-guide": { html: sampleHtml },
			"https://example.com/pricing": { html: sampleHtml },
		});

		const result = await scanUrl("https://example.com", { maxPages: 10 }, mockFetcher);

		expect(result.pages.length).toBeGreaterThan(0);
		expect(result.meta.url).toBe("https://example.com");
		expect(result.meta.robotsTxt.crawlerAccess.GPTBot).toBe("allowed");
		expect(result.meta.robotsTxt.crawlDelay).toBe(2);
		expect(result.meta.sitemapXml).toContain("<urlset");
	});

	it("handles fetch errors gracefully", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/robots.txt": { status: 404 },
			"https://example.com/llms.txt": { status: 404 },
			"https://example.com/sitemap.xml": { status: 404 },
			"https://example.com": { html: sampleHtml },
		});

		const result = await scanUrl("https://example.com", { maxPages: 5 }, mockFetcher);
		expect(result.pages.length).toBeGreaterThanOrEqual(1);
		expect(result.meta.robotsTxt.raw).toBeNull();
		expect(result.meta.robotsTxt.crawlerAccess.GPTBot).toBe("unknown");
		expect(result.meta.robotsTxt.crawlerAccess.ClaudeBot).toBe("unknown");
		expect(result.meta.robotsTxt.crawlerAccess.PerplexityBot).toBe("unknown");
		expect(result.meta.robotsTxt.crawlerAccess["Google-Extended"]).toBe("unknown");
		expect(result.meta.sitemapXml).toBeNull();
	});

	it("respects maxPages limit", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/robots.txt": { status: 404 },
			"https://example.com/llms.txt": { status: 404 },
			"https://example.com/sitemap.xml": { html: sitemapXml },
			"https://example.com": { html: sampleHtml },
			"https://example.com/about": { html: sampleHtml },
			"https://example.com/blog": { html: sampleHtml },
			"https://example.com/blog/aeo-guide": { html: sampleHtml },
			"https://example.com/pricing": { html: sampleHtml },
		});

		const result = await scanUrl("https://example.com", { maxPages: 2 }, mockFetcher);
		expect(result.pages.length).toBeLessThanOrEqual(2);
	});
});

describe("discoverUrls", () => {
	it("extracts URLs from sitemap", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/sitemap.xml": { html: sitemapXml },
			"https://example.com": { html: sampleHtml },
		});

		const { urls } = await discoverUrls("https://example.com", mockFetcher, 10);
		expect(urls.length).toBeGreaterThan(1);
		expect(urls).toContain("https://example.com/about");
	});

	it("respects maxPages limit", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/sitemap.xml": { html: sitemapXml },
			"https://example.com": { html: sampleHtml },
		});

		const { urls } = await discoverUrls("https://example.com", mockFetcher, 3);
		expect(urls.length).toBeLessThanOrEqual(3);
	});

	it("deduplicates URLs", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/sitemap.xml": { html: sitemapXml },
			"https://example.com": { html: sampleHtml },
			"https://example.com/about": { html: sampleHtml },
		});

		const { urls } = await discoverUrls("https://example.com", mockFetcher, 20);
		const unique = new Set(urls);
		expect(urls.length).toBe(unique.size);
	});
});

describe("llms.txt detection", () => {
	const llmsTxt = [
		ATTRIBUTION_HTML,
		"",
		"# Example",
		"",
		"> An example site.",
		"",
		"## Docs",
		"",
		"- [Guide](https://example.com/guide): the guide",
		"",
		"## Blog",
		"",
		"- [Post](https://example.com/blog/post): a post",
		"",
		"## About",
		"",
		"- [About](https://example.com/about): about us",
		"",
	].join("\n");

	it("accepts an llms.txt whose first line is an HTML comment (AEOrank's own generated file)", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/robots.txt": { html: robotsTxtContent },
			"https://example.com/llms.txt": { html: llmsTxt },
			"https://example.com": { html: sampleHtml },
		});
		const result = await scanUrl("https://example.com", { maxPages: 1 }, mockFetcher);
		expect(result.meta.existingLlmsTxt).toBe(llmsTxt);
	});

	it("still ignores an HTML page served at /llms.txt", async () => {
		const mockFetcher = createMockFetcher({
			"https://example.com/robots.txt": { html: robotsTxtContent },
			"https://example.com/llms.txt": { html: sampleHtml },
			"https://example.com": { html: sampleHtml },
		});
		const result = await scanUrl("https://example.com", { maxPages: 1 }, mockFetcher);
		expect(result.meta.existingLlmsTxt).toBeNull();
	});

	it("looksLikeLlmsTxt skips a BOM, blank lines and leading comments only", () => {
		expect(looksLikeLlmsTxt("# Title\n")).toBe(true);
		expect(looksLikeLlmsTxt("\uFEFF\n\n<!-- a -->\n<!-- b\nc -->\n# Title")).toBe(true);
		expect(looksLikeLlmsTxt("<!-- never closed\n# Title")).toBe(false);
		expect(looksLikeLlmsTxt("<!doctype html><title>x</title>")).toBe(false);
		expect(looksLikeLlmsTxt("<!-- c -->\n<html># not llms</html>")).toBe(false);
		expect(looksLikeLlmsTxt("")).toBe(false);
	});
});
