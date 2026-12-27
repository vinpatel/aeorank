import { handlerFromEnv } from "@aeorank/volent";

// AEOrank's endpoints for agents on a VOLENT volary (scan, fix drafts, digest).
// Off unless AEORANK_VOLENT_ENABLED=1: every path answers 404 until then.
// Auth is the bearer tokens in packages/volent/src/config.ts, not Clerk
// (public in proxy.ts). On Vercel set AEORANK_VOLENT_STORE=supabase: history
// is then the volent_state table (supabase/migrations/0003_volent_state.sql).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

let handler: ReturnType<typeof handlerFromEnv> | null = null;
const handle = (req: Request) => {
	handler ??= handlerFromEnv();
	return handler(req);
};

export const GET = handle;
export const POST = handle;
