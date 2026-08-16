import path from 'path';
import { pathToFileURL } from 'url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

async function readJsonBody(req: any) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function localApiPlugin() {
  return {
    name: 'vinnx-local-api',
    apply: 'serve' as const,
    configureServer(server: any) {
      server.middlewares.use(async (req: any, res: any, next: () => void) => {
        const requestUrl = new URL(req.url || '/', 'http://localhost');
        if (!requestUrl.pathname.startsWith('/api/')) return next();

        try {
          const moduleUrl = pathToFileURL(path.resolve(process.cwd(), './server/api-dispatch.mjs')).href;
          const mod = await import(`${moduleUrl}?t=${Date.now()}`);
          req.query = Object.fromEntries(requestUrl.searchParams.entries());
          req.body = await readJsonBody(req);
          await mod.dispatchApiRequest(req, res);
        } catch (error: any) {
          console.error(`[vite api] ${requestUrl.pathname} failed:`, error);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json');
          }
          res.end(JSON.stringify({ error: error?.message || 'Local API error' }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  Object.assign(process.env, env);
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true,
    },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) return 'three-vendor';
            if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-')) return 'charts-vendor';
            if (id.includes('node_modules/@supabase')) return 'supabase-vendor';
            if (id.includes('node_modules/@tanstack')) return 'query-vendor';
          },
        },
      },
    },
    plugins: [
      react(),
      localApiPlugin(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        manifest: {
          name: env.VITE_APP_DISPLAY_NAME || 'Artefact Ink',
          short_name: env.VITE_APP_SHORT_NAME || 'Artefact',
          description: 'Estúdio de tattoo, consulta, agendamento e atendimento.',
          theme_color: '#10b981',
          background_color: '#0f172a',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/#/site',
          icons: [
            {
              src: `${env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/pwa_icon_192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: `${env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/pwa_icon_512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: `${env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/pwa_icon_maskable_192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable'
            },
            {
              src: `${env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/avatars/public/pwa_icon_maskable_512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ],
          categories: ['business', 'productivity', 'finance'],
          screenshots: [
            {
              src: 'screenshot-desktop.png',
              sizes: '1920x1080',
              type: 'image/png',
              form_factor: 'wide'
            },
            {
              src: 'screenshot-mobile.png',
              sizes: '750x1334',
              type: 'image/png',
              form_factor: 'narrow'
            }
          ]
        },
        injectManifest: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024, // 5 MB
          globPatterns: ['**/*.{js,css,ico,png,svg,woff2}'],
        },
        devOptions: {
          enabled: false,
          type: 'module',
          navigateFallback: 'index.html'
        }
      })
    ],
    define: {
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});
