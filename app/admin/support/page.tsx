import { requireAdminPage } from "@/lib/admin";

export default async function AdminSupport() {
  await requireAdminPage("/admin/support");
  return (
    <>
      <h1>Help &amp; Support</h1>
      <p className="adm-sub">Customer support requests will appear here.</p>
      <div className="adm-card adm-empty">
        <h2 style={{ marginTop: 0 }}>Coming soon</h2>
        <p>
          There is no support inbox yet, and customers have no way to submit a request. Nothing is
          stored for this page.
        </p>
      </div>
    </>
  );
}
