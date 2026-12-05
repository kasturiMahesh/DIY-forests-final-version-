import type { Metadata, Viewport } from "next";
import { Fraunces, Noto_Sans_Devanagari, Noto_Sans_Gurmukhi, Work_Sans } from "next/font/google";
import "./globals.css";

const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["opsz"],
  style: ["normal", "italic"],
  variable: "--font-fraunces",
  display: "swap",
});
const workSans = Work_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-work-sans",
  display: "swap",
});

// Hindi / Punjabi script fallbacks for the Videos section only (the Latin fonts above do not cover them).
// next/font emits unicode-range @font-faces, so a visitor only downloads these when such text is on screen.
const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  variable: "--font-noto-devanagari",
  display: "swap",
  preload: false,
});
const notoGurmukhi = Noto_Sans_Gurmukhi({
  subsets: ["gurmukhi"],
  variable: "--font-noto-gurmukhi",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "DIY Forests — Learn to Grow a Forest",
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
