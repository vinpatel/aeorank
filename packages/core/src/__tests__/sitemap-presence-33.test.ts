import { describe, expect, it } from "vitest";
import { scan } from "../index.js";
import type { FetchResult } from "../scanner/fetcher.js";

// Regression for #33: Sitemap Presence scored 0/10 on every real scan, because
// scanUrl() passed `sitemapXml: null` to the scorer even after discovery had
// fetched a valid sitemap (aeorank-cli 0.1.1 on npm still does). These go
// through the public scan() pipeline, not the scorer alone, so a break
// anywhere between discovery and scoring fails them.

const page = (title: string) =>
	`<html><head><title>${title}</title></head><body><h1>${title}</h1><p>Hello world.</p></body></html>`;

function fetcherFor(responses: Record<string, string>) {
	return async (url: string): Promise<FetchResult> => {
		const body = responses[url];
		if (body === undefined) return { html: "", status: 404, headers: {}, responseTimeMs: 1 };
		return { html: body, status: 200, headers: {}, responseTimeMs: 1 };
	};
}

function sitemapDim(result: Awaited<ReturnType<typeof scan>>) {
	const dim = result.dimensions.find((d) => d.id === "sitemap");
	if (!dim) throw new Error("no sitemap dimension");
	return dim;
}

describe("Sitemap Presence end to end (#33)", () => {
	it("scores 10/10 for /sitemap.xml with lastmod (the issue's reproduction)", async () => {
		const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url>
</urlset>`;
		const result = await scan(
			"https://example.com",
			{ maxPages: 5 },
			fetcherFor({
				"https://example.com/sitemap.xml": sitemapXml,
				"https://example.com": page("Example"),
			}),
		);
		expect(result.meta.sitemapXml).toContain("<urlset");
		const dim = sitemapDim(result);
		expect(dim.score).toBe(10);
		expect(dim.status).toBe("pass");
		expect(dim.hint).toBe("Sitemap is up to date");
	});

	it("scores 10/10 for a robots.txt sitemap index whose children carry lastmod", async () => {
		// The shape aeorank.dev serves: no /sitemap.xml, robots.txt points at an
		// Astro sitemap-index.xml, and lastmod lives in the child sitemap.
		const result = await scan(
			"https://example.com",
			{ maxPages: 5 },
			fetcherFor({
				"https://example.com/robots.txt":
					"User-agent: *\nAllow: /\nSitemap: https://example.com/sitemap-index.xml\n",
				"https://example.com/sitemap-index.xml":
					'<?xml version="1.0"?><sitemapindex><sitemap><loc>https://example.com/sitemap-0.xml</loc></sitemap></sitemapindex>',
				"https://example.com/sitemap-0.xml":
					'<?xml version="1.0"?><urlset><url><loc>https://example.com/</loc><lastmod>2026-12-01</lastmod></url></urlset>',
				"https://example.com": page("Example"),
			}),
		);
		expect(result.meta.sitemapXml).toContain("<sitemapindex");
		expect(sitemapDim(result).score).toBe(10);
	});

	it("scores 8/10 for a sitemap without lastmod and 0/10 with no sitemap", async () => {
		const without = await scan(
			"https://example.com",
			{ maxPages: 5 },
			fetcherFor({
				"https://example.com/sitemap.xml":
					"<urlset><url><loc>https://example.com/</loc></url></urlset>",
				"https://example.com": page("Example"),
			}),
		);
		expect(sitemapDim(without).score).toBe(8);

		const none = await scan(
			"https://example.com",
			{ maxPages: 5 },
			fetcherFor({ "https://example.com": page("Example") }),
		);
		expect(none.meta.sitemapXml).toBeNull();
		expect(sitemapDim(none).score).toBe(0);
	});
});
