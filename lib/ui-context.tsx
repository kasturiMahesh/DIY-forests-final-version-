"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CartItem, Trainee, Training } from "./types";
import { WEBINAR } from "./mock-data";

export type ModalState =
  | null
  | { kind: "training"; training: Training }
  | { kind: "offline" }
  | { kind: "checkout" }
  | { kind: "success"; name: string; itemCount: number }
  | { kind: "trainee"; trainee: Trainee };

interface UIContextValue {
  cart: CartItem[];
  cartOpen: boolean;
  bump: number;
  addToCart: (item: Omit<CartItem, "cartId">) => void;
  removeFromCart: (cartId: string) => void;
  clearCart: () => void;
  openCart: () => void;
  closeCart: () => void;
  modal: ModalState;
  openModal: (m: Exclude<ModalState, null>, trigger?: HTMLElement | null) => void;
  closeModal: () => void;
  toast: { text: string; show: boolean };
  seatsLeft: number;
  reserveSeat: () => boolean;
}

const UIContext = createContext<UIContextValue | null>(null);

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error("useUI must be used inside <UIProvider>");
  return ctx;
}

/** Cart, modal, toast and seat state. Client-side only, no persistence (backend pass will own this). */
export function UIProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const [modal, setModal] = useState<ModalState>(null);
  const [toast, setToast] = useState({ text: "Added to cart", show: false });
  // TODO: replace with API call in backend pass (live seat availability)
  const [seatsLeft, setSeatsLeft] = useState(WEBINAR.seatsLeft);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  const showToast = useCallback((text: string) => {
    setToast({ text, show: true });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, show: false })), 2600);
  }, []);

  const addToCart = useCallback(
    (item: Omit<CartItem, "cartId">) => {
      const cartId = "c" + Date.now() + Math.random().toString(16).slice(2);
      setCart((c) => [...c, { ...item, cartId }]);
      setBump((b) => b + 1);
      showToast(`Added “${item.title}” to cart`);
      setCartOpen(true);
    },
    [showToast],
  );

  const openModal = useCallback((m: Exclude<ModalState, null>, trigger?: HTMLElement | null) => {
    if (m.kind === "trainee")
      returnFocus.current = trigger ?? (document.activeElement as HTMLElement | null);
    setModal(m);
  }, []);

  const closeModal = useCallback(() => {
    setModal((m) => {
      if (m?.kind === "trainee") {
        const el = returnFocus.current;
        returnFocus.current = null;
        if (el && document.contains(el)) setTimeout(() => el.focus(), 0);
      }
      return null;
    });
  }, []);

  const reserveSeat = useCallback(() => {
    if (seatsLeft <= 0) return false;
    setSeatsLeft((s) => s - 1);
    return true;
  }, [seatsLeft]);

  const value = useMemo<UIContextValue>(
    () => ({
      cart,
      cartOpen,
      bump,
      addToCart,
      removeFromCart: (id) => setCart((c) => c.filter((x) => x.cartId !== id)),
      clearCart: () => setCart([]),
      openCart: () => setCartOpen(true),
      closeCart: () => setCartOpen(false),
      modal,
      openModal,
      closeModal,
      toast,
      seatsLeft,
      reserveSeat,
    }),
    [cart, cartOpen, bump, addToCart, modal, openModal, closeModal, toast, seatsLeft, reserveSeat],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
