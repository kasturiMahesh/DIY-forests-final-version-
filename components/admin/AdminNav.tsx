"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/bookings", label: "Webinar Bookings" },
  { href: "/admin/video-leads", label: "Video Leads" },
  { href: "/admin/video-analytics", label: "Video Analytics" },
  { href: "/admin/webinar-sessions", label: "Manage Webinar Sessions" },
  { href: "/admin/support", label: "Help & Support" },
  { href: "/admin/activity", label: "Activity" },
];

/** `newSupport`: count of NEW support requests, shown next to Help & Support (from the layout, per request). */
export function AdminNav({ newSupport = 0 }: { newSupport?: number }) {
  const path = usePathname() ?? "";
  return (
    <nav className="adm-nav" aria-label="Admin">
      {ITEMS.map((i) => {
        const active = i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/");
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={active ? "is-active" : undefined}
          >
            {i.label}
            {i.href === "/admin/support" && newSupport > 0 && (
              <span className="adm-nav-count" aria-label={`${newSupport} new`}>
                {newSupport}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
