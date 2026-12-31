/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./media/index.html'],
  theme: {
    extend: {
      colors: {
        amberAccent: '#fbbf24',
        greenAccent: '#34d399',
        purpleAccent: '#a78bfa',
        cyanAccent: '#38bdf8'
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
};
