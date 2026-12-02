import { NextResponse } from "next/server";
import { safeNext, supabaseAuthClient } from "@/server/auth";
import { config } from "@/server/config";

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (config.isPreview()) return NextResponse.redirect(new URL("/signin?error=preview", url.origin));
  const next = safeNext(url.searchParams.get("next"));
  const sb = await supabaseAuthClient();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${url.origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error || !data.url) return NextResponse.redirect(new URL("/signin?error=google", url.origin));
  return NextResponse.redirect(data.url);
}
