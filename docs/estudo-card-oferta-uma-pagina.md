# Card de oferta: deixar o currículo em uma página

Estudo de 12/10/2026, seguido de implementação local. Oferta integrada à Vel e à interface clássica, com publicação de produção autorizada pelo usuário.

## Proposta de experiência

Mostrar um card curto no mesmo painel e com as mesmas peças visuais da Vel, depois de concluir o preenchimento ou de importar um currículo. Só oferecer quando o documento atual tiver exatamente duas páginas e o motor comprovar que todo o conteúdo cabe em uma, dentro dos limites de redução existentes.

Texto sugerido:

> **Seu currículo pode ficar em uma página**
>
> Um ajuste leve nos espaços e nas fontes faz tudo caber. A foto e os QR Codes mantêm o tamanho.
>
> **Deixar em uma página**
>
> Manter duas páginas

O card não precisa ter sliders. O card manual **Ajustar currículo** continua sendo o lugar dos controles. A oferta pede uma decisão simples e não altera o documento antes da confirmação.

Usar `StepTitle`, tipografia, cores, botões e rodapé já existentes. Não adicionar ilustração, blocos decorativos ou outro modal acima do painel da Vel. Na interface clássica, usar a mesma decisão em um card de confirmação, sem alterar as etapas do formulário.

## O que já existe

- `analyzeCanvasPageAdjustment` em `services/canvaDocument.ts` devolve o número de páginas e uma sugestão segura de percentuais.
- A busca automática usa fontes de pelo menos 90% e espaços de pelo menos 80%. Confere uma página, preservação do conteúdo e ausência de colisões.
- `withResumeScales` em `shared/resumeLayoutSettings.ts` aplica os percentuais ao estilo atual, remove a configuração antiga e permite restauração.
- O motor é compartilhado com as exportações. Não é necessário outro algoritmo de compactação.

Conferência local de exemplos com foto e QR:

| Modelo e conteúdo | Páginas atuais | Oferta elegível |
| --- | --- | --- |
| Modern, 1 experiência | 1 | Não |
| Modern, 4 experiências | 2 | Sim: fontes 93%, espaços 80% |
| Modern, 5 experiências | 2 | Não |
| Classic, 4 experiências | 2 | Sim: fontes 93%, espaços 80% |
| Minimalist, 4 experiências | 1 | Não |
| Minimalist, 5 experiências | 2 | Sim: fontes 95%, espaços 80% |
| Exemplos com 10 experiências | 2 | Não |

São exemplos do conjunto de teste, não regras por quantidade de experiências. A decisão precisa medir o currículo completo, incluindo textos, habilidades, foto, modelo e QR.

## Gatilhos no código atual

### Conclusão manual na Vel

Em `useVelFlow.commit`, calcular a transição de etapas pendentes para nenhuma pendência. Emitir um evento de conclusão nesse ponto. Hoje esse caminho pode abrir `pay` imediatamente; a oferta elegível deve preceder a apresentação desse card, mantendo o destino original para retomar depois da escolha.

Não usar um efeito genérico baseado em `pending().length === 0`: isso também seria verdadeiro ao abrir um currículo salvo, restaurar um rascunho, editar um currículo pago ou renderizar novamente.

### Importação na Vel

Em `useVelFlow.runImport`, registrar o evento somente depois da importação validada e aplicada. Esperar a transição `toPhase2`, a atualização da prévia e o fim dos avisos/pedidos de identificação de redes.

Importação e preenchimento são gatilhos distintos: não exigir todas as etapas completas para a oferta de importação. Se houver dados faltando, depois da escolha continuar na etapa pendente que o fluxo já abriria.

Se houver QR importados pendentes, a oferta espera sua resolução ou dispensa. Calcular sobre o documento resultante, pois ativar uma rede pode modificar a reserva de espaço e invalidar uma sugestão anterior.

### Interface clássica

- Conclusão: a ação final de `ResumeForm.handleNext`, que atualmente chama `setIsFinished(true)`.
- Importação: o resultado aplicado em `App.handleImportResume`, depois do fechamento do importador e da resolução de `classicImportSocials`.
- Somente com o motor Canva ativo. Os caminhos de renderização antigos não aplicam esses percentuais.

## Estado recomendado

Criar um controlador específico, por exemplo `useResumeOnePageOffer`, compartilhando uma regra pura de elegibilidade. Ele recebe eventos explícitos de conclusão/importação e não observa todas as edições como novos gatilhos.

Estados: aguardando um ponto livre do fluxo, analisando, oferta disponível, aplicando e encerrado. A oferta deve carregar a origem do evento, a identidade do currículo, a versão analisada e os percentuais propostos.

Na Vel, apresentar a oferta como um conteúdo temporário do painel, preservando o estado normal de `flow`. O padrão de conteúdo temporário já existe para outros cards. Não incluir a oferta em `FORM_STEPS`, em `done` ou na contagem de etapas. O controlador entrega o conteúdo e as ações do rodapé, enquanto o fluxo normal conserva seu destino.

As prioridades do painel precisam ser explícitas: importação/identificação de redes e edição ativa antes da oferta; Pix, pagamento iniciado, download e telas de confirmação não podem ser substituídos pela chegada de um cálculo atrasado. Se o cliente abrir pagamento/download antes da oferta estar pronta, cancelar aquele evento de oferta.

## Aplicar, recusar e cancelar

**Aplicar:** conferir novamente a sessão e a versão do currículo; reconstruir o documento com os percentuais propostos; confirmar uma página segura e conteúdo preservado; só então gravar no estilo mais recente. Atualizar prévia e estado de pagamento pela regra de versão que já existe. Retomar o destino normal do fluxo.

**Recusar:** não escrever em `ResumeData`, não inserir valores de 100% nem alterar hashes. Marcar aquele evento/versão como resolvido e retomar o fluxo.

**Fechar o painel:** tratar como dispensa da oferta, sem compactar e sem reapresentar imediatamente ao reabrir.

**Editar, trocar currículo, começar outro ou importar novamente durante o cálculo:** descartar o resultado antigo. Na importação, permitir que a fila aguarde a revisão de redes; quando a revisão acabar, medir a versão atual, sem reaproveitar a composição anterior.

## Evitar repetição

- Uma análise por evento explícito de conclusão/importação.
- Identificar eventos por sessão do currículo e versão, deduplicando callbacks e efeitos repetidos.
- Guardar a decisão de exibição/dispensa em metadados da experiência, separados do currículo e do hash usado pelo pagamento.
- Persistir um registro pequeno de versões já ofertadas para evitar reapresentação ao recarregar o mesmo rascunho. Não persistir a sugestão de layout como autorização para aplicar depois.
- Reabrir rascunho ou documento salvo, mudar uma cor e renderizar a prévia novamente não geram oferta.
- Um novo evento deliberado de importação pode avaliar uma nova versão. Editar uma etapa de um currículo já concluído não deve gerar outra oferta automaticamente.

## Pagamento e outros riscos

| Risco | Tratamento |
| --- | --- |
| Oferta aparecer após o usuário iniciar Pix | Cancelar o evento; verificar bloqueios novamente antes de mostrar e aplicar |
| Currículo já pago parecer gratuito após ajuste | Não apresentar esta oferta proativa a uma versão já paga; ajuste manual continua seguindo a regra atual por versão |
| Importação disparar a oferta duas vezes | Evento único com deduplicação, sem gatilho genérico por número de páginas |
| Novo QR tornar o ajuste inválido | Esperar revisão das redes e analisar o resultado final |
| Dados editados durante o cálculo | Resultado vinculado à sessão e à versão; descarte e verificação final |
| Recusa alterar snapshot | Somente o aceite escreve os percentuais |
| Oferta bloquear etapas faltantes | Guardar/retomar o destino normal; não adicionar etapa obrigatória |
| Fechar e reabrir insistir na oferta | Dispensa registrada fora de ResumeData |
| Cálculo dificultar navegação | Executar só nesses eventos; cancelar no início de outra ação; manter a interface utilizável |

A análise atual é síncrona e pode ocupar brevemente a interface. A oferta proativa deve reaproveitar o documento atual e agendar a busca em um momento livre. Se a medição em celulares indicar pausas perceptíveis, mover a busca para um worker antes de ampliar os gatilhos.

## Ordem de implementação e verificação

1. Regra de elegibilidade: origem permitida, duas páginas, sugestão dentro dos limites, sessão/versão atuais e ausência de bloqueios.
2. Controlador de eventos, cancelamento e registro de dispensa, separado de `ResumeData`.
3. Card usando os componentes visuais existentes; aceitar, manter e recolher.
4. Gatilhos da Vel e depois da interface clássica, preservando cada destino normal.
5. Testes de integração e inspeção no celular/desktop.

Casos obrigatórios: conclusão/importação elegíveis; uma página; duas páginas sem ajuste seguro; mais de duas páginas; importação com QR pendentes; dados ainda incompletos; edição antes/durante a análise; novo currículo; callbacks repetidos; recusa/reload; versão paga; Pix aberto; pagamento/download iniciado durante a análise; aceite seguido de exportação; restauração do tamanho original pelo card manual.

Conclusão: o trabalho principal é coordenar eventos e prioridades do fluxo. O motor de ajuste e a configuração persistida já existem. Reutilizá-los evita uma segunda regra de compactação e mantém o resultado da oferta igual ao resultado exportado.

## Implementação realizada

O controlador compartilhado useResumeOnePageOffer recebe eventos explícitos de conclusão e importação. A oferta ocupa temporariamente o painel da Vel, preservando o destino normal do fluxo. Na interface clássica, aparece em confirmação sobre o formulário. O aceite reconfere sessão, versão, segurança e conteúdo antes de aplicar; a recusa mantém ResumeData intacto. Eventos antigos são descartados, versões já ofertadas são registradas separadamente do currículo e versões pagas não recebem oferta.

O cálculo aguarda os cards de revisão de descrições e redes importadas. Abrir uma etapa, iniciar pagamento ou download e recolher o painel da Vel cancelam a oferta. A importação validada sai do modo de edição do importador para retomar a revisão normal.

Testes de navegador incluem conclusão, importação, importação com redes pendentes, aceite, recusa, reload, uma página, conteúdo longo sem ajuste, cancelamento e versão paga. As APIs externas e pagamentos ficam interceptados nos testes.
