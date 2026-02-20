import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        void: '#080810',
        surface: '#0f0f1a',
        panel: '#151525',
        border: '#1e1e35',
        accent: {
          DEFAULT: '#7c3aed',
          bright: '#a855f7',
          glow: '#c084fc',
        },
        gold: {
          DEFAULT: '#f59e0b',
          bright: '#fbbf24',
        },
        cyan: {
          DEFAULT: '#06b6d4',
          bright: '#22d3ee',
        },
        green: '#10b981',
        red: '#ef4444',
        'text-primary': '#f0f0ff',
        'text-secondary': '#9090b0',
        'text-muted': '#50506a',
      },
      fontFamily: {
        display: ['var(--font-display)', 'serif'],
        body: ['var(--font-body)', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      keyframes: {
        'pulse-ring': {
          '0%': { transform: 'scale(0.8)', opacity: '1' },
          '100%': { transform: 'scale(2)', opacity: '0' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        waveform: {
          '0%, 100%': { transform: 'scaleY(1)' },
          '50%': { transform: 'scaleY(1.5)' },
        },
        glow: {
          '0%, 100%': { boxShadow: '0 0 5px rgba(124, 58, 237, 0.5)' },
          '50%': { boxShadow: '0 0 20px rgba(124, 58, 237, 0.8)' },
        },
        scanline: {
          '0%': { top: '0%' },
          '100%': { top: '100%' },
        },
      },
      animation: {
        'pulse-ring': 'pulse-ring 1.5s cubic-bezier(0.215, 0.61, 0.355, 1) infinite',
        float: 'float 6s ease-in-out infinite',
        waveform: 'waveform 0.5s ease-in-out infinite',
        glow: 'glow 2s ease-in-out infinite',
        scanline: 'scanline 3s linear infinite',
      },
    },
  },
  plugins: [],
};
export default config;
