import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ScanResult, emptyCrawlerScanFields } from "@aeorank/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAR_ASK_LINE, readmeBadgeMarkdown } from "../ui/share.js";

// Mock @aeorank/core
vi.mock("@aeorank/core", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@aeorank/core")>();
	return {
		...actual,
		scan: vi.fn(),
	};
});

// Mock ora to avoid TTY issues in tests
vi.mock("ora", () => ({
	default: () => ({
		start: vi.fn().mockReturnThis(),
		stop: vi.fn().mockReturnThis(),
		succeed: vi.fn().mockReturnThis(),
		fail: vi.fn().mockReturnThis(),
		text: "",
	}),
}));

const mockResult: ScanResult = {
	url: "https://example.com",
	siteName: "Example",
	siteDescription: "An example site",
	score: 65,
	grade: "C",
	dimensions: [
		{
			id: "llms-txt",
			name: "llms.txt Presence",
			score: 0,
			maxScore: 10,
			weightPct: 5,
			status: "fail",
			hint: "Create /llms.txt with H1 title and sections",
		},
		{
			id: "schema-markup",
			name: "Schema.org Markup",
			score: 7,
			maxScore: 10,
			weightPct: 4,
			status: "pass",
			hint: "Add more schema types",
		},
		{
			id: "ai-crawler-access",
			name: "AI Crawler Access",
			score: 4,
			maxScore: 10,
			weightPct: 3,
			status: "warn",
			hint: "Allow AI crawlers in robots.txt",
		},
		{
			id: "content-structure",
			name: "Content Structure",
			score: 10,
			maxScore: 10,
			weightPct: 5,
			status: "pass",
			hint: "Strong content structure",
		},
		{
			id: "answer-first",
			name: "Answer-First Formatting",
			score: 6,
			maxScore: 10,
			weightPct: 4,
			status: "warn",
			hint: "Start pages with concise lead paragraphs",
		},
		{
			id: "faq-speakable",
			name: "FAQ & Speakable",
			score: 0,
			maxScore: 10,
			weightPct: 5,
			status: "fail",
			hint: "Add FAQPage schema markup",
		},
		{
			id: "eeat-signals",
			name: "E-E-A-T Signals",
			score: 7,
			maxScore: 10,
			weightPct: 6,
			status: "pass",
			hint: "Strong E-E-A-T signals",
		},
		{
			id: "meta-descriptions",
			name: "Meta Descriptions",
			score: 7,
			maxScore: 10,
			weightPct: 2,
			status: "pass",
			hint: "Meta descriptions are optimal",
		},
		{
			id: "sitemap",
			name: "Sitemap Presence",
			score: 8,
			maxScore: 10,
			weightPct: 1,
			status: "pass",
			hint: "Sitemap is up to date",
		},
		{
			id: "https-redirects",
			name: "HTTPS & Redirects",
			score: 10,
			maxScore: 10,
			weightPct: 2,
			status: "pass",
			hint: "HTTPS and canonical URLs configured",
		},
		{
			id: "page-freshness",
			name: "Page Freshness",
			score: 6,
			maxScore: 10,
			weightPct: 2,
			status: "warn",
			hint: "Add publication dates",
		},
		{
			id: "citation-anchors",
			name: "Citation Anchors",
			score: 6,
			maxScore: 10,
			weightPct: 2,
			status: "warn",
			hint: "Add id attributes to headings",
		},
	],
	files: [
		{ name: "llms.txt", content: "# Example\n> Description" },
		{ name: "schema.json", content: '{"@context":"https://schema.org"}' },
	],
	pages: [],
	pageScores: [
		{
			url: "https://example.com/",
			title: "Home",
			score: 60,
			maxScore: 75,
			grade: "C",
			dimensions: [
				{ id: "content-structure", score: 8, status: "pass" as const },
				{ id: "answer-first", score: 4, status: "warn" as const },
			],
		},
		{
			url: "https://example.com/about",
			title: "About Us",
			score: 45,
			maxScore: 75,
			grade: "D",
			dimensions: [
				{ id: "content-structure", score: 5, status: "warn" as const },
				{ id: "answer-first", score: 3, status: "fail" as const },
			],
		},
	],
	meta: {
		url: "https://example.com",
		robotsTxt: { raw: null, crawlerAccess: {}, crawlDelay: null },
		sitemapXml: null,
		existingLlmsTxt: null,
		platform: null,
		responseTimeMs: 200,
		aiTxt: null,
		humansTxt: null,
		sitemapLastmods: [],
	},
	pagesScanned: 5,
	duration: 3200,
	scannedAt: "2026-03-14T00:00:00.000Z",
	...emptyCrawlerScanFields(),
};

describe("scan command", () => {
	let logSpy: ReturnType<typeof vi.spyOn>;
	let errorSpy: ReturnType<typeof vi.spyOn>;
	let exitSpy: ReturnType<typeof vi.spyOn>;
	let tmpDir: string;

	beforeEach(async () => {
		const { scan } = await import("@aeorank/core");
		(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

		logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
		errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);

		tmpDir = join(tmpdir(), `aeorank-test-${Date.now()}`);
		mkdirSync(tmpDir, { recursive: true });
	});

	afterEach(() => {
		vi.restoreAllMocks();
		if (existsSync(tmpDir)) {
			rmSync(tmpDir, { recursive: true, force: true });
		}
	});

	it("produces score output in human format", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "output");

		await scanCommand.parseAsync(["node", "scan", "https://example.com", "--output", outputDir]);

		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allOutput).toContain("65/100");
		expect(allOutput).toContain("C");
	});

	it("outputs valid JSON in json format", async () => {
		const { scanCommand } = await import("../commands/scan.js");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--format",
			"json",
			"--no-files",
			"--no-report",
		]);

		// Find the JSON output call (the one with the full result)
		const jsonCall = logSpy.mock.calls.find((c) => {
			try {
				const parsed = JSON.parse(String(c[0]));
				return parsed.score !== undefined;
			} catch {
				return false;
			}
		});

		expect(jsonCall).toBeTruthy();
		const parsed = JSON.parse(String(jsonCall?.[0]));
		expect(parsed.score).toBe(65);
		expect(parsed.grade).toBe("C");
		expect(parsed.dimensions).toHaveLength(12);
		expect(parsed.dimensionCount).toBe(12);
		expect(parsed.files).toHaveLength(2);
		expect(parsed.generatedFiles).toEqual(["llms.txt", "schema.json"]);
		expect(parsed.version).toBeTruthy();
		expect(parsed.crawlerAccess).toBeDefined();
		expect(parsed.crawlerGate).toBeDefined();
		expect(parsed.crawlerGate.robotsTxt).toBe("missing");
		expect(parsed.crawlerGate.failed).toBe(false);
	});

	it("exits with error for invalid URL", async () => {
		const { scanCommand } = await import("../commands/scan.js");

		await scanCommand.parseAsync(["node", "scan", "not-a-url", "--no-files", "--no-report"]);

		expect(exitSpy).toHaveBeenCalledWith(1);
		const allErrors = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allErrors).toContain("not a valid URL");
	});

	it("writes files to output directory", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "files-output");

		await scanCommand.parseAsync(["node", "scan", "https://example.com", "--output", outputDir]);

		expect(existsSync(join(outputDir, "llms.txt"))).toBe(true);
		expect(existsSync(join(outputDir, "schema.json"))).toBe(true);
	});

	it("skips file writing with --no-files", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "no-files-output");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--output",
			outputDir,
			"--no-files",
			"--no-report",
		]);

		expect(existsSync(outputDir)).toBe(false);
	});

	it("errors when output files exist without --overwrite", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "existing-output");
		mkdirSync(outputDir, { recursive: true });
		writeFileSync(join(outputDir, "existing.txt"), "data");

		await scanCommand.parseAsync(["node", "scan", "https://example.com", "--output", outputDir]);

		expect(exitSpy).toHaveBeenCalledWith(1);
		const allErrors = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allErrors).toContain("already exist");
	});

	it("handles scan errors with actionable message", async () => {
		const { scan } = await import("@aeorank/core");
		(scan as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("fetch failed"));

		const { scanCommand } = await import("../commands/scan.js");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--no-files",
			"--no-report",
		]);

		expect(exitSpy).toHaveBeenCalledWith(1);
		const allErrors = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allErrors).toContain("Could not reach");
	});

	describe("--browser flag", () => {
		it("passes browser: true to scan config when --browser is set", async () => {
			const { scan } = await import("@aeorank/core");
			const scanFn = scan as ReturnType<typeof vi.fn>;
			scanFn.mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--browser",
				"--no-files",
				"--no-report",
			]);

			expect(scanFn).toHaveBeenCalledWith(
				"https://example.com",
				expect.objectContaining({ browser: true }),
			);
		});

		it("passes browser: false to scan config when --browser is not set", async () => {
			const { scan } = await import("@aeorank/core");
			const scanFn = scan as ReturnType<typeof vi.fn>;
			scanFn.mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--no-files",
				"--no-report",
			]);

			expect(scanFn).toHaveBeenCalledWith(
				"https://example.com",
				expect.objectContaining({ browser: false }),
			);
		});

		it("logs browser mode message when --browser is used", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--browser",
				"--no-files",
				"--no-report",
			]);

			const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(allOutput).toContain("browser mode");
		});

		it("works with -b shorthand flag", async () => {
			const { scan } = await import("@aeorank/core");
			const scanFn = scan as ReturnType<typeof vi.fn>;
			scanFn.mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"-b",
				"--no-files",
				"--no-report",
			]);

			expect(scanFn).toHaveBeenCalledWith(
				"https://example.com",
				expect.objectContaining({ browser: true }),
			);
		});
	});

	describe("--page flag", () => {
		it("outputs page-specific score when --page matches a page URL", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--page",
				"/about",
				"--no-files",
				"--no-report",
			]);

			const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(allOutput).toContain("About Us");
			expect(allOutput).toContain("45/75");
		});

		it("matches page URL by pathname including leading slash", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--page",
				"about",
				"--no-files",
				"--no-report",
			]);

			const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(allOutput).toContain("About Us");
		});

		it("shows error and available pages when --page path not found", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--page",
				"/nonexistent",
				"--no-files",
				"--no-report",
			]);

			expect(exitSpy).toHaveBeenCalledWith(1);
			const allErrors = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(allErrors).toContain("/nonexistent");
		});

		it("outputs only matching pageScore as JSON when --format json and --page are combined", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--format",
				"json",
				"--page",
				"/about",
				"--no-files",
				"--no-report",
			]);

			const jsonCall = logSpy.mock.calls.find((c) => {
				try {
					const parsed = JSON.parse(String(c[0]));
					return parsed.url !== undefined && parsed.score !== undefined;
				} catch {
					return false;
				}
			});

			expect(jsonCall).toBeTruthy();
			const parsed = JSON.parse(String(jsonCall?.[0]));
			expect(parsed.url).toBe("https://example.com/about");
			expect(parsed.score).toBe(45);
		});

		it("skips normal renderScore output when --page flag is set", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue(mockResult);

			const { scanCommand } = await import("../commands/scan.js");

			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--page",
				"/about",
				"--no-files",
				"--no-report",
			]);

			const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			// Should NOT show site-level score
			expect(allOutput).not.toContain("65/100");
		});
	});

	describe("--fail-on-crawler-block", () => {
		it("exits 2 when GPTBot is disallowed", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue({
				...mockResult,
				crawlerAccess: {
					GPTBot: "block",
					ClaudeBot: "allow",
					PerplexityBot: "allow",
					"Google-Extended": "allow",
				},
				crawlerGate: {
					checkedBots: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
					blockedBots: ["GPTBot"],
					unknownBots: [],
					failed: true,
					robotsTxt: "present",
				},
			});

			const { scanCommand } = await import("../commands/scan.js");
			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--fail-on-crawler-block",
				"--no-files",
				"--no-report",
			]);

			expect(exitSpy).toHaveBeenCalledWith(2);
			const allErrors = errorSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(allErrors).toContain("GPTBot");
		});

		it("exits 0 when robots.txt is missing (unknown is not blocked)", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue({
				...mockResult,
				crawlerAccess: {
					GPTBot: "unknown",
					ClaudeBot: "unknown",
					PerplexityBot: "unknown",
					"Google-Extended": "unknown",
				},
				crawlerGate: {
					checkedBots: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
					blockedBots: [],
					unknownBots: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
					failed: false,
					robotsTxt: "missing",
				},
			});

			const { scanCommand } = await import("../commands/scan.js");
			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--fail-on-crawler-block",
				"--no-files",
				"--no-report",
			]);

			expect(exitSpy).not.toHaveBeenCalled();
		});

		it("exits 0 when all gate bots are allowed", async () => {
			const { scan } = await import("@aeorank/core");
			(scan as ReturnType<typeof vi.fn>).mockResolvedValue({
				...mockResult,
				crawlerAccess: {
					GPTBot: "allow",
					ClaudeBot: "allow",
					PerplexityBot: "allow",
					"Google-Extended": "allow",
				},
				crawlerGate: {
					checkedBots: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
					blockedBots: [],
					unknownBots: [],
					failed: false,
					robotsTxt: "present",
				},
			});

			const { scanCommand } = await import("../commands/scan.js");
			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--fail-on-crawler-block",
				"--no-files",
				"--no-report",
			]);

			expect(exitSpy).not.toHaveBeenCalled();
		});
	});

	it("leads human output with the crawler table", async () => {
		const { scan } = await import("@aeorank/core");
		(scan as ReturnType<typeof vi.fn>).mockResolvedValue({
			...mockResult,
			crawlerAccess: {
				GPTBot: "allow",
				ClaudeBot: "block",
				PerplexityBot: "unknown",
				"Google-Extended": "allow",
			},
			crawlerGate: {
				checkedBots: ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended"],
				blockedBots: ["ClaudeBot"],
				unknownBots: ["PerplexityBot"],
				failed: true,
				robotsTxt: "present",
			},
		});

		const { scanCommand } = await import("../commands/scan.js");
		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--no-files",
			"--no-report",
		]);

		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		const crawlerIdx = allOutput.indexOf("AI Crawler Access");
		const scoreIdx = allOutput.indexOf("AEO Score");
		expect(crawlerIdx).toBeGreaterThanOrEqual(0);
		expect(scoreIdx).toBeGreaterThan(crawlerIdx);
		expect(allOutput).toContain("GPTBot");
		expect(allOutput).toMatch(/allow/);
		expect(allOutput).toMatch(/block/);
		expect(allOutput).toMatch(/unknown/);
	});

	it("prints the README badge and writes the share report", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "share-output");

		await scanCommand.parseAsync(["node", "scan", "https://example.com", "--output", outputDir]);

		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allOutput).toContain(readmeBadgeMarkdown(65));
		expect(allOutput).toContain("Report written");
		expect(allOutput).toContain(join(outputDir, "aeorank-report.md"));
		expect(allOutput).toContain(join(outputDir, "aeorank-report.html"));
		expect(readFileSync(join(outputDir, "aeorank-report.md"), "utf8")).toContain(
			"# AEO score 65/100 (C)",
		);
		expect(readFileSync(join(outputDir, "aeorank-report.html"), "utf8")).toContain("AEO score 65");
		expect(allOutput).not.toContain(STAR_ASK_LINE);
	});

	it("writes the share report when --no-files skips generated files", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "report-only");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--output",
			outputDir,
			"--no-files",
		]);

		expect(existsSync(join(outputDir, "llms.txt"))).toBe(false);
		expect(existsSync(join(outputDir, "aeorank-report.md"))).toBe(true);
		expect(existsSync(join(outputDir, "aeorank-report.html"))).toBe(true);
	});

	it("skips the share report with --no-report", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "no-report");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--output",
			outputDir,
			"--no-files",
			"--no-report",
		]);

		expect(existsSync(outputDir)).toBe(false);
		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allOutput).toContain(readmeBadgeMarkdown(65));
		expect(allOutput).not.toContain("Report written");
	});

	it("keeps JSON output free of the badge, report files, and star ask", async () => {
		const { scanCommand } = await import("../commands/scan.js");
		const outputDir = join(tmpDir, "json-quiet");

		await scanCommand.parseAsync([
			"node",
			"scan",
			"https://example.com",
			"--json",
			"--output",
			outputDir,
			"--no-files",
		]);

		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allOutput).not.toContain("img.shields.io");
		expect(allOutput).not.toContain(STAR_ASK_LINE);
		expect(existsSync(outputDir)).toBe(false);
		expect(JSON.parse(allOutput).score).toBe(65);
	});

	it("prints the star ask only for an interactive TTY", async () => {
		const previousTty = process.stdout.isTTY;
		Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
		vi.stubEnv("CI", "");
		vi.stubEnv("AEORANK_NO_STAR_ASK", "");

		try {
			const { scanCommand } = await import("../commands/scan.js");
			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--no-files",
				"--no-report",
			]);
			const shown = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(shown).toContain(STAR_ASK_LINE);

			logSpy.mockClear();
			vi.stubEnv("CI", "true");
			await scanCommand.parseAsync([
				"node",
				"scan",
				"https://example.com",
				"--no-files",
				"--no-report",
			]);
			const hidden = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
			expect(hidden).not.toContain(STAR_ASK_LINE);
		} finally {
			Object.defineProperty(process.stdout, "isTTY", { value: previousTty, configurable: true });
			vi.unstubAllEnvs();
		}
	});

	it("accepts a URL without the scan subcommand", async () => {
		const { program } = await import("../index.js");
		const outputDir = join(tmpDir, "default-command");

		await program.parseAsync([
			"node",
			"aeorank",
			"https://example.com",
			"--output",
			outputDir,
			"--no-files",
			"--no-report",
		]);

		const allOutput = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
		expect(allOutput).toContain("65/100");
		expect(allOutput).toContain(readmeBadgeMarkdown(65));
	});
});
