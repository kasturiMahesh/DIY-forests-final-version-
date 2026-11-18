"use client";

import { useEffect, useRef } from "react";
import { useUI } from "@/lib/ui-context";
import { CheckoutModal, SuccessModal } from "./modals/CheckoutModal";
import { OfflineModal } from "./modals/OfflineModal";
import { TraineeProfileModal } from "./modals/TraineeProfileModal";
import { TrainingModal } from "./modals/TrainingModal";

/** Renders whichever modal is open, with scrim-click close, Escape, focus trap and focus return. */
export function ModalHost() {
  const { modal, closeModal } = useUI();
  const boxRef = useRef<HTMLDivElement>(null);
  const isTrainee = modal?.kind === "trainee";

  useEffect(() => {
    if (!modal) return;
    if (isTrainee) document.body.classList.add("trainee-modal-open");
    const box = boxRef.current;
    box?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
        return;
      }
      if (e.key !== "Tab" || !box) return;
      const focusable = box.querySelectorAll<HTMLElement>(
        'button:not(:disabled),a[href],input,[tabindex]:not([tabindex="-1"])',
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("trainee-modal-open");
    };
  }, [modal, isTrainee, closeModal]);

  if (!modal) return <div className="modal-scrim" />;

  return (
    <div className="modal-scrim open" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div
        className={`modal${isTrainee ? " trainee-profile-modal" : ""}`}
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          modal.kind === "trainee"
            ? modal.trainee.name
            : modal.kind === "training"
              ? modal.training.title
              : modal.kind === "offline"
                ? "Offline Workshop"
                : modal.kind === "checkout"
                  ? "Order summary"
                  : "Demo booking complete"
        }
      >
        {modal.kind === "training" && <TrainingModal training={modal.training} />}
        {modal.kind === "offline" && <OfflineModal />}
        {modal.kind === "checkout" && <CheckoutModal />}
        {modal.kind === "success" && <SuccessModal name={modal.name} itemCount={modal.itemCount} />}
        {modal.kind === "trainee" && <TraineeProfileModal trainee={modal.trainee} />}
      </div>
    </div>
  );
}
