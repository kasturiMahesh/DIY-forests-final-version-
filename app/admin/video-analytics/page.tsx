import { VideoAnalytics } from "@/components/admin/VideoAnalytics";
import { requireAdminPage } from "@/lib/admin";
import { getAnalyticsSnapshot } from "@/lib/admin-analytics";

export default async function AdminVideoAnalytics() {
  await requireAdminPage("/admin/video-analytics");
  const initial = await getAnalyticsSnapshot();
  return (
    <>
      <h1>Video analytics</h1>
      <VideoAnalytics initial={initial} />
    </>
  );
}
