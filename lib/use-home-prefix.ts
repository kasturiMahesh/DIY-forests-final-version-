"use client";

import { usePathname } from "next/navigation";

/** "" on the home page (same-page #anchors), "/" elsewhere so the same links lead back to the home page sections. */
export function useHomePrefix() {
  return usePathname() === "/" ? "" : "/";
}
