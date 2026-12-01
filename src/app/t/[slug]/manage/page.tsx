import { notFound, redirect } from "next/navigation";
import { Manage } from "@/components/Manage";
import { resolveAccess } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Manage", robots: { index: false, follow: false } };

export default async function ManagePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { tree, viewer } = await resolveAccess(slug);
  if (!tree) notFound();
  if (!viewer || viewer.kind !== "member") redirect(`/signin?next=${encodeURIComponent(`/t/${slug}/manage`)}`);
  return <Manage slug={slug} treeName={tree.name} role={viewer.role} />;
}
