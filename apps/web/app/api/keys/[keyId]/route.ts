import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

interface RouteParams {
	params: Promise<{ keyId: string }>;
}

/** DELETE /api/keys/:id — revoke one of the signed-in user's keys. */
export async function DELETE(_request: Request, { params }: RouteParams) {
	const { userId } = await auth();
	if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

	const { keyId } = await params;
	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("api_keys")
		.update({ revoked_at: new Date().toISOString() })
		.eq("id", keyId)
		.eq("user_id", userId)
		.is("revoked_at", null)
		.select("id");

	if (error) return NextResponse.json({ error: "Failed to revoke key" }, { status: 500 });
	if (!data?.length) return NextResponse.json({ error: "Key not found" }, { status: 404 });
	return NextResponse.json({ revoked: true });
}
