/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Neo-brutalist palette: one ink, one ground, and flat accents that each carry a meaning
        ink: '#111111',
        paper: '#EEF5EF',      // scrubs-mint chart paper
        card: '#FFFFFF',
        muted: '#3F4A43',      // secondary text, ≥ 7:1 on paper and card
        faint: '#5C6B62',      // tertiary text, ≥ 4.5:1 on paper and card
        crit: '#FF5C5C',       // critical · grade F
        high: '#FF9F45',       // high · grade D
        med: '#FFD23F',        // medium · grade C · highlights
        ok: '#7BE495',         // healthy · passing · grade A
        info: '#7CB7FF',       // info · grade B · ConfigDoctor
        pilot: '#B69CFF',      // TestPilot
        act: '#FF8FC7',        // primary actions
      },
      fontFamily: {
        sans: ['Archivo', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        nb: '4px 4px 0 0 #111111',
        'nb-sm': '2px 2px 0 0 #111111',
        'nb-lg': '6px 6px 0 0 #111111',
        'nb-xl': '8px 8px 0 0 #111111',
      },
      borderWidth: {
        3: '3px',
      },
      letterSpacing: {
        tightest: '-0.03em',
      },
    },
  },
  plugins: [],
};
