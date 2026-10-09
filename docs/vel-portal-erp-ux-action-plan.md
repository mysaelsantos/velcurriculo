# Vel Portal ERP UX Action Plan

> Atualização de 8 de outubro de 2026: o conteúdo abaixo registra o plano e as evidências históricas da cópia do ERP. O plano de segurança aprovado depois substituiu a decisão de manter `erp-interface-copy` intacto; os componentes necessários foram extraídos para `portal-ui`. As marcações antigas de conclusão remota não comprovam a aplicação das migrações de segurança atuais. A sondagem atual encontrou contratos de banco ausentes e 11 rotas legadas sem implementação neste repositório. Para o estado atual, critérios de publicação e próxima frente, consultar [revisão de segurança](security-hardening-2026-10-08.md) e [plano de integração e impactos](portal-integration-impact-plan-2026-10-08.md).

Documento vivo para guiar a copia fiel da experiencia publica/admin do ERP para o Vel Curriculo. Cada etapa so deve avancar quando houver evidencia tecnica registrada.

## Decisoes

| Decisao | Status | Evidencia |
| --- | --- | --- |
| Cópia fiel primeiro | decidido | Usuario confirmou que a regra e replicar estrutura visual/UX do ERP, trocando apenas dominio/conexoes inevitaveis |
| `erp-interface-copy` fica intacto | decidido | Pasta sera referencia/ponte, sem edicoes diretas |
| Supabase Auth sera fluxo principal | decidido | Plano aprovado; PIN legado permanece temporariamente |
| Editor atual de curriculo fica intacto | decidido | Nova experiencia vive ao lado da atual ate estabilizar |
| Documento vivo e checklist sao obrigatorios | decidido | Este arquivo registra etapa, status, criterio de aceite e evidencia |

## Fontes ERP Auditadas

| Fonte ERP | Uso no Vel | Status | Observacoes |
| --- | --- | --- | --- |
| `erp-interface-copy/pages/PublicSite.tsx` | Base visual/UX do portal cliente | auditado inicial | Fonte do app isolado, hero, fluxo por abas, modais, toasts, PWA e perfil |
| `erp-interface-copy/pages/StoreCustomizer.tsx` | Base visual/UX do admin customizer | auditado inicial | Fonte do painel de aparencia, secoes, preview responsivo e salvamento |
| `erp-interface-copy/components/mobile/MobilePwaShell.tsx` | Shell mobile/PWA | parcialmente copiado | Bottom nav, modal sheet, toast, install banner e platform detection ja existem em `components/portal` |
| `erp-interface-copy/components/ResponsivePhonePreview.tsx` | Preview responsivo do admin | parcialmente copiado | Ponte existe em `components/portal/ResponsivePhonePreview.tsx` |
| `erp-interface-copy/index.css` | Classes visuais public/admin | parcialmente copiado | Classes `booking-*`, safe-area, modal e navbar precisam permanecer fieis |

## Achados E Plano De Acao

| Item | Status | Criterio de aceite | Evidencia |
| --- | --- | --- | --- |
| Etapa 0 - Documento vivo | concluido | Documento criado antes de novas correcoes funcionais | Este arquivo |
| Etapa 1 - Auditoria fiel do ERP | em andamento | Componentes fonte e diferencas permitidas documentadas | Tabela "Fontes ERP Auditadas" |
| Etapa 2 - Migration e schema | concluido remoto | Migration de compatibilidade ERP aplicada no Supabase real | `npm run db:apply:supabase` executado com pooler; tabelas/RPCs validadas |
| Etapa 3 - Auth e usuarios antigos | em andamento | Supabase Auth e PIN legado entram no portal | PIN legado conectado ao backend do portal; falta validacao real com usuario antigo |
| Etapa 4 - APIs e seguranca | em andamento | Portal APIs retornam erros claros e validam ownership | `PGRST204`, token legado e ownership de candidatura corrigidos; falta validacao real contra banco |
| Etapa 5 - Portal cliente copia fiel | em andamento | `#/portal` replica estruturalmente o ERP com dominio Vel | Tela nativa descartada do entrypoint; `UserPortal` aponta para `ErpPublicSiteBridge` |
| Etapa 6 - Admin customizer copia fiel | pendente | Admin salva settings/vagas/notificacoes e preview reflete portal | Achado: admin atual ainda e bridge crua do ERP |
| Etapa 7 - Validacao por dispositivo | pendente | Typecheck/build/API/login/PWA/mobile validados | Evidencias serao registradas a cada etapa |

## Checklist Por Etapa

| Etapa | Status | Checklist |
| --- | --- | --- |
| 0. Documento vivo | concluido | Decisoes, fontes, achados e checklist criados |
| 1. Auditoria ERP | em andamento | Mapear `PublicSite`, `StoreCustomizer`, shell mobile, toast, modal, PWA, safe-area e preview |
| 2. Banco/migration | concluido remoto | Migration revisada; comando continua `npm run db:apply:supabase`; schema e camada ERP aplicados no Supabase real |
| 3. Auth/PIN legado | em andamento | Login Supabase; login PIN; vinculo por e-mail; sessao persistente; logout |
| 4. APIs/seguranca | em andamento | `PGRST204`; tabela ausente; ownership `resumeId`; erros sem 500 inesperado |
| 5. Portal fiel | em andamento | Tela nativa removida do entrypoint; falta conectar dominio Vel sem redesenhar o ERP |
| 6. Admin fiel | pendente | Portar customizer fiel; settings; abas; PWA; vagas; notificacoes; preview |
| 7. Validacao final | pendente | Desktop, mobile, iOS Safari, Android Chrome, Vite visual e Vercel Dev APIs |

## Matriz De Validacao

| Cenario | Status | Resultado esperado | Evidencia |
| --- | --- | --- | --- |
| Preview `#/portal?preview=1` | pendente | Abre sem erro e visualmente fiel ao ERP | A registrar |
| Portal real com Supabase Auth | pendente | Login, dashboard e logout funcionam | A registrar |
| Portal real com PIN legado | pendente | Usuario antigo acessa curriculos pagos | A registrar |
| Migration aplicada | concluido | Tabelas novas existem no Supabase | `store_settings`, `users`, `units`, `services`, `clients`, `calendar_events`, `feed_posts`, `client_notifications`, `push_subscriptions`, `tattoo_quote_requests` validadas via SQL |
| `/api/portal/settings` | concluido | Retorna settings do banco real | Retornou 200; chaves `navbar.default_tab=agendar`, `navbar.tab_order=["agendar","historico","feed","planos","perfil"]`, `theme.primary_color=#00BF62` |
| `/api/portal/me` | pendente | Retorna profile, curriculos, site, vagas e avisos | A registrar |
| Admin customizer | pendente | Salva settings e portal reflete | A registrar |
| Vagas | pendente | Admin publica, usuario salva e candidata | A registrar |
| PWA/mobile | pendente | Safe-area, bottom nav e install prompt corretos | A registrar |

## Evidencias

| Data | Evidencia | Resultado |
| --- | --- | --- |
| 2026-05-26 | Revisao inicial do plano | `typecheck` e `build` passavam antes desta trilha; lacunas registradas |
| 2026-05-26 | `npm run typecheck` apos Etapas 2-4 parciais | Passou; schema sincronizado, PIN legado tipado, API de candidatura com ownership |
| 2026-05-26 | Correcao de fidelidade do portal | `components/portal/UserPortal.tsx` agora exporta diretamente `ErpPublicSiteBridge`; `npm run typecheck` e `npm run build` passaram |
| 2026-05-26 | Conexoes ERP preparadas sem alterar interface | Migration `202605260001_erp_public_interface_compat.sql` adiciona tabelas/RPCs esperadas pelo `PublicSite`; endpoints `feed`, `push`, signup e guest adicionados |
| 2026-05-26 | Tentativa inicial de aplicar migration remota | Bloqueado naquele momento: `.env.local` nao possuia `DATABASE_URL`; depois resolvido com connection string do pooler |
| 2026-05-26 | Validacao local apos conexoes | `npm run typecheck` e `npm run build` passaram; warning restante vem de `lottie-web`/chunks grandes |
| 2026-05-26 | Aplicacao real no Supabase | `npm run db:apply:supabase` passou; 10 tabelas criticas e 6 RPCs do ERP validadas |
| 2026-05-26 | Endpoints compativeis | `/api/portal/settings`, `/api/feed?action=instagram-sync` e `/api/public-guest-quotes` retornaram 200 |
| 2026-05-26 | Revisao de conexoes ERP | Corrigido signup para checar erros de `clients`; `push_subscriptions` ficou idempotente; RLS de `clients`, notificacoes, push e tabelas privadas foi endurecido |
| 2026-05-26 | Validacao RLS anon | `anon` le `store_settings`; em `calendar_events`, `select('*')` recebe `42501` e apenas colunas de disponibilidade sao liberadas; `clients`, `client_notifications` e `push_subscriptions` recebem `42501` |

## Lacunas Residuais

| Lacuna | Impacto | Proxima acao |
| --- | --- | --- |
| Disponibilidade autenticada ainda depende da consulta direta do ERP | Para fechar a leitura publica ampla sem editar a UI copiada, `anon` agora le so colunas de disponibilidade. Usuario autenticado tem leitura completa apenas dos proprios eventos. | Se aparecer conflito de disponibilidade quando o cliente logado agenda, criar camada RPC/view e trocar somente a conexao interna, mantendo a interface intacta. |
