/**
 * "Agent-run AEO fixes": the managed offer sold through a Stripe Payment Link.
 * AEOrank's agents (running on VOLENT) scan the buyer's site and draft fix pull
 * requests; a person approves each PR before it opens, and the buyer merges it.
 *
 * PRICE NOT FINAL. Vin has not chosen between "$29/mo" and "$99 one-time".
 * Change AGENT_FIX_PRICING (one line) to switch every page that shows the
 * offer: /pricing, /terms and /refund all read from AGENT_FIX_OFFER.
 */
export type AgentFixPricing = "monthly" | "one-time";

export const AGENT_FIX_PRICING: AgentFixPricing = "monthly";

export interface AgentFixOffer {
	mode: AgentFixPricing;
	/** "$29" */
	price: string;
	/** "/mo" or " one-time" */
	unit: string;
	/** "$29/mo" or "$99 one-time", for buttons and prose. */
	label: string;
	/** One-line billing summary. */
	billing: string;
	/** What the buyer gets. */
	includes: string[];
	/** Refund rule for this mode, in plain language. */
	refund: string;
}

export const AGENT_FIX_OFFERS: Record<AgentFixPricing, AgentFixOffer> = {
	monthly: {
		mode: "monthly",
		price: "$29",
		unit: "/mo",
		label: "$29/mo",
		billing: "Billed monthly in USD through Stripe. Cancel any time.",
		includes: [
			"1 site",
			"Daily AEOrank scan of the public site",
			"Up to 4 fix pull requests a month (for example llms.txt, schema, sitemap, robots.txt)",
			"Every PR reviewed by a person before it opens; you merge it",
			"Before/after score on every fix",
		],
		refund:
			"Cancel any time and you are not charged again. If you are not satisfied within 14 days of your first payment, we refund it in full. Later months are not refunded for partial use, except billing errors.",
	},
	"one-time": {
		mode: "one-time",
		price: "$99",
		unit: " one-time",
		label: "$99 one-time",
		billing: "One payment in USD through Stripe. No subscription.",
		includes: [
			"1 site",
			"A full AEOrank scan of the public site",
			"One fix pack: up to 4 fix pull requests (for example llms.txt, schema, sitemap, robots.txt)",
			"Every PR reviewed by a person before it opens; you merge it",
			"A rescan after you merge, with the before/after score",
		],
		refund:
			"If we have not opened any fix pull request within 14 days of your payment, or you are not satisfied within 14 days, we refund the payment in full.",
	},
};

export const AGENT_FIX_OFFER: AgentFixOffer = AGENT_FIX_OFFERS[AGENT_FIX_PRICING];

/**
 * Stripe Payment Link for the offer (live mode, Mindtrades account).
 * TODO(Vin): paste the Payment Link URL after creating it. While empty, the
 * buy button falls back to an email request, so no page links to a checkout
 * that does not exist.
 */
export const AGENT_FIX_PAYMENT_LINK = "";
