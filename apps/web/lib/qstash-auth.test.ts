import { beforeEach, describe, expect, it, vi } from "vitest";

const verify = vi.hoisted(() => vi.fn());

vi.mock("@upstash/qstash", () => ({
	Receiver: vi.fn().mockImplementation(() => ({ verify })),
}));

import { authorizeQStashRequest } from "./qstash-auth";

function request(signature?: string) {
	const headers = new Headers();
	if (signature !== undefined) headers.set("upstash-signature", signature);
	return new Request("http://localhost/api/scan/process", { method: "POST", headers, body: "{}" });
}

describe("authorizeQStashRequest", () => {
	beforeEach(() => {
		verify.mockReset();
		process.env.QSTASH_CURRENT_SIGNING_KEY = "";
		process.env.QSTASH_NEXT_SIGNING_KEY = "";
		vi.spyOn(console, "error").mockImplementation(() => {});
	});

	it("returns 500 when either signing key is unset and does not log the key", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current-secret-value";
		const result = await authorizeQStashRequest(request("sig"), "{}");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(500);
		expect(await result.response.json()).toEqual({
			error: "QStash signing keys are not configured",
		});
		const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
		expect(logged).toContain("QStash signing keys are not configured");
		expect(logged).not.toContain("current-secret-value");
		expect(verify).not.toHaveBeenCalled();
	});

	it("returns 500 when both signing keys are unset", async () => {
		const result = await authorizeQStashRequest(request("sig"), "{}");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(500);
	});

	it("returns 401 when the signature header is missing", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		const result = await authorizeQStashRequest(request(), "{}");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(401);
		expect(verify).not.toHaveBeenCalled();
	});

	it("returns 401 when verify throws", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		verify.mockRejectedValue(new Error("JWS Protected Header is invalid"));
		const result = await authorizeQStashRequest(request("forged"), "{}");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(401);
		expect(await result.response.json()).toEqual({ error: "Invalid QStash signature" });
		const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
		expect(logged).not.toContain("current");
		expect(logged).not.toContain("next");
	});

	it("returns 401 when verify returns false", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		verify.mockResolvedValue(false);
		const result = await authorizeQStashRequest(request("sig"), "{}");
		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.response.status).toBe(401);
	});

	it("accepts a signature verify returns true", async () => {
		process.env.QSTASH_CURRENT_SIGNING_KEY = "current";
		process.env.QSTASH_NEXT_SIGNING_KEY = "next";
		verify.mockResolvedValue(true);
		const result = await authorizeQStashRequest(request("sig"), '{"ok":true}');
		expect(result.ok).toBe(true);
		expect(verify).toHaveBeenCalledWith({ signature: "sig", body: '{"ok":true}' });
	});
});
