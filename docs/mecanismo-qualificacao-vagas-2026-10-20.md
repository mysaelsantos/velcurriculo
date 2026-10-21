# Qualificação e publicações originais — 20/10/2026

## Problema confirmado

As fontes agregadoras não fornecem, em todos os casos, a data original de publicação pelo empregador. Jooble também fornece resumos e localidades sem confirmação suficiente. Descrições completas do Empregando Brasil e das fontes remotas estavam armazenadas sob demanda: o diagnóstico agora distingue descrição armazenada de descrição inexistente. Nenhuma dessas condições é resolvida inventando campos ou alterando a data para hoje.

## Mecanismo publicado

1. Uma fila privada apresenta cada vaga pendente, os motivos e o endereço de evidência disponível. A revisão existente aceita dados confirmados do empregador e reavalia todos os requisitos. A descrição revisada deixa de ser sobrescrita pelo carregamento tardio da descrição do agregador.
2. Um conector consulta feeds originais de empregadores no Greenhouse. Foram verificados QuintoAndar, VTEX e EBANX. Os endpoints antigos de Nubank e Creditas não foram ativados, pois retornaram zero anúncios ou HTTP 404. Ashby foi estudado; o endpoint testado do Deel não tinha anúncios e não foi apresentado como fonte integrada.
3. O conector usa `first_published`, nunca `updated_at`, como data de publicação. Rejeita prospect posts, banco de talentos, vagas estrangeiras sem elegibilidade brasileira, links fora do quadro correspondente e datas inválidas. Cidade e modalidade vêm da localização e dos escritórios associados à vaga; declarações explícitas de trabalho de qualquer lugar do Brasil também qualificam vagas remotas. Menções genéricas a benefícios remotos não qualificam uma vaga.
4. Uma vaga omitida de um feed original completo é encerrada. Registro ainda presente, mas incompleto ou incompatível, fica sem confirmação em vez de ser falsamente encerrado. Feed truncado, erro HTTP, duplicidade de IDs ou resposta acima do limite preservam a última confirmação real; uma falha nunca renova disponibilidade. Reaberturas usam o mesmo ID público. Histórico encerrado é retido por 30 dias.
5. Os seis crons de sincronização já existentes atualizam esses feeds com intervalo mínimo local de seis horas, orçamento de tempo e trava distribuída. Há espera de uma hora após falha. Leituras públicas usam os dados persistidos e cache de um minuto; não consultam fornecedores por visitante.
6. Vagas originais com dados completos passam automaticamente pela geração do mesmo `JobPosting` usado na página, sitemap e fila Google. A cota de 200 tentativas/dia continua valendo; pendências são retomadas, sem trocar projetos ou chaves para contornar o limite.

Não foi usada a mudança do nome da fonte para disfarçar a republicação de dados do Himalayas ou Remotive. As novas publicações foram obtidas diretamente das APIs dos empregadores e preservam seus endereços de candidatura. As demais vagas continuam na fila de pendências quando faltam dados ou autorização da fonte. Isso não garante cobertura de todas as vagas do Brasil.

## Resultado inicial

Foram recebidos 178 registros dos três quadros originais e aceitos 126 anúncios brasileiros distintos por ID de origem. Após a extração conservadora de localização/modalidade, 115 desses anúncios passaram pelos requisitos e 11 continuaram pendentes. A medição local inicial passou de 122 para 237 elegíveis no conjunto das fontes; os números variam com vencimentos e atualizações. IDs por fonte não comprovam oportunidades únicas entre fontes.

## Operação privada

```powershell
node --env-file=.env.local --import tsx scripts/jobs-admin.ts sync-employers
node --env-file=.env.local --import tsx scripts/jobs-admin.ts qualification 1 Greenhouse
```

`--refresh-now` permite uma atualização operacional após mudança do conector, mas não ignora a espera decorrente de falha. A rota paginada `/api/jobs/eligibility` exige o segredo operacional e nunca é exibida no fluxo do candidato. Ela possui filtros `page` e `source`; são 30 registros por página. Revisões continuam na rota administrativa autenticada existente, `/api/admin/job-publication`.

## Google: envio, indexação e exibição são estados diferentes

Na conferência inicial desta etapa, a pesquisa `site:velcurriculo.com.br/vagas/` não retornou documentos. A busca pelo nome da marca na aba Vagas de emprego também não retornou anúncios do VelCurrículo. A ausência nessa pesquisa não mede todo o índice; tampouco é prova de que o site está sendo exibido. A primeira amostra da Search Console API já havia retornado páginas detectadas e ainda não indexadas. Não foi fabricada captura de tela nem apresentada notificação aceita como resultado de pesquisa.

Referências: [Google JobPosting](https://developers.google.com/search/docs/appearance/structured-data/job-posting), [Greenhouse Job Board API](https://docs.greenhouse.io/job-board), [quadro QuintoAndar](https://job-boards.greenhouse.io/quintoandar), [quadro VTEX](https://job-boards.greenhouse.io/vtex), [quadro EBANX](https://job-boards.greenhouse.io/ebanx).
