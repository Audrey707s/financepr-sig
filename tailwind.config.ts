import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        forest: {
          50: "#EEF6F3",
          100: "#D7EAE3",
          200: "#B0D5C8",
          300: "#82BAA7",
          400: "#549D85",
          500: "#2D7D64",
          600: "#1D614D",
          700: "#154D3D",
          800: "#0F3D30",
          900: "#0B2E24",
          950: "#061C16",
        },
        sage: {
          50: "#F5F8F6",
          100: "#E8EFEA",
          200: "#D2DFD6",
          300: "#B0C6B8",
          400: "#84A391",
          500: "#5E826E",
          600: "#476655",
          700: "#375143",
          800: "#2B3F34",
          900: "#22332A",
        },
        sand: {
          50: "#FDFBF6",
          100: "#FBF4E4",
          200: "#F5E6C4",
          300: "#EBD29B",
          400: "#DFB86B",
          500: "#C9983F",
          600: "#A7782B",
          700: "#845B22",
        },
        surface: {
          DEFAULT: "#F5F7F6",
          card: "#FFFFFF",
          subtle: "#F0F4F2",
          border: "#DDE5E1",
        },
      },
      fontFamily: {
        sans: [
          "Plus Jakarta Sans",
          "Inter",
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        mono: [
          "JetBrains Mono",
          "Consolas",
          "Monaco",
          "Courier New",
          "monospace",
        ],
      },
      boxShadow: {
        card: "0 1px 2px 0 rgba(11, 46, 36, 0.04), 0 1px 3px 0 rgba(11, 46, 36, 0.03)",
        elevated: "0 4px 16px -2px rgba(11, 46, 36, 0.08), 0 2px 6px -2px rgba(11, 46, 36, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
