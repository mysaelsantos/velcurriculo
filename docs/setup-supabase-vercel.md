# Setup Supabase + Vercel

## Supabase

Criar o projeto com:

- Organization: conta principal do projeto.
- Project name: `Vel Curriculo`.
- Region: `South America (Sao Paulo)`.
- Enable Data API: ligado.
- Automatically expose new tables: desligado.
- Enable automatic RLS: ligado.

Depois que o projeto ficar pronto:

1. Abrir SQL Editor.
2. Rodar `supabase/schema.sql`.
3. Confirmar que o bucket privado `pdf-renders` foi criado em Storage.
4. Em Project Settings > API, pegar:
   - Project URL.
   - `service_role` key.

Nunca usar `service_role` com prefixo `VITE_`.

## Vercel

Variaveis obrigatorias:

- `VITE_PDF_ENGINE=new`
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_PDF_BUCKET=pdf-renders`
- `APP_BASE_URL`
- `MERCADO_PAGO_ACCESS_TOKEN`
- `MERCADO_PAGO_WEBHOOK_SECRET`
- `DEEPSEEK_API_KEY`
- `DEEPSEEK_MODEL=deepseek-v4-pro`
- `GEMINI_API_KEY` para OCR de imagens e PDFs escaneados

Status atual:

- Projeto Vercel: `velcurriculo`.
- Production URL: `https://velcurriculo.vercel.app`.
- Ultimo deploy validado: `dpl_6L7LFgGGPyxCHgVXQKgBGStJdTXW`.
- `VITE_PDF_ENGINE`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `APP_BASE_URL`, `SUPABASE_PDF_BUCKET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET`, `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` e `GEMINI_API_KEY` configuradas em Production e Development.
- Preview real validado em producao via `POST /api/pdf/preview`.
- Webhook Mercado Pago sem assinatura validado com resposta `401` em producao.
- Supabase recebeu `supabase/schema.sql`; tabelas, RLS, policies, bucket `pdf-renders` e RPC `increment_daily_stat` validados.

Para reaplicar o schema pelo terminal, exporte `DATABASE_URL` com a connection string do pooler e rode:

```bash
npm run db:apply:supabase
```

## Migracao Firebase

Status atual: import real executado e validado no Supabase com `239` leads, `22` transactions, `82` stats_daily, `1` stats_general, `2` coupons, `4` reviews, `2` bug_reports e `0` withdraw_requests.

O script local de migracao Firebase foi removido apos a importacao, junto com `firebase-admin` e o cliente Firebase do frontend, para reduzir superficie de ataque e evitar uso acidental de credenciais legadas. Novas importacoes devem ser feitas por script temporario fora do bundle do app.

Para teste local com rotas `/api`:

```bash
npm run dev
```

O `npm run dev` (ou `npm run dev:lan`, para outros aparelhos da rede) ja executa as rotas `/api/*`: o plugin `server/dev/viteLocalApiPlugin.ts` roda as funcoes de `api/` dentro do servidor do Vite e aplica os `rewrites` do `vercel.json`. Use `npm run dev:vercel` (ou `npm run dev:vercel:lan`) so quando precisar reproduzir exatamente o ambiente da Vercel.

## Checklist De Validacao

- `npm run typecheck`
- `npm run test:pdf`
- `npm run test:security`
- `npm run build`
- Preview real chama `/api/pdf/preview`.
- Download limpo chama `/api/pdf/render` com `renderToken`.
- Mercado Pago webhook aponta para `${APP_BASE_URL}/api/mercadopago/webhook?source_news=webhooks`.
