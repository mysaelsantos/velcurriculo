# Auditoria PDF + Supabase/Vercel

Documento vivo para guiar a reestruturacao do motor PDF, pagamento, cupons e migracao Supabase/Vercel. Cada item so deve sair de "pendente" quando houver evidencia tecnica registrada.

## Decisoes

| Decisao | Status | Evidencia |
| --- | --- | --- |
| Preview v1 usa PDF real com marca d'agua | decidido | Evita divergencia com o download sem entregar PDF limpo antes do pagamento |
| Download limpo exige token curto emitido pelo backend | decidido | Token nasce apos pagamento aprovado no backend |
| PDF limpo renderiza snapshot pago, nao payload arbitrario | decidido | Snapshot e `resume_hash` sao salvos na criacao do Pix |
| Polling de pagamento exige `externalReference` + `statusSecret` | decidido | Evita que `paymentId` sozinho emita token |
| `statusSecret` nao trafega em query string | decidido | Polling passa a usar POST JSON com `Cache-Control: no-store` |
| Erro de autorizacao do novo motor nao cai no legado | decidido | Legado fica restrito a `VITE_PDF_ENGINE !== "new"` ou modo dev explicito |
| Motor legado permanece como fallback | decidido | Remocao so depois de comparacao real e rollback definido |
| Service role do Supabase fica so em Vercel | decidido | Nenhuma variavel `VITE_` pode conter chave sensivel |

## Achados P0

| Item | Status | Arquivo | Criterio de aceite | Evidencia |
| --- | --- | --- | --- | --- |
| Preview nao pode retornar PDF limpo | concluido | `App.tsx`, `api/pdf/preview.ts`, `api/pdf/render.ts` | Preview retorna `watermarked: true`; render limpo exige token | `npm run test:pdf` e `npm run test:security` |
| Render limpo nao pode ser publico | concluido | `api/pdf/render.ts`, `server/supabase/renderTokens.ts` | Sem `renderToken` valido retorna 403 | `npm run test:security` |
| Render pago nao pode aceitar curriculo arbitrario | concluido | `api/create-pix-payment.ts`, `api/pdf/render.ts`, `server/supabase/transactions.ts` | Download limpo carrega `resume_snapshot` aprovado no backend | Render limpo ignora `resume` do cliente |
| Status de pagamento nao pode emitir token so por `paymentId` | concluido | `api/get-payment-status.ts`, `components/PixModal.tsx`, `App.tsx` | Polling exige `paymentId`, `externalReference` e `statusSecret` | `npm run test:security` valida 401 sem `statusSecret` |
| Bypass por download de curriculo salvo | concluido | `components/MyResumesModal.tsx`, `App.tsx` | "Baixar PDF" inicia fluxo pago quando snapshot difere | `npm run test:security` valida que `exportToPdf` nao e passado direto ao modal |
| Falha de autorizacao nao pode acionar motor legado | concluido | `App.tsx`, `services/pdfService.ts` | Erros do motor novo param o fluxo pago e mostram erro | Catch do novo motor retorna antes do caminho jsPDF |
| Preview deve voltar a ser protegido apos edicao pos-pagamento | concluido | `App.tsx`, `components/ResumePreview.tsx` | Protecao usa snapshot atual pago, nao booleano de sessao | `isPaidForCurrentResume` deriva de `paidSnapshotKey === resumeSnapshotKey(resumeData)` |
| Edicao/refresh enquanto Pix esta aberto nao pode trocar snapshot pago | concluido | `App.tsx`, `components/PixModal.tsx` | Sucesso do Pix usa snapshot pendente criado no inicio do pagamento | Sessao Pix guarda apenas metadados; restore exige `resumeSnapshotKey` igual ao curriculo atual/progresso pendente |
| Pix antigo nao pode sobrepor Pix novo | concluido | `components/PixModal.tsx` | Sessao salva so e restaurada quando `paymentId` bate com o Pix atual | `npm run test:security` valida descarte de sessao incompatível |
| Venda nao pode ser criada pelo cliente | concluido | `api/mercadopago/webhook.ts`, `server/supabase/transactions.ts` | Venda nasce de pagamento aprovado verificado no backend | `trackSale` client-side e ignorado no backend |
| Token consumido nao pode travar re-download | concluido | `api/pdf/render.ts`, `server/supabase/renderTokens.ts` | Token so vira usado apos render/persist bem-sucedido | `claimRenderToken` + `completeRenderTokenClaim` |
| Pix nao pode ser criado sem Supabase transacional | concluido | `api/create-pix-payment.ts` | Backend falha fechado antes de criar pagamento orfao | `npm run test:security` valida 503 sem service role |

## Achados P1

| Item | Status | Arquivo | Criterio de aceite | Evidencia |
| --- | --- | --- | --- | --- |
| Cupom invalido nao vira preco cheio silenciosamente | concluido | `api/create-pix-payment.ts` | Cupom invalido retorna 400 | `npm run typecheck` |
| Uso de cupom precisa ser transacional/idempotente | em andamento | `server/supabase/coupons.ts`, `server/supabase/transactions.ts`, `supabase/schema.sql`, `supabase/migrations/202605220001_pdf_snapshot_authorization.sql` | Webhook duplicado nao duplica uso | RPC aplicada no Supabase e sinalizacao em `raw_payment.coupon_redemption`; falta teste concorrente real contra Supabase |
| Fallback nao atomico de cupom precisa sair | concluido | `server/supabase/coupons.ts` | Falha da RPC nao pode voltar para update concorrente em producao | `npm run test:security` valida ausencia de fallback nao atomico |
| Cupom falho nao pode bloquear cliente pago | concluido | `server/supabase/transactions.ts` | PDF segue liberado; transacao recebe pendencia operacional quando possivel | `raw_payment.coupon_redemption.status = failed` quando RPC falha/retorna false; falha ao registrar nao bloqueia estatistica/entrega |
| Foto nao pode causar SSRF/payload gigante | concluido | `server/pdf/resumePdf.ts` | URL externa bloqueada; data/local com limite | `npm run test:pdf` valida fixture `external-image-blocked` |
| Webhook nao pode aceitar assinatura ausente em producao | concluido | `api/mercadopago/webhook.ts` | Sem `MERCADO_PAGO_WEBHOOK_SECRET` em producao falha fechado | `signatureIsValid` falha em `VERCEL_ENV=production`/`NODE_ENV=production` |
| Falha interna do webhook nao pode impedir retry | concluido | `api/mercadopago/webhook.ts`, `scripts/security-smoke.ts` | Erro ao buscar/sincronizar pagamento retorna 500, nao 200 | `npm run test:security` valida ausencia de acknowledge falso |
| Webhook URL precisa ser publica e confiavel em producao | concluido | `api/create-pix-payment.ts` | Sem `APP_BASE_URL` em producao, Pix nao e criado | `npm run test:security` valida 503 antes do Pix |
| `statusSecret` nao deve aparecer em logs/URL | concluido | `api/get-payment-status.ts`, `components/PixModal.tsx`, `App.tsx` | Status usa POST JSON; GET retorna 405 | `npm run test:security` valida ausencia de `get-payment-status?` no App |
| Falha de Storage nao pode consumir token pago | concluido | `api/pdf/render.ts`, `server/supabase/pdfStorage.ts` | Render pago exige persistencia antes de marcar token como usado | `persistPdfRender(..., { requireStorage: true })` |
| Dependencias vulneraveis precisam de plano de upgrade | concluido | `package.json`, `package-lock.json`, `vite.config.ts` | `npm audit` completo sem vulnerabilidades; sem `npm audit --force` cego | `npm audit` = `found 0 vulnerabilities`; `@google/genai`, `@vercel/node`, `firebase`, `firebase-admin` e Netlify legado removidos; `jspdf`, `pdfjs-dist`, Vite e Tailwind atualizados |

## Achados P2

| Item | Status | Arquivo | Criterio de aceite | Evidencia |
| --- | --- | --- | --- | --- |
| Funcoes Supabase precisam de `search_path` e grants | concluido | `supabase/schema.sql`, `supabase/migrations/202605220002_grants_and_stats_rpc.sql` | RPCs com schema explicito e revoke/grant | SQL aplicado e validado no Supabase; migration incremental criada para grants/RPC |
| Schema precisa funcionar em instalacao limpa e migracao incremental | concluido | `supabase/schema.sql` | Colunas novas usam `alter table ... if not exists` | Revisao SQL apos correcao de ordem |
| Mudancas novas precisam de migration versionada | concluido | `supabase/migrations/202605220001_pdf_snapshot_authorization.sql` | Snapshot/token/claim/RLS/RPC aplicaveis sem recriar schema | Migration inclui claim fields, indices, RLS, RPC de cupom e revokes |
| Admin ainda depende de Firebase | concluido | `components/AdminDashboardV2.tsx`, `api/profile.ts`, `server/supabase/admin.ts` | Endpoints Vercel/Supabase substituem Firestore no painel ativo | Admin ativo usa Supabase Auth e `/api/admin/*`; rota Firebase antiga `admin-dashboard` removida |
| CDN/runtime legado precisa ser isolado | em andamento | `index.html`, `components/QRCode.tsx`, `components/PixModal.tsx` | QRCode/PDF.js sem CDN; Tailwind CDN marcado para fase propria | QRCode usa pacote `qrcode`; PDF.js ja vinha de `pdfjs-dist`; Tailwind CDN ainda legado |
| Testes PDF precisam medir seguranca/layout | em andamento | `scripts/pdf-fixtures.ts`, `scripts/security-smoke.ts` | Fixtures cobrem marca, token, imagem, QR e paginas | Falta teste concorrente real de cupom/webhook contra Supabase |
| Diagnostico do motor PDF precisa refletir layout real | concluido | `server/pdf/resumePdf.ts`, `scripts/pdf-fixtures.ts` | `qr.safeZone.right` acompanha margem do template; secao vazia nao e emitida | Fixture `classic-no-photo-one-qr` e `blank-language-does-not-render-section` |
| Preview legado nao pode ficar preso no demo nem cortar segunda pagina | concluido | `App.tsx`, `components/ResumeForm.tsx`, `components/ResumePreview.tsx`, `components/QRCode.tsx`, `config/qrConfig.ts` | Ao clicar Comecar, dados demo saem imediatamente; edicoes espelham no preview antes da paginacao; paginas sao montadas por secoes com orcamento de altura; primeira pagina reserva so a coluna do QR quando o conteudo entra na faixa vertical dele; safe zone do QR e padronizada entre templates com padding vertical de 14px e horizontal de 8px; spacer alinhado ao tamanho visual do card; linhas em flex adicionam so o respiro horizontal mais 6px de folga, sem duplicar a largura do QR; configuracao de QR saiu do componente para estabilizar HMR | `npm run test:security` valida reset do demo, espelhamento imediato, paginacao estruturada, safe zone vertical/horizontal separada, spacer padronizado, flex protegido e QR sem posicionamento absoluto interno |

## Checklist Por Fase

| Fase | Status | Checklist |
| --- | --- | --- |
| 1. PDF seguro | concluido | `api/pdf/preview`, `api/pdf/render` protegido, marca d'agua, bloqueio SSRF |
| 2. Pagamento seguro | concluido | transacao pendente com snapshot, webhook, status autenticado, render token escopado e sem bypass frontend conhecido |
| 3. Cupons/Supabase | em andamento | RPC transacional, indices, constraints, RLS e grants aplicados; falta teste concorrente real com webhook/cupom |
| 4. Testes e rollout | em andamento | fixtures, smoke security, build, typecheck; falta Vercel dev e teste real Mercado Pago |
| 5. Migracao Admin/legado | concluido | Admin ativo e MyCouponsPage migrados para Supabase/Vercel; Netlify functions, Firebase client/admin e auto setup Firestore removidos |

## Testes Obrigatorios

| Comando/Cenario | Status | Resultado esperado |
| --- | --- | --- |
| `npm run typecheck` | concluido | Sem erros TypeScript frontend/backend |
| `npm run test:pdf` | concluido | Fixtures geram PDFs e validam marca/limites basicos |
| `npm run test:security` | concluido | Preview marcado, render sem token bloqueado, status POST, Pix sem snapshot, sem fallback legado, sem snapshot completo no localStorage, webhook interno retryable |
| `npm run build` | concluido | Build Vite conclui sem aviso de chunk acima de 500 kB |
| `npm audit` | concluido | `found 0 vulnerabilities` |
| Webhook duplicado | pendente | Uma venda, um consumo de cupom |
| Foto por URL externa | concluido | Fixture `external-image-blocked` validou warning diagnostico |
| Preview DOM legado apos edicao | concluido | Pagina 2 aparece quando necessario; QR fica dentro da area util e nao sobrepoe conteudo |
| Migracao Firebase -> Supabase | concluido | Dry-run, import real e contagem direta no Supabase batem |

## Rollout

1. Manter `VITE_PDF_ENGINE=new` como feature flag.
2. Manter `supabase/schema.sql` e migrations versionadas sincronizados antes de novos deploys.
3. Validar Pix/cupom/token em ambiente de teste com URL publica, pois Mercado Pago nao chama `localhost`.
4. Manter fallback legado ate o novo fluxo passar nos testes manuais e automaticos.

## Evidencias Recentes

| Evidencia | Resultado |
| --- | --- |
| Deploy Vercel `dpl_6L7LFgGGPyxCHgVXQKgBGStJdTXW` | Pronto e aliasado para `https://velcurriculo.vercel.app` |
| `POST /api/pdf/preview` em producao | `200`, `watermarked: true`, `pages: 1` |
| `POST /api/create-pix-payment` vazio em producao | `400`, falha antes de criar cobranca |
| `POST /api/mercadopago/webhook` sem assinatura em producao | `401`, assinatura obrigatoria |
| Supabase service role local | Tabelas principais e RPC `increment_daily_stat` acessiveis |
| Vercel logs | Sem erros nos ultimos 10 minutos apos deploy |
| Import Firebase -> Supabase | `239` leads, `22` transactions, `82` stats_daily, `1` stats_general, `2` coupons, `4` reviews, `2` bug_reports e `0` withdraw_requests |

## Pendencias

- Revogar/girar a service account Firebase usada na migracao, pois a chave privada foi compartilhada fora do painel.
- Planejar upgrades maiores sem pressa: React 19, Tailwind 4, pdfmake 0.3 e pdfjs 5.
- Executar teste concorrente real de cupom/webhook contra Supabase aplicado.
- Netlify functions removidas apos deploy Vercel validado; manter Vercel como unica runtime backend.
- Substituir Tailwind CDN por pipeline local quando a fase visual for planejada.
