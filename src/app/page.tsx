import { HomeDashboard } from "@/features/home/home-dashboard";
import { getSession } from "@/server/auth";
import { listPublicTournaments, loadPublicLive } from "@/server/public/loaders";

export default async function HomePage() {
  const [live, tournaments, session] = await Promise.all([loadPublicLive(), listPublicTournaments(), getSession()]);
  return <HomeDashboard initial={live} tournaments={tournaments} isAdmin={!!session} />;
}
