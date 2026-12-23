import { createHmac } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { validateScanUrl } from "@/lib/validate-url";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export const ALERT_EVENT_TYPES = [
	"score.dropped",
	"crawler.blocked",
	"scan.failed",
	"scan.completed",
] as const;
export type AlertEventType = (typeof ALERT_EVENT_TYPES)[number];

export const ALERT_CHANNEL_TYPES = ["webhook", "slack", "email"] as const;
export type AlertChannelType = (typeof ALERT_CHANNEL_TYPES)[number];

export const DEFAULT_ALERT_EVENTS: AlertEventType[] = ["score.dropped", "crawler.blocked", "scan.failed"];

export interface AlertChannel {
	id: string;
	user_id: string;
	site_id: string | null;
	type: AlertChannelType;
	target: string;
	secret: string | null;
	events: string[];
	score_drop_threshold: number;
	enabled: boolean;
}

export interface ScanSnapshot {
	status: string;
	score: number | null;
	grade: string | null;
	crawler_access: Record<string, string> | null;
	error?: string | null;
}

export interface AlertEvent {
	type: AlertEventType;
	site: { id: string; url: string };
	scan: { id: string; score: number | null; grade: string | null };
	previous_score: number | null;
	/** Points lost vs the previous completed scan (score.dropped only). */
	score_drop?: number;
	/** Bots blocked now that were not blocked on the previous scan. */
	blocked_bots?: string[];
	error?: string | null;
	dashboard_url: string;
	occurred_at: string;
}

// ---------------------------------------------------------------------------
// Detection (pure)
// ---------------------------------------------------------------------------

function blockedBots(access: Record<string, string> | null | undefined): Set<string> {
	return new Set(
		Object.entries(access ?? {})
			.filter(([, v]) => v === "block")
			.map(([bot]) => bot),
	);
}

/**
 * Compare the new scan with the previous completed scan of the same site.
 * Returns every candidate event; per-channel filtering (subscribed events,
 * drop threshold) happens in channelWants().
 */
export function detectAlertEvents(
	current: ScanSnapshot,
	previous: ScanSnapshot | null,
	base: Omit<AlertEvent, "type" | "previous_score" | "score_drop" | "blocked_bots" | "error">,
): AlertEvent[] {
	const prevScore = previous?.score ?? null;
	const events: AlertEvent[] = [];

	if (current.status === "error") {
		events.push({ ...base, type: "scan.failed", previous_score: prevScore, error: current.error ?? "Scan failed" });
		return events;
	}
	if (current.status !== "complete") return events;

	events.push({ ...base, type: "scan.completed", previous_score: prevScore });

	if (prevScore !== null && current.score !== null && current.score < prevScore) {
		events.push({ ...base, type: "score.dropped", previous_score: prevScore, score_drop: prevScore - current.score });
	}

	const before = blockedBots(previous?.crawler_access);
	const newlyBlocked = [...blockedBots(current.crawler_access)].filter((b) => !before.has(b)).sort();
	if (newlyBlocked.length > 0) {
		events.push({ ...base, type: "crawler.blocked", previous_score: prevScore, blocked_bots: newlyBlocked });
	}

	return events;
}

export function channelWants(channel: Pick<AlertChannel, "events" | "score_drop_threshold" | "enabled">, event: AlertEvent): boolean {
	if (!channel.enabled || !channel.events.includes(event.type)) return false;
	if (event.type === "score.dropped") {
		return (event.score_drop ?? 0) >= Math.max(1, channel.score_drop_threshold);
	}
	return true;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function summarize(event: AlertEvent): { title: string; detail: string } {
	const host = safeHost(event.site.url);
	switch (event.type) {
		case "score.dropped":
			return {
				title: `AEO score dropped ${event.score_drop} points on ${host}`,
				detail: `${event.previous_score} → ${event.scan.score} (${event.scan.grade ?? "?"}).`,
			};
		case "crawler.blocked":
			return {
				title: `AI crawler blocked on ${host}`,
				detail: `robots.txt now disallows ${event.blocked_bots?.join(", ")}. These engines cannot read the site.`,
			};
		case "scan.failed":
			return { title: `Scan failed for ${host}`, detail: event.error ?? "Scan failed" };
		case "scan.completed":
			return {
				title: `Scan complete for ${host}: ${event.scan.score ?? "?"}/100 (${event.scan.grade ?? "?"})`,
				detail:
					event.previous_score === null
						? "First completed scan for this site."
						: `Previous score: ${event.previous_score}.`,
			};
	}
}

function safeHost(url: string): string {
	try {
		return new URL(url).host;
	} catch {
		return url;
	}
}

function escapeHtml(s: string): string {
	return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}

/** Slack mrkdwn needs &, < and > escaped. */
function escapeSlack(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function slackPayload(event: AlertEvent) {
	const { title, detail } = summarize(event);
	return {
		text: escapeSlack(`${title}. ${detail}`),
		blocks: [
			{ type: "section", text: { type: "mrkdwn", text: `*${escapeSlack(title)}*\n${escapeSlack(detail)}` } },
			{
				type: "context",
				elements: [{ type: "mrkdwn", text: `<${event.dashboard_url}|Open in AEOrank> · ${escapeSlack(event.type)}` }],
			},
		],
	};
}

export function emailContent(event: AlertEvent): { subject: string; text: string; html: string } {
	const { title, detail } = summarize(event);
	return {
		subject: `[AEOrank] ${title}`,
		text: `${title}\n\n${detail}\n\nOpen in AEOrank: ${event.dashboard_url}\n\nManage alerts: ${new URL("/settings", event.dashboard_url).toString()}`,
		html: `<p><strong>${escapeHtml(title)}</strong></p><p>${escapeHtml(detail)}</p><p><a href="${escapeHtml(event.dashboard_url)}">Open in AEOrank</a></p><p style="color:#8A8A90;font-size:12px">You get this because of an alert in your AEOrank settings.</p>`,
	};
}

/** Webhook signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">. */
export function signWebhook(secret: string, body: string, timestamp: number): string {
	const mac = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
	return `t=${timestamp},v1=${mac}`;
}

// ---------------------------------------------------------------------------
// Target validation (SSRF)
// ---------------------------------------------------------------------------

const PRIVATE_V4 = [
	/^0\./, /^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./,
	/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^19[89]\.1[89]\./, /^2(2[4-9]|[3-5]\d)\./,
];

export function isPrivateAddress(ip: string): boolean {
	const v = ip.toLowerCase();
	if (isIP(v) === 4) return PRIVATE_V4.some((r) => r.test(v));
	if (isIP(v) === 6) {
		if (v === "::" || v === "::1") return true;
		if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
		return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
	}
	return true;
}

const EMAIL_RE = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;

/** Validate a channel target as entered. Throws with a user-facing message. */
export function validateAlertTarget(type: AlertChannelType, raw: string): string {
	const value = raw.trim();
	if (type === "email") {
		if (!EMAIL_RE.test(value) || value.length > 254) throw new Error("Enter a valid email address");
		return value.toLowerCase();
	}
	const url = validateScanUrl(value);
	const parsed = new URL(url);
	if (parsed.protocol !== "https:") throw new Error("Webhook URLs must use https://");
	if (parsed.username || parsed.password) throw new Error("Webhook URLs must not contain credentials");
	if (type === "slack" && parsed.hostname !== "hooks.slack.com") {
		throw new Error("Slack alerts need an incoming webhook URL from hooks.slack.com");
	}
	if (isIP(parsed.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(parsed.hostname.replace(/^\[|\]$/g, ""))) {
		throw new Error("Private IP addresses are not allowed");
	}
	return url;
}

/** Resolve at delivery time too, so a public name pointing at a private IP is refused. */
async function assertPublicHost(url: string): Promise<void> {
	const host = new URL(url).hostname.replace(/^\[|\]$/g, "");
	const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
	if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) {
		throw new Error("Target resolves to a private address");
	}
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

const TIMEOUT_MS = 5000;

export async function deliver(channel: AlertChannel, event: AlertEvent): Promise<void> {
	if (channel.type === "email") {
		const apiKey = process.env.RESEND_API_KEY;
		if (!apiKey) throw new Error("Email alerts are not configured on this server (RESEND_API_KEY)");
		const { subject, text, html } = emailContent(event);
		const res = await fetch("https://api.resend.com/emails", {
			method: "POST",
			headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
			body: JSON.stringify({
				from: process.env.ALERTS_FROM_EMAIL || "AEOrank <alerts@aeorank.dev>",
				to: [channel.target],
				subject,
				text,
				html,
			}),
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!res.ok) throw new Error(`Email provider returned ${res.status}`);
		return;
	}

	await assertPublicHost(channel.target);

	const body =
		channel.type === "slack"
			? JSON.stringify(slackPayload(event))
			: JSON.stringify({ event: event.type, data: event });

	const headers: Record<string, string> = { "content-type": "application/json", "user-agent": "AEOrank-Alerts/1" };
	if (channel.type === "webhook") {
		headers["x-aeorank-event"] = event.type;
		if (channel.secret) headers["x-aeorank-signature"] = signWebhook(channel.secret, body, Math.floor(Date.now() / 1000));
	}

	const res = await fetch(channel.target, {
		method: "POST",
		headers,
		body,
		redirect: "manual",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (res.status < 200 || res.status >= 300) throw new Error(`Endpoint returned ${res.status}`);
}

// ---------------------------------------------------------------------------
// Orchestration (called from the scan worker)
// ---------------------------------------------------------------------------

export function dashboardUrl(appUrl: string, siteId: string): string {
	return `${appUrl.replace(/\/+$/, "")}/sites/${siteId}`;
}

/**
 * Load the user's channels for this site, compare with the previous completed
 * scan, and deliver matching events. Never throws: alert failures must not
 * fail a scan. Records last_delivery_at / last_error per channel.
 */
export async function dispatchScanAlerts(opts: {
	scanId: string;
	appUrl: string;
}): Promise<{ delivered: number; failed: number }> {
	const supabase = createServiceSupabaseClient();
	let delivered = 0;
	let failed = 0;

	try {
		const { data: scan } = await supabase
			.from("scans")
			.select("id, user_id, site_id, status, score, grade, crawler_access, error, scanned_at, sites(url)")
			.eq("id", opts.scanId)
			.maybeSingle();
		if (!scan?.site_id) return { delivered, failed };

		const { data: channels } = await supabase
			.from("alert_channels")
			.select("id, user_id, site_id, type, target, secret, events, score_drop_threshold, enabled")
			.eq("user_id", scan.user_id)
			.eq("enabled", true)
			.or(`site_id.is.null,site_id.eq.${scan.site_id}`);
		if (!channels?.length) return { delivered, failed };

		const { data: prevRows } = await supabase
			.from("scans")
			.select("status, score, grade, crawler_access")
			.eq("site_id", scan.site_id)
			.eq("status", "complete")
			.neq("id", scan.id)
			.lt("scanned_at", scan.scanned_at ?? new Date().toISOString())
			.order("scanned_at", { ascending: false })
			.limit(1);

		const site = Array.isArray(scan.sites) ? scan.sites[0] : scan.sites;
		const events = detectAlertEvents(
			scan as ScanSnapshot,
			(prevRows?.[0] as ScanSnapshot | undefined) ?? null,
			{
				site: { id: scan.site_id, url: (site as { url?: string } | null)?.url ?? "" },
				scan: { id: scan.id, score: scan.score, grade: scan.grade },
				dashboard_url: dashboardUrl(opts.appUrl, scan.site_id),
				occurred_at: new Date().toISOString(),
			},
		);

		for (const channel of channels as AlertChannel[]) {
			const wanted = events.filter((e) => channelWants(channel, e));
			if (wanted.length === 0) continue;
			let lastError: string | null = null;
			for (const event of wanted) {
				try {
					await deliver(channel, event);
					delivered++;
				} catch (err) {
					failed++;
					lastError = err instanceof Error ? err.message.slice(0, 200) : "Delivery failed";
				}
			}
			await supabase
				.from("alert_channels")
				.update({ last_delivery_at: new Date().toISOString(), last_error: lastError })
				.eq("id", channel.id);
		}
	} catch (err) {
		console.error("dispatchScanAlerts failed:", err);
	}

	return { delivered, failed };
}
