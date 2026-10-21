# Ampliação das fontes de vagas — 20/10/2026

## Implementação e validação

- Integrado o feed público de parceiros do [Empregando Brasil](https://empregandobrasil.com.br/parceiros/): 5.000 registros recebidos, 5.000 importados, nenhum descartado por formato. Este número representa o conteúdo recebido do feed, não todas as vagas do país. Não foi encontrada paginação documentada para esse feed.
- Jooble passou das consultas por cinco cargos para uma busca nacional sem cargo fixo, com página inicial e quatro páginas sucessivas por atualização diária. A expansão inicial usou quatro novas consultas e uma resposta recente já obtida, preservando os horários reais de consulta. Catálogo recente: 822 registros; histórico ainda confirmado: 827.
- Validação HTTP local: 5.938 anúncios disponíveis (5.000 Empregando Brasil, 827 Jooble, 92 Jobicy, 19 We Work Remotely). Os totais mudam conforme as fontes são atualizadas.
- Busca por cargo, empresa, cidade/estado, modalidade e área aplicada no servidor sobre toda a seleção disponível. Paginação de 24 cards na interface e até 100 registros por requisição técnica; teste percorreu todas as páginas sem perda ou repetição de IDs.
- Modal e página pública carregam a descrição completa sob demanda. O índice não carrega descrições e as respostas públicas não expõem referências internas de armazenamento.
- Descrições do Empregando ficam em 16 arquivos privados por versão do feed, gravados antes da publicação do índice. O registro histórico também é dividido em 16 arquivos. Não houve migração de esquema SQL.
- Área de atuação inferida do título quando não fornecida: classificação aproximada, com opção “Outras áreas”. Modalidade não declarada permanece desconhecida.

## Atualização e encerramento

O feed informa atualização a cada 12 horas. O servidor compartilha cache e trava de atualização entre instâncias. A manutenção das 06:00 UTC e a sincronização das 18:00 UTC oferecem duas oportunidades diárias; uma visita também pode iniciar a atualização quando o cache estiver vencido. Uma falha mantém a versão anterior por até 48 horas. Depois desse prazo, anúncios sem nova confirmação deixam a seleção disponível. Ausência em uma amostra não é interpretada como encerramento comprovado. Nenhuma atualização de outro anúncio renova artificialmente a confirmação de um registro antigo.

## Google

As 111 páginas já elegíveis continuam com `JobPosting` e no sitemap. O teste HTTP verificou empresa, URL, data original e dados estruturados contra as respostas das fontes.

Os 5.000 anúncios novos têm descrição completa, mas a data fornecida pelo agregador não foi confirmada como a data original do empregador. São públicos para candidatos e ficam com `noindex,follow`, sem `JobPosting` e sem notificação ao Google. A revisão administrativa existente pode liberar uma vaga quando a data original e os demais dados forem confirmados com evidência.

O Jooble entrega resumos e não fornece a data original confirmada nesse contrato; o seu `totalCount` não é o número de páginas locais prontas para indexar. A API de indexação tem orçamento diário persistente de 200 requisições por projeto. Notificação aceita não comprova inclusão nos resultados. Requisitos: [JobPosting](https://developers.google.com/search/docs/appearance/structured-data/job-posting) e [Indexing API](https://developers.google.com/search/apis/indexing-api/v3/quota-pricing).

## Limites para ampliar a cobertura

Uma consulta nacional do Jooble retornou `totalCount` de 290.152 resultados, enquanto 68.077 era a contagem de uma consulta de administrativo. São contagens variáveis da fonte, não um inventário local nem garantia de vagas únicas entre fornecedores.

A chave gratuita do Jooble tem limite informado de 500 requisições por chave, e não mensal; não há saldo restante confirmado. Mantivemos cinco consultas diárias, sem disparar uma consulta externa por busca do usuário. Para ingestão ampla e sustentável, é necessário ampliar o contrato/feed do Jooble ou adicionar parceiros que autorizem redistribuição. Não foi implementada rotação de chaves, IPs ou contas.

O próximo aumento de volume depende de feeds mais completos e credenciais comerciais: Adzuna/Careerjet e acordos de ATS/empregadores. Isso exige conta/aprovação de cada fornecedor. Não existe uma API pública única que entregue todas as vagas do Brasil; cobertura total não foi prometida nem medida. Cada fonte também exige análise separada de direitos de republicação e autorização para Google Jobs.

## Evidências

- `scripts/empregando-integration-tests.ts`: XML, CDATA, URLs, datas, modalidade, elegibilidade e busca/paginação.
- `scripts/jobs-registry-tests.ts`: persistência, descrições por versão, confirmação, encerramento, omissão e cron privado.
- `scripts/jooble-integration-tests.ts`: continuação de páginas, cache, trava e preservação da confirmação antiga.
- `scripts/jobs-live-publication-tests.ts`: teste HTTP sem enviar notificações de indexação; relatórios locais e de produção em `artifacts/jobs-live-publication-*.json`.
- `artifacts/empregando-initial-sync.json` e `artifacts/jooble-national-sync.json`: resultados das importações reais.

Credenciais ficam nos segredos já configurados; não são incluídas no cliente nem no snapshot de publicação.
