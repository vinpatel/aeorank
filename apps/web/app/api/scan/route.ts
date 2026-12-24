import { resolveAppUrl } from "@/lib/app-url";
import { enqueueScan } from "@/lib/enqueue-scan";
import { getCurrentPlan } from "@/lib/plan";
import { validateScanUrl } from "@/lib/validate-url";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
	const { userId } = await auth();
	if (!userId) {
		return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	}

	if (
		!body ||
		typeof body !== "object" ||
		!("url" in body) ||
		typeof (body as Record<string, unknown>).url !== "string"
	) {
		return NextResponse.json({ error: "url is required" }, { status: 400 });
	}

	const rawUrl = (body as { url: string }).url;

	let validatedUrl: string;
	try {
		validatedUrl = validateScanUrl(rawUrl);
	} catch (err) {
		const message = err instanceof Error ? err.message : "Invalid URL";
		return NextResponse.json({ error: message }, { status: 400 });
	}

	let appUrl: string;
	try {
		appUrl = resolveAppUrl(request);
	} catch (err) {
		console.error("Cannot resolve app URL for scan callback:", err);
		return NextResponse.json({ error: "Failed to enqueue scan" }, { status: 500 });
	}

	const plan = await getCurrentPlan();
	const result = await enqueueScan({ userId, plan, url: validatedUrl, appUrl });

	if (!result.ok) {
		return NextResponse.json(
			result.code ? { error: result.error, code: result.code } : { error: result.error },
			{ status: result.status },
		);
	}

	return NextResponse.json({ scanId: result.scanId, siteId: result.siteId }, { status: 202 });
}
