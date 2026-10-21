# Casos dos prints: resumos no site sem publicação no Google Vagas

## Diagnóstico

A auditoria encontrou nove anúncios de Randstad, GNX e Luandre em Nova Serrana importados do Jooble. Todos tinham descrição marcada como resumo, publicação original ausente e localização apenas textual. Nenhum tinha JobPosting na página pública, envio registrado ou atualização pendente na Indexing API. Não se tratava de uma confirmação de elegibilidade seguida de recusa do botão pelo Google: estes anúncios ainda não haviam entrado na distribuição de ofertas.

O print de logística no Google era da Luandre; o print do nosso aplicativo era da GNX. Empresas e identificadores diferentes não são fundidos por semelhança de título. A vaga da Luandre também existe no nosso catálogo Jooble, com os mesmos impedimentos de dados incompletos.

## Correção implementada

Integração das páginas públicas de recrutamento no Pandapé de Randstad - Matriz, GNX GROUP e LUANDRE SERVICOS TEMPORARIOS LTDA. (C-I), com escopo inicial de Nova Serrana/MG. Não representa integração nacional completa desses empregadores.

- Consulta anônima do mesmo filtro público de cidade e paginação usado pelos quadros dos empregadores; não acessa currículos ou APIs privadas de candidatos.
- A lista filtrada também inclui anúncios “Todo Brasil”. Cada localidade é conferida, e apenas os registros explicitamente de Nova Serrana/MG entram nesse escopo.
- Toda a paginação deve completar e bater com a contagem da origem antes de usar omissões como evidência de encerramento. Lista truncada, duplicada ou acima do limite preserva o catálogo anterior.
- Cada página detalhada precisa confirmar URL, ID, empregador, título, descrição integral visível, candidatura disponível, país, cidade, UF e data fornecida pelo empregador. Se a data do cabeçalho e a do JSON-LD divergem, mantém a mais antiga confirmada, sem renovar a publicação para hoje.
- Salário, moeda, período e contratação vêm dos campos explícitos do empregador. Prazo de encerramento desconhecido permanece ausente.
- Confirmações e rechecagens usam as rotinas existentes, com cache e orçamento de tempo, até 20 detalhes por execução, retomada, espera após falhas e respeito a limites da fonte. Expiração explícita, retirada do quadro completo, HTTP 404/410 e perda de dados recebem o tratamento de disponibilidade já existente.
- Novas páginas completas seguem o mesmo fluxo de JobPosting, sitemap e fila Google. As cotas existentes permanecem em vigor.
- O resolvedor de origem passa a reconhecer URLs exatas de detalhes Pandapé. Os resumos Jooble não são alterados nem fundidos por aproximação, e a pausa de acesso já registrada no Jooble continua sendo respeitada.

## Origens verificadas

- Randstad: https://randstad-brasil.pandape.infojobs.com.br/Detail/3840206
- GNX: https://gnxgroup.pandape.infojobs.com.br/Detail/3696328
- Luandre: https://luandreservicostemporariosltdac-i.pandape.infojobs.com.br/Detail/3722931

As três amostras passaram pelo normalizador com descrição completa e requisitos locais de elegibilidade. Há outros anúncios ativos nos quadros, que entram pela mesma sincronização, sujeitos às validações e ao escopo de cidade.

Isso corrige a lacuna de dados desses empregadores. Não demonstra nem garante a exibição do botão “Candidatar-se em VelCurrículo”: a seleção final permanece com o Google. Entrar no sitemap, receber JobPosting e aguardar envio são estados diferentes de ter uma notificação aceita ou uma impressão registrada.

## Evidências e testes

`artifacts/user-job-examples-audit-2026-10-21.json`, `artifacts/pandape-local-confirmed-2026-10-21.json` e `artifacts/pandape-original-source-validation-2026-10-21.json` guardam o diagnóstico e a prova de origem. Os artefatos ficam fora da publicação.

`scripts/jobs-pandape-tests.ts` verifica identidade, conteúdo visível, datas, salário, localidade, paginação completa, retomada, encerramento, expiração, limites, falhas e URLs seguras. As suítes de empregadores, resolvedor, publicação, Google readiness e TypeScript verificam a integração existente.
