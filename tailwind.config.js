/** @type {import('tailwindcss').Config} */
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: c('canvas'),
        panel: c('panel'),
        sunken: c('sunken'),
        line: c('line'),
        ink: c('ink'),
        muted: c('muted'),
        amber: { DEFAULT: c('amber'), soft: c('amber-soft'), ink: c('amber-ink') },
        ok: c('ok'),
        bad: c('bad'),
        warn: c('warn'),
        info: c('info'),
        rail: { DEFAULT: c('rail'), ink: c('rail-ink'), muted: c('rail-muted'), active: c('rail-active') },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable Text"', '"Segoe UI"', 'system-ui', 'sans-serif'],
        mono: ['"Cascadia Mono"', 'Consolas', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};
