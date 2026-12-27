export { loadConfig, parseSites, ConfigError } from "./config.js";
export type { VolentConfig, VolentSite } from "./config.js";
export {
	createVolentHandler,
	defaultScan,
	comparable,
	pagesSha256,
	sha256,
	PREFIX,
} from "./handler.js";
export type { HandlerDeps, ScanFn } from "./handler.js";
export { FileStore, MemoryStore, SupabaseStore } from "./store.js";
export type { Store, State, ScanRecord, FixRecord, DigestRecord, ScoreChange } from "./store.js";
export {
	candidateFixes,
	nextFix,
	publishableLlmsTxt,
	llmsTxtScore,
	patchedRobotsTxt,
} from "./fix.js";
export type { FixDraft } from "./fix.js";
export { scoreChanges, digestText } from "./digest.js";

import { timingSafeEqual } from "node:crypto";
import { loadConfig } from "./config.js";
import type { VolentConfig } from "./config.js";
import { createVolentHandler } from "./handler.js";
import { FileStore, MemoryStore, SupabaseStore } from "./store.js";

/**
 * The handler as configured by the environment (see config.ts).
 *
 * AEORANK_VOLENT_STORE=supabase keeps history in the `volent_state` table
 * (NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL, and SUPABASE_SERVICE_ROLE_KEY).
 * The row is read only for a request that carries one of the two tokens, so
 * an anonymous request never reaches the database. With the flag off nothing
 * is read at all.
 */
export function handlerFromEnv(env: Record<string, string | undefined> = process.env) {
	const config = loadConfig(env);
	const log = (l: string) => console.log(l);
	if (config.enabled && config.storePath === "supabase") {
		const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
		const key = env.SUPABASE_SERVICE_ROLE_KEY;
		if (!url || !key) {
			throw new Error(
				"AEORANK_VOLENT_STORE=supabase needs NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY",
			);
		}
		const anonymous = createVolentHandler({ config, store: new MemoryStore(), log });
		return async (req: Request): Promise<Response> => {
			if (!carriesToken(req, config)) return anonymous(req);
			const store = new SupabaseStore(url, key);
			await store.load();
			const res = await createVolentHandler({ config, store, log })(req);
			await store.flush();
			return res;
		};
	}
	const store = config.storePath ? new FileStore(config.storePath) : new MemoryStore();
	return createVolentHandler({ config, store, log });
}

function carriesToken(req: Request, config: VolentConfig): boolean {
	const h = req.headers.get("authorization") ?? "";
	const got = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
	return [config.token, config.digestToken].some((t) => {
		if (!t) return false;
		const want = Buffer.from(t);
		return want.length === got.length && timingSafeEqual(want, got);
	});
}
