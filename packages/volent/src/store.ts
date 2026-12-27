import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/** One scan made for a volary agent. Only the comparable summary is kept, not the pages. */
export interface ScanRecord {
	id: string;
	site: string;
	at: string;
	score: number;
	grade: string;
	pagesScanned: number;
	/** sha256 of the sorted list of page URLs that were scored. */
	pagesSha256: string;
	dimensions: { id: string; score: number }[];
	/** sha256 of the canonical JSON of {score, grade, dimensions}: what "same score" means. */
	resultSha256: string;
	/** Inputs the fix drafts need, so a fix never re-scans. */
	fixInputs: { llmsTxt: string | null; robotsPatch: string | null; robotsRaw: string | null };
}

export interface FixRecord {
	id: string;
	site: string;
	kind: FixKind;
	scanId: string;
	at: string;
	status: "drafted" | "pr_opened" | "failed" | "rejected";
	prUrl: string | null;
	updatedAt: string;
}

export type FixKind = "llms_txt" | "robots_ai_access";

export interface ScoreChange {
	site: string;
	score: number | null;
	previous: number | null;
	delta: number | null;
	scansInWindow: number;
	lastScanAt: string | null;
}

export interface DigestRecord {
	key: string;
	receivedAt: string;
	digestId: string;
	window: { from: string; to: string } | null;
	volarySummary: string;
	approvalsPending: number;
	scoreChanges: ScoreChange[];
	fixesInWindow: { site: string; kind: string; status: string; prUrl: string | null }[];
	journalRoot: string | null;
}

export interface State {
	scans: ScanRecord[];
	fixes: FixRecord[];
	digests: DigestRecord[];
}

export interface Store {
	read(): State;
	update<T>(fn: (s: State) => T): T;
}

const empty = (): State => ({ scans: [], fixes: [], digests: [] });

/** History kept to a bound so the file stays small. */
const MAX = { scans: 2000, fixes: 500, digests: 400 };

function trim(s: State): State {
	return {
		scans: s.scans.slice(-MAX.scans),
		fixes: s.fixes.slice(-MAX.fixes),
		digests: s.digests.slice(-MAX.digests),
	};
}

export class MemoryStore implements Store {
	private s: State = empty();
	read(): State {
		return structuredClone(this.s);
	}
	update<T>(fn: (s: State) => T): T {
		const next = structuredClone(this.s);
		const out = fn(next);
		this.s = trim(next);
		return out;
	}
}

/** A JSON file, rewritten atomically (write to a temporary name, then rename). One process only. */
export class FileStore implements Store {
	constructor(private path: string) {}
	read(): State {
		if (!existsSync(this.path)) return empty();
		const doc = JSON.parse(readFileSync(this.path, "utf8")) as Partial<State>;
		return { scans: doc.scans ?? [], fixes: doc.fixes ?? [], digests: doc.digests ?? [] };
	}
	update<T>(fn: (s: State) => T): T {
		const next = this.read();
		const out = fn(next);
		const tmp = `${this.path}.tmp`;
		writeFileSync(tmp, JSON.stringify(trim(next), null, 1), { mode: 0o600 });
		renameSync(tmp, this.path);
		return out;
	}
}

/**
 * History in one Supabase row (table `volent_state`, migration
 * supabase/migrations/0003_volent_state.sql), for serverless hosts where a
 * file or memory does not survive between requests.
 *
 * One instance per request: `load()` before the handler, `flush()` after it.
 * The handler stays synchronous. The write is optimistic: it succeeds only if
 * the row's version is still the one loaded. On a conflict (another request
 * wrote in between) the row is re-read and this request's updates are applied
 * again on top, so neither request's history is lost. Volumes are tiny (a
 * handful of calls a day from one volary), so the whole state fits one row.
 *
 * Talks to PostgREST with the service-role key; the table has row-level
 * security on and no policies, so no other key can read or write it.
 */
export class SupabaseStore implements Store {
	private s: State = empty();
	private version = 0;
	private loaded = false;
	private pending: ((s: State) => unknown)[] = [];

	constructor(
		private url: string,
		private serviceKey: string,
		private key = "default",
		private fetchFn: typeof fetch = fetch,
	) {}

	private headers(extra: Record<string, string> = {}): Record<string, string> {
		return {
			apikey: this.serviceKey,
			Authorization: `Bearer ${this.serviceKey}`,
			"Content-Type": "application/json",
			...extra,
		};
	}

	private endpoint(query: string): string {
		return `${this.url.replace(/\/$/, "")}/rest/v1/volent_state?${query}`;
	}

	async load(): Promise<void> {
		const res = await this.fetchFn(
			this.endpoint(`key=eq.${encodeURIComponent(this.key)}&select=state,version`),
			{ headers: this.headers() },
		);
		if (!res.ok) throw new Error(`volent_state read failed: HTTP ${res.status}`);
		const rows = (await res.json()) as { state: Partial<State>; version: number }[];
		if (rows.length === 0) {
			// The migration inserts the row; create it if someone deleted it.
			const ins = await this.fetchFn(this.endpoint("on_conflict=key"), {
				method: "POST",
				headers: this.headers({ Prefer: "resolution=ignore-duplicates,return=minimal" }),
				body: JSON.stringify({ key: this.key, state: empty(), version: 0 }),
			});
			if (!ins.ok) throw new Error(`volent_state create failed: HTTP ${ins.status}`);
			this.s = empty();
			this.version = 0;
		} else {
			const doc = rows[0].state ?? {};
			this.s = { scans: doc.scans ?? [], fixes: doc.fixes ?? [], digests: doc.digests ?? [] };
			this.version = rows[0].version;
		}
		this.loaded = true;
	}

	read(): State {
		if (!this.loaded) throw new Error("SupabaseStore.read before load()");
		return structuredClone(this.s);
	}

	update<T>(fn: (s: State) => T): T {
		if (!this.loaded) throw new Error("SupabaseStore.update before load()");
		const next = structuredClone(this.s);
		const out = fn(next);
		this.s = trim(next);
		this.pending.push(fn);
		return out;
	}

	/** Write this request's updates. Retries a few times on a version conflict. */
	async flush(): Promise<void> {
		if (this.pending.length === 0) return;
		for (let attempt = 0; attempt < 5; attempt++) {
			const res = await this.fetchFn(
				this.endpoint(`key=eq.${encodeURIComponent(this.key)}&version=eq.${this.version}`),
				{
					method: "PATCH",
					headers: this.headers({ Prefer: "return=representation" }),
					body: JSON.stringify({
						state: this.s,
						version: this.version + 1,
						updated_at: new Date().toISOString(),
					}),
				},
			);
			if (!res.ok) throw new Error(`volent_state write failed: HTTP ${res.status}`);
			const rows = (await res.json()) as unknown[];
			if (rows.length === 1) {
				this.version += 1;
				this.pending = [];
				return;
			}
			// Someone else wrote first: start from their state and apply ours again.
			const mine = this.pending;
			await this.load();
			for (const fn of mine) {
				const next = structuredClone(this.s);
				fn(next);
				this.s = trim(next);
			}
			this.pending = mine;
		}
		throw new Error("volent_state write conflicted 5 times");
	}
}
