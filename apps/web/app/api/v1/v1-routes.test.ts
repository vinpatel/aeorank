import { beforeEach, describe, expect, it, vi } from "vitest";

const { authenticateApiKey, getPlanForUser, enqueueScan, scanRow } = vi.hoisted(() => ({
	authenticateApiKey: vi.fn(),
	getPlanForUser: vi.fn(),
	enqueueScan: vi.fn(),
	scanRow: { value: null as unknown, filters: [] as [string, unknown][] },
}));

vi.mock("@/lib/api-keys", () => ({ authenticateApiKey }));
vi.mock("@/lib/plan", () => ({
	getPlanForUser,
	planAllowsApi: (p: string) => p === "api" || p === "admin",
}));
vi.mock("@/lib/enqueue-scan", () => ({ enqueueScan }));
vi.mock("@/lib/app-url", () => ({ resolveAppUrl: () => "https://app.test" }));
vi.mock("@/lib/supabase", () => ({
	createServiceSupabaseClient: () => ({
		from() {
			const b: Record<string, unknown> = {};
			b.select = () => b;
			b.eq = (col: string, val: unknown) => {
				scanRow.filters.push([col, val]);
				return b;
			};
			b.maybeSingle = async () => ({ data: scanRow.value, error: null });
			return b;
		},
	}),
}));

const KEY = "aeo_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345";
const req = (path: string, init: RequestInit = {}) =>
	new Request(`https://app.test${path}`, {
		...init,
		headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json", ...(init.headers ?? {}) },
	});

beforeEach(() => {
	vi.resetModules();
	authenticateApiKey.mockReset().mockResolvedValue({ userId: "user_1", keyId: "key_1" });
	getPlanForUser.mockReset().mockResolvedValue("api");
	enqueueScan.mockReset();
	scanRow.value = null;
	scanRow.filters = [];
});

describe("POST /api/v1/scans", () => {
	const post = async (body: unknown) => {
		const { POST } = await import("./scans/route");
		return POST(req("/api/v1/scans", { method: "POST", body: JSON.stringify(body) }));
	};

	it("401s without a valid key", async () => {
		authenticateApiKey.mockResolvedValue(null);
		const res = await post({ url: "https://example.com" });
		expect(res.status).toBe(401);
		expect((await res.json()).error.code).toBe("unauthorized");
	});

	it("403s below the Agency plan", async () => {
		getPlanForUser.mockResolvedValue("pro");
		const res = await post({ url: "https://example.com" });
		expect(res.status).toBe(403);
		expect((await res.json()).error.code).toBe("plan_required");
		expect(enqueueScan).not.toHaveBeenCalled();
	});

	it("rejects private URLs before enqueueing", async () => {
		const res = await post({ url: "http://169.254.169.254/latest" });
		expect(res.status).toBe(400);
		expect(enqueueScan).not.toHaveBeenCalled();
	});

	it("202s with a status URL, scoped to the key's user", async () => {
		enqueueScan.mockResolvedValue({ ok: true, scanId: "scan_1", siteId: "site_1" });
		const res = await post({ url: "https://example.com" });
		expect(res.status).toBe(202);
		expect(await res.json()).toMatchObject({
			id: "scan_1",
			site_id: "site_1",
			status: "pending",
			status_url: "https://app.test/api/v1/scans/scan_1",
		});
		expect(enqueueScan).toHaveBeenCalledWith(expect.objectContaining({ userId: "user_1", plan: "api" }));
	});

	it("maps the quota error to scan_limit", async () => {
		enqueueScan.mockResolvedValue({ ok: false, status: 403, code: "SCAN_LIMIT", error: "Monthly scan limit reached" });
		const res = await post({ url: "https://example.com" });
		expect(res.status).toBe(403);
		expect((await res.json()).error.code).toBe("scan_limit");
	});
});

describe("POST /api/v1/scans/bulk", () => {
	const post = async (body: unknown) => {
		const { POST } = await import("./scans/bulk/route");
		return POST(req("/api/v1/scans/bulk", { method: "POST", body: JSON.stringify(body) }));
	};

	it("enqueues each valid URL and reports per-URL results in order", async () => {
		enqueueScan.mockResolvedValue({ ok: true, scanId: "s", siteId: "t" });
		const res = await post({ urls: ["https://a.com", "not a url", "https://a.com", "https://b.com"] });
		const body = await res.json();
		expect(res.status).toBe(202);
		expect(body.accepted).toBe(2);
		expect(body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, false, false, true]);
		expect(enqueueScan).toHaveBeenCalledTimes(2);
	});

	it("stops enqueueing once the quota is hit", async () => {
		enqueueScan
			.mockResolvedValueOnce({ ok: true, scanId: "s", siteId: "t" })
			.mockResolvedValueOnce({ ok: false, status: 403, code: "SCAN_LIMIT", error: "limit" });
		const body = await (await post({ urls: ["https://a.com", "https://b.com", "https://c.com"] })).json();
		expect(enqueueScan).toHaveBeenCalledTimes(2);
		expect(body.results[2].error.code).toBe("scan_limit");
	});

	it("caps the batch at 25", async () => {
		const urls = Array.from({ length: 26 }, (_, i) => `https://s${i}.com`);
		expect((await post({ urls })).status).toBe(400);
	});
});

describe("GET /api/v1/scans/:id", () => {
	const get = async (id: string, query = "") => {
		const { GET } = await import("./scans/[scanId]/route");
		return GET(req(`/api/v1/scans/${id}${query}`), { params: Promise.resolve({ scanId: id }) });
	};
	const ID = "3f0e4c4e-8a51-4a7c-9a8e-2a1f0d9b6c11";

	it("404s for malformed ids without querying", async () => {
		expect((await get("nope")).status).toBe(404);
		expect(scanRow.filters).toEqual([]);
	});

	it("filters by the key owner's user id and serializes the scan", async () => {
		scanRow.value = {
			id: ID, site_id: "site_1", status: "complete", progress: 100, score: 71, grade: "B",
			dimensions: [], crawler_access: { GPTBot: "allow" }, pages_scanned: 5, duration_ms: 900,
			error: null, scanned_at: "2026-12-22T00:00:00Z", sites: { url: "https://example.com/" }, files: [{ name: "llms.txt", content: "x" }],
		};
		const res = await get(ID, "?include=files");
		expect(res.status).toBe(200);
		expect(scanRow.filters).toContainEqual(["user_id", "user_1"]);
		const body = await res.json();
		expect(body).toMatchObject({ id: ID, url: "https://example.com/", score: 71, crawler_access: { GPTBot: "allow" } });
		expect(body.files).toHaveLength(1);
	});

	it("404s for another user's scan", async () => {
		scanRow.value = null;
		expect((await get(ID)).status).toBe(404);
	});
});
