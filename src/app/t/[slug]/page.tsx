import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Gate } from "@/components/Gate";
import { TreeApp } from "@/components/TreeApp";
import { Logo } from "@/components/Logo";
import { resolveAccess } from "@/server/auth";
import { config } from "@/server/config";
import { buildTreeView, previewFamilyCode } from "@/server/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function TreePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { tree, viewer } = await resolveAccess(slug);
  if (!tree) notFound();
  if (!viewer) {
    return (
      <div className="shell">
        {config.isPreview() ? <div className="preview-banner">Preview mode · sample data on this computer only</div> : null}
        <header className="topbar">
          <Logo />
        </header>
        <Gate slug={slug} treeName={tree.name} siteKey={config.turnstileSiteKey()} previewCode={(await previewFamilyCode(tree.id)) ?? undefined} />
      </div>
    );
  }
  const view = await buildTreeView(tree, viewer);
  return <TreeApp initial={view} slug={slug} />;
}
