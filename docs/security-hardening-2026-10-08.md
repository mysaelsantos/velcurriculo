# Segurança — implementação local e publicação em etapas

## Estado ao concluir a auditoria, antes da publicação

Atualizado em 9 de outubro de 2026: a CLI oficial foi autorizada e a auditoria SQL real foi concluída. As 14 migrações de segurança foram aplicadas e seus checksums conferidos no projeto Vel Currículo, sem backup por dispensa expressa do usuário. Consultas anônimas às credenciais agora são negadas. Aplicação e bot continuam no workspace, sem deploy. Resultado, evidências e limitações do Storage gerenciado/Security Advisor estão na [auditoria remota](security-remote-audit-2026-10-09.md). As seções de revisão abaixo registram o estado de cada rodada anterior.

Não publicar o frontend ou o backend isoladamente antes da migração e da validação integrada. Os downloads locais oficiais agora dependem das tabelas novas; testar checkout conectado ao banco antigo não representa um ambiente integrado pronto.

## Mudanças

- Downloads oficiais da Vel, editor clássico, perfil e site publicado pedem autorização em `/api/profile?route=download-authorize`. O servidor verifica a transação e o snapshot. `localStorage` apenas conserva provas e estado de apresentação. Não concede pagamento.
- PDF, PNG e Word são gerados no servidor a partir do snapshot pago, com armazenamento privado e cache por hash, formato e versão do motor. Os três formatos faltantes compartilham o mesmo cálculo de layout. A nova entrega verifica autorização e emite URLs de cinco minutos; arquivos em cache não são recriados.
- O contrato do bot continua usando os mesmos endpoints e campos antigos. `requestKey` é adicional, persistido antes da chamada pelo bot atualizado. Referência, segredo e resposta da criação de Pix são reutilizados; respostas armazenadas são cifradas com AES-GCM. Mercado Pago recebe a mesma chave de idempotência. O webhook continua verificando HMAC e consultando o provedor; confere referência, valor em centavos, moeda e metadados de produto/snapshot quando presentes.
- Os links do WhatsApp mantêm formato e validade, com reabertura sem login. A situação textual `pago` não autoriza arquivos: conversa, prova da transação e versão precisam conferir. Currículo reiniciado ou alterado não assume autorização anterior.
- Cupons públicos retornam apenas código, tipo, valor e atividade. PINs de afiliados são derivados por scrypt com salt; os PINs de teste antigos são invalidados. A API administrativa permite redefinição com seis a oito dígitos. Os hashes existentes de PINs de clientes continuam compatíveis; a derivação passou a ser assíncrona.
- `viewer` consulta; somente `admin` e `owner` alteram dados administrativos. Metadados editáveis do usuário não concedem papéis. E-mails de autenticação precisam estar confirmados; a associação de perfis não assume um perfil vinculado a outra conta. Tokens de configuração de PIN são consumidos atomicamente.
- Migração revoga acesso direto a entidades privadas e escrita de avaliações/bugs. Avaliações recebidas pela API sempre entram com `approved=false`. Reserva de saque e contadores compartilhados são atômicos. Novas tentativas inválidas de autenticação são contadas por conta/IP e por IP, com janela temporária.
- Limites configuráveis, validação de tamanho/estrutura e erros sem detalhes internos. Cotas de chat, importação e voz foram preservadas. Falhas de verificação não liberam operações. Logs de erros registram operação e código limitado, sem mensagens, pilhas, PINs ou tokens.
- Cabeçalhos `nosniff`, política de referências e CSP. A política completa fica em **Report-Only** durante a validação; a política parcial aplicada já restringe objetos, URL base e enquadramento. Relatórios não incluem caminhos, consultas ou amostras de código. Câmera, microfone, workers, WASM e o iframe do customizador foram considerados.
- Impressão da prévia não paga tem CSS nas duas interfaces. Os interceptadores antigos de teclado/foco foram retirados. Não há vigilância de capturas ou promessa de impedir reconstrução da prévia.
- O customizador salva configurações e imagens pela API com autorização administrativa; imagens são rasterizadas e publicadas como PNG, mensagens do iframe conferem origem e remetente. RPCs legados passam a respeitar RLS; leituras públicas excluem senhas, configurações sensíveis e rascunhos.
- Portal e customizador foram extraídos para `portal-ui/`, com manifesto de 28 arquivos. Código, backend e configurações exclusivos do ERP saíram do repositório. Backup recuperável fora do repositório: `../artifacts/erp-interface-copy-recoverable` e ZIP dos arquivos versionados.
- Atualizações compatíveis de dependências. `npm audit` passou com zero ocorrências no lockfile resultante. Dois patches locais estão documentados em `vendor/SECURITY-PATCHES.md`; esse resultado não substitui a revisão dos patches. Transformers permanece em 3.8.1 para preservar a voz; Tailwind permanece na série 3.

## Revisão e correções posteriores

Foram encontradas e corrigidas lacunas na primeira implementação. As migrações originais foram preservadas; as correções adicionais ficam em `202610080002_payment_reconciliation.sql`, `202610080003_permission_guards.sql` e `202610080004_profile_capabilities.sql`, incluídas nos dois scripts de aplicação.

| Problema encontrado | Correção e validação |
| --- | --- |
| Aprovação gravada antes de cupom/estatísticas; interrupção podia deixar efeitos incompletos | RPC transacional confirma pagamento, cupom, contadores e evento juntos. Uma falha controlada no evento desfaz tudo; nova tentativa conclui sem duplicar. |
| Consulta de pagamento repetia provisionamento e sobrescrevia nome/site; criação concorrente podia duplicar currículo | Provisionamento trava transação e perfil, cria um currículo uma vez e preserva configurações existentes. Testados pedidos simultâneos, edição entre consultas e recuperação após falha. |
| Retomada do checkout validava novamente cupom já consumido/desativado ou preços alterados | Identidade do pedido usa a intenção original; respostas completas são reutilizadas antes de validar cupom. Recuperação usa o valor validado da transação anterior e a mesma chave do provedor. |
| Evento atrasado podia reaprovar pagamento reembolsado ou trocar vínculo de um pagamento rejeitado | Conciliação verifica vínculo em todos os estados, considera data do provedor e impede reativar estorno. Testados referência, valor, produto, moeda, snapshot e eventos fora de ordem. |
| Links de configuração de PIN diferentes podiam sobrescrever uma credencial; interrupção consumia link sem salvar PIN | Consumo do token e criação do hash são atômicos, com trava do perfil. Links antigos não substituem PIN configurado. Testadas falha, repetição e disputa entre links. |
| E-mail digitado no checkout não prova identidade, mas o PIN concedia acesso a todas as compras com esse e-mail | Sessões de PIN ficam restritas a pagamentos comprovados. A configuração vincula o PIN à compra; comprovantes locais adicionais são verificados no servidor. Dados de outra compra ficam ocultos, inclusive nome e site; alteração de site usa RPC atômica e confere a propriedade do site atual. A conta inteira requer autenticação com e-mail confirmado. |
| Reservas parciais do cache ficavam presas quando outra aquisição falhava | Aguarda o resultado de todas as aquisições e libera as reservas incompletas que pertencem à chamada. Teste de falha parcial confirma a liberação. |
| PDF legado não tinha cache; entrega não repetia verificação de pagamento após renderização | Cache privado também no PDF legado, mantendo resposta e bytes; consulta final de pagamento antes de devolver arquivos. Testado reembolso durante preparação. |
| Finalização de pedido/token podia relatar sucesso sem atualizar registro de sua propriedade | Atualizações verificam retorno do registro; perda de propriedade retorna erro temporário. |
| Concessões herdadas de PUBLIC, grants de coluna e políticas permissivas antigas podiam escapar dos revokes | Revogação adicional, políticas restritivas de aprovação/propriedade e remoção de grants de escrita por coluna. Testados grants PUBLIC e políticas antigas amplas. |
| Currículos com objetos/nulos nas listas passavam na validação, e erros externos podiam expor mensagem | Validação das estruturas antes de processamento e mensagens públicas controladas. Papéis administrativos desconhecidos são rejeitados; indisponibilidade de autenticação retorna 503. |
| Links públicos podiam aceitar esquemas executáveis | Links web no site público e na gravação de LinkedIn/portfólio aceitam somente HTTP/HTTPS, sem credenciais embutidas ou caracteres de controle. |
| Parâmetros SSL de DATABASE_URL podiam substituir a configuração segura do cliente PostgreSQL | Remoção desses parâmetros e verificação TLS explícita; URLs inválidas não aparecem em erros. O ledger e cada migração passam a confirmar na mesma transação. |

Nesta revisão passaram: 15 cenários de hardening, 8 de conciliação/configuração de PIN/propriedade de site, isolamento de compras pelo mesmo e-mail, recuperação do checkout, autorização e papéis administrativos, 29 verificações de rotas de exportação e 42 do motor Canva. Os testes usam dados controlados e não enviam cobranças reais. Os testes de banco executam PostgreSQL isolado via PGlite; promessas simultâneas nesse ambiente não substituem um teste de múltiplas conexões/instâncias no Supabase real. O teste de conciliação desativa apenas a recompilação WASM por camadas do runtime de teste, após uma interrupção nativa observada no Node 24 para Windows; isso não altera a aplicação. As mudanças não acrescentam verificações por edição na prévia.

As sessões antigas de PIN sem escopo são revogadas pela migração. O cliente envia os comprovantes salvos automaticamente ao entrar novamente; sem comprovantes, o PIN sozinho não recupera compras de outros dispositivos. O acesso integral ao perfil depende do login existente com e-mail confirmado. PINs existentes não foram apagados. Essa mudança é necessária para que uma compra feita com e-mail alheio não libere seus dados. Links de WhatsApp e downloads por comprovante continuam sem login adicional. Os fluxos do portal que dependem de identidade confirmada ainda precisam de validação integrada antes de publicar.

A próxima frente é validar as migrações e os contratos com o banco real, seguida pela adaptação autenticada dos fluxos legados do portal. A conexão PostgreSQL continua ausente. Esses itens continuam pendentes, assim como a promoção da CSP e a publicação; os testes locais não validam o ambiente remoto.

## Segunda revisão: publicação, recuperação e vínculo de identidade

Quatro falhas adicionais foram reproduzidas por testes que falharam antes da correção:

- A publicação com autenticação confirmada fazia upsert sem conferir o pagamento; a leitura pública também continuava servindo um site reembolsado. A migração `202610080005_site_entitlements.sql` centraliza a gravação, confere proprietário, produto e snapshot pago, e mantém a trava do pagamento durante a publicação. A consulta pública verifica esses vínculos em uma única chamada ao banco. PIN e identidade confirmada usam a mesma verificação; alterações locais não geram consultas adicionais.
- Downloads com bearer substituíam a prova de compra persistida, prejudicando recuperação de compras na próxima sessão. A prova de pagamento tem preferência sobre acessos temporários, inclusive quando outra aba a salvou. O bearer usado no download fica apenas em memória nessa camada; o armazenamento principal da sessão do perfil mantém seu funcionamento existente.
- Se o PIN fosse gravado e a criação da sessão falhasse, repetir o setup retornava token inválido. A retomada agora exige o token original consumido ainda válido, e-mail correspondente, o PIN já configurado e pagamento aprovado. Não redefine a credencial nem amplia o escopo de compras.
- O vínculo de identidade consultava e atualizava o perfil em chamadas separadas. Uma atualização concorrente podia substituir o vínculo lido anteriormente. A migração `202610080006_verified_profile_binding.sql` faz a associação sob trava, preserva a primeira identidade e reaproveita o mesmo perfil. Somente o servidor, após validar `auth.getUser` e e-mail confirmado, pode executar a RPC. Foi removido o fallback que ignorava a ausência da coluna de identidade.

Passaram nesta rodada: typecheck, build, imports do servidor, 15 cenários de hardening, 10 de conciliação/propriedade/publicação/vínculo de identidade, isolamento de compras, autorização de downloads, 29 verificações de rotas de exportação, recuperação de PIN e preservação de comprovantes. Os testes de PostgreSQL usam PGlite isolado; a disputa entre múltiplas conexões no Supabase continua pendente. Os scripts de aplicação incluem as duas novas migrações. Nenhuma foi aplicada remotamente.

O build conserva avisos existentes sobre tamanho de chunks e uso de eval pelo Lottie. A CSP completa continua em relatório até validar as animações e demais fluxos; a política não foi relaxada para esconder os avisos. O portal ainda contém fluxos legados que dependem de adaptação/QA autenticado. Não confundir a correção do vínculo no servidor com a conclusão desses fluxos de interface.

## Terceira revisão: configurações públicas, sessão e imagens

As falhas abaixo foram reproduzidas por testes antes da correção:

- **Configurações privadas expostas:** a filtragem por nomes suspeitos deixava passar chaves como `mercadopago.access_key`, `owner_email`, `pix_key` e `theme.access_key`. API e banco passam a permitir somente o catálogo deliberado de 161 configurações consumidas pela interface pública, incluindo variantes de seções duplicadas e visibilidade. A migração `202610080007_public_settings_catalog.sql` também revoga grants de coluna herdados e impõe uma política restritiva, mesmo na presença de políticas permissivas antigas. Não apaga configurações. A gravação administrativa rejeita chaves desconhecidas antes de alterar dados. Os dois scripts de aplicação incluem a migração; testes comparam o catálogo SQL e TypeScript para evitar divergência. Novas configurações públicas exigem atualização deliberada do catálogo e uma nova migração, preservando migrações já aplicadas.
- **Sessão descartada por falhas temporárias:** página e modal removiam o acesso salvo quando o servidor retornava erro temporário. Agora somente uma resposta 401 invalida a sessão correspondente. Erros de rede, 429, 500, 503 e JSON inválido oferecem tentativa explícita, sem consultas periódicas. Pedidos cancelados ou antigos não apagam uma sessão mais recente. Sair limpa imediatamente a interface; a revogação no servidor continua sendo tentada e depende da rede. O modal limpa dados de identidade ao reabrir sem sessão. Cache inválido ou armazenamento bloqueado não interrompem o acesso em memória.
- **SVG disfarçado de imagem raster:** declarar SVG como PNG evitava a inspeção de referências antes da rasterização. O servidor agora verifica a assinatura dos bytes, interpreta XML com a dependência corrigida já existente e rejeita codificações inválidas, recursos externos, entidades e imagens SVG aninhadas. Imagens embutidas precisam ter assinatura raster compatível e respeitar limites. PNG, JPEG, WebP, SVG normal, gradientes locais e PNG embutido válido foram preservados. Somente PNG rasterizado é publicado. O desvio de validação foi confirmado; os testes não acessaram URLs externas nem demonstraram uma exploração de rede no renderizador.

Validação final desta rodada com **Node 22.23.3**, obtido do distribuidor oficial e conferido por SHA-256: typecheck frontend/API, build, 16 cenários de hardening em PostgreSQL isolado, 10 de conciliação, 29 verificações de rotas de exportação, isolamento de perfis, retomada de PIN, vínculo de identidade, preservação de comprovantes, catálogo público, uploads e imports das 12 rotas/70 arquivos do servidor. Chrome headless exercitou a página e o modal reais com APIs controladas: falhas temporárias, recuperação, logout, 401, respostas antigas, reabertura e armazenamento indisponível. Não houve cobrança, envio de mensagem ou gravação em banco remoto. `npm audit` completo retornou zero ocorrências; a varredura de segredos no código, histórico e build não encontrou os padrões/valores pesquisados.

O teste de navegador usa `scripts/profile-browser-tests.mjs`, servidor Vite de QA e Playwright disponível no ambiente (configurável por `PLAYWRIGHT_MODULE_PATH`; origem por `PROFILE_TEST_ORIGIN`). Neste Windows foi necessário apontar `TEMP` e `TMP` do processo de teste para uma pasta gravável em `../artifacts/`; nenhuma variável permanente do sistema foi alterada. O Node 22 foi usado explicitamente, sem substituir o Node 24 instalado.

Esta rodada avançou da revisão de permissões e recuperação para a validação de uploads. Não acrescenta verificações por edição, novos passos de login ou remoção de links do WhatsApp. A auditoria remota, integração real e adaptação/QA dos fluxos legados continuam pendentes. O build ainda informa chunks grandes, `eval` no Lottie e o aviso de compatibilidade futura do carregador da configuração Vite.

## Quarta revisão: salvamento confiável e prévia do portal

Foram reproduzidos e corrigidos os seguintes problemas adicionais:

- O servidor retornava `skipped=true` com HTTP 200 quando `store_settings` não existia, e o hook do customizador mostrava sucesso. A gravação agora retorna 503 nesse caso; os clientes também rejeitam `skipped` de versões antigas e respostas 200 sem a estrutura esperada. Pedidos administrativos sem uma lista válida de configurações retornam 400, em vez de virarem uma gravação vazia bem-sucedida. Permissões de viewer/admin/owner continuam verificadas antes da operação.
- Alterar um campo enquanto a gravação estava em andamento fazia a resposta anterior apagar o indicador de pendência. Esse indicador passa a comparar o rascunho atual com os dados confirmados pela API. O cache recebe o resultado confirmado, sem uma releitura obrigatória após cada gravação; consultas anteriores em andamento são canceladas. O teste segura a primeira resposta, faz uma segunda edição e comprova que ela só deixa de ficar pendente depois da sua própria gravação.
- Uma falha no primeiro carregamento inicializava o formulário vazio e impedia recuperar corretamente a configuração depois. A inicialização agora depende de uma leitura válida; há tentativa explícita e os valores existentes são recuperados. Os campos não ficam disponíveis com defaults incompletos durante essa falha.
- Os hooks compartilhados de prévia aceitavam mensagens de outra origem, remetente nulo e valores em formatos inválidos. Um validador comum confere origem, janela pai, tipo, catálogo público, estrutura e limites. A mesma validação foi aplicada ao hook dedicado do `PublicSite`, que já conferia origem/remetente, mas não os valores. Os testes preservam a atualização imediata, seções duplicadas e limpeza da prévia.
- O iframe e o link do customizador apontavam para `#/site`, que o roteador não reconhecia: abriam o editor em vez do portal. A falha apareceu no teste com o iframe real; `#/portal` funcionava com os mesmos dados. O customizador passa a usar esse endereço, e `#/site`/`#site` são aliases compatíveis. Rotas de currículos publicados `#/site/<slug>` permanecem separadas.

A checagem global também identificou um teste novo de reabertura de cards importando tipos por um hook React, levando código de navegador para o typecheck de API. O tipo `Flow` foi extraído para `velFlowTypes.ts`, com reexportação compatível pelo hook; a fixture passou a informar explicitamente `undefined` a `periodFromExperience`. Não houve alteração na lógica dos cards, e o teste de reabertura passou.

Validação em Node 22: typecheck frontend/API e build; API de configurações e autorização administrativa; 16 cenários de hardening; imports do servidor; teste de reabertura de cards; limites/estrutura das mensagens de prévia. Chrome headless exercitou cinco cenários do customizador (gravação ignorada, resposta malformada, erro 503, edição concorrente e recuperação de carregamento), os hooks de prévia, o iframe real do portal e seus aliases, além das regressões da página e modal de perfil. APIs, autenticação, imagens e dados externos foram controlados nos testes; não houve mensagens ou cobranças reais.

As correções mantêm a edição local, o botão de salvar explícito e os links do WhatsApp. Nenhuma dependência nova foi necessária. A auditoria remota somente leitura foi tentada novamente e confirmou a ausência de `DATABASE_URL`; nenhuma migração ou publicação foi feita. Esta rodada avançou no customizador e sua ligação com o portal; não concluiu os fluxos legados de cadastro, agendamento, assinatura, notificações e feed. A sua adaptação e validação autenticada continuam sendo condição de publicação, junto da integração real descrita abaixo.

## Quinta revisão — validação com PostgreSQL e sondagem remota

Nesta rodada, a concorrência foi validada em PostgreSQL 17 real, em contêineres descartáveis ligados apenas ao loopback. Passaram os 16 cenários de hardening e os 10 de conciliação, com 12 conexões/processos independentes por suíte. O modo PGlite anterior também passou nas duas suítes, mas continua sendo uma validação distinta da concorrência real. Nenhum teste fez cobranças ou gravou dados remotos.

Uma terceira suíte instala o `schema.sql` completo, a migração de compatibilidade do portal e toda a cadeia de segurança, incluindo `202610080008_legacy_financial_guards.sql`. As interfaces Supabase de auth/storage/realtime são fixtures mínimas; não equivalem a uma instalação completa do Supabase. Essa instalação revelou uma falha que os esquemas reduzidos anteriores não detectavam: a política de propriedade permitia ao cliente alterar seus próprios créditos e aprovar a própria assinatura.

A migração 008 corrige essa falha. Um trigger com direitos do chamador protege créditos, totais, referências financeiras e identidade do cliente; criação/edição de dados pessoais continuam disponíveis. Escrita em assinaturas passa a ser exclusiva do servidor, inclusive quando existem grants de coluna herdados de PUBLIC. Os testes conferem erro PostgreSQL `42501` nas tentativas indevidas, negam alterações em outro cliente e confirmam que o papel de serviço ainda realiza operações financeiras. A aplicação dessa migração exige adaptar os chamadores legados que atualizavam créditos e consumo de assinatura no navegador; esses fluxos ainda não estão prontos para publicação.

Comandos reproduzíveis, usando Node 22 e Docker:

```powershell
powershell -NoProfile -File scripts/security-postgres-tests.ps1 -NodeExecutable node
npm run audit:security:remote
npm run audit:portal:routes
```

O runner exige banco de teste vazio, nome reservado e host local. Cria e remove apenas seus próprios contêineres, restaura a variável de conexão anterior e registra falha sem reutilizar um relatório antigo de sucesso. Os dois comandos de auditoria retornam código de saída 1 enquanto existirem as pendências descritas abaixo; isso é resultado da auditoria, não sucesso de validação integrada.

Sondagem real somente leitura em 8 de outubro de 2026, às 21h55 (São Paulo):

| Verificação | Resultado observado |
| --- | --- |
| Bucket oficial `pdf-renders` | Privado (`public=false`). |
| Consulta anônima a `coupons.pin`, sem linhas (`limit=0`) | HTTP 200; exige auditoria SQL antes de considerar a confidencialidade validada. Nenhum PIN foi lido. |
| `coupons.pin_hash` | Coluna ausente na consulta remota (`42703`). |
| PIN de perfil, token de sessão, segredo de transação e e-mail de avaliação | Consultas anônimas negadas (`42501`). |
| Configurações públicas | Consulta às colunas aceita; a filtragem das linhas ainda exige auditoria das políticas. |
| Sete RPCs novas de pagamento, provisionamento, site, identidade e catálogo público | Não aparecem no esquema da API consultado com papel de serviço. O ambiente remoto não oferece os contratos exigidos pela implementação local. |
| Histórico de migrações de segurança | Não disponível na API (`PGRST205`). |
| Conexão PostgreSQL administrativa | Ausente no workspace e na configuração de produção consultada. Nenhuma migração foi aplicada. |

A auditoria estática do portal encontrou 11 caminhos sem handler/reescrita neste repositório: `/api/asaas-public`, `/api/push`, `/api/public-guest-push-subscribe`, `/api/public-guest-quotes`, `/api/public-guest-start`, `/api/public-guest-reference-upload`, `/api/public-guest-quote`, `/api/public-guest-accept-quote`, `/api/public-guest-decline-quote`, `/api/public-client-signup` e `/api/feed`. Não existe `VITE_API_BASE_URL` externo configurado nesta execução. O inventário examina literais de código e resolução de rotas; não substitui testes de comportamento. Não foram restaurados endpoints inseguros do ERP para ocultar essas falhas.

Relatórios sem credenciais: `../artifacts/security-validation/postgres-concurrency.json`, `remote-readonly.json` e `portal-routes.json`. Também passaram typecheck frontend/API, imports de servidor e varredura de segredos. O build e os testes de navegador da quarta revisão permanecem válidos para a interface, que não foi alterada nesta rodada; não foram repetidos como se comprovassem integração remota.

## Sexta revisão — identidade administrativa, checkout e compatibilidade

Foi reproduzido um desvio entre a API administrativa e a autorização direta pelo banco: uma conta com e-mail administrativo ainda não confirmado podia satisfazer a antiga função `is_admin_user()`. A API exigia confirmação, mas RLS e broadcast não. A migração `202610080009_verified_admin_identity.sql` passa a consultar a identidade em `auth.users`, exigir e-mail confirmado e respeitar o vínculo por `user_id`. O fallback por e-mail só vale para cadastro administrativo ainda sem vínculo; uma conta inativa não consegue recorrer a outro grant por e-mail. Políticas restritivas protegem as leituras administrativas e o tópico `admin:dashboard` mesmo com políticas permissivas antigas. Viewer mantém consulta e não recebe escrita. A API também rejeita fallback por e-mail já vinculado a outra identidade.

O teste com schema completo reproduziu a permissão indevida antes da correção. Depois, passaram os cenários de identidade não confirmada, vínculo de outra conta, administrador legítimo, viewer tentando se tornar owner, conta inativa, metadados/e-mail de JWT forjados e acesso anônimo. As três suítes voltaram a passar em PostgreSQL 17 real, incluindo reaplicação da migração: 16 cenários de hardening e 10 de conciliação com 12 conexões independentes por suíte, mais schema completo com quatro conexões. As fixtures Supabase continuam mínimas. Dez verificações da API administrativa também passaram.

Dois defeitos reais de checkout foram reproduzidos: o serviço Vel enviava `coupon: null`, rejeitado pela validação, e o produto legado `pdf` era rejeitado apesar de a interface usá-lo. O editor clássico também não enviava a chave persistida de tentativa, permitindo pedidos distintos após timeout. O builder compartilhado de checkout normaliza produto/cupom e cria a chave antes do envio nos dois editores. A API aceita cupom ausente/nulo e o alias antigo `pdf`, normalizado para `pdf_only`; produtos e estruturas desconhecidos continuam negados. PDF + site permanece um produto distinto com seu preço conferido no servidor.

O teste de contrato chama o serviço Vel e o handler real de pagamento com banco/provedor simulados. Confirma tentativa repetida sem nova chamada ao provedor, mesma intenção entre os dois editores, produto/preço do site, intenção nova para snapshot/cupom diferentes, compatibilidade antiga e rejeição antecipada de entrada inválida. O editor clássico usa o mesmo builder; seu clique completo não foi exercitado nesse teste de contrato. O teste de retry Pix também passou. Não houve cobranças reais.

`npm ls` revelou dependência de React 19 em `react-leaflet`, incompatível com React 18 do projeto. A auditoria de imports confirmou que `react-leaflet`, `leaflet` e `date-fns` não eram usados nos componentes preservados; essas dependências exclusivas do ERP foram removidas. `.npmrc` voltou a verificar peers estritamente. `npm ls react react-dom --all` e a simulação de instalação limpa (`npm ci --dry-run --ignore-scripts`) passaram; a simulação não equivale a uma instalação efetiva do zero. A auditoria npm final reportou zero vulnerabilidades conhecidas.

Passaram em Node 22 os typechecks frontend/API e build, autorização de downloads, provas de download, capacidades/vínculo de perfil, retry de configuração de perfil, configurações/assets do portal e smoke de segurança. O motor servidor passou 42 verificações; rotas/exportação passaram 29, incluindo reaproveitamento sem novo upload. Os testes de navegador do customizador, perfil e comunicação da prévia também passaram com APIs controladas. O grafo do servidor alcança 12 rotas e 71 arquivos sem imports relativos incompatíveis com ESM. A varredura de segredos agora inclui também arquivos novos não ignorados, além dos rastreados, histórico e build; o relatório final não encontrou valores/padrões pesquisados. Esses resultados não aprovam integrações remotas ainda pendentes.

A próxima frente foi estudada e documentada em [integração do portal e impactos](portal-integration-impact-plan-2026-10-08.md). Além das 11 rotas ausentes, o inventário dos três módulos principais identifica 26 tabelas, 33 pontos de escrita direta, seis RPCs legadas e 14 ações de cobrança. O benchmark de build de produção local fez seis recargas, móvel/desktop, com dados vazios controlados: 13 GET em cada abertura, nenhum erro de execução e nenhuma escrita. Essa é a linha de base para adaptar os fluxos e medir redução de chamadas; não comprova desempenho em produção ou acesso autenticado.

O total emitido de JavaScript/CSS nesta revisão foi comparado ao build guardado no início: 6.246.648 para 6.292.760 bytes (+46.112, cerca de 0,74%), mantendo 38 arquivos. É o conjunto de todos os chunks, não o carregamento inicial; inclui mudanças de interface existentes no workspace e não atribui o aumento apenas à segurança. O chunk do portal permaneceu com 298.883 bytes. Não foi declarado ganho de velocidade com base nessa comparação. Ainda há avisos de chunks grandes e uso de `eval` por lottie-web; a CSP completa exige validação dessa dependência antes de ser aplicada.

Os registros históricos do plano de cópia do ERP foram identificados como tais, para não confundir marcações antigas de conclusão remota com as migrações atuais. Nenhuma migração, publicação ou alteração remota foi feita nesta rodada. Conexão PostgreSQL administrativa, backup e testes integrados continuam pendentes; adaptação dos fluxos legados continua sendo condição de publicação.

## Sétima revisão: adaptação do portal

O usuário autorizou remover os fluxos ERP (“Remova tudo”). O portal agora usa APIs Vel para compras comprovadas, site, vagas/acompanhamento e avisos. Agendamento, projetos, assinaturas, cobranças Asaas, feed/Instagram e inscrições push herdadas foram retirados. A retirada de funções legadas foi uma decisão explícita de domínio; não foi feita para esconder rotas sem implementação. Nenhum dado histórico foi apagado no banco.

A revisão corrigiu cancelamento de ações ao renovar o token, isolamento do formulário de site por perfil, respostas inconsistentes tratadas como sucesso e controles visuais sem efeito. O acompanhamento não afirma ter enviado a candidatura à empresa. O customizador conserva aparência, banners duplicados/ordenados/ocultáveis, navegação e PWA. Metadados dinâmicos são locais e não demonstram SEO/compartilhamento por robôs. Typecheck passou a incluir os módulos extraídos e revelou um índice indefinido no arraste, corrigido com validação.

Migração 010 adiciona salvamento explícito/idempotente e acompanhamento transacional, com perfil vinculado e pagamento vigente do currículo anexado. Migração 011 revoga concessões e RPCs ERP de PUBLIC/anon/authenticated, inclusive concessões de coluna herdadas, sem retirar vagas publicadas do Vel. Schema completo e reaplicação passaram em PostgreSQL 17 real; oito conexões concorrentes nas novas ações. As outras duas suítes passaram com 12 conexões cada. As migrações permanecem locais.

Passaram os testes do handler real de portal com APIs controladas (identidade confirmada, PIN sem privilégios de conta, dados inválidos, falha de RPC, links publicados e viewer sem escrita/upload), quatro cenários de Chrome para o portal, cinco para o customizador e prévia em iframe. Renovação durante save, logout com resposta atrasada, preenchimento preservado após falha e respostas malformadas foram exercitados. A projeção de PIN agora também funciona no portal, mantendo apenas compras comprovadas e nenhum dado privativo da conta; o teste anterior que exigia `null` foi substituído por verificações explícitas dessa fronteira.

Abertura anônima local passou de 13 para uma consulta GET. O chunk dedicado do portal caiu de 298.883 bytes para cerca de 36 KB. Medidas/limitações e contratos estão em [integração do portal](portal-integration-impact-plan-2026-10-08.md). Acesso remoto, pagamentos reais, entrega de e-mail, reprodução de vídeo/codecs e dispositivos continuam exigindo validação integrada; esses testes locais não demonstram que o ambiente publicado já recebeu as proteções.

## Verificação concluída

- Typecheck frontend/API, build, imports de servidor e autenticação administrativa.
- Dezesseis cenários de hardening, incluindo migrações repetíveis em PostgreSQL isolado (PGlite), concessões de anônimo/autenticado, catálogo de configurações públicas, moderação, contadores, exclusão mútua de Pix/cache e saque concorrente. O teste de saque usa sexta-feira controlada somente no banco isolado.
- Autorização de downloads: estado local adulterado, credenciais erradas, outro pagamento, versão modificada, pagamento pendente/revogado, link do WhatsApp reutilizado, indisponibilidade e viewer tentando escrever com `user_metadata.role=owner`.
- Motor Canva no servidor: 42 verificações de conteúdo, fontes, marca d'água e Word; rotas/exportação: 29 verificações, incluindo reutilização dos três arquivos e do PDF legado sem novo upload, revogação e recuperação de reservas.
- IA, importação, validação de arquivos, voz, QR Codes (2.424 verificações), chat da Vel, troca de cards e DOCX dos três modelos/múltiplas páginas.
- Bot: typecheck e 405 testes completos, incluindo pagamento, fila, handler e links; nenhuma cobrança real nem mensagem a clientes.
- Chrome headless: portal e customizador montados com APIs simuladas, sem erros de execução. Foram corrigidos os provedores de consultas e notificações necessários ao customizador. QA autenticado ainda é necessário.
- Chrome headless móvel/desktop: enquadramento, canvas preservado, edição por toque, swipe e paginação; CSS de impressão da prévia paga/não paga.
- Varredura de valores secretos configurados e padrões de chaves no código, histórico Git e build publicado: sem achados. Não registra os valores pesquisados. Não cobre segredos inexistentes na configuração atual ou formatos desconhecidos.

### Medidas locais

Mesmo Chrome headless e mesmas dependências atualizadas, código anterior em cópia isolada do HEAD versus código atual:

| Medida | Antes | Depois |
| --- | ---: | ---: |
| Carregamentos locais, três amostras (ms) | 3652 / 842 / 825 | 1166 / 815 / 814 |
| Resposta de edição, média (ms) | 1 | 2 |
| Atualização da prévia, média (ms) | 120 | 118 |
| Requisições durante 15 edições | 0 | 0 |

As amostras iniciais incluem transformação/cache do Vite e não comprovam ganho de carregamento em produção. Teste do motor real com banco/storage simulados: primeira entrega dos três formatos 1.285 ms, repetida 2 ms. A segunda leitura não fez upload nem renderização. Rede, armazenamento real e dispositivos físicos ainda precisam de medição. Artefatos detalhados: `artifacts/security-browser-performance.json`, `security-download-performance.json`, `security-audit-final.json` e `secret-scan.json`.

## Aplicação e reversão

1. Disponibilizar `DATABASE_URL` em `.env.local` ou ambiente seguro de administração. Para certificado privado, configurar `DB_SSL_CA_FILE` com a CA correta. A verificação TLS não é desativada para bancos remotos.
2. Executar `npm run db:security:audit`. O comando é somente leitura e guarda políticas, concessões/RPCs e configuração de buckets em `../artifacts/security-db/`, fora do repositório. Revisar acessos de anônimo/autenticado e preservar tabelas/conteúdos intencionalmente públicos.
3. O usuário dispensou o backup desta aplicação. Para outras execuções, registrar a decisão correspondente: `SECURITY_DATABASE_BACKUP_CONFIRMED=true` após backup confirmado ou `--without-backup` somente após dispensa expressa. O snapshot de políticas **não** é backup de dados.
4. `npm run db:security:apply` usa plano transacional único, trava, preflight de todos os checksums e histórico privado. Alternativamente, a CLI autenticada executa o SQL preparado por `scripts/security-cli-plan.ts`; o ensaio termina em ROLLBACK e a aplicação em COMMIT. Nesta rodada, ambas as etapas foram executadas e o resultado auditado. O bucket padrão é `pdf-renders`; bucket personalizado exige migração correspondente.
5. Configurar uma chave estável de pelo menos 32 caracteres em `PAYMENT_REQUEST_ENCRYPTION_KEY`, preservando-a ao rotacionar a chave de serviço. A implementação usa a chave de serviço como fallback, mas sua rotação exigiria manter capacidade de decifrar pedidos antigos. Atualizar a versão do bot preparada neste workspace. Preservar `CURRICULO_SERVICE_TOKEN` do bot igual a `SERVICE_TOKEN` no site. Testar Pix controlado, timeout/retry, webhook real do ambiente de teste e a entrega dos três formatos. Clientes de bot antigos continuam compatíveis, mas só os atualizados oferecem a nova deduplicação após timeout.
6. Aplicar frontend/backend e migrações 010/011 compatíveis: os fluxos ERP foram retirados por decisão do usuário e suas concessões/RPCs do navegador serão revogadas. Validar o portal Vel com conta verificada e PIN de compras comprovadas. Não reabrir os antigos desvios de RLS para manter uma interface antiga.
7. Publicar backend/frontend compatíveis somente depois dos testes integrados. Validar contas admin/viewer e usuários distintos, leitura direta do banco com JWT de teste, links antigos/novos, edição, importação, voz, QR, modelos, portal, customizador e site público. Medir as quatro etapas de desempenho com rede real.
8. Observar códigos de erro de autorização, 429/503, duração de entrega e diretivas CSP. Após exercitar os fluxos em navegadores suportados e resolver violações, promover a política completa de Report-Only para aplicada. Não promover apenas por ausência de relatório em testes com APIs simuladas.

Para reversão da aplicação, conservar o artefato anterior e a versão do bot correspondente; a migração adiciona tabelas/colunas compatíveis com versões anteriores. Reverter a aplicação pode reintroduzir vulnerabilidades e exige contenção dos endpoints afetados. Não recriar PINs de teste nem reabrir permissões públicas para facilitar rollback. Se for indispensável reverter dados/políticas, usar backup validado e revisão administrativa, mantendo os dados privados. O histórico de migração permite descobrir quais versões foram aplicadas.

## Pendências antes de publicar

Conexão administrativa por CLI, auditoria SQL e aplicação estão concluídas; backup dispensado pelo usuário. Permanecem as limitações gerenciadas documentadas na auditoria remota, testes integrados com Mercado Pago/bot/storage/Auth, QA autenticado real do portal/customizador/site publicado, voz/microfone, vídeo e dispositivos, promoção da CSP após observação e medições em rede real. A aplicação compatível ainda precisa ser publicada. Build e verificações locais passaram em Node 22; isso não substitui a integração no ambiente publicado.

A ausência dessas verificações não significa que o ambiente publicado já esteja seguro. Nenhuma captura universal é garantida por esta implementação.
