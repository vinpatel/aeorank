/**
 * Public marketing CTAs.
 * Canonical free path: aeorank-cli (36 dimensions, 8 files). Unpinned so it tracks npm latest.
 * Hosted app.aeorank.dev is the paid path (Pro / Agency). The development-mode
 * labels came off on the revenue-aeorank-copy branch, which merges only after
 * apps/web/scripts/check-prod-env.mjs is all OK and one live checkout is verified
 * (see apps/web/PRODUCTION_BILLING.md).
 */
export const CLI_SCAN_CMD = "npx aeorank-cli scan https://your-site.com";

/** On-site install strip that documents CLI_SCAN_CMD. */
export const CLI_INSTALL_HREF = "/#install";

/** Published quick start that shows the same command. */
export const CLI_DOCS_HREF = "https://docs.aeorank.dev/getting-started/";

/** Hosted dashboard: paid plans. The CLI stays the primary free "get score" CTA. */
export const HOSTED_APP_HREF = "https://app.aeorank.dev";

/** Canonical pricing page (also rendered as a section on the home page). */
export const PRICING_HREF = "/pricing";

/**
 * Seller of record for hosted plans, shown on /terms, /refund and /contact.
 * DRAFT: Vin must confirm the legal entity before this branch merges.
 */
export const SELLER_ENTITY = "Mindtrades";

/** Support and billing contact. */
export const CONTACT_EMAIL = "hello@aeorank.dev";

/**
 * Seller's postal address, shown on /terms, /refund and /contact.
 * TODO(Vin): fill in Mindtrades' real postal address before this merges.
 * Never invent one. While null, the pages show a visible TODO marker.
 */
export const SELLER_POSTAL_ADDRESS: string | null = null;

/** Visible placeholder used while SELLER_POSTAL_ADDRESS is null. */
export const POSTAL_ADDRESS_TODO = "[TODO: postal address, to be added by Vin before launch]";
