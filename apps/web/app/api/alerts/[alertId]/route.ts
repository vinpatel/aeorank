import { PUBLIC_CHANNEL_COLUMNS } from "@/lib/alert-channels";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

interface RouteParams {
	params: Promise<{ alertId: string }>;
}

/** PATCH /api/alerts/:id — body { enabled: boolean }. */
export async function PATCH(request: Request, { params }: RouteParams) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const { alertId } = await params;

	let enabled: unknown;
	try {
		enabled = ((await request.json()) as { enabled?: unknown }).enabled;
	} catch {
		return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	}
	if (typeof enabled !== "boolean") return NextResponse.json({ error: "enabled must be boolean" }, { status: 400 });

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("alert_channels")
		.update({ enabled })
		.eq("id", alertId)
		.eq("user_id", userId)
		.select(PUBLIC_CHANNEL_COLUMNS);
	if (error) return NextResponse.json({ error: "Failed to update alert" }, { status: 500 });
	if (!data?.length) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
	return NextResponse.json({ channel: data[0] });
}

/** DELETE /api/alerts/:id */
export async function DELETE(_request: Request, { params }: RouteParams) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	const { alertId } = await params;

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("alert_channels")
		.delete()
		.eq("id", alertId)
		.eq("user_id", userId)
		.select("id");
	if (error) return NextResponse.json({ error: "Failed to delete alert" }, { status: 500 });
	if (!data?.length) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
	return NextResponse.json({ deleted: true });
}
