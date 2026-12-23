import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ScanResult } from "@aeorank/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	apiConfigFromEnv,
	callApi,
	checkAiCrawlers,
	clearScanCache,
	explainDimension,
	getScan,
	headroom,
	listDimensions,
	normalizeInputUrl,
	rankFixes,
	summarizeScan,
	writeGeneratedFiles,
} from "../tools.js";

const dim = (id: string, score: number, weightPct: number, status: "pass" | "warn" | "fail") => ({
	id,
	name: id,
	score,
	maxScore: 10,
	weightPct,
	status,
	hint: `fix ${id}`,
});

function fakeResult(overrides: Partial<ScanResult> = {}): ScanResult {
	return {
		url: "https://example.com/",
		siteName: "Example",
		siteDescription: "",
		score: 61,
		grade: "C",
		dimensions: [dim("llms-txt", 0, 5, "fail"), dim("schema-markup", 5, 4, "warn"), dim("sitemap", 10, 1, "pass")],
		pageScores: [],
		files: [{ name: "llms.txt", content: "# Example" }],
		pages: [],
		meta: {} as ScanResult["meta"],
		pagesScanned: 3,
		duration: 10,
		scannedAt: "2026-12-22T00:00:00.000Z",
		crawlerAccess: { GPTBot: "block" },
		crawlerGate: { checkedBots: ["GPTBot"], blockedBots: ["GPTBot"], unknownBots: [], failed: true, robotsTxt: "present" },
		dimensionCount: 3,
		generatedFiles: ["llms.txt"],
		...overrides,
	};
}

afterEach(() => clearScanCache());

describe("normalizeInputUrl", () => {
	it("adds https when the scheme is missing", () => {
		expect(normalizeInputUrl("example.com")).toBe("https://example.com/");
	});
	it("keeps http", () => {
		expect(normalizeInputUrl("http://example.com/a")).toBe("http://example.com/a");
	});
	it("rejects garbage", () => {
		expect(() => normalizeInputUrl("https://")).toThrow();
	});
});

describe("fix ranking", () => {
	it("computes headroom from weight and missing score", () => {
		expect(headroom({ score: 0, maxScore: 10, weightPct: 5 })).toBe(5);
		expect(headroom({ score: 5, maxScore: 10, weightPct: 4 })).toBe(2);
	});
	it("drops passing dimensions and sorts by potential points", () => {
		const fixes = rankFixes(fakeResult());
		expect(fixes.map((f) => f.id)).toEqual(["llms-txt", "schema-markup"]);
		expect(fixes[0].potential_points).toBe(5);
	});
	it("summarizes the crawler gate and top fixes", () => {
		const s = summarizeScan(fakeResult());
		expect(s.crawler_gate.failed).toBe(true);
		expect(s.crawler_gate.blocked_bots).toEqual(["GPTBot"]);
		expect(s.top_fixes).toHaveLength(2);
		expect(s.generated_files).toEqual(["llms.txt"]);
	});
});

describe("getScan cache", () => {
	it("reuses a recent scan and rescans when fresh is set", async () => {
		const scanFn = vi.fn(async () => fakeResult());
		await getScan("example.com", { scanFn });
		await getScan("https://example.com", { scanFn });
		expect(scanFn).toHaveBeenCalledTimes(1);
		await getScan("example.com", { scanFn, fresh: true });
		expect(scanFn).toHaveBeenCalledTimes(2);
	});
	it("clamps max pages to 1-50", async () => {
		const scanFn = vi.fn(async () => fakeResult());
		await getScan("example.com", { scanFn, maxPages: 500 });
		expect(scanFn).toHaveBeenCalledWith("https://example.com/", 50);
	});
});

describe("checkAiCrawlers", () => {
	it("reports a disallowed bot as blocked", async () => {
		const fetchImpl = vi.fn(async () => new Response("User-agent: GPTBot\nDisallow: /\n", { status: 200 }));
		const r = await checkAiCrawlers("example.com", fetchImpl as unknown as typeof fetch);
		expect(fetchImpl).toHaveBeenCalledWith("https://example.com/robots.txt", expect.anything());
		expect(r.crawler_access.GPTBot).toBe("block");
		expect(r.gate.failed).toBe(true);
	});
	it("treats a missing robots.txt as unknown, not blocked", async () => {
		const fetchImpl = vi.fn(async () => new Response("nope", { status: 404 }));
		const r = await checkAiCrawlers("example.com", fetchImpl as unknown as typeof fetch);
		expect(r.robots_txt).toBe("missing");
		expect(r.gate.failed).toBe(false);
	});
});

describe("dimensions", () => {
	it("lists all 36", () => {
		expect(listDimensions()).toHaveLength(36);
	});
	it("explains by id or name", () => {
		expect(explainDimension("llms-txt")?.name).toBe("llms.txt Presence");
		expect(explainDimension("LLMS.TXT PRESENCE")?.id).toBe("llms-txt");
		expect(explainDimension("nope")).toBeNull();
	});
});

describe("writeGeneratedFiles", () => {
	it("writes inside the root and refuses to escape it", async () => {
		const root = await mkdtemp(path.join(tmpdir(), "aeorank-mcp-"));
		try {
			const written = await writeGeneratedFiles([{ name: "llms.txt", content: "hi" }], "public", root);
			expect(written).toEqual([path.join("public", "llms.txt")]);
			expect(await readFile(path.join(root, "public", "llms.txt"), "utf8")).toBe("hi");
			await expect(writeGeneratedFiles([{ name: "x", content: "" }], "../outside", root)).rejects.toThrow(/inside/);
			const skipped = await writeGeneratedFiles([{ name: "../evil.txt", content: "" }], "public", root);
			expect(skipped).toEqual([]);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("account API", () => {
	it("is off without a key", () => {
		expect(apiConfigFromEnv({})).toBeNull();
	});
	it("defaults the base URL and trims slashes", () => {
		expect(apiConfigFromEnv({ AEORANK_API_KEY: "k", AEORANK_API_URL: "http://localhost:3000/" })).toEqual({
			key: "k",
			baseUrl: "http://localhost:3000",
		});
		expect(apiConfigFromEnv({ AEORANK_API_KEY: "k" })?.baseUrl).toBe("https://app.aeorank.dev");
	});
	it("sends the bearer key and surfaces API error messages", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(JSON.stringify({ error: { code: "plan_required", message: "Agency plan needed" } }), { status: 403 }),
		);
		await expect(
			callApi({ key: "aeo_live_x", baseUrl: "https://api.test" }, "GET", "/api/v1/sites", undefined, fetchImpl as unknown as typeof fetch),
		).rejects.toThrow("Agency plan needed");
		const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
		expect((init.headers as Record<string, string>).authorization).toBe("Bearer aeo_live_x");
	});
});
