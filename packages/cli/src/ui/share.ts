import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import chalk from "chalk";

/** Static shields.io badge target. There is no hosted report URL. */
export const BADGE_REPO_URL = "https://github.com/vinpatel/aeorank";

export const STAR_ASK_LINE =
	"If this helped, a star on github.com/vinpatel/aeorank helps others find it.";

export const REPORT_MARKDOWN_NAME = "aeorank-report.md";
export const REPORT_HTML_NAME = "aeorank-report.html";

/**
 * Shields.io color for a 0–100 score.
 * Bands follow the letter grades in `@aeorank/core` (`GRADE_THRESHOLDS`):
 * A+ ≥95 brightgreen, A ≥85 green, B ≥70 yellowgreen, C ≥55 yellow, D ≥40 orange, else red.
 */
export function badgeColorForScore(score: number): string {
	if (score >= 95) return "brightgreen";
	if (score >= 85) return "green";
	if (score >= 70) return "yellowgreen";
	if (score >= 55) return "yellow";
	if (score >= 40) return "orange";
	return "red";
}

export function roundedScore(score: number): number {
	return Math.round(score);
}

/** Copy-paste README badge. Color is chosen from the rounded score. */
export function readmeBadgeMarkdown(score: number): string {
	const rounded = roundedScore(score);
	const color = badgeColorForScore(rounded);
	const label = `AEO score ${rounded}`;
	const image = `https://img.shields.io/badge/AEO%20score-${rounded}-${color}`;
	return `[![${label}](${image})](${BADGE_REPO_URL})`;
}

export interface StarAskInput {
	/** `process.env.CI`. Any non-empty value counts as set. */
	ci: string | undefined;
	/** True when `--no-star-ask` was passed. */
	noStarAskFlag: boolean;
	/** `process.env.AEORANK_NO_STAR_ASK`. Only `"1"` suppresses. */
	noStarAskEnv: string | undefined;
	stdoutIsTTY: boolean;
	/** `--format json`, `--json`, or any other machine-readable mode. */
	machineOutput: boolean;
}

export function shouldShowStarAsk(input: StarAskInput): boolean {
	if (input.machineOutput) return false;
	if (input.noStarAskFlag) return false;
	if (input.noStarAskEnv === "1") return false;
	if (input.ci !== undefined && input.ci.length > 0) return false;
	if (!input.stdoutIsTTY) return false;
	return true;
}

export interface ShareDimension {
	name: string;
	score: number;
	maxScore: number;
	weightPct: number;
	status: string;
	hint: string;
}

export interface ShareReport {
	url: string;
	siteName: string;
	score: number;
	grade: string;
	scannedAt: string;
	dimensions: ShareDimension[];
}

/** Non-passing dimensions, highest weight first, then lowest score. */
export function topFindings(dimensions: ShareDimension[], limit = 3): ShareDimension[] {
	return dimensions
		.filter((dimension) => dimension.status !== "pass")
		.sort((a, b) => {
			const byWeight = b.weightPct - a.weightPct;
			if (byWeight !== 0) return byWeight;
			return a.score - b.score;
		})
		.slice(0, limit);
}

export function renderReadmeBadgeBlock(score: number): string {
	const badge = readmeBadgeMarkdown(score);
	return [
		"",
		chalk.bold("  README badge"),
		chalk.dim("  Copy this into your README. It is a static shields.io image."),
		"",
		`  ${badge}`,
		"",
	].join("\n");
}

export function renderShareBanner(score: number, grade: string): string {
	const rounded = roundedScore(score);
	return [
		"",
		chalk.bold(`  AEO score: ${rounded}/100 (${grade})`),
		renderReadmeBadgeBlock(score),
	].join("\n");
}

export function renderReportPaths(paths: readonly string[]): string {
	const lines = [chalk.bold("  Report written"), ""];
	for (const reportPath of paths) {
		lines.push(`    ${chalk.dim("→")} ${reportPath}`);
	}
	lines.push("");
	return lines.join("\n");
}

export function renderStarAsk(): string {
	return `${chalk.dim(`  ${STAR_ASK_LINE}`)}\n`;
}

function findingLine(dimension: ShareDimension, index: number): string {
	return `${index + 1}. **${dimension.name}** (${dimension.score}/${dimension.maxScore}, ${dimension.weightPct}%) — ${dimension.hint}`;
}

export function renderReportMarkdown(report: ShareReport): string {
	const badge = readmeBadgeMarkdown(report.score);
	const findings = topFindings(report.dimensions);
	const findingBlock =
		findings.length > 0
			? findings.map(findingLine).join("\n")
			: "All scored dimensions are passing.";
	const rows = report.dimensions
		.map(
			(dimension) =>
				`| ${dimension.name} | ${dimension.score}/${dimension.maxScore} | ${dimension.status} | ${dimension.hint} |`,
		)
		.join("\n");

	return `# AEO score ${roundedScore(report.score)}/100 (${report.grade})

**${report.siteName}** — ${report.url}

Scanned ${report.scannedAt} by aeorank-cli. This file is the report. There is no hosted report URL.

## README badge

\`\`\`md
${badge}
\`\`\`

${badge}

## Top findings

${findingBlock}

## Dimensions

| Dimension | Score | Status | Recommendation |
|-----------|-------|--------|----------------|
${rows}
`;
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");
}

export function renderReportHtml(report: ShareReport): string {
	const rounded = roundedScore(report.score);
	const color = badgeColorForScore(rounded);
	const badge = readmeBadgeMarkdown(report.score);
	const image = `https://img.shields.io/badge/AEO%20score-${rounded}-${color}`;
	const findings = topFindings(report.dimensions);
	const findingHtml =
		findings.length > 0
			? `<ol>${findings
					.map(
						(dimension) =>
							`<li><strong>${escapeHtml(dimension.name)}</strong> (${dimension.score}/${dimension.maxScore}, ${dimension.weightPct}%) — ${escapeHtml(dimension.hint)}</li>`,
					)
					.join("")}</ol>`
			: "<p>All scored dimensions are passing.</p>";
	const rows = report.dimensions
		.map(
			(dimension) =>
				`<tr><td>${escapeHtml(dimension.name)}</td><td>${dimension.score}/${dimension.maxScore}</td><td>${escapeHtml(dimension.status)}</td><td>${escapeHtml(dimension.hint)}</td></tr>`,
		)
		.join("");

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>AEO score ${rounded}/100 (${escapeHtml(report.grade)})</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 2rem auto; max-width: 48rem; color: #1a1a1a; }
  code, pre { font-family: ui-monospace, monospace; }
  pre { background: #f4f4f4; padding: 1rem; overflow: auto; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #ccc; padding: 0.4rem 0.6rem; text-align: left; vertical-align: top; }
</style>
</head>
<body>
<h1>AEO score ${rounded}/100 (${escapeHtml(report.grade)})</h1>
<p><strong>${escapeHtml(report.siteName)}</strong> — <a href="${escapeHtml(report.url)}">${escapeHtml(report.url)}</a></p>
<p>Scanned ${escapeHtml(report.scannedAt)} by aeorank-cli. This file is the report. There is no hosted report URL.</p>
<p><a href="${BADGE_REPO_URL}"><img alt="AEO score ${rounded}" src="${image}"></a></p>
<h2>README badge</h2>
<pre><code>${escapeHtml(badge)}</code></pre>
<h2>Top findings</h2>
${findingHtml}
<h2>Dimensions</h2>
<table>
<thead><tr><th>Dimension</th><th>Score</th><th>Status</th><th>Recommendation</th></tr></thead>
<tbody>${rows}</tbody>
</table>
</body>
</html>
`;
}

/** Write `aeorank-report.md` and `aeorank-report.html`. Returns absolute paths. */
export function writeShareReport(directory: string, report: ShareReport): [string, string] {
	const dir = resolve(directory);
	mkdirSync(dir, { recursive: true });
	const markdownPath = join(dir, REPORT_MARKDOWN_NAME);
	const htmlPath = join(dir, REPORT_HTML_NAME);
	writeFileSync(markdownPath, renderReportMarkdown(report), "utf8");
	writeFileSync(htmlPath, renderReportHtml(report), "utf8");
	return [markdownPath, htmlPath];
}
