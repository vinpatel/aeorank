import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
	KEY_CHECKS,
	checkAppUrl,
	checkEnv,
	checkKey,
	checkPresence,
	parseEnvFile,
	renderReport,
	run,
} from "./check-prod-env.mjs";

const LIVE_ENV = {
	NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_CLERKPUBSECRETVALUE111",
	CLERK_SECRET_KEY: "sk_live_CLERKSECRETVALUE222",
	STRIPE_SECRET_KEY: "sk_live_STRIPESECRETVALUE333",
	NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_STRIPEPUBVALUE444",
	STRIPE_WEBHOOK_SECRET: "whsec_WEBHOOKVALUE555",
	STRIPE_PRO_PRICE_ID: "price_PROVALUE666",
	STRIPE_API_PRICE_ID: "price_AGENCYVALUE777",
	NEXT_PUBLIC_APP_URL: "https://app.aeorank.dev",
	SUPABASE_SERVICE_ROLE_KEY: "eyJSERVICEROLEVALUE888",
	CRON_SECRET: "CRONVALUE999",
	NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
	NEXT_PUBLIC_SUPABASE_ANON_KEY: "eyJANONVALUE000",
	QSTASH_TOKEN: "QSTASHTOKENVALUE101",
	QSTASH_CURRENT_SIGNING_KEY: "sig_CURRENTVALUE202",
	QSTASH_NEXT_SIGNING_KEY: "sig_NEXTVALUE303",
};

const byName = (rows) => Object.fromEntries(rows.map((r) => [r.name, r]));

let tmp;
afterEach(() => {
	if (tmp) rmSync(tmp, { recursive: true, force: true });
	tmp = undefined;
});

describe("parseEnvFile", () => {
	it("handles quotes, export, comments and blank lines", () => {
		const env = parseEnvFile(
			[
				"# comment",
				"",
				'A="quoted value"',
				"B='single'",
				"export C=plain",
				"D=trailing # comment",
				"E=",
				"not a pair",
			].join("\n"),
		);
		expect(env).toEqual({ A: "quoted value", B: "single", C: "plain", D: "trailing", E: "" });
	});

	it("parses Vercel's .env.production.local format", () => {
		const env = parseEnvFile('STRIPE_SECRET_KEY="sk_live_abc"\nVERCEL="1"\n');
		expect(env.STRIPE_SECRET_KEY).toBe("sk_live_abc");
	});
});

describe("checkKey", () => {
	const stripeSecret = KEY_CHECKS.find((c) => c.name === "STRIPE_SECRET_KEY");

	it("classifies live, test, missing and unknown prefixes", () => {
		expect(checkKey("sk_live_x", stripeSecret)).toMatchObject({ status: "live", ok: true });
		expect(checkKey("rk_live_x", stripeSecret)).toMatchObject({ status: "live", ok: true });
		expect(checkKey("sk_test_x", stripeSecret)).toMatchObject({ status: "test", ok: false });
		expect(checkKey(undefined, stripeSecret)).toMatchObject({ status: "missing", ok: false });
		expect(checkKey("   ", stripeSecret)).toMatchObject({ status: "missing", ok: false });
		expect(checkKey("pk_live_x", stripeSecret)).toMatchObject({ status: "invalid", ok: false });
	});
});

describe("checkAppUrl", () => {
	it("requires https and a non-localhost host", () => {
		expect(checkAppUrl("https://app.aeorank.dev").ok).toBe(true);
		expect(checkAppUrl("http://app.aeorank.dev").ok).toBe(false);
		expect(checkAppUrl("https://localhost:3000").ok).toBe(false);
		expect(checkAppUrl("https://127.0.0.1").ok).toBe(false);
		expect(checkAppUrl("not a url").ok).toBe(false);
	});
});

describe("checkPresence", () => {
	it("checks prefixes when given", () => {
		const check = { name: "STRIPE_WEBHOOK_SECRET", prefix: "whsec_" };
		expect(checkPresence("whsec_x", check)).toMatchObject({ status: "set", ok: true });
		expect(checkPresence("sk_live_x", check)).toMatchObject({ status: "invalid", ok: false });
		expect(checkPresence("", check)).toMatchObject({ status: "missing", ok: false });
	});

	it("accepts any non-empty value without a prefix rule", () => {
		expect(checkPresence("anything", { name: "CRON_SECRET" })).toMatchObject({
			status: "set",
			ok: true,
		});
	});
});

describe("checkEnv", () => {
	it("is all OK for a fully live env", () => {
		const rows = checkEnv(LIVE_ENV);
		expect(rows).toHaveLength(15);
		expect(rows.every((r) => r.ok)).toBe(true);
	});

	it("flags test keys, missing values and a localhost app URL", () => {
		const rows = byName(
			checkEnv({
				...LIVE_ENV,
				NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x",
				STRIPE_SECRET_KEY: "sk_test_x",
				CRON_SECRET: undefined,
				NEXT_PUBLIC_APP_URL: "http://localhost:3000",
			}),
		);
		expect(rows.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY.status).toBe("test");
		expect(rows.STRIPE_SECRET_KEY.status).toBe("test");
		expect(rows.CRON_SECRET.status).toBe("missing");
		expect(rows.NEXT_PUBLIC_APP_URL.status).toBe("invalid");
		expect(rows.STRIPE_WEBHOOK_SECRET.ok).toBe(true);
	});
});

describe("renderReport", () => {
	it("never prints a secret value", () => {
		const testModeEnv = {
			...LIVE_ENV,
			CLERK_SECRET_KEY: "sk_test_CLERKTESTSECRETAAA",
			STRIPE_SECRET_KEY: "garbage_STRIPEBADSECRETBBB",
			STRIPE_WEBHOOK_SECRET: "nothook_WEBHOOKBADCCC",
			NEXT_PUBLIC_APP_URL: "http://localhost:3000/secretpathDDD",
		};
		for (const env of [LIVE_ENV, testModeEnv]) {
			const output = renderReport(checkEnv(env), "process.env");
			for (const value of Object.values(env)) {
				expect(output).not.toContain(value);
			}
			// Distinctive substrings, in case only part of a value leaked
			for (const fragment of [
				"SECRETVALUE",
				"BADSECRET",
				"WEBHOOKVALUE",
				"WEBHOOKBAD",
				"secretpath",
				"CRONVALUE",
			]) {
				expect(output).not.toContain(fragment);
			}
		}
	});

	it("produces a markdown table and a verdict", () => {
		const ok = renderReport(checkEnv(LIVE_ENV), "x");
		expect(ok).toContain("| Variable | Status | OK | Note |");
		expect(ok).toContain("All 15 checks OK");
		const bad = renderReport(checkEnv({}), "x");
		expect(bad).toContain('15 of 15 checks not OK. Keep the "experimental" labels');
	});
});

describe("run", () => {
	it("reads process.env when no env file exists, and exits 0 without --strict", () => {
		const { output, exitCode } = run(["does-not-exist.env"], {});
		expect(output).toContain("Source: `process.env`");
		expect(exitCode).toBe(0);
	});

	it("exits 1 with --strict when a check fails, 0 when all pass", () => {
		expect(run(["--strict"], {}).exitCode).toBe(1);
		expect(run(["--strict"], LIVE_ENV).exitCode).toBe(0);
	});

	it("reads the first env file that exists", () => {
		tmp = mkdtempSync(join(tmpdir(), "check-prod-env-"));
		const file = join(tmp, ".env.production.local");
		writeFileSync(
			file,
			Object.entries(LIVE_ENV)
				.map(([k, v]) => `${k}="${v}"`)
				.join("\n"),
		);
		const { output, exitCode } = run([join(tmp, "missing.env"), file, "--strict"], {});
		expect(output).toContain(`Source: \`${file}\``);
		expect(output).toContain("All 15 checks OK");
		expect(exitCode).toBe(0);
		for (const value of Object.values(LIVE_ENV)) {
			expect(output).not.toContain(value);
		}
	});
});
