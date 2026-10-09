# Integração do portal: contratos, autorização e impactos

Estado atualizado em 9 de outubro de 2026, São Paulo. A adaptação local do portal foi implementada e validada. O usuário respondeu **“Remova tudo”** à pergunta sobre agendamento, projetos e assinaturas herdados do ERP: esses fluxos foram retirados, preservando as funções Vel e a personalização visual. Os trechos de planejamento abaixo registram a análise anterior; a situação atual está nesta seção. As 14 migrações foram aplicadas no Supabase remoto, com auditoria SQL e checksums conferidos; backup dispensado pelo usuário. Não houve publicação da aplicação. Consulte a [auditoria remota e suas limitações](security-remote-audit-2026-10-09.md).

## Adaptação implementada e validada

- `VelPortal` usa os contratos Vel para currículos, downloads oficiais, site, oportunidades, acompanhamento, avisos e acesso. PIN permite apenas as compras comprovadas; avisos e ações de vagas exigem conta verificada. Configurações públicas e vagas por demanda passam pela API. Não há consultas diretas a tabelas/RPCs pelo portal/customizador.
- Salvamento de vagas usa estado desejado explícito; acompanhamento usa RPC transacional e preserva decisões existentes. **Acompanhar não envia uma candidatura à empresa**: o usuário usa o link externo e pode registrar que já se candidatou. Falha ou resposta inconsistente não mostra sucesso e preserva o preenchimento.
- Renovação do token da mesma conta preserva ações/formulários; logout cancela leituras, ações e entregas pendentes. Modal nativo mantém foco e bloqueia interação com o fundo. Campos de site são isolados por perfil. Recuperação de senha por evento SDK está conectada; entrega de e-mail e retorno do provedor continuam exigindo teste integrado.
- O customizador preserva banner/imagem/vídeo/logo, cores, fontes, escala, formatos/sombra, abas, rodapé, anúncios, instalação e metadados. Banners duplicados, ordenação e visibilidade são aplicados no portal. Fontes opcionais só são requisitadas ao mudar a seleção; digitação não adiciona consultas/gravações de configuração. Rastreadores herdados sem integração foram retirados. Metadados são atualizados no navegador; isso **não comprova** indexação nem prévia de compartilhamento por robôs que não executam JavaScript.
- Imagens passam pela validação e rasterização do servidor. Vídeos MP4/WebM têm limite de 3 MB, validação estrutural e upload autorizado, sem buscar URLs nem transcodificar. Os testes verificam contêiner e limites; codecs/reprodução em dispositivos reais não foram demonstrados.
- Migração 010 implementa ações de vagas com identidade vinculada, proprietário, pagamento do anexo e concorrência. Migração 011 retira concessões de tabela/coluna e RPCs do ERP para PUBLIC/anon/authenticated, preservando dados históricos, funções servidoras e vagas publicadas do Vel. Não há exclusão de dados do banco.

Passaram: typechecks frontend (agora incluindo `portal-ui`) e API; build; testes do handler real com provedor controlado; quatro cenários de navegador (visitante, PIN, falhas/retomada e conta); cinco cenários do customizador; prévia real em iframe com remetentes inválidos, reset, duplicação, ocultação, borda zero e manifest dinâmico. Testes PostgreSQL 17 reais passaram com schema completo, aplicação repetida, acesso cruzado, papéis anon/authenticated, oito conexões concorrentes nas novas ações, PINs e permissões administrativas. Hardening e conciliação também passaram com 12 conexões por suíte. As fixtures de Auth/Supabase são controladas; não equivalem a QA remoto.

## Impacto depois da adaptação

Mesma ferramenta, build de produção local, Chrome headless, três recargas por viewport, conteúdo controlado e serviços interceptados:

| Viewport | Antes: conteúdo visível (ms) | Depois: conteúdo visível (ms) | Consultas antes → depois |
| --- | --- | --- | --- |
| Móvel 390 × 844 | 788 / 303 / 335 | 437 / 286 / 239 | 13 → 1 GET |
| Desktop 1440 × 1000 | 460 / 272 / 246 | 391 / 237 / 193 | 13 → 1 GET |

Estabilização depois: 903 / 765 / 702 ms no móvel; 787 / 731 / 671 ms no desktop. As recargas só consultam configurações; vagas carregam ao abrir a aba. Não houve erros de execução ou mutações nesse benchmark anônimo. Amostras pequenas e cache local não comprovam latência/percentis de produção. Relatórios preservados em `../artifacts/security-validation/portal-impact-before-adaptation.json` e `portal-impact-baseline.json`; relatórios de bundle antes/depois no mesmo diretório. O chunk dedicado do portal caiu de 298.883 bytes para aproximadamente 36 KB; isso não é o total transferido, pois há chunks compartilhados, CSS, fontes e outros assets.

Conexão administrativa, auditoria real e migrações estão concluídas; backup dispensado pelo usuário. Antes de publicar falta integração controlada com Auth, pagamentos, bot, storage e dispositivos, além das limitações gerenciadas registradas na auditoria. A CSP permanece em relatório até validar os recursos reais. O editor e a prévia locais não ganharam verificações periódicas ou novas consultas por edição.

## Planejamento anterior e linha de base

## Evidências e limites

O inventário AST de `PublicSite.tsx`, `StoreCustomizer.tsx` e `asaasPublicService.ts` identificou 26 tabelas, 33 pontos de escrita direta, seis RPCs legadas e 14 ações de cobrança. A auditoria de rotas encontrou 11 caminhos sem handler/reescrita no projeto, sem uma base externa configurada. São achados distintos: corrigir as rotas não resolve automaticamente propriedade, permissões ou semântica financeira. Literais dinâmicos, aliases de consultas e outros módulos exigem revisão adicional.

As migrações 008 e 009 já negam alterações financeiras diretas e identidades administrativas não verificadas no banco de teste. Ainda existem chamadores legados incompatíveis com essas restrições. A publicação conjunta do portal e dessas migrações exige adaptar e testar esses chamadores; reabrir RLS para fazer a interface funcionar não é uma solução.

As políticas e migrações do Supabase remoto ainda precisam de auditoria por conexão PostgreSQL administrativa e backup validado. A consulta remota somente leitura encontrou contratos novos ausentes. Os testes locais não demonstram a segurança ou compatibilidade do ambiente publicado.

## Implementação por fluxo

| Fluxo a preservar | Implementação proposta | Validação necessária |
| --- | --- | --- |
| Entrada, retomada e perfil | Adapter único para a identidade verificada. Reutilizar os contratos existentes de perfil e capacidades de PIN; token de perfil não vira sessão administrativa ou JWT Supabase. Vinculação por telefone/e-mail exige prova de propriedade, preservando a retomada já autorizada pelo link do WhatsApp. | Sessão expirada, logout durante consulta, duas contas, PIN inválido, conta antiga vinculada, retry e ausência de enumeração de contas. |
| Currículos pagos, downloads e site | Conectar a interface aos contratos Vel de perfil, pagamentos e sites; proprietário e snapshot pago conferidos no servidor. Reutilizar o checkout idempotente existente. | Outra conta, versão alterada, link antigo/novo e reaberto, compra já realizada, pagamento pendente/revogado, reentrega sem cobrança. |
| Conteúdo público e navegação | Projeção explícita e limitada dos dados publicados. Carregar somente o necessário à primeira aba; consultas adicionais por demanda. Cache de conteúdo público separado de respostas privadas, com invalidação ao publicar. | Visitante vê conteúdo publicado, nunca rascunhos/dados pessoais. Estados vazio, carregando, falha e retry preservados. |
| Customizador e feed administrativo | Configurações usam a API já protegida. Posts, mídias e vínculos precisam de operação autorizada no servidor e gravação transacional; `viewer` consulta e `admin`/`owner` editam. Credenciais de integrações permanecem no servidor. | Publicar/rascunho, ordenação, exclusão, rollback parcial, mídia inválida, limites, viewer tentando escrever e preview sem gravações. |
| Notificações e push | Adapter de inscrição por identidade/capacidade, remoção e envio autorizado. Nunca aceitar destinatário administrativo arbitrário do navegador. Solicitar permissão do navegador somente quando a pessoa ativa a função. | Outra conta, inscrição repetida, opt-out, endpoint inválido, limites e nenhum envio real nos testes. |
| Avaliações e solicitações | APIs validadas com moderação; estado inicial definido pelo servidor. Não aceitar aprovação, preço, crédito ou identidade fornecidos pelo remetente. | Autoaprovação, destinatário forjado, payload excessivo, duplicação, acesso cruzado e conteúdo público sanitizado. |
| Agendamento, propostas e assinaturas do ERP | Catalogar cada tela/ação e a finalidade no produto Vel antes de substituir seu backend. Essas operações têm semântica própria; não equivalem automaticamente a uma compra Pix de currículo. Se forem mantidas, exigem contratos autenticados e transações próprios. | Preservação funcional demonstrada por cenários existentes; nenhum sucesso fictício, consumo de crédito no navegador ou rota de compatibilidade permissiva. |

As 14 ações financeiras inventariadas são: `createSubscription`, `getMySubscription`, `cancelMySubscription`, `pauseMySubscription`, `getMyPaymentHistory`, `updatePaymentMethod`, `reactivateSubscription`, `reactivateWithSavedCard`, `changePlan`, `cancelPendingPlanChange`, `retryPayment`, `syncCustomerData`, `updateAuthEmail` e `changeUnit`. A ausência do backend dessas ações não autoriza removê-las silenciosamente nem restaurar o ERP completo. A decisão de domínio precisa ficar explícita na implementação de cada fluxo.

O plano prioriza login/retomada, currículo pago e customizador, que já têm contratos Vel. Em seguida, conteúdo/feed/notificações e os fluxos legados que permanecerem no produto. Cada adapter será ligado à interface somente quando seu contrato, autorização e testes estiverem prontos. Evitar adicionar novas funções Vercel independentes: usar o roteamento existente, respeitando o limite de funções e mantendo o contrato do bot.

## Linha de base medida

Build de produção servido por Vite preview local, Chrome headless, três recarregamentos por viewport. Dados vazios controlados e APIs externas interceptadas; nenhuma conta, cobrança ou mensagem real. Medição final feita em 8 de outubro de 2026 às 22h56, São Paulo.

| Viewport | Primeiro conteúdo visível, três amostras (ms) | Estabilização, três amostras (ms) | Consultas de dados por recarga |
| --- | --- | --- | --- |
| Móvel 390 × 844 | 788 / 303 / 335 | 1279 / 798 / 800 | 13 GET |
| Desktop 1440 × 1000 | 460 / 272 / 246 | 894 / 748 / 750 | 13 GET |

As 13 consultas carregam configurações e 12 relações legadas, inclusive agenda e feed já na abertura. Oportunidade a medir: reunir a projeção pública necessária ao início e adiar consultas de abas ainda fechadas. A redução de requisições é uma hipótese de melhoria; os números atuais não demonstram ganho futuro. Cache aquecido afeta as amostras seguintes, e a rede de produção não foi medida. Nenhum erro de execução ou escrita foi observado nesse cenário anônimo controlado. Fluxos autenticados e conteúdo real precisam de fixtures próprias.

## Critérios antes e depois

1. Reexecutar a mesma linha de base com build, Chrome, fixtures e viewports iguais. Registrar primeira abertura e cache aquecido separadamente, consultas, bytes transferidos, erros e latência de API. Expandir amostras para comparar medianas e percentis; não decidir por uma única medição.
2. Acrescentar fixtures de usuário autenticado, admin e viewer com dados realistas e rede controlada. Medir login/retomada, primeira aba, troca de abas, salvar customizador, publicação e reabertura. Não incluir tokens/conteúdo pessoal nos relatórios.
3. Exigir zero novas requisições por alteração no editor/prévia e nenhuma verificação periódica de segurança. O acesso protegido será conferido no servidor no momento da operação. Downloads repetidos reutilizam o arquivo depois da autorização.
4. Validar com duas identidades e acesso direto ao banco: leitura pública intencional, operações privadas por proprietário, viewer sem escrita, finanças apenas pelo servidor, transações concorrentes e falhas temporárias negando acesso protegido.
5. Exigir todos os fluxos preservados sem sucesso fictício ou passos novos de login para links válidos do WhatsApp. Corrigir regressões antes de ligar o adapter seguinte. A auditoria de rotas deve deixar de apontar caminhos usados sem backend; remover um literal para esconder uma função quebrada não satisfaz esse critério.
6. Validar Supabase, Mercado Pago, bot, storage e navegadores/dispositivos reais em ambiente integrado controlado antes da publicação. Só então promover a CSP completa de relatório para aplicada, após tratar violações legítimas.

## Reprodução local

Usar o Node 22 declarado no projeto. O inventário não precisa de servidor; o benchmark precisa de um build servido localmente, Playwright e Chrome disponíveis. A URL padrão deve ser substituída pela porta de QA escolhida.

```powershell
npm run audit:portal:routes
npm run audit:portal:contracts
$env:PORTAL_IMPACT_URL = 'http://127.0.0.1:3006/'
$env:PORTAL_IMPACT_ENV = 'Production build served by local Vite preview; Chrome headless; intercepted empty controlled data; no real user or provider'
npm run test:portal:impact
```

O benchmark aceita apenas URL local de loopback, sem credenciais. Relatórios fora do repositório: `../artifacts/security-validation/portal-routes.json`, `portal-contracts.json` e `portal-impact-baseline.json`. A auditoria de rotas retorna falha enquanto houver lacunas. O benchmark atual cobre somente a montagem anônima; ele não deve ser apresentado como aprovação dos demais fluxos.
