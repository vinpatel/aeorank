import * as cheerio from "cheerio";
import { MAX_LINKS_PER_PAGE } from "../constants.js";
import type { Heading, PageLink, ScannedPage } from "../types.js";
import { detectPlatformFromHtml } from "./platform.js";

const MAX_BODY_TEXT_LENGTH = 50_000;

/** Parse an HTML string into a ScannedPage */
export function parsePage(
	url: string,
	html: string,
	baseUrl: string,
	headers?: Record<string, string>,
): ScannedPage {
	const $ = cheerio.load(html);

	const title = $("title").first().text().trim();
	const metaDescription = $('meta[name="description"]').attr("content")?.trim() ?? "";
	const canonical = $('link[rel="canonical"]').attr("href") ?? null;
	const robotsMeta = $('meta[name="robots"]').attr("content") ?? null;
	const language = $("html").attr("lang") ?? null;

	// Extract headings
	const headings: Heading[] = [];
	$("h1, h2, h3, h4, h5, h6").each((_, el) => {
		const $el = $(el);
		headings.push({
			level: Number.parseInt(el.tagName[1]),
			text: $el.text().trim(),
			id: $el.attr("id") ?? null,
		});
	});

	// Extract schema.org JSON-LD
	const schemaOrg: object[] = [];
	$('script[type="application/ld+json"]').each((_, el) => {
		try {
			const content = $(el).html();
			if (content) {
				schemaOrg.push(JSON.parse(content));
			}
		} catch {
			// Ignore malformed JSON-LD
		}
	});

	// Extract links
	const links: PageLink[] = [];
	const baseOrigin = new URL(baseUrl).origin;
	$("a[href]").each((_, el) => {
		if (links.length >= MAX_LINKS_PER_PAGE) return false;
		const href = $(el).attr("href");
		if (!href) return;

		try {
			const resolved = new URL(href, baseUrl).toString();
			links.push({
				href: resolved,
				text: $(el).text().trim(),
				internal: resolved.startsWith(baseOrigin),
			});
		} catch {
			// Skip invalid URLs
		}
	});

	// Extract RSS/Atom feed links (BEFORE DOM mutation)
	const rssFeeds: { href: string; type: string }[] = [];
	$('link[type="application/rss+xml"], link[type="application/atom+xml"]').each((_, el) => {
		const href = $(el).attr("href");
		const type = $(el).attr("type") || "";
		if (href) rssFeeds.push({ href, type });
	});

	// Count <time> elements with datetime attribute (BEFORE DOM mutation)
	const timeElementCount = $("time[datetime]").length;

	// Extract paragraphs BEFORE removing nav/footer/header (which mutates DOM)
	const paragraphs = extractParagraphs($);
	const sentences = extractSentences(paragraphs);
	const contentHash = hashText(paragraphs.join("\n"));

	// Extract question headings, table count, list count (BEFORE DOM mutation)
	const questionHeadings = extractQuestionHeadings(headings);
	const tableCount = countTables($);
	const listCount = countLists($);

	// Extract semantic HTML5 elements (BEFORE DOM mutation)
	const semanticElements = {
		main: $("main").length,
		article: $("article").length,
		nav: $("nav").length,
		aside: $("aside").length,
		section: $("section").length,
		header: $("header").length,
		footer: $("footer").length,
	};
	const ariaRoleCount = $("[role]").length;
	const figureCount = $("figure").filter((_, el) => $(el).find("figcaption").length > 0).length;
	const imgCount = $("img").length;
	const imgsWithAlt = $("img[alt]").filter(
		(_, el) => ($(el).attr("alt") || "").trim().length > 0,
	).length;
	const avgSentenceLengthRaw =
		sentences.length > 0
			? sentences.reduce((sum, s) => sum + s.split(/\s+/).length, 0) / sentences.length
			: 0;
	const avgSentenceLength = Math.round(avgSentenceLengthRaw * 10) / 10;

	// Extract body text
	// Remove script, style, nav, and footer for cleaner text
	$("script, style, nav, footer, header").remove();
	let bodyText = $("body").text().replace(/\s+/g, " ").trim();
	if (bodyText.length > MAX_BODY_TEXT_LENGTH) {
		bodyText = bodyText.slice(0, MAX_BODY_TEXT_LENGTH);
	}

	const wordCount = bodyText ? bodyText.split(/\s+/).length : 0;

	// Detect author
	const authorName = detectAuthor($, schemaOrg);

	// Detect date published / modified (JSON-LD, meta, <time>, HTTP Last-Modified)
	const hasDatePublished = detectDatePublished($, schemaOrg, headers);
	const platformHint = detectPlatformFromHtml(html);

	return {
		url,
		title,
		metaDescription,
		headings,
		bodyText,
		schemaOrg,
		links,
		canonical,
		robotsMeta,
		language,
		wordCount,
		hasDatePublished,
		authorName,
		paragraphs,
		sentences,
		contentHash,
		questionHeadings,
		tableCount,
		listCount,
		semanticElements,
		ariaRoleCount,
		figureCount,
		imgCount,
		imgsWithAlt,
		avgSentenceLength,
		rssFeeds,
		timeElementCount,
		platformHint,
	};
}

const QUESTION_WORD_REGEX = /^(What|How|Why|When|Where|Who|Is|Are|Do|Does|Did|Can|Could|Should)\b/i;

function extractQuestionHeadings(
	headings: { text: string; level: number; id: string | null }[],
): { text: string; level: number }[] {
	return headings
		.filter((h) => QUESTION_WORD_REGEX.test(h.text) || h.text.includes("?"))
		.map((h) => ({ text: h.text, level: h.level }));
}

function countTables($: cheerio.CheerioAPI): number {
	return $("table").filter((_, el) => $(el).find("th, thead").length > 0).length;
}

function countLists($: cheerio.CheerioAPI): number {
	return $("ol, ul").filter((_, el) => $(el).children("li").length >= 2).length;
}

function extractParagraphs($: cheerio.CheerioAPI): string[] {
	const paras: string[] = [];
	$("p").each((_, el) => {
		const text = $(el).text().trim();
		if (text.length >= 20) paras.push(text);
	});
	return paras;
}

function extractSentences(paragraphs: string[]): string[] {
	const sentences: string[] = [];
	for (const para of paragraphs) {
		const parts = para.split(/(?<=[.!?])\s+/);
		for (const s of parts) {
			const trimmed = s.trim();
			if (trimmed.length >= 10) sentences.push(trimmed);
		}
	}
	return sentences;
}

function hashText(text: string): string {
	const normalized = text.toLowerCase().replace(/\s+/g, " ").trim();
	let hash = 5381;
	for (let i = 0; i < normalized.length; i++) {
		hash = ((hash << 5) + hash + normalized.charCodeAt(i)) & 0xffffffff;
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}

function detectAuthor($: cheerio.CheerioAPI, schemaOrg: object[]): string | null {
	// Check meta author
	const metaAuthor = $('meta[name="author"]').attr("content")?.trim();
	if (metaAuthor) return metaAuthor;

	// Check JSON-LD for Person/Author
	for (const schema of schemaOrg) {
		const s = schema as Record<string, unknown>;
		if (s["@type"] === "Person" && typeof s.name === "string") return s.name;
		if (typeof s.author === "object" && s.author !== null) {
			const author = s.author as Record<string, unknown>;
			if (typeof author.name === "string") return author.name;
		}
	}

	// Check common byline selectors
	const bylineSelectors = [".author", ".byline", '[rel="author"]', '[itemprop="author"]'];
	for (const selector of bylineSelectors) {
		const text = $(selector).first().text().trim();
		if (text) return text;
	}

	return null;
}

function schemaHasMachineDate(schema: object): boolean {
	const s = schema as Record<string, unknown>;
	if (s.datePublished || s.dateModified) return true;
	if (Array.isArray(s["@graph"])) {
		for (const item of s["@graph"] as Record<string, unknown>[]) {
			if (item.datePublished || item.dateModified) return true;
		}
	}
	return false;
}

function headerHasLastModified(headers?: Record<string, string>): boolean {
	if (!headers) return false;
	const raw =
		headers["last-modified"] ??
		headers["Last-Modified"] ??
		Object.entries(headers).find(([k]) => k.toLowerCase() === "last-modified")?.[1];
	if (!raw) return false;
	return !Number.isNaN(Date.parse(raw));
}

function detectDatePublished(
	$: cheerio.CheerioAPI,
	schemaOrg: object[],
	headers?: Record<string, string>,
): boolean {
	if ($('meta[property="article:published_time"]').attr("content")) return true;
	if ($('meta[property="article:modified_time"]').attr("content")) return true;
	if ($('meta[name="date"]').attr("content")) return true;
	if ($('meta[name="last-modified"]').attr("content")) return true;
	if ($('meta[property="og:updated_time"]').attr("content")) return true;
	if ($('meta[itemprop="datePublished"]').attr("content")) return true;
	if ($('meta[itemprop="dateModified"]').attr("content")) return true;

	for (const schema of schemaOrg) {
		if (schemaHasMachineDate(schema)) return true;
	}

	// Visible <time> (with or without datetime) and HTTP Last-Modified
	if ($("time[datetime]").length > 0) return true;
	if ($("time").length > 0) return true;
	if (headerHasLastModified(headers)) return true;

	return false;
}
