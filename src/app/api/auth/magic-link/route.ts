import { z } from "zod";
import { assertSameOrigin, safeNext, supabaseAuthClient } from "@/server/auth";
import { config } from "@/server/config";
import { errorResponse, json, readJson } from "@/server/http";

/** Email magic link. Sign-in is invite-only: unknown emails get no account. */
export async function POST(req: Request) {
  try {
    await assertSameOrigin(req);
    if (config.isPreview()) return json({ error: "Email sign-in needs Supabase. Use a preview account below." }, { status: 400 });
    const { email, next } = z.object({ email: z.string().trim().email("That email doesn't look right"), next: z.string().optional() }).parse(await readJson(req));
    const origin = new URL(req.url).origin;
    const sb = await supabaseAuthClient();
    await sb.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(safeNext(next))}` },
    });
    // Same answer whether or not the email has an account.
    return json({ ok: true, message: "If that email belongs to this tree's Owner or an Editor, a sign-in link is on its way." });
  } catch (e) {
    return errorResponse(e);
  }
}
