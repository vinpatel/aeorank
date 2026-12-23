import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServiceSupabaseClient } from "@/lib/supabase";

export const API_KEY_PREFIX = "aeo_live_";
const KEY_BODY_LENGTH = 32;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Generate a new plaintext API key: aeo_live_ + 32 base62 chars (~190 bits). */
export function generateApiKey(): string {
	const bytes = randomBytes(KEY_BODY_LENGTH * 2);
	let body = "";
	for (let i = 0; i < bytes.length && body.length < KEY_BODY_LENGTH; i++) {
		// Rejection sampling keeps the distribution uniform (248 = 62 * 4).
		if (bytes[i] < 248) body += BASE62[bytes[i] % 62];
	}
	if (body.length < KEY_BODY_LENGTH) return generateApiKey();
	return API_KEY_PREFIX + body;
}

export function hashApiKey(key: string): string {
	return createHash("sha256").update(key).digest("hex");
}

/** First 12 characters, safe to show in the dashboard. */
export function displayPrefix(key: string): string {
	return key.slice(0, API_KEY_PREFIX.length + 4);
}

export function looksLikeApiKey(value: string): boolean {
	return new RegExp(`^${API_KEY_PREFIX}[0-9A-Za-z]{${KEY_BODY_LENGTH}}$`).test(value);
}

/** Extract a bearer API key from the Authorization (or X-API-Key) header. */
export function readApiKey(request: Request): string | null {
	const header = request.headers.get("authorization");
	if (header?.toLowerCase().startsWith("bearer ")) {
		const value = header.slice(7).trim();
		return looksLikeApiKey(value) ? value : null;
	}
	const alt = request.headers.get("x-api-key")?.trim();
	return alt && looksLikeApiKey(alt) ? alt : null;
}

export interface ApiKeyPrincipal {
	userId: string;
	keyId: string;
}

/**
 * Resolve the caller from an API key. Returns null for a missing, malformed,
 * unknown or revoked key. Touches last_used_at (best effort).
 */
export async function authenticateApiKey(request: Request): Promise<ApiKeyPrincipal | null> {
	const key = readApiKey(request);
	if (!key) return null;
	const hash = hashApiKey(key);

	const supabase = createServiceSupabaseClient();
	const { data, error } = await supabase
		.from("api_keys")
		.select("id, user_id, key_hash, revoked_at")
		.eq("key_hash", hash)
		.maybeSingle();

	if (error || !data || data.revoked_at) return null;

	// Defence in depth: constant-time compare of the stored hash.
	const a = Buffer.from(data.key_hash, "hex");
	const b = Buffer.from(hash, "hex");
	if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

	await supabase
		.from("api_keys")
		.update({ last_used_at: new Date().toISOString() })
		.eq("id", data.id);

	return { userId: data.user_id, keyId: data.id };
}
