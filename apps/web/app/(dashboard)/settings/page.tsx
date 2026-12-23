import { type AlertChannelRecord, AlertsPanel } from "@/components/AlertsPanel";
import { type ApiKeyRecord, ApiKeysPanel } from "@/components/ApiKeysPanel";
import { PUBLIC_CHANNEL_COLUMNS } from "@/lib/alert-channels";
import { getCurrentPlan, planAllowsApi } from "@/lib/plan";
import { createServiceSupabaseClient } from "@/lib/supabase";
import { auth } from "@clerk/nextjs/server";

export const metadata = { title: "Settings · AEOrank" };

export default async function SettingsPage() {
	const { userId } = await auth.protect();
	const plan = await getCurrentPlan();
	const apiAllowed = planAllowsApi(plan);
	const supabase = createServiceSupabaseClient();

	// Missing tables (migration 0002 not applied yet) degrade to empty lists.
	const [keysRes, channelsRes, sitesRes] = await Promise.all([
		supabase
			.from("api_keys")
			.select("id, name, key_prefix, created_at, last_used_at")
			.eq("user_id", userId)
			.is("revoked_at", null)
			.order("created_at", { ascending: false }),
		supabase
			.from("alert_channels")
			.select(PUBLIC_CHANNEL_COLUMNS)
			.eq("user_id", userId)
			.order("created_at", { ascending: true }),
		supabase.from("sites").select("id, url").eq("user_id", userId).order("created_at", { ascending: true }),
	]);

	return (
		<div className="page-container animate-fade-in">
			<div style={{ paddingBottom: "24px", marginBottom: "24px", borderBottom: "1px solid var(--rule)" }}>
				<h1 className="heading-xl mt-2 mb-1">Settings</h1>
				<p className="text-sm text-secondary">API keys for the REST API and MCP server, and alerts for score drops and blocked AI crawlers.</p>
			</div>

			<section className="mb-12" aria-labelledby="alerts-heading">
				<h2 id="alerts-heading" className="heading-md mb-2">Alerts</h2>
				<p className="text-sm text-secondary mb-6">
					Checked after every scan, including scheduled rescans. Compared with the previous completed scan of the same site.
				</p>
				<AlertsPanel
					initialChannels={(channelsRes.data ?? []) as AlertChannelRecord[]}
					sites={sitesRes.data ?? []}
					webhooksAllowed={apiAllowed}
				/>
			</section>

			<section className="mb-12" aria-labelledby="keys-heading">
				<h2 id="keys-heading" className="heading-md mb-2">API keys</h2>
				<p className="text-sm text-secondary mb-6">
					Use a key as <code className="font-mono">Authorization: Bearer aeo_live_…</code> with the REST API at{" "}
					<code className="font-mono">/api/v1</code>, or set it as <code className="font-mono">AEORANK_API_KEY</code> for the MCP server.{" "}
					<a className="ilink" href="https://docs.aeorank.dev/api/">API docs</a>
				</p>
				<ApiKeysPanel initialKeys={(keysRes.data ?? []) as ApiKeyRecord[]} allowed={apiAllowed} />
			</section>
		</div>
	);
}
