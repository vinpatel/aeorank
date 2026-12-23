import { apiError, requireApiContext } from "@/lib/api-v1";
import { resolveAppUrl } from "@/lib/app-url";
import { enqueueScan } from "@/lib/enqueue-scan";
import { validateScanUrl } from "@/lib/validate-url";
import { NextResponse } from "next/server";

/**
 * POST /api/v1/scans — start a scan.
 * Body: { "url": "https://example.com" }
 * 202: { id, site_id, status: "pending", status_url }
 */
export async function POST(request: Request) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;
	const { userId, plan } = auth.ctx;

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return apiError(400, "bad_request", "Body must be JSON: { \"url\": \"https://...\" }");
	}
	const raw = (body as { url?: unknown } | null)?.url;
	if (typeof raw !== "string") {
		return apiError(400, "bad_request", "url is required");
	}

	let url: string;
	try {
		url = validateScanUrl(raw);
	} catch (err) {
		return apiError(400, "bad_request", err instanceof Error ? err.message : "Invalid URL");
	}

	let appUrl: string;
	try {
		appUrl = resolveAppUrl(request);
	} catch {
		return apiError(500, "internal", "Failed to enqueue scan");
	}

	const result = await enqueueScan({ userId, plan, url, appUrl });
	if (!result.ok) {
		const code = result.code === "SCAN_LIMIT" ? "scan_limit" : result.code === "SITE_LIMIT" ? "site_limit" : "internal";
		return apiError(result.status, code, result.error);
	}

	return NextResponse.json(
		{
			id: result.scanId,
			site_id: result.siteId,
			url,
			status: "pending",
			status_url: `${appUrl}/api/v1/scans/${result.scanId}`,
		},
		{ status: 202 },
	);
}
