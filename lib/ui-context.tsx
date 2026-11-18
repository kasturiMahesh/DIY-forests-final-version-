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
import type { CartItem, Trainee, Video } from "./types";
import { WEBINAR } from "./mock-data";
import { focusSafe } from "./use-focus-trap";

export type ModalState =
  | null
  | { kind: "checkout" }
  | { kind: "success"; name: string; itemCount: number }
  | { kind: "trainee"; trainee: Trainee }
  | { kind: "video"; video: Video };

interface UIContextValue {
  cart: CartItem[];
  cartOpen: boolean;
  bump: number;
  addToCart: (item: Omit<CartItem, "cartId">, trigger?: HTMLElement | null) => void;
  removeFromCart: (cartId: string) => void;
  clearCart: () => void;
  openCart: (trigger?: HTMLElement | null) => void;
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
  const returnFocus = useRef<HTMLElement | null>(null); // what opened the current modal
  const cartReturn = useRef<HTMLElement | null>(null); // what opened the cart drawer

  const showToast = useCallback((text: string) => {
    setToast({ text, show: true });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast((t) => ({ ...t, show: false })), 2600);
  }, []);

  const rememberCartTrigger = (trigger?: HTMLElement | null) => {
    const el = trigger ?? (document.activeElement as HTMLElement | null);
    if (el && el !== document.body && (trigger || !cartReturn.current)) cartReturn.current = el;
  };

  const openCart = useCallback((trigger?: HTMLElement | null) => {
    rememberCartTrigger(trigger);
    setCartOpen(true);
  }, []);

  const closeCart = useCallback(() => {
    setCartOpen(false);
    const el = cartReturn.current;
    cartReturn.current = null;
    focusSafe(el);
  }, []);

  const addToCart = useCallback(
    (item: Omit<CartItem, "cartId">, trigger?: HTMLElement | null) => {
      const cartId = "c" + Date.now() + Math.random().toString(16).slice(2);
      setCart((c) => [...c, { ...item, cartId }]);
      setBump((b) => b + 1);
      showToast(`Added “${item.title}” to cart`);
      openCart(trigger);
    },
    [showToast, openCart],
  );

  const removeFromCart = useCallback(
    (cartId: string) => {
      const item = cart.find((x) => x.cartId === cartId);
      if (!item) return;
      setCart((c) => c.filter((x) => x.cartId !== cartId));
      // Removing a webinar seat gives the seat back (in-memory only).
      if (item.productId === "webinar") setSeatsLeft((s) => Math.min(WEBINAR.seatsTotal, s + 1));
    },
    [cart],
  );

  const openModal = useCallback((m: Exclude<ModalState, null>, trigger?: HTMLElement | null) => {
    // A modal that replaces another (checkout -> success) keeps the original opener.
    if (trigger) returnFocus.current = trigger;
    else if (!returnFocus.current)
      returnFocus.current = document.activeElement as HTMLElement | null;
    setModal(m);
  }, []);

  const closeModal = useCallback(() => {
    setModal(null);
    const el = returnFocus.current;
    returnFocus.current = null;
    focusSafe(el);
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
      removeFromCart,
      clearCart: () => setCart([]),
      openCart,
      closeCart,
      modal,
      openModal,
      closeModal,
      toast,
      seatsLeft,
      reserveSeat,
    }),
    [
      cart,
      cartOpen,
      bump,
      addToCart,
      removeFromCart,
      openCart,
      closeCart,
      modal,
      openModal,
      closeModal,
      toast,
      seatsLeft,
      reserveSeat,
    ],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
