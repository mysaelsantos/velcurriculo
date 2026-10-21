# Captação de vagas para o VelCurrículo

Pesquisa realizada em 19/10/2026. Escopo confirmado: Brasil inteiro, incluindo vagas presenciais, híbridas e remotas elegíveis para residentes no Brasil.

## Resultado

O mecanismo procurado é um importador alimentado por APIs e feeds de parceiros. O VelCurrículo pode exibir oportunidades originadas em outros sistemas e direcionar o candidato ao endereço de candidatura fornecido pela fonte.

Encontramos a documentação da integração Gupy–Jobbol. Ela confirma o envio automático após habilitação do canal. A página de suporte descreve condições comerciais que precisam de confirmação atual; não deve ser usada para estimar o custo de uma parceria do VelCurrículo.

Fonte: https://suporte.gupy.io/s/suporte/article/Job-Boards-Jobbol?language=pt_BR

## Fontes viáveis e dependências

| Fonte | Como acessar | Situação e limites | Papel sugerido |
| --- | --- | --- | --- |
| Gupy, feed para job boards | Cadastro e aprovação como parceiro; URL e token próprios | Só inclui vagas que os clientes selecionarem para o nosso canal. Não dá acesso irrestrito ao catálogo Gupy. Preço e critérios de aprovação não confirmados. | Prioridade para vagas de empresas brasileiras |
| Jooble Brasil | Solicitação de chave no domínio brasileiro | A documentação atual informa 500 consultas totais por chave gratuita, não por mês. Condições de uso contínuo, armazenamento e volume devem ser confirmadas. | Piloto de cobertura de vários setores e regiões |
| Adzuna | Cadastro para obter app_id e app_key | Termos permitem publicação com atribuição e links da fonte; limites padrão publicados de 250/dia e 2.500/mês. Confirmar disponibilidade e cobertura do Brasil para a conta. Outros usos de dados podem exigir licença. | Alternativa de agregação a avaliar |
| Ashby, feed dedicado de parceiros | Solicitar parceria; empresas aderem ao canal | Feed JSON/XML, atualizado por hora, de empresas que habilitarem a integração. Sem promessa de cobertura total. | Complementar vagas de empresas que utilizam Ashby |
| Ashby, quadro público por empresa | API documentada por identificador do quadro | Leitura técnica validada em um quadro; não constitui parceria ou licença geral de republicação. | Prova local de compatibilidade e avaliação de dados |

Referências oficiais:

- Gupy: https://developers.gupy.io/docs/integra%C3%A7%C3%A3o-com-job-boards-parceiros
- Pedido de chave Jooble Brasil: https://br.jooble.org/api/about
- Limites e dados Jooble: https://jooblehelpcenter.freshdesk.com/en/support/solutions/articles/60001448238-rest-api-documentation
- Cadastro Adzuna: https://developer.adzuna.com/overview
- Termos Adzuna: https://developer.adzuna.com/docs/terms_of_service
- Ashby parceiros: https://developers.ashbyhq.com/docs/dedicated-partner-job-feeds
- Ashby API pública: https://developers.ashbyhq.com/docs/public-job-posting-api

## Prova local reproduzível

O site oficial do Nubank aponta para `https://jobs.ashbyhq.com/nubank` a partir de https://nu.com/en/careers.

Executar na raiz do projeto:

```powershell
node --import tsx scripts/jobs-source-probe.ts nubank Nubank
```

O script consulta uma API documentada, seleciona somente anúncios listados com país Brasil declarado na localização principal ou secundária, valida os links do quadro e elimina duplicatas pelo identificador da fonte. Salva título, empresa, localização, modalidade, origem, link e horário da consulta em `artifacts/jobs-source-probe/nubank.json`. Não salva descrições integrais.

Ele não grava no Supabase nem publica no portal. O arquivo marca os candidatos a importação como rascunhos. Campo ausente ou país desconhecido não é convertido em Brasil. Modalidade híbrida tem precedência sobre o indicador genérico de trabalho remoto. Vaga remota estrangeira não é automaticamente considerada aberta para brasileiros.

Quantidade retornada e distribuição são um retrato do momento da consulta, não uma garantia de vagas ativas, contratação ou abrangência nacional.

Resultado da execução de 19/10/2026: 98 anúncios recebidos; 31 com localização declarada no Brasil, todos classificados como híbridos; 67 excluídos por localização fora do Brasil ou país não confirmado. Nenhum link inválido ou ID duplicado na amostra brasileira. A execução completa terminou com sucesso. Isso valida a leitura e a normalização de uma fonte, não a importação recorrente em produção.

## Encaixe no projeto

Já existem `job_posts`, `saved_jobs`, `job_applications`, listagem pública e links de candidatura externa. Ainda não há importador, cadastro das fontes ou rotina de sincronização. Não é necessário criar contas de empresas para começar a exibir vagas externas.

Fluxo proposto:

1. Consultar fontes habilitadas no servidor e guardar o resultado de cada execução.
2. Normalizar os dados sem inventar salários, modalidade ou elegibilidade.
3. Identificar cada anúncio por fonte + empresa/quadro + ID externo; usar URL canônica como apoio. Não fundir cargos distintos apenas por título.
4. Inserir ou atualizar vagas, preservando o ID local usado por favoritos e histórico.
5. Mostrar a origem, a última verificação e o link fornecido pela fonte. Em agregadores, preservar links e atribuição exigidos.
6. Encerrar anúncios por expiração explícita ou ausência confirmada em uma sincronização completa e bem-sucedida. Timeout, erro, resposta inválida ou página parcial nunca devem arquivar o catálogo.

Mudanças de banco necessárias: tabela de fontes e execuções; em `job_posts`, identidade externa, URL de origem, país/localizações, horário da última observação, expiração e controle de publicação. A migração e a gravação em produção ainda não foram implementadas.

Frequência deve seguir o contrato e a quota. Exemplos: feed Ashby atualizado por hora não exige consultas a cada minuto; o limite gratuito vitalício do Jooble não sustenta sincronização recorrente duradoura. Cache, retentativas com espera e remoção de duplicadas fazem parte do importador.

## Próximos passos concretos

1. Solicitar a chave do Jooble Brasil informando o domínio real do VelCurrículo e confirmar quota para uso contínuo.
2. Solicitar à Gupy cadastro como job board parceiro e condições para receber um feed próprio.
3. Avaliar cadastro Adzuna e uma amostra de cobertura por região e profissão; confirmar regras de armazenamento e atribuição.
4. Escolher uma fonte habilitada e implementar primeiro importação em rascunho; validar a amostra e então conectar à listagem existente.

Os formulários não foram enviados, contas não foram criadas e fornecedores não foram contatados nesta pesquisa. As credenciais futuras devem ficar no ambiente privado do servidor, sem prefixo `VITE_`, e não em mensagens do chat ou arquivos versionados.

## Texto preparado para solicitar acesso à Gupy

> Somos responsáveis pelo VelCurrículo, plataforma brasileira de criação de currículos e perfis profissionais. Queremos integrar um portal de vagas com cobertura nacional, incluindo oportunidades presenciais, híbridas e remotas. Gostaríamos de conhecer o processo de aprovação como job board parceiro e receber um feed próprio de vagas selecionadas pelos clientes Gupy para nosso canal. Pretendemos identificar a origem e encaminhar a candidatura ao endereço oficial. Poderiam informar requisitos, condições comerciais, formato do feed, limites, política de atualização/encerramento e regras de atribuição? Domínio: [informar o domínio oficial].

Texto preparado para revisão; não enviado.
