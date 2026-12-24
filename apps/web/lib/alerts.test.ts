import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	type AlertEvent,
	channelWants,
	detectAlertEvents,
	emailContent,
	isPrivateAddress,
	signWebhook,
	slackPayload,
	summarize,
	validateAlertTarget,
} from "./alerts";

const base = {
	site: { id: "site-1", url: "https://example.com/" },
	scan: { id: "scan-2", score: 60, grade: "C" },
	dashboard_url: "https://app.aeorank.dev/sites/site-1",
	occurred_at: "2026-12-22T00:00:00.000Z",
};

const snap = (score: number | null, access: Record<string, string> | null = null, status = "complete") => ({
	status,
	score,
	grade: null,
	crawler_access: access,
});

const types = (events: AlertEvent[]) => events.map((e) => e.type).sort();

describe("detectAlertEvents", () => {
	it("emits score.dropped with the drop size", () => {
		const events = detectAlertEvents(snap(60), snap(72), base);
		const drop = events.find((e) => e.type === "score.dropped");
		expect(drop?.score_drop).toBe(12);
		expect(drop?.previous_score).toBe(72);
	});

	it("does not emit score.dropped on a rise or with no previous scan", () => {
		expect(types(detectAlertEvents(snap(80), snap(72), base))).toEqual(["scan.completed"]);
		expect(types(detectAlertEvents(snap(80), null, base))).toEqual(["scan.completed"]);
	});

	it("emits crawler.blocked only for newly blocked bots", () => {
		const events = detectAlertEvents(
			snap(70, { GPTBot: "block", ClaudeBot: "block", PerplexityBot: "allow" }),
			snap(70, { GPTBot: "block", ClaudeBot: "allow" }),
			base,
		);
		expect(events.find((e) => e.type === "crawler.blocked")?.blocked_bots).toEqual(["ClaudeBot"]);
	});

	it("treats a block on the first scan as new", () => {
		const events = detectAlertEvents(snap(70, { GPTBot: "block" }), null, base);
		expect(events.find((e) => e.type === "crawler.blocked")?.blocked_bots).toEqual(["GPTBot"]);
	});

	it("emits only scan.failed for an errored scan", () => {
		const events = detectAlertEvents({ ...snap(null, null, "error"), error: "timeout" }, snap(70), base);
		expect(types(events)).toEqual(["scan.failed"]);
		expect(events[0].error).toBe("timeout");
	});
});

describe("channelWants", () => {
	const drop = (n: number) => ({ ...base, type: "score.dropped" as const, previous_score: 70, score_drop: n });
	const ch = { events: ["score.dropped", "crawler.blocked"], score_drop_threshold: 5, enabled: true };

	it("applies the per-channel threshold", () => {
		expect(channelWants(ch, drop(4))).toBe(false);
		expect(channelWants(ch, drop(5))).toBe(true);
	});
	it("respects subscriptions and the enabled flag", () => {
		expect(channelWants(ch, { ...base, type: "scan.completed", previous_score: null })).toBe(false);
		expect(channelWants({ ...ch, enabled: false }, drop(20))).toBe(false);
	});
});

describe("formatting", () => {
	const blocked: AlertEvent = { ...base, type: "crawler.blocked", previous_score: 70, blocked_bots: ["GPTBot"] };

	it("names the bots and host in the summary", () => {
		expect(summarize(blocked).title).toBe("AI crawler blocked on example.com");
		expect(summarize(blocked).detail).toContain("GPTBot");
	});

	it("escapes Slack control characters from site data", () => {
		const evil: AlertEvent = { ...base, type: "scan.failed", previous_score: null, error: "<!channel> & co" };
		const text = JSON.stringify(slackPayload(evil));
		expect(text).not.toContain("<!channel>");
		expect(text).toContain("&lt;!channel&gt; &amp; co");
	});

	it("escapes HTML in email bodies", () => {
		const evil: AlertEvent = { ...base, type: "scan.failed", previous_score: null, error: "<script>x</script>" };
		const { html, subject } = emailContent(evil);
		expect(html).not.toContain("<script>");
		expect(subject.startsWith("[AEOrank]")).toBe(true);
	});

	it("signs webhooks as HMAC-SHA256 over t.body", () => {
		const sig = signWebhook("whsec_test", '{"a":1}', 1700000000);
		const expected = createHmac("sha256", "whsec_test").update('1700000000.{"a":1}').digest("hex");
		expect(sig).toBe(`t=1700000000,v1=${expected}`);
	});
});

describe("target validation", () => {
	it("accepts https webhooks and Slack hook URLs", () => {
		expect(validateAlertTarget("webhook", "https://hooks.example.com/x")).toBe("https://hooks.example.com/x");
		expect(validateAlertTarget("slack", "https://hooks.slack.com/services/T/B/X")).toContain("hooks.slack.com");
	});

	it("rejects http, credentials, private IPs and non-Slack hosts", () => {
		expect(() => validateAlertTarget("webhook", "http://example.com/x")).toThrow(/https/);
		expect(() => validateAlertTarget("webhook", "https://u:p@example.com/x")).toThrow(/credentials/);
		expect(() => validateAlertTarget("webhook", "https://10.0.0.5/x")).toThrow();
		expect(() => validateAlertTarget("webhook", "https://100.64.0.1/x")).toThrow(/Private/);
		expect(() => validateAlertTarget("slack", "https://example.com/services/x")).toThrow(/hooks.slack.com/);
	});

	it("validates and lowercases emails", () => {
		expect(validateAlertTarget("email", " Ops@Example.COM ")).toBe("ops@example.com");
		expect(() => validateAlertTarget("email", "not-an-email")).toThrow();
	});

	it("classifies private and public addresses", () => {
		for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.100.0.1", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
			expect(isPrivateAddress(ip), ip).toBe(true);
		}
		for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) {
			expect(isPrivateAddress(ip), ip).toBe(false);
		}
	});
});
