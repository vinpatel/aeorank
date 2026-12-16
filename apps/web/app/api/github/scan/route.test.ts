import { beforeEach, describe, expect, it, vi } from "vitest";

const { scan, verify, getInstallationToken } = vi.hoisted(() => ({
	scan: vi.fn(),
	verify: vi.fn(),
	getInstallationToken: vi.fn(),
}));

vi.mock("@upstash/qstash", () => ({
	Receiver: vi.fn().mockImplementation(() => ({ verify })),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@aeorank/core", () => ({ scan }));
vi.mock("@/lib/github-app", () => ({
	createCheckRun: vi.fn(),
	getInstallationToken,
	upsertPrComment: vi.fn(),
}));
vi.mock("@/lib/github-check", () => ({
	renderCrawlerMarkdown: vi.fn(),
	resolveAeoCheck: vi.fn(),
}));

async function post(signature?: string) {
	const headers = new Headers({ "content-type": "application/json" });
	if (signature !== undefined) headers.set("upstash-signature", signature);
	const { POST } = await import("./route");
	return POST(
		new Request("http://localhost/api/github/scan", {
			method: "POST",
			headers,
			body: JSON.stringify({
				installationId: 1,
				owner: "acme",
				repo: "site",
				headSha: "abc123",
				url: "https://example.com",
			}),
		}),
	);
}

describe("POST /api/github/scan QStash auth", () => {
	beforeEach(() => {
		vi.resetModules();
		scan.mockReset();
		verify.mockReset();
		getInstallationToken.mockReset();
		process.env.QSTASH_CURRENT_SIGNING_KEY = "";
		process.env.QSTASH_NEXT_SIGNING_KEY = "";
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("returns 500 and does not scan when signing keys are unset", async () => {
		const res = await post("sig");
		expect(res.status).toBe(500);
		expect(scan).not.toHaveBeenCalled();
		expect(getInstallationToken).not.toHaveBeenCalled();
	});

	it("returns 401 and does not scan when the signature is missing", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		const res = await post();
		expect(res.status).toBe(401);
		expect(scan).not.toHaveBeenCalled();
		expect(verify).not.toHaveBeenCalled();
	});
});
