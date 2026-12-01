import { json, readJson, treeRoute } from "@/server/http";
import { listReview, reviewChange } from "@/server/service";

export const GET = treeRoute(async ({ tree, viewer }) => json(await listReview(tree, viewer)));
export const POST = treeRoute(async ({ req, tree, viewer }) => json(await reviewChange(tree, viewer, await readJson(req))));
