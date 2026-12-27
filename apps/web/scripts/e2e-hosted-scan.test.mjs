import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { clerkClient, parseArgs, render, runE2E } from "./e2e-hosted-scan.mjs";

const FILES = [
	"llms.txt",
	"llms-full.txt",
	"CLAUDE.md",
	"schema.json",
	"robots-patch.txt",
	"faq-blocks.html",
	"citation-anchors.html",
	"sitemap-ai.xml",
];

function fakeClerk() {
	const calls = [];
	return {
		calls,
		createUser: async (email) => {
			calls.push(`createUser ${email.includes("@") ? "email" : "?"}`);
			return { id: "user_e2e" };
		},
		createSession: async () => {
			calls.push("createSession");
			return { id: "sess_e2e" };
		},
		token: async () => "jwt-fresh",
		deleteUser: async (id) => {
			calls.push(`deleteUser ${id}`);
		},
	};
}

async function zipOf(names) {
	const z = new JSZip();
	for (const n of names) z.file(n, "x");
	return z.generateAsync({ type: "arraybuffer" });
}

function fakeApp({ scanStatus = "complete", files = FILES, startStatus = 202 } = {}) {
	const seen = [];
	const fetchFn = async (input, init = {}) => {
		const u = new URL(String(input));
		const method = init.method ?? "GET";
		seen.push(`${method} ${u.pathname}`);
		if (init.headers?.Authorization !== "Bearer jwt-fresh")
			return new Response("no", { status: 401 });
		if (method === "POST" && u.pathname === "/api/scan") {
			return startStatus === 202
				? Response.json({ scanId: "scan_1", siteId: "site_1" }, { status: 202 })
				: new Response(JSON.stringify({ error: "Failed to create site record" }), {
						status: startStatus,
					});
		}
		if (u.pathname === "/api/scan/status") return Response.json({ status: scanStatus });
		if (u.pathname === "/api/report/site_1") return new Response("<html>AEO score 71</html>");
		if (u.pathname === "/api/download/site_1") return new Response(await zipOf(files));
		if (method === "DELETE" && u.pathname === "/api/sites/site_1")
			return Response.json({ ok: true });
		return new Response("nf", { status: 404 });
	};
	return { seen, fetchFn };
}

const opts = {
	app: "https://app.test",
	site: "https://aeorank.dev",
	keep: false,
	timeoutMs: 60_000,
};
const noSleep = async () => {};

describe("e2e-hosted-scan", () => {
	it("parses flags with production defaults", () => {
		expect(parseArgs([])).toMatchObject({
			app: "https://app.aeorank.dev",
			site: "https://aeorank.dev",
			keep: false,
		});
		expect(parseArgs(["--app", "https://x.test/", "--keep"])).toMatchObject({
			app: "https://x.test",
			keep: true,
		});
	});

	it("passes end to end and cleans up the site and the user", async () => {
		const clerk = fakeClerk();
		const { seen, fetchFn } = fakeApp();
		const rows = await runE2E(opts, clerk, fetchFn, noSleep);
		expect(rows.filter((r) => !r.ok)).toEqual([]);
		expect(seen).toContain("DELETE /api/sites/site_1");
		expect(clerk.calls).toContain("deleteUser user_e2e");
		expect(render(rows, opts)).toContain(`PASS ${rows.length}/${rows.length}`);
	});

	it("fails on a scan error and on a short ZIP", async () => {
		const failed = await runE2E(
			opts,
			fakeClerk(),
			fakeApp({ scanStatus: "error" }).fetchFn,
			noSleep,
		);
		expect(failed.find((r) => r.name === "scan completed")?.ok).toBe(false);

		const short = await runE2E(
			opts,
			fakeClerk(),
			fakeApp({ files: FILES.slice(0, 5) }).fetchFn,
			noSleep,
		);
		expect(short.find((r) => r.name.startsWith("ZIP has"))?.ok).toBe(false);
	});

	it("reports the #15 failure (site record) and still deletes the user", async () => {
		const clerk = fakeClerk();
		const rows = await runE2E(opts, clerk, fakeApp({ startStatus: 500 }).fetchFn, noSleep);
		const start = rows.find((r) => r.name.startsWith("POST /api/scan"));
		expect(start?.ok).toBe(false);
		expect(start?.note).toContain("Failed to create site record");
		expect(clerk.calls).toContain("deleteUser user_e2e");
	});

	it("never puts the Clerk key in an error", async () => {
		const fetchFn = async () => new Response("bad", { status: 403 });
		const c = clerkClient("sk_live_SECRETVALUE", fetchFn);
		await expect(c.createUser("a@example.com")).rejects.toThrow(/HTTP 403/);
		await expect(c.createUser("a@example.com")).rejects.not.toThrow(/SECRETVALUE/);
	});
});
