/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Cool "void" neutrals. Views use zinc-* throughout, so remapping it
        // re-themes every screen in one place.
        zinc: {
          50: '#f4f6fa',
          100: '#e7eaf1',
          200: '#cfd4e0',
          300: '#aab1c3',
          400: '#8189a0',
          500: '#5d657c',
          600: '#40475b',
          700: '#2a3041',
          800: '#1b1f2c',
          900: '#10131c',
          950: '#090b11',
        },
        dark: {
          950: '#06070a',
          900: '#0a0c12',
          850: '#0e1118',
          800: '#131722',
          750: '#191e2b',
          700: '#222838',
          600: '#30374b',
          500: '#454e68',
        },
        plat: {
          light: '#d6f3ff',
          DEFAULT: '#5cc8f5',
          dark: '#1f8ac0',
        },
        ducat: {
          light: '#fdf0cf',
          DEFAULT: '#e8b04b',
          dark: '#a8761f',
        },
        orokin: {
          light: '#f6e7b8',
          DEFAULT: '#d6b25e',
          dark: '#8e7234',
        },
        tenno: {
          darkest: '#06070a',
          bg: '#0a0c12',
          panel: '#0e1118',
          surface: '#131722',
          surfaceHover: '#191e2b',
          border: 'rgba(214, 178, 94, 0.10)',
          borderBright: 'rgba(214, 178, 94, 0.22)',
          borderCyan: 'rgba(92, 200, 245, 0.3)',
          borderMuted: 'rgba(255, 255, 255, 0.05)',
          gold: '#d6b25e',
          goldBright: '#f0d488',
          goldDim: '#6f5a2a',
          cyan: '#5cc8f5',
          cyanDim: '#1f6f99',
          plat: '#5cc8f5',
          ducat: '#e8b04b',
          violet: '#a98bff',
          alert: '#f0566b',
          success: '#3ccf91',
          textMain: '#eef1f7',
          textMuted: '#8189a0',
          textDim: '#5d657c',
        }
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', '-apple-system', 'BlinkMacSystemFont', 'Roboto', 'sans-serif'],
        display: ['"Saira Semi Condensed"', '"Segoe UI"', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'Consolas', 'monospace'],
      },
      borderRadius: {
        '2xl': '0.875rem',
        '3xl': '1.25rem',
      },
      boxShadow: {
        'subtle': '0 1px 2px 0 rgba(0, 0, 0, 0.35)',
        'elevated': '0 18px 40px -12px rgba(0, 0, 0, 0.65), 0 2px 6px -2px rgba(0, 0, 0, 0.5)',
        'glow-cyan': '0 0 24px -6px rgba(92, 200, 245, 0.45)',
        'glow-gold': '0 0 24px -6px rgba(214, 178, 94, 0.45)',
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        'scale-in': {
          from: { opacity: '0', transform: 'scale(0.97)' },
          to: { opacity: '1', transform: 'scale(1)' },
        },
        shimmer: {
          from: { backgroundPosition: '-200% 0' },
          to: { backgroundPosition: '200% 0' },
        },
      },
      animation: {
        'fade-up': 'fade-up 280ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'fade-in': 'fade-in 200ms ease-out both',
        'scale-in': 'scale-in 180ms cubic-bezier(0.16, 1, 0.3, 1) both',
        shimmer: 'shimmer 2.4s linear infinite',
      },
    },
  },
  plugins: [],
}
