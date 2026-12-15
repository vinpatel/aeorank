import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
	type ShareReport,
	badgeColorForScore,
	readmeBadgeMarkdown,
	renderReportHtml,
	renderReportMarkdown,
	shouldShowStarAsk,
	writeShareReport,
} from "../ui/share.js";

const report: ShareReport = {
	url: "https://example.com",
	siteName: "Example",
	score: 82,
	grade: "B",
	scannedAt: "2026-12-15T00:00:00.000Z",
	dimensions: [
		{
			name: "llms.txt Presence",
			score: 0,
			maxScore: 10,
			weightPct: 5,
			status: "fail",
			hint: "Create /llms.txt with an H1",
		},
		{
			name: "Schema.org Markup",
			score: 8,
			maxScore: 10,
			weightPct: 4,
			status: "pass",
			hint: "Schema coverage is solid",
		},
		{
			name: "Answer-First Formatting",
			score: 3,
			maxScore: 10,
			weightPct: 5,
			status: "fail",
			hint: "Lead with the answer",
		},
	],
};

function starAsk(overrides: Partial<Parameters<typeof shouldShowStarAsk>[0]> = {}) {
	return shouldShowStarAsk({
		ci: undefined,
		noStarAskFlag: false,
		noStarAskEnv: undefined,
		stdoutIsTTY: true,
		machineOutput: false,
		...overrides,
	});
}

describe("badgeColorForScore", () => {
	it("maps grade bands to shields.io colors", () => {
		expect(badgeColorForScore(100)).toBe("brightgreen");
		expect(badgeColorForScore(95)).toBe("brightgreen");
		expect(badgeColorForScore(94)).toBe("green");
		expect(badgeColorForScore(85)).toBe("green");
		expect(badgeColorForScore(84)).toBe("yellowgreen");
		expect(badgeColorForScore(82)).toBe("yellowgreen");
		expect(badgeColorForScore(70)).toBe("yellowgreen");
		expect(badgeColorForScore(69)).toBe("yellow");
		expect(badgeColorForScore(55)).toBe("yellow");
		expect(badgeColorForScore(54)).toBe("orange");
		expect(badgeColorForScore(40)).toBe("orange");
		expect(badgeColorForScore(39)).toBe("red");
		expect(badgeColorForScore(0)).toBe("red");
	});
});

describe("readmeBadgeMarkdown", () => {
	it("builds a static shields.io badge for score 82", () => {
		expect(readmeBadgeMarkdown(82)).toBe(
			"[![AEO score 82](https://img.shields.io/badge/AEO%20score-82-yellowgreen)](https://github.com/vinpatel/aeorank)",
		);
	});

	it("rounds the score before choosing the color", () => {
		expect(readmeBadgeMarkdown(84.6)).toBe(
			"[![AEO score 85](https://img.shields.io/badge/AEO%20score-85-green)](https://github.com/vinpatel/aeorank)",
		);
		expect(readmeBadgeMarkdown(39.4)).toContain("AEO%20score-39-red");
	});
});

describe("shouldShowStarAsk", () => {
	it("shows the line for an interactive human run", () => {
		expect(starAsk()).toBe(true);
	});

	it("hides the line when CI is set", () => {
		expect(starAsk({ ci: "true" })).toBe(false);
		expect(starAsk({ ci: "1" })).toBe(false);
		expect(starAsk({ ci: "false" })).toBe(false);
	});

	it("treats an empty CI value as unset", () => {
		expect(starAsk({ ci: "" })).toBe(true);
		expect(starAsk({ ci: undefined })).toBe(true);
	});

	it("hides the line when stdout is not a TTY", () => {
		expect(starAsk({ stdoutIsTTY: false })).toBe(false);
	});

	it("hides the line for machine output", () => {
		expect(starAsk({ machineOutput: true })).toBe(false);
	});

	it("hides the line for --no-star-ask", () => {
		expect(starAsk({ noStarAskFlag: true })).toBe(false);
	});

	it("hides the line when AEORANK_NO_STAR_ASK=1", () => {
		expect(starAsk({ noStarAskEnv: "1" })).toBe(false);
		expect(starAsk({ noStarAskEnv: "0" })).toBe(true);
		expect(starAsk({ noStarAskEnv: "true" })).toBe(true);
	});
});

describe("writeShareReport", () => {
	const dirs: string[] = [];

	afterEach(() => {
		for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
		dirs.length = 0;
	});

	it("writes markdown and html with the score, badge, and top findings", () => {
		const dir = mkdtempSync(join(tmpdir(), "aeorank-report-"));
		dirs.push(dir);

		const [markdownPath, htmlPath] = writeShareReport(dir, report);
		const markdown = readFileSync(markdownPath, "utf8");
		const html = readFileSync(htmlPath, "utf8");

		expect(markdownPath).toBe(join(dir, "aeorank-report.md"));
		expect(htmlPath).toBe(join(dir, "aeorank-report.html"));
		expect(markdown).toContain("# AEO score 82/100 (B)");
		expect(markdown).toContain(readmeBadgeMarkdown(82));
		expect(markdown).toContain("There is no hosted report URL.");
		const findings = markdown.split("## Top findings")[1]?.split("## Dimensions")[0] ?? "";
		expect(findings).toContain("Create /llms.txt with an H1");
		expect(findings).toContain("Lead with the answer");
		expect(findings).not.toContain("Schema coverage is solid");
		expect(html).toContain("AEO score 82/100 (B)");
		expect(html).toContain("AEO%20score-82-yellowgreen");
		expect(html).toContain("Create /llms.txt with an H1");

		for (const body of [markdown, html]) {
			const urls = body.match(/https?:\/\/[^\s)"<]+/g) ?? [];
			expect(urls.length).toBeGreaterThan(0);
			for (const raw of urls) {
				const url = new URL(raw);
				expect(url.protocol).toBe("https:");
				const knownHost =
					url.hostname === "example.com" ||
					url.hostname === "img.shields.io" ||
					(url.hostname === "github.com" && url.pathname === "/vinpatel/aeorank");
				expect(knownHost).toBe(true);
			}
		}
	});

	it("escapes HTML in findings", () => {
		const html = renderReportHtml({
			...report,
			siteName: "A & B",
			dimensions: [
				{
					name: "<script>",
					score: 1,
					maxScore: 10,
					weightPct: 5,
					status: "fail",
					hint: `use "quotes" & <tags>`,
				},
			],
		});
		expect(html).toContain("A &amp; B");
		expect(html).toContain("&lt;script&gt;");
		expect(html).toContain("use &quot;quotes&quot; &amp; &lt;tags&gt;");
		expect(html).not.toContain("<script>");
	});

	it("keeps the Action badge bands aligned with badgeColorForScore", () => {
		const actionPath = fileURLToPath(new URL("../../../../action/action.yml", import.meta.url));
		const action = readFileSync(actionPath, "utf8");
		expect(action).toContain("comment-on-pr:");
		expect(action).toContain("inputs['comment-on-pr'] == 'true'");
		expect(action).toContain("fail-on-crawler-block");
		for (const band of [
			'if (score >= 95) return "brightgreen"',
			'if (score >= 85) return "green"',
			'if (score >= 70) return "yellowgreen"',
			'if (score >= 55) return "yellow"',
			'if (score >= 40) return "orange"',
			'return "red"',
		]) {
			expect(action).toContain(band);
		}
	});

	it("says when every dimension is passing", () => {
		const markdown = renderReportMarkdown({
			...report,
			dimensions: report.dimensions.map((dimension) => ({ ...dimension, status: "pass" })),
		});
		expect(markdown).toContain("All scored dimensions are passing.");
	});
});
