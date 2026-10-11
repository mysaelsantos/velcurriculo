import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { localVercelApiPlugin } from './server/dev/viteLocalApiPlugin';
import { ortAssetsPlugin } from './server/dev/viteOrtAssetsPlugin';
import { nemotronLabProxy } from './server/dev/nemotronLabProxy';

// REMOVEMOS A CHAVE DE API DAQUI.
// Ela não deve ser exposta no frontend.
// Ela será usada apenas no backend (Vercel Functions)
// e configurada no painel do Vercel.

/**
 * O watcher do Vite nao pode derrubar o servidor de dev.
 *
 * `fs.watch` emite `EBUSY` quando tenta vigiar um arquivo travado — e isso nao e teorico:
 *  - o Chromium mantem `Default/Network/Cookies-journal` travado enquanto as suites visuais
 *    rodam (`test:docx:visual`, `test:canva:realtext`);
 *  - ferramentas de edicao gravam por arquivo temporario (`.arquivo.<pid>.<uuid>.tmpdir/`);
 *  - LibreOffice e Word deixam arquivos de lock ao lado do documento.
 *
 * Qualquer um desses virava um evento 'error' sem tratador, que o Node promove a excecao e
 * MATA o servidor de dev no meio do desenvolvimento, sem relacao aparente com o trabalho em
 * curso. Aqui o erro passa a ser logado e o servidor segue no ar: perde-se HMR daquele
 * caminho, nao a sessao.
 */
const watcherResilience = () => ({
  name: 'watcher-resilience',
  configureServer(server: { watcher: { on: (evento: string, tratador: (erro: Error) => void) => void }; config: { logger: { warn: (mensagem: string) => void } } }) {
    server.watcher.on('error', (erro: Error) => {
      server.config.logger.warn(`[watcher] erro ignorado, o servidor de dev segue no ar: ${erro?.message ?? erro}`);
    });
  },
});

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    for (const [key, value] of Object.entries(env)) {
      if (process.env[key] === undefined) process.env[key] = value;
    }

    return {
      server: {
        port: 3000,
        host: process.env.VEL_NEMOTRON_LAB === '1' ? '127.0.0.1' : '0.0.0.0',
        proxy: nemotronLabProxy(),
        allowedHosts: ['nav.velcurriculo.com.br', 'teste.velcurriculo.com.br'],
        /**
         * `artifacts/` fica fora do watcher.
         *
         * As suites visuais (`test:docx:visual`, `test:canva:realtext`) sobem Edge/Chrome com
         * `--user-data-dir` DENTRO de `artifacts/`. O Vite vigiava esses arquivos, o Chromium
         * mantem `Default/Network/Cookies-journal` travado enquanto roda, e o `fs.watch`
         * estourava `EBUSY` como evento 'error' nao tratado: o servidor de dev morria no meio
         * do desenvolvimento, sem relacao aparente com o teste que o matou.
         *
         * Sao dezenas de milhares de arquivos de perfil que nao interessam ao HMR — o ganho
         * de nao vigiar isso e do mesmo tamanho do risco que se remove.
         */
        watch: {
          ignored: [
            '**/artifacts/**',
            '**/.codex/**',
            '**/.codex-logs/**',
            /**
             * `whisper-lab/` tambem fica fora do watcher.
             *
             * E um laboratorio de transcricao com `node_modules` proprio (449 MB) e, durante as
             * verificacoes automaticas, um perfil do Chromium (`--user-data-dir`) com milhares de
             * arquivos travados — exatamente o cenario de EBUSY descrito acima. Ele nao tem nada a
             * ver com o HMR do site: se voce quiser trabalhar nele, rode o servidor proprio dele
             * (`node whisper-lab/lab/serve.mjs`) em outra porta.
             */
            '**/whisper-lab/**',
            // Diretorios temporarios de gravacao de editores/ferramentas.
            '**/*.tmpdir/**',
            '**/*.tmp',
            // Arquivos de lock de LibreOffice e do Word.
            '**/.~lock.*',
            '**/~$*',
          ],
        },
      },
      preview: {
        allowedHosts: ['teste.velcurriculo.com.br', 'nav.velcurriculo.com.br'],
      },
      plugins: [watcherResilience(), ortAssetsPlugin(), localVercelApiPlugin(), react()],
      // O Whisper roda num Web Worker `{ type: 'module' }` que importa @huggingface/transformers.
      // O padrao do Vite 8 e `iife`, que nao combina com os imports dinamicos da biblioteca.
      worker: { format: 'es' },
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
