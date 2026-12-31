import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted fonts (app/fonts/, SIL Open Font License; see app/fonts/README.md), so the build never needs to
// reach Google Fonts. Same families, weight ranges and CSS variables as before. All are variable fonts.
const fraunces = localFont({
  src: [
    { path: "./fonts/fraunces-latin.woff2", weight: "100 900", style: "normal" },
    { path: "./fonts/fraunces-latin-italic.woff2", weight: "100 900", style: "italic" },
  ],
  variable: "--font-fraunces",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});
const workSans = localFont({
  src: "./fonts/work-sans-latin.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-work-sans",
  display: "swap",
});

// Hindi / Punjabi script fallbacks for the Videos section only (the Latin fonts above do not cover them).
// unicode-range limits each face to its script, so a visitor only downloads these when such text is on screen.
const notoDevanagari = localFont({
  src: "./fonts/noto-sans-devanagari.woff2",
  weight: "100 900",
  variable: "--font-noto-devanagari",
  display: "swap",
  preload: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0900-097F, U+1CD0-1CF4, U+1CF7-1CF9, U+200C-200D, U+20A8, U+20B9, U+20F0, U+25CC, U+A830-A839, U+A8E0-A8FF, U+11B00-11B0A",
    },
  ],
});
const notoGurmukhi = localFont({
  src: "./fonts/noto-sans-gurmukhi.woff2",
  weight: "100 900",
  variable: "--font-noto-gurmukhi",
  display: "swap",
  preload: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0951-0952, U+0964-0965, U+0A01-0A76, U+200C-200D, U+20B9, U+25CC, U+262C, U+A830-A839",
    },
  ],
});

export const metadata: Metadata = {
  title: "DIY Forests — Learn How to Grow a Forest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${fraunces.variable} ${workSans.variable} ${notoDevanagari.variable} ${notoGurmukhi.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
