import { cookies } from "next/headers";
import { z } from "zod";
import { LOCAL_USER_COOKIE, assertSameOrigin } from "@/server/auth";
import { config } from "@/server/config";
import { sign } from "@/server/crypto";
import { errorResponse, json, readJson } from "@/server/http";
import { getStore } from "@/server/store";
import { LOCAL_USERS } from "@/server/store/local";

/** Preview-only sign-in: pick a sample Owner/Editor. Disabled with Supabase. */
export async function POST(req: Request) {
  try {
    await assertSameOrigin(req);
    if (!config.isPreview()) return json({ error: "Not available" }, { status: 404 });
    const { userId } = z.object({ userId: z.string() }).parse(await readJson(req));
    const user = LOCAL_USERS.find((u) => u.id === userId);
    if (!user) return json({ error: "Unknown preview user" }, { status: 400 });
    (await cookies()).set(LOCAL_USER_COOKIE, sign(user.id), { httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production", maxAge: 7 * 86400 });
    const trees = await getStore().memberTrees(user.id);
    return json({ ok: true, next: trees[0] ? `/t/${trees[0].tree.slug}` : "/" });
  } catch (e) {
    return errorResponse(e);
  }
}
