import { authenticateApiKey } from "@/lib/api-keys";
import { getPlanForUser, planAllowsApi } from "@/lib/plan";
import type { PlanKey } from "@/lib/stripe";
import { NextResponse } from "next/server";

export interface ApiContext {
	userId: string;
	keyId: string;
	plan: PlanKey;
}

export type ApiErrorCode =
	| "unauthorized"
	| "plan_required"
	| "bad_request"
	| "not_found"
	| "scan_limit"
	| "site_limit"
	| "internal";

export function apiError(status: number, code: ApiErrorCode, message: string): NextResponse {
	return NextResponse.json({ error: { code, message } }, { status });
}

/**
 * Authenticate a /api/v1 request by API key and check the plan.
 * Returns the context, or a ready-to-return error response.
 */
export async function requireApiContext(
	request: Request,
): Promise<{ ok: true; ctx: ApiContext } | { ok: false; response: NextResponse }> {
	const principal = await authenticateApiKey(request);
	if (!principal) {
		return {
			ok: false,
			response: apiError(
				401,
				"unauthorized",
				"Missing or invalid API key. Send it as 'Authorization: Bearer aeo_live_...'.",
			),
		};
	}

	const plan = await getPlanForUser(principal.userId);
	if (!planAllowsApi(plan)) {
		return {
			ok: false,
			response: apiError(
				403,
				"plan_required",
				"The REST API is included on the Agency plan. Upgrade at https://app.aeorank.dev/upgrade?plan=agency",
			),
		};
	}

	return { ok: true, ctx: { userId: principal.userId, keyId: principal.keyId, plan } };
}

export interface ScanRow {
	id: string;
	site_id: string | null;
	status: string;
	progress: number | null;
	score: number | null;
	grade: string | null;
	dimensions: unknown;
	page_scores?: unknown;
	files?: unknown;
	crawler_access?: unknown;
	pages_scanned: number | null;
	duration_ms: number | null;
	error: string | null;
	scanned_at: string | null;
	sites?: { url: string } | { url: string }[] | null;
}

export const SCAN_COLUMNS =
	"id, site_id, status, progress, score, grade, dimensions, crawler_access, pages_scanned, duration_ms, error, scanned_at, sites(url)";

/** Public JSON shape for a scan. Heavy fields only when asked for. */
export function serializeScan(row: ScanRow, include: Set<string> = new Set()) {
	const site = Array.isArray(row.sites) ? row.sites[0] : row.sites;
	return {
		id: row.id,
		site_id: row.site_id,
		url: site?.url ?? null,
		status: row.status,
		progress: row.progress ?? 0,
		score: row.score,
		grade: row.grade,
		pages_scanned: row.pages_scanned,
		duration_ms: row.duration_ms,
		scanned_at: row.scanned_at,
		error: row.error,
		crawler_access: row.crawler_access ?? null,
		dimensions: row.dimensions ?? null,
		...(include.has("pages") ? { page_scores: row.page_scores ?? null } : {}),
		...(include.has("files") ? { files: row.files ?? null } : {}),
	};
}

export function parseInclude(request: Request): Set<string> {
	const raw = new URL(request.url).searchParams.get("include") ?? "";
	return new Set(
		raw
			.split(",")
			.map((s) => s.trim())
			.filter((s) => s === "files" || s === "pages"),
	);
}

/** Loose UUID check so malformed ids 404 instead of erroring in Postgres. */
export function isUuid(value: string): boolean {
	return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
