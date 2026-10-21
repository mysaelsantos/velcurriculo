# Ajuste de espaços e fontes do currículo

Data: 12/10/2026. Implementação local, ainda não publicada.

## Comportamento entregue

Card próprio **Ajustar currículo**, com entrada **Espaços e fontes**, acessível pelo card Visual e pelas listas de etapas da Vel. É opcional: não aumenta as 17 etapas obrigatórias nem bloqueia o download. A interface clássica usa o mesmo componente.

- Dois modos, **Espaços** e **Fontes**, com barra arrastável e suporte ao teclado. Cada valor é independente e persistido.
- Espaços: 80–100%. Fontes: 85–100%. Os percentuais são relativos ao modelo original, sem reduções acumulativas.
- **Ajustar em uma página** só aparece após confirmar que o documento atual tem mais de uma página e que existe uma composição segura com fontes de pelo menos 90% e espaços de pelo menos 80%.
- O botão fica oculto durante o cálculo, quando já há uma página, quando o conteúdo é longo demais ou quando exigiria uma redução maior. Um teste específico cobre um currículo que só cabe com fonte a 89%.
- **Restaurar tamanho original** remove as configurações opcionais e recupera o snapshot original se não houver outras edições.
- Foto, dimensões e posição dos QR, suas reservas, ícones, larguras e margens permanecem iguais. Texto e entrelinhas acompanham o controle de fontes; espaços entre blocos acompanham o outro controle, respeitando pisos contra colisões.

O ajuste automático prioriza recuperar espaços e depois reduz fontes em passos de 1%. Salva o resultado em valores explícitos: futuras edições de conteúdo recalculam a paginação, mas não alteram silenciosamente as preferências escolhidas. A configuração anterior fitToOnePage continua reconhecida pelo motor por compatibilidade; qualquer ação no novo card migra para os controles explícitos.

## Implementação e proteções

O componente ResumeLayoutCard é compartilhado. Os campos opcionais style.fontScale e style.spacingScale são validados no servidor. Valores ausentes mantêm os currículos anteriores intactos. A alteração segue as regras já existentes de snapshot e autorização do download.

O motor Canva compartilhado pelo navegador e servidor reconstrói o fluxo com uma cópia das especificações. Não usa zoom CSS para simular menos páginas. A escolha automática é consultada apenas com o card aberto, após uma pausa de 180 ms na edição, com descarte de resultados antigos. Imagens e QR são hidratados depois da composição.

| Risco | Proteção |
| --- | --- |
| Texto sumir na repaginação | Compara caracteres, ordem por campo e bindings antes de aceitar |
| Sobreposição com foto, QR, ícones, linhas ou outros textos | Validação geométrica; tentativa manual inválida retorna ao original e informa no card |
| Habilidades colidirem com títulos ou QR | Pisos nos espaçamentos e altura das cápsulas; verificação de reserva |
| Título separado do item | Mantém regras existentes de blocos indivisíveis e keepWithNext |
| Um usuário alterar o modelo de outro | Cópia das especificações por tentativa; testes com especificações congeladas |
| Botão oferecer redução excessiva | Piso automático de 90% de fonte, mais conservador que o ajuste manual |
| Resultado antigo após arrastar ou trocar conteúdo | Resultado vinculado à versão atual do currículo e cancelamento da análise pendente |
| Mudança inesperada em currículos pagos | Campos opcionais sem defaults inseridos; restauração remove as chaves |
| Loop sem fim | Lista finita de candidatos; sem busca binária, pois paginação não é contínua |

A análise é conservadora: não promete achar toda combinação possível nem fazer qualquer currículo caber. Se não comprovar uma opção segura dentro dos limites, não oferece o botão. Os motores antigos fora do caminho Canva não foram alterados.

## Validação

- Motor: 153 cenários do ajuste anterior, mais 45 combinações manuais nos três modelos; conteúdo, foto/QR, especificações globais, restauração, validação HTTP e equivalência servidor/navegador.
- Interface: clássica e Vel em 390 e 1440 px; modos independentes, arrastar, teclado, ajuste automático, persistência e restauração exata. Cenários adicionais verificam o botão oculto em uma página, conteúdo longo e fonte necessária abaixo de 90%.
- PNG/PDF: 613 regiões PNG, 552 regiões PDF e 42 QR decodificados, zero falhas, incluindo ajustes só de fontes, só de espaços e combinados.
- Regressão de layout, 432 casos de fuzz, servidor (42 verificações), hit-test (1.825 verificações) e autorização de downloads passaram.
- Word e LibreOffice: comparação visual passou nos três modelos com ajustes manuais e automáticos, incluindo 112 cápsulas de habilidades. A janela de comparação de páginas de continuação acompanha o conteúdo real, inclusive páginas curtas.
- Visual revisado após feedback: botões de seleção no padrão dos chips da Vel, barra simples como no recorte de foto, percentual discreto e ausência de bloco interno ou abas com sombra.
- Typecheck e build de produção passaram.
- Artefatos locais em artifacts/canva-fit-browser, artifacts/canva-export-alignment e artifacts/docx-visual-smoke.

## Revisão de bugs e lacunas — 12/10/2026

Correções realizadas nesta revisão:

- Controles manuais explícitos, inclusive em 100%, prevalecem sobre fitToOnePage. Antes, a combinação das chaves podia reativar o ajuste antigo e deixar o status da prévia indefinidamente em cálculo.
- Um ajuste manual recusado agora aparece nos diagnósticos compartilhados e no aviso da prévia, mesmo quando o card está fechado. O aviso descreve uma falha de segurança de layout, sem afirmar que toda recusa é sobreposição.
- O card envia apenas os percentuais. Os consumidores aplicam esses valores ao estilo mais recente, preservando cor, modelo e outras configurações atualizadas no mesmo momento.
- A interface clássica só oferece o card quando o motor ativo é Canva. Nos caminhos de motor legado, os controles não prometem um ajuste que não será aplicado.
- O detector confere limites físicos e dimensões inválidas, além do diagnóstico de overflow. Um diagnóstico antigo não torna seguro um elemento fora da folha.
- Se a análise do ajuste antigo falhar, a barra fica indisponível até um cálculo válido; restaurar continua disponível.
- O piso dos espaços vem da mesma constante compartilhada usada na interface e na validação HTTP.

Testes adicionais cobrem chave antiga com controles em 100%, fallback manual com preservação da geometria, propagação do diagnóstico, limites físicos e preservação de outras configurações de estilo. A interface cobre configuração mista sem status legado preso e o aviso de ajuste recusado.

Limitações conhecidas: a busca automática continua conservadora e testa uma lista finita, sem garantir encontrar todas as combinações possíveis. A análise roda na thread da interface depois do debounce; um currículo longo do conjunto de exemplos levou aproximadamente 361 ms na execução local em Node. Esse número não representa tempo de celular nem SLA. Caso o produto passe a aceitar documentos muito maiores, executar essa busca em um worker é uma melhoria de desempenho a considerar.

## Segunda revisão de regressões — 12/10/2026

Nenhuma nova regressão de produto foi reproduzida nesta rodada. A revisão ampliou a cobertura que faltava:

- Comparação direta com o builder em HEAD do Git: 60 currículos sem ajuste, nos três modelos, com e sem foto. Geometria e conteúdo idênticos. O módulo temporário de comparação foi removido após o teste.
- Edição por clique ampliada com controles só de espaços, só de fontes, combinados e páginas de continuação: 3.236 verificações passaram, com confirmação de que o ajuste foi efetivamente aplicado.
- Ajustar não altera etapas preenchidas. Editar cor/modelo pela assistente preserva os percentuais. Desfazer a edição da assistente preserva um ajuste manual realizado depois.
- Hash do currículo muda com o ajuste e volta ao anterior ao restaurar, mantendo a autorização por versão que já existe.
- Reabertura do painel de ajustes preserva o card opcional; testes de fluxo existentes passaram.
- Divisão de texto passou, incluindo 48 bullets, 400 linhas e recuperação da largura nas páginas sem QR. Smoke DOCX e servidor (42 verificações) passaram.

O teste de animação do download podia iniciar sua amostragem depois da entrada do ícone, gerando uma falha de tempo de observação. A captura agora é instalada antes do clique, mantendo todas as verificações de animação. Foi adicionada uma opção de teste para repetir os fluxos existentes com os controles de compactação ativos, sem criar pagamentos nem baixar documentos.

## Registro do estudo inicial

## Conclusão

É viável adicionar uma opção de ajuste automático sem substituir o motor. A dificuldade é baixa a moderada para reduzir fontes e espaçamentos e recalcular as quebras. Uma redução rigorosamente proporcional de todos os elementos exige mais cuidado com grupos, imagens, margens e QR Codes.

Não é possível prometer uma página para qualquer quantidade de conteúdo mantendo boa leitura. A opção deve buscar o maior tamanho que caiba, respeitando um limite mínimo, e informar quando esse limite não basta.

## Base existente

- `services/renderEngine.ts`: o editor principal resolve para o motor Canva.
- `services/canvaDocument.ts`: `buildCanvasDocument` monta o documento; `buildTemplateFlow` organiza blocos; `paginateFlow` pagina e trata continuação, divisão de texto e desvio do QR. O documento contém posições, dimensões e tamanhos de fontes.
- `services/canvaTemplateSpecs.ts`: concentra fontes, entrelinhas, espaçamentos e medidas dos três modelos.
- `services/canvaPdfDownload.ts`: a prévia e o download no navegador usam o builder compartilhado.
- `server/canva/canvaFiles.ts`: o servidor também usa esse builder para PDF, PNG e DOCX.
- `services/canvaDocxExport.ts`: converte dimensões e fontes dos nós para caixas de texto do Word. Deve ser validado visualmente após alterar a escala.
- `App.tsx`: existe Smart Shrink legado, com limite de 65%, mas é ignorado quando Canva está ativo. A renderização oculta do PDF legado recebe `contentScale={1}`. Não é uma função pronta para o fluxo atual.

## Experimento executado

Executado com Node e tsx, sem editar o motor. As especificações foram clonadas e substituídas apenas na memória de um processo isolado. Foram reduzidos tamanhos de fontes, entrelinhas, espaçamento entre letras quando presente, intervalos entre seções/itens e medidas das habilidades. A largura A4, a foto, a geometria do cabeçalho e o QR foram mantidos. Isso testa compactação com nova quebra de linhas, não redução proporcional de todo o documento.

Primeira rodada: os dez perfis de `scripts/resume-showcase-profiles.ts`, nos três modelos, nas escalas 100%, 95%, 90%, 85% e 80%: 150 montagens em aproximadamente 1,1 segundo nesse ambiente. O perfil longo caiu de três para duas páginas no moderno a 90% e no clássico a 95%. Os perfis longos e com muitos bullets continuaram com mais de uma página a 80%.

Segunda rodada: perfil completo inicial com repetição sintética da primeira experiência, usando IDs distintos. Seis quantidades de experiências, três modelos e cinco escalas: 90 montagens.

| Caso sintético | Páginas a 100% | Primeiro ajuste testado que coube |
| --- | --- | --- |
| Moderno, 3 experiências | 2 | 95% |
| Clássico, 3 experiências | 2 | 95% |
| Moderno, 4 experiências | 2 | 85% |
| Clássico, 4 experiências | 2 | 85% |
| Minimalista, 5 experiências | 2 | 90% |
| Clássico, 5 experiências | 2 | 80% |
| Minimalista, 6 experiências | 2 | 80% |
| Moderno, 5 ou 6 experiências | 2 | Não coube até 80% |

São resultados de paginação, não uma taxa de sucesso representativa dos usuários. Os diagnósticos do motor não apontaram nós fora dos limites nas variantes executadas. Não foram renderizados nem inspecionados visualmente PDF, DOCX ou prévia; sobreposição, aparência e leitura dos QR ainda precisam de validação. O tempo medido exclui hidratação de imagens/QR e exportação.

## Implementação sugerida

1. Adicionar opção persistida e opcional no estilo, por exemplo `fitToOnePage?: true`. Ausência mantém o comportamento atual.
2. Permitir que o builder receba uma cópia das especificações com escala. Não modificar `CANVAS_TEMPLATE_SPECS` globalmente na implementação: isso afetaria renderizações concorrentes no servidor.
3. Montar a 100%; se já couber, preservar. Caso contrário, testar reduções limitadas e escolher o maior tamanho aprovado pelo layout. Hidratar imagens/QR apenas depois de escolher o resultado.
4. Recalcular texto e paginação a cada tentativa; aplicar só zoom CSS à prévia não une páginas nem altera a exportação.
5. Usar a mesma configuração no navegador e no servidor. Fazer a escolha antes de gerar o snapshot usado no download pago. Não inserir valor padrão novo em currículos antigos: a comparação e o hash de snapshots consideram todas as chaves do objeto.
6. Expor na interface a opção e um resultado como “Ajustado para uma página” ou “O conteúdo ainda precisa de duas páginas”. Nunca cortar conteúdo para cumprir a meta.

Sugestão inicial de produto: reduzir primeiro espaços, depois fontes; começar avaliando um limite de escala de 85%. Isso é uma hipótese para validação visual, não um limite já aprovado. A fonte corporal atual é 14 px no moderno/clássico e 13 px no minimalista; a 80%, cai para 11,2 px e 10,4 px respectivamente. O limite deve considerar o menor texto efetivamente usado, inclusive datas e contatos.

Para redução de todos os elementos, é necessário parametrizar também constantes locais, cálculos de cabeçalho e contrato do QR (`services/canvaQrContract.ts`). Uma alternativa geométrica seria montar o fluxo em área virtual maior e depois reduzir todos os nós, mas exigiria adaptar paginação, ancoragem do QR e transformação recursiva de grupos. Compactar e recalcular o layout é o caminho mais direto na arquitetura atual, aproveitando a largura da folha.

## Validação necessária para entrega

Verificar os três modelos com/sem foto e QR, vários QR extras, cabeçalhos longos, descrições com bullets e itens indivisíveis. Confirmar conteúdo preservado, ausência de sobreposição, títulos acompanhando itens e equivalência entre prévia e exportação. Inspecionar PDF, DOCX e PNG e testar QR após impressão/exportação. Rodar as suítes existentes de paginação, renderização visual e exportação apropriadas ao escopo. Desativar o ajuste deve restaurar o layout original.
