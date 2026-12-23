import {
	SCAN_COLUMNS,
	type ScanRow,
	apiError,
	isUuid,
	parseInclude,
	requireApiContext,
	serializeScan,
} from "@/lib/api-v1";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { NextResponse } from "next/server";

interface RouteParams {
	params: Promise<{ scanId: string }>;
}

/**
 * GET /api/v1/scans/:id — scan status and results.
 * ?include=files,pages adds the generated files and per-page scores.
 */
export async function GET(request: Request, { params }: RouteParams) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;

	const { scanId } = await params;
	if (!isUuid(scanId)) return apiError(404, "not_found", "Scan not found");

	const include = parseInclude(request);
	const columns = [
		SCAN_COLUMNS,
		include.has("files") ? "files" : null,
		include.has("pages") ? "page_scores" : null,
	]
		.filter(Boolean)
		.join(", ");

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("scans")
		.select(columns)
		.eq("id", scanId)
		.eq("user_id", auth.ctx.userId)
		.maybeSingle();

	if (error) return apiError(500, "internal", "Failed to load scan");
	if (!data) return apiError(404, "not_found", "Scan not found");

	return NextResponse.json(serializeScan(data as unknown as ScanRow, include));
}
