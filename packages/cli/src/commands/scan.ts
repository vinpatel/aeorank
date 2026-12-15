import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	DIMENSION_DEFS,
	PILLAR_GROUPS,
	buildCrawlerReport,
	crawlerBlockCheckCopy,
	scan,
} from "@aeorank/core";
import type { ScanResult } from "@aeorank/core";
import chalk from "chalk";
import { Command } from "commander";
import { loadConfig, mergeConfig } from "../config.js";
import { handleError } from "../errors.js";
import {
	renderCrawlerTable,
	renderDimensionTable,
	renderNextSteps,
	renderPageScore,
	renderScore,
} from "../ui/score-display.js";
import {
	renderReadmeBadgeBlock,
	renderReportPaths,
	renderShareBanner,
	renderStarAsk,
	shouldShowStarAsk,
	writeShareReport,
} from "../ui/share.js";
import { createSpinner } from "../ui/spinner.js";
import { getCliVersion } from "../version.js";

/** Exit code when `--fail-on-crawler-block` trips on an explicit robots.txt disallow. */
export const CRAWLER_BLOCK_EXIT_CODE = 2;

function withCliJsonFields(result: ScanResult): ScanResult & { version: string } {
	const report =
		result.crawlerAccess && result.crawlerGate
			? { crawlerAccess: result.crawlerAccess, crawlerGate: result.crawlerGate }
			: buildCrawlerReport(result.meta.robotsTxt);
	return {
		...result,
		...report,
		dimensionCount: result.dimensions.length,
		generatedFiles: result.files.map((f) => f.name),
		version: getCliVersion(),
	};
}

export const scanCommand = new Command("scan")
	.description("Scan a URL for AEO (AI Engine Optimization) score")
	.argument("<url>", "URL to scan")
	.option("-f, --format <format>", "Output format (human or json)", "human")
	.option("--json", "Machine-readable JSON (same as --format json)")
	.option(
		"-o, --output <dir>",
		"Directory for generated files and aeorank-report.md / aeorank-report.html",
		"./aeorank-output",
	)
	.option("--max-pages <n>", "Maximum pages to scan", Number.parseInt as unknown as undefined)
	.option("-v, --verbose", "Show detailed scan progress")
	.option("--overwrite", "Overwrite existing output files")
	.option("--no-files", "Skip writing generated files")
	.option("--no-report", "Skip writing aeorank-report.md and aeorank-report.html")
	.option("--no-star-ask", "Do not print the GitHub star line after a successful scan")
	.option("-c, --config <path>", "Path to config file")
	.option("-b, --browser", "Use Playwright for JavaScript-rendered pages (SPAs)")
	.option(
		"--pillar <name>",
		"Filter dimensions to a specific pillar (answer-readiness, content-structure, trust-authority, technical-foundation, ai-discovery)",
	)
	.option("--page <path>", "Show score for a specific page path (e.g. /about)")
	.option(
		"--fail-on-crawler-block",
		"Exit 2 if GPTBot, ClaudeBot, PerplexityBot, or Google-Extended is disallowed in robots.txt (fail the PR if GPTBot is blocked). Missing robots.txt is unknown, not blocked.",
	)
	.action(async (url: string, options: ScanOptions) => {
		const isJson = options.format === "json" || options.json === true;
		const spinner = createSpinner(`Scanning ${url}...`, isJson);

		try {
			// Validate URL
			try {
				new URL(url);
			} catch {
				const suggestion = url.includes(".")
					? `Did you mean https://${url}?`
					: "Provide a full URL like https://example.com";
				if (isJson) {
					console.log(JSON.stringify({ error: `'${url}' is not a valid URL.`, suggestion }));
				} else {
					console.error(chalk.red(`Error: '${url}' is not a valid URL.`));
					console.error(suggestion);
				}
				process.exit(1);
			}

			// Load and merge config
			const userConfig = await loadConfig(options.config);
			const { scanConfig, outputDir: configOutputDir } = mergeConfig(userConfig, {
				maxPages: options.maxPages,
				output: options.output !== "./aeorank-output" ? options.output : undefined,
				browser: options.browser ?? false,
				// CLI is a local trusted context — allow scanning localhost and
				// other private ranges while devs iterate on their sites. The
				// web service still defaults to blocking these.
				allowPrivateHosts: true,
			});

			// Use config output dir if CLI didn't override
			if (options.output === "./aeorank-output" && configOutputDir !== "./aeorank-output") {
				options.output = configOutputDir;
			}

			// Start scanning
			if (options.browser) {
				console.log("  Using browser mode (Playwright) for JavaScript rendering...\n");
			}
			spinner.start();

			const result = await scan(url, scanConfig);

			spinner.stop();

			// --page flag: filter to single page output
			if (options.page) {
				// Normalize: ensure leading slash
				const pagePath = options.page.startsWith("/") ? options.page : `/${options.page}`;
				const matchedPage = result.pageScores.find((p) => {
					try {
						return new URL(p.url).pathname === pagePath;
					} catch {
						return false;
					}
				});

				if (!matchedPage) {
					const availablePaths = result.pageScores
						.map((p) => {
							try {
								return new URL(p.url).pathname;
							} catch {
								return p.url;
							}
						})
						.join(", ");
					if (isJson) {
						console.log(
							JSON.stringify({
								error: `No page found matching ${pagePath}.`,
								availablePages: result.pageScores.map((p) => p.url),
							}),
						);
					} else {
						console.error(chalk.red(`Error: No page found matching ${pagePath}.`));
						console.error(`Scanned pages: ${availablePaths}`);
					}
					process.exit(1);
				}

				if (isJson) {
					console.log(JSON.stringify(matchedPage, null, 2));
				} else {
					console.log(renderCrawlerTable(result));
					console.log(renderPageScore(matchedPage, DIMENSION_DEFS));
					console.log(renderReadmeBadgeBlock(result.score));
				}
			} else if (isJson) {
				// JSON output mode (no --page)
				// Filter dimensions by pillar if --pillar is set
				if (options.pillar) {
					const pillar = PILLAR_GROUPS.find((p) => p.id === options.pillar);
					if (pillar) {
						result.dimensions = result.dimensions.filter((d) => pillar.dimensionIds.includes(d.id));
					}
				}
				console.log(JSON.stringify(withCliJsonFields(result), null, 2));
			} else {
				// Human output mode — crawler table leads
				console.log(renderCrawlerTable(result));
				console.log(renderScore(result));
				console.log(renderDimensionTable(result.dimensions, options.pillar));
				console.log(renderNextSteps(result.dimensions, options.pillar));
			}

			// Write files
			if (options.files !== false) {
				const outputDir = resolve(options.output);

				// Check for existing files
				if (existsSync(outputDir) && readdirSync(outputDir).length > 0 && !options.overwrite) {
					console.error(chalk.red(`Error: Output files already exist in ${outputDir}.`));
					console.error("Use --overwrite to replace existing files.");
					process.exit(1);
				}

				mkdirSync(outputDir, { recursive: true });

				const writtenFiles: string[] = [];
				for (const file of result.files) {
					const filePath = join(outputDir, file.name);
					writeFileSync(filePath, file.content, "utf-8");
					writtenFiles.push(filePath);
				}

				if (!isJson && writtenFiles.length > 0) {
					console.log(chalk.bold("\n  Files written:"));
					for (const fp of writtenFiles) {
						console.log(`    ${chalk.dim("→")} ${fp}`);
					}
					console.log("");
				}
			}

			const gate = result.crawlerGate ?? buildCrawlerReport(result.meta.robotsTxt).crawlerGate;
			const failingGate = Boolean(options.failOnCrawlerBlock && gate.failed);

			if (!isJson) {
				// Repeat the score beside the badge after the dimension table so a
				// long scan still ends on the copy-paste snippet.
				if (!options.page) {
					console.log(renderShareBanner(result.score, result.grade));
				}
				if (options.report !== false) {
					const reportPaths = writeShareReport(options.output, result);
					console.log(renderReportPaths(reportPaths));
				}
				if (
					!failingGate &&
					shouldShowStarAsk({
						ci: process.env.CI,
						noStarAskFlag: options.starAsk === false,
						noStarAskEnv: process.env.AEORANK_NO_STAR_ASK,
						stdoutIsTTY: Boolean(process.stdout.isTTY),
						machineOutput: false,
					})
				) {
					console.log(renderStarAsk());
				}
			}

			if (failingGate) {
				const { title, summary } = crawlerBlockCheckCopy(gate.blockedBots);
				if (isJson) {
					// JSON already printed; annotate stderr for CI logs
					console.error(
						JSON.stringify({
							error: title,
							suggestion: summary,
							exitCode: CRAWLER_BLOCK_EXIT_CODE,
						}),
					);
				} else {
					console.error(chalk.red(`Error: ${title}`));
					console.error(summary);
				}
				process.exit(CRAWLER_BLOCK_EXIT_CODE);
			}
		} catch (error) {
			spinner.stop();
			const { message, suggestion } = handleError(error);

			if (isJson) {
				console.log(JSON.stringify({ error: message, suggestion }));
			} else {
				console.error(chalk.red(`Error: ${message}`));
				console.error(suggestion);
			}

			process.exit(1);
		}
	});

interface ScanOptions {
	format: string;
	json?: boolean;
	output: string;
	maxPages?: number;
	verbose?: boolean;
	overwrite?: boolean;
	files?: boolean;
	report?: boolean;
	starAsk?: boolean;
	config?: string;
	browser?: boolean;
	pillar?: string;
	page?: string;
	failOnCrawlerBlock?: boolean;
}
