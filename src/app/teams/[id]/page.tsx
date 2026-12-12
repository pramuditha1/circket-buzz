import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TeamPage } from "@/features/public/team-page";
import { loadPublicTeam } from "@/server/public/loaders";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const t = await loadPublicTeam(id).catch(() => null);
  return { title: t?.team.name ?? "Team" };
}

export default async function TeamRoute({ params }: Props) {
  const { id } = await params;
  const data = await loadPublicTeam(id);
  if (!data) notFound();
  return <TeamPage data={data} />;
}
