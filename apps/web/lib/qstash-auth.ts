import { Receiver } from "@upstash/qstash";
import { NextResponse } from "next/server";

export type QStashAuth = { ok: true } | { ok: false; response: NextResponse };

/**
 * Fail closed for QStash callbacks.
 * Missing signing keys are a server misconfiguration (500).
 * A missing, invalid, or unverifiable signature is rejected (401).
 * Logs never include key values.
 */
export async function authorizeQStashRequest(request: Request, body: string): Promise<QStashAuth> {
	const currentKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
	const nextKey = process.env.QSTASH_NEXT_SIGNING_KEY;
	if (!currentKey || !nextKey) {
		console.error(
			"QStash signing keys are not configured. Set QSTASH_CURRENT_SIGNING_KEY and QSTASH_NEXT_SIGNING_KEY.",
		);
		return {
			ok: false,
			response: NextResponse.json(
				{ error: "QStash signing keys are not configured" },
				{ status: 500 },
			),
		};
	}

	const signature = request.headers.get("upstash-signature");
	if (!signature) {
		return {
			ok: false,
			response: NextResponse.json({ error: "Invalid QStash signature" }, { status: 401 }),
		};
	}

	try {
		const receiver = new Receiver({
			currentSigningKey: currentKey,
			nextSigningKey: nextKey,
		});
		const isValid = await receiver.verify({ signature, body });
		if (!isValid) {
			console.error("QStash signature verification failed");
			return {
				ok: false,
				response: NextResponse.json({ error: "Invalid QStash signature" }, { status: 401 }),
			};
		}
	} catch (error) {
		const name = error instanceof Error ? error.name : "Error";
		console.error(`QStash signature verification failed (${name})`);
		return {
			ok: false,
			response: NextResponse.json({ error: "Invalid QStash signature" }, { status: 401 }),
		};
	}

	return { ok: true };
}
