import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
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
const MAX_REDIRECTS = 5;
const RETRY_CODES = new Set([429, 503]);
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

class BlockedUrlError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "BlockedUrlError";
	}
}

/**
 * SSRF defense. `new URL` normalizes decimal, octal, and hex IPv4 (and
 * IPv4-mapped IPv6) before this check. DNS is checked when a lookup succeeds.
 * A name can still rebind to a private address after the lookup and before
 * the connection; this does not pin the resolved address.
 */
export function assertFetchableUrl(rawUrl: string, allowPrivate: boolean): string {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new BlockedUrlError(`Invalid URL: ${rawUrl}`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new BlockedUrlError(`Unsupported protocol: ${parsed.protocol}`);
	}
	if (!allowPrivate && isBlockedHost(parsed.hostname)) {
		throw new BlockedUrlError(`Private/loopback addresses are not allowed: ${parsed.hostname}`);
	}
	return parsed.toString();
}

function isBlockedHost(hostname: string): boolean {
	const raw = hostname.trim().toLowerCase().replace(/\.$/, "");
	if (raw === "localhost" || raw.endsWith(".localhost")) return true;
	const host = raw.startsWith("[") && raw.endsWith("]") ? raw.slice(1, -1) : raw;
	if (host.includes(":")) return isBlockedIPv6(host);
	const v4 = ipv4ToInt(host);
	return v4 !== null && isBlockedIPv4(v4);
}

function ipv4ToInt(host: string): number | null {
	const parts = host.split(".");
	if (parts.length !== 4) return null;
	const nums = parts.map((part) => {
		if (!/^\d{1,3}$/.test(part)) return Number.NaN;
		return Number(part);
	});
	if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
	return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
}

function isBlockedIPv4(ip: number): boolean {
	const inCidr = (base: number, bits: number) => {
		const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
		return (ip & mask) === (base & mask);
	};
	return (
		inCidr(0, 8) ||
		inCidr(0x0a000000, 8) ||
		inCidr(0x64400000, 10) ||
		inCidr(0x7f000000, 8) ||
		inCidr(0xa9fe0000, 16) ||
		inCidr(0xac100000, 12) ||
		inCidr(0xc0a80000, 16)
	);
}

function isBlockedIPv6(host: string): boolean {
	const groups = expandIPv6(host);
	if (!groups) return true;
	if (groups.every((g, i) => g === 0 || (i === 7 && g === 1))) return true;
	if (groups.every((g) => g === 0)) return true;
	if ((groups[0] & 0xfe00) === 0xfc00) return true;
	if ((groups[0] & 0xffc0) === 0xfe80) return true;
	const embedded = embeddedIPv4(groups);
	return embedded !== null && isBlockedIPv4(embedded);
}

/** IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96) addresses. */
function embeddedIPv4(groups: number[]): number | null {
	const headEmpty = groups.slice(0, 5).every((g) => g === 0);
	if (!headEmpty) return null;
	if (groups[5] === 0xffff || groups[5] === 0) {
		return ((groups[6] << 16) | groups[7]) >>> 0;
	}
	return null;
}

function expandIPv6(host: string): number[] | null {
	let body = host.toLowerCase();
	let v4: number | null = null;
	const lastColon = body.lastIndexOf(":");
	if (lastColon >= 0 && body.slice(lastColon + 1).includes(".")) {
		v4 = ipv4ToInt(body.slice(lastColon + 1));
		if (v4 === null) return null;
		body = body.slice(0, lastColon);
	}
	const halves = body.split("::");
	if (halves.length > 2) return null;
	const parseSide = (side: string) => {
		if (!side) return [] as number[];
		const parts = side.split(":");
		if (parts.some((part) => !/^[0-9a-f]{1,4}$/i.test(part))) return null;
		return parts.map((part) => Number.parseInt(part, 16));
	};
	const left = parseSide(halves[0] ?? "");
	const right = halves.length === 2 ? parseSide(halves[1] ?? "") : [];
	if (!left || !right) return null;
	const tail = v4 === null ? [] : [(v4 >>> 16) & 0xffff, v4 & 0xffff];
	const missing = 8 - left.length - right.length - tail.length;
	if (halves.length === 1) {
		if (missing !== 0) return null;
	} else if (missing < 1 && !(halves[0] === "" && halves[1] === "" && missing === 0)) {
		if (missing < 0) return null;
	}
	if (halves.length === 2 && missing < 0) return null;
	const zeros = halves.length === 2 ? Array<number>(Math.max(missing, 0)).fill(0) : [];
	const groups = [...left, ...zeros, ...right, ...tail];
	if (groups.length !== 8) return null;
	return groups;
}

async function assertResolvedPublic(hostname: string, allowPrivate: boolean): Promise<void> {
	if (allowPrivate) return;
	const bare =
		hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
	if (isIP(bare)) return;
	try {
		const records = await lookup(bare, { all: true, verbatim: true });
		for (const record of records) {
			if (isBlockedHost(record.address)) {
				throw new BlockedUrlError(`Private/loopback addresses are not allowed: ${record.address}`);
			}
		}
	} catch (error) {
		if (error instanceof BlockedUrlError) throw error;
		// Lookup failed. The literal check already ran. This does not stop a name
		// from rebinding to a private address after this lookup.
	}
}

function isAllowedProtocol(protocol: string): protocol is "http:" | "https:" {
	return protocol === "http:" || protocol === "https:";
}

/** True when the hostname is empty of userinfo tricks and not a blocked address. */
function isSafeHostname(hostname: string, allowPrivate: boolean): boolean {
	if (!hostname || hostname.includes("@") || hostname.includes("\\") || hostname.includes("/")) {
		return false;
	}
	if (allowPrivate) return true;
	return !isBlockedHost(hostname);
}

/**
 * Build a fetch URL from parts that have already passed the protocol allowlist
 * and the hostname guard. The returned string is not the caller's original URL.
 */
function buildValidatedUrl(
	protocol: "http:" | "https:",
	hostname: string,
	port: string,
	pathname: string,
	search: string,
): string {
	const host = hostname.startsWith("[") || !hostname.includes(":") ? hostname : `[${hostname}]`;
	const portSuffix = port ? `:${port}` : "";
	const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
	return `${protocol}//${host}${portSuffix}${path}${search}`;
}

/** Barrier checked immediately before fetch. True only for an http(s) URL with a safe host. */
function isSafePublicUrl(url: string, allowPrivate: boolean): boolean {
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return false;
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
	return isSafeHostname(parsed.hostname, allowPrivate);
}

/**
 * Validate `rawUrl` and return a newly constructed http(s) URL.
 * Null means the target is not safe to fetch.
 */
async function prepareUrl(rawUrl: string, allowPrivate: boolean): Promise<string | null> {
	let parsed: URL;
	try {
		parsed = new URL(rawUrl);
	} catch {
		return null;
	}
	const protocol = parsed.protocol;
	if (!isAllowedProtocol(protocol)) return null;
	const hostname = parsed.hostname;
	if (!isSafeHostname(hostname, allowPrivate)) return null;
	try {
		await assertResolvedPublic(hostname, allowPrivate);
	} catch (error) {
		if (error instanceof BlockedUrlError) return null;
		throw error;
	}
	return buildValidatedUrl(protocol, hostname, parsed.port, parsed.pathname, parsed.search);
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

async function fetchIfSafe(
	candidate: string,
	allowPrivate: boolean,
	init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<Response | "blocked"> {
	if (!isSafePublicUrl(candidate, allowPrivate)) return "blocked";
	const parsed = new URL(candidate);
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "blocked";
	const protocol = parsed.protocol === "https:" ? "https:" : "http:";
	if (!isSafeHostname(parsed.hostname, allowPrivate)) return "blocked";
	const safe = buildValidatedUrl(
		protocol,
		parsed.hostname,
		parsed.port,
		parsed.pathname,
		parsed.search,
	);
	if (!isSafePublicUrl(safe, allowPrivate)) return "blocked";
	return fetch(safe, { ...init, redirect: "manual" });
}

async function fetchChecked(
	startUrl: string,
	allowPrivate: boolean,
	init: { headers: Record<string, string>; signal: AbortSignal },
): Promise<Response | "blocked"> {
	const initial = await prepareUrl(startUrl, allowPrivate);
	if (initial === null) return "blocked";
	let current = initial;
	let response = await fetchIfSafe(current, allowPrivate, init);
	if (response === "blocked") return "blocked";
	for (let followed = 0; followed < MAX_REDIRECTS; followed++) {
		if (!REDIRECT_STATUSES.has(response.status)) return response;
		const location = response.headers.get("location");
		await response.body?.cancel().catch(() => {});
		if (!location) return response;
		const next = await prepareUrl(new URL(location, current).toString(), allowPrivate);
		if (next === null) return "blocked";
		current = next;
		response = await fetchIfSafe(current, allowPrivate, init);
		if (response === "blocked") return "blocked";
	}
	if (REDIRECT_STATUSES.has(response.status)) {
		await response.body?.cancel().catch(() => {});
		return "blocked";
	}
	return response;
}

/** Create a rate-limited fetcher function */
export function createFetcher(config: Partial<ScanConfig> = {}, crawlDelay = 0): FetcherFn {
	const mergedConfig = { ...DEFAULT_CONFIG, ...config };
	const limit = pLimit(mergedConfig.concurrency);

	const delay = Math.max(crawlDelay * 1000, 0);
	const allowPrivate = mergedConfig.allowPrivateHosts ?? false;

	return (url: string) =>
		limit(async () => {
			if (delay > 0) {
				await new Promise((resolve) => setTimeout(resolve, delay));
			}

			for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
				try {
					const start = performance.now();
					const outcome = await fetchChecked(url, allowPrivate, {
						headers: { "User-Agent": mergedConfig.userAgent },
						signal: AbortSignal.timeout(mergedConfig.timeout),
					});
					if (outcome === "blocked") {
						return { html: "", status: 0, headers: {}, responseTimeMs: 0 };
					}

					const responseTimeMs = Math.round(performance.now() - start);
					if (RETRY_CODES.has(outcome.status) && attempt < MAX_RETRIES) {
						await outcome.body?.cancel().catch(() => {});
						const backoff = 2 ** attempt * 1000;
						await new Promise((resolve) => setTimeout(resolve, backoff));
						continue;
					}

					const headers: Record<string, string> = {};
					outcome.headers.forEach((value, key) => {
						headers[key] = value;
					});
					const { text: html, truncated } = await readResponseBody(outcome, MAX_RESPONSE_BYTES);
					return { html, status: outcome.status, headers, responseTimeMs, truncated };
				} catch (error) {
					if (error instanceof BlockedUrlError) {
						return { html: "", status: 0, headers: {}, responseTimeMs: 0 };
					}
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
