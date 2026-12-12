import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Scorer } from "@/features/scoring/scorer";
import { requireAdminPage } from "@/server/auth";
import { getScorerMatch } from "@/server/services/scoring";

export const metadata: Metadata = { title: "Score match" };

type Props = { params: Promise<{ id: string }> };

export default async function ScorePage({ params }: Props) {
  const { id } = await params;
  await requireAdminPage(`/admin/matches/${id}/score`);
  const match = id.length <= 100 ? await getScorerMatch(id) : null;
  if (!match) notFound();
  return <Scorer key={match.id} initial={match} />;
}
