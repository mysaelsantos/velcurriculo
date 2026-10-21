# Revisão do motor local — 19/10/2026

O extrator continua ativo e totalmente local. Esta revisão corrige interpretação, integração e recuperação de falhas; não troca os pesos, não treina com dados de usuários e não publica o site.

## Falhas reproduzidas e correções

| Problema | Correção e validação |
| --- | --- |
| Um plano com apenas o nome era aceito mesmo omitindo o telefone depois de ponto ou “e”. | Verificação de completude por orações, fora de aspas, reconhecendo campos declarados. Planos incompletos não viram preenchimento completo. |
| A camada neural podia tratar “remova Ana Silva como nome” como atribuição. | O extrator de preenchimento recusa ações de remoção e negações. Remoções continuam passando pelo interpretador próprio. O teste injeta trechos para validar a decisão de execução, sem alegar que o modelo produziu aquele erro espontaneamente. |
| Ao consultar o modelo, a integração substituía a interpretação inteira e perdia operações já reconhecidas. | Inferência limitada às partes ainda não entendidas; o compilador substitui somente essas partes e reaplica validação, conflitos, cópias, pendências e agrupamento. Teste no serviço real, com worker controlado, preserva nome e geração enquanto resolve telefone. |
| Datas e subcampos coordenados podiam perder a referência à primeira experiência e usar o item selecionado. | Referência explícita acompanha os subcampos da mesma oração. Datas do mesmo item permanecem em um grupo atômico. Os testes selecionam deliberadamente outra experiência. |
| A normalização por caractere rejeitava acentos decompostos e o mascaramento de aspas misturava índices de Unicode. | Normalização conjunta de letra e marcas combinantes, mantendo intervalos UTF-16 da mensagem original. Aspas são mascaradas sem alterar esses intervalos, inclusive após emoji. |
| Cancelamento/timeout deixava um worker travado ocupando as próximas tentativas. | Cancelamento de tarefas enfileiradas, encerramento quando não há consumidores e reciclagem integral em timeout, falha de postagem ou desserialização. Respostas de instâncias antigas são ignoradas. Um turno tem orçamento total de 60 segundos para extração. |
| “Gere um resumo profissional” não era identificado como geração. | Reconhecimento de artigos “um/uma”, preservando o encaminhamento de geração. Isso não acrescenta provedor externo ao preenchimento. |
| A ativação podia associar relatórios antigos aos hashes do código atual. | Relatórios registram os arquivos e pesos efetivamente testados. Ativação rejeita evidência ausente, antiga ou incompatível; `--check` valida sem escrever. |

A avaliação também encontrou um erro de ordem na primeira versão desta correção: a proteção de criação indevida de curso rodava depois da substituição por extração. A substituição agora ocorre depois das proteções locais. O caso “Corrigindo aquela informação de nome do primeiro curso: Comunicação.” integra a regressão e altera o curso existente.

## Validação

- **21 regressões específicas** de interpretação e integração, mais os 56 testes anteriores de extração.
- **5 cenários de navegador** para cancelamento, timeout, concorrência, falhas de comunicação, preservação de edições e geração. Incluem várias verificações e tentativas de recuperação.
- **11 cenários anteriores** do ciclo de vida do classificador continuam passando.
- Auditoria de **199 frases / 1.424 execuções**: 1.072 preenchimentos exatos, 352 recusas esperadas, nenhuma mudança incorreta ou preenchimento perdido nessa bateria conhecida.
- Reexecução das **774 frases sintéticas em três contextos**, com currículo final comparado integralmente. Este relatório usa predições congeladas da mensagem inteira e o compilador compartilhado; a inferência por partes do serviço é verificada separadamente no navegador.
- **60 mensagens** com paridade dos trechos e tipos entre CPU e worker real.
- Chat com manifesto ativo, IA externa desligada, larguras **390 e 1.440**: edição neural, preservação de outro campo pendente, negação e desfazer; sem chamadas ao provedor ou erros de página. O teste específico da correção de cargo também passa.
- Tipagem, build, testes de ativação e regressões de coordenação, fala, correções, pedidos naturais/diretos, robustez, coleções e bloqueio de provedores.

Os resultados e hashes atuais estão em `validation/local-extraction-v2-2026-10-19.json`; os relatórios detalhados ficam em `artifacts/intent-engine/extraction/v2` e `artifacts/intent-engine/extraction/review`.

## Limites

Os pesos continuam sendo o modelo experimental v2. A revisão melhora o uso do contexto e impede perdas ou atribuições indevidas; não demonstra compreensão universal. A bateria difícil continua cobrindo aproximadamente 35% das mudanças necessárias. São exemplos sintéticos conhecidos durante o desenvolvimento, não uma taxa de acerto de usuários reais. Android físico e pressão real de memória ainda não foram validados.

## Revalidar o modelo ativo

Com Vite rodando e Playwright disponível:

```powershell
npm run test:intent-extraction:review
npm run test:intent-extraction
npm run test:intent-extraction:lifecycle
npm run test:intent-extraction:browser
npm run test:intent-extraction:flow
npx tsx scripts/intent-extraction-evaluate.ts artifacts/intent-engine/extraction/v2 --predictions artifacts/intent-engine/extraction/v2/test-predictions.json --compare-rules --strict
npx tsx scripts/intent-extraction-evaluate.ts artifacts/intent-engine/extraction/v2/calibration-t08 --predictions artifacts/intent-engine/extraction/v2/calibration-t08/predictions.json --strict
artifacts/intent-engine/venv/Scripts/python.exe scripts/intent-extraction-activation-tests.py
artifacts/intent-engine/venv/Scripts/python.exe packages/intent-engine/lab/activate_extraction_v2.py --check
npm run audit:intent-all-fields -- --strict
npm run typecheck
npm run build
```
