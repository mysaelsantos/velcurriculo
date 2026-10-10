# Validação do motor local v2 — 9 de outubro de 2026

O motor permanece ativo, incluindo preparação automática e semântica experimental em produção. Pesos, tokenizer, Transformers.js 3.8.1, runtime de voz e URLs dos pesos foram preservados. O catálogo v2 usa consulta v4 e um banco próprio; o banco e o protocolo v1 continuam disponíveis.

## Correções encontradas durante a implementação

- A identificação de seção apagava a identidade do subcampo. Nome e ano de cursos agora atualizam o mesmo ID. Comandos genéricos de mudança oferecem escolha entre renomear e substituir.
- Uma negação dentro de aspas truncava o resumo quando havia texto depois das aspas. A análise verifica o trecho exato fora de aspas antes de tratá-lo como comando.
- Um lote removido de 20 cursos retornava em ordem errada no desfazer. A restauração compara todos os IDs e sua ordem, respeita mudanças manuais e valida capacidade antes de gravar.
- A origem de uma edição manual anterior podia bloquear indevidamente o desfazer de uma remoção posterior. O diário restaura também a propriedade dos subcampos e mantém o desfazer em sequência.
- O worker anunciava “pronto” antes da primeira inferência de preparação terminar. O serviço agora aguarda essa inferência; regras continuam respondendo durante o carregamento.
- Botões do aviso sobre o currículo não recebiam a identificação da sessão. Agora recebem a mesma proteção dos botões da conversa. Cards agendados pela IA também verificam a revisão antes de abrir.
- Ativar um QR ou preencher telefone podia exceder quatro QRs e esconder um link existente. O executor valida o resultado completo do grupo; a edição manual mantém o contato, preserva os quatro links e informa como liberar espaço.
- A importação podia aceitar dados incompatíveis ou concluir depois de trocar o currículo. Ela valida os contratos antes da gravação e vincula conclusão e limpeza à sessão vigente.
- A assinatura da publicação não incluía o arquivo gerado de identificação da versão. Código, modelos, bancos e metadado gerado agora são conferidos. O teste de adulteração modifica somente a cópia descartável e restaura seus bytes.
- O rastreamento de arquivos das funções de PDF incluía modelos e WASM do navegador, excedendo o limite de publicação. `excludeFiles` exclui somente esses diretórios dos pacotes das funções; os arquivos continuam no site como assets estáticos. Fontes, imagens QR e WASM do renderizador PDF permanecem incluídos. A configuração segue a [documentação da Vercel](https://vercel.com/docs/project-configuration/vercel-json#functions).

## Amostras e resultados

| Avaliação | Resultado observado |
| --- | --- |
| Currículo final, regras e proteções | 600 mensagens; 200 críticas; 400 edições automáticas corretas; 200 pendências/rejeições; zero gravações erradas |
| Cobertura nessa amostra de edição | 66,7%; os casos de recusa entram no denominador |
| Regressão congelada | 39 cenários adversariais com comparação do currículo completo, IDs e controles |
| Classificação semântica original/conservada | 58 mensagens; 37 aceitas, todas corretas; cobertura de 37/38 pedidos elegíveis (97,37%); zero erros críticos nos dois modelos; perda de cobertura de zero pontos percentuais |
| Paridade CPU/WASM | 12 consultas; diferença máxima observada menor que 1e-6; bancos v1 e v2 avaliados separadamente |
| Resposta visível aquecida no desktop | 100 pedidos, 50 por regras e 50 por semântica; todos corretos; nenhuma chamada ao provedor; p95 observado de 277,6 ms |
| Inferência nessa medição | p95 de 107,8 ms; medido separadamente da resposta visível |

Os 600 casos usam variações literais reproduzíveis de famílias estruturais separadas dos exemplos de ranking. A avaliação de classificação não substitui a avaliação da edição. Esses números descrevem as amostras; não são uma probabilidade universal de acerto. A medição visível termina na primeira resposta pintada; a animação de entrada das palavras pode continuar. Persistência do rascunho não entra no tempo medido.

## Regressões executadas

Tipos e build; motor, coleções, diálogo/proveniência/desfazer, bloqueio de IA, preparação automática, API v1/v2 com regras, semântica CPU real e falha controlada de preparação. Também chat, voz, contratos de IA, checkout, workspace e cliente, endereço, seleção de campos, plataformas QR e varredura de segredos.

No navegador: dois viewports (390 e 1440 pixels), WASM real, preenchimento inicial, escolhas antigas, pendência preservada durante outra edição, correção de subcampo, concorrência manual, geração limitada ao campo autorizado, exportação privada, coleta voluntária separada, cache corrompido, recuperação, download interrompido, resposta tardia e preparação automática. Importação com arquivo real preparado no navegador e provedor simulado verifica sucesso, IDs duplicados, edição manual durante a chamada e troca de sessão. Os quatro níveis de idioma foram verificados com teclado, preview e PDF nos três modelos de currículo. Testes locais simulam autenticação e o provedor; a publicação deve ser conferida adicionalmente com entrada real no workspace.

## Reprodução e publicação

`npm run test:intent-robustness`, `npm run test:intent-regression39`, `npm run test:intent-engine`, `npm run test:intent-api`, `npm run test:intent-browser`, `npm run test:intent-diagnostics`, `npm run test:intent-languages`, `npm run test:intent-languages:browser`, `npm run test:intent-import` e `npm run test:intent-visible`. Os scripts de navegador aceitam `INTENT_TEST_ORIGIN` e `PLAYWRIGHT_MODULE_PATH`.

Preparar com `npm run intent:prepare-deploy`; verificar com `npm run intent:validate-snapshot` e `npm run test:intent-snapshot`. Conferir novamente depois de validar o build da cópia e antes de publicar. Uma mudança no commit, conjunto de arquivos ou bytes exige outra cópia.

Relatórios detalhados, medições e imagens ficam em `artifacts/intent-engine`, fora do Git. O manifesto pequeno do laboratório registra hashes, versões e a comparação dos modelos em `lab/catalog-v2-manifest.json`.

## Pendências de aparelho

Android físico, pressão real de memória e voz simultânea ao motor ainda dependem de um aparelho disponível. Emulação e interrupção simulada de download não certificam esses cenários. A meta de dois segundos no Android permanece sem certificação.
