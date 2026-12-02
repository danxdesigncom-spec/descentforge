import { json, readJson, treeRoute } from "@/server/http";
import { changeSettings, getSettings } from "@/server/service";

export const GET = treeRoute(async ({ tree, viewer }) => json(await getSettings(tree, viewer)));
export const POST = treeRoute(async ({ req, tree, viewer }) => json(await changeSettings(tree, viewer, await readJson(req))));
