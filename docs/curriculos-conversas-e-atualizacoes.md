# Currículos, conversas e atualizações pessoais

A compra de R$ 5 libera novas versões para a pessoa do currículo originalmente pago. A identidade da conta Google comprova acesso à compra; o nome da conta Google não é usado como nome obrigatório do currículo.

## Histórico

- Cada conversa possui um ID próprio, currículo atual, mensagens, andamento e referência à compra original.
- O editor salva alterações e a troca de conversa preserva o histórico anterior. Currículos novos continuam em conversas separadas.
- IndexedDB guarda currículos com foto sem depender da cota pequena de localStorage. O histórico antigo de `savedResumes` e rascunhos pagos é recuperado quando disponível.
- Após entrar com Google com o mesmo e-mail da compra, a API recupera compras e sincroniza as conversas permitidas. Os registros locais da conta ficam separados de outras contas e são ocultados ao sair.
- A API valida o perfil no servidor e consulta compras aprovadas. Um ID de pagamento fornecido pelo cliente não concede acesso a outro perfil.
- Compras antigas sem histórico podem recuperar o currículo original; mensagens que nunca foram salvas não são inventadas. Se a sincronização falhar, a interface avisa e mantém a cópia local.
- Cada linha do menu lateral oferece Baixar (abre os formatos), Editar (abre a edição) e Excluir (pede confirmação), no dropdown padrão da Vel. Os rótulos usam escrita normal, como “Meus currículos”.
- Excluir remove a conversa da lista e sincroniza a exclusão com a conta. Registros de exclusão separados, identificados por hash do ID, usam o JSON já existente em `resume_conversations`; uma gravação atrasada ou a recuperação de compras antigas não recria a conversa excluída. Não é necessária uma nova migração.
- A exclusão não apaga transações nem cancela o direito às atualizações da mesma pessoa. As referências de compra continuam disponíveis para autorização, mesmo com a conversa oculta.

## Regra de reutilização

`shared/resumeOwnership.ts` compara a versão solicitada ao **original imutável da transação**. Versões intermediárias não substituem essa referência.

- Normaliza acentos, espaços, preposições, ordem dos nomes e pequenas correções.
- Reconhece abreviações, continuidade de sobrenomes e alterações acompanhadas de contato e histórico em comum.
- Mudanças de cor, modelo, foto, resumo, competências, cargo ou experiências, isoladamente, não geram nova cobrança.
- Nome incompatível, ou troca conjunta de nome, contatos e referências profissionais, pode indicar outra pessoa.
- Esta é uma regra heurística de cobrança, não verificação documental de identidade. Em situações inconclusivas, o card oferece contratar o novo currículo ou voltar à versão paga. Não há cobrança automática.
- Voltar à versão paga exige confirmação de descarte das edições. Cancelar mantém tudo; confirmar restaura o original na conversa e abre a escolha de PDF, Word ou imagem, sem iniciar o download. O original também substitui a versão editada no histórico.
- O botão de baixar permanece disponível durante a verificação da compra. Uma nova solicitação substitui a anterior; editar os dados cancela a consulta obsoleta. Consultas têm limite de 15 segundos, sem alterar as regras de autorização do arquivo.

## Autorização dos arquivos

O servidor valida a sessão Google ou os comprovantes de pagamento, compara os dados e emite um token de uso único vinculado ao hash exato da versão autorizada. O renderizador recebe essa versão pelo token, não por um `resume` arbitrário do pedido. O pagamento original permanece inalterado e é verificado novamente antes da entrega, inclusive para reembolso/revogação.

Downloads de páginas públicas continuam restritos à versão publicada; não concedem a visitantes o direito de editar currículos de terceiros.

Migração: `supabase/migrations/202610210001_resume_conversations_and_personal_updates.sql`. As tabelas e os novos campos de tokens permanecem acessíveis somente ao servidor.

## Validação

- `npx tsx scripts/resume-ownership-tests.ts`
- `npx tsx scripts/resume-conversations-tests.ts`
- `npx tsx scripts/download-authorization-tests.ts`
- `npx tsx scripts/profile-capability-tests.ts`
- `node --import tsx scripts/resume-history-browser.mjs`
- `node --import tsx scripts/resume-history-cloud-browser.mjs`
- `npx tsx scripts/resume-history-remote-check.ts` (somente metadados, nenhuma compra ou cobrança)

Os testes de navegador usam apenas servidor local e respostas controladas, sem cobranças reais.
