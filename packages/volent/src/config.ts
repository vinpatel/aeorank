/**
 * Configuration for AEOrank's VOLENT endpoints, read from the environment.
 *
 * Everything is off unless AEORANK_VOLENT_ENABLED is "1". With the flag off,
 * every route answers 404 and nothing is scanned, stored or sent.
 *
 *   AEORANK_VOLENT_ENABLED       "1" to turn the endpoints on (default off)
 *   AEORANK_VOLENT_TOKEN         bearer token the volary's agents present (stored in the volary's vault)
 *   AEORANK_VOLENT_DIGEST_TOKEN  bearer token the volary's daily digest presents (a separate secret)
 *   AEORANK_VOLENT_SITES         JSON list of the sites agents may scan and fix:
 *                                [{"url":"https://volent.dev","repo":"owner/name","base":"main","root":"site/"}]
 *   AEORANK_VOLENT_STORE         path of a JSON file for scan, fix and digest history, or "supabase"
 *                                for the volent_state table (default: memory only)
 */

export interface VolentSite {
	/** Origin to scan, e.g. https://volent.dev (no path). */
	url: string;
	/** GitHub repository the fix agent may open pull requests on, "owner/name". */
	repo: string;
	/** Base branch for pull requests. */
	base: string;
	/** Directory in the repo the site is served from, e.g. "public/" or "" for the root. */
	root: string;
}

export interface VolentConfig {
	enabled: boolean;
	token: string | null;
	digestToken: string | null;
	sites: VolentSite[];
	storePath: string | null;
}

export class ConfigError extends Error {}

const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,100}$/;
const ROOT = /^([A-Za-z0-9._-]+\/)*$/;

export function parseSites(raw: string | undefined): VolentSite[] {
	if (!raw || raw.trim() === "") return [];
	let list: unknown;
	try {
		list = JSON.parse(raw);
	} catch {
		throw new ConfigError("AEORANK_VOLENT_SITES is not valid JSON");
	}
	if (!Array.isArray(list)) throw new ConfigError("AEORANK_VOLENT_SITES must be a JSON list");
	return list.map((s, i) => {
		const o = (s ?? {}) as Record<string, unknown>;
		const url = typeof o.url === "string" ? o.url : "";
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch {
			throw new ConfigError(`AEORANK_VOLENT_SITES[${i}].url is not a URL`);
		}
		if (parsed.protocol !== "https:" || parsed.origin !== url.replace(/\/$/, "")) {
			throw new ConfigError(`AEORANK_VOLENT_SITES[${i}].url must be an https origin with no path`);
		}
		const repo = String(o.repo ?? "");
		const base = String(o.base ?? "main");
		const root = String(o.root ?? "");
		if (!REPO.test(repo))
			throw new ConfigError(`AEORANK_VOLENT_SITES[${i}].repo must be owner/name`);
		if (!BRANCH.test(base))
			throw new ConfigError(`AEORANK_VOLENT_SITES[${i}].base is not a branch name`);
		if (!ROOT.test(root) || root.includes(".."))
			throw new ConfigError(
				`AEORANK_VOLENT_SITES[${i}].root must be "" or a relative directory ending in /`,
			);
		return { url: parsed.origin, repo, base, root };
	});
}

export function loadConfig(env: Record<string, string | undefined> = process.env): VolentConfig {
	const enabled = env.AEORANK_VOLENT_ENABLED === "1";
	return {
		enabled,
		token: nonEmpty(env.AEORANK_VOLENT_TOKEN),
		digestToken: nonEmpty(env.AEORANK_VOLENT_DIGEST_TOKEN),
		sites: enabled ? parseSites(env.AEORANK_VOLENT_SITES) : [],
		storePath: nonEmpty(env.AEORANK_VOLENT_STORE),
	};
}

function nonEmpty(v: string | undefined): string | null {
	return v && v.length > 0 ? v : null;
}
