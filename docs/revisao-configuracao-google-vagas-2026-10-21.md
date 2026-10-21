# Revisão do caminho de publicação no Google Vagas

Revisão de 21/10/2026. O objetivo é verificar a configuração que permite ao VelCurrículo ser selecionado como destino de candidatura, sem confundir validação técnica com exibição real do botão.

## Evidências verificadas

Foram conferidas sete páginas públicas de seis fontes (duas locais Sólides, Jobicy, We Work Remotely, Greenhouse, Lever e Recrut.ai). As páginas responderam HTTP 200 também a uma requisição com user agent Googlebot, entregaram HTML com JobPosting, canonical próprio, `index,follow`, link real de candidatura e inclusão no sitemap específico de vagas elegíveis. O user agent não comprova o rastreamento pelo Google; o teste oficial abaixo comprova que o Google consegue acessar uma página representativa.

O teste oficial ao vivo da oportunidade Auxiliar de Cozinha PCD, em Nova Serrana, rastreou a página às 07:33 de Brasília e encontrou **1 oferta de emprego válida**. Restaram dois avisos opcionais: salário e rua. CEP, contratação e encerramento foram reconhecidos.

Resultado: https://search.google.com/test/rich-results/result/r%2Fjobs?id=J5j1RM9vu6JVuxC8VzW11A

A API de inspeção também confirmou duas páginas locais indexadas, ambas com `richResultsResult.verdict = PASS` para Ofertas de empregos. Suas versões indexadas ainda eram de 20/10, antes das últimas correções dos campos opcionais. Uma terceira página consultada estava detectada, mas ainda não indexada. Essas três consultas são uma amostra, não uma contagem do catálogo inteiro.

Não foi demonstrado o botão “Candidatar-se em VelCurrículo”. O teste de resultados avançados, a indexação e as notificações aceitas não comprovam sua exibição.

## Configuração de candidatura

- A URL enviada ao Google é a página pública do VelCurrículo, com seu próprio canonical. A página exibe a descrição e um link acessível para a candidatura na fonte; não redireciona automaticamente ao abrir nem exige autenticação ou compra de currículo para acessar a vaga.
- `hiringOrganization` identifica a empresa que contrata. Não deve ser substituído pelo nome do agregador para tentar mudar o texto do botão.
- `directApply: false` é conservador e compatível com o encaminhamento atual. Não é um parâmetro para habilitar ou desabilitar o botão do Google. Alterá-lo para `true` exige que a experiência efetiva satisfaça a definição de candidatura direta.
- As rotas, robots, headers, descrição visível, encerramento e fila automática não apresentaram um bloqueio nas páginas verificadas. Isso não permite concluir que todo o catálogo esteja indexado ou que o Google vá selecionar todas as páginas.

## Lacunas corrigidas na medição

1. A inspeção descartava o resultado de pesquisa aprimorada retornado pelo Google. Passou a preservar a identificação de ofertas, itens válidos, erros e avisos, com exemplos limitados para manter o relatório privado pequeno.
2. O relatório passou a separar páginas com JobPosting reconhecido pelo Google de páginas simplesmente indexadas e de páginas cuja versão indexada precede a última alteração do conteúdo.
3. A consulta de desempenho excluía os três dias mais recentes. Agora inclui dados recentes provisórios, identificados como tal, a cada seis horas. Mantém a consulta de dados finais como opção interna. Ausência de linhas não comprova ausência de exibição atual.
4. Páginas já indexadas cuja medição antiga não guardava o resultado aprimorado recebem esse diagnóstico na próxima seleção, mantendo o bloqueio concorrente e a cota existentes. Depois da atualização, seguem o intervalo normal de revisão.

Nenhuma dessas lacunas, por si só, foi identificada como causa da falta do botão. São melhorias que permitem localizar um problema real de elegibilidade ou de rastreamento quando ele aparecer.

## Referências

- https://developers.google.com/search/docs/appearance/structured-data/job-posting
- https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect
- https://developers.google.com/webmaster-tools/v1/urlInspection.index/UrlInspectionResult
- https://developers.google.com/webmaster-tools/v1/searchanalytics/query
- https://developers.google.com/search/apis/indexing-api/v3/using-api

Evidências operacionais: `artifacts/google-job-configuration-audit-2026-10-21.json`. Testes: `scripts/jobs-google-readiness-tests.ts` e `scripts/jobs-search-coverage-tests.ts`, além da suíte de publicação e compilação.
