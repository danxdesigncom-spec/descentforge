import { Logo } from "@/components/Logo";
import { SignInForm } from "@/components/SignInForm";
import { safeNext } from "@/server/auth";
import { config } from "@/server/config";
import { LOCAL_USERS } from "@/server/store/local";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  link: "That sign-in link expired or was already used. Send a new one.",
  google: "Google sign-in didn't work. Try again or use email.",
  preview: "Google sign-in needs Supabase. Use a preview account.",
};

export default async function SignIn({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="shell">
      <header className="topbar">
        <Logo />
      </header>
      <main className="page page-narrow">
        <h1 className="heading-1" style={{ marginBottom: 8 }}>Sign in</h1>
        <p className="muted" style={{ marginTop: 0 }}>For the tree&rsquo;s Owner and Editors. Relatives don&rsquo;t need an account: open the tree link and enter the family code.</p>
        <SignInForm
          next={safeNext(sp.next, "")}
          error={sp.error ? (ERRORS[sp.error] ?? null) : null}
          preview={config.isPreview()}
          previewUsers={config.isPreview() ? LOCAL_USERS.map(({ id, label, detail }) => ({ id, label, detail })) : []}
        />
      </main>
    </div>
  );
}
