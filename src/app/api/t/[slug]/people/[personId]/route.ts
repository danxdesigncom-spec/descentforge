import { json, readJson, treeRoute } from "@/server/http";
import { deletePerson, updatePerson } from "@/server/service";

const personId = (req: Request) => new URL(req.url).pathname.split("/").filter(Boolean).at(-1)!;

export const PATCH = treeRoute(async ({ req, tree, viewer }) => json({ person: await updatePerson(tree, viewer, personId(req), await readJson(req)) }));
export const DELETE = treeRoute(async ({ req, tree, viewer }) => {
  const a = await deletePerson(tree, viewer, personId(req));
  return json({ ok: true, activityId: a.id });
});
