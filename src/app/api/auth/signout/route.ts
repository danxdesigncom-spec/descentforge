import { cookies } from "next/headers";
import { LOCAL_USER_COOKIE, assertSameOrigin, supabaseAuthClient } from "@/server/auth";
import { config } from "@/server/config";
import { errorResponse, json } from "@/server/http";

export async function POST(req: Request) {
  try {
    await assertSameOrigin(req);
    if (config.isPreview()) (await cookies()).delete(LOCAL_USER_COOKIE);
    else await (await supabaseAuthClient()).auth.signOut();
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
