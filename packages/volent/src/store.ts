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
