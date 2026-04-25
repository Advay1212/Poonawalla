/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}", "./public/index.html"],
  theme: {
    extend: {
      fontFamily: {
        heading: ['"Cabinet Grotesk"', '"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        signal: {
          DEFAULT: "#E11D48",
          hover: "#BE123C",
        },
        ink: {
          900: "#020617",
          700: "#0F172A",
          500: "#475569",
          300: "#94A3B8",
          100: "#E2E8F0",
        },
      },
      boxShadow: {
        glass: "0 8px 32px rgba(0,0,0,0.12)",
      },
    },
  },
  plugins: [],
};
