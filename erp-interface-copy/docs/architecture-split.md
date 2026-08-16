# Arquitetura alvo: frontends separados + backend unico

## Objetivo

Separar as interfaces por produto e mover as rotas server-side para um backend unico. Isso evita que cada tela nova ou webhook novo aumente a pressao sobre o mesmo projeto Vercel e permite escalar API, crons e frontends de forma independente.

## Subdominios sugeridos

| Subdominio | Responsabilidade | Estado atual |
| --- | --- | --- |
| `www.<dominio-cliente>` ou `<dominio-cliente>` | Site publico institucional, SEO e captacao | Hoje fica dentro de `pages/PublicSite.tsx` |
| `agenda.<dominio-cliente>` ou `cliente.<dominio-cliente>` | Portal do cliente: agendar, historico, planos, perfil e feed | Hoje fica dentro de `pages/PublicSite.tsx` |
| `app.<dominio-cliente>` | ERP/admin completo | Hoje fica em `App.tsx` |
| `profissional.<dominio-cliente>` | PWA mobile do profissional | Hoje fica em `pages/BarberApp.tsx` |
| `api.<dominio-cliente>` | API unica: webhooks, crons, pagamentos, fiscal, push, manifests e feed | Hoje fica em `api/*.js` |

## Estrategia de migracao

1. Manter o projeto atual funcionando.
2. Criar o backend unico reaproveitando os handlers existentes em `api/`.
3. Trocar chamadas frontend de `/api/...` para uma base configuravel, com fallback para `/api` durante a transicao.
4. Separar builds frontend em entradas independentes: admin, publico/agenda e barbeiro.
5. Publicar cada frontend em seu subdominio.
6. Apontar webhooks e crons para `api.<dominio-cliente>`.
7. Remover o workaround de `.vercelignore` quando a API estiver fora do projeto frontend.

## Backend unico

Foi criada uma base local em `server/node-api.mjs`. Ela expõe as mesmas rotas atuais (`/api/...`) a partir de um unico processo Node, permitindo deploy futuro em Railway, Render, Fly.io, VPS ou Vercel Pro com menos acoplamento ao frontend.

Rodar localmente:

```powershell
npm run api:dev
```

Variaveis importantes:

| Variavel | Uso |
| --- | --- |
| `PORT` | Porta do backend local ou hospedado. Padrao: `4000` |
| `CORS_ORIGINS` | Lista separada por virgula com os dominios permitidos |
| `VITE_SUPABASE_URL` / `SUPABASE_URL` | URL do Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Chave server-side para rotas privadas |
| `CRON_SECRET`, `PUSH_API_SECRET`, `INTERNAL_API_SECRET`, `FOCUSNFE_WEBHOOK_SECRET` | Protecao de jobs, webhooks e chamadas internas server-to-server |

## Ordem recomendada de deploy

1. Deploy do backend em `api.<dominio-cliente>`.
2. Testar endpoints criticos: `/api/manifest`, `/api/focusnfe-webhook`, `/api/push`, `/api/fiscal-emit`.
3. Atualizar webhooks externos: Asaas, Focus NFe, Instagram OAuth, push/cron.
4. Publicar `app.<dominio-cliente>`.
5. Publicar `profissional.<dominio-cliente>`.
6. Separar o portal cliente/agenda do site publico.

## Observacao sobre Cliente/Agenda

A interface de Cliente/Agenda merece um subdominio proprio. Ela nao e apenas "site publico": tem sessao, historico, perfil, planos, feed e agendamento. Por isso, a separacao mais saudavel e:

- `www` para apresentacao publica.
- `agenda` ou `cliente` para autoatendimento.
- `app` para administracao.
- `barbeiro` para operacao do profissional.
- `api` para tudo que precisa rodar no servidor.
