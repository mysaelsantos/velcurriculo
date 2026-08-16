import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { localVercelApiPlugin } from './server/dev/viteLocalApiPlugin';

// REMOVEMOS A CHAVE DE API DAQUI.
// Ela não deve ser exposta no frontend.
// Ela será usada apenas no backend (Vercel Functions)
// e configurada no painel do Vercel.

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    for (const [key, value] of Object.entries(env)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }

    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        allowedHosts: ['nav.velcurriculo.com.br', 'teste.velcurriculo.com.br'],
      },
      preview: {
        allowedHosts: ['teste.velcurriculo.com.br', 'nav.velcurriculo.com.br'],
      },
      plugins: [localVercelApiPlugin(), react()],
      optimizeDeps: {
        entries: ['index.html'],
      },
      define: {
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(
          env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || ''
        ),
      },
      // O 'define' que injetava a API_KEY foi removido.
      resolve: {
        dedupe: [
          'react',
          'react-dom',
          '@supabase/supabase-js',
          '@tanstack/react-query',
          'lucide-react',
          'lottie-react',
        ],
        alias: {
          '@': path.resolve('.'),
        }
      },
      build: {
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes('node_modules')) return undefined;
              if (id.includes('recharts') || id.includes('d3-') || id.includes('victory-vendor')) return 'charts';
              if (id.includes('pdfjs-dist')) return 'pdfjs';
              if (id.includes('jspdf')) return 'jspdf';
              if (id.includes('konva') || id.includes('react-konva')) return 'canvas-lab';
              if (id.includes('html2canvas')) return 'html2canvas';
              if (id.includes('dompurify')) return 'dompurify';
              if (id.includes('@supabase')) return 'supabase';
              if (id.includes('react') || id.includes('scheduler')) return 'react-vendor';
              return undefined;
            }
          }
        }
      }
    };
});
