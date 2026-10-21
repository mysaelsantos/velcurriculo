# Interpretação de frases para preenchimento de todos os campos

Data: 19/10/2026. Este documento preserva o diagnóstico inicial. A camada comum foi implementada depois deste estudo; resultados iniciais estão em [implementação e avaliação local](preenchimento-local-validacao-2026-10-19.md). O primeiro checkpoint foi substituído pela [versão 2, ativa como experimento local](preenchimento-local-v2-validacao-2026-10-19.md).

## Conclusão

O problema das imagens é estrutural: uma frase pode conter um valor correto e, mesmo assim, ser gravada inteira ou no campo errado. A correção anterior de cargo cobre algumas formas de fala, mas não resolve o preenchimento geral.

O motor precisa interpretar **ação, sujeito, campo, item e valor em conjunto**, antes de considerar a resposta como preenchimento da etapa aberta. A etapa deve resolver informação omitida; não pode sobrepor um destino expresso na frase. Campos de texto exigem validação de atribuição além de tipo e tamanho.

Recomendo manter o executor atual e introduzir uma camada comum de extração estruturada, com evidência na mensagem original e resolução explícita de contexto. Regras continuam úteis para comandos precisos e normalizações fechadas. O reconhecimento de frases novas exige avaliar um extrator contextual; acrescentar uma expressão regular para cada exemplo não demonstra generalização.

## Auditoria executada

Foi criado `scripts/intent-all-fields-audit.ts`, com 199 frases sintéticas e 1.424 execuções. Os valores esperados são definidos independentemente das respostas do motor. Cada execução compara o currículo inteiro, inclusive os itens não envolvidos na mensagem.

Há controles positivos para 28 destinos: 11 campos pessoais/resumo; seis subcampos de experiência; quatro de formação; três de curso; habilidades; idiomas; cor e modelo. Foto e QR têm somente casos negativos nesta bateria. A amostra não cobre todas as plataformas de QR, upload de foto, todas as operações de listas ou todos os níveis de idioma.

As frases são cruzadas com oito estados: sem contexto, último nome, último endereço, último resumo, endereço pendente, empresa pendente, coleta de nome e coleta de cargo. As 24 correções curtas são testadas separadamente com seu próprio alvo e item selecionado. Cada cenário é uma execução isolada; não constitui uma conversa real de oito turnos.

| Resultado | Execuções | Definição |
| --- | ---: | --- |
| Preenchimento exato | 363 | Currículo final igual ao esperado |
| Sem alteração, como esperado | 346 | Pergunta, negação ou ambiguidade não modifica o currículo |
| Preenchimento não realizado | 536 | Havia uma alteração esperada e o currículo ficou intacto |
| Gravação incorreta | 179 | Houve alteração e o currículo final divergiu do esperado |
| Total | 1.424 | Mesmas frases repetidas em contextos distintos |

| Família | Execuções | Exatas | Sem alteração esperada | Não realizadas | Incorretas |
| --- | ---: | ---: | ---: | ---: | ---: |
| Comandos diretos de controle | 224 | 224 | 0 | 0 | 0 |
| Paráfrases | 400 | 54 | 0 | 287 | 59 |
| Correções com frase completa | 400 | 54 | 0 | 232 | 114 |
| Correções curtas com alvo próprio | 24 | 23 | 0 | 1 | 0 |
| Negações diretas | 192 | 0 | 192 | 0 | 0 |
| Perguntas diretas | 88 | 0 | 88 | 0 | 0 |
| Vários campos na frase | 24 | 8 | 0 | 16 | 0 |
| Terceiros/ambiguidade e outros negativos | 72 | 0 | 66 | 0 | 6 |

Os comandos convencionais passam, enquanto as paráfrases revelam falhas. Isso explica por que as suítes anteriores passavam sem demonstrar compreensão geral. Contar centenas de variações dos mesmos moldes não equivale a testar centenas de construções linguísticas independentes.

Esta é uma bateria exploratória escolhida para procurar falhas. **Não representa a taxa de erro dos usuários**, não tem independência estatística entre execuções e não permite afirmar cobertura completa do português. O teste roda pelas regras atuais, sem embeddings, provedor, áudio ou navegador. Desempenho do modelo real, reconhecimento de voz e latência em dispositivo físico permanecem fora do estudo.

O relatório completo está em `artifacts/intent-engine/all-fields-audit.json`. O resumo versionado, com hashes dos arquivos principais e exemplos, está em `validation/all-fields-audit-baseline-2026-10-19.json`.

## Falhas reproduzidas

| Entrada | Contexto | Esperado | Observado |
| --- | --- | --- | --- |
| O nome que deve aparecer no currículo é João da Silva. | Endereço pendente | Nome = João da Silva | Frase inteira no endereço |
| Não, o endereço onde eu moro é Rua João e Maria, 25. | Último alvo = endereço | Endereço = Rua João e Maria, 25 | Frase inteira no endereço |
| Não, hoje estou com vinte e quatro anos. | Último alvo = resumo | Idade = 24 | Frase inteira no resumo |
| O nome pelo qual sou registrado é João da Silva. | Empresa pendente de nova experiência | Nome = João da Silva | Nova experiência com a frase como empresa |
| O endereço onde minha irmã mora é Rua Nova, 25. | Endereço pendente | Nenhuma alteração no currículo | Endereço do titular sobrescrito pela frase |
| A empresa da primeira experiência não é Mercado Sol. | Endereço pendente | Pedir a empresa correta | Frase negativa gravada como endereço |

As 179 gravações incorretas se concentram nos estados com contexto: endereço pendente (68), empresa pendente (46), último endereço (27), último resumo (27) e coleta de cargo (11). Não houve gravação incorreta sem contexto nesta amostra; houve 88 preenchimentos não realizados. Recusar uma frase e gravá-la no destino errado são problemas diferentes e devem ser medidos separadamente.

## Causas no código atual

1. **Resposta pendente é consumida antes da interpretação completa.** Em `src/vel.ts`, `continuePending` aceita uma resposta considerada livre e pode salvar `message` como valor de endereço/resumo ou empresa. `isFreeIntakeAnswer` decide principalmente pela ausência de padrões conhecidos. Desconhecer a estrutura de uma frase não prova que ela seja um valor literal.
2. **Correção contextual confunde valor curto com frase não reconhecida.** A proteção adicionada no trabalho anterior respeita segmentos já reconhecidos. Porém, se uma frase completa vira `conversation`, o último alvo ainda pode recebê-la inteira. O mesmo fallback também é usado para subcampos de itens selecionados; essa ramificação precisa entrar na validação da correção geral.
3. **O modelo atual faz recuperação de campo, não extração contextual de valores.** `workers/velIntent.worker.ts` usa `feature-extraction` com média dos tokens. `src/index.ts` compara vetores; `semantic.ts` procura fronteiras literais por padrões. O pipeline não tem uma cabeça treinada de extração de trechos, sujeito ou referência ao item.
4. **O caminho semântico não revisa todos os resultados.** `services/velIntentEngine.ts` aciona o modelo em `clarify/open`. Uma frase classificada como conversa ou uma gravação incorreta já aceita pelas regras não passa por esse caminho. Trocar o banco de exemplos não altera essa ordem.
5. **Validação estrutural não garante intenção.** `validateOperationValues`, `validateEditGroup` e `sanitizeVelEdits` validam formatos, limites e operações. Uma frase curta pode ser uma string válida para endereço, empresa ou resumo e ainda ser semanticamente incompatível com a atribuição.
6. **A evidência de extração não é requisito de execução.** `MessageAnalysis.valueSpan` existe, mas `VelEdit` e o executor não exigem uma prova de origem e destino para a atribuição. Hoje não basta esse metadado para impedir o erro.

Há partes valiosas a preservar: catálogo fechado, executor central, grupos atômicos, verificações de datas e limites, seleção por ID, invalidação de pendências após edição manual, expiração e desfazer. O problema exige uma interpretação melhor antes dessas etapas.

## O que a pesquisa indica

O preenchimento conversacional é normalmente tratado como **detecção de intenção + extração de valores + acompanhamento do estado do diálogo**. A revisão de Weld et al. distingue intenção no nível da frase e identificação de valores no nível dos tokens. Nosso ranking de campo cobre apenas uma parte dessa tarefa. [Survey de intenção e slot filling](https://arxiv.org/abs/2101.08091).

O trabalho Schema-Guided Dialogue usa descrições de intenções e campos como entrada para interpretar serviços. Isso sustenta estudar um extrator guiado pelo catálogo, em vez de codificar cada formulação de cada campo. Os resultados desse artigo não demonstram desempenho no nosso domínio ou em português. [Rastogi et al., AAAI 2020](https://ojs.aaai.org/index.php/AAAI/article/view/6394).

O Dialogflow distingue parâmetros estruturados da mensagem bruta, tipos de entidade, valores originais/resolvidos e memória de sessão. A aplicação ao nosso caso é guardar o trecho fornecido e normalizar somente o que o tipo permite. [Parâmetros do Dialogflow CX](https://docs.cloud.google.com/dialogflow/cx/docs/concept/parameter).

O Rasa separa extração, mapeamento de campos e validação, com condições de contexto para evitar preenchimentos indiscriminados. A documentação também trata validações por campo que independem do fluxo específico. A aplicação aqui é compartilhar essas regras entre coleta inicial, correção e edição de itens. Não é necessário adotar o framework para usar esse desenho. [Slots e validação no Rasa](https://rasa.com/docs/reference/primitives/slots/).

CheckList propõe testar capacidades linguísticas e invariâncias, além de acurácia agregada. Por isso a nova auditoria cruza as mesmas frases com contextos diferentes e verifica o currículo inteiro. [Ribeiro et al., ACL 2020](https://aclanthology.org/2020.acl-main.442/).

As escolhas abaixo são recomendações de engenharia para este repositório, não garantias fornecidas por essas fontes.

## Arquitetura proposta

```mermaid
flowchart TD
    A[Mensagem original e estado do diálogo] --> B[Extrair ação, sujeito, campos, referências e valores]
    B --> C[Resolver campos e itens pelo catálogo]
    C --> D[Validar evidência, contexto e valores]
    D --> E{Decisão por grupo de alterações}
    E -->|Completo e inequívoco| F[Compilar para VelEdit e executar]
    E -->|Informação ausente ou conflito| G[Perguntar somente o que falta]
    E -->|Pergunta ou conversa| H[Responder sem editar]
    F --> I[Confirmar resultado real e disponibilizar desfazer]
```

### 1. Contrato de interpretação antes de VelEdit

Uma mensagem pode gerar vários candidatos. Cada candidato deve trazer ação, campo, referência ao item, valor original, valor normalizado quando aplicável, sujeito, polaridade e trechos de evidência. A interpretação pode indicar que falta informação; não deve produzir uma edição só para obedecer ao schema.

Exemplo de contrato conceitual, ainda não conectado ao runtime:

```ts
type Candidate = {
  action: 'set' | 'add' | 'remove' | 'replace' | 'generate';
  field: string;                 // validado contra o catálogo
  itemReference?: string;        // “primeira experiência”, não um ID inventado
  subject: 'self' | 'third_party' | 'unknown';
  assertion: 'affirmed' | 'denied' | 'conditional' | 'question';
  value?: {
    literal: string;
    spans: Array<[number, number]>; // offsets UTF-16 na mensagem original
    normalized?: string;
    normalizationRule?: string;
  };
  targetEvidence: 'explicit' | 'pending_value' | 'last_target';
  missing: string[];
};
```

IDs continuam sendo resolvidos pelo código a partir dos itens existentes. Os trechos devem ser conferidos com `message.slice(start, end)`. Cópia de contato e operações sem valor precisam de evidência própria e, se consultarem o currículo, de uma revisão de origem. Campos categóricos recebem normalizações fechadas, por exemplo `vinte e quatro anos → 24` e `A e B → A+B`. Confiança do extrator pode ajudar a decidir; não substitui essas verificações e precisa de calibração. O score de similaridade atual não é uma probabilidade de edição correta.

O contrato fica fora de `ResumeData`, preservando snapshots, hashes pagos e exportações.

### 2. Política comum de contexto

Prioridade: destino expresso na mensagem; resposta comprovadamente destinada à pendência; correção curta com um único alvo recente; esclarecimento quando não houver destino inequívoco.

- “O nome que deve aparecer...” interrompe a coleta de endereço e informa nome. A pendência de endereço pode continuar depois.
- “Não, é João da Silva” depende de um alvo recente e compatível. Se há vários alvos, perguntar qual está sendo corrigido.
- “Concluí em 2022” exige identificar qual curso/formação; seleção recente válida pode resolver a referência. Não aplicar o ano a todas as listas.
- “Meu inglês é intermediário” identifica idioma e nível mesmo durante outra etapa.
- “A empresa não é Mercado Sol” nega o valor antigo; não informa o novo. Preservar o estado e perguntar qual empresa usar.
- Dados de terceiros e condições não são fatos confirmados do titular. Uma mensagem pode citar terceiros e ainda conter uma edição própria válida; avaliar cada candidato.

Nenhuma política deve tomar `conversation` como sinônimo de “valor literal seguro”.

### 3. Validação adequada a cada família

| Família | O que precisa ser extraído e preservado |
| --- | --- |
| Nome, cargo, endereço | Somente o valor informado; acentos, nomes compostos e conjunções são preservados |
| Telefone e WhatsApp | Número e finalidade; formato semelhante não autoriza preencher os dois |
| E-mail, LinkedIn, outros QR | Endereço e plataforma; URL mencionada não escolhe sozinha o campo de destino |
| Idade, CNH, estado civil, nível de idioma | Valor categórico/número com transformação determinística e sem completar fatos ausentes |
| Experiência | Empresa, cargo exercido, local, período e atividades ligados ao item correto; cargo exercido não vira cargo desejado |
| Formação e cursos | Distinguir tipo de formação, título, instituição e datas; não renomear/substituir o item por inferência |
| Resumo e descrições | Distinguir texto literal de pedido de geração; aceitar frases e verbos legítimos dentro do conteúdo |
| Habilidades e idiomas | Extrair lista, ação e nível quando necessário; não presumir fluência ou apagar a lista anterior |
| Cor, modelo, foto e QR | Opções fechadas e ações específicas; “trocar foto” abre upload, não inventa imagem ou URL |

Uma lista global de palavras proibidas não resolve isso: descrições de experiência são frases; endereços e empresas podem conter palavras incomuns. Rejeitar indiscriminadamente verbos ou tudo depois de “é” destrói valores legítimos.

### 4. Escolha do extrator

| Opção | Utilidade | Limitação a avaliar |
| --- | --- | --- |
| Regras atuais ampliadas | Caminho rápido para comandos explícitos e formatos fechados | Crescimento de moldes sem evidência de generalização |
| Extrator local de trechos, treinado/guiado pelo schema | Preserva operação local e pode identificar vários campos contextualizados | Precisa de dados PT-BR, treino, calibração e medição real de memória/latência |
| Modelo de linguagem com saída estruturada | Candidato para prototipar interpretação de paráfrases e contexto | JSON válido não garante fato correto; exige evidência, validação, custo e latência medidos |

Recomendação: **arquitetura híbrida com regras precisas, extrator contextual e executor determinístico**. Primeiro definir contrato e avaliação comuns; depois comparar extrator local e extração estruturada por provedor no mesmo conjunto reservado. Um teste de provedor pode usar somente casos sintéticos; o estudo atual não enviou currículos ou mensagens de clientes.

Não há base nesta auditoria para escolher um modelo específico ou prometer que a solução caberá no limite de download/memória atual. O MiniLM em uso não vira extrator de entidades apenas por receber mais exemplos de similaridade. Seria necessário outro uso/treinamento e validar a nova tarefa.

Não liberar edições irrestritas do modo de conversa para contornar as falhas. O caminho atual descarta edições em `mode=conversation` e limita geração a resumo/descrição. Uma nova extração deve ser um contrato separado e validado, compartilhando o mesmo compilador de operações.

## Plano de implementação verificável

1. **Conter atribuições sem evidência.** Centralizar a decisão de usar resposta bruta em pendência/correção/coleta, com testes de dados literais legítimos. Medir redução de gravações incorretas e perda de cobertura. Apenas recusar tudo pode zerar escritas e não cumprir o objetivo.
2. **Introduzir candidatos e resolução comum.** Regras existentes passam a produzir candidatos com evidência. Consumir contexto após extrair a frase; resolver referências por ID e validar revisão antes da aplicação. Adicionar campos ao catálogo com descrições de extração e normalizações permitidas.
3. **Avaliar extração contextual.** Criar conjunto reservado com frases de outras famílias, não paráfrases dos moldes usados para desenvolver. Comparar local/provedor sem aplicar resultados no currículo, contabilizando cada campo e grupo de edições.
4. **Integrar de forma progressiva.** Usar o extrator onde as regras não obtêm interpretação comprovada; divergência de destino/valor exige resolução, não preferência cega pela primeira regra. Testar preenchimento inicial, retomada, correção, edições em coleções, desfazer e versão v1 da API.
5. **Validar ponta a ponta.** Conferir conversa, prévia, persistência, PDF/Word, teclado/voz, falhas e resultados tardios. Medir Android físico antes de afirmar desempenho móvel.

### Critérios de aprovação propostos

São metas de liberação a validar, não resultados alcançados:

- Nenhuma gravação em campo/item errado no conjunto crítico congelado; divulgar o tamanho da amostra, sem transformar zero observado em garantia universal.
- Todos os 224 controles diretos atuais continuam exatos.
- Cada família tem cobertura mínima acordada; média global não compensa um campo sem funcionamento.
- Comparar currículo inteiro após cada turno: omissões, alterações indevidas, valor contaminado e atualização parcial são reportados separadamente.
- Medir correspondência exata de valor, destino/item, conclusão da tarefa, taxa de esclarecimento necessário/desnecessário, latência p50/p95, carga fria, memória e bytes de download.
- Invariância: adicionar saudação, mudar a etapa ou o último alvo não muda um destino explícito. Trocar nome/telefone/URL de teste não muda a ação ou campo previsto.
- Negação, terceiros, alternativas, perguntas, valores entre aspas, conjunções dentro de nomes e revisões de contexto fazem parte do conjunto crítico.
- Separar dados de treino, exemplos do prompt, calibração e teste por construção linguística. Revisar rótulos humanos antes de converter a bateria exploratória em gate de produção.

## Reprodução e entregáveis

Na raiz `curriculo`:

```powershell
npm run audit:intent-all-fields
# Produz relatório de diagnóstico; terminar com 0 não significa motor aprovado.
npm run audit:intent-all-fields -- --strict
# Falha enquanto houver omissões ou gravações incorretas.
```

O resumo congelado registra o estado analisado, inclusive a correção anterior de cargo. Rodar a auditoria novamente atualiza o relatório completo em `artifacts`; não muda o resumo versionado sem a opção explícita `--snapshot`.

Nesta revisão foram adicionados a auditoria, o resumo e este estudo. **A correção geral ainda depende da implementação e da avaliação do extrator proposto.** Nenhum comportamento de produção foi alterado por este estudo e nenhuma publicação foi realizada.
