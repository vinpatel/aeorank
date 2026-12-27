/**
 * Paid-plan query + Stripe price mapping for Pro ($29) and Agency ($99).
 *
 * Public query slug is `pro` | `agency`. The Agency price ID is the existing
 * `STRIPE_API_PRICE_ID` env var (kept so Vin does not invent a new price).
 * Internally the subscriptions table still stores Agency as `api` for
 * backward compatibility with the 05-03 schema.
 */

export const PAID_PLAN_SLUGS = ["pro", "agency"] as const;
export type PaidPlanSlug = (typeof PAID_PLAN_SLUGS)[number];

export const CHECKOUT_ALIAS_PATHS = [
	"/pricing",
	"/billing",
	"/checkout",
	"/settings/billing",
] as const;

export const CANONICAL_CHECKOUT_PATH = "/upgrade";

export function parsePaidPlanSlug(
	value: string | string[] | undefined | null,
): PaidPlanSlug | null {
	const raw = Array.isArray(value) ? value[0] : value;
	if (!raw) return null;
	const normalized = raw.trim().toLowerCase();
	if (normalized === "pro") return "pro";
	if (normalized === "agency" || normalized === "api") return "agency";
	return null;
}

export function paidPlanToInternalKey(slug: PaidPlanSlug): "pro" | "api" {
	return slug === "agency" ? "api" : "pro";
}

export function internalKeyToPaidSlug(key: string | null | undefined): PaidPlanSlug | null {
	if (key === "pro") return "pro";
	if (key === "api" || key === "agency") return "agency";
	return null;
}

export function normalizeSubscriptionPlan(plan: string | null | undefined): "free" | "pro" | "api" {
	if (plan === "pro") return "pro";
	if (plan === "api" || plan === "agency") return "api";
	return "free";
}

export function afterAuthPath(plan: PaidPlanSlug | null): string {
	return plan ? `${CANONICAL_CHECKOUT_PATH}?plan=${plan}` : "/dashboard";
}

export function getStripePriceIdForPaidPlan(slug: PaidPlanSlug): string | undefined {
	const priceId =
		slug === "pro" ? process.env.STRIPE_PRO_PRICE_ID : process.env.STRIPE_API_PRICE_ID;
	return priceId?.trim() || undefined;
}

export function planFromStripePriceId(
	priceId: string | undefined,
	env: { pro?: string; api?: string } = {
		pro: process.env.STRIPE_PRO_PRICE_ID,
		api: process.env.STRIPE_API_PRICE_ID,
	},
): "free" | "pro" | "api" {
	if (!priceId) return "free";
	if (env.pro && priceId === env.pro) return "pro";
	if (env.api && priceId === env.api) return "api";
	return "free";
}

export function resolveCheckoutAppUrl(): string {
	const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
	if (configured) return configured.replace(/\/+$/, "");
	return "http://localhost:3000";
}

export function checkoutReturnUrls(plan: PaidPlanSlug): {
	success_url: string;
	cancel_url: string;
} {
	const appUrl = resolveCheckoutAppUrl();
	return {
		success_url: `${appUrl}${CANONICAL_CHECKOUT_PATH}?checkout=success&plan=${plan}&session_id={CHECKOUT_SESSION_ID}`,
		cancel_url: `${appUrl}${CANONICAL_CHECKOUT_PATH}?checkout=canceled&plan=${plan}`,
	};
}

export function checkoutAliasRedirects(): {
	source: string;
	destination: string;
	permanent: false;
}[] {
	return CHECKOUT_ALIAS_PATHS.map((source) => ({
		source,
		destination: CANONICAL_CHECKOUT_PATH,
		permanent: false as const,
	}));
}

/** Where Stripe's customer portal sends the user back to. */
export function billingPortalReturnUrl(): string {
	return `${resolveCheckoutAppUrl()}${CANONICAL_CHECKOUT_PATH}`;
}

/** Stripe subscription statuses that still hold a paid subscription open. */
export const LIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const;

/**
 * True when the user already has a paid subscription in Stripe that has not
 * ended. `past_due` counts: the subscription still exists and Stripe is
 * retrying payment, so a second checkout would create a duplicate.
 */
export function hasLivePaidSubscription(
	row: { plan?: string | null; status?: string | null } | null | undefined,
): boolean {
	if (!row?.status) return false;
	if (!(LIVE_SUBSCRIPTION_STATUSES as readonly string[]).includes(row.status)) return false;
	return normalizeSubscriptionPlan(row.plan) !== "free";
}

/** Days a past_due subscriber keeps paid quotas after the failed renewal. */
export const PAST_DUE_GRACE_DAYS = 7;

/**
 * Renewal date of a monthly subscription's current period: one calendar month
 * before `current_period_end`. Both paid plans bill monthly, and the DB keeps
 * only the period end. When a renewal charge fails, Stripe has already moved
 * the subscription into the new (unpaid) period, so this is the failed
 * renewal.
 */
function renewalDate(currentPeriodEnd: string): Date | null {
	const end = new Date(currentPeriodEnd);
	if (Number.isNaN(end.getTime())) return null;
	const start = new Date(end);
	start.setUTCMonth(start.getUTCMonth() - 1);
	return start;
}

/**
 * When a past_due subscriber's grace period ends, or null when there is no
 * grace (not past_due, or no period end recorded yet).
 */
export function pastDueGraceEndsAt(
	row: { status?: string | null; current_period_end?: string | null } | null | undefined,
): Date | null {
	if (row?.status !== "past_due" || !row.current_period_end) return null;
	const renewed = renewalDate(row.current_period_end);
	if (!renewed) return null;
	return new Date(renewed.getTime() + PAST_DUE_GRACE_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Paid plan (`pro` | `api`) the subscription row entitles the user to right
 * now, or null for none. active and trialing count. past_due counts only
 * during the grace period, so a failed card does not silently drop a paying
 * customer to Free while Stripe retries the charge. canceled, unpaid,
 * incomplete and anything else get no paid quotas.
 */
export function entitledPaidPlan(
	row:
		| { plan?: string | null; status?: string | null; current_period_end?: string | null }
		| null
		| undefined,
	now: Date = new Date(),
): "pro" | "api" | null {
	if (!row?.status) return null;
	const key = normalizeSubscriptionPlan(row.plan);
	if (key === "free") return null;
	if (row.status === "active" || row.status === "trialing") return key;
	if (row.status === "past_due") {
		const graceEnds = pastDueGraceEndsAt(row);
		return graceEnds && now.getTime() < graceEnds.getTime() ? key : null;
	}
	return null;
}
