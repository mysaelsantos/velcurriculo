# Retomada da CI&T e pedido ao Empregando Brasil

Verificação concluída em 20/10/2026, aproximadamente às 12h30 de Brasília.

## CI&T: retomada executada em produção

A importação aguardou integralmente o `retryAt` persistido, 15:24:55 UTC,
antes de voltar a acessar a fonte. A retomada usou o importador existente,
em lotes de até oito verificações de páginas originais, com trava compartilhada
e preservação das esperas por vaga. Não houve alteração das regras de
elegibilidade nem da data original para aumentar os números.

Foram incorporadas 111 vagas novas, e cinco que desapareceram do feed
completo do empregador foram encerradas. O quadro atual da CI&T contém 173
registros: 143 vagas brasileiras validadas, 27 registros fora dos critérios
de importação e três vagas brasileiras pendentes. Todas as pendências agora
decorrem de `TimeoutError` ao ler a página original, após seis segundos;
nenhuma delas foi publicada como se tivesse sido verificada.

As três vagas permanecem na rotina automática, com o intervalo individual de
uma hora antes de uma nova tentativa. Isso não significa uma execução
exatamente ao completar uma hora: a próxima execução agendada elegível
retomará a coleta.

As 111 páginas novas foram verificadas em produção: HTTP 200, canonical
próprio, apenas um JobPosting, título e empresa correspondentes, data original
preservada, link da fonte presente e inclusão no sitemap de Google Vagas.

## Empregando Brasil: mensagem enviada

Após autorização explícita do usuário, o pedido de esclarecimento foi enviado
pelo formulário oficial https://empregandobrasil.com.br/contato/ com nome e
e-mail autorizados. A página confirmou “Mensagem enviada com sucesso.
Obrigado pelo contato!”. O conteúdo está em
`pedido-dados-originais-empregando-brasil.md`.

O pedido trata da semântica de `published`, data original do empregador,
URL e identificador na origem, encerramento e condições de Google Vagas.
O lote de 5.000 registros analisado continua sem comprovação independente
da data original. A resposta ainda não foi recebida e não é acessível por
nenhum conector de e-mail nesta sessão.

## Estado confirmado após a retomada

- 13.782 páginas de vagas abertas no catálogo e no sitemap geral.
- 999 páginas elegíveis no sitemap de Google Vagas.
- 690 operações na fila Google; o limite de 200 tentativas do dia já foi
  consumido. A sincronização não enviou notificações adicionais nem excedeu
  esse limite.
- 399 páginas inspecionadas: uma com indexação confirmada na busca comum.
  A interface do Search Console também mostrou “O URL está no Google” para
  a página de Analista de Negócios — Educação. Essa página de origem Jooble
  não está qualificada para JobPosting. Uma busca pública pelo título e
  domínio ainda não exibiu resultado; não foi comprovada presença no
  Google Vagas.

Não houve nova alteração de código da aplicação ou necessidade de redeploy:
o catálogo privado compartilhado já alimenta as páginas de produção.

## Evidências

- `artifacts/ciandt-resume-final.json`: estado, vagas incorporadas e chamadas.
- `artifacts/ciandt-resume-live-verification.json`: 111 páginas verificadas.
- `artifacts/jobs-continuation-sitemaps.json`: contagem dos sitemaps públicos.
- `artifacts/jobs-production-indexing-coverage.json`: sincronização e fila.
- `artifacts/jobs-production-automation-coverage.json`: inspeções e catálogo.
- `artifacts/empregando-data-request-status.json`: confirmação de envio.
- `artifacts/empregando-contact-sent-2026-10-20.png`: comprovante visual.
- `artifacts/search-console-first-job-indexed-2026-10-20.png`: confirmação
  de indexação no Search Console.
