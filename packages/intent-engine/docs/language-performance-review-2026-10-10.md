# Linguagem cotidiana, voz e preparação de arquivos — 10/10/2026

Esta frente parte do commit `9d650af4a4164297f41c1df44b35a435c05eefeb`. Não altera pesos, tokenizer, bancos semânticos, modelos dos provedores, estrutura do currículo, hashes pagos ou qualidade/resolução da imagem enviada ao OCR. Mudanças em outras janelas permanecem no workspace e não entram neste snapshot de publicação.

## Falhas reproduzidas e correções

- `Mude o nome completo` podia gravar `completo`: o alias completo agora pede o valor ausente, sem tentar seu prefixo menor.
- `Troque o nome por Marcos Santos`: reconhecer `por` como atribuição, preservando operações dependentes de coleções.
- `Corrija meu resumo profissional e corrija erros de português` podia gravar a própria instrução: encaminhar para geração autorizada do resumo, mantendo atribuições literais explícitas e negações.
- Delimitadores precisam de limites entre palavras. O `e` de `Estela` não pode ser interpretado como separador.
- Revisão de formas cotidianas apenas na posição do comando: `ajusta`, `corrige`, `preenche`, `ponha`, `insira`, `salve`, `deixe`, `use`; pedidos com `por gentileza`, `favor`, `você poderia` e `gostaria que você mudasse`.
- Instruções de grafia (`escrito G-L-E-Y-C-E`, `grafia com Y e S`, letras maiúsculas) pedem a escrita literal. Não adivinhar nomes nem gravar os metadados no nome. Aspas abrangendo o valor inteiro continuam autorizando texto literal.

Exemplos executáveis no conjunto novo:

| Pedido | Resultado esperado |
| --- | --- |
| Por gentileza, altere o nome completo para João e Maria Santos | Nome literal, preservando a conjunção |
| Gostaria que você trocasse o nome para Marcos Santos | Alterar somente o nome |
| Mude o nome completo | Perguntar o valor, sem gravação |
| Você poderia preencher o endereço para Rua da Paz e João, 25 | Endereço literal |
| Ponha a idade para 24 | Idade validada antes da gravação |
| Não insira o telefone para 11987654321 | Não editar |
| Como mude o nome para Marcos Santos? | Não tratar pergunta como autorização |
| Meu nome é Estela Santos | Não cortar o início do nome |
| Troque o nome para Gleice Kelly, escrito G-L-E-Y-C-E | Esclarecer a grafia e aproveitar a resposta seguinte |
| Reformule meu resumo profissional e corrija erros | Geração limitada ao resumo |

`scripts/intent-language-variants-tests.ts`: 532 variações sintéticas revisadas, comparando o currículo inteiro quando há edição. São famílias geradas, não 532 famílias independentes nem transcrições gravadas. Os conjuntos anteriores de 600 casos (200 críticos, 400 edições automáticas), 39 adversariais e 161 naturais continuam separados. Os 301 textos de consulta dos bancos/calibração/avaliação anteriores produzem a mesma consulta v4; os bancos imutáveis permanecem compatíveis.

## Gargalos confirmados

1. **Voz: prazos divergentes.** Cliente: 12 s por tentativa, duas tentativas; provedor: 25 s. Uma desistência podia duplicar o trabalho ainda em andamento. Agora há orçamento total de 28 s no cliente, 25 s no provedor e até 30 s para encerrar a sessão. Apenas uma resposta HTTP 5xx já concluída admite repetição; timeout e falha de rede não são repetidos automaticamente. Cancelamento também interrompe a espera entre tentativas. Isso corrige duplicação, sem tornar o provedor intrinsecamente mais rápido.
2. **Voz: atraso visual.** A animação terminava em até 1,6 s e o espelho era retirado aos 1,65 s. Agora o último termo termina em até 450 ms e a limpeza ocorre aos 500 ms. Valor completo, cursor, envio e leitores de tela continuam disponíveis imediatamente; edição manual e preferência de movimento reduzido mantêm precedência.
3. **PDF: recursos retidos.** Cada importação criava um worker sem encerrar o documento. Agora páginas e documento são liberados também em falha/cancelamento. PDFs protegidos por senha falham com orientação, sem espera indefinida. Há no máximo duas páginas em processamento, com resultado ordenado e os mesmos tetos de 12 páginas/60 mil caracteres. Uma falha numa página além do teto já preenchido não invalida texto que o caminho anterior conseguiria extrair.
4. **Dependências desnecessárias.** PDF.js e Mammoth estavam no módulo de importação também usado por imagens. Cada leitor agora é carregado somente pelo formato correspondente. O módulo de importação produzido neste build tem aproximadamente 7,1 kB (2,85 kB gzip); as bibliotecas continuam em chunks próprios para quando necessárias.
5. **Imagens: bloqueio e alocações.** `toDataURL` síncrono era repetido por tentativa. Agora `toBlob` assíncrono calcula o tamanho antes de converter apenas o blob selecionado para base64, reutiliza um canvas e o libera. Mesmos limites de lado/qualidade, fundo branco e decodificação de imagem; sem reduzir legibilidade para ganhar tempo.

## Medição reproduzível e limites da evidência

`scripts/import-preparation-browser-tests.mjs` compara arquivos reais gerados (PDF de 14 páginas, DOCX com acentos/conjunção e PNG 3600×2700), três preparações por formato, Chrome desktop. SHA-256 do payload preparado idêntico antes/depois nos três formatos. Resultado dos 12 primeiros capítulos do PDF permanece ordenado. Arquivos protegidos/corrompidos e cancelamento têm casos próprios.

| Evidência | Antes | Depois |
| --- | --- | --- |
| Requisições de código PDF/Word no caso imagem | 3 | 0 |
| Workers encerrados após 3 importações de PDF | 0 de 3 | 3 de 3 |
| SHA-256 do conteúdo preparado | Referência | Idêntico nos três formatos |
| Último termo da animação de ditado | Até 1.600 ms | Até 450 ms |

As três amostras de preparação não demonstraram redução consistente do tempo de conversão isolado. O primeiro uso de PDF/Word agora inclui o carregamento sob demanda do leitor; os relatórios separam carregamento do módulo e preparação. Não declarar ganho percentual ou p95 de importação com estas amostras. Os arquivos do experimento tinham menos de 5 MB, mas não representam toda a variedade de documentos do usuário.

Relatórios locais ignorados pelo Git: `artifacts/intent-engine/import-preparation-baseline.json`, `import-preparation-optimized.json`, `language-variants.json`. Tempos dos provedores nos testes de contrato são simulados; não certificam latência de Groq/Gemini/DeepSeek reais ou do Android.

## Diagnóstico disponível no card desenvolvedor

`Teste de interpretação → Voz e arquivos` mostra últimas operações, preparação no aparelho, resposta do servidor, OCR, extração de dados, transcrição no servidor e número de tentativas. O servidor fornece durações numéricas via `Server-Timing`; nenhum texto/áudio/nome de arquivo é incluído nesse cabeçalho.

Até 50 medições ficam apenas na memória desta aba; entram em `Exportar medições`, sem dados do currículo ou conteúdo dos arquivos. `Limpar teste` também limpa essas medições e impede que uma operação antiga as repovoe ao terminar. Tempos do servidor estão incluídos na espera do pedido, portanto não devem ser somados a ela. Voz mede a frase encerrada: não inclui a duração falando ou o silêncio de fechamento de 700 ms.

## Documentação estudada e decisões

- [Groq: Speech to Text](https://console.groq.com/docs/speech-to-text): o projeto já envia WAV mono de 16 kHz e idioma `pt`. Preservar isso, o modelo e os metadados de qualidade; chamadas provisórias adicionais aumentariam custos e não equivalem a streaming.
- [PDF.js: PDFDocumentLoadingTask.destroy](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFDocumentLoadingTask.html): encerrar carregamento/rede/worker; verificar o comportamento com a versão 4.10.38 instalada.
- [Mammoth: extractRawText](https://github.com/mwilliamson/mammoth.js): manter texto dos parágrafos e a limpeza XML já existente depois da extração; carregamento sob demanda não muda o conteúdo.
- [Gemini: processamento de documentos](https://ai.google.dev/gemini-api/docs/document-processing): não reduzir resolução indiscriminadamente. OCR deve produzir o texto que a extração precisa; essas duas fases são dependentes e não podem ser paralelizadas entre si sem alterar o resultado.

## Próxima avaliação

No modo servidor, a voz continua sendo transcrita após fechar a frase. Texto parcial enquanto fala exigirá outra abordagem de streaming, com validação de correções, custo e comandos incompletos; não foi simulado como pronto. O modo local com WebGPU continua disponível sem alteração dos pesos.

Coletar medições reais no Android, rede móvel/Wi-Fi, PDF textual versus escaneado e fotografias. OCR e extração seguem como candidatos à maior parcela da latência, a confirmar pelas fases agora visíveis. PDF híbrido (texto e páginas só com imagem), arquivos acima do limite de páginas, pressão de memória e voz local simultânea merecem uma avaliação específica. Nenhuma meta de p95 em Android ou de qualidade universal é declarada aprovada nesta frente.
