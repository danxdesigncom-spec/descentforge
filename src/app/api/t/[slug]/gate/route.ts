import { cookies } from "next/headers";
import { z } from "zod";
import { DEVICE_COOKIE, clientIp, guestCookieName } from "@/server/auth";
import { json, readJson, treeRoute } from "@/server/http";
import { enterGate } from "@/server/service";

const body = z.object({ code: z.string().max(64), botToken: z.string().max(4096).optional() });

export const POST = treeRoute(
  async ({ req, tree }) => {
    const { code, botToken } = body.parse(await readJson(req));
    const jar = await cookies();
    const deviceId = jar.get(DEVICE_COOKIE)?.value;
    if (!deviceId) return json({ error: "Reload the page and try again" }, { status: 400 });
    const result = await enterGate(tree, { code, deviceId, ip: await clientIp(), botToken });
    if (!result.ok) {
      const { status, ok: _ok, ...rest } = result;
      return json(rest, { status });
    }
    jar.set(guestCookieName(tree.id), result.token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      ...(result.maxAgeSeconds ? { maxAge: result.maxAgeSeconds } : {}),
    });
    return json({ ok: true });
  },
  { allowGate: true },
);
