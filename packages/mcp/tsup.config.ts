import { defineConfig } from "tsup";

export default defineConfig({
	entry: ["src/index.ts"],
	format: ["esm"],
	target: "node20",
	outDir: "dist",
	clean: true,
	splitting: false,
	banner: {
		js: '#!/usr/bin/env node\nimport{createRequire as __createRequire}from"module";const require=__createRequire(import.meta.url);',
	},
	// Bundle core so `npx @aeorank/mcp` works without a separate core install.
	noExternal: ["@aeorank/core"],
	external: ["playwright"],
});
