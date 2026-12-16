import { beforeEach, describe, expect, it, vi } from "vitest";

const { scan, verify } = vi.hoisted(() => ({
	scan: vi.fn(),
	verify: vi.fn(),
}));

vi.mock("@upstash/qstash", () => ({
	Receiver: vi.fn().mockImplementation(() => ({ verify })),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@aeorank/core", () => ({ scan }));
vi.mock("@/lib/supabase", () => ({
	createServiceSupabaseClient: vi.fn(),
}));

async function post(signature?: string) {
	const headers = new Headers({ "content-type": "application/json" });
	if (signature !== undefined) headers.set("upstash-signature", signature);
	const { POST } = await import("./route");
	return POST(
		new Request("http://localhost/api/scan/process", {
			method: "POST",
			headers,
			body: JSON.stringify({ scanId: "s1", url: "https://example.com" }),
		}),
	);
}

describe("POST /api/scan/process QStash auth", () => {
	beforeEach(() => {
		vi.resetModules();
		scan.mockReset();
		verify.mockReset();
		process.env.QSTASH_CURRENT_SIGNING_KEY = "";
		process.env.QSTASH_NEXT_SIGNING_KEY = "";
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("returns 500 and does not scan when signing keys are unset", async () => {
		const res = await post("sig");
		expect(res.status).toBe(500);
		expect(scan).not.toHaveBeenCalled();
	});

	it("returns 401 and does not scan when verify throws", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		verify.mockRejectedValue(new Error("bad signature"));
		const res = await post("forged");
		expect(res.status).toBe(401);
		expect(scan).not.toHaveBeenCalled();
	});
});
