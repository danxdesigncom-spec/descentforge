import { json, treeRoute } from "@/server/http";
import { buildTreeView } from "@/server/service";

export const GET = treeRoute(async ({ tree, viewer }) => json(await buildTreeView(tree, viewer!)));
