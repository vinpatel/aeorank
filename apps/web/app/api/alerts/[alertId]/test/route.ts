import { type AlertChannel, dashboardUrl, deliver } from "@/lib/alerts";
import { resolveAppUrl } from "@/lib/app-url";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

interface RouteParams {
	params: Promise<{ alertId: string }>;
}

/** POST /api/alerts/:id/test — send a sample scan.completed event now. */
export async function POST(request: Request, { params }: RouteParams) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const { alertId } = await params;

	const supabase = createServiceSupabaseClient();
	const { data: channel } = await supabase
		.from("alert_channels")
		.select("id, user_id, site_id, type, target, secret, events, score_drop_threshold, enabled")
		.eq("id", alertId)
		.eq("user_id", userId)
		.maybeSingle();
	if (!channel) return NextResponse.json({ error: "Alert not found" }, { status: 404 });

	let appUrl = "https://app.aeorank.dev";
	try {
		appUrl = resolveAppUrl(request);
	} catch {
		// keep default
	}

	const siteId = channel.site_id ?? "00000000-0000-0000-0000-000000000000";
	try {
		await deliver(channel as AlertChannel, {
			type: "scan.completed",
			site: { id: siteId, url: "https://example.com" },
			scan: { id: "00000000-0000-0000-0000-000000000000", score: 72, grade: "B" },
			previous_score: 68,
			dashboard_url: channel.site_id ? dashboardUrl(appUrl, siteId) : `${appUrl}/dashboard`,
			occurred_at: new Date().toISOString(),
		});
	} catch (err) {
		const message = err instanceof Error ? err.message.slice(0, 200) : "Delivery failed";
		await supabase.from("alert_channels").update({ last_error: message }).eq("id", channel.id);
		return NextResponse.json({ ok: false, error: message }, { status: 502 });
	}

	await supabase
		.from("alert_channels")
		.update({ last_delivery_at: new Date().toISOString(), last_error: null })
		.eq("id", channel.id);
	return NextResponse.json({ ok: true });
}
