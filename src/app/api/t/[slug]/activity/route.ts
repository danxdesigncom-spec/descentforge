import { z } from "zod";
import { json, readJson, treeRoute } from "@/server/http";
import { listActivity, undoActivity } from "@/server/service";

export const GET = treeRoute(async ({ tree, viewer }) => json({ activity: await listActivity(tree, viewer) }));
export const POST = treeRoute(async ({ req, tree, viewer }) => {
  const { undo } = z.object({ undo: z.number().int().positive() }).parse(await readJson(req));
  await undoActivity(tree, viewer, undo);
  return json({ ok: true });
});
