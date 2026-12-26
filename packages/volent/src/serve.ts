/**
 * Standalone server for AEOrank's VOLENT endpoints (self-hosting, and the
 * VOLENT end-to-end test). Same handler as the Next.js route.
 *
 *   AEORANK_VOLENT_ENABLED=1 AEORANK_VOLENT_TOKEN=... AEORANK_VOLENT_DIGEST_TOKEN=... \
 *   AEORANK_VOLENT_SITES='[...]' AEORANK_VOLENT_STORE=state.json node dist/serve.js --port 4078
 *
 * Plain HTTP on 127.0.0.1 only: put TLS in front (the e2e uses proofrig).
 */
import { createServer } from "node:http";
import { handlerFromEnv } from "./index.js";

const portArg = process.argv.indexOf("--port");
const port = Number(portArg > 0 ? process.argv[portArg + 1] : (process.env.PORT ?? 4078));
const handle = handlerFromEnv();

createServer(async (req, res) => {
	try {
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const c of req) {
			size += (c as Buffer).length;
			if (size > 256 * 1024) {
				res.writeHead(413).end();
				return;
			}
			chunks.push(c as Buffer);
		}
		const headers = new Headers();
		for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
		const method = req.method ?? "GET";
		const request = new Request(`http://${req.headers.host ?? "localhost"}${req.url ?? "/"}`, {
			method,
			headers,
			body: method === "GET" || method === "HEAD" ? undefined : Buffer.concat(chunks),
		});
		const response = await handle(request);
		res.writeHead(response.status, Object.fromEntries(response.headers));
		res.end(Buffer.from(await response.arrayBuffer()));
	} catch (e) {
		console.error("volent serve: request failed", e);
		if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
		res.end('{"error":"internal"}');
	}
}).listen(port, "127.0.0.1", () =>
	console.log(
		`aeorank volent endpoints on http://127.0.0.1:${port} (enabled=${process.env.AEORANK_VOLENT_ENABLED === "1"})`,
	),
);
