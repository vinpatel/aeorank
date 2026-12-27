import { defineConfig } from "tsup";

export default defineConfig([
	{
		entry: ["src/index.ts"],
		format: ["esm"],
		dts: true,
		clean: true,
		sourcemap: true,
	},
	{
		// A standalone server for self-hosting and the VOLENT end-to-end test. It
		// bundles @aeorank/core so it runs with only `node` installed.
		entry: { serve: "src/serve.ts" },
		format: ["esm"],
		target: "node20",
		splitting: false,
		noExternal: [/^(?!playwright)/],
		external: ["playwright", "playwright-core"],
		banner: {
			js: '#!/usr/bin/env node\nimport{createRequire as __createRequire}from"module";const require=__createRequire(import.meta.url);',
		},
	},
]);
