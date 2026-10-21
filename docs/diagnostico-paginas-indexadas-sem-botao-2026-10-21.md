# Diagnóstico de páginas indexadas sem botão no Google Vagas

Revisão de 21/10/2026. A investigação separa validade técnica, indexação e presença do botão de candidatura.

## Constatações verificadas

- As duas páginas de cozinha da Conectamais e a vaga de Sales Operations do Grupo QuintoAndar responderam HTTP 200, entregaram canonical próprio, index/follow, descrição completa em HTML e JSON-LD, sem login ou redirecionamento automático para consultar a oportunidade. Os três destinos de candidatura também responderam HTTP 200 e corresponderam ao anúncio original.
- A inspeção autenticada do Google confirmou indexação e JobPosting válido dessas páginas. As versões das duas vagas de cozinha ainda eram do rastreamento de 20/10, com avisos opcionais anteriores às correções de CEP e contratação. Isso não comprova a presença no Google Vagas.
- A nova consulta, às 08:51–08:52 de Brasília, confirmou que Randstad, GNX e Luandre já estão indexadas e têm JobPosting válido, com canonical do VelCurrículo, acesso e indexação permitidos. O estado “não indexada” relatado anteriormente foi superado. A ausência de botão não pode continuar sendo explicada apenas por esse estado antigo.
- As consultas de desempenho continuam sem linhas de aparência de vagas. Os dados recentes são provisórios; não constituem prova de ausência em todas as pesquisas.

## Divergência corrigida no código

O campo opcional JobPosting.identifier publicava o UUID interno da página com o nome do provedor. A documentação define identifier como o identificador da vaga no empregador. Agora, nas integrações nativas Greenhouse, Sólides, Pandapé, Lever e Recrut.ai, o ID original só é publicado quando bate com a URL original confirmada do ATS; o nome identifica o empregador. Na falta dessa evidência, o campo opcional é omitido. Não se usa um ID de agregador como se tivesse sido emitido pelo contratante.

A conferência do catálogo encontrou 1.002 identificadores confirmáveis dessa forma, em 1.050 anúncios de ATS elegíveis. Outros 48 Greenhouse usam páginas próprias do empregador; a validação conservadora não lhes atribui identifier. Permanecem elegíveis, pois esse campo é opcional. Nenhuma URL, data de publicação, nome de empregador, descrição ou directApply foi alterado para tentar forçar o Google.

A fila existente detecta a revisão do JSON-LD e prepara atualização da mesma URL. O limite diário permanece 200; não há reenvio repetido, novo projeto ou chave extra. O sitemap e a inspeção permanecem caminhos de descoberta e medição.

Essa correção melhora a aderência à especificação. Não foi demonstrado que a divergência era a causa da ausência do botão, e não se promete que mudá-la produz exibição.

## Validação

Testes de publicação cobrem os cinco ATS, correspondência de ID/URL, recusa de URL divergente, omissão de IDs sem evidência, preservação da URL pública e atualização da fila após mudança de metadados. A suíte Google readiness preserva o fluxo público, o empregador real e directApply conservador. Build, TypeScript e verificação de produção são registrados nos artefatos desta entrega.

Evidências: artifacts/indexed-jobs-content-and-application-audit-2026-10-21.json; artifacts/job-employer-identifier-coverage-2026-10-21.json; artifacts/apply-button-live-google-state-2026-10-21.json; artifacts/google-luandre-gnx-current-inspection-2026-10-21.json.

Referências: https://developers.google.com/search/docs/appearance/structured-data/job-posting#identifier e https://support.google.com/webmasters/answer/9079920 .

## Segunda divergência: modalidade remota da QuintoAndar

A descrição original da vaga 4433716009 contém a declaração explícita: “Remoto: Esta é uma posição 100% remota. Você não precisa trabalhar presencialmente do escritório.” O normalizador não reconhecia esse formato; usava o escritório único do empregador em São Paulo como localização física.

Foi acrescentado reconhecimento estrito dessa declaração e de campos explícitos “Modelo de trabalho: [100%] remoto” ou “Regime: remoto”, quando o anúncio confirma elegibilidade no Brasil. O resultado usa workMode Remoto, applicantCountries BR e JobPosting.jobLocationType TELECOMMUTE. A declaração não altera a data original, o conteúdo recebido ou a URL pública. Locais explicitamente híbridos continuam prevalecendo; negações, benefícios de outras equipes e condições futuras não confirmam trabalho remoto.

Os testes de empregadores cobrem o texto real da vaga auditada e esses casos negativos. A sincronização normal relê a origem e materializa os dados corrigidos; não se altera o registro produtivo manualmente nem se inventa a modalidade.
