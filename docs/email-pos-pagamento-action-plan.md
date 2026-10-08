# E-mail do currículo após o pagamento — estudo e plano de ação

**Data:** 07/10/2026 · **Escopo:** `curriculo/` (site) · **Status:** estudo, **nenhum código alterado**.

Objetivo: quando o Pix for confirmado, enviar o currículo em PDF por e-mail para o cliente.

Este documento separa o que foi **verificado no código** (com `arquivo:linha`) do que é **proposta**.
Nomes de tabela/função propostos estão marcados como *(proposto)* para não se confundirem com o que existe.

---

## 1. O que já existe (verificado)

### Fluxo de pagamento
| Etapa | Onde | O que faz |
|---|---|---|
| Criar Pix | `api/create-pix-payment.ts:35-123` | grava transação `pending` e cria o Pix |
| Transação | `server/supabase/transactions.ts:25-58` | linha em `transactions` (`external_reference`, `customer_email`, `resume_snapshot`, `resume_hash`, `status_secret_hash`, `product`) |
| Webhook MP | `api/mercadopago/webhook.ts:47-64` | HMAC `x-signature` e chama `syncTransactionFromPayment` |
| Polling do cliente | `api/get-payment-status.ts:39-47` | se `pending`, consulta o MP e chama **o mesmo** `syncTransactionFromPayment` |
| Confirmação | `server/supabase/transactions.ts:126-227` | mapeia `approved → succeeded`, grava `approved_at`, provisiona perfil, cupom e stats |

### O gancho de idempotência já existe
`server/supabase/transactions.ts:184-190` faz a transição de forma atômica:

```ts
.update(updates).eq('id', transaction.id).neq('status', 'succeeded').select('*').maybeSingle()
if (claimed) { /* primeira e única vez */ }
```

Como `syncTransactionFromPayment` é chamado por **dois** caminhos (webhook e polling), este `if (claimed)`
é o **único ponto correto** para enfileirar o e-mail. Enviar dentro do webhook seria errado: o Mercado Pago
repete a entrega e o handler tem `maxDuration: 60`.

### PDF
- Geração: `server/pdf/resumePdf.ts:930` (`renderResumePdf` → `pdfBase64`) e `server/canva/canvaFiles.ts:104` (`renderCanvaFiles`).
- Storage: bucket privado `pdf-renders` (`server/supabase/pdfStorage.ts:4`), path `AAAA-MM-DD/<email>/<uuid>-<arquivo>` (`pdfStorage.ts:6-11`, `:40`); log em `pdf_renders` (`pdfStorage.ts:56-68`); signed URL de **1h** (`pdfStorage.ts:102`).
- Snapshot pago: `findTransactionSnapshotForRender(paymentId, resumeHash)` (`transactions.ts:110-124`).
- Token de download: `render_tokens` é **de uso único e expira em 15 min** (`server/supabase/renderTokens.ts:5`, `:17`) → **não serve para link de e-mail**.
- Render server-side: `api/pdf/render.ts:23-86` (protegido por `renderToken`).

### O que NÃO existe
- **Zero** infraestrutura de e-mail na API deste app: nenhuma dependência de e-mail em `package.json`, nenhuma
  variável em `.env.example`/`.env.local`. `ADMIN_EMAILS` é só allowlist de bootstrap de admin
  (`server/supabase/admin.ts:22-23`), **não** é remetente.
- Ressalva: existe código de e-mail **dentro do app ERP copiado** em `erp-interface-copy/`
  (`erp-interface-copy/server/handlers/send-fiscal-email.js`, `focusnfe-webhook.js`, com
  `RESEND_API_KEY`/`SENDGRID_API_KEY`). É outro app — serve como referência, não como infraestrutura deste.
- O cliente faz polling do status a cada **3s** (`components/PixModal.tsx:231-233`) e `get-payment-status`
  emite um `renderToken` **novo a cada chamada** (`api/get-payment-status.ts:62`) — é ali que o estado do
  e-mail precisa aparecer.
- **Zero** `crons` nos `vercel.json` (nem do site, nem do bot).
- Extensões no banco: apenas `pgcrypto` (`supabase/schema.sql:1`) — sem `pg_cron`/`pg_net`.

### O vizinho já resolveu o mesmo problema
`automacao-whatsapp/` cobra R$ 5 e entrega o PDF **sem cron da Vercel**: usa **pg_cron + pg_net dentro do
Supabase** (7 jobs, três de 1/min — `automacao-whatsapp/ARQUITETURA.md:45-55`), com o segredo no **Vault**.
Compartilha o **mesmo projeto Supabase** e o **mesmo bucket `pdf-renders`** que o site.
O transporte dele é 100% Evolution API (`automacao-whatsapp/automation-app/src/app/api/outbox/route.ts:116-134`)
— **não há nada de e-mail para reaproveitar, só o padrão de fila/retry/idempotência.**

---

## 2. Transporte: Hostinger Mail API (verificado na doc oficial do SDK)

| Item | Fato |
|---|---|
| Endpoint | `POST https://api.mail.hostinger.com/api/v1/mailboxes/{mailboxResourceId}/send` |
| Auth | `Authorization: Bearer <token>` (token por caixa) |
| Sucesso | **204 sem corpo** — chamar `response.json()` lança |
| Remetente | **não existe campo `from`**: o remetente é a caixa autenticada; só `displayName` |
| Corpo | `to[]`, `subject`, `text`, `html`, `cc[]`, `bcc[]` |
| **Anexo** | **suportado**: `attachments: [{ filename, content, contentType, cid, encoding }]`, `content` em **base64** por padrão |
| `text` | a API **não gera** a parte texto sozinha → mandar `text` **e** `html` sempre |
| Cota | `GET /api/v1/mailboxes/{id}/quota` devolve uso de armazenamento e de **mensagens** |
| Limite de requisições | cabeçalhos `x-ratelimit-limit` / `x-ratelimit-remaining` |
| Bounce | existe `WebhooksApi` (eventos) — permite tratar devolução por webhook |

Consequência prática: **o PDF pode ir anexado**, que é exatamente o pedido ("enviar os currículos por e-mail").
A cota **não precisa ser contada em SQL** (como o Vinnx faz): dá para ler o uso real na `QuotaApi`.

---

## 3. Desenho proposto

```
Pix aprovado
   │
   ▼
syncTransactionFromPayment()  ── if (claimed) ──►  email_enqueue()      [1x por venda]
   (webhook MP ou polling)                              │
                                                        ▼
                                        email_outbox (pending)  ← Supabase
                                                        │
                        pg_cron 1/min ──► POST /api/email-worker (Bearer CRON_SECRET)
                                                        │
                                        1. email_claim(10)   [FOR UPDATE SKIP LOCKED]
                                        2. renderiza/anexa o PDF do snapshot pago
                                        3. Hostinger Mail API (204 = enviado)
                                        4. email_finish(sent | failed)
                                                        │
                                                        ▼
                                        status de volta para a tela / admin
```

### 3.1 Fila *(proposto)* — `supabase/migrations/2026XXXXXXXX_email_outbox.sql`

O repo já versiona migrations em `supabase/migrations/` (10 arquivos), então a fila entra como migration.

Tabela `email_outbox` *(proposto)*:

| coluna | nota |
|---|---|
| `id uuid pk` | |
| `transaction_id uuid` | FK `transactions(id) ON DELETE CASCADE` |
| `dedupe_key text UNIQUE` | ex.: `curriculo-pago:<transaction_id>` — impede 2º e-mail para a mesma venda |
| `to_email text`, `subject text` | |
| `status text` | `pending \| processing \| sent \| failed \| dead_letter \| skipped` |
| `attempts int`, `available_at timestamptz` | recuo exponencial |
| `lease_token uuid`, `lease_until timestamptz` | worker atrasado não sobrescreve |
| `pdf_storage_path text` | caminho no bucket, para não renderizar 2x |
| `error_code text`, `last_error text`, `created_at`, `finished_at` | |

RPCs *(proposto)*: `email_enqueue(...)`, `email_claim(p_limit)`, `email_finish(p_id, p_lease, p_outcome, p_error_code)`
— todas `SECURITY DEFINER` com `set search_path = ''`, `REVOKE` de `anon`/`authenticated` e `GRANT` só para
`service_role`, seguindo o que o repo já faz nas tabelas `wa_*` e nas funções de `supabase/schema.sql`.

### 3.2 Transporte *(proposto)* — `server/email/hostingerMail.ts`

Segue o padrão de `server/mercadopago/client.ts` (módulo de domínio em `server/`):

- `sendResumeEmail({ to, subject, html, text, attachments })`;
- trata **204** como único sucesso; nunca lança, devolve `{ ok, error }` com código estável
  (`MAIL_AUTH` 401, `MAIL_MAILBOX_FORBIDDEN` 403, `MAIL_RATE_LIMITED` 429, `MAIL_UPSTREAM` 5xx, `MAIL_INVALID_MESSAGE` 422);
- timeout com clamp;
- respeita `x-ratelimit-remaining` para se autolimitar em vez de descobrir no 429;
- `html` + `text` sempre juntos.

### 3.3 Worker *(proposto)* — `api/email-worker.ts`

1. `email_claim(10)`;
2. para cada item, garante o anexo: se `pdf_storage_path` existe, baixa do bucket; se não,
   `findTransactionSnapshotForRender` → `renderResumePdf` → `persistPdfRender` → grava o path;
3. envia pela Hostinger com o PDF anexado;
4. `email_finish`;
5. autenticado por `Authorization: Bearer $CRON_SECRET` (mesmo padrão de segredo de serviço já usado em
   `server/http/protection.ts` com `SERVICE_TOKEN`).

`api/**/*.ts` já herda `maxDuration: 60` e o `includeFiles` de fontes/wasm (`vercel.json:5-10`) — o worker
que renderiza PDF não precisa de configuração extra.

### 3.4 Agendamento — decisão que define o custo

| Opção | Frequência | Exige Vercel Pro? | Observação |
|---|---|---|---|
| **A. pg_cron + pg_net no Supabase** | 1/min | **Não** | é o que o bot já faz (`ARQUITETURA.md:45-55`); exige habilitar as extensões (hoje só há `pgcrypto`) e guardar o segredo no Vault |
| B. `crons` no `vercel.json` | `*/2 * * * *` | **Sim** | 1 cron só, mas a Vercel Hobby **recusa qualquer expressão mais frequente que 1x/dia** e falha o deploy |

**Recomendação: A**, por consistência com o ecossistema já existente e por não introduzir dependência de plano.

### 3.5 Anexo ou link?

- **Anexo** resolve o pedido e não depende de token. Renderizar com `renderResumePdf` (pdfmake) é o caminho
  seguro; `renderCanvaFiles` gera PDF+PNG+DOCX e é mais pesado.
- **Link** exigiria um token novo: `render_tokens` é de uso único e morre em 15 min (`renderTokens.ts:5,17`).
  O padrão de token longo **já existe no repo**: `profile_setup_tokens` (`supabase/schema.sql:151-159`) —
  espelhar essa tabela para um `email_download_tokens` *(proposto)* é mais barato que inventar outro mecanismo.
  Alternativa ainda mais simples: `createSignedUrl` de 7 dias no bucket (`pdfStorage.ts:102` já usa, hoje com 1h).
- **Recomendado: anexo + link de 7 dias** ("baixe novamente quando quiser").

### 3.6 Semântica de status — não mentir

`api/get-payment-status.ts:57-71` hoje responde `succeeded` + `renderToken` e o cliente baixa na hora.
Com e-mail assíncrono, a resposta deve carregar o estado do e-mail (`queued`/`sent`/`failed`) e a tela deve
dizer "estamos enviando para <e-mail>" — **nunca "enviado"** antes de o worker confirmar.
`queued ≠ sent`.

---

## 4. Arquivos afetados

| Arquivo | Ação |
|---|---|
| `supabase/migrations/2026XXXXXXXX_email_outbox.sql` | **novo** — fila, RPCs, RLS/grants |
| `server/email/hostingerMail.ts` | **novo** — transporte |
| `server/email/resumeEmail.ts` | **novo** — assunto + HTML/texto |
| `server/supabase/emailOutbox.ts` | **novo** — enqueue/claim/finish |
| `server/supabase/transactions.ts` | **+1 chamada** dentro do `if (claimed)` (linha ~194) |
| `api/email-worker.ts` | **novo** — worker do cron |
| `api/get-payment-status.ts` | expor estado do e-mail |
| `.env.example` | novas chaves |
| tela de sucesso do Pix (`App.tsx`) | texto do estado real |
| `supabase/schema.sql` | *(opcional)* refletir a tabela nova |

### Envs novas
`HOSTINGER_MAIL_TOKEN` (sensível), `HOSTINGER_MAIL_MAILBOX_ID`, `HOSTINGER_MAIL_TIMEOUT_MS` (padrão 8000),
`EMAIL_FROM_NAME` (o `displayName`, ex.: `VelCurrículo`), `CRON_SECRET`.
`APP_BASE_URL` já existe e é o que monta os links.

---

## 5. Fases

| Fase | Entrega | Como provar |
|---|---|---|
| **F1** | fila + worker + Hostinger, anexando o PDF, só para `pdf_only` | 1 compra real de R$ 5 → 1 e-mail com PDF anexado; reenviar o webhook do MP não gera 2º e-mail |
| **F2** | `pdf_plus_site`: PDF + link do site no mesmo e-mail | compra do produto com site |
| **F3** | bounce/descadastro: webhook da Hostinger → supressão *(proposto: `email_suppression`)* | simular bounce 5.x.x e conferir que a fila não tenta de novo |
| **F4** | reenvio manual no admin + métrica de entrega | painel `admin/pdfs` já existe; somar o estado do e-mail |

---

## 6. Riscos e pontos de atenção

1. **Venda sem snapshot.** `syncTransactionFromPayment` também **insere** transação quando não encontra uma
   (`transactions.ts:145-162`) — nesse caminho não há `resume_snapshot` e o e-mail não tem o que anexar.
   Enfileirar só quando `resume_snapshot` existir; senão registrar `NO_SNAPSHOT` e não gastar tentativa.
2. **Dupla entrega.** O melhor padrão disponível é o próprio CAS de `transactions.ts:184-190`; o bot
   (`repositorio.ts:99-116`) **não** tem claim atômico e por isso pode entregar 2x. A fila proposta evita isso
   com `dedupe_key UNIQUE` + claim por lease.
3. **PII em repouso.** O corpo do e-mail e o `resume_snapshot` são dados pessoais: prever poda
   (o bot já faz retenção LGPD diária por cron — `automacao-whatsapp/supabase/retencao.sql`).
4. **Cota da caixa.** Starter = 1.000 mensagens/dia por caixa (janela rolante de 24h, contada à parte para
   entrada e saída); cada venda = 1 mensagem. Só passa a apertar com volume muito alto — e a `QuotaApi`
   permite ler o uso real em vez de estimar.
5. **Reputação do domínio.** Como o envio sai da caixa da Hostinger, publicar **SPF, DKIM e DMARC** antes da
   F1 — sem isso, currículo em anexo cai em spam com facilidade.
6. **Migrations sem crons versionados.** No bot os jobs de pg_cron foram criados à mão e só existem em prosa
   (`README-DEPLOY.md:658,667`). Aqui vale versionar o `cron.schedule` na migration.

---

## 7. Portabilidade do código do Vinnx — validado em 07/10/2026

A pergunta "o código já está pronto no repo vinnxbarber, então é só copiar?" foi checada item a item.
Resultado: **o transporte é o único pedaço que vem quase pronto — e nem ele atende o caso, porque não
manda anexo.**

| Peça do Vinnx | Tamanho | Serve aqui? |
|---|---|---|
| `server/lib/hostinger-mail.mjs` | 206 linhas | **Sim, base** — mas **não tem anexo**: o corpo é só `{to, subject, text, html, displayName}` (0 ocorrências de `attachment`/`filename`/`contentType`). Precisa **+~40 linhas** para `attachments` |
| `server/lib/mail-identity.mjs` | 196 linhas | **Sim** — 8 exports de saneamento/identidade; o transporte depende dele |
| `supabase/migrations/20260920030000_platform_email_outbox.sql` | 379+ linhas | **Não aplica.** Depende de `tenant_context_is_global()`, `current_tenant_id()`, `tenant_operational_available()`, `tenant_platform_tables`, `tenant_platform_functions`, `tenant_sweep()` — **0 ocorrências de "tenant"** no schema/migrations do VelCurrículo. Reescrever single-tenant fica **~140 linhas** |
| `server/lib/platform-email-runner.mjs` | 362 linhas | **Não.** É feito para *link* de DANFE (`{{DANFE_URL}}` + porta `assinarDanfe`), ondas, cota e `tenant_id`. Aqui o caso é o oposto: **renderizar e anexar** |
| `server/lib/email-template.mjs` | 401 linhas | **Não.** Branding/i18n/tenant. Aqui basta um HTML simples (~60 linhas) |

### O que falta e **não está** no Vinnx
1. **Anexo no transporte** — a API da Hostinger suporta (`V1SendAttachment`), a implementação do Vinnx não usa.
2. **Renderizar o PDF dentro do worker** — o Vinnx não renderiza; ele assina uma URL que já existe.
3. **Token de link longo** — `render_tokens` daqui é single-use e de 15 min.
4. **TypeScript**: `tsconfig.api.json` inclui **apenas `**/*.ts`** (e `strict: true`). Copiar `.mjs` faz o
   arquivo **escapar do `npm run typecheck`** — roda, mas ninguém valida. A conversão `.mjs` → `.ts` tipado
   é trabalho real, ainda que pequeno.
5. **SPF/DKIM/DMARC** e a caixa.
6. **`pg_cron`/`pg_net` habilitados** (hoje só `pgcrypto`) — ou aceitar Vercel Pro.

### O que já está pronto do lado de cá (e é a parte difícil)
- O **gancho idempotente** existe: `transactions.ts:184-190`. É **1 chamada**.
- O **padrão de fila com claim/retry** existe e é comprovado em produção no bot (`pg_cron`, `wa_messages`).
- O **PDF** já é gerado server-side (`renderResumePdf`) e já vai para bucket privado.

**Estimativa honesta: ~1 dia de trabalho para a F1**, não meia hora. É um trabalho pequeno, mas é
*portar + completar*, não *copiar*.

## 8. Custo incremental
| Item | Custo | Quando |
|---|---|---|
| Supabase | sem custo novo (pg_cron/pg_net incluídos); Pro só pela operação (backup/pausa/500 MB) | — |
| Vercel | **R$ 0** na opção A; Pro (US$ 20/mês) se escolher cron da Vercel | decisão da §3.4 |
| Hostinger | 1 caixa; Starter (1.000/dia) sobra para 1 e-mail por venda | F1 |
| Código | ~4 arquivos novos + 1 chamada em `transactions.ts` + 1 migration | F1 |
