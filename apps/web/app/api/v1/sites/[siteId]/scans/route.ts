import {
	SCAN_COLUMNS,
	type ScanRow,
	apiError,
	isUuid,
	requireApiContext,
	serializeScan,
} from "@/lib/api-v1";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { NextResponse } from "next/server";

interface RouteParams {
	params: Promise<{ siteId: string }>;
}

/**
 * GET /api/v1/sites/:id/scans?limit=20 — score history, newest first.
 */
export async function GET(request: Request, { params }: RouteParams) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;
	const { userId } = auth.ctx;

	const { siteId } = await params;
	if (!isUuid(siteId)) return apiError(404, "not_found", "Site not found");

	const limitParam = Number(new URL(request.url).searchParams.get("limit") ?? "20");
	const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 100) : 20;

	const supabase = createServiceSupabaseClient();
	const { data: site } = await supabase
		.from("sites")
		.select("id")
		.eq("id", siteId)
		.eq("user_id", userId)
		.maybeSingle();
	if (!site) return apiError(404, "not_found", "Site not found");

	const { data, error } = await supabase
		.from("scans")
		.select(SCAN_COLUMNS)
		.eq("site_id", siteId)
		.eq("user_id", userId)
		.order("scanned_at", { ascending: false })
		.limit(limit);

	if (error) return apiError(500, "internal", "Failed to load scans");

	return NextResponse.json({
		site_id: siteId,
		scans: ((data ?? []) as unknown as ScanRow[]).map((row) => serializeScan(row)),
	});
}
