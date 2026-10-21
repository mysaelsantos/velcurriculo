# Acesso às APIs e descoberta de vagas no Google

Verificado em 19/10/2026. Complemento de `fontes-vagas-brasil-2026-10-19.md`.

## Obtenção das credenciais

Jooble Brasil: solicitação enviada em https://br.jooble.org/api/about com os dados fornecidos pelo responsável. O formulário confirmou emissão da chave. Credencial guardada somente em `.secrets/jobs-apis.env`, ignorado pelo Git. Não armazenar contatos ou credenciais neste documento. A primeira consulta autenticada terminou com HTTP 200 e retornou três anúncios; evidência sem credencial em `artifacts/jobs-api-access/jooble-probe.json`. Não houve publicação no portal. A fonte retornou títulos aproximados à pesquisa; filtros e qualidade ainda precisam de validação antes de uso recorrente.

Adzuna: https://developer.adzuna.com/signup. Formulário preparado com organização VelCurrículo, domínio, uso de publicação de anúncios, mercado LATAM e setor Career Services. Faltam dados da conta e faixa de visitantes mensais. O responsável informou que ainda não possui conta. A etapa foi deixada para criação de senha pelo responsável diretamente no navegador; a inscrição exige aceitar os termos. Após cadastro e eventual validação, obter `app_id` e `app_key` no painel. Não prometer aprovação, disponibilidade de vagas ou quota antes do acesso efetivo.

Para repetir o diagnóstico Jooble (consome mais uma consulta):

```powershell
node --env-file=.secrets/jobs-apis.env --import tsx scripts/jooble-api-probe.ts
```

Gupy: o feed para job boards depende de aprovação e provisionamento de URL/token próprios. https://developers.gupy.io/docs/integra%C3%A7%C3%A3o-com-job-boards-parceiros. O texto de apresentação está no documento anterior; nenhuma parceria foi solicitada nesta etapa.

## LinkedIn

Há APIs oficiais de recrutamento, mas publicar/gerenciar vagas de clientes é um caso distinto de importar o catálogo do LinkedIn. A documentação de Job Posting informa que não aceita novas parcerias para essa API e orienta interessados ao Apply Connect. Este integra o sistema de recrutamento com publicação e candidaturas; não é uma chave de consulta aberta de todas as vagas.

- Estado e finalidade da Job Posting API: https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview
- Apply Connect: https://learn.microsoft.com/en-us/linkedin/talent/apply-connect/apply-connect-overview
- Solicitação de parceria ATS: https://business.linkedin.com/hire/ats-partners/partner-application

Criar um aplicativo de login com LinkedIn não concede automaticamente acesso aos produtos de recrutamento. Não há acesso de importação do catálogo habilitado para o VelCurrículo nesta pesquisa.

## Google

O Google descobre páginas de empresas e portais. Pode agrupar uma vaga encontrada em vários sites e oferecer destinos alternativos para candidatura. Referência: https://blog.google/products-and-platforms/products/search/new-tools-make-your-job-search-simpler/.

Para concorrer à exibição, criar uma página pública por vaga com dados estruturados `JobPosting` coerentes com o conteúdo visível; permitir rastreamento, manter validade e fornecer candidatura. Atualizar sitemap e considerar Indexing API para avisar novas páginas, alterações e remoções. Marcação e notificações não garantem indexação ou posição.

- Requisitos: https://developers.google.com/search/docs/appearance/structured-data/job-posting?hl=pt-br
- Notificações: https://developers.google.com/search/apis/indexing-api/v3/using-api

A Indexing API avisa sobre URLs do nosso site; não devolve a base de vagas encontrada pela busca. Cloud Talent Solution pesquisa o conteúdo de vagas integrado pelo cliente, não deve ser confundido com acesso ao catálogo do Google Empregos: https://docs.cloud.google.com/talent-solution/job-search/v4beta1/docs.

## Situação do código do VelCurrículo

A listagem atual do portal não oferece uma página individual dedicada a cada vaga. O sitemap contém a página inicial e páginas institucionais; não encontrei marcação `JobPosting` nos arquivos inspecionados. A canonical da página HTML principal aponta para a raiz. Antes de solicitar indexação, precisamos implementar URLs individuais, conteúdo e metadados próprios e o ciclo de encerramento.

O caminho proposto é: fonte habilitada → importador e normalização → página de cada vaga → descoberta no Google → visita ao VelCurrículo → candidatura no endereço da fonte. A ordem evita depender do Google como fornecedor dos anúncios.
