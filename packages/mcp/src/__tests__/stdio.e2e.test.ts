import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.resolve(here, "../../dist/index.js");

// Runs against the built server (pnpm build first). Skipped if dist is absent.
describe.skipIf(!existsSync(bin))("aeorank-mcp over stdio", () => {
	async function connect(env: Record<string, string> = {}) {
		const transport = new StdioClientTransport({
			command: process.execPath,
			args: [bin],
			env: { PATH: process.env.PATH ?? "", ...env },
			stderr: "ignore",
		});
		const client = new Client({ name: "test", version: "0.0.0" });
		await client.connect(transport);
		return client;
	}

	it("lists the local tools and answers explain_dimension", async () => {
		const client = await connect();
		try {
			const { tools } = await client.listTools();
			expect(tools.map((t) => t.name).sort()).toEqual(
				["check_ai_crawlers", "explain_dimension", "generate_files", "get_fixes", "scan_site"].sort(),
			);
			const res = await client.callTool({ name: "explain_dimension", arguments: { id: "llms-txt" } });
			const text = (res.content as { type: string; text: string }[])[0].text;
			expect(JSON.parse(text)).toMatchObject({ id: "llms-txt", name: "llms.txt Presence" });
		} finally {
			await client.close();
		}
	}, 20_000);

	it("adds account tools when AEORANK_API_KEY is set", async () => {
		const client = await connect({ AEORANK_API_KEY: "aeo_live_test" });
		try {
			const names = (await client.listTools()).tools.map((t) => t.name);
			expect(names).toEqual(expect.arrayContaining(["list_sites", "get_site_history", "start_cloud_scan", "get_cloud_scan"]));
		} finally {
			await client.close();
		}
	}, 20_000);
});
