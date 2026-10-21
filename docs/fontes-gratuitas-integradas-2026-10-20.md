# Expansão gratuita de vagas — 20/10/2026

**Revisão posterior:** a política de indexação comum e a recuperação automática de travas foram atualizadas. Consulte [Automação Google](automacao-google-vagas-2026-10-20.md). O bloqueio de `JobPosting` por fonte continua separado da indexação comum.

## Resultado inicial medido

Catálogo local validado por HTTP: **11.987 anúncios disponíveis**, de seis fontes. O total anterior era 5.938.

| Fonte nova | Recebidos | Importados distintos por ID | Observação |
| --- | ---: | ---: | --- |
| Himalayas | 6.459 | 6.041 | 325 páginas, incluindo a última vazia; estimativa da API: 6.471 |
| Remotive | 12 | 8 | Quatro anúncios sem elegibilidade declarada para o Brasil foram excluídos |

A travessia percorreu todas as páginas retornadas pela busca nacional até a primeira página vazia. Não terminou na estimativa `totalCount`, nem em uma página com menos de 20 registros. Essa busca pode mudar entre páginas: seu fim não comprova captura de todo o inventário do fornecedor. IDs distintos por fonte não comprovam oportunidades únicas entre fornecedores.

Foram excluídos 418 anúncios do Himalayas por restrições geográficas contraditórias ou por indícios explícitos de banco de talentos/interesse geral sem contratação ativa. As descrições prevalecem quando contradizem os campos globais da API. A filtragem é conservadora e não substitui a confirmação final dos requisitos pelo candidato.

Nenhuma API paga foi contratada, nenhuma conta ou chave adicional foi criada e nenhum plano foi elevado. A infraestrutura existente continua sujeita às suas franquias. Não há garantia de custo zero para tráfego e armazenamento ilimitados, nem de captura de todas as vagas do Brasil.

## Fontes e permissões

- [Himalayas API](https://himalayas.app/api) permite completar um quadro de vagas e pesquisar sem chave enquanto o acesso anônimo estiver disponível. A chave opcional também é gratuita e tem franquia própria. As [condições para APIs](https://himalayas.app/terms) exigem o `applicationLink` exato e atribuição visível. Proíbem redistribuição a outros agregadores e buscadores.
- [Remotive API oficial](https://github.com/remotive-com/remote-jobs-api) permite exibir seus anúncios com identificação da origem e link de volta, sem exigir cadastro/e-mail para visualizar. A documentação proíbe envio a Google Jobs, Jooble e outros terceiros; recomenda até quatro consultas/dia e informa atraso de 24 horas.
- Remote OK foi consultado para avaliação. A amostra continha muitos resumos e localidades insuficientes; não foi importada como se todos os seus anúncios fossem elegíveis no Brasil.

## Elegibilidade e páginas públicas

Himalayas: país deve ser global ou incluir Brasil; fusos precisam incluir pelo menos um dos offsets padrão brasileiros (UTC−5, −4, −3 ou −2). O fuso aplicável aparece na vaga. Remotive: exige Brasil ou uma região explicitamente compatível no campo de localização; “remoto” sozinho não prova elegibilidade.

Datas futuras, prazo vencido, URL incompatível e dados obrigatórios ausentes são rejeitados. Campos de título/empresa são texto simples e escapados na saída; descrições HTML são convertidas em texto seguro. O valor salarial mantém moeda e período recebidos.

Os anúncios estão acessíveis publicamente, com descrição, fonte e candidatura original. Himalayas e Remotive ficam com `noindex,follow`, sem `JobPosting`, fora do sitemap de vagas e da fila Google. A restrição é aplicada por fonte e não pode ser liberada por uma revisão individual. O teste confirmou que nem dados completos com data original marcada como confirmada contornam essa regra.

**Continuam 111 páginas elegíveis para Google Jobs** das fontes anteriores. A expansão de catálogo não foi apresentada como aumento de indexação nem como notificações aceitas pelo Google.

## Operação e limites de recursos

- Busca pública usa apenas o catálogo em cache, sem disparar consultas a fornecedores por visitante.
- Importador protegido por `CRON_SECRET`, com exclusão entre execuções. Reserva cada tentativa em registro persistente antes da chamada externa.
- Orçamento local conservador de 500 tentativas/dia UTC, até 35 páginas por lote e prazo de 48 segundos. Esse é nosso limite operacional, não uma franquia prometida pelo acesso anônimo do fornecedor.
- Himalayas recebe no máximo uma tentativa a cada 1,2 segundo durante o lote. HTTP 429 respeita `Retry-After`; indisponibilidade pausa a coleta e preserva dados anteriores. Remotive é consultado no máximo uma vez a cada 24 horas.
- Doze execuções diárias em horários diferentes oferecem retomada em lotes dentro do limite da função existente, sem criar novas funções ou contratar scheduler. [A Vercel documenta até 100 cron jobs por projeto e execução diária por job no Hobby](https://vercel.com/docs/cron-jobs/usage-and-pricing). O agendamento tem imprecisão horária e a conclusão depende dos limites e da disponibilidade da API.
- Novo ciclo começa depois de 24 horas do início do anterior, quando a travessia anterior já tiver terminado. Uma execução repetida de um ciclo concluído não consulta a API novamente.
- Índice inicial comprimido: **866.251 bytes**, contra 7.494.245 bytes em JSON. A leitura é compartilhada em memória entre busca e registro público para evitar download duplicado.
- Descrições são armazenadas por página/versionamento de conteúdo e carregadas sob demanda. Arquivos sem referência por mais de 72 horas são removidos em lotes. O índice retém observações por até 30 dias e tem teto de 12.000 registros para essas fontes; atingir o teto é registrado como capacidade limitada, não cobertura completa.
- Disponibilidade continua dependendo da confirmação real de cada anúncio nas últimas 48 horas e do prazo de expiração. Atualizar outro registro nunca renova a confirmação de um anúncio antigo.

## Diagnóstico e recuperação

Usar o ambiente privado existente, sem imprimir credenciais:

```powershell
node --env-file=.env.local --import tsx scripts/free-remote-admin.ts status
node --env-file=.env.local --import tsx scripts/free-remote-admin.ts sync
```

Se uma função for encerrada abruptamente e deixar a trava, `recover-worker` só a remove depois de dez minutos; a página pendente será repetida, com deduplicação e o orçamento de tentativas preservado. Falha na gravação do índice não avança o ponto de retomada.

Evidências: `artifacts/free-remote-initial-sync.json`, `artifacts/jobs-live-publication-local.json`, `artifacts/jobs-live-publication-production.json`. Testes em `scripts/free-remote-integration-tests.ts` cobrem também bloqueio do Google, compressão, falha de gravação, orçamento e retomada.

## O que permanece fora da cobertura

As integrações gratuitas não dão acesso a anúncios privados, a todas as plataformas nacionais ou a todo o inventário de cada fornecedor. Os canais de Adzuna, Careerjet, Gupy e ATS de empregadores continuam dependendo de cadastro, aprovação e condições de cada parceiro. O acesso público a um endpoint não é presumido como autorização para republicar conteúdo ou enviar ao Google.

Para aumentar também as páginas elegíveis ao Google sem pagar por dados, o caminho é receber feeds diretamente dos empregadores com autorização e dados originais completos. Não foi enviada mensagem a fornecedores ou empresas em nome do usuário nesta etapa.
