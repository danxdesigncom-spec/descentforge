import "server-only";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { HttpError, assertSameOrigin, resolveAccess, type Viewer } from "./auth";
import type { Tree } from "@/lib/types";

const NO_STORE = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" };

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return NextResponse.json(data, { status: init.status ?? 200, headers: { ...NO_STORE, ...init.headers } });
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return json({ error: e.message, ...e.extra }, { status: e.status });
  if (e instanceof ZodError) {
    const issue = e.issues[0];
    return json({ error: issue?.message ?? "Invalid request", field: issue?.path.join(".") }, { status: 400 });
  }
  console.error(e);
  return json({ error: "Something went wrong. Try again." }, { status: 500 });
}

type Ctx = { params: Promise<{ slug: string }> };

/**
 * Wraps a tree API route: resolves the tree and viewer, refuses cross-site
 * writes, and turns errors into JSON. `allowGate` routes run without access.
 */
export function treeRoute(
  fn: (args: { req: Request; tree: Tree; viewer: Viewer | null }) => Promise<Response>,
  opts: { allowGate?: boolean } = {},
) {
  return async (req: Request, ctx: Ctx) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") await assertSameOrigin(req);
      const { slug } = await ctx.params;
      const { tree, viewer } = await resolveAccess(slug);
      // Same answer for "no such tree" and "no access": the Gate shows nothing.
      if (!tree) return json({ error: "Not found" }, { status: 404 });
      if (!viewer && !opts.allowGate) return json({ error: "Enter the family code first" }, { status: 401 });
      return await fn({ req, tree, viewer });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 64_000) throw new HttpError(413, "Request too large");
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "Invalid JSON");
  }
}
