import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CHECKOUT_CLOSED_MESSAGE,
	acceptsWebhookEvent,
	assertBillingOpen,
	billingReadiness,
	stripeSecretKeyMode,
	testBillingAllowed,
} from "./billing-guard";

// Synthetic placeholders shaped like Stripe keys; not real credentials.
const LIVE = "sk_live_synthetic";
const TEST = "sk_test_synthetic";
const WHSEC = "whsec_synthetic";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("stripeSecretKeyMode", () => {
	it("classifies live, restricted, test, missing and invalid keys", () => {
		expect(stripeSecretKeyMode(LIVE)).toBe("live");
		expect(stripeSecretKeyMode("rk_live_synthetic")).toBe("live");
		expect(stripeSecretKeyMode(TEST)).toBe("test");
		expect(stripeSecretKeyMode("rk_test_synthetic")).toBe("test");
		expect(stripeSecretKeyMode(undefined)).toBe("missing");
		expect(stripeSecretKeyMode("   ")).toBe("missing");
		expect(stripeSecretKeyMode("pk_live_synthetic")).toBe("invalid");
		expect(stripeSecretKeyMode("garbage")).toBe("invalid");
	});
});

describe("billingReadiness (fail closed)", () => {
	it("is closed with no Stripe key at all", () => {
		expect(billingReadiness({})).toEqual({ open: false, reason: "STRIPE_SECRET_KEY is not set" });
	});

	it("is closed with a publishable key in the secret slot", () => {
		expect(
			billingReadiness({ STRIPE_SECRET_KEY: "pk_live_x", STRIPE_WEBHOOK_SECRET: WHSEC }).open,
		).toBe(false);
	});

	it("is closed with a test key on the production host, even with the opt-in", () => {
		for (const env of [
			{ VERCEL_ENV: "production" },
			{ NEXT_PUBLIC_APP_URL: "https://app.aeorank.dev" },
		]) {
			const r = billingReadiness({
				...env,
				STRIPE_SECRET_KEY: TEST,
				STRIPE_WEBHOOK_SECRET: WHSEC,
				AEORANK_BILLING_TEST_MODE: "1",
			});
			expect(r.open).toBe(false);
		}
	});

	it("is closed with a test key and no explicit opt-in, on any host", () => {
		const r = billingReadiness({
			NEXT_PUBLIC_APP_URL: "http://localhost:3000",
			STRIPE_SECRET_KEY: TEST,
			STRIPE_WEBHOOK_SECRET: WHSEC,
		});
		expect(r.open).toBe(false);
	});

	it("is closed with a live key but no webhook secret (payment would not be recorded)", () => {
		expect(billingReadiness({ STRIPE_SECRET_KEY: LIVE }).open).toBe(false);
		expect(billingReadiness({ STRIPE_SECRET_KEY: LIVE, STRIPE_WEBHOOK_SECRET: "nope" }).open).toBe(
			false,
		);
	});

	it("opens with a live key and a webhook secret", () => {
		expect(
			billingReadiness({
				VERCEL_ENV: "production",
				STRIPE_SECRET_KEY: LIVE,
				STRIPE_WEBHOOK_SECRET: WHSEC,
			}),
		).toEqual({ open: true, mode: "live" });
	});

	it("opens in test mode only off production with AEORANK_BILLING_TEST_MODE=1", () => {
		expect(
			billingReadiness({
				NEXT_PUBLIC_APP_URL: "http://localhost:3000",
				STRIPE_SECRET_KEY: TEST,
				STRIPE_WEBHOOK_SECRET: WHSEC,
				AEORANK_BILLING_TEST_MODE: "1",
			}),
		).toEqual({ open: true, mode: "test" });
	});

	it("never puts a key value in the reason", () => {
		const r = billingReadiness({
			STRIPE_SECRET_KEY: "sk_test_SECRETVALUE",
			VERCEL_ENV: "production",
		});
		expect(r.open).toBe(false);
		if (!r.open) expect(r.reason).not.toContain("SECRETVALUE");
	});
});

describe("assertBillingOpen", () => {
	it("throws a customer-safe message when closed", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		expect(() => assertBillingOpen({})).toThrow(CHECKOUT_CLOSED_MESSAGE);
	});

	it("returns the mode when open", () => {
		expect(assertBillingOpen({ STRIPE_SECRET_KEY: LIVE, STRIPE_WEBHOOK_SECRET: WHSEC })).toBe(
			"live",
		);
	});
});

describe("acceptsWebhookEvent", () => {
	it("accepts live events and refuses test events unless test billing is allowed", () => {
		expect(acceptsWebhookEvent(true, {})).toBe(true);
		expect(acceptsWebhookEvent(false, {})).toBe(false);
		expect(
			acceptsWebhookEvent(false, { VERCEL_ENV: "production", AEORANK_BILLING_TEST_MODE: "1" }),
		).toBe(false);
		expect(
			acceptsWebhookEvent(false, {
				NEXT_PUBLIC_APP_URL: "http://localhost:3000",
				AEORANK_BILLING_TEST_MODE: "1",
			}),
		).toBe(true);
	});

	it("testBillingAllowed needs the exact opt-in value", () => {
		expect(testBillingAllowed({ AEORANK_BILLING_TEST_MODE: "true" })).toBe(false);
		expect(testBillingAllowed({ AEORANK_BILLING_TEST_MODE: "1" })).toBe(true);
	});
});
