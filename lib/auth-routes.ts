// Shared, framework-free helpers for the customer account routes (safe on server and client).

/** Same minimum as the admin CLI script. */
export const MIN_PASSWORD_LENGTH = 12;

export const SIGN_IN_PATH = "/account/sign-in";
export const SIGN_UP_PATH = "/account/sign-up";
export const BOOKINGS_PATH = "/account/bookings";
export const ADMIN_PATH = "/admin";
export const FORGOT_PATH = "/account/forgot-password";
export const RESET_PATH = "/account/reset-password";
export const CHANGE_PASSWORD_PATH = "/account/change-password";
/** Admin two-step sign-in: setup (first time) or the code prompt. */
export const TWO_FACTOR_PATH = "/account/two-factor";
/** Lifetime of a forgot-password link. */
export const RESET_TOKEN_MINUTES = 30;
/** Where the webinar booking flow starts: opening it reserves a seat and opens the cart. */
export const WEBINAR_RESERVE_PATH = "/?reserve=webinar#webinar";

/**
 * Only same-site relative paths are accepted as a post-login destination. Anything else (another origin,
 * `//host`, backslashes, control characters, an account page that could loop) falls back to `fallback`.
 */
export function safeRedirect(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || raw.length > 500) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if ([...raw].some((c) => c === "\\" || c.charCodeAt(0) < 32)) return fallback;
  if (raw.startsWith("/account/sign-")) return fallback;
  return raw;
}

export function signInUrl(redirectTo?: string) {
  return redirectTo ? `${SIGN_IN_PATH}?redirect=${encodeURIComponent(redirectTo)}` : SIGN_IN_PATH;
}
export function twoFactorUrl(redirectTo?: string) {
  return redirectTo
    ? `${TWO_FACTOR_PATH}?redirect=${encodeURIComponent(redirectTo)}`
    : TWO_FACTOR_PATH;
}
export function signUpUrl(redirectTo?: string) {
  return redirectTo ? `${SIGN_UP_PATH}?redirect=${encodeURIComponent(redirectTo)}` : SIGN_UP_PATH;
}

export function forgotUrl(redirectTo?: string) {
  return redirectTo && redirectTo !== "/"
    ? `${FORGOT_PATH}?redirect=${encodeURIComponent(redirectTo)}`
    : FORGOT_PATH;
}
