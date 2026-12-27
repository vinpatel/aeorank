# Production Clerk + Stripe (app.aeorank.dev)

Ops note for Vin. No secrets in this file. After any env change, **redeploy** the web app.

Canonical checkout URL: `/upgrade`  
Buyer aliases (redirect to `/upgrade`, query string preserved): `/pricing` `/billing` `/checkout` `/settings/billing`

Paid CTAs pass `?plan=pro` or `?plan=agency`. After sign-up, that query is honored and the user lands on `/upgrade?plan=…`.

Prices are unchanged: **Free / Pro $29 / Agency $99**. Agency uses the existing `STRIPE_API_PRICE_ID` env name.

## 1. Clerk — switch app.aeorank.dev to the Production instance

The app reads Clerk keys **only from env**. There is no committed `pk_test` / `pk_live` fallback.

1. In [Clerk Dashboard](https://dashboard.clerk.com) open the **Production** instance (not Development).
2. **Configure → Domains**
   - Application domain: `app.aeorank.dev`
   - Add `https://app.aeorank.dev` to allowed origins
   - Redirect allow-list must include:
     - `https://app.aeorank.dev/sign-in`
     - `https://app.aeorank.dev/sign-up`
     - `https://app.aeorank.dev/dashboard`
     - `https://app.aeorank.dev/upgrade`
3. **Satellite / proxy:** not required. Marketing (`aeorank.dev`) is a static site that only links to the app. Sign-in and sign-up live on `app.aeorank.dev`. Do not enable a satellite unless you later share a Clerk session across both hosts.
4. Copy the **Production** API keys (they start with `pk_live_` and `sk_live_`).

Set these on Vercel (or the current host) for the **production** web project:

| Env var | What to paste |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Production publishable key (`pk_live_…`) |
| `CLERK_SECRET_KEY` | Production secret key (`sk_live_…`) |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | `/sign-in` |
| `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `/sign-up` |
| `NEXT_PUBLIC_CLERK_AFTER_SIGN_IN_URL` | `/dashboard` |
| `NEXT_PUBLIC_CLERK_AFTER_SIGN_UP_URL` | `/dashboard` |

Do not put Development (`pk_test_` / `sk_test_` / `clerk.accounts.dev`) keys on production.

## 2. Stripe — live Pro $29 and Agency $99

1. In Stripe Dashboard, switch to **live** mode.
2. Create (or reuse) two recurring products. Do not invent new prices:
   - **Pro** — $29 / month → copy the price id into `STRIPE_PRO_PRICE_ID`
   - **Agency** — $99 / month → copy the price id into `STRIPE_API_PRICE_ID`
3. **Developers → Webhooks → Add endpoint**
   - URL: `https://app.aeorank.dev/api/webhooks/stripe`
   - Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copy the signing secret into `STRIPE_WEBHOOK_SECRET`
4. The handler **fails closed** on a missing `Stripe-Signature` header or a missing/invalid `STRIPE_WEBHOOK_SECRET` (HTTP 400). It never processes an unsigned body.

Set these on the production host:

| Env var | What to paste |
|---|---|
| `STRIPE_SECRET_KEY` | Live secret key (`sk_live_…`) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Live publishable key (`pk_live_…`) |
| `STRIPE_PRO_PRICE_ID` | Live Pro $29 price id (`price_…`) |
| `STRIPE_API_PRICE_ID` | Live Agency $99 price id (`price_…`) |
| `STRIPE_WEBHOOK_SECRET` | Webhook signing secret (`whsec_…`) |
| `NEXT_PUBLIC_APP_URL` | `https://app.aeorank.dev` |

`NEXT_PUBLIC_APP_URL` is used for Stripe **success** and **cancel** return URLs (`/upgrade?checkout=success` / `/upgrade?checkout=canceled`).

## 2a. Fail closed until live keys are set

`lib/billing-guard.ts` decides whether the app may take money. Checkout and the customer
portal open only when **both** are true:

- `STRIPE_SECRET_KEY` is a live key (`sk_live_` or restricted `rk_live_`), and
- `STRIPE_WEBHOOK_SECRET` is set (`whsec_`), so a payment is recorded.

Otherwise `/upgrade` shows "Checkout is not open yet" instead of the paid buttons, and the
server actions throw before calling Stripe ("No payment was taken"). The reason (never a key
value) is logged server-side.

A test-mode key (`sk_test_`) never opens checkout on the production host
(`VERCEL_ENV=production` or `NEXT_PUBLIC_APP_URL` = `https://app.aeorank.dev`). For local or
preview testing, set `AEORANK_BILLING_TEST_MODE=1` explicitly; it is ignored on production.
The webhook also refuses test-mode events (`livemode: false`) with 400 unless that opt-in
applies, so a test card cannot grant a paid plan.

Do **not** set `AEORANK_BILLING_TEST_MODE` on the production project.

## 3. Redeploy

Vercel (and most hosts) bake `NEXT_PUBLIC_*` in at build time. After saving env vars, trigger a production redeploy of `apps/web`. Then confirm:

- View source / network on `https://app.aeorank.dev` shows `pk_live_`, not `pk_test_`, and not `clerk.accounts.dev`
- `https://app.aeorank.dev/upgrade` renders Free / Pro $29 / Agency $99
- `https://app.aeorank.dev/pricing` redirects to `/upgrade`
- Marketing “Start Pro” / “Start Agency” keep `plan=pro` or `plan=agency` through sign-up

## 4. Stripe customer portal (live mode)

Subscribers manage billing in Stripe's hosted customer portal. The app opens it from
**Manage billing** on `/upgrade` (server action `createBillingPortalSession`) and Stripe
sends them back to `NEXT_PUBLIC_APP_URL` + `/upgrade`. The portal must be configured
**separately in live mode**; test-mode settings do not carry over, and portal sessions fail
until it is saved.

1. In Stripe Dashboard, switch to **live** mode.
2. **Settings → Billing → Customer portal**.
3. Enable:
   - **Payment methods:** customers can update their payment method. This is how a
     `past_due` subscriber fixes a failed payment.
   - **Invoice history:** customers can view and download invoices.
   - **Cancel subscriptions:** allow cancellation (at end of billing period is the safer
     default).
   - **Switch plans:** allow customers to switch subscriptions, and add **both** products:
     Pro ($29/month, `STRIPE_PRO_PRICE_ID`) and Agency ($99/month, `STRIPE_API_PRICE_ID`).
     Choose a proration behaviour.
4. Set the business information (terms of service and privacy policy links) and save.

How it fits together:

- A user with an `active`, `trialing` or `past_due` paid subscription sees **Manage
  billing** on their current tier and **Switch to Pro / Switch to Agency** on the other
  tier. Both open the portal. They never see a second Checkout button.
- `createCheckoutSession` also refuses a second Checkout for such a user ("You already have a
  paid plan. Use Manage billing to change or cancel it."), so a Pro subscriber cannot end up
  with two subscriptions.
- Plan switches arrive as `customer.subscription.updated`. The webhook takes the plan from
  the subscription's **current price** (`STRIPE_PRO_PRICE_ID` / `STRIPE_API_PRICE_ID`),
  not from the metadata stamped at Checkout, so the `subscriptions` row follows the switch.
- `past_due` users keep their paid plan for 7 days after the failed renewal
  (`entitledPaidPlan` in `getCurrentPlan`), then fall back to Free quotas. Throughout, they
  see a payment-failed notice and **Manage billing** on `/upgrade`.

## 5. Readiness check

`apps/web/scripts/check-prod-env.mjs` reports whether production billing env is live. It
never prints a value: only the variable name, a status and a fixed note.

```sh
# Against the env Vercel would build with
npx vercel pull --yes --environment=production
node apps/web/scripts/check-prod-env.mjs .vercel/.env.production.local

# Or against the current shell's environment
node apps/web/scripts/check-prod-env.mjs

# Exit 1 unless every row is OK
node apps/web/scripts/check-prod-env.mjs .vercel/.env.production.local --strict
```

| Variable | OK when |
|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `live` (`pk_live_`) |
| `CLERK_SECRET_KEY` | `live` (`sk_live_`) |
| `STRIPE_SECRET_KEY` | `live` (`sk_live_` or restricted `rk_live_`) |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `live` (`pk_live_`) |
| `STRIPE_WEBHOOK_SECRET` | `set`, starts with `whsec_` |
| `STRIPE_PRO_PRICE_ID` | `set`, starts with `price_` |
| `STRIPE_API_PRICE_ID` | `set`, starts with `price_` |
| `NEXT_PUBLIC_APP_URL` | `set`, `https://` and not localhost |
| `SUPABASE_SERVICE_ROLE_KEY` | `set` |
| `CRON_SECRET` | `set` |
| `NEXT_PUBLIC_SUPABASE_URL` | `set`, `https://` and not localhost |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `set` |
| `QSTASH_TOKEN` | `set` (hosted scans cannot enqueue without it) |
| `QSTASH_CURRENT_SIGNING_KEY` | `set` (the scan worker rejects deliveries without it) |
| `QSTASH_NEXT_SIGNING_KEY` | `set` |

`test` means a test-mode key, `missing` means unset or empty, and `invalid` means the value
has the wrong prefix or URL.

The **Deploy Web App** workflow runs the check right after `vercel pull` and writes the
table to the run's summary. It is report-only (`continue-on-error`) and never blocks a
deploy. If a variable you know is set shows as `missing`, check whether it is marked
**Sensitive** in Vercel, because `vercel pull` may not download sensitive values.

**The "experimental" labels come off only when every row is OK** and the customer portal
(section 4) is enabled in live mode. The branch `revenue-aeorank-copy` already removes them
from README and the marketing site and adds `/pricing`, `/terms`, `/refund` and `/contact`.
Merge it only after this check is all OK and one real live checkout (and refund) has
gone through end to end.

## Synthetic end-to-end check

After a redeploy and an all-OK `check-prod-env.mjs`, prove a hosted scan works with a
throwaway account (synthetic email, created and deleted through the Clerk Backend API):

```sh
CLERK_SECRET_KEY=... node apps/web/scripts/e2e-hosted-scan.mjs --site https://aeorank.dev
```

It adds the site, waits for the QStash scan to finish, checks the report and that the ZIP
holds the 8 files, then deletes the site, its scans and the user (`--keep` skips cleanup).
The key is read from the environment and never printed. Exit 0 only when every check passes.
