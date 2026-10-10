# Conclusão da revisão de operações naturais

Esta frente fecha as lacunas confirmadas na auditoria dos exemplos solicitados. O modelo, tokenizer, bancos, consulta v4 e runtime 3.8.1 continuam com os mesmos arquivos e URLs; as mudanças estão na interpretação, contexto, execução, diagnóstico e contratos opcionais v2.

## Correções

- Frases sem seção, como “apague todos menos Excel” e “substitua Excel por Power BI”, usam a seleção recente ou uma correspondência literal única. Se Excel existir em cursos e habilidades, oferecem escolha da seção. A resposta curta retoma o grupo inteiro, com nova validação. Um termo desconhecido não autoriza remover um item presumido.
- Comandos compactos como “coloque idade 23 e estado civil solteira” reconhecem as duas atribuições. Nomes/endereço contendo “e” ou palavras de campos continuam literais; uma atribuição compacta seguinte não divide um valor de texto livre.
- Empresas repetidas oferecem somente os itens correspondentes, com cargo e período. Respostas por ID, posição ou ano único retomam a operação. Um ano presente em mais de um período exige escolha.
- Cabeçalhos negados nunca fornecem o valor negado. Correção sem pontuação exige afirmação inequívoca; nomes citados entre aspas são protegidos. Pendências de valor usam o campo solicitado, mesmo quando o último campo editado era outro. Não gravam cumprimentos como nome.
- Pendências têm referência ao valor/item original. Uma mudança manual no alvo impede a continuação; uma alteração independente preserva os dados informados. Foco e referências expiram após cinco minutos e não entram em `ResumeData`.
- A confirmação de uma execução mista não omite operações de coleção. Remoções com exceções informam quantidades e itens mantidos. Desfazer pelo botão recebe uma medição própria e interrompe respostas antigas.
- Extração compacta preserva o texto original mesmo quando nomes contêm aliases como “Templete” ou “Idadde”. Desfazer conserva a identidade do subcampo (nome do curso versus nome pessoal), restaura apenas grupos independentes correspondentes e mantém grupos dependentes atômicos. O diagnóstico usa as diferenças efetivamente restauradas.
- Desfazer com referência explícita preserva também o ID do item: um curso alterado mais tarde não substitui o curso citado. Referências não encontradas ou duplicadas pedem o botão do pedido correspondente; dados posteriores continuam protegidos pela proveniência. A API v2 acrescenta `controlItemId` opcional e a v1 continua sem esses controles ampliados.
- O diagnóstico separa conclusão, esclarecimento, pedido não compreendido, rejeição e execução parcial. Respostas a esclarecimentos compartilham a tarefa; edições erradas continuam sendo avaliações manuais. A exportação v2 acrescenta campos opcionais, sem mensagens, valores, nomes ou currículo. A API v1 mantém seu adaptador; a v2 valida foco, seção fechada, pendências e identificadores opcionais.

## Verificação reproduzível

`npm run test:intent-natural` compara o currículo completo em 161 casos, além de contratos de continuação, respostas e agregação das métricas. Desses casos, 100 verificam 50 transcrições distintas em sua forma original e normalizada. Os comandos de currículo e variações semelhantes a ditado são sintéticos e identificados separadamente.

As transcrições são metadados textuais de fala gravada e lida do [Google FLEURS](https://huggingface.co/datasets/google/fleurs), subset `pt_br`, split `test`, revisão `70bb2e84b976b7e960aa89f1c648e09c59f894dd`, licença CC-BY-4.0. A amostra usa os primeiros 50 IDs distintos, revisados como falas de fundo que não solicitam alterações. Origem, atribuição e hash do TSV completo acompanham a fixture. `node scripts/prepare-intent-speech-fixture.mjs` reproduz a seleção sem baixar áudio. Este teste não mede reconhecimento de voz nem prova desempenho com fala espontânea.

`npm run test:intent-natural:browser` verifica dois viewports (390 e 1440), currículo final, seleção de seção, respostas por ano, grupos dependentes, rejeição, pedido desconhecido, desfazer por botão e exportação privada. Autenticação é simulada neste teste; chamadas ao provedor são bloqueadas e contadas. Os scripts aceitam `INTENT_TEST_ORIGIN` e `PLAYWRIGHT_MODULE_PATH`.

As suítes anteriores de 600 mensagens, 200 críticas e 39 cenários congelados são preservadas. Precisão observada e tempo visível são medidos separadamente; conclusão de execução não é avaliação de acerto. Publicação usa uma cópia integral assinada e validada conforme [o relatório anterior](robust-v2-validation.md).

Android físico, pressão real de memória, fala ao vivo e voz simultânea ao motor continuam sem certificação de aparelho. O motor permanece ativo em produção.
