import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
	DIMENSION_DEFS,
	GENERATED_FILE_NAMES,
	PILLAR_GROUPS,
	type ScanResult,
	buildCrawlerReport,
	parseRobotsTxt,
	scan,
} from "@aeorank/core";

// ---------------------------------------------------------------------------
// Scan cache: several tools usually run against the same URL in one session
// (score, then fixes, then files). A 10-minute cache keeps them consistent
// and avoids re-crawling.
// ---------------------------------------------------------------------------

const CACHE_TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { at: number; result: ScanResult }>();

export type ScanFn = (url: string, maxPages: number) => Promise<ScanResult>;

// AEORANK_ALLOW_PRIVATE=1 lets a local dev server (localhost:3000) be scanned.
const defaultScan: ScanFn = (url, maxPages) =>
	scan(url, { maxPages, allowPrivateHosts: process.env.AEORANK_ALLOW_PRIVATE === "1" });

export function normalizeInputUrl(raw: string): string {
	const withScheme = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
	const u = new URL(withScheme);
	if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http(s) URLs can be scanned");
	return u.toString();
}

export async function getScan(
	rawUrl: string,
	opts: { maxPages?: number; fresh?: boolean; scanFn?: ScanFn } = {},
): Promise<ScanResult> {
	const url = normalizeInputUrl(rawUrl);
	const maxPages = Math.min(Math.max(opts.maxPages ?? 10, 1), 50);
	const key = `${url}|${maxPages}`;
	const hit = cache.get(key);
	if (!opts.fresh && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.result;
	const result = await (opts.scanFn ?? defaultScan)(url, maxPages);
	cache.set(key, { at: Date.now(), result });
	return result;
}

export function clearScanCache(): void {
	cache.clear();
}

// ---------------------------------------------------------------------------
// Pure formatters (unit-tested)
// ---------------------------------------------------------------------------

/** Points a dimension could still add to the 0-100 score. */
export function headroom(d: { score: number; maxScore: number; weightPct: number }): number {
	if (d.maxScore <= 0) return 0;
	return Math.round(((d.maxScore - d.score) / d.maxScore) * d.weightPct * 10) / 10;
}

export function rankFixes(result: Pick<ScanResult, "dimensions">, limit = 10) {
	return result.dimensions
		.filter((d) => d.status !== "pass")
		.map((d) => ({
			id: d.id,
			name: d.name,
			status: d.status,
			score: d.score,
			max_score: d.maxScore,
			weight_pct: d.weightPct,
			potential_points: headroom(d),
			hint: d.hint,
		}))
		.sort((a, b) => b.potential_points - a.potential_points || a.name.localeCompare(b.name))
		.slice(0, limit);
}

export function pillarSummary(result: Pick<ScanResult, "dimensions">) {
	const byId = new Map(result.dimensions.map((d) => [d.id, d]));
	return PILLAR_GROUPS.map((p) => {
		const dims = p.dimensionIds.map((id) => byId.get(id)).filter((d) => d !== undefined);
		const weight = dims.reduce((s, d) => s + d.weightPct, 0);
		const earned = dims.reduce((s, d) => s + (d.maxScore > 0 ? (d.score / d.maxScore) * d.weightPct : 0), 0);
		return { id: p.id, name: p.name, percent: weight > 0 ? Math.round((earned / weight) * 100) : null };
	});
}

export function summarizeScan(result: ScanResult) {
	return {
		url: result.url,
		score: result.score,
		grade: result.grade,
		pages_scanned: result.pagesScanned,
		scanned_at: result.scannedAt,
		pillars: pillarSummary(result),
		crawler_gate: {
			failed: result.crawlerGate.failed,
			blocked_bots: result.crawlerGate.blockedBots,
			unknown_bots: result.crawlerGate.unknownBots,
			robots_txt: result.crawlerGate.robotsTxt,
		},
		crawler_access: result.crawlerAccess,
		top_fixes: rankFixes(result, 5),
		generated_files: result.files.map((f) => f.name),
	};
}

export function scanSummaryText(s: ReturnType<typeof summarizeScan>): string {
	const lines = [
		`AEO score for ${s.url}: ${s.score}/100 (${s.grade}), ${s.pages_scanned} pages scanned.`,
		"",
		"Pillars: " + s.pillars.map((p) => `${p.name} ${p.percent ?? "n/a"}%`).join(" · "),
	];
	if (s.crawler_gate.failed) {
		lines.push("", `AI crawlers BLOCKED in robots.txt: ${s.crawler_gate.blocked_bots.join(", ")}. Fix this first.`);
	} else if (s.crawler_gate.robots_txt === "missing") {
		lines.push("", "No robots.txt found, so AI crawler access is unknown (not blocked).");
	}
	if (s.top_fixes.length) {
		lines.push("", "Highest-value fixes:");
		for (const f of s.top_fixes) {
			lines.push(`- ${f.name} (${f.status}, up to +${f.potential_points} pts): ${f.hint}`);
		}
	}
	lines.push("", `Generated files available via generate_files: ${s.generated_files.join(", ")}`);
	return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Tool handlers
// ---------------------------------------------------------------------------

export async function checkAiCrawlers(rawUrl: string, fetchImpl: typeof fetch = fetch) {
	const url = normalizeInputUrl(rawUrl);
	const origin = new URL(url).origin;
	let content: string | null = null;
	try {
		const res = await fetchImpl(`${origin}/robots.txt`, {
			signal: AbortSignal.timeout(10_000),
			headers: { "user-agent": "AEOrank-MCP/0.1 (+https://aeorank.dev)" },
		});
		if (res.ok) content = await res.text();
	} catch {
		content = null;
	}
	const robots = parseRobotsTxt(url, content);
	const { crawlerAccess, crawlerGate } = buildCrawlerReport(robots);
	return { origin, robots_txt: crawlerGate.robotsTxt, crawler_access: crawlerAccess, gate: crawlerGate };
}

export function explainDimension(idOrName: string) {
	const q = idOrName.trim().toLowerCase();
	const def = DIMENSION_DEFS.find((d) => d.id === q || d.name.toLowerCase() === q);
	if (!def) return null;
	const pillar = PILLAR_GROUPS.find((p) => p.dimensionIds.includes(def.id));
	return { id: def.id, name: def.name, weight_pct: def.weightPct, max_score: def.maxScore, pillar: pillar?.name ?? null };
}

export function listDimensions() {
	return DIMENSION_DEFS.map((d) => ({
		id: d.id,
		name: d.name,
		weight_pct: d.weightPct,
		pillar: PILLAR_GROUPS.find((p) => p.dimensionIds.includes(d.id))?.name ?? null,
	}));
}

/**
 * Write generated files under `outputDir`, which must stay inside `root`
 * (the server's working directory) so a prompt cannot write elsewhere.
 */
export async function writeGeneratedFiles(
	files: { name: string; content: string }[],
	outputDir: string,
	root: string = process.cwd(),
): Promise<string[]> {
	const base = path.resolve(root);
	const dir = path.resolve(base, outputDir);
	if (dir !== base && !dir.startsWith(base + path.sep)) {
		throw new Error(`output_dir must be inside ${base}`);
	}
	await mkdir(dir, { recursive: true });
	const written: string[] = [];
	for (const f of files) {
		const target = path.resolve(dir, f.name);
		if (!target.startsWith(dir + path.sep)) continue;
		await writeFile(target, f.content, "utf8");
		written.push(path.relative(base, target));
	}
	return written;
}

export const KNOWN_FILES: readonly string[] = GENERATED_FILE_NAMES;

// ---------------------------------------------------------------------------
// Hosted account (optional): AEORANK_API_KEY unlocks the REST API tools
// ---------------------------------------------------------------------------

export interface ApiConfig {
	key: string;
	baseUrl: string;
}

export function apiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ApiConfig | null {
	const key = env.AEORANK_API_KEY?.trim();
	if (!key) return null;
	return { key, baseUrl: (env.AEORANK_API_URL?.trim() || "https://app.aeorank.dev").replace(/\/+$/, "") };
}

export async function callApi(
	cfg: ApiConfig,
	method: "GET" | "POST",
	pathname: string,
	body?: unknown,
	fetchImpl: typeof fetch = fetch,
): Promise<unknown> {
	const res = await fetchImpl(`${cfg.baseUrl}${pathname}`, {
		method,
		headers: {
			authorization: `Bearer ${cfg.key}`,
			"content-type": "application/json",
			"user-agent": "AEOrank-MCP/0.1",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
		signal: AbortSignal.timeout(20_000),
	});
	const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
	if (!res.ok) {
		throw new Error(data?.error?.message ?? `AEOrank API returned ${res.status}`);
	}
	return data;
}
