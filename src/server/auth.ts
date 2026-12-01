import "server-only";
import { cookies, headers } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { MemberRole, Tree } from "@/lib/types";
import { config } from "./config";
import { sha256Hex, unsign } from "./crypto";
import { getStore } from "./store";
import type { GuestSessionRow } from "./store/types";

export const DEVICE_COOKIE = "df_device";
export const LOCAL_USER_COOKIE = "df_local_user";
export const guestCookieName = (treeId: string) => `df_g_${treeId.replace(/-/g, "").slice(0, 12)}`;

export type Viewer =
  | { kind: "member"; userId: string; role: MemberRole; linkedPersonId: string | null; email: string | null }
  | { kind: "guest"; session: GuestSessionRow };

export async function supabaseAuthClient() {
  const jar = await cookies();
  return createServerClient(config.supabaseUrl(), config.supabaseAnonKey(), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (list) => {
        try {
          for (const c of list) jar.set(c.name, c.value, c.options);
        } catch {
          // Called from a Server Component: middleware refreshes the session.
        }
      },
    },
  });
}

/** The signed-in Owner/Editor account, if any (not tree-specific). */
export async function currentUser(): Promise<{ id: string; email: string | null } | null> {
  if (config.backend() === "local") {
    const jar = await cookies();
    const id = unsign(jar.get(LOCAL_USER_COOKIE)?.value);
    if (!id) return null;
    const { LOCAL_USERS } = await import("./store/local");
    const u = LOCAL_USERS.find((x) => x.id === id);
    return u ? { id: u.id, email: u.email } : null;
  }
  const sb = await supabaseAuthClient();
  const { data } = await sb.auth.getUser();
  return data.user ? { id: data.user.id, email: data.user.email ?? null } : null;
}

export async function deviceId() {
  const jar = await cookies();
  return jar.get(DEVICE_COOKIE)?.value ?? null;
}

export async function clientIp() {
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  const ip = fwd?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  return ip && /^[0-9a-fA-F:.]+$/.test(ip) ? ip : null;
}

/** Valid = not revoked, not expired, and issued for this tree. */
export function guestSessionValid(s: GuestSessionRow | null, treeId: string, now = new Date()) {
  if (!s || s.treeId !== treeId || s.revokedAt) return false;
  if (s.expiresAt && new Date(s.expiresAt) <= now) return false;
  return true;
}

/**
 * Who is looking at this tree. Members (Owner/Editor) win over a guest
 * session. Returns null when the visitor may only see the Gate.
 */
export async function resolveAccess(slug: string): Promise<{ tree: Tree | null; viewer: Viewer | null }> {
  const store = getStore();
  const tree = await store.getTreeBySlug(slug);
  if (!tree) return { tree: null, viewer: null };

  const user = await currentUser();
  if (user) {
    const m = await store.getMember(tree.id, user.id);
    if (m) return { tree, viewer: { kind: "member", userId: user.id, role: m.role, linkedPersonId: m.linkedPersonId, email: user.email } };
  }

  const jar = await cookies();
  const token = jar.get(guestCookieName(tree.id))?.value;
  if (token) {
    const s = await store.findGuestSession(sha256Hex(token));
    if (guestSessionValid(s, tree.id)) return { tree, viewer: { kind: "guest", session: s! } };
  }
  return { tree, viewer: null };
}

/** Same-origin check for every state-changing request (CSRF defence on top of SameSite=Lax). */
export async function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) throw new HttpError(403, "Cross-site request refused");
  try {
    if (new URL(origin).host !== host) throw new Error();
  } catch {
    throw new HttpError(403, "Cross-site request refused");
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

/** Only allow same-site relative redirects ("/t/abc"), never "//evil" or URLs. */
export function safeNext(next: string | null | undefined, fallback = "/") {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}
