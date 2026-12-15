import { pathToFileURL } from "node:url";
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

function invokedAsCli(): boolean {
	const entry = process.argv[1];
	if (!entry) return false;
	return import.meta.url === pathToFileURL(entry).href;
}

if (invokedAsCli()) {
	program.parse(process.argv);
}
