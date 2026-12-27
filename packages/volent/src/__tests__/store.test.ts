import { describe, expect, it } from "vitest";
import { handlerFromEnv } from "../index.js";
import { type State, SupabaseStore } from "../store.js";

/** A tiny PostgREST stand-in for the one volent_state row. */
function fakePostgrest() {
	const db: { rows: Map<string, { state: State; version: number }>; calls: string[] } = {
		rows: new Map(),
		calls: [],
	};
	const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
		const u = new URL(String(input));
		const method = init?.method ?? "GET";
		db.calls.push(`${method} ${u.pathname}`);
		const h = new Headers(init?.headers);
		if (h.get("apikey") !== "service-key") return new Response("[]", { status: 401 });
		const key = (u.searchParams.get("key") ?? "").replace(/^eq\./, "");
		if (method === "GET") {
			const r = db.rows.get(key);
			return Response.json(r ? [{ state: r.state, version: r.version }] : []);
		}
		if (method === "POST") {
			const b = JSON.parse(String(init?.body));
			if (!db.rows.has(b.key)) db.rows.set(b.key, { state: b.state, version: b.version });
			return new Response(null, { status: 201 });
		}
		if (method === "PATCH") {
			const v = Number((u.searchParams.get("version") ?? "").replace(/^eq\./, ""));
			const r = db.rows.get(key);
			if (!r || r.version !== v) return Response.json([]);
			const b = JSON.parse(String(init?.body));
			db.rows.set(key, { state: b.state, version: b.version });
			return Response.json([{ key }]);
		}
		return new Response(null, { status: 405 });
	}) as typeof fetch;
	return { db, fetchFn };
}

const digest = (key: string) => ({
	key,
	receivedAt: "2026-12-27T00:00:00Z",
	digestId: key,
	window: null,
	volarySummary: "",
	approvalsPending: 0,
	scoreChanges: [],
	fixesInWindow: [],
	journalRoot: null,
});

describe("SupabaseStore", () => {
	it("creates the row if missing, then reads back what was written", async () => {
		const { db, fetchFn } = fakePostgrest();
		const a = new SupabaseStore("https://db.test", "service-key", "default", fetchFn);
		await a.load();
		a.update((s) => s.digests.push(digest("d1")));
		await a.flush();
		expect(db.rows.get("default")?.version).toBe(1);
		const b = new SupabaseStore("https://db.test", "service-key", "default", fetchFn);
		await b.load();
		expect(b.read().digests.map((d) => d.key)).toEqual(["d1"]);
	});

	it("keeps both requests' history when two write at once", async () => {
		const { db, fetchFn } = fakePostgrest();
		const a = new SupabaseStore("https://db.test", "service-key", "default", fetchFn);
		const b = new SupabaseStore("https://db.test", "service-key", "default", fetchFn);
		await a.load();
		await b.load();
		a.update((s) => s.digests.push(digest("a")));
		b.update((s) => s.digests.push(digest("b")));
		await a.flush();
		await b.flush(); // conflicts once, re-reads, applies "b" on top of "a"
		const st = db.rows.get("default");
		expect(st?.version).toBe(2);
		expect(st?.state.digests.map((d) => d.key)).toEqual(["a", "b"]);
	});

	it("writes nothing when a request changed nothing", async () => {
		const { db, fetchFn } = fakePostgrest();
		const a = new SupabaseStore("https://db.test", "service-key", "default", fetchFn);
		await a.load();
		await a.flush();
		expect(db.calls.filter((c) => c.startsWith("PATCH"))).toEqual([]);
	});

	it("refuses read/update before load", () => {
		const a = new SupabaseStore("https://db.test", "service-key");
		expect(() => a.read()).toThrow(/before load/);
	});
});

describe("handlerFromEnv with AEORANK_VOLENT_STORE=supabase", () => {
	const env = {
		AEORANK_VOLENT_ENABLED: "1",
		AEORANK_VOLENT_TOKEN: "agent-token",
		AEORANK_VOLENT_DIGEST_TOKEN: "digest-token",
		AEORANK_VOLENT_SITES: '[{"url":"https://example.com","repo":"o/r","base":"main","root":""}]',
		AEORANK_VOLENT_STORE: "supabase",
		NEXT_PUBLIC_SUPABASE_URL: "https://db.test",
		SUPABASE_SERVICE_ROLE_KEY: "service-key",
	};

	it("needs the Supabase URL and service key", () => {
		expect(() => handlerFromEnv({ ...env, SUPABASE_SERVICE_ROLE_KEY: "" })).toThrow(
			/SUPABASE_SERVICE_ROLE_KEY/,
		);
	});

	it("never touches the database for a request without a valid token, or with the flag off", async () => {
		const real = globalThis.fetch;
		const calls: string[] = [];
		globalThis.fetch = (async (i: string | URL | Request) => {
			calls.push(String(i));
			return Response.json([]);
		}) as typeof fetch;
		try {
			const h = handlerFromEnv(env);
			const r1 = await h(new Request("https://app.test/api/volent/v1/scans"));
			const r2 = await h(
				new Request("https://app.test/api/volent/v1/scans", {
					headers: { authorization: "Bearer wrong-token" },
				}),
			);
			expect(r1.status).toBe(401);
			expect(r2.status).toBe(401);
			const off = handlerFromEnv({ ...env, AEORANK_VOLENT_ENABLED: "0" });
			const r3 = await off(
				new Request("https://app.test/api/volent/v1/scans", {
					headers: { authorization: "Bearer agent-token" },
				}),
			);
			expect(r3.status).toBe(404);
			expect(calls).toEqual([]);
		} finally {
			globalThis.fetch = real;
		}
	});

	it("reads the row for a request with the agent token", async () => {
		const real = globalThis.fetch;
		const { db, fetchFn } = fakePostgrest();
		globalThis.fetch = fetchFn;
		try {
			const h = handlerFromEnv(env);
			const r = await h(
				new Request("https://app.test/api/volent/v1/scans", {
					headers: { authorization: "Bearer agent-token" },
				}),
			);
			expect(r.status).toBe(200);
			expect(db.calls[0]).toBe("GET /rest/v1/volent_state");
		} finally {
			globalThis.fetch = real;
		}
	});
});
