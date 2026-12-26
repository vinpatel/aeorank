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
export { FileStore, MemoryStore } from "./store.js";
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

import { loadConfig } from "./config.js";
import { createVolentHandler } from "./handler.js";
import { FileStore, MemoryStore } from "./store.js";

/** The handler as configured by the environment (see config.ts). */
export function handlerFromEnv(env: Record<string, string | undefined> = process.env) {
	const config = loadConfig(env);
	const store = config.storePath ? new FileStore(config.storePath) : new MemoryStore();
	return createVolentHandler({ config, store, log: (l) => console.log(l) });
}
