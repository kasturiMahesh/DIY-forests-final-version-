"use client";

import { useUI } from "@/lib/ui-context";
import { CheckIcon } from "./Icons";

export function Toast() {
  const { toast } = useUI();
  return (
    <div className={`toast${toast.show ? " show" : ""}`} role="status" aria-live="polite">
      <CheckIcon strokeWidth={2.4} />
      <span>{toast.text}</span>
    </div>
  );
}
