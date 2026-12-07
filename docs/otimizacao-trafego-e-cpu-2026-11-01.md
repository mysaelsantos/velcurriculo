# Catálogo de vagas: tráfego e CPU — 01/11/2026

Correção solicitada após o bloqueio da conta Vercel por CPU e a constatação de excesso das duas cotas organizacionais de tráfego no Supabase. O foco do Currículo são os arquivos e o processamento do catálogo público. Dados de clientes, login, pagamentos, downloads de currículos e permissões não fazem parte do cache.

## Medições

As 26 cópias técnicas preparadas somam **68.563.148 bytes** de originais e **11.005.599 bytes** comprimidos, aproximadamente **84% menos bytes** nesses arquivos. O preparo leu cada original, conferiu sua versão novamente e escreveu uma cópia derivada. Nenhum original foi regravado, excluído ou teve sua versão alterada.

Uma leitura real, somente de consulta, pelo código novo carregou **43.152 registros**, dos quais **10.776 estavam abertos** no instante da medição. Foram 22 consultas pequenas de metadados, 21 downloads de cópias comprimidas, um índice que já usava gzip e uma listagem. Nenhum fallback para o corpo JSON grande foi necessário nessa amostra. Busca, sitemap e uma página elegível foram conferidos sem candidatura, envio ao Google ou consulta aos feeds dos provedores.

O ensaio local mostrou **3,406 segundos de CPU** para reconstruir a lista vinte vezes, mesmo com os arquivos já carregados. As vinte leituras da projeção reutilizada levaram **0,056 ms de tempo decorrido** no mesmo processo; o contador de CPU não teve resolução para registrar essa duração. Vinte buscas paginadas sobre a projeção levaram aproximadamente 209 ms de tempo decorrido. Cinco buscas/filtros foram comparados diretamente à implementação publicada, com resultados iguais, incluindo ordenação, paginação e revisão.

São medidas de arquivos e de um processo Node local consultando o Storage produtivo. Não representam redução mensal já faturada, CPU da Vercel ou latência total dos usuários. O primeiro carregamento ainda precisa baixar, descomprimir, validar e processar os dados. A Vercel está bloqueada e não há tráfego de aplicação posterior para uma comparação de produção.

Evidências agregadas, sem exportação dos corpos: `artifacts/jobs-catalog-optimization-audit-20261101.json`, `artifacts/jobs-catalog-live-read-20261101.json` e `artifacts/jobs-catalog-live-read-final-20261101.json`.

## Protocolo e integridade

- A seleção de cache é uma lista exata de catálogos públicos. Locks, notificações, recibos, operações administrativas e arquivos de clientes continuam fora dela.
- A versão do original é consultada pelo endpoint autenticado de metadados, sem ampliar o TTL de registros de 60 segundos. O cache de Blobs continua limitado por bytes e entradas.
- Cópias comprimidas vivem em `jobs/catalog-compressed/v1/`, com nomes derivados do caminho e da identidade do conteúdo/versão. O formato inclui assinatura, tamanho e SHA-256, com descompressão limitada. Cópia ausente, corrompida, trocada ou indisponível faz fallback para o original, sem autorizar uma versão antiga.
- Novas escritas publicam primeiro a cópia imutável e depois o original com seu digest em metadados gravados junto do corpo. Escritas concorrentes não misturam os corpos. Falha ao preparar a cópia não impede uma atualização legítima do original.
- A compatibilidade de metadados foi validada com um objeto sintético exclusivo: a API devolveu o digest e uma escrita pelo formato antigo removeu o marcador. O objeto sintético foi removido ao final. Não foram usados arquivos de clientes nessa prova.
- Catálogos legados podem receber cópias vinculadas à versão, sem reescrever originais. Mudança de versão durante o preparo cancela a cópia. O orçamento de 16 MB da compressão/cache não impõe um novo limite de aceitação aos catálogos JSON existentes.
- A coleta remove no máximo 100 cópias técnicas antigas, após sete dias, preservando as versões atuais e falhando de forma fechada se não puder consultar os metadados. Não lista nem remove arquivos de clientes. A manutenção de negócio tem prioridade sobre essa coleta.

## CPU, projeção e busca

O JSON já processado é reutilizado somente em snapshots congelados de leitura. Leituras operacionais mutáveis mantêm suas cópias. Chaves fracas acompanham a vida dos Blobs no cache limitado. Gzip é descomprimido de forma assíncrona.

Uma projeção pública é reutilizada enquanto os registros de origem forem os mesmos. Seu prazo termina no máximo em 60 segundos ou antes, na primeira confirmação futura, expiração de vaga ou perda da confirmação de 48 horas. Relógio retrocedendo também invalida a reutilização. Escritas locais invalidam a projeção; mudanças externas continuam sujeitas à revalidação já existente.

O índice de busca é reutilizado somente para as projeções reconhecidas e imutáveis. Listas mutáveis não recebem esse cache. Texto/localização/categoria e ordenação são preparados uma vez; filtros, favoritos, paginação, projeção pública e conflito de revisão preservam seus resultados. O catálogo agregado reutiliza somente combinações com as mesmas identidades de fontes e disponibilidade; as consultas às fontes conservam suas regras existentes.

## Validação e pacote

Passaram os testes de cache, compressão, corrupção, concorrência, versões, fallback, arquivos grandes e coleta; registry/HTTP real controlado; transições exatas de expiração, confirmação futura e 48 horas; fechamento manual e relógio retrocedendo; filtros, favoritos e navegação; automação, fontes remotas, Google readiness e security smoke. Typecheck, imports Node ESM e build foram verificados, inclusive no pacote isolado. Não houve chamadas reais aos provedores, indexação, mensagens ou cobranças como teste.

O pacote final teve **1.057 arquivos conferidos por hash e zero ocorrências das credenciais conhecidas**. Advisories de segurança dos dois projetos foram comparados antes/depois, sem aviso novo.

O pacote parte de `dpl_2YNKARGiKQnUV17oEcfjNHhKE5oH`, publicação de 24/10. Os 1.052 hashes da base foram conferidos. São 17 arquivos de runtime alterados; interface, modelos, configuração e demais fontes vêm da publicação anterior. No router da API foram aplicadas somente as três substituições de importação/chamada do catálogo; alterações locais de outras frentes não foram incorporadas. Manifesto em `artifacts/catalog-optimization-release-20261101.json`.

## Estado de publicação e limites

### Revisão adicional solicitada em 01/11

Dois testes de regressão falharam antes da correção: uma projeção congelava arrays pertencentes ao catálogo mutável do chamador, e o congelamento profundo ignorava os filhos de um pai já congelado superficialmente. Foi corrigida também a autorização de cache por identidade de catálogos mutáveis, que podia esconder uma edição feita no mesmo objeto.

O congelamento agora registra os objetos percorridos em chaves fracas e atravessa pais superficialmente congelados, inclusive referências compartilhadas/cíclicas. Apenas catálogos reconhecidos como profundamente imutáveis autorizam reutilização de projeção por identidade. A entrada mutável recebe cópia própria antes de compor um snapshot; o catálogo agregado publica um resultado próprio e congelado, sem congelar os dados do chamador. `getPublicJobs` conserva cópias operacionais mutáveis também nos campos aninhados. A medição anterior de reconstrução foi feita antes desta cópia operacional adicional; não usar aquele tempo como benchmark do caminho mutável revisado. O caminho público permanece em snapshots.

As regressões passaram após a correção, incluindo edição no mesmo catálogo, ausência de congelamento dos arrays do chamador, isolamento dos campos aninhados e reutilização do catálogo profundamente congelado. Passaram os testes de registry/HTTP, busca e navegação, fontes remotas, automação, Google readiness/coverage, security smoke e 12 imports API Node nativos. A validação final de cache/compressão soma **21 testes**. Pacote final reconstruído: **1.057 hashes e zero credenciais conhecidas**; fingerprint `e8c630ad7841ac97a00f3ecdce9b5bcebff1a7229fc88fabb456f689cb09ba84`. Sem consultas reais aos feeds, indexação, mensagens ou pagamentos.

Nova leitura real às 22h06 de Brasília validou novamente os 43.152 registros, busca, sitemap e página elegível. Foram as mesmas 22 consultas de metadados, 21 cópias comprimidas (9.027.297 bytes declarados) e um catálogo já em gzip (1.475.334 bytes), sem fallback JSON grande. Cinco buscas coincidiram com a implementação publicada. Vinte leituras do snapshot reutilizado levaram 0,0784 ms de tempo local; vinte buscas, 137 ms. As vinte reconstruções operacionais com cópia aninhada levaram 13,9 s de tempo local e 19,422 s de CPU; esse custo adicional preserva a propriedade dos dados para rotinas mutáveis, enquanto as rotas públicas usam snapshots. O ensaio compartilhou a máquina com testes e não equivale à CPU faturada na Vercel. Evidência: `artifacts/jobs-catalog-live-read-review-20261101.json`.

Uma reprodução adicional comprovou que um envelope legado internamente válido podia ser trocado por outro corpo válido sem detectar o caminho/versão incorretos. O codec **VJCG2** inclui a vinculação ao caminho derivado esperado, que representa o caminho original e sua identidade de versão/digest. O leitor confere essa vinculação antes de aceitar a cópia. A identidade do codec participa do nome imutável; arquivos VJCG1 anteriores não são sobrescritos nem aceitos como a versão nova. Corpos ausentes, antigos ou trocados fazem fallback para o original. Testes cobrem a troca de versão no mesmo caminho e a troca entre caminhos.

Preparadas novamente 26 cópias com a vinculação: **68.563.148 → 11.006.431 bytes**, aproximadamente 84% menos. O acréscimo de 832 bytes sobre a medição inicial são 32 bytes de vinculação por arquivo. Somente cópias derivadas foram escritas; as 26 versões originais foram conferidas durante o preparo. As cópias técnicas anteriores, cerca de 11 MB, permanecem até a coleta após sete dias; as novas acrescentam aproximadamente mais 11 MB temporariamente. A coleta usa a nova identidade para proteger a versão atual. Evidência: `artifacts/jobs-catalog-binding-preparation-review-20261101.json`.

Leitura real final às 22h14: 43.152 registros, 21 cópias VJCG2 (9.027.969 bytes declarados), um catálogo já em gzip e nenhum fallback grande. Busca, sitemap e página elegível aprovados; cinco buscas continuam iguais à versão publicada. Vinte leituras do snapshot: 0,0673 ms locais; vinte buscas: 121 ms; vinte reconstruções operacionais: 11,06 s locais e 15,75 s de CPU. Não tratar essa variação entre amostras como ensaio A/B. Evidência: `artifacts/jobs-catalog-live-read-binding-review-20261101.json`.

A tentativa de publicação foi recusada pela Vercel: **Your Team exceeded our fair use limits and has been blocked**. O responsável informou que regularizará o plano e avisará. O pacote permanece preparado para publicar e medir após a liberação. Cópias técnicas já preparadas no Storage não fazem o código antigo utilizá-las automaticamente. Não declarar economia mensal ou correção online concluída antes da publicação e da observação real.

O rollback pode reutilizar a publicação anterior. Originais e leitores antigos permanecem compatíveis; as cópias são derivadas, não a única fonte de dados. A otimização não remove consumo já contabilizado, não regulariza faturas nem muda planos. O ajuste separado do Agenda já foi publicado e medido.

Referências: [Egress](https://supabase.com/docs/guides/platform/manage-your-usage/egress), [otimizações de Storage](https://supabase.com/docs/guides/storage/production/scaling), [erro da Vercel](https://vercel.com/docs/errors/deployment_disabled).
