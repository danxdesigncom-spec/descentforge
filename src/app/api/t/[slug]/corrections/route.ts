import { deviceId } from "@/server/auth";
import { json, readJson, treeRoute } from "@/server/http";
import { submitCorrection } from "@/server/service";

export const POST = treeRoute(async ({ req, tree, viewer }) => {
  await submitCorrection(tree, viewer!, await readJson(req), await deviceId());
  return json({ ok: true, message: "Sent for review" });
});
