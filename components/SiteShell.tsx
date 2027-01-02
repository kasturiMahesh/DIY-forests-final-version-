import type { ReactNode } from "react";
import type { Session } from "next-auth";
import { AuthProvider } from "./AuthProvider";
import { UIProvider } from "@/lib/ui-context";
import { BackToTop } from "./BackToTop";
import { CartDrawer } from "./CartDrawer";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { ModalHost } from "./ModalHost";
import { Toast } from "./Toast";

/**
 * Shared page chrome: header + footer + cart drawer, modals, toast and back-to-top.
 *
 * A page that already called auth() passes the result as `session` (null when signed out), so the header shows the
 * right account menu straight away. Static pages leave it out and the header asks /api/auth/session after load.
 *
 * The footer's copyright year is worked out here, on the server: per request on dynamic pages, and at build time on
 * static ones (so each deploy picks up the current year).
 */
export function SiteShell({
  children,
  session,
}: {
  children: ReactNode;
  session?: Session | null;
}) {
  return (
    <AuthProvider session={session}>
      <UIProvider>
        <Header />
        {children}
        <Footer year={new Date().getFullYear()} />
        <CartDrawer />
        <ModalHost />
        <Toast />
        <BackToTop />
      </UIProvider>
    </AuthProvider>
  );
}
