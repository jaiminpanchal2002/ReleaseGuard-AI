import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { ink: "#0B1628", panel: "#122440", brand: "#172D4E", line: "#24406A", accent: "#4285E8", go: "#16A34A", warn: "#D97706", danger: "#DC2626" },
      fontFamily: { sans: ["DM Sans", "system-ui", "sans-serif"], mono: ["JetBrains Mono", "monospace"] },
    },
  },
} satisfies Config;
