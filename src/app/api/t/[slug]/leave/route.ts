import { cookies } from "next/headers";
import { guestCookieName } from "@/server/auth";
import { json, treeRoute } from "@/server/http";
import { getStore } from "@/server/store";

/** "Leave this tree" for a code viewer on a shared device. */
export const POST = treeRoute(async ({ tree, viewer }) => {
  if (viewer?.kind === "guest") await getStore().updateGuestSession(viewer.session.id, { revokedAt: new Date().toISOString() });
  (await cookies()).delete(guestCookieName(tree.id));
  return json({ ok: true });
});
