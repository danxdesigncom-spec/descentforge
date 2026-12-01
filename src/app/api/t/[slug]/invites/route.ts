import { json, readJson, treeRoute } from "@/server/http";
import { createInvite } from "@/server/service";

export const POST = treeRoute(async ({ req, tree, viewer }) => json(await createInvite(tree, viewer, await readJson(req), new URL(req.url).origin), { status: 201 }));
