/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './App.tsx',
    './index.tsx',
    './components/**/*.{ts,tsx,js,jsx}',
    './contexts/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
    './erp-interface-copy/index.html',
    './erp-interface-copy/index.tsx',
    './erp-interface-copy/App.tsx',
    './erp-interface-copy/pages/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/components/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/context/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/hooks/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/lib/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/services/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/src/**/*.{ts,tsx,js,jsx}',
    './erp-interface-copy/utils/**/*.{ts,tsx,js,jsx}'
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
        poppins: ['Poppins', 'Inter', 'system-ui', 'sans-serif']
      },
      colors: {
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        card: 'hsl(var(--card))',
        muted: 'hsl(var(--muted))',
        'muted-foreground': 'hsl(var(--muted-foreground))',
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        primary: 'hsl(var(--primary))',
        vel: {
          50: '#eff6ff',
          100: '#dbeafe',
          500: '#0b7fe8',
          600: '#0056d6',
          700: '#003cbd',
          800: '#002e9e',
          900: '#07152f'
        }
      }
    }
  },
  plugins: []
};
