import { MAX_ALERT_CHANNELS, PUBLIC_CHANNEL_COLUMNS, newWebhookSecret, parseChannelInput } from "@/lib/alert-channels";
import { getCurrentPlan } from "@/lib/plan";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

/** GET /api/alerts — the signed-in user's alert channels. */
export async function GET() {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("alert_channels")
		.select(PUBLIC_CHANNEL_COLUMNS)
		.eq("user_id", userId)
		.order("created_at", { ascending: true });
	if (error) return NextResponse.json({ error: "Failed to load alerts" }, { status: 500 });
	return NextResponse.json({ channels: data ?? [] });
}

/**
 * POST /api/alerts — add a channel.
 * Body: { type: "webhook"|"slack"|"email", target, site_id?, events?, score_drop_threshold? }
 * For webhooks the signing secret is returned once, here.
 */
export async function POST(request: Request) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	}

	const plan = await getCurrentPlan();
	let input: ReturnType<typeof parseChannelInput>;
	try {
		input = parseChannelInput(body, plan);
	} catch (err) {
		return NextResponse.json({ error: err instanceof Error ? err.message : "Invalid alert" }, { status: 400 });
	}

	const supabase = createServiceSupabaseClient();

	if (input.site_id) {
		const { data: site } = await supabase
			.from("sites")
			.select("id")
			.eq("id", input.site_id)
			.eq("user_id", userId)
			.maybeSingle();
		if (!site) return NextResponse.json({ error: "Site not found" }, { status: 404 });
	}

	const { count } = await supabase
		.from("alert_channels")
		.select("*", { count: "exact", head: true })
		.eq("user_id", userId);
	if ((count ?? 0) >= MAX_ALERT_CHANNELS) {
		return NextResponse.json({ error: `At most ${MAX_ALERT_CHANNELS} alert channels` }, { status: 400 });
	}

	const secret = input.type === "webhook" ? newWebhookSecret() : null;
	const { data, error } = await supabase
		.from("alert_channels")
		.insert({ user_id: userId, ...input, secret })
		.select(PUBLIC_CHANNEL_COLUMNS)
		.single();

	if (error || !data) return NextResponse.json({ error: "Failed to save alert" }, { status: 500 });
	return NextResponse.json({ channel: data, ...(secret ? { secret } : {}) }, { status: 201 });
}
