import Link from "next/link";
import { Logo } from "@/components/Logo";
import { currentUser } from "@/server/auth";
import { config } from "@/server/config";
import { getStore } from "@/server/store";
import { previewFamilyCode } from "@/server/service";
import { SignOutButton } from "@/components/SignOutButton";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await currentUser();
  const store = getStore();
  const mine = user ? await store.memberTrees(user.id) : [];
  const preview = config.isPreview();
  const trees = preview ? await Promise.all((await store.listTrees()).map(async (t) => ({ ...t, code: await previewFamilyCode(t.id) }))) : [];

  return (
    <div className="shell">
      {preview ? <div className="preview-banner">Preview mode · sample data stored on this computer only · nothing is emailed or published</div> : null}
      <header className="topbar">
        <Logo />
        <span className="spacer" />
        {user ? <SignOutButton /> : <Link className="btn btn-sm" href="/signin">Sign in</Link>}
      </header>
      <main className="page stack">
        <h1 className="display">Forge the line you came from.</h1>
        <p className="body-lg muted" style={{ maxWidth: 560 }}>
          A private family tree your family builds together. Open the link you were sent and enter the family code to see it.
        </p>

        {mine.length ? (
          <section className="panel stack" aria-labelledby="your-trees">
            <h2 id="your-trees" className="heading-3">Your trees</h2>
            <ul className="list-plain">
              {mine.map(({ tree, role }) => (
                <li key={tree.id}>
                  <span>
                    <strong>{tree.name}</strong> <span className="badge">{role === "owner" ? "Owner" : "Editor"}</span>
                  </span>
                  <Link className="btn btn-sm" href={`/t/${tree.slug}`}>Open</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {preview ? (
          <section className="panel stack" aria-labelledby="preview-trees">
            <h2 id="preview-trees" className="heading-3">Preview trees</h2>
            <p className="muted" style={{ margin: 0 }}>
              Open a tree as a relative would (enter the code), or <Link href="/signin">sign in as a sample Owner or Editor</Link> to edit and review corrections.
            </p>
            <ul className="list-plain">
              {trees.map((t) => (
                <li key={t.id}>
                  <span>
                    <strong>{t.name}</strong>
                    <br />
                    <span className="muted" style={{ fontSize: 13 }}>
                      Family code <span className="mono">{t.code ?? "none yet"}</span>
                    </span>
                  </span>
                  <Link className="btn btn-sm" href={`/t/${t.slug}`}>Open</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
