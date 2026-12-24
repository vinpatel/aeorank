import { randomBytes } from "node:crypto";
import {
	ALERT_CHANNEL_TYPES,
	ALERT_EVENT_TYPES,
	type AlertChannelType,
	type AlertEventType,
	DEFAULT_ALERT_EVENTS,
	validateAlertTarget,
} from "@/lib/alerts";
import type { PlanKey } from "@/lib/stripe";
import { planAllowsApi } from "@/lib/plan";

export const MAX_ALERT_CHANNELS = 20;

/** Columns safe to return to the browser (never the signing secret). */
export const PUBLIC_CHANNEL_COLUMNS =
	"id, site_id, type, target, events, score_drop_threshold, enabled, created_at, last_delivery_at, last_error";

export function newWebhookSecret(): string {
	return `whsec_${randomBytes(24).toString("hex")}`;
}

export interface ChannelInput {
	type: AlertChannelType;
	target: string;
	site_id: string | null;
	events: AlertEventType[];
	score_drop_threshold: number;
}

/** Parse and validate a create request. Throws with a user-facing message. */
export function parseChannelInput(body: unknown, plan: PlanKey): ChannelInput {
	const b = (body ?? {}) as Record<string, unknown>;
	const type = b.type as AlertChannelType;
	if (!ALERT_CHANNEL_TYPES.includes(type)) throw new Error("type must be webhook, slack or email");
	if (type === "webhook" && !planAllowsApi(plan)) {
		throw new Error("Webhook alerts are included on the Agency plan. Slack and email alerts work on every plan.");
	}
	if (typeof b.target !== "string" || !b.target.trim()) throw new Error("target is required");
	const target = validateAlertTarget(type, b.target);

	let events = DEFAULT_ALERT_EVENTS;
	if (b.events !== undefined) {
		if (!Array.isArray(b.events) || b.events.length === 0) throw new Error("events must be a non-empty array");
		const bad = b.events.filter((e) => !ALERT_EVENT_TYPES.includes(e as AlertEventType));
		if (bad.length) throw new Error(`Unknown event: ${String(bad[0])}`);
		events = [...new Set(b.events as AlertEventType[])];
	}

	let threshold = 5;
	if (b.score_drop_threshold !== undefined) {
		const n = Number(b.score_drop_threshold);
		if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("score_drop_threshold must be 1-100");
		threshold = n;
	}

	const site_id = typeof b.site_id === "string" && b.site_id ? b.site_id : null;
	return { type, target, site_id, events, score_drop_threshold: threshold };
}
