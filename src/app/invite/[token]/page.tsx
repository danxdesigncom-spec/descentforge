import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { HttpError, currentUser } from "@/server/auth";
import { acceptInvite } from "@/server/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join as an editor", robots: { index: false } };

export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await currentUser();
  if (!user) redirect(`/signin?next=${encodeURIComponent(`/invite/${token}`)}`);
  let message: string;
  try {
    const tree = await acceptInvite(token, user);
    redirect(`/t/${tree.slug}`);
  } catch (e) {
    if (!(e instanceof HttpError)) throw e;
    message = e.message;
  }
  return (
    <div className="shell">
      <header className="topbar">
        <Logo />
      </header>
      <main className="page page-narrow stack">
        <h1 className="heading-1">Invite</h1>
        <p>{message}</p>
        <Link className="btn" href="/">Go home</Link>
      </main>
    </div>
  );
}
