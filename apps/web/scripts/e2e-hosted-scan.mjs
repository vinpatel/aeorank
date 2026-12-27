#!/usr/bin/env node
/**
 * Synthetic end-to-end check of the hosted dashboard (app.aeorank.dev).
 *
 * A throwaway Clerk user with a synthetic email adds one public site, the scan
 * runs through QStash, and the report and the ZIP of generated files download.
 * Afterwards the site (with its scans) and the Clerk user are deleted.
 *
 *   CLERK_SECRET_KEY=... node apps/web/scripts/e2e-hosted-scan.mjs \
 *     [--app https://app.aeorank.dev] [--site https://aeorank.dev] [--keep]
 *
 * Env:
 *   CLERK_SECRET_KEY  secret key of the Clerk instance the app uses (sk_live_ for
 *                     production). Read from the environment only, never printed.
 *   E2E_EMAIL         synthetic email for the throwaway user
 *                     (default aeorank-e2e+<timestamp>@example.com)
 *
 * The user and session are created through the Clerk Backend API, and each
 * request carries a freshly minted session token (Authorization: Bearer), so
 * no browser, password or inbox is needed. No real customer data is touched.
 * It costs one scan on a Free account. Exit 0 only when every check passes.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

const CLERK_API = "https://api.clerk.com/v1";
const EXPECTED_FILES = 8;

export function parseArgs(argv) {
	const get = (flag, dflt) => {
		const i = argv.indexOf(flag);
		return i !== -1 && argv[i + 1] ? argv[i + 1] : dflt;
	};
	return {
		app: get("--app", "https://app.aeorank.dev").replace(/\/$/, ""),
		site: get("--site", "https://aeorank.dev"),
		keep: argv.includes("--keep"),
		timeoutMs: Number(get("--timeout", "300")) * 1000,
	};
}

/** Clerk Backend API client. Never logs the key or response bodies with tokens. */
export function clerkClient(secretKey, fetchFn = fetch) {
	const call = async (method, path, body) => {
		const res = await fetchFn(`${CLERK_API}${path}`, {
			method,
			headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
			body: body ? JSON.stringify(body) : undefined,
		});
		const text = await res.text();
		if (!res.ok)
			throw new Error(
				`Clerk ${method} ${path.split("/").slice(0, 2).join("/")}: HTTP ${res.status}`,
			);
		return text ? JSON.parse(text) : {};
	};
	return {
		createUser: (email) =>
			call("POST", "/users", { email_address: [email], skip_password_requirement: true }),
		createSession: (userId) => call("POST", "/sessions", { user_id: userId }),
		token: async (sessionId) => (await call("POST", `/sessions/${sessionId}/tokens`)).jwt,
		deleteUser: (userId) => call("DELETE", `/users/${userId}`),
	};
}

/** Run the checks. Returns rows of {name, ok, note}; never throws past cleanup. */
export async function runE2E(
	{ app, site, keep, timeoutMs },
	clerk,
	fetchFn = fetch,
	sleep = defaultSleep,
) {
	const rows = [];
	const check = (name, ok, note = "") => {
		rows.push({ name, ok: Boolean(ok), note });
		return Boolean(ok);
	};
	const email = process.env.E2E_EMAIL || `aeorank-e2e+${Date.now()}@example.com`;
	let userId = null;
	let siteId = null;
	let sessionId = null;
	const api = async (method, path, body) => {
		const jwt = await clerk.token(sessionId);
		return fetchFn(`${app}${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${jwt}`,
				...(body ? { "Content-Type": "application/json" } : {}),
			},
			body: body ? JSON.stringify(body) : undefined,
		});
	};

	try {
		const user = await clerk.createUser(email);
		userId = user.id;
		check("throwaway user created", userId, "synthetic email");
		const session = await clerk.createSession(userId);
		sessionId = session.id;
		check("session created", sessionId);

		const start = await api("POST", "/api/scan", { url: site });
		const started = start.status === 202 ? await start.json() : null;
		if (
			!check(
				"POST /api/scan accepted (202)",
				started?.scanId,
				`HTTP ${start.status}${started ? "" : ` ${(await start.text()).slice(0, 160)}`}`,
			)
		) {
			return rows;
		}
		siteId = started.siteId;

		const t0 = Date.now();
		let status = "pending";
		let error = "";
		while (Date.now() - t0 < timeoutMs) {
			await sleep(5000);
			const r = await api("GET", `/api/scan/status?id=${encodeURIComponent(started.scanId)}`);
			if (!r.ok) {
				error = `status HTTP ${r.status}`;
				continue;
			}
			const s = await r.json();
			status = s.status;
			error = s.error ?? "";
			if (status === "complete" || status === "error") break;
		}
		const secs = Math.round((Date.now() - t0) / 1000);
		if (
			!check(
				"scan completed",
				status === "complete",
				status === "complete" ? `${secs}s` : `${status} after ${secs}s ${error}`.trim(),
			)
		) {
			return rows;
		}

		const report = await api("GET", `/api/report/${siteId}`);
		const html = report.ok ? await report.text() : "";
		check("report renders", report.ok && /score/i.test(html), `HTTP ${report.status}`);

		const dl = await api("GET", `/api/download/${siteId}`);
		let names = [];
		if (dl.ok) {
			const zip = await JSZip.loadAsync(await dl.arrayBuffer());
			names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
		}
		check(
			`ZIP has ${EXPECTED_FILES} files`,
			dl.ok && names.length === EXPECTED_FILES,
			dl.ok ? `${names.length}: ${names.sort().join(", ")}` : `HTTP ${dl.status}`,
		);
		check("ZIP includes llms.txt", names.includes("llms.txt"));
	} catch (e) {
		check("no unexpected error", false, String(e?.message ?? e).slice(0, 200));
	} finally {
		if (!keep) {
			if (siteId && sessionId) {
				try {
					const del = await api("DELETE", `/api/sites/${siteId}`);
					check("cleanup: site deleted", del.ok, `HTTP ${del.status}`);
				} catch (e) {
					check("cleanup: site deleted", false, String(e?.message ?? e).slice(0, 120));
				}
			}
			if (userId) {
				try {
					await clerk.deleteUser(userId);
					check("cleanup: user deleted", true);
				} catch (e) {
					check("cleanup: user deleted", false, String(e?.message ?? e).slice(0, 120));
				}
			}
		}
	}
	return rows;
}

function defaultSleep(ms) {
	return new Promise((r) => setTimeout(r, ms));
}

export function render(rows, { app, site }) {
	const failing = rows.filter((r) => !r.ok).length;
	return [
		`## Hosted e2e: ${site} on ${app}`,
		"",
		"| Check | OK | Note |",
		"|---|---|---|",
		...rows.map((r) => `| ${r.name} | ${r.ok ? "PASS" : "FAIL"} | ${r.note.replace(/\|/g, "/")} |`),
		"",
		failing === 0 ? `PASS ${rows.length}/${rows.length}` : `FAIL ${failing} of ${rows.length}`,
		"",
	].join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
	const opts = parseArgs(process.argv.slice(2));
	const key = process.env.CLERK_SECRET_KEY;
	if (!key) {
		process.stderr.write("CLERK_SECRET_KEY is not set\n");
		process.exit(2);
	}
	const rows = await runE2E(opts, clerkClient(key));
	process.stdout.write(render(rows, opts));
	process.exitCode = rows.every((r) => r.ok) ? 0 : 1;
}
