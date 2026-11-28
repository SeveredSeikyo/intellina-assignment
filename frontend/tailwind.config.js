/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: {
          bg: "#f7f4ee",
          sidebar: "#efe9df",
          card: "#fdfbf7",
          raised: "#efe9df",
          hover: "#e8e1d5",
        },
        ink: {
          primary: "#1f1b16",
          secondary: "#5e554a",
          muted: "#7b7266",
          accent: "#1b4d7e",
          "accent-hover": "#153d64",
        },
        diag: {
          weak: "#b9382e",
          medium: "#9a6310",
          strong: "#1f7a4c",
        },
      },
      fontFamily: {
        sans: ['"Instrument Sans"', "system-ui", "-apple-system", "sans-serif"],
        display: ['"Newsreader"', "Georgia", "serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      transitionTimingFunction: {
        unslop: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    },
  },
  plugins: [],
};
