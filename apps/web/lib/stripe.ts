import { assertBillingOpen } from "@/lib/billing-guard";
import Stripe from "stripe";

/**
 * Stripe server-side SDK factory — lazy to avoid build-time instantiation errors.
 * STRIPE_SECRET_KEY is not available during `next build`, so we defer client creation.
 * Use only in server contexts (Route Handlers, Server Actions, webhooks).
 * Never expose to the client — use NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY for browser.
 *
 * Fails closed: throws before any Stripe call unless billing-guard says a live
 * key and webhook secret are configured (test keys only with an explicit
 * opt-in off the production host).
 */
export function getStripeClient(): Stripe {
	assertBillingOpen();
	return new Stripe(process.env.STRIPE_SECRET_KEY as string, {
		apiVersion: "2026-02-25.clover",
		typescript: true,
	});
}

/**
 * Plan configuration — single source of truth for plan names, price IDs, and scan limits.
 * Price IDs are read from env vars set in the Stripe Dashboard.
 */
export const PLANS = {
	free: {
		name: "Free",
		scansPerMonth: 3,
		maxSites: 1,
		priceId: null,
	},
	pro: {
		name: "Pro",
		scansPerMonth: 50,
		maxSites: 5,
		priceId: process.env.STRIPE_PRO_PRICE_ID,
	},
	api: {
		// Public name is Agency ($99). Key stays `api` so STRIPE_API_PRICE_ID
		// and existing subscription rows keep working.
		name: "Agency",
		scansPerMonth: 500,
		maxSites: 50,
		priceId: process.env.STRIPE_API_PRICE_ID,
	},
	admin: {
		name: "Admin",
		scansPerMonth: Number.POSITIVE_INFINITY,
		maxSites: Number.POSITIVE_INFINITY,
		priceId: null,
	},
} as const;

export type PlanKey = keyof typeof PLANS;
