#!/usr/bin/env node
/**
 * Production billing readiness check for apps/web.
 *
 * Usage:
 *   node apps/web/scripts/check-prod-env.mjs [envFile ...] [--strict]
 *
 * Reads the first env file argument that exists; with none, reads process.env.
 * Prints a markdown table of live / test / missing (keys) and set / missing
 * (everything else). Never prints a value. Exits 1 only with --strict when a
 * row is not OK.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * @typedef {{ name: string, status: "live" | "test" | "set" | "missing" | "invalid", ok: boolean, note: string }} CheckRow
 */

/** Keys that must be live-mode in production. */
export const KEY_CHECKS = [
	{ name: "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", live: ["pk_live_"], test: ["pk_test_"] },
	{ name: "CLERK_SECRET_KEY", live: ["sk_live_"], test: ["sk_test_"] },
	{ name: "STRIPE_SECRET_KEY", live: ["sk_live_", "rk_live_"], test: ["sk_test_", "rk_test_"] },
	{ name: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", live: ["pk_live_"], test: ["pk_test_"] },
];

/** Values that only need to be present (and well-formed). */
export const PRESENCE_CHECKS = [
	{ name: "STRIPE_WEBHOOK_SECRET", prefix: "whsec_" },
	{ name: "STRIPE_PRO_PRICE_ID", prefix: "price_" },
	{ name: "STRIPE_API_PRICE_ID", prefix: "price_" },
	{ name: "NEXT_PUBLIC_APP_URL", url: true },
	{ name: "SUPABASE_SERVICE_ROLE_KEY" },
	{ name: "CRON_SECRET" },
	// Hosted scans and the 06:00 rescan: without these, /api/scan cannot
	// enqueue and the worker rejects every QStash delivery.
	{ name: "NEXT_PUBLIC_SUPABASE_URL", url: true },
	{ name: "NEXT_PUBLIC_SUPABASE_ANON_KEY" },
	{ name: "QSTASH_TOKEN" },
	{ name: "QSTASH_CURRENT_SIGNING_KEY" },
	{ name: "QSTASH_NEXT_SIGNING_KEY" },
];

/**
 * Parse dotenv-style text (KEY=value, KEY="value", `export KEY=...`, # comments).
 * @param {string} text
 * @returns {Record<string, string>}
 */
export function parseEnvFile(text) {
	/** @type {Record<string, string>} */
	const env = {};
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#")) continue;
		const eq = line.indexOf("=");
		if (eq <= 0) continue;
		const key = line
			.slice(0, eq)
			.trim()
			.replace(/^export\s+/, "");
		let value = line.slice(eq + 1).trim();
		const quote = value[0];
		if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
			value = value.slice(1, -1);
			if (quote === '"') value = value.replace(/\\n/g, "\n");
		} else {
			const hash = value.indexOf(" #");
			if (hash !== -1) value = value.slice(0, hash).trim();
		}
		env[key] = value;
	}
	return env;
}

/**
 * @param {string | undefined} value
 * @param {{ name: string, live: string[], test: string[] }} check
 * @returns {CheckRow}
 */
export function checkKey(value, check) {
	const v = value?.trim();
	if (!v) return { name: check.name, status: "missing", ok: false, note: "not set" };
	if (check.live.some((p) => v.startsWith(p))) {
		return { name: check.name, status: "live", ok: true, note: "" };
	}
	if (check.test.some((p) => v.startsWith(p))) {
		return {
			name: check.name,
			status: "test",
			ok: false,
			note: `test-mode key; expected ${check.live.join(" or ")}`,
		};
	}
	return {
		name: check.name,
		status: "invalid",
		ok: false,
		note: `unrecognised prefix; expected ${check.live.join(" or ")}`,
	};
}

/**
 * @param {string | undefined} value
 * @returns {{ ok: boolean, note: string }}
 */
export function checkAppUrl(value) {
	let url;
	try {
		url = new URL(value ?? "");
	} catch {
		return { ok: false, note: "not a valid URL" };
	}
	if (url.protocol !== "https:") return { ok: false, note: "must use https" };
	const host = url.hostname;
	if (
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host === "127.0.0.1" ||
		host === "0.0.0.0" ||
		host === "[::1]"
	) {
		return { ok: false, note: "points at localhost" };
	}
	return { ok: true, note: "" };
}

/**
 * @param {string | undefined} value
 * @param {{ name: string, prefix?: string, url?: boolean }} check
 * @returns {CheckRow}
 */
export function checkPresence(value, check) {
	const v = value?.trim();
	if (!v) return { name: check.name, status: "missing", ok: false, note: "not set" };
	if (check.prefix && !v.startsWith(check.prefix)) {
		return {
			name: check.name,
			status: "invalid",
			ok: false,
			note: `expected to start with ${check.prefix}`,
		};
	}
	if (check.url) {
		const { ok, note } = checkAppUrl(v);
		if (!ok) return { name: check.name, status: "invalid", ok: false, note };
	}
	return { name: check.name, status: "set", ok: true, note: "" };
}

/**
 * @param {Record<string, string | undefined>} env
 * @returns {CheckRow[]}
 */
export function checkEnv(env) {
	return [
		...KEY_CHECKS.map((c) => checkKey(env[c.name], c)),
		...PRESENCE_CHECKS.map((c) => checkPresence(env[c.name], c)),
	];
}

/**
 * Render rows as a markdown report. Only names, statuses and fixed notes are
 * printed, never values.
 * @param {CheckRow[]} rows
 * @param {string} source
 * @returns {string}
 */
export function renderReport(rows, source) {
	const failing = rows.filter((r) => !r.ok).length;
	const lines = [
		"## Production billing readiness",
		"",
		`Source: \`${source}\``,
		"",
		"| Variable | Status | OK | Note |",
		"|---|---|---|---|",
		...rows.map((r) => `| \`${r.name}\` | ${r.status} | ${r.ok ? "✅" : "❌"} | ${r.note} |`),
		"",
		failing === 0
			? `All ${rows.length} checks OK. Billing can be labelled production-ready.`
			: `${failing} of ${rows.length} checks not OK. Keep the "experimental" labels until every row is OK.`,
		"",
	];
	return lines.join("\n");
}

/**
 * @param {string[]} argv
 * @param {Record<string, string | undefined>} processEnv
 * @returns {{ output: string, exitCode: number }}
 */
export function run(argv, processEnv) {
	const strict = argv.includes("--strict");
	const files = argv.filter((a) => !a.startsWith("--"));
	const file = files.find((f) => existsSync(resolve(f)));
	const env = file ? parseEnvFile(readFileSync(resolve(file), "utf8")) : processEnv;
	const source = file ?? "process.env";
	const rows = checkEnv(env);
	const output = renderReport(rows, source);
	const exitCode = strict && rows.some((r) => !r.ok) ? 1 : 0;
	return { output, exitCode };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { output, exitCode } = run(process.argv.slice(2), process.env);
	process.stdout.write(output);
	process.exitCode = exitCode;
}
