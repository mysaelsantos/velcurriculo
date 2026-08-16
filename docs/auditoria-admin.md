# Auditoria Admin Supabase

## Decisoes

- Fonte unica do admin: Supabase.
- Auth admin: Supabase Auth + tabela `admin_users`.
- Realtime: Broadcast privado como invalidacao, seguido de refetch pequeno.
- Dashboard: carrega agregados por RPC, nunca snapshots completos.
- Dados legados: podem ser descartados, mas a migracao atual e nao destrutiva.

## Achados

| Severidade | Achado | Status | Evidencia | Aceite |
| --- | --- | --- | --- | --- |
| P0 | Dashboard buscava `leads.select('*')` com `full_data_backup`, gerando ~34 MB para 243 leads | corrigido | `leads_full_1000` mediu ~25.8s e 33.9 MB | Dashboard principal nao retorna `full_data_backup` |
| P0 | Painel misturava Firebase/Firestore com Supabase | corrigido em v2 | `AdminDashboardV2` usa Supabase Auth e `/api/admin/*` | Admin abre sem Firebase |
| P1 | Calculos de KPI eram feitos no browser | corrigido em v2 | RPC `admin_dashboard_summary` | Browser recebe summary pronto |
| P1 | Sem realtime real no admin Supabase | corrigido em v2 | Broadcast `admin:dashboard` | Mudanca dispara refetch |
| P2 | Tailwind CDN em producao | corrigido | Tailwind local via PostCSS | Console sem warning CDN |
| P2 | Icones PWA faltando no build | corrigido | PNGs copiados para `public/` | Manifest nao retorna 404 |
| P1 | Migration podia disparar updates/notificacoes ao ser reaplicada | corrigido | Upserts usam `is distinct from` | Reaplicar schema nao cria `admin_notifications` |

## Checklist

- [x] Criar schema admin limpo.
- [x] Separar lead leve de snapshot pesado.
- [x] Criar RPCs de summary, listas e atividade.
- [x] Criar API admin consolidada no router existente para respeitar limite Vercel.
- [x] Criar painel React novo.
- [x] Adicionar realtime por invalidacao.
- [x] Remover Tailwind CDN.
- [x] Corrigir assets do manifest.
- [x] Aplicar migration no Supabase de producao.
- [x] Configurar `ADMIN_EMAILS` na Vercel para bootstrap do primeiro admin.
- [x] Validar realtime em producao com usuario temporario.
- [x] Validar que usuario autenticado sem admin recebe 403.
- [ ] Criar usuario Supabase Auth admin definitivo.

## Comandos

- `npm run typecheck`
- `npm run build`
- `npm audit --omit=dev`
- `npm run db:apply:supabase`

## Evidencias

- `admin_dashboard_summary(2026-04-23, 2026-05-23)`: ~3,8 KB, sem `full_data_backup`.
- `/api/admin/dashboard` sem token: 403.
- `/api/admin/dashboard` com admin temporario: 200.
- `/api/admin/leads?limit=50` com admin temporario: ~15 KB, sem `full_data_backup`.
- Usuario autenticado sem registro em `admin_users`: endpoint 403, RPC direta negada.
- Realtime privado `admin:dashboard`: `SUBSCRIBED` e recebeu broadcast de `leads_light`.
- Reaplicar `supabase/schema.sql`: nao criou notificacoes novas.
