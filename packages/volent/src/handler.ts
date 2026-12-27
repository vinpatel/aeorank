import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { DEFAULT_CONFIG, scan as coreScan } from "@aeorank/core";
import type { ScanResult } from "@aeorank/core";
import type { VolentConfig, VolentSite } from "./config.js";
import { digestRecord, digestText, parseDigest, scoreChanges } from "./digest.js";
import { candidateFixes, nextFix } from "./fix.js";
import type { ScanRecord, Store } from "./store.js";

/**
 * AEOrank's endpoints for agents on a VOLENT volary. Framework-free: a Web
 * `Request` in, a `Response` out, so the Next.js app and the standalone
 * server (serve.ts) run the same code.
 *
 *   POST /api/volent/v1/scan         {site}                agent token   score one configured site
 *   POST /api/volent/v1/fix/next     {}                    agent token   the next fix draft, or {fix: null}
 *   POST /api/volent/v1/fix/result   {fix_id, status, ...} agent token   what happened to a draft
 *   POST /api/volent/v1/digest       digest-v1             digest token  the volary's daily digest
 *   GET  /api/volent/v1/scans        ?site=&limit=         agent token   scan history (operators, tests)
 *   GET  /api/volent/v1/digests      ?limit=               agent token   received digests with score changes
 *
 * The scan is the same pipeline as `aeorank-cli scan <url>`: `scan()` from
 * @aeorank/core with DEFAULT_CONFIG and no browser. It runs here, not on the
 * volary, because a volary runs no host code: see design/company-fleet/
 * aeorank-on-volent.md in the VOLENT repo.
 */

export type ScanFn = (url: string) => Promise<ScanResult>;

export interface HandlerDeps {
	config: VolentConfig;
	store: Store;
	scan?: ScanFn;
	now?: () => Date;
	log?: (line: string) => void;
}

export const PREFIX = "/api/volent/v1/";
const MAX_BODY = { small: 8 * 1024, digest: 70 * 1024 };

export const defaultScan: ScanFn = (url) => coreScan(url, { ...DEFAULT_CONFIG, browser: false });

export function sha256(s: string): string {
	return createHash("sha256").update(s).digest("hex");
}

/** The comparable part of a scan: what "the same score as the CLI" means. */
export function comparable(r: Pick<ScanResult, "score" | "grade" | "dimensions">) {
	return {
		score: r.score,
		grade: r.grade,
		dimensions: r.dimensions
			.map((d) => ({ id: d.id, score: d.score }))
			.sort((a, b) => a.id.localeCompare(b.id)),
	};
}

export function pagesSha256(r: Pick<ScanResult, "pages">): string {
	return sha256(
		r.pages
			.map((p) => p.url)
			.sort()
			.join("\n"),
	);
}

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json", "cache-control": "no-store" },
	});
}

function tokenOk(header: string | null, expected: string | null): boolean {
	if (!expected || !header) return false;
	const m = header.match(/^Bearer (.+)$/);
	if (!m) return false;
	// Compare digests so the comparison time does not depend on the length.
	return timingSafeEqual(
		createHash("sha256").update(m[1]).digest(),
		createHash("sha256").update(expected).digest(),
	);
}

async function readJson(
	req: Request,
	max: number,
): Promise<{ ok: true; body: unknown } | { ok: false; res: Response }> {
	const text = await req.text();
	if (text.length > max) return { ok: false, res: json(413, { error: "too_large" }) };
	if (text.trim() === "") return { ok: true, body: {} };
	try {
		return { ok: true, body: JSON.parse(text) };
	} catch {
		return { ok: false, res: json(400, { error: "invalid_json" }) };
	}
}

export function createVolentHandler(deps: HandlerDeps): (req: Request) => Promise<Response> {
	const { config, store } = deps;
	const scan = deps.scan ?? defaultScan;
	const now = deps.now ?? (() => new Date());
	const log = deps.log ?? (() => {});
	const inFlight = new Map<string, Promise<ScanRecord>>();

	const site = (url: unknown): VolentSite | undefined =>
		typeof url === "string"
			? config.sites.find((s) => s.url === url.replace(/\/$/, ""))
			: undefined;

	const latestScan = (url: string): ScanRecord | null =>
		store
			.read()
			.scans.filter((s) => s.site === url)
			.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
			.at(-1) ?? null;

	async function runScan(s: VolentSite): Promise<ScanRecord> {
		const result = await scan(s.url);
		const file = (n: string) => result.files.find((f) => f.name === n)?.content ?? null;
		const rec: ScanRecord = {
			id: `scan_${now().getTime().toString(36)}_${randomBytes(4).toString("hex")}`,
			site: s.url,
			at: now().toISOString(),
			score: result.score,
			grade: result.grade,
			pagesScanned: result.pagesScanned,
			pagesSha256: pagesSha256(result),
			dimensions: comparable(result).dimensions,
			resultSha256: sha256(JSON.stringify(comparable(result))),
			fixInputs: {
				llmsTxt: file("llms.txt"),
				robotsPatch: file("robots-patch.txt"),
				robotsRaw: result.meta.robotsTxt.raw,
			},
		};
		store.update((st) => {
			st.scans.push(rec);
		});
		return rec;
	}

	return async function handle(req: Request): Promise<Response> {
		if (!config.enabled) return json(404, { error: "not_found" });
		const url = new URL(req.url);
		if (!url.pathname.startsWith(PREFIX)) return json(404, { error: "not_found" });
		const route = `${req.method} ${url.pathname.slice(PREFIX.length)}`;
		const auth = req.headers.get("authorization");

		if (route === "POST digest") {
			if (!tokenOk(auth, config.digestToken)) return json(401, { error: "unauthorized" });
			const key = req.headers.get("idempotency-key");
			if (!key || key.length > 200) return json(400, { error: "idempotency_key_required" });
			const parsed = await readJson(req, MAX_BODY.digest);
			if (!parsed.ok) return parsed.res;
			const doc = parseDigest(parsed.body);
			if (!doc) return json(422, { error: "not_a_digest" });
			const out = store.update((st) => {
				const seen = st.digests.find((d) => d.key === key);
				if (seen) return { duplicate: true, record: seen };
				const record = digestRecord(key, doc, config.sites, st, now());
				st.digests.push(record);
				return { duplicate: false, record };
			});
			if (!out.duplicate) log(`volent digest ${key}:\n${digestText(out.record)}`);
			return json(200, {
				ok: true,
				duplicate: out.duplicate,
				score_changes: out.record.scoreChanges,
			});
		}

		if (!tokenOk(auth, config.token)) return json(401, { error: "unauthorized" });

		if (route === "POST scan") {
			const parsed = await readJson(req, MAX_BODY.small);
			if (!parsed.ok) return parsed.res;
			const s = site((parsed.body as Record<string, unknown>).site);
			if (!s) return json(403, { error: "site_not_allowed" });
			const prev = latestScan(s.url);
			let p = inFlight.get(s.url);
			if (!p) {
				p = runScan(s).finally(() => inFlight.delete(s.url));
				inFlight.set(s.url, p);
			}
			let rec: ScanRecord;
			try {
				rec = await p;
			} catch (e) {
				log(`volent scan ${s.url} failed: ${String(e).slice(0, 300)}`);
				return json(502, { error: "scan_failed", site: s.url });
			}
			log(`volent scan ${s.url}: ${rec.score} (${rec.grade}) ${rec.pagesScanned} pages`);
			return json(200, {
				scan_id: rec.id,
				site: rec.site,
				score: rec.score,
				grade: rec.grade,
				previous_score: prev?.score ?? null,
				delta: prev ? rec.score - prev.score : null,
				pages_scanned: rec.pagesScanned,
				lowest: [...rec.dimensions]
					.sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
					.slice(0, 5),
				fixable: candidateFixes(rec, s).map((c) => c.kind),
				result_sha256: rec.resultSha256,
			});
		}

		if (route === "POST fix/next") {
			const st = store.read();
			const found = nextFix(config.sites, latestScan, st.fixes, now());
			if (!found) return json(200, { fix: null, reason: "nothing to fix in the latest scans" });
			const at = now().toISOString();
			store.update((s) => {
				s.fixes.push({
					id: found.draft.id,
					site: found.draft.site,
					kind: found.draft.kind,
					scanId: found.scan.id,
					at,
					status: "drafted",
					prUrl: null,
					updatedAt: at,
				});
			});
			log(`volent fix drafted ${found.draft.id}`);
			return json(200, { fix: found.draft });
		}

		if (route === "POST fix/result") {
			const parsed = await readJson(req, MAX_BODY.small);
			if (!parsed.ok) return parsed.res;
			const b = parsed.body as Record<string, unknown>;
			const status = b.status;
			if (status !== "pr_opened" && status !== "failed" && status !== "rejected")
				return json(422, { error: "bad_status" });
			const prUrl =
				typeof b.pr_url === "string" && /^https:\/\/\S{1,300}$/.test(b.pr_url) ? b.pr_url : null;
			if (status === "pr_opened" && !prUrl) return json(422, { error: "pr_url_required" });
			const ok = store.update((s) => {
				const f = s.fixes.find((x) => x.id === b.fix_id);
				if (!f) return false;
				f.status = status;
				f.prUrl = prUrl;
				f.updatedAt = now().toISOString();
				return true;
			});
			if (!ok) return json(404, { error: "unknown_fix" });
			log(`volent fix ${String(b.fix_id)}: ${status}${prUrl ? ` ${prUrl}` : ""}`);
			return json(200, { ok: true });
		}

		if (route === "GET scans") {
			const want = url.searchParams.get("site");
			const limit = Math.min(Number(url.searchParams.get("limit") ?? 100) || 100, 1000);
			const scans = store
				.read()
				.scans.filter((s) => !want || s.site === want)
				.slice(-limit)
				.map(({ fixInputs, ...rest }) => rest);
			return json(200, { scans, score_changes: scoreChanges(config.sites, store.read(), null) });
		}

		if (route === "GET digests") {
			const limit = Math.min(Number(url.searchParams.get("limit") ?? 20) || 20, 400);
			const st = store.read();
			return json(200, { digests: st.digests.slice(-limit), fixes: st.fixes.slice(-50) });
		}

		return json(404, { error: "not_found" });
	};
}
