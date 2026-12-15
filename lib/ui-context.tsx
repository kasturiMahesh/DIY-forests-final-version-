"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CartItem, Trainee, Video } from "./types";
import { COUNTRY_CODES, DEFAULT_COUNTRY_ISO } from "./country-codes";
import type { WebinarInfo } from "./webinar-info";
import { focusSafe } from "./use-focus-trap";

export type ModalState =
  | null
  | { kind: "checkout" }
  | { kind: "success"; name: string; email: string }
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
  /** The real bookable session (null while loading or when none is scheduled). */
  webinar: WebinarInfo | null;
  webinarStatus: "loading" | "ready" | "error";
  refreshWebinar: () => Promise<void>;
  seatsLeft: number;
  /** Country selected at checkout; drives the live price preview (INR + GST for +91, else flat USD). */
  countryIso: string;
  setCountryIso: (iso: string) => void;
  countryDial: string;
}

const UIContext = createContext<UIContextValue | null>(null);

export function useUI() {
  const ctx = useContext(UIContext);
  if (!ctx) throw new Error("useUI must be used inside <UIProvider>");
  return ctx;
}

/** Cart, modal, toast and live webinar state. The cart is client-side only; seats come from the server. */
export function UIProvider({ children }: { children: ReactNode }) {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const [modal, setModal] = useState<ModalState>(null);
  const [toast, setToast] = useState({ text: "Added to cart", show: false });
  const [webinar, setWebinar] = useState<WebinarInfo | null>(null);
  const [webinarStatus, setWebinarStatus] = useState<"loading" | "ready" | "error">("loading");
  const [countryIso, setCountryIso] = useState(DEFAULT_COUNTRY_ISO);
  const countryDial = COUNTRY_CODES.find((c) => c.iso === countryIso)?.dial ?? "+91";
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

  const removeFromCart = useCallback((cartId: string) => {
    setCart((c) => c.filter((x) => x.cartId !== cartId));
  }, []);

  const refreshWebinar = useCallback(async () => {
    try {
      const res = await fetch("/api/webinar", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { webinar: WebinarInfo | null };
      setWebinar(data.webinar);
      setWebinarStatus("ready");
    } catch {
      setWebinarStatus((s) => (s === "ready" ? s : "error"));
    }
  }, []);

  useEffect(() => {
    void refreshWebinar();
  }, [refreshWebinar]);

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
      webinar,
      webinarStatus,
      refreshWebinar,
      seatsLeft: webinar?.seatsLeft ?? 0,
      countryIso,
      setCountryIso,
      countryDial,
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
      webinar,
      webinarStatus,
      refreshWebinar,
      countryIso,
      countryDial,
    ],
  );

  return <UIContext.Provider value={value}>{children}</UIContext.Provider>;
}
