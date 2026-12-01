import "server-only";

// Local preview mode runs with no external services: data lives in a JSON
// file (.data/local-db.json) seeded with the Rodriguez family and a fictional
// demo family. It switches on automatically when Supabase isn't configured.

const env = (k: string) => process.env[k]?.trim() || undefined;

const LOCAL_SECRET = "descentforge-local-preview-only-not-for-production";

export const config = {
  backend(): "supabase" | "local" {
    const forced = env("DATA_BACKEND");
    if (forced === "local" || forced === "supabase") return forced;
    return env("SUPABASE_URL") && env("SUPABASE_SERVICE_ROLE_KEY") ? "supabase" : "local";
  },
  isPreview() {
    return this.backend() === "local";
  },
  supabaseUrl: () => env("SUPABASE_URL") ?? env("NEXT_PUBLIC_SUPABASE_URL")!,
  supabaseAnonKey: () => env("SUPABASE_ANON_KEY") ?? env("NEXT_PUBLIC_SUPABASE_ANON_KEY")!,
  supabaseServiceKey: () => env("SUPABASE_SERVICE_ROLE_KEY")!,
  familyCodeKey() {
    const v = env("FAMILY_CODE_KEY");
    if (v) return v;
    if (this.isPreview()) return LOCAL_SECRET;
    throw new Error("FAMILY_CODE_KEY is not set");
  },
  sessionSecret() {
    const v = env("SESSION_SECRET");
    if (v) return v;
    if (this.isPreview()) return LOCAL_SECRET;
    throw new Error("SESSION_SECRET is not set");
  },
  turnstileSiteKey: () => env("NEXT_PUBLIC_TURNSTILE_SITE_KEY"),
  turnstileSecret: () => env("TURNSTILE_SECRET_KEY"),
  /** Wrong codes allowed per device / per IP in 15 minutes (spec: 5 / 5). */
  gateDeviceLimit: () => Number(env("GATE_DEVICE_LIMIT") ?? 5),
  gateIpLimit: () => Number(env("GATE_IP_LIMIT") ?? 5),
  correctionsPerDay: () => Number(env("CORRECTIONS_PER_DAY") ?? 10),
  localDbPath: () => env("LOCAL_DB_PATH"),
};
