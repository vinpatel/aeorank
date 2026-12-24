import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { SignOutButton } from "@clerk/nextjs";
import { AeorankMark } from "@/components/AeorankMark";
import { PlanBadge } from "@/components/PlanBadge";
import { getCurrentPlan } from "@/lib/plan";

export default async function DashboardLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	// protect() sends unauthenticated users to Clerk sign-in and preserves
	// the return URL (including ?plan=pro|agency on /upgrade).
	await auth.protect();

	const currentPlan = await getCurrentPlan();

	return (
		<div className="flex" style={{ minHeight: "100vh", background: "var(--bg)" }}>
			{/* Mobile header */}
			<div className="mobile-header">
				<Link href="/dashboard" className="mobile-header-logo" aria-label="AEOrank home">
					<AeorankMark size={24} />
					<span className="mobile-header-logo-text">AEOrank</span>
					<span className="brand-ver">app</span>
				</Link>
				<div className="mobile-header-nav">
					<Link href="/dashboard" className="mobile-nav-link">Dashboard</Link>
					<Link href="/settings" className="mobile-nav-link">Settings</Link>
					<Link href="/upgrade" className="mobile-nav-link">Upgrade</Link>
				</div>
			</div>

			{/* Desktop sidebar */}
			<nav className="sidebar sidebar-desktop">
				<Link href="/dashboard" className="sidebar-logo" aria-label="AEOrank home">
					<AeorankMark size={28} />
					<span className="sidebar-logo-text">AEOrank</span>
					<span className="brand-ver">app</span>
				</Link>

				<div className="sidebar-nav">
					<Link href="/dashboard" className="sidebar-link sidebar-link-active">
						<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
							<rect x="3" y="3" width="7" height="7" rx="1.5"/>
							<rect x="14" y="3" width="7" height="7" rx="1.5"/>
							<rect x="3" y="14" width="7" height="7" rx="1.5"/>
							<rect x="14" y="14" width="7" height="7" rx="1.5"/>
						</svg>
						Dashboard
					</Link>
					<Link href="/settings" className="sidebar-link">
						<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
							<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
							<path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
						</svg>
						Alerts &amp; API
					</Link>
					<Link href="/upgrade" className="sidebar-link">
						<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
							<path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z"/>
						</svg>
						Upgrade
					</Link>
				</div>

				<div className="sidebar-footer">
					<PlanBadge plan={currentPlan} />
					<SignOutButton redirectUrl="https://aeorank.dev">
						<button type="button" className="sidebar-signout">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
								<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
								<polyline points="16 17 21 12 16 7" />
								<line x1="21" y1="12" x2="9" y2="12" />
							</svg>
							Sign out
						</button>
					</SignOutButton>
				</div>
			</nav>

			<main className="main-content">
				{children}
			</main>
		</div>
	);
}
