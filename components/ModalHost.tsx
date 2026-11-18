"use client";

import { useEffect, useRef } from "react";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useUI } from "@/lib/ui-context";
import { CheckoutModal, SuccessModal } from "./modals/CheckoutModal";
import { TraineeProfileModal } from "./modals/TraineeProfileModal";
import { VideoModal } from "./modals/VideoModal";

/** Renders whichever modal is open, with scrim-click close, Escape, focus trap and focus return. */
export function ModalHost() {
  const { modal, closeModal } = useUI();
  const boxRef = useRef<HTMLDivElement>(null);
  const isTrainee = modal?.kind === "trainee";
  const isVideo = modal?.kind === "video";

  useFocusTrap(!!modal, boxRef, closeModal);

  useEffect(() => {
    if (!modal) return;
    if (isTrainee || isVideo) document.body.classList.add("trainee-modal-open"); // page scroll lock
    boxRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => document.body.classList.remove("trainee-modal-open");
  }, [modal, isTrainee, isVideo]);

  if (!modal) return <div className="modal-scrim" />;

  return (
    <div className="modal-scrim open" onClick={(e) => e.target === e.currentTarget && closeModal()}>
      <div
        className={`modal${isTrainee ? " trainee-profile-modal" : ""}${isVideo ? " video-modal" : ""}`}
        ref={boxRef}
        role="dialog"
        aria-modal="true"
        aria-label={
          modal.kind === "trainee"
            ? modal.trainee.name
            : modal.kind === "video"
              ? modal.video.title
              : modal.kind === "checkout"
                ? "Order summary"
                : "Demo booking complete"
        }
      >
        {modal.kind === "checkout" && <CheckoutModal />}
        {modal.kind === "success" && <SuccessModal name={modal.name} itemCount={modal.itemCount} />}
        {modal.kind === "trainee" && <TraineeProfileModal trainee={modal.trainee} />}
        {modal.kind === "video" && <VideoModal video={modal.video} />}
      </div>
    </div>
  );
}
