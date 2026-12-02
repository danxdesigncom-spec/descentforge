import { z } from "zod";
import { json, readJson, treeRoute } from "@/server/http";
import { setSelf } from "@/server/service";

export const POST = treeRoute(async ({ req, tree, viewer }) => {
  const { personId } = z.object({ personId: z.string().uuid().nullable() }).parse(await readJson(req));
  await setSelf(tree, viewer!, personId);
  return json({ ok: true });
});
