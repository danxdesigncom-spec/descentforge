import { NextResponse } from "next/server";
import { safeNext, supabaseAuthClient } from "@/server/auth";
import { getStore } from "@/server/store";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  let next = safeNext(url.searchParams.get("next"), "");
  if (code) {
    const sb = await supabaseAuthClient();
    const { data, error } = await sb.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL("/signin?error=link", url.origin));
    if (!next && data.user) {
      const trees = await getStore().memberTrees(data.user.id);
      next = trees.length === 1 ? `/t/${trees[0]!.tree.slug}` : "/";
    }
  }
  return NextResponse.redirect(new URL(next || "/", url.origin));
}
