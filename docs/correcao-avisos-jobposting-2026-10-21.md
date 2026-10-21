# Avisos opcionais de JobPosting — 21/10/2026

O e-mail do Search Console identifica cinco recomendações: salário, tipo de contratação, rua, CEP e prazo de encerramento. A ausência dessas informações, isoladamente, não impede a elegibilidade. O relatório do Google reflete a última versão rastreada, e não uma validação instantânea da publicação atual.

## Correção

- Preservação de salário estruturado fornecido pelo empregador: moeda, valor ou faixa e período. Sem período explícito, não se presume pagamento mensal ou anual. Salários estimados não são aceitos.
- Geração de `baseSalary` no JobPosting e do texto visível a partir do mesmo objeto validado.
- Integrações Jobicy, Lever e Recrut.ai passam a aproveitar os salários estruturados disponíveis na fonte. Greenhouse e Lever aproveitam tipos explícitos de contratação. CLT, isoladamente, não determina jornada integral.
- Revisão administrativa permite salário confirmado e preserva endereço e CEP da vaga com validação. Exige evidência e as confirmações já existentes.
- Auditoria privada automática distingue os campos recomendados ausentes dos erros que impedem JobPosting. Não exige rua ou CEP para vagas totalmente remotas.
- Alterações reais no JobPosting entram na fila automática existente, com as cotas e tentativas de envio preservadas.

## Verificação dos dados

Às 10:17 UTC, 1.186 anúncios estavam elegíveis a JobPosting nas fontes integradas. Uma atualização pública gratuita do Jobicy confirmou 21 salários estruturados. A atualização das duas integrações Lever confirmou mais 13 tipos de contratação. Estes números não representam vagas indexadas nem o total nacional.

Ainda faltavam salário estruturado em 1.165 anúncios, contratação em 906, rua em 708 anúncios físicos, CEP em 718 anúncios físicos e encerramento em 1.131. Os conjuntos se sobrepõem. Os campos só podem ser preenchidos quando a fonte ou o empregador os confirmar. Prazo desconhecido permanece ausente; a disponibilidade continua sendo verificada e vagas encerradas ou vencidas saem da publicação ativa.

As duas oportunidades locais de auxiliar de cozinha já fornecem jornada, CEP e data de encerramento. A faixa salarial de uma delas não informa período de pagamento e o endereço da rua está ausente; estes dados não foram inventados para eliminar recomendações.

## Validação

Testes de normalização, importação, revisão, igualdade entre conteúdo visível e JSON-LD, atualização automática e preservação das regras de publicação. Compilação TypeScript, build de produção e verificação das páginas públicas após implantação. Evidências operacionais ficam em `artifacts/`, fora da publicação.

Referência: https://developers.google.com/search/docs/appearance/structured-data/job-posting
