import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_RESPONSE_BYTES } from "../constants.js";
import { createFetcher } from "../scanner/fetcher.js";

vi.mock("node:dns/promises", () => ({
	lookup: vi.fn(async (hostname: string) => {
		if (hostname === "rebind.test") return [{ address: "127.0.0.1", family: 4 }];
		return [{ address: "93.184.216.34", family: 4 }];
	}),
}));

function callsOf(fetchMock: ReturnType<typeof vi.fn>): string[] {
	return fetchMock.mock.calls.map((call) => String(call[0]));
}

describe("createFetcher SSRF redirects", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("does not follow a redirect to a loopback address", async () => {
		const fetchMock = vi.fn(async (input: string) => {
			const url = String(input);
			if (url === "https://example.com/go") {
				return new Response(null, {
					status: 302,
					headers: { location: "http://127.0.0.1/latest/meta-data/" },
				});
			}
			return new Response("INTERNAL", { status: 200 });
		});
		vi.stubGlobal("fetch", fetchMock);

		const result = await createFetcher({ allowPrivateHosts: false })("https://example.com/go");
		expect(result.status).toBe(0);
		expect(result.html).toBe("");
		expect(callsOf(fetchMock)).toEqual(["https://example.com/go"]);
	});

	it("blocks IPv4-mapped IPv6 loopback, including the hex form", async () => {
		const fetchMock = vi.fn(async () => new Response("no", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const fetcher = createFetcher({ allowPrivateHosts: false });
		for (const url of [
			"http://[::ffff:127.0.0.1]/",
			"http://[::ffff:7f00:1]/",
			"http://2130706433/",
			"http://0177.0.0.1/",
			"http://0x7f.0.0.1/",
			"http://169.254.169.254/",
			"http://100.64.0.1/",
			"http://[fc00::1]/",
			"http://[fe80::1]/",
			"http://[::1]/",
		]) {
			const result = await fetcher(url);
			expect(result.status, url).toBe(0);
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("stops after five redirects", async () => {
		const fetchMock = vi.fn(async (input: string) => {
			const url = new URL(String(input));
			const hop = Number(url.pathname.slice(1) || "0");
			return new Response(null, {
				status: 302,
				headers: { location: `https://example.com/${hop + 1}` },
			});
		});
		vi.stubGlobal("fetch", fetchMock);
		const result = await createFetcher({ allowPrivateHosts: false })("https://example.com/0");
		expect(result.status).toBe(0);
		expect(callsOf(fetchMock)).toEqual([
			"https://example.com/0",
			"https://example.com/1",
			"https://example.com/2",
			"https://example.com/3",
			"https://example.com/4",
			"https://example.com/5",
		]);
	});

	it("follows a public redirect and still caps the body at 2 MB", async () => {
		const payload = "a".repeat(MAX_RESPONSE_BYTES + 1000);
		const fetchMock = vi.fn(async (input: string) => {
			const url = String(input);
			if (url === "https://example.com/start") {
				return new Response(null, { status: 302, headers: { location: "/land" } });
			}
			return new Response(payload, { status: 200 });
		});
		vi.stubGlobal("fetch", fetchMock);
		const result = await createFetcher({ allowPrivateHosts: false })("https://example.com/start");
		expect(result.status).toBe(200);
		expect(result.truncated).toBe(true);
		expect(result.html.length).toBeLessThanOrEqual(MAX_RESPONSE_BYTES);
		expect(callsOf(fetchMock)).toEqual(["https://example.com/start", "https://example.com/land"]);
	});

	it("blocks a public name that resolves to a loopback address", async () => {
		const fetchMock = vi.fn(async () => new Response("secret", { status: 200 }));
		vi.stubGlobal("fetch", fetchMock);
		const result = await createFetcher({ allowPrivateHosts: false })("https://rebind.test/");
		expect(result.status).toBe(0);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
