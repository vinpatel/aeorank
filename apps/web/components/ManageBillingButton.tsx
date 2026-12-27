"use client";

import { createBillingPortalSession } from "@/app/(dashboard)/upgrade/actions";
import { useState } from "react";

interface ManageBillingButtonProps {
	label?: string;
	variant?: "primary" | "secondary";
}

/** Opens the Stripe customer portal (payment method, invoices, plan switch, cancel). */
export function ManageBillingButton({
	label = "Manage billing",
	variant = "secondary",
}: ManageBillingButtonProps) {
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function handleClick() {
		setIsLoading(true);
		setError(null);
		try {
			const result = await createBillingPortalSession();
			window.location.href = result.url;
		} catch (err) {
			setError(err instanceof Error ? err.message : "Failed to open billing portal");
			setIsLoading(false);
		}
	}

	return (
		<>
			<button
				type="button"
				onClick={handleClick}
				disabled={isLoading}
				className={`btn btn-${variant} w-full`}
			>
				{isLoading ? "Opening billing portal..." : label}
			</button>
			{error && (
				<p className="text-xs mt-4" style={{ color: "var(--red)" }}>
					{error}
				</p>
			)}
		</>
	);
}
