"use client";

import { useState } from "react";

export interface AlertChannelRecord {
	id: string;
	site_id: string | null;
	type: "webhook" | "slack" | "email";
	target: string;
	events: string[];
	score_drop_threshold: number;
	enabled: boolean;
	last_delivery_at: string | null;
	last_error: string | null;
}

const EVENTS = [
	{ value: "score.dropped", label: "Score drops" },
	{ value: "crawler.blocked", label: "AI crawler newly blocked" },
	{ value: "scan.failed", label: "Scan fails" },
	{ value: "scan.completed", label: "Every completed scan" },
];

const TYPES = [
	{ value: "email", label: "Email", placeholder: "you@company.com" },
	{ value: "slack", label: "Slack", placeholder: "https://hooks.slack.com/services/…" },
	{ value: "webhook", label: "Webhook", placeholder: "https://example.com/aeorank-hook" },
] as const;

export function AlertsPanel({
	initialChannels,
	sites,
	webhooksAllowed,
}: {
	initialChannels: AlertChannelRecord[];
	sites: { id: string; url: string }[];
	webhooksAllowed: boolean;
}) {
	const [channels, setChannels] = useState(initialChannels);
	const [type, setType] = useState<AlertChannelRecord["type"]>("email");
	const [target, setTarget] = useState("");
	const [siteId, setSiteId] = useState("");
	const [events, setEvents] = useState<string[]>(["score.dropped", "crawler.blocked", "scan.failed"]);
	const [threshold, setThreshold] = useState(5);
	const [secret, setSecret] = useState<string | null>(null);
	const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
	const [busy, setBusy] = useState(false);

	const siteLabel = (id: string | null) => (id ? (sites.find((s) => s.id === id)?.url ?? "Removed site") : "All sites");

	function toggleEvent(value: string) {
		setEvents(events.includes(value) ? events.filter((e) => e !== value) : [...events, value]);
	}

	async function add(e: React.FormEvent) {
		e.preventDefault();
		setBusy(true);
		setMessage(null);
		setSecret(null);
		try {
			const res = await fetch("/api/alerts", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ type, target, site_id: siteId || null, events, score_drop_threshold: threshold }),
			});
			const data = (await res.json()) as { channel?: AlertChannelRecord; secret?: string; error?: string };
			if (!res.ok || !data.channel) {
				setMessage({ kind: "err", text: data.error ?? "Could not save alert" });
				return;
			}
			setChannels([...channels, data.channel]);
			if (data.secret) setSecret(data.secret);
			setTarget("");
			setMessage({ kind: "ok", text: "Alert added. Send a test to check it." });
		} catch {
			setMessage({ kind: "err", text: "Network error. Try again." });
		} finally {
			setBusy(false);
		}
	}

	async function test(id: string) {
		setMessage(null);
		const res = await fetch(`/api/alerts/${id}/test`, { method: "POST" });
		const data = (await res.json()) as { ok?: boolean; error?: string };
		setMessage(res.ok ? { kind: "ok", text: "Test sent." } : { kind: "err", text: data.error ?? "Test failed" });
	}

	async function toggle(c: AlertChannelRecord) {
		const res = await fetch(`/api/alerts/${c.id}`, {
			method: "PATCH",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ enabled: !c.enabled }),
		});
		if (res.ok) setChannels(channels.map((x) => (x.id === c.id ? { ...x, enabled: !c.enabled } : x)));
	}

	async function remove(id: string) {
		const res = await fetch(`/api/alerts/${id}`, { method: "DELETE" });
		if (res.ok) setChannels(channels.filter((c) => c.id !== id));
	}

	const placeholder = TYPES.find((t) => t.value === type)?.placeholder;

	return (
		<div className="panel p-7 flex flex-col gap-6">
			<form onSubmit={add} className="flex flex-col gap-4">
				<div className="flex gap-2 flex-wrap" role="radiogroup" aria-label="Alert channel">
					{TYPES.map((t) => {
						const locked = t.value === "webhook" && !webhooksAllowed;
						return (
							<button
								key={t.value}
								type="button"
								role="radio"
								aria-checked={type === t.value}
								disabled={locked}
								title={locked ? "Webhooks are included on the Agency plan" : undefined}
								className={`btn-toggle ${type === t.value ? "btn-toggle-active" : ""}`}
								onClick={() => setType(t.value)}
							>
								{t.label}
								{locked ? " (Agency)" : ""}
							</button>
						);
					})}
				</div>

				<div className="flex gap-4 flex-wrap">
					<input
						id="alert-target"
						className="input focus-ring"
						type={type === "email" ? "email" : "url"}
						required
						placeholder={placeholder}
						value={target}
						onChange={(e) => setTarget(e.target.value)}
						aria-label="Where to send alerts"
					/>
					<select
						id="alert-site"
						className="select focus-ring"
						value={siteId}
						onChange={(e) => setSiteId(e.target.value)}
						aria-label="Which site"
					>
						<option value="">All sites</option>
						{sites.map((s) => (
							<option key={s.id} value={s.id}>{s.url}</option>
						))}
					</select>
				</div>

				<fieldset className="flex gap-4 flex-wrap" style={{ border: 0, padding: 0, margin: 0 }}>
					<legend className="text-xs text-secondary font-medium mb-2">Notify me when</legend>
					{EVENTS.map((ev) => (
						<label key={ev.value} className="flex items-center gap-2 text-sm">
							<input
								id={`alert-event-${ev.value}`}
								type="checkbox"
								checked={events.includes(ev.value)}
								onChange={() => toggleEvent(ev.value)}
							/>
							{ev.label}
						</label>
					))}
				</fieldset>

				{events.includes("score.dropped") && (
					<label className="flex items-center gap-3 text-sm">
						Alert when the score falls by at least
						<input
							id="alert-threshold"
							className="input focus-ring"
							style={{ width: "5.5em" }}
							type="number"
							min={1}
							max={100}
							value={threshold}
							onChange={(e) => setThreshold(Number(e.target.value) || 1)}
						/>
						points
					</label>
				)}

				<div>
					<button type="submit" className="btn btn-primary" disabled={busy || events.length === 0}>
						{busy ? "Saving…" : "Add alert"}
					</button>
				</div>
			</form>

			{secret && (
				<div className="alert alert-success" role="status">
					<p className="text-sm font-medium mb-2">
						Webhook signing secret. Copy it now; it will not be shown again. Each request carries
						<code className="font-mono"> X-AEOrank-Signature: t=…,v1=…</code>, an HMAC-SHA256 of <code className="font-mono">t.body</code>.
					</p>
					<code className="font-mono text-sm break-all">{secret}</code>
				</div>
			)}

			{message && (
				<p className={`text-sm ${message.kind === "ok" ? "text-green" : "text-red"}`} role="status">{message.text}</p>
			)}

			{channels.length === 0 ? (
				<p className="text-sm text-secondary">No alerts yet.</p>
			) : (
				<div className="table-wrap">
					<table className="table table-sm">
						<thead>
							<tr><th>Channel</th><th>Sends to</th><th>Site</th><th>Events</th><th>Last delivery</th><th /></tr>
						</thead>
						<tbody>
							{channels.map((c) => (
								<tr key={c.id} style={c.enabled ? undefined : { opacity: 0.55 }}>
									<td className="font-medium">{c.type}</td>
									<td className="break-all">{c.type === "email" ? c.target : new URL(c.target).host}</td>
									<td className="break-all">{siteLabel(c.site_id)}</td>
									<td className="text-xs">
										{c.events.join(", ")}
										{c.events.includes("score.dropped") ? ` (≥${c.score_drop_threshold} pts)` : ""}
									</td>
									<td className="text-xs">
										{c.last_error ? (
											<span className="text-red">{c.last_error}</span>
										) : c.last_delivery_at ? (
											new Date(c.last_delivery_at).toLocaleString()
										) : (
											"never"
										)}
									</td>
									<td className="text-right">
										<div className="flex gap-2 justify-end flex-wrap">
											<button type="button" className="btn btn-secondary btn-sm" onClick={() => test(c.id)}>Test</button>
											<button type="button" className="btn btn-ghost btn-sm" onClick={() => toggle(c)}>
												{c.enabled ? "Pause" : "Resume"}
											</button>
											<button type="button" className="btn btn-danger btn-sm" onClick={() => remove(c.id)}>Delete</button>
										</div>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
}
