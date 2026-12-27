import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { POSTAL_ADDRESS_TODO, SELLER_ENTITY, SELLER_POSTAL_ADDRESS } from "../lib/cta";
import { AGENT_FIX_OFFER, AGENT_FIX_OFFERS, AGENT_FIX_PRICING } from "../lib/offer";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const README = fileURLToPath(new URL("../../../../README.md", import.meta.url));

function sourceFiles(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) {
			if (name === "__tests__") continue;
			out.push(...sourceFiles(full));
		} else if (/\.(astro|ts|tsx|md|mdx)$/.test(name)) {
			out.push(full);
		}
	}
	return out;
}

const files = [...sourceFiles(SRC), README];

describe("agent-run fixes price switch", () => {
	it("defaults to $29/mo until Vin picks a price", () => {
		expect(AGENT_FIX_PRICING).toBe("monthly");
		expect(AGENT_FIX_OFFER.label).toBe("$29/mo");
	});

	it("offers exactly the two candidate prices", () => {
		expect(AGENT_FIX_OFFERS.monthly).toMatchObject({ price: "$29", unit: "/mo", label: "$29/mo" });
		expect(AGENT_FIX_OFFERS["one-time"]).toMatchObject({
			price: "$99",
			unit: " one-time",
			label: "$99 one-time",
		});
		for (const offer of Object.values(AGENT_FIX_OFFERS)) {
			expect(offer.includes.length).toBeGreaterThan(0);
			expect(offer.refund.length).toBeGreaterThan(0);
		}
	});

	it("no page hardcodes an agent-fix price (all read AGENT_FIX_OFFER)", () => {
		for (const file of files) {
			if (file.endsWith(join("lib", "offer.ts"))) continue;
			const text = readFileSync(file, "utf8");
			expect(text, relative(SRC, file)).not.toMatch(/\$99 one-time/i);
		}
	});
});

describe("marketing copy rules", () => {
	const banned: [string, RegExp][] = [
		["best", /\bbest\b/i],
		["better than", /\bbetter than\b/i],
		["fully autonomous", /\bfully[\s-]+autonomous\b/i],
		["experimental (dev)", /experimental\s*\(dev\)/i],
	];
	for (const [name, re] of banned) {
		it(`never says "${name}"`, () => {
			for (const file of files) {
				expect(readFileSync(file, "utf8"), relative(SRC, file)).not.toMatch(re);
			}
		});
	}
});

describe("seller details", () => {
	it("names Mindtrades as the seller", () => {
		expect(SELLER_ENTITY).toMatch(/^Mindtrades\b/);
	});

	it("shows a real address or the visible TODO marker, never an empty one", () => {
		if (SELLER_POSTAL_ADDRESS === null) {
			expect(POSTAL_ADDRESS_TODO).toMatch(/TODO/);
		} else {
			expect(SELLER_POSTAL_ADDRESS.trim().length).toBeGreaterThan(10);
		}
	});
});
