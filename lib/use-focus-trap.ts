"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'button:not(:disabled),a[href],input:not(:disabled),iframe,select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])';

/** Visible, focusable descendants of `root` (skips display:none content such as an empty cart summary). */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getClientRects().length > 0 && !el.hasAttribute("data-focus-guard"),
  );
}

/** Focus `el` on the next tick if it is still in the document, visible and not inside an inert subtree. */
export function focusSafe(el: HTMLElement | null | undefined) {
  if (!el) return;
  setTimeout(() => {
    if (document.contains(el) && !el.closest("[inert]") && el.getClientRects().length > 0) {
      el.focus();
    }
  }, 0);
}

/**
 * While `active`, keep Tab / Shift+Tab inside `ref` and call `onEscape` on Escape.
 * Shared by the modal host and the cart drawer.
 */
export function useFocusTrap(
  active: boolean,
  ref: RefObject<HTMLElement | null>,
  onEscape?: () => void,
) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const box = ref.current;
      if (!box) return;
      if (e.key === "Escape" && onEscape) {
        e.preventDefault();
        onEscape();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusableIn(box);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement as HTMLElement | null;
      if (!current || !box.contains(current)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && current === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && current === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, ref, onEscape]);
}
