import type { Config } from "tailwindcss";

// Tokens extracted from the reference CSS (afforestt-trainings (1).html :root).
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  // The reference page relies on browser-default styles (no reset); keep them for pixel fidelity.
  corePlugins: { preflight: false },
  theme: {
    extend: {
      colors: {
        bg: "#F4F1E8",
        "bg-raised": "#FAF9F5",
        secondary: "#EAE6DA",
        surface: "#FAF9F5",
        ink: "#292724",
        "ink-soft": "#625D57",
        forest: { DEFAULT: "#493631", dark: "#362823", ink: "#493631" },
        "muted-forest": "#98533F",
        earth: { DEFAULT: "#A5644B", dark: "#854A38" },
        line: "#D6D1C4",
        "on-forest": "#F7F4EE",
        "on-forest-muted": "#E5D8CE",
        "footer-muted": "#E9E4D8",
        "footer-subtle": "#C8C0AF",
      },
      fontFamily: {
        serif: ["var(--font-fraunces)", "Georgia", "serif"],
        sans: ["var(--font-work-sans)", "system-ui", "sans-serif"],
      },
      borderRadius: { s: "6px", m: "10px", l: "18px", xl: "26px" },
      boxShadow: {
        card: "0 10px 24px -18px rgba(41,36,32,.18)",
        lift: "0 18px 30px -22px rgba(41,36,32,.18)",
      },
      maxWidth: { wrap: "1180px" },
    },
  },
  plugins: [],
};

export default config;
