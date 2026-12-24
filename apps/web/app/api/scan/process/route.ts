import { dispatchScanAlerts } from "@/lib/alerts";
import { resolveAppUrl } from "@/lib/app-url";
import { authorizeQStashRequest } from "@/lib/qstash-auth";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { scan } from "@aeorank/core";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

// Public route — excluded from Clerk in proxy.ts
// Must be added to clerkMiddleware public routes

export const maxDuration = 300;

export async function POST(request: Request) {
	const body = await request.text();
	const auth = await authorizeQStashRequest(request, body);
	if (!auth.ok) return auth.response;

	// Parse body
	let payload: { scanId: string; url: string };
	try {
		payload = JSON.parse(body) as { scanId: string; url: string };
	} catch {
		return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
	}

	const { scanId, url } = payload;

	if (!scanId || !url) {
		return NextResponse.json({ error: "scanId and url are required" }, { status: 400 });
	}

	// Use service role client — QStash callback has no user session
	const supabase = createServiceSupabaseClient();

	// Update status to running
	const { error: updateError } = await supabase
		.from("scans")
		.update({ status: "running" })
		.eq("id", scanId);

	if (updateError) {
		console.error("Error updating scan status to running:", updateError);
		// Continue anyway — best effort
	}

	// Run the scan with progress reporting
	let lastProgress = 0;
	const onProgress = async (percent: number, message: string) => {
		// Throttle DB writes — only update when progress changes by >= 5%
		if (percent - lastProgress >= 5 || percent === 100) {
			lastProgress = percent;
			await supabase.from("scans").update({ progress: percent }).eq("id", scanId);
		}
	};

	try {
		const result = await scan(url, { onProgress });

		// Write results back to Supabase (scanned_at updated to actual completion time)
		const { error: resultError } = await supabase
			.from("scans")
			.update({
				status: "complete",
				score: result.score,
				grade: result.grade,
				dimensions: result.dimensions,
				page_scores: result.pageScores,
				files: result.files.map((f) => ({ name: f.name, content: f.content })),
				pages_scanned: result.pagesScanned,
				duration_ms: result.duration,
				scanned_at: result.scannedAt ?? new Date().toISOString(),
			})
			.eq("id", scanId);

		if (resultError) {
			console.error("Error writing scan results:", resultError);
			await supabase
				.from("scans")
				.update({ status: "error", error: "Failed to write scan results" })
				.eq("id", scanId);
		} else {
			// Separate, best-effort write: crawler_access arrives with migration
			// 0002. A database without it must not turn a good scan into an error.
			const { error: crawlerError } = await supabase
				.from("scans")
				.update({ crawler_access: result.crawlerAccess })
				.eq("id", scanId);
			if (crawlerError) console.warn("crawler_access not stored:", crawlerError.message);
		}
	} catch (err) {
		Sentry.captureException(err);
		const message = err instanceof Error ? err.message : "Scan failed";
		console.error("Scan error:", err);
		await supabase.from("scans").update({ status: "error", error: message }).eq("id", scanId);
	}

	// Alerts (score drop, crawler block, failure). Never fails the scan.
	try {
		await dispatchScanAlerts({ scanId, appUrl: resolveAppUrl(request) });
	} catch (err) {
		console.error("Alert dispatch skipped:", err);
	}

	return NextResponse.json({ ok: true });
}
