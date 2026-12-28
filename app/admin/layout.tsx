import type { Metadata } from "next";
import Link from "next/link";
import { AdminNav } from "@/components/admin/AdminNav";
import { lookupAdmin } from "@/lib/admin";
import { countNewSupportRequests } from "@/lib/admin-queries";
import { signOut } from "@/lib/auth";
import { CHANGE_PASSWORD_PATH } from "@/lib/auth-routes";
import "./admin.css";

export const metadata: Metadata = {
  title: "Admin | DIY Forests",
  robots: { index: false, follow: false },
};

// Always evaluated per request: admin screens are never cached or statically built.
export const dynamic = "force-dynamic";

async function logout() {
  "use server";
  await signOut({ redirectTo: "/" });
}

/**
 * The admin chrome. The nav is only rendered for a verified admin; for anyone else this renders the page
 * bare, and the page's own requireAdminPage() call redirects to sign-in or answers 403. (A layout is not
 * re-run on client-side navigation between its pages, so the guard also lives in every page, route and action.)
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const r = await lookupAdmin();
  if (r.state !== "admin") return <div className="adm-bare">{children}</div>;
  const { admin } = r;
  const newSupport = await countNewSupportRequests();
  return (
    <div className="adm">
      <aside className="adm-side">
        <div className="adm-brand">
          <span className="adm-brand-mark" aria-hidden="true" />
          <span>
            DIY Forests
            <small>Admin</small>
          </span>
        </div>
        <AdminNav newSupport={newSupport} />
        <div className="adm-who">
          <span title={admin.email}>{admin.name || admin.email}</span>
          <Link href={CHANGE_PASSWORD_PATH}>Change password</Link>
          <form action={logout}>
            <button type="submit">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="adm-main" id="admin-main">
        {children}
      </main>
    </div>
  );
}
