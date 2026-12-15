import type { ReactNode } from "react";
import { AuthProvider } from "./AuthProvider";
import { UIProvider } from "@/lib/ui-context";
import { BackToTop } from "./BackToTop";
import { CartDrawer } from "./CartDrawer";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { ModalHost } from "./ModalHost";
import { Toast } from "./Toast";

/** Shared page chrome: header + footer + cart drawer, modals, toast and back-to-top. */
export function SiteShell({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <UIProvider>
        <Header />
        {children}
        <Footer />
        <CartDrawer />
        <ModalHost />
        <Toast />
        <BackToTop />
      </UIProvider>
    </AuthProvider>
  );
}
