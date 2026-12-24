"use client";

import { useState } from "react";

export interface ApiKeyRecord {
	id: string;
	name: string;
	key_prefix: string;
	created_at: string;
	last_used_at: string | null;
}

function fmt(date: string | null): string {
	if (!date) return "never";
	return new Date(date).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function ApiKeysPanel({ initialKeys, allowed }: { initialKeys: ApiKeyRecord[]; allowed: boolean }) {
	const [keys, setKeys] = useState(initialKeys);
	const [name, setName] = useState("");
	const [fresh, setFresh] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	async function create(e: React.FormEvent) {
		e.preventDefault();
		setBusy(true);
		setError(null);
		try {
			const res = await fetch("/api/keys", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ name: name || "API key" }),
			});
			const data = (await res.json()) as { key?: string; record?: ApiKeyRecord; error?: string };
			if (!res.ok || !data.key || !data.record) {
				setError(data.error ?? "Could not create key");
				return;
			}
			setFresh(data.key);
			setCopied(false);
			setKeys([data.record, ...keys]);
			setName("");
		} catch {
			setError("Network error. Try again.");
		} finally {
			setBusy(false);
		}
	}

	async function revoke(id: string) {
		setError(null);
		const res = await fetch(`/api/keys/${id}`, { method: "DELETE" });
		if (res.ok) setKeys(keys.filter((k) => k.id !== id));
		else setError("Could not revoke key");
	}

	async function copy() {
		if (!fresh) return;
		try {
			await navigator.clipboard.writeText(fresh);
			setCopied(true);
		} catch {
			setCopied(false);
		}
	}

	if (!allowed) {
		return (
			<div className="panel p-7">
				<p className="text-sm mb-4">
					The REST API and MCP account tools are included on the Agency plan. The local MCP server and CLI stay free.
				</p>
				<a href="/upgrade?plan=agency" className="btn btn-primary btn-sm">Upgrade to Agency</a>
			</div>
		);
	}

	return (
		<div className="panel p-7 flex flex-col gap-6">
			{fresh && (
				<div className="alert alert-success" role="status">
					<p className="text-sm font-medium mb-2">Copy this key now. It will not be shown again.</p>
					<div className="flex gap-4 flex-wrap items-center">
						<code className="font-mono text-sm break-all">{fresh}</code>
						<button type="button" className="btn btn-secondary btn-sm" onClick={copy}>
							{copied ? "Copied" : "Copy"}
						</button>
					</div>
				</div>
			)}

			<form onSubmit={create} className="flex gap-4 flex-wrap">
				<input
					id="api-key-name"
					className="input focus-ring"
					placeholder="Key name, e.g. CI or agency-dashboard"
					value={name}
					maxLength={60}
					onChange={(e) => setName(e.target.value)}
					aria-label="API key name"
				/>
				<button type="submit" className="btn btn-primary" disabled={busy}>
					{busy ? "Creating…" : "Create key"}
				</button>
			</form>

			{error && <p className="text-sm text-red" role="alert">{error}</p>}

			{keys.length === 0 ? (
				<p className="text-sm text-secondary">No active keys.</p>
			) : (
				<div className="table-wrap">
					<table className="table table-sm">
						<thead>
							<tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th /></tr>
						</thead>
						<tbody>
							{keys.map((k) => (
								<tr key={k.id}>
									<td>{k.name}</td>
									<td className="font-mono">{k.key_prefix}…</td>
									<td>{fmt(k.created_at)}</td>
									<td>{fmt(k.last_used_at)}</td>
									<td className="text-right">
										<button type="button" className="btn btn-danger btn-sm" onClick={() => revoke(k.id)}>
											Revoke
										</button>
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
