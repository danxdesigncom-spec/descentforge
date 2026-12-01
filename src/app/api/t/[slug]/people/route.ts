import { json, readJson, treeRoute } from "@/server/http";
import { addPerson } from "@/server/service";

export const POST = treeRoute(async ({ req, tree, viewer }) => json({ person: await addPerson(tree, viewer, await readJson(req)) }, { status: 201 }));
