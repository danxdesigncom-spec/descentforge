import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// Runs on every page and API request:
// 1. gives each browser a random device id (used for the Gate lockout and the
//    corrections rate limit),
// 2. refreshes the Supabase sign-in session when Supabase is configured,
// 3. adds security headers; tree pages are never indexed.

const DEVICE_COOKIE = "df_device";

function randomId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function middleware(req: NextRequest) {
  let res = NextResponse.next({ request: req });

  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const usingSupabase = process.env.DATA_BACKEND !== "local" && url && anon && process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (usingSupabase) {
    const sb = createServerClient(url!, anon!, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          for (const c of list) req.cookies.set(c.name, c.value);
          res = NextResponse.next({ request: req });
          for (const c of list) res.cookies.set(c.name, c.value, c.options);
        },
      },
    });
    await sb.auth.getUser();
  }

  if (!req.cookies.get(DEVICE_COOKIE)) {
    const id = randomId();
    req.cookies.set(DEVICE_COOKIE, id);
    res.cookies.set(DEVICE_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", secure: req.nextUrl.protocol === "https:", maxAge: 400 * 86400 });
  }

  const h = res.headers;
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "same-origin");
  h.set("X-Frame-Options", "DENY");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), interest-cohort=()");
  h.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self'",
      `connect-src 'self'${url ? ` ${url}` : ""}`,
      "frame-src https://challenges.cloudflare.com",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  );
  if (req.nextUrl.protocol === "https:") h.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  if (req.nextUrl.pathname.startsWith("/t/") || req.nextUrl.pathname.startsWith("/api/") || req.nextUrl.pathname.startsWith("/invite/")) {
    h.set("X-Robots-Tag", "noindex, nofollow");
  }
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|brand/|icon.svg|robots.txt).*)"],
};
