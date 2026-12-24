import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
	KNOWN_FILES,
	apiConfigFromEnv,
	callApi,
	checkAiCrawlers,
	explainDimension,
	getScan,
	listDimensions,
	rankFixes,
	scanSummaryText,
	summarizeScan,
	writeGeneratedFiles,
} from "./tools.js";

const VERSION = "0.1.0";

type ToolResult = {
	content: { type: "text"; text: string }[];
	isError?: boolean;
};

const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });
const json = (value: unknown): ToolResult => text(JSON.stringify(value, null, 2));
const fail = (err: unknown): ToolResult => ({
	content: [{ type: "text", text: `Error: ${err instanceof Error ? err.message : String(err)}` }],
	isError: true,
});

export function createServer(): McpServer {
	const server = new McpServer(
		{ name: "aeorank", version: VERSION },
		{
			instructions:
				"AEOrank scores how ready a website is for AI search engines (ChatGPT, Claude, Perplexity, Google AI Overviews) across 36 deterministic dimensions and generates the fix files (llms.txt, schema.json, robots-patch.txt, ...). Start with scan_site, then get_fixes for what to change, then generate_files to get the files. check_ai_crawlers is a fast robots.txt-only check. Scores are deterministic: the same site gives the same score.",
		},
	);

	const urlArg = z.string().min(1).describe("Site URL, e.g. https://example.com (scheme optional)");
	const maxPagesArg = z.number().int().min(1).max(50).optional().describe("Pages to crawl (default 10, max 50)");
	const freshArg = z.boolean().optional().describe("Ignore the 10-minute cache and rescan");

	server.registerTool(
		"scan_site",
		{
			title: "Scan a site for AI-search readiness",
			description:
				"Crawl a site and return its deterministic AEO score (0-100), grade, pillar breakdown, AI crawler access from robots.txt, and the five highest-value fixes. Runs locally; no account needed.",
			inputSchema: { url: urlArg, max_pages: maxPagesArg, fresh: freshArg },
			annotations: { readOnlyHint: true, openWorldHint: true },
		},
		async ({ url, max_pages, fresh }) => {
			try {
				const result = await getScan(url, { maxPages: max_pages, fresh });
				const summary = summarizeScan(result);
				return text(`${scanSummaryText(summary)}\n\n---\n${JSON.stringify(summary, null, 2)}`);
			} catch (err) {
				return fail(err);
			}
		},
	);

	server.registerTool(
		"get_fixes",
		{
			title: "Ranked fixes",
			description:
				"List every failing or warning dimension for a site, ranked by how many score points fixing it can add, each with a concrete hint. Reuses a scan from the last 10 minutes.",
			inputSchema: {
				url: urlArg,
				limit: z.number().int().min(1).max(36).optional().describe("How many fixes (default 10)"),
				max_pages: maxPagesArg,
			},
			annotations: { readOnlyHint: true, openWorldHint: true },
		},
		async ({ url, limit, max_pages }) => {
			try {
				const result = await getScan(url, { maxPages: max_pages });
				return json({ url: result.url, score: result.score, grade: result.grade, fixes: rankFixes(result, limit ?? 10) });
			} catch (err) {
				return fail(err);
			}
		},
	);

	server.registerTool(
		"generate_files",
		{
			title: "Generate AI-readiness files",
			description: `Generate the fix files for a site (${KNOWN_FILES.join(", ")}). Returns their contents. With output_dir, also writes them to that folder (must be inside the server's working directory).`,
			inputSchema: {
				url: urlArg,
				files: z.array(z.string()).optional().describe("Only these file names (default: all)"),
				output_dir: z.string().optional().describe("Relative folder to write into, e.g. public or ./aeorank-output"),
				max_pages: maxPagesArg,
			},
			annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
		},
		async ({ url, files, output_dir, max_pages }) => {
			try {
				const result = await getScan(url, { maxPages: max_pages });
				const wanted = files?.length ? result.files.filter((f) => files.includes(f.name)) : result.files;
				if (files?.length && wanted.length === 0) {
					return fail(new Error(`No matching files. Available: ${result.files.map((f) => f.name).join(", ")}`));
				}
				const written = output_dir ? await writeGeneratedFiles(wanted, output_dir) : [];
				const body = wanted.map((f) => `=== ${f.name} ===\n${f.content}`).join("\n\n");
				const head = written.length ? `Wrote ${written.length} files: ${written.join(", ")}\n\n` : "";
				return text(head + body);
			} catch (err) {
				return fail(err);
			}
		},
	);

	server.registerTool(
		"check_ai_crawlers",
		{
			title: "Check AI crawler access",
			description:
				"Fast robots.txt-only check: is GPTBot, ClaudeBot, PerplexityBot, Google-Extended (and others) allowed, blocked or unknown? A missing robots.txt is unknown, not blocked.",
			inputSchema: { url: urlArg },
			annotations: { readOnlyHint: true, openWorldHint: true },
		},
		async ({ url }) => {
			try {
				return json(await checkAiCrawlers(url));
			} catch (err) {
				return fail(err);
			}
		},
	);

	server.registerTool(
		"explain_dimension",
		{
			title: "Explain a scoring dimension",
			description: "Weight, max score and pillar for one of the 36 dimensions. Omit id to list all of them.",
			inputSchema: { id: z.string().optional().describe("Dimension id or name, e.g. llms-txt") },
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			if (!id) return json(listDimensions());
			const d = explainDimension(id);
			return d ? json(d) : fail(new Error(`Unknown dimension "${id}". Call without id to list them.`));
		},
	);

	// Account tools: only when AEORANK_API_KEY is set (Agency plan key).
	const api = apiConfigFromEnv();
	if (api) {
		server.registerTool(
			"list_sites",
			{
				title: "List my AEOrank sites",
				description: "Sites in your AEOrank account with their latest score.",
				inputSchema: {},
				annotations: { readOnlyHint: true, openWorldHint: true },
			},
			async () => {
				try {
					return json(await callApi(api, "GET", "/api/v1/sites"));
				} catch (err) {
					return fail(err);
				}
			},
		);

		server.registerTool(
			"get_site_history",
			{
				title: "Score history for a site",
				description: "Recent scans for one site in your account, newest first.",
				inputSchema: {
					site_id: z.string().uuid(),
					limit: z.number().int().min(1).max(100).optional(),
				},
				annotations: { readOnlyHint: true, openWorldHint: true },
			},
			async ({ site_id, limit }) => {
				try {
					return json(await callApi(api, "GET", `/api/v1/sites/${site_id}/scans?limit=${limit ?? 20}`));
				} catch (err) {
					return fail(err);
				}
			},
		);

		server.registerTool(
			"start_cloud_scan",
			{
				title: "Start a scan in my account",
				description:
					"Queue a scan in your AEOrank account (counts against your monthly quota; history, alerts and the dashboard update). Poll with get_cloud_scan.",
				inputSchema: { url: urlArg },
				annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
			},
			async ({ url }) => {
				try {
					return json(await callApi(api, "POST", "/api/v1/scans", { url }));
				} catch (err) {
					return fail(err);
				}
			},
		);

		server.registerTool(
			"get_cloud_scan",
			{
				title: "Get a scan from my account",
				description: "Status and results of a scan in your account. include_files adds the generated files.",
				inputSchema: { scan_id: z.string().uuid(), include_files: z.boolean().optional() },
				annotations: { readOnlyHint: true, openWorldHint: true },
			},
			async ({ scan_id, include_files }) => {
				try {
					return json(await callApi(api, "GET", `/api/v1/scans/${scan_id}${include_files ? "?include=files" : ""}`));
				} catch (err) {
					return fail(err);
				}
			},
		);
	}

	return server;
}

async function main() {
	if (process.argv.includes("--version") || process.argv.includes("-v")) {
		console.log(VERSION);
		return;
	}
	const server = createServer();
	await server.connect(new StdioServerTransport());
	// stdout is the protocol channel; log to stderr only.
	console.error(`aeorank-mcp ${VERSION} ready on stdio${apiConfigFromEnv() ? " (account tools on)" : ""}`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
