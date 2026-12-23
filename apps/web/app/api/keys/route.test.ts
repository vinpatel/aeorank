import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, getCurrentPlan, inserted, activeCount } = vi.hoisted(() => ({
	authMock: vi.fn(),
	getCurrentPlan: vi.fn(),
	inserted: [] as Record<string, unknown>[],
	activeCount: { n: 0 },
}));

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/plan", () => ({
	getCurrentPlan,
	planAllowsApi: (p: string) => p === "api" || p === "admin",
}));
vi.mock("@/lib/supabase", () => ({
	createServiceSupabaseClient: () => ({
		from() {
			const b: Record<string, unknown> = {};
			let head = false;
			b.select = (_c: string, opts?: { head?: boolean }) => {
				head = Boolean(opts?.head);
				return b;
			};
			b.eq = () => b;
			b.is = () => (head ? Promise.resolve({ count: activeCount.n, error: null }) : b);
			b.insert = (row: Record<string, unknown>) => {
				inserted.push(row);
				return b;
			};
			b.single = async () => ({
				data: { id: "k1", name: inserted.at(-1)?.name, key_prefix: inserted.at(-1)?.key_prefix, created_at: "now", last_used_at: null, revoked_at: null },
				error: null,
			});
			return b;
		},
	}),
}));

const post = async (body: unknown) => {
	const { POST } = await import("./route");
	return POST(new Request("http://x/api/keys", { method: "POST", body: JSON.stringify(body) }));
};

beforeEach(() => {
	vi.resetModules();
	authMock.mockReset().mockResolvedValue({ userId: "user_1" });
	getCurrentPlan.mockReset().mockResolvedValue("api");
	inserted.length = 0;
	activeCount.n = 0;
});

describe("POST /api/keys", () => {
	it("requires sign-in", async () => {
		authMock.mockResolvedValue({ userId: null });
		expect((await post({ name: "x" })).status).toBe(401);
	});

	it("requires the Agency plan", async () => {
		getCurrentPlan.mockResolvedValue("pro");
		expect((await post({ name: "x" })).status).toBe(403);
		expect(inserted).toHaveLength(0);
	});

	it("returns the key once and stores only its hash", async () => {
		const res = await post({ name: "CI" });
		expect(res.status).toBe(201);
		const { key } = await res.json();
		expect(key).toMatch(/^aeo_live_[0-9A-Za-z]{32}$/);
		expect(inserted[0]).toMatchObject({ user_id: "user_1", name: "CI" });
		expect(inserted[0].key_hash).toMatch(/^[0-9a-f]{64}$/);
		expect(JSON.stringify(inserted[0])).not.toContain(key.slice(9));
	});

	it("caps active keys at 10", async () => {
		activeCount.n = 10;
		expect((await post({ name: "x" })).status).toBe(400);
	});
});
