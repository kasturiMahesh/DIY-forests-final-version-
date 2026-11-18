"use client";

import { useEffect, type RefObject } from "react";

/** Mouse drag-to-scroll for a horizontally scrolling track (touch uses native scrolling). */
export function useDragScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let isDown = false;
    let isDragging = false;
    let startX = 0;
    let scrollStart = 0;

    const down = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      isDown = true;
      isDragging = false;
      startX = e.clientX;
      scrollStart = el.scrollLeft;
    };
    const move = (e: PointerEvent) => {
      if (!isDown) return;
      if (!isDragging && Math.abs(e.clientX - startX) > 5) {
        isDragging = true;
        el.classList.add("dragging");
        el.setPointerCapture(e.pointerId);
      }
      if (isDragging) el.scrollLeft = scrollStart - (e.clientX - startX);
    };
    const end = () => {
      isDown = false;
      isDragging = false;
      el.classList.remove("dragging");
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    ["pointerup", "pointerleave", "pointercancel"].forEach((t) => el.addEventListener(t, end));
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      ["pointerup", "pointerleave", "pointercancel"].forEach((t) => el.removeEventListener(t, end));
    };
  }, [ref]);
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  !!window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
