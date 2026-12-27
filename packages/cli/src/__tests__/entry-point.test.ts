import { mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isEntryPoint } from "../index.js";

describe("isEntryPoint", () => {
	const dir = mkdtempSync(join(tmpdir(), "aeorank-entry-"));
	const real = join(dir, "index.js");
	writeFileSync(real, "");
	const link = join(dir, "aeorank-cli");
	symlinkSync(real, link);
	const url = pathToFileURL(real).href;

	it("matches when run directly", () => {
		expect(isEntryPoint(real, url)).toBe(true);
	});

	it("matches when run through a bin symlink (npx, npm i -g)", () => {
		expect(isEntryPoint(link, url)).toBe(true);
	});

	it("does not match another file or a missing argv[1]", () => {
		expect(isEntryPoint(join(dir, "other.js"), url)).toBe(false);
		expect(isEntryPoint(undefined, url)).toBe(false);
	});
});
