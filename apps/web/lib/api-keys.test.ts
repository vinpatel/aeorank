import { describe, expect, it } from "vitest";
import { API_KEY_PREFIX, displayPrefix, generateApiKey, hashApiKey, looksLikeApiKey, readApiKey } from "./api-keys";

describe("api keys", () => {
	it("generates prefixed 32-char base62 keys that are unique", () => {
		const a = generateApiKey();
		const b = generateApiKey();
		expect(a.startsWith(API_KEY_PREFIX)).toBe(true);
		expect(a).toHaveLength(API_KEY_PREFIX.length + 32);
		expect(looksLikeApiKey(a)).toBe(true);
		expect(a).not.toBe(b);
	});

	it("hashes deterministically and never returns the key", () => {
		const k = generateApiKey();
		expect(hashApiKey(k)).toBe(hashApiKey(k));
		expect(hashApiKey(k)).toMatch(/^[0-9a-f]{64}$/);
		expect(hashApiKey(k)).not.toContain(k.slice(API_KEY_PREFIX.length));
	});

	it("shows only a short prefix", () => {
		expect(displayPrefix("aeo_live_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345")).toBe("aeo_live_ABCD");
	});

	it("reads Bearer and X-API-Key headers and ignores anything else", () => {
		const k = generateApiKey();
		expect(readApiKey(new Request("http://x", { headers: { authorization: `Bearer ${k}` } }))).toBe(k);
		expect(readApiKey(new Request("http://x", { headers: { "x-api-key": k } }))).toBe(k);
		expect(readApiKey(new Request("http://x", { headers: { authorization: "Bearer sk_live_nope" } }))).toBeNull();
		expect(readApiKey(new Request("http://x"))).toBeNull();
	});
});
