import { formatDbError } from "@/lib/db-error";
import { ensureOwnedSite } from "@/lib/owned-site";
import { canAddSite, canRunScan } from "@/lib/plan";
import { getQStashClient } from "@/lib/qstash";
import type { PlanKey } from "@/lib/stripe";
import { createServiceSupabaseClient } from "@/lib/supabase";

export type EnqueueResult =
	| { ok: true; scanId: string; siteId: string }
	| { ok: false; status: number; error: string; code?: "SCAN_LIMIT" | "SITE_LIMIT" };

/**
 * Create the site + pending scan rows for an already-authenticated user and
 * hand the scan to QStash. Shared by the dashboard (/api/scan) and the public
 * API (/api/v1/scans). `url` must already have passed validateScanUrl.
 */
export async function enqueueScan(opts: {
	userId: string;
	plan: PlanKey;
	url: string;
	appUrl: string;
}): Promise<EnqueueResult> {
	const { userId, plan, url, appUrl } = opts;

	const scanCheck = await canRunScan(userId, plan);
	if (!scanCheck.allowed) {
		return {
			ok: false,
			status: 403,
			code: "SCAN_LIMIT",
			error: `Monthly scan limit reached (${scanCheck.used}/${scanCheck.limit}). Upgrade your plan for more scans.`,
		};
	}

	const supabase = createServiceSupabaseClient();

	const siteCheck = await canAddSite(userId, plan);
	if (!siteCheck.allowed) {
		// Re-scanning a URL this user already has is allowed at the site cap.
		const { data: existingRows, error: existingError } = await supabase
			.from("sites")
			.select("id")
			.eq("user_id", userId)
			.eq("url", url)
			.limit(1);

		if (existingError) {
			console.error("Error checking existing site:", existingError);
		}

		if (!existingRows?.[0]) {
			return {
				ok: false,
				status: 403,
				code: "SITE_LIMIT",
				error: `Site limit reached (${siteCheck.current}/${siteCheck.limit}). Upgrade your plan to add more sites.`,
			};
		}
	}

	// Service role, scoped to the already-authenticated userId — never a body field.
	const siteResult = await ensureOwnedSite(userId, url);
	if ("error" in siteResult) {
		console.error("Error upserting site:", siteResult.error);
		return {
			ok: false,
			status: 500,
			error: formatDbError(siteResult.error, "Failed to create site record"),
		};
	}

	const { data: scanRecord, error: scanError } = await supabase
		.from("scans")
		.insert({
			user_id: userId,
			site_id: siteResult.id,
			status: "pending",
			scanned_at: new Date().toISOString(),
		})
		.select("id")
		.single();

	if (scanError || !scanRecord) {
		console.error("Error inserting scan:", scanError);
		return {
			ok: false,
			status: 500,
			error: formatDbError(scanError, "Failed to create scan record"),
		};
	}

	try {
		await getQStashClient().publishJSON({
			url: `${appUrl}/api/scan/process`,
			body: { scanId: scanRecord.id, url },
		});
	} catch (err) {
		console.error("QStash publish error:", err);
		await supabase
			.from("scans")
			.update({ status: "error", error: "Failed to enqueue scan" })
			.eq("id", scanRecord.id)
			.eq("user_id", userId);
		return { ok: false, status: 500, error: "Failed to enqueue scan" };
	}

	return { ok: true, scanId: scanRecord.id, siteId: siteResult.id };
}
