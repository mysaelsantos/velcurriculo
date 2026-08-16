const colors = require('tailwindcss/colors');

const withOpacity = (value) => ({ opacityValue }) => {
  if (opacityValue !== undefined) return `rgb(${value} / ${opacityValue})`;
  return `rgb(${value})`;
};

module.exports = {
  darkMode: 'class',
  content: [
    './index.html',
    './index.tsx',
    './App.tsx',
    './components/**/*.{ts,tsx}',
    './context/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './lib/**/*.{ts,tsx}',
    './pages/**/*.{ts,tsx}',
    './services/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
  ],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      black: '#000',
      white: '#fff',
      gray: colors.neutral,
      red: colors.red,
      orange: colors.orange,
      amber: colors.amber,
      yellow: colors.yellow,
      green: colors.green,
      emerald: colors.emerald,
      blue: colors.blue,
      purple: colors.purple,
      pink: colors.pink,
      slate: colors.slate,
      zinc: colors.zinc,
      neutral: colors.neutral,
    },
    extend: {
      colors: {
        primary: {
          DEFAULT: withOpacity('var(--primary)'),
          foreground: 'hsl(var(--primary-foreground))',
          50: withOpacity('var(--primary-50)'),
          500: withOpacity('var(--primary-500)'),
          600: withOpacity('var(--primary-600)'),
          700: withOpacity('var(--primary-700)'),
        },
        dark: {
          DEFAULT: '#09090b',
          surface: '#18181b',
          border: '#27272a',
          text: '#e4e4e7',
        },
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
      },
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
      },
    },
  },
};
