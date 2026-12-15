import pLimit from "p-limit";
import { DEFAULT_CONFIG, MAX_RESPONSE_BYTES } from "../constants.js";
import type { ScanConfig } from "../types.js";

export interface FetchResult {
	html: string;
	status: number;
	headers: Record<string, string>;
	responseTimeMs: number;
	/** True when the body was longer than the byte cap and only the prefix was kept. */
	truncated?: boolean;
}

export type FetcherFn = (url: string) => Promise<FetchResult>;

const MAX_RETRIES = 3;
const RETRY_CODES = new Set([429, 503]);

// SSRF defense: validate URL before fetching. Only allow http/https, and
// (unless opted out) block requests to loopback / link-local / RFC1918
// address literals so a user-supplied URL can't be used to reach internal
// metadata services or intranet hosts.
const PRIVATE_HOSTNAME_RES: readonly RegExp[] = [
	/^localhost$/i,
	/\.localhost$/i,
	/^127\./,
	/^10\./,
	/^192\.168\./,
	/^172\.(1[6-9]|2\d|3[01])\./,
	/^169\.254\./,
	/^0\./,
	/^\[::1\]$/,
	/^\[::\]$/,
	/^\[fc[0-9a-f]{2}:/i,
	/^\[fd[0-9a-f]{2}:/i,
	/^\[fe[89ab][0-9a-f]:/i,
];

function assertFetchableUrl(rawUrl: string, allowPrivate: boolean): string {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`Invalid URL: ${rawUrl}`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error(`Unsupported protocol: ${parsed.protocol}`);
	}
	if (!allowPrivate) {
		const host = parsed.hostname.toLowerCase();
		for (const re of PRIVATE_HOSTNAME_RES) {
			if (re.test(host) || re.test(`[${host}]`)) {
				throw new Error(`Private/loopback addresses are not allowed: ${host}`);
			}
		}
	}
	return parsed.toString();
}

/**
 * Read a response body up to `maxBytes`. The rest of the stream is cancelled so a
 * multi-megabyte page or sitemap cannot be buffered whole.
 */
export async function readResponseBody(
	response: Response,
	maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
	const declared = Number(response.headers.get("content-length"));
	const declaredOver = Number.isFinite(declared) && declared > maxBytes;
	const reader = response.body?.getReader();
	if (!reader) {
		const text = await response.text();
		if (text.length <= maxBytes && !declaredOver) return { text, truncated: false };
		return { text: text.slice(0, maxBytes), truncated: true };
	}

	const chunks: Uint8Array[] = [];
	let received = 0;
	let truncated = declaredOver;
	try {
		while (received < maxBytes) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || value.byteLength === 0) continue;
			if (received + value.byteLength > maxBytes) {
				chunks.push(value.subarray(0, maxBytes - received));
				received = maxBytes;
				truncated = true;
				break;
			}
			chunks.push(value);
			received += value.byteLength;
		}
	} finally {
		await reader.cancel().catch(() => {});
	}

	const merged = new Uint8Array(received);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { text: new TextDecoder().decode(merged), truncated };
}

/** Resolve `fetcher(url)` or return null when it exceeds `timeoutMs`. */
export async function fetchWithin(
	fetcher: FetcherFn,
	url: string,
	timeoutMs: number,
): Promise<FetchResult | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			fetcher(url),
			new Promise<FetchResult>((_, reject) => {
				timer = setTimeout(() => reject(new Error("sitemap fetch timed out")), timeoutMs);
			}),
		]);
	} catch {
		return null;
	} finally {
		if (timer) clearTimeout(timer);
	}
}

/** Create a rate-limited fetcher function */
export function createFetcher(config: Partial<ScanConfig> = {}, crawlDelay = 0): FetcherFn {
	const mergedConfig = { ...DEFAULT_CONFIG, ...config };
	const limit = pLimit(mergedConfig.concurrency);

	const delay = Math.max(crawlDelay * 1000, 0);
	const allowPrivate = mergedConfig.allowPrivateHosts ?? false;

	return (url: string) =>
		limit(async () => {
			let safeUrl: string;
			try {
				safeUrl = assertFetchableUrl(url, allowPrivate);
			} catch {
				return { html: "", status: 0, headers: {}, responseTimeMs: 0 };
			}

			if (delay > 0) {
				await new Promise((resolve) => setTimeout(resolve, delay));
			}

			for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
				try {
					const start = performance.now();
					const response = await fetch(safeUrl, {
						headers: {
							"User-Agent": mergedConfig.userAgent,
						},
						signal: AbortSignal.timeout(mergedConfig.timeout),
						redirect: "follow",
					});

					const responseTimeMs = Math.round(performance.now() - start);

					if (RETRY_CODES.has(response.status) && attempt < MAX_RETRIES) {
						const backoff = 2 ** attempt * 1000;
						await new Promise((resolve) => setTimeout(resolve, backoff));
						continue;
					}

					const headers: Record<string, string> = {};
					response.headers.forEach((value, key) => {
						headers[key] = value;
					});
					const { text: html, truncated } = await readResponseBody(response, MAX_RESPONSE_BYTES);

					return { html, status: response.status, headers, responseTimeMs, truncated };
				} catch {
					if (attempt === MAX_RETRIES) {
						return { html: "", status: 0, headers: {}, responseTimeMs: 0 };
					}
					const backoff = 2 ** attempt * 1000;
					await new Promise((resolve) => setTimeout(resolve, backoff));
				}
			}

			return { html: "", status: 0, headers: {}, responseTimeMs: 0 };
		});
}
