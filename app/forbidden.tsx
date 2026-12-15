import Link from "next/link";
import { SiteShell } from "@/components/SiteShell";

/** Rendered (with HTTP 403) when a signed-in non-admin opens an /admin page. */
export default function Forbidden() {
  return (
    <SiteShell>
      <main id="top" className="auth">
        <div className="wrap">
          <span className="section-tag">403</span>
          <h1>Not authorized</h1>
          <p className="auth-lede">
            This area is for DIY Forests administrators. Your account doesn&apos;t have access to
            it.
          </p>
          <div className="auth-card auth-empty">
            <Link className="btn btn-primary" href="/">
              Back to the website
            </Link>
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
