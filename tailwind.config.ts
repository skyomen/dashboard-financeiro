import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: 'var(--txt)',
        muted: 'var(--muted)',
        faint: 'var(--faint)',
        accent: 'var(--cyan)',
        lime: 'var(--lime)',
        amber: 'var(--amber)',
        rose: 'var(--rose)',
      },
      fontFamily: {
        sans: ['Outfit', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
