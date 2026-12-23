import { requireApiContext } from "@/lib/api-v1";
import { getUserScansThisMonth, getUserSiteCount } from "@/lib/plan";
import { PLANS } from "@/lib/stripe";
import { NextResponse } from "next/server";

const finite = (n: number) => (Number.isFinite(n) ? n : null);

/**
 * GET /api/v1/me — plan and quota usage for the key's owner.
 */
export async function GET(request: Request) {
	const auth = await requireApiContext(request);
	if (!auth.ok) return auth.response;
	const { userId, plan } = auth.ctx;

	const [scansUsed, sites] = await Promise.all([
		getUserScansThisMonth(userId),
		getUserSiteCount(userId),
	]);

	return NextResponse.json({
		plan,
		scans: { used: scansUsed, limit: finite(PLANS[plan].scansPerMonth) },
		sites: { used: sites, limit: finite(PLANS[plan].maxSites) },
	});
}
