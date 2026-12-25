import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { compareCommand } from "./commands/compare.js";
import { initCommand } from "./commands/init.js";
import { scanCommand } from "./commands/scan.js";
import { getCliVersion } from "./version.js";

export function createCliProgram(): Command {
	const program = new Command();

	program
		.name("aeorank")
		.description(
			"AEO (AI Engine Optimization) scanner and scorer. Pass a URL to scan it (aeorank https://example.com).",
		)
		.version(getCliVersion());

	program.addCommand(scanCommand, { isDefault: true });
	program.addCommand(initCommand);
	program.addCommand(compareCommand);

	return program;
}

export const program = createCliProgram();

/**
 * True when this file is the process entry point. npx, `npm i -g` and
 * node_modules/.bin all start the CLI through a symlink, so argv[1] is the
 * link path while import.meta.url is the real file: compare real paths.
 */
export function isEntryPoint(entry: string | undefined, moduleUrl: string): boolean {
	if (!entry) return false;
	try {
		return realpathSync(entry) === realpathSync(fileURLToPath(moduleUrl));
	} catch {
		return false;
	}
}

function invokedAsCli(): boolean {
	return isEntryPoint(process.argv[1], import.meta.url);
}

if (invokedAsCli()) {
	program.parse(process.argv);
}
