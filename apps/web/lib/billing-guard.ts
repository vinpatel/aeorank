import { isProductionAppHost } from "@/lib/clerk-env";

/**
 * Fail-closed gate for taking money.
 *
 * Checkout and the customer portal open only when the server has a LIVE
 * Stripe secret key (sk_live_ / rk_live_) and a webhook signing secret, so a
 * payment is both real and recorded. Test-mode keys are accepted only when
 * AEORANK_BILLING_TEST_MODE=1 is set explicitly AND the app is not on the
 * production host; on app.aeorank.dev (or VERCEL_ENV=production) the opt-in is
 * ignored. A missing, malformed or test key therefore never opens checkout,
 * which stops a test card from buying a paid plan on production.
 *
 * Never returns or logs a key value: only a mode and a fixed reason.
 */

export type StripeKeyMode = "live" | "test" | "missing" | "invalid";

export function stripeSecretKeyMode(key: string | undefined): StripeKeyMode {
	const value = key?.trim();
	if (!value) return "missing";
	if (/^(sk|rk)_live_/.test(value)) return "live";
	if (/^(sk|rk)_test_/.test(value)) return "test";
	return "invalid";
}

type Env = Record<string, string | undefined>;

export type BillingReadiness =
	| { open: true; mode: "live" | "test" }
	| { open: false; reason: string };

/** Whether test-mode Stripe keys may be used (local and preview only, opt-in). */
export function testBillingAllowed(env: Env = process.env): boolean {
	if (env.AEORANK_BILLING_TEST_MODE?.trim() !== "1") return false;
	return !isProductionAppHost(env.NEXT_PUBLIC_APP_URL, env.VERCEL_ENV);
}

export const CHECKOUT_CLOSED_MESSAGE =
	"Checkout is not open yet. No payment was taken. Please try again later.";

export function billingReadiness(env: Env = process.env): BillingReadiness {
	const mode = stripeSecretKeyMode(env.STRIPE_SECRET_KEY);
	if (mode === "missing") {
		return { open: false, reason: "STRIPE_SECRET_KEY is not set" };
	}
	if (mode === "invalid") {
		return { open: false, reason: "STRIPE_SECRET_KEY is not a Stripe secret key" };
	}
	if (mode === "test" && !testBillingAllowed(env)) {
		return {
			open: false,
			reason: isProductionAppHost(env.NEXT_PUBLIC_APP_URL, env.VERCEL_ENV)
				? "STRIPE_SECRET_KEY is a test-mode key on the production host"
				: "STRIPE_SECRET_KEY is a test-mode key and AEORANK_BILLING_TEST_MODE=1 is not set",
		};
	}
	if (!env.STRIPE_WEBHOOK_SECRET?.trim().startsWith("whsec_")) {
		return {
			open: false,
			reason: "STRIPE_WEBHOOK_SECRET is not set, so a payment could not be recorded",
		};
	}
	return { open: true, mode };
}

/** Throws (without taking payment) unless billingReadiness() is open. */
export function assertBillingOpen(env: Env = process.env): "live" | "test" {
	const readiness = billingReadiness(env);
	if (!readiness.open) {
		console.error(`Billing is closed: ${readiness.reason}. See apps/web/PRODUCTION_BILLING.md.`);
		throw new Error(CHECKOUT_CLOSED_MESSAGE);
	}
	return readiness.mode;
}

/**
 * Webhook events must match the key mode: a test-mode event (livemode false)
 * is refused unless test billing is explicitly allowed off the production host.
 */
export function acceptsWebhookEvent(livemode: boolean, env: Env = process.env): boolean {
	return livemode || testBillingAllowed(env);
}
