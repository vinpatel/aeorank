import { displayPrefix, generateApiKey, hashApiKey } from "@/lib/api-keys";
import { getCurrentPlan, planAllowsApi } from "@/lib/plan";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

const MAX_ACTIVE_KEYS = 10;

/** GET /api/keys — the signed-in user's API keys (never the secret). */
export async function GET() {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("api_keys")
		.select("id, name, key_prefix, created_at, last_used_at, revoked_at")
		.eq("user_id", userId)
		.is("revoked_at", null)
		.order("created_at", { ascending: false });

	if (error) return NextResponse.json({ error: "Failed to load keys" }, { status: 500 });
	return NextResponse.json({ keys: data ?? [] });
}

/**
 * POST /api/keys — create a key. Body: { name }.
 * The plaintext key is returned once, here, and never again.
 */
export async function POST(request: Request) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const plan = await getCurrentPlan();
	if (!planAllowsApi(plan)) {
		return NextResponse.json(
			{ error: "API keys are included on the Agency plan.", code: "PLAN_REQUIRED" },
			{ status: 403 },
		);
	}

	let name = "API key";
	try {
		const body = (await request.json()) as { name?: unknown };
		if (typeof body.name === "string" && body.name.trim()) name = body.name.trim().slice(0, 60);
	} catch {
		// name stays default
	}

	const supabase = createServiceSupabaseClient();
	const { count } = await supabase
		.from("api_keys")
		.select("*", { count: "exact", head: true })
		.eq("user_id", userId)
		.is("revoked_at", null);
	if ((count ?? 0) >= MAX_ACTIVE_KEYS) {
		return NextResponse.json(
			{ error: `You can have at most ${MAX_ACTIVE_KEYS} active keys. Revoke one first.` },
			{ status: 400 },
		);
	}

	const key = generateApiKey();
	const { data, error } = await supabase
		.from("api_keys")
		.insert({ user_id: userId, name, key_prefix: displayPrefix(key), key_hash: hashApiKey(key) })
		.select("id, name, key_prefix, created_at, last_used_at, revoked_at")
		.single();

	if (error || !data) return NextResponse.json({ error: "Failed to create key" }, { status: 500 });
	return NextResponse.json({ key, record: data }, { status: 201 });
}
