# Supabase migration

Run `schema.sql` in the Supabase SQL editor before enabling the Vercel endpoints. The canonical schema includes the user portal ERP UX tables (`store_settings`, `user_notifications`, `push_subscriptions`, `job_posts`, `saved_jobs`, `job_applications`).

To apply from the terminal, set `DATABASE_URL` to the Supabase pooler connection string and run:

```bash
npm run db:apply:supabase
```

Required Vercel environment variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `SUPABASE_PDF_BUCKET` defaults to `pdf-renders`
- `MERCADO_PAGO_ACCESS_TOKEN`
- `MERCADO_PAGO_WEBHOOK_SECRET` to validate Mercado Pago webhook signatures
- `APP_BASE_URL` for the public Vercel URL used in Mercado Pago `notification_url`
- `DEEPSEEK_API_KEY` for resume extraction, writing and skills
- `DEEPSEEK_MODEL=deepseek-v4-pro`
- `GEMINI_API_KEY` for OCR on images and scanned PDFs
- `VITE_PDF_ENGINE=new` to enable the new PDF preview/download path

The service role key must stay server-only. Do not expose it with a `VITE_` prefix.

Plain `npm run dev` already serves the `/api/*` routes locally: `server/dev/viteLocalApiPlugin.ts` runs the functions in `api/` inside the Vite dev server and applies the `rewrites` from `vercel.json`. Use `npm run dev:vercel` only when you need to reproduce the exact Vercel environment.
