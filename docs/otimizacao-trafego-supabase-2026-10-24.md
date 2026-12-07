# Catálogo de vagas: redução de tráfego Supabase — 24/10/2026

## Diagnóstico e escopo

O usuário pediu corrigir o consumo de Vel Currículo sem perder funções. A organização Supabase Free compartilha as cotas com a plataforma WhatsApp. O aviso da organização informa excesso de cached egress no ciclo anterior; o consumo corrente dessa categoria está concentrado em Vel Currículo. Os contadores organizacionais e por projeto têm atualização diferente e não devem ser somados como uma amostra sincronizada.

Leitura agregada dos logs reais encontrou 24.625 chamadas de objetos do bucket `pdf-renders` em uma janela de 12 horas, além de 922 listagens. Na amostra de uma hora, os 16 registries `registry-empregando-*-v1.json` tiveram 92 acessos cada; registries de Jooble/Jobicy/WWR e checks, aproximadamente 90 cada. Essas janelas são observações pontuais, não uma medição integral do ciclo ou prova de abuso.

SQL somente de leitura sobre metadados de Storage confirmou que JSONs dominam o volume dos objetos: 1.313 arquivos, aproximadamente 285,8 MB, com maior arquivo de cerca de 8 MB. Não foram lidos nem registrados currículos privados, nomes de clientes, tokens, snapshots de dados ou conteúdo de mensagens para esse diagnóstico.

O catálogo público já tinha cache de registros por 60 segundos. Ao expirar, porém, baixava novamente cada arquivo completo, mesmo sem alterações. Foram identificados acessos a `jobs/publications`, catálogos de fontes e empresas; não há evidência de que vídeos ou PDFs de clientes sejam a causa do volume observado nessa janela.

## Contrato da correção

- Somente catálogos explicitamente permitidos em `server/jobs/catalogStorage.ts` recebem reutilização de corpo: registries públicos de vagas, checks, registry de empresas e índice remoto gzip.
- Cada leitura consulta primeiro o endpoint autenticado `.info()`, que fornece ID e versão. Na validação real, esse endpoint respondeu `Cache-Control: private, no-cache` e `CF-Cache-Status: DYNAMIC`.
- Corpo só é reutilizado quando a versão atual coincide com a armazenada. Versão diferente faz download novo, ainda com nonce aleatório e `cache: no-store`, preservando a proteção contra cópias antigas no CDN.
- Metadados ausentes, incompletos ou indisponíveis fazem fallback ao download original. Falha de leitura ou objeto excluído nunca autoriza retornar o corpo antigo.
- O cache guarda Blobs imutáveis, com teto de 64 MB, 32 entradas e 16 MB por objeto; LRU descarta os mais antigos. JSON continua sendo convertido em um objeto novo para cada consumidor. O escopo contém projeto e bucket.
- Leituras concorrentes compartilham uma consulta/download. Escrita local bem-sucedida invalida a entrada e retira o carregamento anterior da seleção de leituras futuras; resposta antiga em andamento não pode repovoar o cache.
- Mantidos os caches de 60 segundos, estados de disponibilidade/encerramento, revisões, descrições, links de candidatura, sitemaps, regras de indexação e cron existentes. Não foi ampliada a janela de dados desatualizados para economizar tráfego.
- Locks, recibos de notificação, estado de workers, auditoria de Google, overrides administrativos e arquivos de clientes ficam fora da seleção. Não foram alterados upload/download de currículo, login, pagamentos, bot, instância, webhook, permissões ou banco.

## Validações

Nove testes novos cobrem reutilização com revalidação, mutação de resultado sem envenenar cache, troca de versão, invalidação, exclusão, falha de leitura, metadados indisponíveis/incompletos, concorrência, corrida com escrita, isolamento e limites LRU/bytes, além da seleção restrita de caminhos.

Passaram também as suítes existentes de registry/HTTP real, integração de fontes remotas, publicação, automação, fila de indexação, leases de workers, prontidão Google e security smoke. Confirmam encerramento manual e por fonte, 410/404/HEAD, sitemaps, atribuição de candidatura, recuperação de commit falho, exclusão concorrente e limites de envio. São testes locais controlados; não enviam mensagens, pagamentos ou notificações reais ao Google e não equivalem à homologação de provedores.

Typecheck da API e imports Node ESM passaram. Build do workspace passou; o pacote isolado para publicação usa a base publicada para não incluir alterações locais de interface. Um primeiro teste de imports nativos no pacote isolado falhou por ausência do diretório de dependências local; repetido com junction de `node_modules` do mesmo lockfile, passou. Essa junction é excluída do upload.

Validação real **somente de leitura**, sem gravar objetos ou modificar dados: duas chamadas ao mesmo registry de 1.436.096 bytes retornaram conteúdo idêntico; houve duas consultas de metadados, total de 972 bytes, e um único download do corpo. A segunda leitura eliminou a repetição do corpo de 1,44 MB. Evidência agregada: `artifacts/egress-catalog-live-read-20261024.json`. Bytes de resposta decodificada não são uma medição de bytes faturados na rede.

## Publicação isolada

Base identificada por CLI e manifesto público: deployment `dpl_7xDHM41kCEAyVjF5fjUgynvGreGb`, commit-base `19463c41c8da0fb7f12ad9a68e814f2ffb3abf3b`, fingerprint `0b26933dfb733705f10326296cfd39338fbfae534d84f0cafa8442241504c7ff`. Snapshot local preservado `artifacts/intent-deploy-1792629259816` conferido pelos hashes registrados antes da cópia.

Pacote separado em `artifacts/egress-catalog-hotfix-20261024`: somente três arquivos de runtime e três arquivos de teste alterados, mais o marcador público de release. Demais arquivos, dependências, fontes, assets, configuração e crons iguais à base. Dry run conferiu 1.051 arquivos de upload e zero arquivos privados; `.env`, `.secrets`, artifacts e node_modules excluídos. Snapshot/hashes em `artifacts/egress-catalog-hotfix-snapshot-20261024.json`.

CLI autenticada como `lmysaelsantos-8682`. Sem commit, push, migration, criação/pausa de serviço ou upgrade.

### Resultado publicado

Vercel confirmou **READY** em produção para `dpl_2YNKARGiKQnUV17oEcfjNHhKE5oH`, com o domínio `https://velcurriculo.com.br` servindo o marcador `jobs-catalog-version-cache-20261024` e fingerprint `0b6ca1b72dcf2e0222f88b7c97e6d3d9abdf238dafa60663d52596b0d4a94670`. Todos os 1.052 hashes do pacote isolado foram revalidados após os testes, sem divergência.

Oito verificações HTTP passaram: início, sessão sem credencial, diretório, status de automação sem credencial, página comum de vaga, sitemap geral, sitemap específico Google e página elegível obtida desse sitemap. Início e diretório tiveram HTML idêntico por SHA-256 ao anterior; sessão continuou HTTP 401 com o mesmo corpo, e automação continuou protegida por HTTP 403. Dez referências de assets do HTML anterior continuaram HTTP 200. Página elegível manteve JobPosting e ação real de candidatura externa com `noopener noreferrer`. Nenhuma candidatura foi executada.

A primeira versão do verificador exigia JobPosting de uma vaga comum do diretório, que não era elegível. A asserção foi corrigida para usar o sitemap específico Google, conforme o contrato já existente; nenhum código do produto foi alterado por esse falso alarme. Evidências agregadas em `artifacts/egress-hotfix-after-20261024.json` e `artifacts/egress-hotfix-assets-20261024.json`.

Uma única consulta agregada de logs após publicação, iniciada às **21:56 UTC**, encontrou **66 consultas de metadados e 22 downloads completos**, todos HTTP 200, nos caminhos dos catálogos selecionados. É evidência inicial de reutilização real em produção, incluindo as requisições de validação. Não é redução percentual mensal de GB, e a ingestão de logs pode atrasar. Janela exata e contagens em `artifacts/egress-hotfix-post-release-logs-20261024.json`.

## Dependências e limites

- A economia ocorre nas releituras de uma instância aquecida. A primeira leitura, um cold start, descarte por memória ou atualização de versão continuam baixando o catálogo. Não foi criado cache compartilhado, nem prometida redução mensal específica ou permanência no plano gratuito.
- Há uma consulta pequena adicional por arquivo. Otimiza bytes transferidos, sem prometer reduzir a contagem bruta de chamadas. CPU de parsing dos registries continua existindo.
- Uso já acumulado não é apagado por uma otimização; os contadores e o aviso de carência podem permanecer. A redução real do egress faturável exige acompanhamento do uso posterior à publicação, levando em conta atualização atrasada e volume de visitantes/crawlers.
- Advisories foram lidos: FKs sem índices, initplans, políticas permissivas e índices duplicados/sem uso são frentes separadas de revisão, não motivo para alterar RLS ou índices em bloco. A mudança atual não altera schema ou grants.
- Changelog Supabase conferido; APIs de metadados consultadas na documentação e no SDK instalado. Nenhuma troca de versão de SDK/dependência nesta entrega.

Referências: [info de arquivo](https://supabase.com/docs/reference/javascript/file-buckets-info), [egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [Storage e bandwidth](https://supabase.com/docs/guides/storage/serving/bandwidth).
