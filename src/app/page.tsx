import { HomeDashboard } from "@/features/home/home-dashboard";
import { getDashboard } from "@/server/services/dashboard";

export default async function HomePage() {
  return <HomeDashboard data={await getDashboard()} />;
}
