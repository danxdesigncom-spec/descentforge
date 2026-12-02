import { json, readJson, treeRoute } from "@/server/http";
import { changeRelationship } from "@/server/service";

export const POST = treeRoute(async ({ req, tree, viewer }) => {
  const a = await changeRelationship(tree, viewer, await readJson(req));
  return json({ ok: true, activityId: a?.id ?? null });
});
