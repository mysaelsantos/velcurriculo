# Pendências do Supabase: estudo com acesso pelo terminal

## Implementação após autorização

O usuário assumiu a configuração da automação de e-mail. SMTP, hooks de envio e confirmação de e-mail foram preservados. As demais alterações foram autorizadas e aplicadas pelo terminal:

- Auth: mínimo nativo de oito caracteres; destino padrão `https://app.velcurriculo.com.br/auth/callback`; retornos exatos dos dois domínios de produção e das portas locais 3000/3005/5173. Endereços anteriores do portal continuam autorizados para compatibilidade. GET posterior confirmou a configuração.
- Portal: callback usa pathname, que permanece depois de o SDK consumir o fragmento. A intenção de recuperação é capturada antes da inicialização do SDK e só abre o formulário após sessão de conta disponível. Recuperação prevalece sobre PIN previamente salvo; fragmento sem sessão não concede acesso. Foi removido o log de navegação que podia registrar o fragmento com tokens.
- Migração `202610090002`: helper administrativo movido, mantendo OID, implementação e dependências de RLS/Realtime. Teste em PostgreSQL 17 com oito conexões confirmou leitura administrativa, viewer sem escrita, negação de outra identidade e broadcast. Ensaio remoto com rollback passou antes do commit.
- Migração `202610090003`: pg_net 0.20.0 recriado em `extensions`, sem CASCADE. Os seis produtores foram pausados e retomados por um runner com finally. A transação preservou respostas e posição da sequência, verificou fila vazia, jobs sem execução ativa, contratos e permissões efetivas de funções/tabelas/sequências. O primeiro ensaio detectou a diferença entre ACL explícita e ACL padrão: a comparação foi corrigida para ACL efetiva canônica, mantendo a verificação de permissões. Novo ensaio passou antes da aplicação. Verificação posterior: seis jobs ativos, um worker, fila vazia e 1.152 respostas preservadas.
- Proteção HIBP: tentativa de habilitação via API retornou 402 com a exigência de Pro ou superior. Não foi feita contratação nem alteração de plano. O recurso continua pendente; o Advisor agora apresenta somente esse aviso.

Os testes de callback exercitam roteador e SDK reais com rede controlada: recuperação, recuperação com PIN salvo, cadastro e ausência de sessão. Não enviam e-mails. Testes completos do schema continuam aprovados após incluir as duas migrações; contratos da extensão foram ensaiados no Supabase real, pois a instalação descartável de PostgreSQL não contém pg_net/supautils. Evidências adicionais: `auth-config-applied-sanitized.json`, `private-helper-applied.json`, `pg-net-dry-run.log`, `pg-net-apply.log`, `pg-net-resume.log`, `database-verification-after-controls.json` e `supabase-advisors-after-controls.json` em `../artifacts/security-validation/`.

As seções seguintes conservam o diagnóstico e a proposta anteriores à implementação. A chave independente de Pix, QA com pagamentos/mensagens controlados e promoção da CSP permanecem frentes separadas, sem declaração de conclusão por esses testes.

### Publicação e verificação final desta etapa

Primeira publicação desta etapa: `dpl_6gMcYHdwmJuJDKa4uLU7uHaZu7rv`, estado READY. O teste real encontrou um retorno vazio que selecionava Vel no domínio principal: o callback foi incluído na seleção inicial de tela em index.tsx e ganhou um quinto cenário de regressão. Os cinco cenários de callback com rede controlada e quatro regressões do portal passaram; typecheck aprovado. A publicação corretiva usa o mesmo pacote isolado do HEAD anterior com apenas os arquivos desta etapa; alterações simultâneas em VelApp, VelSteps e vel.css foram preservadas no workspace. O build inclui importação ESM nativa das doze APIs.

Sondagens reais em produção: raiz, callback nos dois domínios e APIs públicas de configurações/vagas retornaram 200 com `nosniff`. Nova consulta remota confirmou seis tarefas ativas, fila vazia, worker `pg_net 0.20.0 worker` e 28 respostas HTTP 200 nos dez minutos anteriores. Esses resultados verificam execução técnica; não demonstram entrega de mensagens a clientes nem pagamentos reais.

Publicação corretiva final: `dpl_78og2Jkp1a1L5TFbbTbGcGinaJMp`, READY. Chrome em produção confirmou o portal montado nos callbacks dos dois domínios, sem erros de execução e sem formulário de recuperação para visitante sem sessão. Evidência: `../artifacts/security-validation/auth-controls-production-smoke.json`. A entrega real de e-mails permanece aguardando a configuração assumida pelo usuário.

## Estado atual e escopo

Estudo em 9 de outubro de 2026. Consultas SQL em transações `READ ONLY`, sondagens HTTP sem linhas e consultas GET à Management API oficial. Depois da orientação do usuário, todo acesso administrativo continuou pelo terminal; nenhum chamado, mensagem, cobrança, alteração de plano ou mudança de configuração foi executado. O token fornecido não foi salvo no repositório nem nos relatórios. Os relatórios de configuração usam uma lista explícita de campos permitidos e excluem credenciais SMTP, segredos OAuth e JWT.

**Site e bot já foram publicados.** O registro da publicação confirma os commits `5df36395bde9df712ba17583beb3250d0892ecb4` e `921b114f0a1792dd35b73cb9d930bba5c497f06f`, vinte verificações HTTP e três cenários de navegador aprovados. Os relatos anteriores de ausência de deploy descrevem a etapa anterior à publicação. Pagamentos reais, mensagens a clientes e diagnóstico autenticado do bot ainda não foram validados.

## Achados confirmados

| Frente | Estado observado | Consequência / próximo passo |
| --- | --- | --- |
| URLs de Auth | `site_url=http://localhost:3000`; lista adicional vazia | Configurar o destino de produção e autorizar os retornos exatos usados pelo portal. O código envia `location.origin + '/#/portal'`; validar o retorno tanto no domínio principal quanto em `app.velcurriculo.com.br`. |
| Senhas de conta | Mínimo no servidor: seis caracteres; formulário de cadastro/recuperação: oito | O mínimo do formulário é contornável. Alinhar a regra nativa do Auth a oito, preservando entrada das contas existentes e sem acrescentar requisitos arbitrários de composição. |
| Confirmação de e-mail | Habilitada; SMTP próprio e hook de envio desabilitados | Há uma pendência funcional real de cadastro/recuperação. Configurar envio transacional e validar entrega controlada; manter confirmação de e-mail. |
| Serviço padrão de e-mail | Limite configurado: dois envios por hora | Não atende a cadastro/recuperação de produção. O serviço padrão também restringe destinatários à equipe, segundo a documentação oficial. Não tentar resolver desabilitando confirmação. |
| Senhas vazadas | `password_hibp_enabled=false` | Preferir a proteção nativa do Auth. A documentação a disponibiliza no Pro ou superior. Consulta ao plano da organização com o token fornecido retornou 403: disponibilidade na conta ainda não confirmada. |
| Renovação de sessão | Rotação de refresh token habilitada; intervalo de reutilização: dez segundos | Preservar e exercitar reabertura, renovação concorrente e logout; não reduzir esse intervalo sem demonstrar compatibilidade. |
| Data API | Schemas expostos: `public,graphql_public`; search path adicional: `public,extensions` | Search path não equivale a schema exposto. Manter `storage`, `net`, `auth`, `cron` e `extensions` fora da exposição. Sondagens de todos os cinco retornaram 406/PGRST106. |
| Papéis do navegador | `anon` e `authenticated`: NOLOGIN, sem superusuário, sem bypass de RLS e sem memberships | As concessões internas SQL não comprovam acesso direto pelo navegador. Preservar esses controles e testar as APIs efetivamente acessíveis. |
| Funções públicas acessíveis | Apenas `is_admin_user()` e `is_public_portal_setting(text)`; nenhuma contém SQL dinâmico | Não foi identificado um RPC público genérico de execução de SQL. O resultado é uma revisão dos grants/código, não uma garantia contra toda vulnerabilidade futura. |
| Views públicas | Nenhuma view/materialized view com SELECT para os papéis do navegador | Não foi encontrado esse caminho de acesso indireto aos schemas internos. |
| Storage | RLS em todas as tabelas auditadas; arquivos pagos bloqueados por política restritiva | Preservar o bucket privado, autorização de entrega e políticas; testar operações reais com usuários diferentes. As 18 concessões internas amplas continuam presentes e não foram declaradas revogadas. |
| Chave de pedidos Pix | `PAYMENT_REQUEST_ENCRYPTION_KEY` ausente na lista de produção da Vercel | O código usa a chave de serviço como fallback. Preparar chave independente com compatibilidade dos pedidos já cifrados antes de alterar o ambiente. |

A CLI instalada oferece `config push`, mas não um comando de leitura de Auth. A configuração foi consultada pelo PowerShell usando GET na Management API oficial; o banco e o Advisor foram consultados pela CLI oficial autenticada. Não é necessário usar o painel ou abrir chamados para esses caminhos.

## Avisos do Advisor e a abordagem adequada

A consulta atual retornou três avisos, todos WARN, sem erros nesse relatório. Isso não equivale a ausência de vulnerabilidades.

### pg_net no schema public

Versão instalada e disponível: **0.20.0**, proprietário `supabase_admin`, extensão não relocável. Foi confirmado que `pg_net` está na lista de extensões privilegiadas do `supautils`. A documentação oficial prevê recriação no schema `extensions`; o código oficial do `supautils` explica a delegação de criação, atualização e remoção dessas extensões. Portanto, a ausência de ownership direto de `postgres` não basta para concluir que essa operação exige suporte. Ainda precisa de ensaio no ambiente compatível antes de execução real.

**Não remover como se estivesse sem uso.** Existem seis tarefas ativas usando `net`:

| Tarefa | Frequência |
| --- | --- |
| monitor-whatsapp | A cada cinco minutos |
| limpeza-pgnet | Diariamente às 06:20, na expressão configurada do cron |
| outbox | A cada minuto |
| resumo-diario | Diariamente às 23:00, na expressão configurada do cron |
| documentos-whatsapp | A cada minuto |
| pagamentos-whatsapp | A cada minuto |

Há também `retencao-lgpd`, diária, sem referência direta a `net`. Não foi atribuída uma zona horária a essas expressões sem conferir a configuração efetiva do scheduler.

Nas duas amostras, a fila estava vazia e havia 1.152 respostas HTTP armazenadas, todas com status 200 e sem timeout. Isso confirma atividade, mas não demonstra entrega a usuários nem saúde de todos os endpoints. Conteúdos, URLs, cabeçalhos e corpos não foram lidos. A auditoria de dependências encontrou objetos auxiliares internos; a busca em funções e gatilhos da aplicação não encontrou chamadas a net, além da função interna de concessões. Chamadas indiretas/dinâmicas e outros consumidores devem ser verificadas no ensaio.

Abordagem proposta: reproduzir a versão e os grants atuais; conferir dependências e tarefas em execução; suspender brevemente os produtores necessários preservando seus estados; drenar e conferir a fila sob controle de concorrência; recriar sem CASCADE na mesma versão; conferir assinaturas, grants, worker e schemas; retomar os jobs e verificar execução e entrega. A recriação apaga respostas armazenadas, conforme a documentação; a necessidade de conservá-las deve ser tratada explicitamente. Nenhuma dessas operações foi executada neste estudo.

### is_admin_user() executável por authenticated

A execução é usada por RLS e Realtime. A função retorna um booleano, exige identidade confirmada/vínculo administrativo, tem search_path vazio e não usa SQL dinâmico. Não remover EXECUTE nem trocar para SECURITY INVOKER só para eliminar o aviso.

Uma melhoria possível é mover o helper para um schema privado não exposto, preservando a função e suas dependências, sem wrapper público. O código de produção não chama esse RPC diretamente; as referências encontradas estão nas políticas e nos testes. Ensaiar políticas, broadcast e leitura de admin/viewer antes de aplicar uma nova migração. As migrações já aplicadas e seus checksums devem permanecer intactos.

### Proteção contra senhas vazadas

A configuração nativa pode ser gerenciada pela API, sem suporte. A elegibilidade de plano ainda precisa ser confirmada; não foi feita atualização de plano nem tentativa de contornar a restrição.

Uma checagem adicional no formulário usando Pwned Passwords é viável e preserva privacidade por hash parcial, mas não substitui proteção nativa: o cliente pode chamar o Auth diretamente. O password verification hook recebe identificação do usuário e resultado booleano, não a senha original; não oferece, sozinho, uma substituição transparente desse recurso. Não recomendar troca de toda a autenticação apenas para apagar o aviso.

## Ordem recomendada para a próxima implementação

1. Corrigir destinos de Auth e alinhar o mínimo de senha no servidor. Configurar SMTP/hook com o serviço transacional disponível; validar cadastro, confirmação e recuperação em contas controladas. Não ampliar permissões públicas nem desabilitar confirmação.
2. Separar a chave de cifragem dos pedidos Pix: definir formato/versionamento, leitura compatível de pedidos antigos e migração/retries concorrentes antes de trocar o segredo. Acrescentar uma variável nova sem esse cuidado torna respostas idempotentes antigas indecifráveis.
3. Validar dois usuários distintos, admin/viewer, PIN, storage e entrega de PDF/Word/PNG; exercitar conciliação, webhook, timeout, retries e links WhatsApp antigos/novos no ambiente de QA. Não enviar mensagens ou criar cobranças reais sem destino/escopo controlados autorizados.
4. Mover o helper administrativo para schema privado após ensaio. Tratar a instalação de pg_net preservando os seis jobs; manter os schemas internos fora da Data API. As permissões dos objetos gerenciados continuam registradas como residuais, sem inventar uma revogação.
5. Confirmar elegibilidade de HIBP e habilitar a proteção nativa quando disponível. Validar relatórios CSP, Lottie, voz/WASM/worker, imagens e iframe antes de promover a política completa para aplicada.

Edição e prévia permanecem locais: nenhuma etapa propõe verificações periódicas ou uma consulta por alteração do currículo. SMTP e senhas afetam cadastro/recuperação; a manutenção de pg_net afeta jobs de servidor e exige coordenação para não interromper entregas.

## Evidências e fontes

Evidências sanitizadas em `../artifacts/security-validation/`: `supabase-config-study-sanitized.json`, `supabase-controls-study-private.json`, `supabase-cron-study-private.json`, `supabase-extension-controls-study-private.json`, `supabase-api-controls-study.json`, `supabase-advisors-study-private.json` e `production-release-summary.json`. A consulta anônima ao OpenAPI retornou 401; não foi interpretada como prova de ausência de RPCs. O inventário de funções veio do PostgreSQL.

- [Management API: leitura de Auth](https://supabase.com/docs/reference/api/v1-get-auth-service-config) e [atualização de Auth](https://supabase.com/docs/reference/api/v1-update-auth-service-config).
- [Destinos de confirmação/recuperação](https://supabase.com/docs/guides/auth/redirect-urls) e [SMTP de produção](https://supabase.com/docs/guides/auth/auth-smtp).
- [Senhas e disponibilidade de HIBP](https://supabase.com/docs/guides/auth/password-security), [hook de verificação](https://supabase.com/docs/guides/auth/auth-hooks/password-verification-hook) e [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords).
- [pg_net: permissões e recriação](https://supabase.com/docs/guides/database/extensions/pg_net) e [limites de revogação de grants internos](https://supabase.com/docs/guides/troubleshooting/revoking-access-to-pg_net-objects-has-no-effect-0bbc16).
- [Código oficial do supautils: extensões privilegiadas](https://github.com/supabase/supautils#privileged-extensions).
- [Ownership dos serviços gerenciados](https://supabase.com/docs/guides/platform/permissions) e [schema do Storage](https://supabase.com/docs/guides/storage/schema/design).
