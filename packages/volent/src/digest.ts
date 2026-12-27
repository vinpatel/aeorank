import type { VolentSite } from "./config.js";
import type { DigestRecord, ScoreChange, State } from "./store.js";

/**
 * The volary's digest (format digest-v1) carries runs, spend and approvals but
 * never tool results, so it cannot know scores. AEOrank adds them: for each
 * site, the latest score at the end of the digest's window and the change from
 * the scan before it.
 */
export function scoreChanges(
	sites: VolentSite[],
	state: State,
	window: { from: string; to: string } | null,
): ScoreChange[] {
	const to = window ? Date.parse(window.to) : Number.POSITIVE_INFINITY;
	const from = window ? Date.parse(window.from) : Number.NEGATIVE_INFINITY;
	return sites.map((site) => {
		const scans = state.scans
			.filter((s) => s.site === site.url && Date.parse(s.at) <= to)
			.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
		const last = scans.at(-1) ?? null;
		const prev = scans.at(-2) ?? null;
		return {
			site: site.url,
			score: last?.score ?? null,
			previous: prev?.score ?? null,
			delta: last && prev ? last.score - prev.score : null,
			scansInWindow: scans.filter((s) => Date.parse(s.at) >= from).length,
			lastScanAt: last?.at ?? null,
		};
	});
}

export interface DigestDoc {
	format: string;
	id: string;
	summary?: string;
	window?: { from: string; to: string };
	approvals?: { pending?: number };
	journal?: { root?: string };
}

export function parseDigest(body: unknown): DigestDoc | null {
	if (!body || typeof body !== "object") return null;
	const d = body as Record<string, unknown>;
	if (d.format !== "digest-v1" || typeof d.id !== "string") return null;
	return d as unknown as DigestDoc;
}

export function digestRecord(
	key: string,
	doc: DigestDoc,
	sites: VolentSite[],
	state: State,
	now: Date,
): DigestRecord {
	const window = doc.window?.from && doc.window.to ? doc.window : null;
	const from = window ? Date.parse(window.from) : Number.NEGATIVE_INFINITY;
	return {
		key,
		receivedAt: now.toISOString(),
		digestId: doc.id,
		window,
		volarySummary: typeof doc.summary === "string" ? doc.summary.slice(0, 1000) : "",
		approvalsPending: Number(doc.approvals?.pending ?? 0),
		scoreChanges: scoreChanges(sites, state, window),
		fixesInWindow: state.fixes
			.filter((f) => Date.parse(f.updatedAt) >= from)
			.map((f) => ({ site: f.site, kind: f.kind, status: f.status, prUrl: f.prUrl })),
		journalRoot: typeof doc.journal?.root === "string" ? doc.journal.root : null,
	};
}

/** One line per site, for a mail or chat notification. Counts and scores only. */
export function digestText(r: DigestRecord): string {
	const lines = r.scoreChanges.map((c) => {
		if (c.score === null) return `${c.site}: not scanned yet`;
		const d =
			c.delta === null
				? "first scan"
				: c.delta === 0
					? "no change"
					: `${c.delta > 0 ? "+" : ""}${c.delta}`;
		return `${c.site}: ${c.score}/100 (${d})`;
	});
	const prs = r.fixesInWindow.filter((f) => f.status === "pr_opened").length;
	return [
		...lines,
		`Fix pull requests opened: ${prs}. Approvals waiting: ${r.approvalsPending}.`,
	].join("\n");
}
