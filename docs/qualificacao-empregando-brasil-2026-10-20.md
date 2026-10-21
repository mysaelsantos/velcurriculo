# Verificação do feed Empregando Brasil — 20/10/2026

Foi obtido o feed público documentado pela fonte:
https://empregandobrasil.com.br/feeds/partners/jobs.xml.

O lote analisado contém 5.000 anúncios, 13.739.228 bytes. Todos trazem `id`,
`title`, `url`, `company`, `published`, `created` e `description`; 4.999 possuem
cidade e UF. Em todos os 5.000 registros, `published` e `created` são iguais.
Nenhuma descrição fornece um link externo para o anúncio original.

Essa igualdade não prova que a data é incorreta, mas os campos não distinguem
criação no agregador, primeira publicação pelo empregador e atualização.
A documentação pública lista os campos, sem definir essa diferença. Portanto,
o lote não foi liberado em massa para JobPosting com uma origem de data que
ainda não conseguimos confirmar.

Foram examinadas quatro páginas, distribuídas pelas posições 0, 1000, 2500 e
4999. O JobPosting dessas páginas repete a mesma data do feed. Os fragmentos
públicos de candidatura apontam para cadastro/login; não revelam o destino
original ao visitante anônimo. Em um caso há um perfil de empresa em outro ATS,
mas um perfil de empresa não identifica, sozinho, aquela vaga específica.

O site da VelCurrículo continua exibindo anúncios disponíveis com a indicação
de data da fonte, mantendo o sitemap geral. Não inventamos uma nova data nem
alteramos o título para aparentar uma publicação original.

Para qualificar o lote precisamos de definição documentada do campo de
publicação original, ou um feed com URL original por vaga e uma data verificável
nessa origem. Após autorização explícita do responsável, o pedido de
esclarecimento em `pedido-dados-originais-empregando-brasil.md` foi enviado pelo
formulário oficial e teve confirmação de sucesso. Aguardamos resposta.

Evidências locais, sem credenciais:

- `artifacts/empregando-qualification-source-evidence.json`
- `artifacts/empregando-original-source-report.json`
- `artifacts/empregando-cta-source-report.json`

Fonte e contrato público dos campos:
https://empregandobrasil.com.br/parceiros/.
