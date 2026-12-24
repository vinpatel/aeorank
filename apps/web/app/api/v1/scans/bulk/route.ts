import { apiError, requireApiContext } from "@/lib/api-v1";
import { resolveAppUrl } from "@/lib/app-url";
import { enqueueScan } from "@/lib/enqueue-scan";
import { validateScanUrl } from "@/lib/validate-url";
import { NextResponse } from "next/server";

const MAX_BULK_URLS = 25;

/**
 * POST /api/v1/scans/bulk — start up to 25 scans in one call.
 * Body: { "urls": ["https://a.com", "https://b.com"] }
 * 207-style result: one entry per input URL, in order. Each counts against
 * the monthly scan quota; once the quota is hit the remaining URLs fail with
 * scan_limit and nothing further is enqueued.
 */
export async function POST(request: Request) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;
	const { userId, plan } = auth.ctx;

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return apiError(400, "bad_request", "Body must be JSON: { \"urls\": [\"https://...\"] }");
	}
	const urls = (body as { urls?: unknown } | null)?.urls;
	if (!Array.isArray(urls) || urls.length === 0 || !urls.every((u) => typeof u === "string")) {
		return apiError(400, "bad_request", "urls must be a non-empty array of strings");
	}
	if (urls.length > MAX_BULK_URLS) {
		return apiError(400, "bad_request", `At most ${MAX_BULK_URLS} urls per request`);
	}

	let appUrl: string;
	try {
		appUrl = resolveAppUrl(request);
	} catch {
		return apiError(500, "internal", "Failed to enqueue scans");
	}

	const results: Array<
		| { url: string; ok: true; id: string; site_id: string; status: "pending" }
		| { url: string; ok: false; error: { code: string; message: string } }
	> = [];
	let quotaHit = false;
	const seen = new Set<string>();

	for (const raw of urls as string[]) {
		let url: string;
		try {
			url = validateScanUrl(raw);
		} catch (err) {
			results.push({ url: raw, ok: false, error: { code: "bad_request", message: err instanceof Error ? err.message : "Invalid URL" } });
			continue;
		}
		if (seen.has(url)) {
			results.push({ url, ok: false, error: { code: "bad_request", message: "Duplicate URL in this request" } });
			continue;
		}
		seen.add(url);
		if (quotaHit) {
			results.push({ url, ok: false, error: { code: "scan_limit", message: "Monthly scan limit reached" } });
			continue;
		}

		const r = await enqueueScan({ userId, plan, url, appUrl });
		if (r.ok) {
			results.push({ url, ok: true, id: r.scanId, site_id: r.siteId, status: "pending" });
		} else {
			if (r.code === "SCAN_LIMIT") quotaHit = true;
			const code = r.code === "SCAN_LIMIT" ? "scan_limit" : r.code === "SITE_LIMIT" ? "site_limit" : "internal";
			results.push({ url, ok: false, error: { code, message: r.error } });
		}
	}

	const accepted = results.filter((r) => r.ok).length;
	return NextResponse.json(
		{ accepted, rejected: results.length - accepted, results },
		{ status: accepted > 0 ? 202 : 400 },
	);
}
