import { requireApiContext, apiError } from "@/lib/api-v1";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { NextResponse } from "next/server";

/**
 * GET /api/v1/sites — the caller's sites with their latest completed score.
 */
export async function GET(request: Request) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;
	const { userId } = auth.ctx;

	const supabase = createServiceSupabaseClient();
	const { data: sites, error } = await supabase
		.from("sites")
		.select("id, url, name, rescan_schedule, next_rescan_at, created_at")
		.eq("user_id", userId)
		.order("created_at", { ascending: true });

	if (error) return apiError(500, "internal", "Failed to load sites");

	const ids = (sites ?? []).map((s) => s.id);
	const latest = new Map<string, { id: string; score: number | null; grade: string | null; scanned_at: string | null }>();
	if (ids.length > 0) {
		const { data: scans } = await supabase
			.from("scans")
			.select("id, site_id, score, grade, scanned_at")
			.eq("user_id", userId)
			.eq("status", "complete")
			.in("site_id", ids)
			.order("scanned_at", { ascending: false })
			.limit(1000);
		for (const s of scans ?? []) {
			if (s.site_id && !latest.has(s.site_id)) {
				latest.set(s.site_id, { id: s.id, score: s.score, grade: s.grade, scanned_at: s.scanned_at });
			}
		}
	}

	return NextResponse.json({
		sites: (sites ?? []).map((s) => ({
			id: s.id,
			url: s.url,
			name: s.name,
			rescan_schedule: s.rescan_schedule,
			next_rescan_at: s.next_rescan_at,
			created_at: s.created_at,
			latest_scan: latest.get(s.id) ?? null,
		})),
	});
}
