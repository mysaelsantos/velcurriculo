# Comandos simples e cumprimentos — 11/10/2026

Reprodução anterior à correção: “Mude a cor do currículo para a Azul.” retornava abertura de Visual, sem operação; “Troque o status de relacionamento para solteiro.” retornava esclarecimento, sem operação. “Oi, tudo bem?” era classificado como conversa, mas não tinha resposta local: seguia para o provedor ou sua reserva, podendo receber uma resposta sobre edição e um botão de preenchimento.

As regras de cor e a extração do visual aceitam o artigo antes do valor. O catálogo de estado civil passa a reconhecer status civil, status de relacionamento e situação de relacionamento. Os valores continuam limitados às opções existentes. Negação, condições, terceiros e valores inválidos permanecem protegidos.

`shared/velConversation.ts` reconhece somente mensagens sociais completas. O chat e o endpoint respondem sem chamar DeepSeek, propor operações ou sugerir um card. Cumprimentos não preenchem slots, nome ou cargo. Uma saudação antes de um comando explícito é removida antes de separar os comandos; nomes e resumos que contêm essas palavras continuam literais.

`touchIntentDialogue` mantém o mesmo prazo de cinco minutos para interpretação e respostas locais de conversa/serviço. Atualiza a atividade sem reviver referências já expiradas e não altera o objeto de entrada. O estado não entra em `ResumeData` nem no rascunho persistido.

Validação:

- `npm run test:intent-simple`: 542 verificações de valores finais, atalhos, sinônimos, slots, preenchimento inicial, expiração e rejeições. Os exemplos são sintéticos, não uma medição de precisão geral.
- `npm run test:intent-simple:browser`: chat real em 390 e 1440 px, IA indisponível, alterações diretas, valor já igual, cumprimentos sem card e continuação de idade após cumprimento. Verifica dados persistidos, mensagens e ausência de requisições ao provedor.
- `npm run test:voice:conversation`: mesmos comandos durante a chamada; captura e transcrições simuladas, execução real no currículo. Não mede reconhecimento do Groq nem certifica Android físico.
- Regressões: motor, 600 casos de robustez (200 críticos), comandos relatados, operações naturais, API, chat, diálogo no navegador, tipos e build.

Modelo, tokenizer, pesos, embeddings de treinamento e URLs imutáveis não mudaram. Os aliases adicionados são determinísticos; não exigem novo download do modelo.
